import crypto from 'crypto';
import { EventEmitter } from 'events';
import type { AgentBusEvent, AgentId, AgentRuntimeStatus } from '../shared/types.ts';

export type AgentEventType =
  | 'audio.session.started'
  | 'transcription.interim.updated'
  | 'transcription.segment.finalized'
  | 'transcription.provider.failed'
  | 'transcription.provider.switched'
  | 'transcription.standby.promoted'
  | 'scripture.candidate.detected'
  | 'scripture.match.scored'
  | 'scripture.broadcast.ready'
  | 'scripture.suggestion.updated'
  | 'sermon.analysis.started'
  | 'sermon.analysis.completed'
  | 'sermon.summary.updated'
  | 'sermon.punchline.detected'
  | 'sermon.keypoint.detected'
  | 'announcement.detected'
  | 'announcement.approved'
  | 'announcement.broadcast.triggered'
  | 'image.generation.started'
  | 'image.generation.completed'
  | 'image.generation.failed';

export function formatSessionElapsed(sessionStartMs: number, nowMs = Date.now()): string {
  const diffSec = Math.max(0, Math.floor((nowMs - sessionStartMs) / 1000));
  const hrs = Math.floor(diffSec / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  const secs = diffSec % 60;
  return `[${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}]`;
}

class AgentEventBus {
  private emitter = new EventEmitter();
  private recentEvents: AgentBusEvent[] = [];
  private dedupeTimestamps = new Map<string, number>();
  private sessionStartMs = Date.now();
  private sessionId = `session-${Date.now()}`;

  private agents: Record<AgentId, AgentRuntimeStatus> = {
    agent1_transcription: {
      id: 'agent1_transcription',
      name: 'Agent 1 · Transcription & Logger',
      role: 'Real-time cloud STT capture, [HH:MM:SS] timestamps, archive logging',
      status: 'standby',
      lastActivityAt: null,
      processedCount: 0,
      activeProvider: 'gemini-live',
      detail: 'Ready for live audio',
    },
    agent2_scripture: {
      id: 'agent2_scripture',
      name: 'Agent 2 · Scripture Matcher',
      role: 'Event-driven scripture detection, >=80% auto-broadcast routing',
      status: 'standby',
      lastActivityAt: null,
      processedCount: 0,
      activeProvider: 'local-bible-db',
      detail: '80% auto-route threshold active',
    },
    agent3_sermon: {
      id: 'agent3_sermon',
      name: 'Agent 3 · Sermon & Announcements',
      role: 'Periodic punchlines, outline, summary & contextual announcements',
      status: 'idle',
      lastActivityAt: null,
      processedCount: 0,
      activeProvider: 'gemini-4-hydrogen',
      detail: 'Scheduled every 5 min',
      nextRunAt: null,
    },
  };

  constructor() {
    this.emitter.setMaxListeners(40);
  }

  startNewSession(sessionId?: string) {
    this.sessionStartMs = Date.now();
    this.sessionId = sessionId || `session-${Date.now()}`;
    this.emit('audio.session.started', { sessionId: this.sessionId });
  }

  getSessionStartMs(): number {
    return this.sessionStartMs;
  }

  getSessionId(): string {
    return this.sessionId;
  }

  getElapsedFormatted(nowMs = Date.now()): string {
    return formatSessionElapsed(this.sessionStartMs, nowMs);
  }

  updateAgent(
    id: AgentId,
    patch: Partial<Omit<AgentRuntimeStatus, 'id' | 'name' | 'role'>> & { incrementCount?: boolean }
  ) {
    const current = this.agents[id];
    const { incrementCount, ...rest } = patch;
    this.agents[id] = {
      ...current,
      ...rest,
      processedCount: incrementCount ? current.processedCount + 1 : rest.processedCount ?? current.processedCount,
      lastActivityAt: rest.lastActivityAt ?? new Date().toISOString(),
    };
  }

  emit(
    type: AgentEventType,
    payload: Record<string, unknown> = {},
    opts?: { dedupeKey?: string; dedupeWindowMs?: number; sessionId?: string }
  ): AgentBusEvent | null {
    const now = Date.now();
    if (opts?.dedupeKey) {
      const windowMs = opts.dedupeWindowMs ?? 3500;
      const last = this.dedupeTimestamps.get(opts.dedupeKey);
      if (last && now - last < windowMs) {
        return null;
      }
      this.dedupeTimestamps.set(opts.dedupeKey, now);
      if (this.dedupeTimestamps.size > 200) {
        for (const [k, ts] of this.dedupeTimestamps.entries()) {
          if (now - ts > 15_000) this.dedupeTimestamps.delete(k);
        }
      }
    }

    const event: AgentBusEvent = {
      id: `evt-${now}-${crypto.randomBytes(3).toString('hex')}`,
      type,
      sessionId: opts?.sessionId || this.sessionId,
      timestamp: new Date(now).toISOString(),
      payload,
    };

    this.recentEvents.unshift(event);
    if (this.recentEvents.length > 80) {
      this.recentEvents.length = 80;
    }

    // Async non-blocking dispatch so listeners never stall transcription
    setImmediate(() => {
      this.emitter.emit(type, event);
      this.emitter.emit('*', event);
    });

    return event;
  }

  on(type: AgentEventType | '*', listener: (event: AgentBusEvent) => void): () => void {
    this.emitter.on(type, listener);
    return () => {
      this.emitter.off(type, listener);
    };
  }

  getStatusSnapshot(): {
    sessionId: string;
    sessionStartMs: number;
    elapsedFormatted: string;
    agents: AgentRuntimeStatus[];
    recentEvents: AgentBusEvent[];
  } {
    return {
      sessionId: this.sessionId,
      sessionStartMs: this.sessionStartMs,
      elapsedFormatted: this.getElapsedFormatted(),
      agents: [
        this.agents.agent1_transcription,
        this.agents.agent2_scripture,
        this.agents.agent3_sermon,
      ],
      recentEvents: this.recentEvents.slice(0, 25),
    };
  }
}

export const agentEventBus = new AgentEventBus();
