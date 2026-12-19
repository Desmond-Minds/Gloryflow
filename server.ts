import 'dotenv/config';
import http from 'http';
import path from 'path';
import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import { Modality, type LiveServerMessage } from '@google/genai';
import { liveAi, isGeminiConfigured, extractGeminiErrorMessage } from './server/aiClient.ts';
import { withTimeout } from './server/aiProviders.ts';
import { loadPersistedStore } from './server/data/persistence.ts';
import { bibleStore } from './server/data/bibleStore.ts';
import { ServiceContextEngine } from './server/contextEngine.ts';
import { createDirectorRouter } from './server/aiDirectorRoutes.ts';

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();
  const jsonParser = express.json({ limit: '25mb' });
  app.use((req, res, next) => {
    if (req.path === '/api/bible/import-raw') return next();
    return jsonParser(req, res, next);
  });

  const persisted = loadPersistedStore();
  const contextEngine = new ServiceContextEngine(persisted);

  app.use('/api', createDirectorRouter(contextEngine));

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = http.createServer(app);

  // WebSocket bridge for real-time 16kHz PCM audio streaming to Gemini Live (with 2-3+ hr keepalive & auto-refresh)
  const wss = new WebSocketServer({ server, path: '/ws/live-audio', maxPayload: 4 * 1024 * 1024 });
  const ALLOWED_LIVE_MODELS = new Set(['gemini-3.5-transcribe-live', 'gemini-4-live']);
  const SESSION_REFRESH_MS = 9 * 60 * 1000; // Refresh proactively before Gemini Live's ~10-15 min limit

  wss.on('connection', async (clientWs: WebSocket, req) => {
    const sendJson = (obj: Record<string, unknown>) => {
      if (clientWs.readyState === WebSocket.OPEN) {
        try {
          clientWs.send(JSON.stringify(obj));
        } catch {
          // ignore send errors on closing socket
        }
      }
    };

    if (!isGeminiConfigured()) {
      sendJson({
        type: 'error',
        code: 'NO_GEMINI_KEY',
        message: 'GEMINI_API_KEY is not configured. Add it in your .env file or switch to another configured online model.',
      });
      return;
    }

    let requestedModel = 'gemini-3.5-transcribe-live';
    try {
      const parsedUrl = new URL(req.url || '/ws/live-audio', `http://127.0.0.1:${PORT}`);
      const m = parsedUrl.searchParams.get('model') || '';
      if (ALLOWED_LIVE_MODELS.has(m)) requestedModel = m;
    } catch {
      // default model
    }

    let liveSession: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;
    let isClosing = false;
    let missedPongs = 0;

    const cleanup = () => {
      if (isClosing) return;
      isClosing = true;
      if (heartbeatTimer) clearInterval(heartbeatTimer);
      if (refreshTimer) clearTimeout(refreshTimer);
      try {
        liveSession?.close();
      } catch {
        // Ignore close errors
      }
      liveSession = null;
    };

    const heartbeatTimer = setInterval(() => {
      if (clientWs.readyState !== WebSocket.OPEN) {
        cleanup();
        return;
      }
      if (missedPongs >= 2) {
        cleanup();
        try {
          clientWs.terminate();
        } catch {
          // ignore
        }
        return;
      }
      missedPongs += 1;
      try {
        clientWs.ping();
      } catch {
        cleanup();
      }
    }, 20_000);

    clientWs.on('pong', () => {
      missedPongs = 0;
    });

    const refreshTimer = setTimeout(() => {
      if (!isClosing && clientWs.readyState === WebSocket.OPEN) {
        sendJson({ type: 'reconnect', reason: 'session_refresh', model: requestedModel });
        cleanup();
        setTimeout(() => {
          try {
            clientWs.close(1012, 'Session refresh');
          } catch {
            // ignore
          }
        }, 150);
      }
    }, SESSION_REFRESH_MS);

    try {
      liveSession = await withTimeout(
        liveAi.live.connect({
          model: requestedModel,
          config: {
            responseModalities: [Modality.TEXT],
            inputAudioTranscription: {
              languageCodes: [],
            },
          },
          callbacks: {
            onmessage: (message: LiveServerMessage) => {
              const content = message.serverContent;
              if (content?.interimInputTranscription?.text) {
                sendJson({
                  type: 'interim',
                  text: content.interimInputTranscription.text,
                });
              }
              if (content?.inputTranscription?.text) {
                sendJson({
                  type: 'final',
                  text: content.inputTranscription.text,
                });
              }
            },
            onerror: (err) => {
              if (!isClosing) {
                sendJson({ type: 'error', message: String(err) });
              }
            },
            onclose: () => {
              if (!isClosing && clientWs.readyState === WebSocket.OPEN) {
                sendJson({ type: 'reconnect', reason: 'upstream_closed', model: requestedModel });
                cleanup();
                try {
                  clientWs.close(1012, 'Upstream closed');
                } catch {
                  // ignore
                }
              }
            },
          },
        }),
        15_000,
        'Gemini Live audio connection'
      );

      if (isClosing || clientWs.readyState !== WebSocket.OPEN) {
        try {
          liveSession?.close();
        } catch {
          // ignore
        }
        liveSession = null;
        return;
      }

      sendJson({ type: 'connected', model: requestedModel });
    } catch (err) {
      const mapped = extractGeminiErrorMessage(err);
      sendJson({ type: 'error', status: mapped.status, message: mapped.message });
      cleanup();
      return;
    }

    clientWs.on('message', (raw) => {
      try {
        const payload = JSON.parse(raw.toString()) as { type?: string; audio?: string };
        if (payload.type === 'ping') {
          missedPongs = 0;
          sendJson({ type: 'pong', ts: Date.now() });
          return;
        }
        if (payload.audio && liveSession && !isClosing) {
          liveSession.sendRealtimeInput({
            audio: { data: payload.audio, mimeType: 'audio/pcm;rate=16000' },
          });
        }
      } catch {
        // Ignore malformed frame
      }
    });

    clientWs.on('close', cleanup);
    clientWs.on('error', cleanup);
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`GLORYFLOW AI server listening on http://0.0.0.0:${PORT}`);
    // Pre-warm compact Bible quote/paraphrase index right after boot so first spoken verse detects in <15ms
    setTimeout(() => {
      try {
        bibleStore.warmQuoteIndex();
      } catch {
        // Non-fatal
      }
    }, 300);
  });
}

startServer();
