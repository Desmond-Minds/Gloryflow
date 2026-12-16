import 'dotenv/config';
import http from 'http';
import path from 'path';
import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import { Modality, type LiveServerMessage } from '@google/genai';
import { liveAi, isGeminiConfigured, extractGeminiErrorMessage } from './server/aiClient.ts';
import { loadPersistedStore } from './server/data/persistence.ts';
import { ServiceContextEngine } from './server/contextEngine.ts';
import { createDirectorRouter } from './server/aiDirectorRoutes.ts';

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '15mb' }));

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

  // WebSocket bridge for real-time 16kHz PCM audio streaming to Gemini Live Transcribe
  const wss = new WebSocketServer({ server, path: '/ws/live-audio' });

  wss.on('connection', async (clientWs: WebSocket) => {
    if (!isGeminiConfigured()) {
      clientWs.send(
        JSON.stringify({
          type: 'error',
          message: 'GEMINI_API_KEY is not configured in Settings > Secrets. Using browser/local audio fallback.',
        })
      );
      return;
    }

    let liveSession: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;
    try {
      liveSession = await liveAi.live.connect({
        model: 'gemini-3.5-transcribe-live',
        config: {
          responseModalities: [Modality.TEXT],
          inputAudioTranscription: {
            languageCodes: [],
          },
        },
        callbacks: {
          onmessage: (message: LiveServerMessage) => {
            const content = message.serverContent;
            if (content?.interimInputTranscription?.text && clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(
                JSON.stringify({
                  type: 'interim',
                  text: content.interimInputTranscription.text,
                })
              );
            }
            if (content?.inputTranscription?.text && clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(
                JSON.stringify({
                  type: 'final',
                  text: content.inputTranscription.text,
                })
              );
            }
          },
          onerror: (err) => {
            if (clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(JSON.stringify({ type: 'error', message: String(err) }));
            }
          },
        },
      });

      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify({ type: 'connected', model: 'gemini-3.5-transcribe-live' }));
      }
    } catch (err) {
      const mapped = extractGeminiErrorMessage(err);
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify({ type: 'error', message: mapped.message }));
      }
      return;
    }

    clientWs.on('message', (raw) => {
      if (!liveSession) return;
      try {
        const payload = JSON.parse(raw.toString()) as { audio?: string };
        if (payload.audio) {
          liveSession.sendRealtimeInput({
            audio: { data: payload.audio, mimeType: 'audio/pcm;rate=16000' },
          });
        }
      } catch {
        // Ignore malformed frame
      }
    });

    clientWs.on('close', () => {
      try {
        liveSession?.close();
      } catch {
        // Ignore close errors
      }
    });
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`GLORYFLOW AI server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
