// Audio utilities for Gemini Live API (16kHz PCM input, 24kHz PCM gapless playback)

// Area-average of samples over a fractional range [start, end). Each sample covers
// the unit interval [k, k + 1), so partial samples at the edges are weighted by how
// much of the output window they cover. This is a simple anti-alias low-pass and
// keeps the output pitch-correct for any input rate (44.1 kHz, 48 kHz, 32 kHz, ...).
function averageRange(samples: Float32Array, start: number, end: number): number {
  const span = end - start;
  if (span <= 0) return 0;
  let sum = 0;
  const first = Math.max(0, Math.floor(start));
  const last = Math.min(samples.length - 1, Math.ceil(end) - 1);
  for (let k = first; k <= last; k++) {
    const lo = Math.max(start, k);
    const hi = Math.min(end, k + 1);
    if (hi > lo) sum += samples[k] * (hi - lo);
  }
  return sum / span;
}

export function downsampleTo16k(
  input: Float32Array,
  sourceSampleRate: number,
): Float32Array {
  if (sourceSampleRate === 16000) return input;
  const ratio = sourceSampleRate / 16000;
  const outputLength = Math.max(0, Math.floor(input.length / ratio));
  const output = new Float32Array(outputLength);
  for (let i = 0; i < outputLength; i++) {
    output[i] = averageRange(input, i * ratio, (i + 1) * ratio);
  }
  return output;
}

/**
 * Streaming 16 kHz resampler for live audio. Keeps the fractional read position and
 * leftover samples between buffers, so consecutive ScriptProcessor blocks join
 * without a seam. Vosk models expect exactly 16 kHz mono audio.
 */
export class StreamingResampler16k {
  private readonly ratio: number;
  private carry = new Float32Array(0);
  private phase = 0;

  constructor(sourceSampleRate: number) {
    this.ratio = sourceSampleRate > 0 ? sourceSampleRate / 16000 : 1;
  }

  push(input: Float32Array): Float32Array {
    if (Math.abs(this.ratio - 1) < 1e-9) return input;
    if (input.length === 0) return new Float32Array(0);

    const merged = new Float32Array(this.carry.length + input.length);
    merged.set(this.carry, 0);
    merged.set(input, this.carry.length);

    const outputLength = Math.max(0, Math.floor((merged.length - this.phase) / this.ratio));
    const output = new Float32Array(outputLength);
    for (let i = 0; i < outputLength; i++) {
      const start = this.phase + i * this.ratio;
      output[i] = averageRange(merged, start, start + this.ratio);
    }

    const nextPos = this.phase + outputLength * this.ratio;
    const consumed = Math.floor(nextPos);
    this.phase = nextPos - consumed;
    const keep = Math.max(0, Math.min(merged.length, consumed));
    this.carry = keep < merged.length ? merged.slice(keep) : new Float32Array(0);
    return output;
  }

  flush(): Float32Array {
    if (Math.abs(this.ratio - 1) < 1e-9) return new Float32Array(0);
    const remaining = this.carry.length - this.phase;
    if (remaining <= 0.5) {
      this.carry = new Float32Array(0);
      this.phase = 0;
      return new Float32Array(0);
    }
    const out = new Float32Array(1);
    out[0] = averageRange(
      this.carry,
      this.phase,
      Math.min(this.carry.length, this.phase + this.ratio),
    );
    this.carry = new Float32Array(0);
    this.phase = 0;
    return out;
  }
}

export function float32ToBase64Pcm16(float32: Float32Array): string {
  const int16 = new Int16Array(float32.length);
  for (let i = 0; i < float32.length; i++) {
    const clamped = Math.max(-1, Math.min(1, float32[i]));
    int16[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
  }
  const bytes = new Uint8Array(int16.buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export class Pcm24kPlaybackQueue {
  private ctx: AudioContext | null = null;
  private nextStartTime = 0;
  private activeSources = new Set<AudioBufferSourceNode>();

  private ensureContext(): AudioContext {
    if (!this.ctx || this.ctx.state === 'closed') {
      this.ctx = new AudioContext({ sampleRate: 24000 });
      this.nextStartTime = this.ctx.currentTime;
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  enqueueBase64(base64Pcm: string): void {
    const ctx = this.ensureContext();
    const binary = atob(base64Pcm);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }

    const sampleCount = Math.floor(bytes.byteLength / 2);
    if (sampleCount === 0) return;

    const view = new DataView(bytes.buffer);
    const float32 = new Float32Array(sampleCount);
    for (let i = 0; i < sampleCount; i++) {
      float32[i] = view.getInt16(i * 2, true) / 32768;
    }

    const buffer = ctx.createBuffer(1, sampleCount, 24000);
    buffer.copyToChannel(float32, 0);

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);

    const startAt = Math.max(ctx.currentTime + 0.02, this.nextStartTime);
    source.start(startAt);
    this.nextStartTime = startAt + buffer.duration;

    this.activeSources.add(source);
    source.onended = () => {
      this.activeSources.delete(source);
    };
  }

  interrupt(): void {
    for (const src of this.activeSources) {
      try {
        src.stop();
      } catch {
        // Ignore already stopped
      }
    }
    this.activeSources.clear();
    if (this.ctx) {
      this.nextStartTime = this.ctx.currentTime;
    }
  }

  close(): void {
    this.interrupt();
    if (this.ctx && this.ctx.state !== 'closed') {
      void this.ctx.close();
    }
    this.ctx = null;
  }
}

export function formatDurationClock(totalSeconds: number): string {
  const abs = Math.abs(Math.round(totalSeconds));
  const hrs = Math.floor(abs / 3600);
  const mins = Math.floor((abs % 3600) / 60);
  const secs = abs % 60;
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  if (hrs > 0) {
    return `${hrs}:${mm}:${ss}`;
  }
  return `${mm}:${ss}`;
}
