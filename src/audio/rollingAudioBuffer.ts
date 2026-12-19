/**
 * Circular Rolling Audio Buffer (16kHz 16-bit mono PCM)
 * Captures timestamped audio segments continuously and independently of any
 * individual speech-recognition model so failover/recovery replays missed
 * speech with overlap and zero dropped sermon audio.
 */

export interface AudioBufferChunk {
  chunkId: string;
  seq: number;
  startMs: number;
  endMs: number;
  sampleRate: number;
  samples: Int16Array;
}

export interface ReplayWindowResult {
  chunks: AudioBufferChunk[];
  merged: Int16Array;
  fromMs: number;
  toMs: number;
  durationMs: number;
}

export class RollingAudioBuffer {
  private readonly sampleRate: number;
  private readonly maxRetentionMs: number;
  private readonly targetChunkMs: number;
  private chunks: AudioBufferChunk[] = [];
  private currentSamples: Int16Array[] = [];
  private currentSampleCount = 0;
  private currentStartMs = 0;
  private seq = 0;
  private lastAudioMs = 0;
  private totalCapturedMs = 0;

  constructor(opts?: { sampleRate?: number; maxRetentionMs?: number; targetChunkMs?: number }) {
    this.sampleRate = opts?.sampleRate ?? 16000;
    this.maxRetentionMs = opts?.maxRetentionMs ?? 30_000; // 30s default ring buffer
    this.targetChunkMs = opts?.targetChunkMs ?? 2000; // 2s authoritative sub-chunks (fine replay resolution)
  }

  /**
   * Append live 16kHz Int16 PCM samples with an authoritative wall/session timestamp.
   */
  push(samples: Int16Array, endMs = Date.now()): AudioBufferChunk | null {
    if (!samples || samples.length === 0) return null;
    const chunkDurMs = (samples.length / this.sampleRate) * 1000;
    const startMs = Math.max(0, endMs - chunkDurMs);
    if (this.currentSampleCount === 0) {
      this.currentStartMs = startMs;
    }
    // Copy so caller mutations can never corrupt buffered audio
    const copy = new Int16Array(samples.length);
    copy.set(samples);
    this.currentSamples.push(copy);
    this.currentSampleCount += copy.length;
    this.lastAudioMs = endMs;
    this.totalCapturedMs += chunkDurMs;

    const currentDurMs = (this.currentSampleCount / this.sampleRate) * 1000;
    if (currentDurMs >= this.targetChunkMs) {
      return this.sealCurrentChunk(endMs);
    }
    return null;
  }

  private sealCurrentChunk(endMs: number): AudioBufferChunk {
    const merged = new Int16Array(this.currentSampleCount);
    let offset = 0;
    for (const part of this.currentSamples) {
      merged.set(part, offset);
      offset += part.length;
    }
    this.seq += 1;
    const chunk: AudioBufferChunk = {
      chunkId: `aud-${this.seq}-${Math.round(this.currentStartMs)}`,
      seq: this.seq,
      startMs: Math.round(this.currentStartMs),
      endMs: Math.round(endMs),
      sampleRate: this.sampleRate,
      samples: merged,
    };
    this.currentSamples = [];
    this.currentSampleCount = 0;
    this.chunks.push(chunk);
    this.prune(endMs);
    return chunk;
  }

  private prune(nowMs: number) {
    const cutoff = nowMs - this.maxRetentionMs;
    while (this.chunks.length > 0 && this.chunks[0].endMs < cutoff) {
      this.chunks.shift();
    }
  }

  /**
   * Flush any open partial chunk into the ring buffer (e.g. right before failover replay).
   */
  flushPartial(nowMs = this.lastAudioMs || Date.now()): AudioBufferChunk | null {
    if (this.currentSampleCount === 0) return null;
    return this.sealCurrentChunk(nowMs);
  }

  /**
   * Returns contiguous audio starting at (fromAudioMs - overlapMs) up to the latest captured sample.
   * Used when a secondary transcription model takes over after a primary stall or crash.
   */
  getReplayWindow(fromAudioMs: number, overlapMs = 2000, maxWindowMs = 20_000): ReplayWindowResult {
    this.flushPartial();
    const latestMs = this.lastAudioMs || Date.now();
    const targetStart = Math.max(latestMs - maxWindowMs, Math.max(0, fromAudioMs - overlapMs));
    const selected = this.chunks.filter((c) => c.endMs >= targetStart);
    if (selected.length === 0) {
      return {
        chunks: [],
        merged: new Int16Array(0),
        fromMs: latestMs,
        toMs: latestMs,
        durationMs: 0,
      };
    }

    let totalLen = 0;
    for (const c of selected) totalLen += c.samples.length;
    const merged = new Int16Array(totalLen);
    let offset = 0;
    for (const c of selected) {
      merged.set(c.samples, offset);
      offset += c.samples.length;
    }
    const fromMs = selected[0].startMs;
    const toMs = selected[selected.length - 1].endMs;
    return {
      chunks: selected,
      merged,
      fromMs,
      toMs,
      durationMs: Math.max(0, toMs - fromMs),
    };
  }

  getStats(): { chunkCount: number; durationSec: number; lastAudioMs: number; totalCapturedSec: number } {
    const partialMs = (this.currentSampleCount / this.sampleRate) * 1000;
    const sealedMs = this.chunks.reduce((acc, c) => acc + Math.max(0, c.endMs - c.startMs), 0);
    return {
      chunkCount: this.chunks.length + (this.currentSampleCount > 0 ? 1 : 0),
      durationSec: Math.round(((sealedMs + partialMs) / 1000) * 10) / 10,
      lastAudioMs: Math.round(this.lastAudioMs),
      totalCapturedSec: Math.round(this.totalCapturedMs / 1000),
    };
  }

  clear() {
    this.chunks = [];
    this.currentSamples = [];
    this.currentSampleCount = 0;
    this.lastAudioMs = 0;
    this.totalCapturedMs = 0;
  }
}

/**
 * Lightweight normalized text overlap helper to avoid duplicating text produced
 * during overlapping audio replay across model failovers.
 */
export function deduplicateOverlapText(existingTail: string, incoming: string): string {
  const prevWords = (existingTail || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\s']/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  const nextRawWords = (incoming || '').trim().split(/\s+/).filter(Boolean);
  if (prevWords.length === 0 || nextRawWords.length === 0) return (incoming || '').trim();

  const nextNorm = nextRawWords.map((w) => w.toLowerCase().replace(/[^a-z0-9']/g, ''));
  const maxCheck = Math.min(18, prevWords.length, nextNorm.length);

  // 1. Check exact suffix-to-prefix overlap (longest first)
  for (let len = maxCheck; len >= 2; len--) {
    const tailSlice = prevWords.slice(-len);
    const headSlice = nextNorm.slice(0, len);
    let matches = 0;
    for (let i = 0; i < len; i++) {
      if (tailSlice[i] === headSlice[i]) matches++;
    }
    if (matches === len || (len >= 4 && matches / len >= 0.8)) {
      return nextRawWords.slice(len).join(' ').trim();
    }
  }

  // 2. If entire incoming phrase is contained inside recent tail words, drop it completely
  const joinedPrev = prevWords.join(' ');
  const joinedNext = nextNorm.join(' ');
  if (joinedNext.length >= 12 && joinedPrev.includes(joinedNext)) {
    return '';
  }

  return nextRawWords.join(' ').trim();
}
