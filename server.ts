import 'dotenv/config';
import http from 'http';
import path from 'path';
import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import { agentEventBus } from './server/agentEventBus.ts';
import { attachGeminiLiveTranscriptionHandler } from './server/geminiLiveTranscriptionService.ts';
import { loadPersistedStore } from './server/data/persistence.ts';
import { bibleStore } from './server/data/bibleStore.ts';
import { ServiceContextEngine } from './server/contextEngine.ts';
import { createDirectorRouter } from './server/aiDirectorRoutes.ts';
import { hotStandbyOrchestrator } from './server/hotStandbyOrchestrator.ts';
import { CHURCH_NIGERIAN_VOCAB_HINTS, sttProviderManager } from './server/sttProviderManager.ts';
import type { SttProviderId } from './shared/types.ts';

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

  // Two WebSocket endpoints mounted cleanly via noServer upgrade routing so neither conflicts:
  // 1) /ws/live-audio   — Primary Gemini Live streaming bridge
  // 2) /ws/hot-standby  — Zero-cold-start handoff claiming pre-warmed Deepgram/Gemini standby sockets
  const wss = new WebSocketServer({ noServer: true, maxPayload: 4 * 1024 * 1024 });
  const hotStandbyWss = new WebSocketServer({ noServer: true, maxPayload: 4 * 1024 * 1024 });

  server.on('upgrade', (request, socket, head) => {
    try {
      const parsed = new URL(request.url || '/', `http://127.0.0.1:${PORT}`);
      if (parsed.pathname === '/ws/live-audio') {
        wss.handleUpgrade(request, socket, head, (ws) => {
          wss.emit('connection', ws, request);
        });
      } else if (parsed.pathname === '/ws/hot-standby') {
        hotStandbyWss.handleUpgrade(request, socket, head, (ws) => {
          hotStandbyWss.emit('connection', ws, request);
        });
      }
    } catch {
      socket.destroy();
    }
  });

  attachGeminiLiveTranscriptionHandler(wss, { port: PORT });

  // Zero-cold-start Hot-Standby WebSocket handoff (claims pre-warmed Deepgram Nova-3 or Gemini Live socket)
  hotStandbyWss.on('connection', async (clientWs: WebSocket, req) => {
    const sendJson = (obj: Record<string, unknown>) => {
      if (clientWs.readyState === WebSocket.OPEN) {
        try {
          clientWs.send(JSON.stringify(obj));
        } catch {
          // ignore
        }
      }
    };

    let targetProvider: SttProviderId = 'deepgram-nova3';
    try {
      const parsedUrl = new URL(req.url || '/ws/hot-standby', `http://127.0.0.1:${PORT}`);
      const p = parsedUrl.searchParams.get('provider') || '';
      if (p === 'deepgram-nova3' || p === 'gemini-live') {
        targetProvider = p;
      }
    } catch {
      // default deepgram-nova3
    }

    const handoffStart = Date.now();
    let isClosing = false;
    let claimed = hotStandbyOrchestrator.claimHotStandbySession(targetProvider);
    let wasPrewarmed = Boolean(claimed);

    // If not already pre-warmed (e.g. cold backup), open on demand seamlessly
    if (!claimed && targetProvider === 'deepgram-nova3') {
      const apiKey = process.env.DEEPGRAM_API_KEY?.trim();
      if (!apiKey) {
        sendJson({ type: 'error', code: 'NO_DEEPGRAM_KEY', message: 'DEEPGRAM_API_KEY not configured.' });
        clientWs.close();
        return;
      }
      const dgModel = sttProviderManager.getModelForProvider('deepgram-nova3') || 'nova-3';
      const params = new URLSearchParams({
        model: dgModel,
        encoding: 'linear16',
        sample_rate: '16000',
        channels: '1',
        language: 'en',
        smart_format: 'true',
        punctuate: 'true',
        interim_results: 'true',
      });
      for (const term of CHURCH_NIGERIAN_VOCAB_HINTS.slice(0, 18)) {
        params.append('keyterm', term);
      }
      const dgWs = new WebSocket(`wss://api.deepgram.com/v1/listen?${params.toString()}`, {
        headers: { Authorization: `Token ${apiKey}` },
        handshakeTimeout: 8_000,
      });
      try {
        await new Promise<void>((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error('Deepgram WS connect timed out')), 8_500);
          dgWs.once('open', () => {
            clearTimeout(timer);
            resolve();
          });
          dgWs.once('error', (err) => {
            clearTimeout(timer);
            reject(err);
          });
        });
        claimed = {
          providerId: 'deepgram-nova3',
          kind: 'deepgram-ws',
          model: dgModel,
          openedAt: Date.now(),
          lastHeartbeatAt: Date.now(),
          ws: dgWs,
          close: () => {
            try {
              if (dgWs.readyState === WebSocket.OPEN) {
                dgWs.send(JSON.stringify({ type: 'CloseStream' }));
              }
              dgWs.close();
            } catch {
              // ignore
            }
          },
        };
        dgWs.on('message', (raw) => {
          try {
            const data = JSON.parse(raw.toString()) as {
              is_final?: boolean;
              channel?: { alternatives?: Array<{ transcript?: string }> };
            };
            const txt = data.channel?.alternatives?.[0]?.transcript?.trim();
            if (txt) {
              claimed?.onExternalMessage?.({ type: data.is_final ? 'final' : 'interim', text: txt });
            }
          } catch {
            // ignore
          }
        });
        dgWs.on('close', () => claimed?.onExternalMessage?.({ type: 'close' }));
        dgWs.on('error', (err) => claimed?.onExternalMessage?.({ type: 'error', message: String(err) }));
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        sttProviderManager.recordFailure('deepgram-nova3', msg);
        sendJson({ type: 'error', message: msg });
        clientWs.close();
        return;
      }
    }

    if (!claimed) {
      sendJson({ type: 'error', message: `Unable to attach hot standby for ${targetProvider}` });
      clientWs.close();
      return;
    }

    const activeSession = claimed;
    const cleanup = () => {
      if (isClosing) return;
      isClosing = true;
      activeSession.onExternalMessage = undefined;
      activeSession.close();
    };

    activeSession.onExternalMessage = (msg) => {
      if (isClosing || clientWs.readyState !== WebSocket.OPEN) return;
      if (msg.type === 'interim' && msg.text) {
        sendJson({
          type: 'interim',
          text: msg.text,
          elapsedFormatted: agentEventBus.getElapsedFormatted(),
          providerId: targetProvider,
        });
      } else if (msg.type === 'final' && msg.text) {
        sttProviderManager.recordSuccess(targetProvider);
        hotStandbyOrchestrator.recordActiveHeartbeat(targetProvider, { receivedTranscript: true });
        const reconciled = hotStandbyOrchestrator.reconcileTranscriptSegment({
          providerId: targetProvider,
          text: msg.text,
        });
        if (reconciled.accepted && reconciled.trimmedText) {
          sendJson({
            type: 'final',
            text: reconciled.trimmedText,
            elapsedFormatted: agentEventBus.getElapsedFormatted(),
            providerId: targetProvider,
            overlapWordsRemoved: reconciled.overlapWordsRemoved,
          });
        }
      } else if (msg.type === 'error') {
        sttProviderManager.recordFailure(targetProvider, msg.message || 'Upstream hot-standby error');
        sendJson({ type: 'error', message: msg.message || 'Upstream standby error' });
      } else if (msg.type === 'close') {
        sendJson({ type: 'reconnect', reason: 'upstream_closed', providerId: targetProvider });
        cleanup();
        try {
          clientWs.close(1012, 'Upstream closed');
        } catch {
          // ignore
        }
      }
    };

    const handoffMs = Math.max(1, Date.now() - handoffStart);
    sttProviderManager.recordSuccess(targetProvider, handoffMs);
    sttProviderManager.setActiveSttProvider(
      targetProvider,
      wasPrewarmed ? `Instant Hot-Standby handoff (${handoffMs} ms)` : `Warm/Cold stream connected (${handoffMs} ms)`
    );
    hotStandbyOrchestrator.recordActiveHeartbeat(targetProvider, { latencyMs: handoffMs });
    // Replenish replacement standby provider in the background
    void hotStandbyOrchestrator.prewarmStandbyPool({
      sessionId: agentEventBus.getSessionId(),
      activeProviderId: targetProvider,
    });
    agentEventBus.updateAgent('agent1_transcription', {
      status: 'active',
      activeProvider: targetProvider,
      detail: `${wasPrewarmed ? 'Hot-Standby promoted' : 'Streaming'} ${sttProviderManager.getProviderLabel(targetProvider)} (${handoffMs} ms)`,
    });
    sendJson({
      type: 'connected',
      providerId: targetProvider,
      model: activeSession.model,
      handoffMs,
      wasPrewarmed,
    });

    clientWs.on('message', (raw) => {
      if (isClosing) return;
      try {
        const payload = JSON.parse(raw.toString()) as { type?: string; audio?: string };
        if (payload.type === 'ping') {
          hotStandbyOrchestrator.recordActiveHeartbeat(targetProvider);
          sendJson({ type: 'pong', ts: Date.now() });
          return;
        }
        if (payload.audio) {
          if (activeSession.kind === 'deepgram-ws' && activeSession.ws?.readyState === WebSocket.OPEN) {
            const pcmBuf = Buffer.from(payload.audio, 'base64');
            activeSession.ws.send(pcmBuf);
          } else if (activeSession.kind === 'gemini-live' && activeSession.geminiSession) {
            activeSession.geminiSession.sendRealtimeInput({
              audio: { data: payload.audio, mimeType: 'audio/pcm;rate=16000' },
            });
          }
        }
      } catch {
        // ignore malformed frame
      }
    });

    clientWs.on('close', cleanup);
    clientWs.on('error', cleanup);
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`GLORYFLOW AI server listening on http://0.0.0.0:${PORT}`);
    // Warm Bible quote/paraphrase index gently AFTER the desktop UI has loaded and painted
    setTimeout(() => {
      try {
        bibleStore.warmQuoteIndex();
      } catch {
        // Non-fatal
      }
    }, 6000);
  });
}

startServer();
