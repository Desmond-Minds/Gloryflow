import type {
  FailoverEventEntry,
  TranscriptEntry,
  TranscriptionSupervisorStatus,
} from '../shared/types.ts';

function tokenizeNormalized(text: string): string[] {
  return (text || '')
    .toLowerCase()
    .replace(/[^a-z0-9'\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

/**
 * Strips duplicated leading words when overlapping audio from a failover replay
 * repeats the tail of the last confirmed transcript segment.
 */
export function trimOverlappingPrefix(previousText: string, incomingText: string): string {
  const prev = tokenizeNormalized(previousText);
  const rawNext = (incomingText || '').trim().split(/\s+/).filter(Boolean);
  if (prev.length === 0 || rawNext.length === 0) return (incomingText || '').trim();
  const next = rawNext.map((w) => w.toLowerCase().replace(/[^a-z0-9']/g, ''));

  const maxCheck = Math.min(18, prev.length, next.length);
  for (let len = maxCheck; len >= 2; len--) {
    const tail = prev.slice(-len);
    const head = next.slice(0, len);
    let hits = 0;
    for (let i = 0; i < len; i++) {
      if (tail[i] === head[i]) hits++;
    }
    if (hits === len || (len >= 4 && hits / len >= 0.8)) {
      return rawNext.slice(len).join(' ').trim();
    }
  }
  const prevStr = prev.join(' ');
  const nextStr = next.join(' ');
  if (nextStr.length >= 12 && prevStr.includes(nextStr)) {
    return '';
  }
  return rawNext.join(' ').trim();
}

export class TranscriptManager {
  private failoverEvents: FailoverEventEntry[] = [];
  private activeEngine = 'faster-whisper-base';
  private primaryEngine = 'faster-whisper-base';
  private standbyEngine: string | null = 'windows-os-speech';
  private failoverCount = 0;
  private bufferDurationSec = 0;
  private bufferChunkCount = 0;
  private lastConfirmedAudioMs = 0;
  private latencySamples: number[] = [];
  private lastFailoverAt: string | null = null;
  private lastFailoverReason: string | null = null;
  private backgroundVerificationActive = true;
  private contextualCorrectionActive = true;

  /**
   * Deduplicate incoming segment against the last few chronologically confirmed entries
   * using authoritative audio timestamps when provided, falling back to recent-window text overlap.
   */
  deduplicateIncoming(
    existing: TranscriptEntry[],
    incomingText: string,
    opts?: { startMs?: number; endMs?: number }
  ): { text: string; wasDeduplicated: boolean } {
    const clean = (incomingText || '').trim();
    if (!clean) return { text: '', wasDeduplicated: true };

    const recent = existing.slice(-4);
    for (let i = recent.length - 1; i >= 0; i--) {
      const prev = recent[i];
      const hasTs = typeof opts?.startMs === 'number' && typeof prev.endMs === 'number';
      const tsOverlaps = hasTs ? opts!.startMs! <= prev.endMs! + 3500 : true;
      if (!tsOverlaps) continue;

      const trimmed = trimOverlappingPrefix(prev.rawText || prev.text, clean);
      if (!trimmed) {
        return { text: '', wasDeduplicated: true };
      }
      if (trimmed !== clean) {
        return { text: trimmed, wasDeduplicated: true };
      }
    }
    return { text: clean, wasDeduplicated: false };
  }

  /**
   * Non-destructively merges a refined/secondary transcript upgrade onto an existing entry.
   * Never lets a lower-confidence background pass overwrite a better confirmed segment.
   */
  applyRefinement(
    entry: TranscriptEntry,
    refinedText: string,
    opts?: { engineId?: string; confidence?: number }
  ): { updated: boolean; entry: TranscriptEntry } {
    const clean = (refinedText || '').trim();
    if (!clean) return { updated: false, entry };

    const existingConf = typeof entry.confidence === 'number' ? entry.confidence : 0.72;
    const incomingConf = typeof opts?.confidence === 'number' ? opts.confidence : 0.88;

    // Preserve original rawText before any refinement
    if (!entry.rawText) {
      entry.rawText = entry.text;
    }

    const isSignificantlyLower = incomingConf + 0.05 < existingConf;
    if ((incomingConf + 0.01 < existingConf && entry.segmentStatus === 'refined') || isSignificantlyLower) {
      const alts = new Set(entry.alternatives || []);
      if (clean !== entry.text) alts.add(clean);
      entry.alternatives = Array.from(alts).slice(0, 4);
      return { updated: false, entry };
    }

    if (clean !== entry.text) {
      const alts = new Set(entry.alternatives || []);
      alts.add(entry.text);
      entry.alternatives = Array.from(alts).slice(0, 4);
      entry.text = clean;
      entry.confidence = incomingConf;
      entry.segmentStatus = 'refined';
      if (opts?.engineId) entry.engineId = opts.engineId;
      return { updated: true, entry };
    }

    entry.confidence = Math.max(existingConf, incomingConf);
    entry.segmentStatus = 'confirmed';
    return { updated: false, entry };
  }

  /**
   * Attaches non-destructive contextual AI correction alongside the raw verbatim text.
   */
  applyContextualCorrection(
    entry: TranscriptEntry,
    correction: string,
    reason: string
  ): boolean {
    const clean = (correction || '').trim();
    if (!clean || clean === entry.text) return false;
    if (!entry.rawText) {
      entry.rawText = entry.text;
    }
    entry.contextualCorrection = clean;
    entry.correctionReason = reason;
    return true;
  }

  recordConfirmedAudio(audioMs: number, latencyMs?: number, engineId?: string) {
    if (Number.isFinite(audioMs) && audioMs > this.lastConfirmedAudioMs) {
      this.lastConfirmedAudioMs = Math.round(audioMs);
    }
    if (typeof latencyMs === 'number' && Number.isFinite(latencyMs) && latencyMs >= 0) {
      this.latencySamples.push(Math.round(latencyMs));
      if (this.latencySamples.length > 40) this.latencySamples.shift();
    }
    if (engineId) this.activeEngine = engineId;
  }

  recordBufferStats(stats: { durationSec?: number; chunkCount?: number }) {
    if (typeof stats.durationSec === 'number' && Number.isFinite(stats.durationSec)) {
      this.bufferDurationSec = Math.max(0, Math.round(stats.durationSec * 10) / 10);
    }
    if (typeof stats.chunkCount === 'number' && Number.isFinite(stats.chunkCount)) {
      this.bufferChunkCount = Math.max(0, Math.round(stats.chunkCount));
    }
  }

  recordFailoverEvent(ev: Omit<FailoverEventEntry, 'id' | 'timestamp'>): FailoverEventEntry {
    const entry: FailoverEventEntry = {
      id: `fo-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toISOString(),
      ...ev,
    };
    this.failoverCount += 1;
    this.activeEngine = ev.toEngine;
    this.lastFailoverAt = entry.timestamp;
    this.lastFailoverReason = entry.reason;
    this.failoverEvents = [entry, ...this.failoverEvents].slice(0, 25);
    return entry;
  }

  setConfig(cfg: {
    primaryEngine?: string;
    standbyEngine?: string | null;
    activeEngine?: string;
    backgroundVerificationActive?: boolean;
    contextualCorrectionActive?: boolean;
  }) {
    if (cfg.primaryEngine) this.primaryEngine = cfg.primaryEngine;
    if (cfg.standbyEngine !== undefined) this.standbyEngine = cfg.standbyEngine;
    if (cfg.activeEngine) this.activeEngine = cfg.activeEngine;
    if (typeof cfg.backgroundVerificationActive === 'boolean') {
      this.backgroundVerificationActive = cfg.backgroundVerificationActive;
    }
    if (typeof cfg.contextualCorrectionActive === 'boolean') {
      this.contextualCorrectionActive = cfg.contextualCorrectionActive;
    }
  }

  getStatus(): TranscriptionSupervisorStatus {
    const avgLatencyMs =
      this.latencySamples.length > 0
        ? Math.round(this.latencySamples.reduce((a, b) => a + b, 0) / this.latencySamples.length)
        : 0;
    return {
      activeEngine: this.activeEngine,
      standbyEngine: this.standbyEngine,
      primaryEngine: this.primaryEngine,
      failoverCount: this.failoverCount,
      bufferDurationSec: this.bufferDurationSec,
      bufferChunkCount: this.bufferChunkCount,
      lastConfirmedAudioMs: this.lastConfirmedAudioMs,
      avgLatencyMs,
      lastFailoverAt: this.lastFailoverAt,
      lastFailoverReason: this.lastFailoverReason,
      backgroundVerificationActive: this.backgroundVerificationActive,
      contextualCorrectionActive: this.contextualCorrectionActive,
      recentEvents: this.failoverEvents.slice(0, 10),
    };
  }

  resetSession() {
    this.failoverEvents = [];
    this.failoverCount = 0;
    this.bufferDurationSec = 0;
    this.bufferChunkCount = 0;
    this.lastConfirmedAudioMs = 0;
    this.latencySamples = [];
    this.lastFailoverAt = null;
    this.lastFailoverReason = null;
  }
}

export const transcriptManager = new TranscriptManager();
