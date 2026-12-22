import React, { useEffect, useRef } from 'react';
import { Mic } from 'lucide-react';

interface LiveMicWaveformProps {
  /** True while actively capturing audio */
  active: boolean;
  /** True while establishing the mic/session connection */
  connecting?: boolean;
  /** Optional getter for a live Web Audio AnalyserNode */
  getAnalyser?: () => AnalyserNode | null;
  /** Optional getter for current normalized audio level (0..1), e.g., streamed audio clip */
  getFallbackLevel?: () => number;
  /** Visual variant: 'button' replaces the circle inside Stop Mic, 'bar' is the full monitor strip, 'compact' is inside the empty queue box */
  variant?: 'bar' | 'compact' | 'button';
  className?: string;
}

interface ReactiveMicBadgeProps {
  active: boolean;
  getAnalyser?: () => AnalyserNode | null;
  getFallbackLevel?: () => number;
  className?: string;
}

interface AudioMetrics {
  /** Noise-gated vocal loudness (0..1) */
  amplitude: number;
  /** Spectral centroid across speech range (0 = low pitch/vowels, 1 = bright/consonants) */
  centroidNorm: number;
  /** Low-mid vocal band energy (0..1) */
  lowEnergy: number;
  /** Mid-high vocal presence energy (0..1) */
  highEnergy: number;
  /** True when live audio exceeds silence floor */
  isSpeaking: boolean;
}

/**
 * Computes noise-gated loudness, spectral centroid, and per-band energy
 * across the human speech spectrum (~100 Hz – ~4.2 kHz).
 */
function sampleAudioMetrics(
  analyser: AnalyserNode | null,
  freqBufRef: { current: Uint8Array<ArrayBuffer> | null },
  timeBufRef: { current: Uint8Array<ArrayBuffer> | null },
  fallbackLevel: number,
): { metrics: AudioMetrics; freqBuf: Uint8Array<ArrayBuffer> | null; maxBin: number } {
  if (!analyser) {
    const amp = Math.max(0, Math.min(1, fallbackLevel));
    return {
      metrics: {
        amplitude: amp,
        centroidNorm: 0.5,
        lowEnergy: amp,
        highEnergy: amp * 0.8,
        isSpeaking: amp > 0.04,
      },
      freqBuf: null,
      maxBin: 0,
    };
  }

  const binCount = analyser.frequencyBinCount;
  if (!freqBufRef.current || freqBufRef.current.length !== binCount) {
    freqBufRef.current = new Uint8Array(new ArrayBuffer(binCount));
  }
  if (!timeBufRef.current || timeBufRef.current.length !== binCount) {
    timeBufRef.current = new Uint8Array(new ArrayBuffer(binCount));
  }

  const freqBuf = freqBufRef.current;
  const timeBuf = timeBufRef.current;
  analyser.getByteFrequencyData(freqBuf);
  analyser.getByteTimeDomainData(timeBuf);

  // Time-domain RMS gives crisp, syllable-accurate amplitude independent of FFT floor
  let sqSum = 0;
  for (let i = 0; i < timeBuf.length; i++) {
    const sample = (timeBuf[i] - 128) / 128;
    sqSum += sample * sample;
  }
  const rawRms = Math.sqrt(sqSum / Math.max(1, timeBuf.length));
  // Subtle noise gate so quiet room hum settles cleanly to crisp dots
  const gatedRms = Math.max(0, (rawRms - 0.012) / 0.16);
  const amplitude = Math.min(1, Math.pow(gatedRms, 0.82));

  // Focus spectral analysis on speech range (~100 Hz – ~4.2 kHz)
  const nyquist = analyser.context.sampleRate / 2;
  const minBin = Math.max(1, Math.floor((100 / nyquist) * binCount));
  const maxBin = Math.min(binCount - 1, Math.max(minBin + 4, Math.floor((4200 / nyquist) * binCount)));

  let weightedSum = 0;
  let totalWeight = 0;
  let lowSum = 0;
  let lowCount = 0;
  let highSum = 0;
  let highCount = 0;
  const splitBin = minBin + Math.floor((maxBin - minBin) * 0.42);

  for (let i = minBin; i <= maxBin; i++) {
    // Subtract gentle floor so ambient hum doesn't pull centroid flat
    const v = Math.max(0, freqBuf[i] - 14) / 241;
    const normIdx = (i - minBin) / Math.max(1, maxBin - minBin);
    // Log-ish boost on upper speech bins so consonants noticeably move the crest right
    const perceptual = v * (0.85 + normIdx * 0.75);
    weightedSum += normIdx * perceptual;
    totalWeight += perceptual;
    if (i <= splitBin) {
      lowSum += v;
      lowCount++;
    } else {
      highSum += v;
      highCount++;
    }
  }

  const rawCentroid = totalWeight > 0.02 ? weightedSum / totalWeight : 0.42;
  // Spread the active speech centroid slightly so movements across the pill array feel unmistakable
  const centroidNorm = Math.max(0.08, Math.min(0.92, (rawCentroid - 0.12) / 0.68));
  const lowEnergy = Math.min(1, (lowSum / Math.max(1, lowCount)) * 1.45);
  const highEnergy = Math.min(1, (highSum / Math.max(1, highCount)) * 1.75);
  const peakBand = Math.max(lowEnergy, highEnergy);
  const combinedAmp = Math.max(amplitude, peakBand * 0.85);

  return {
    metrics: {
      amplitude: Math.min(1, combinedAmp),
      centroidNorm,
      lowEnergy,
      highEnergy,
      isSpeaking: combinedAmp > 0.06,
    },
    freqBuf,
    maxBin,
  };
}

/**
 * Thick rounded-capsule traveling audio wave that follows live voice frequency:
 * - Spectral centroid steers where the tall crest sits across the pill array
 * - Per-band vocal FFT energies modulate adjacent bar heights
 * - Silence settles bars cleanly into crisp circular dots
 */
export const LiveMicWaveform: React.FC<LiveMicWaveformProps> = ({
  active,
  connecting = false,
  getAnalyser,
  getFallbackLevel,
  variant = 'bar',
  className = '',
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let rafId = 0;
    let idlePhase = 0;
    let smoothCrestNorm = 0.34;
    let smoothAmp = 0;
    const freqBufRef: { current: Uint8Array<ArrayBuffer> | null } = { current: null };
    const timeBufRef: { current: Uint8Array<ArrayBuffer> | null } = { current: null };
    const smoothBars: number[] = [];

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(1, Math.round(rect.width * dpr));
      const h = Math.max(1, Math.round(rect.height * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
    };

    resize();
    const observer =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    observer?.observe(canvas);

    // Reference silhouette when reduced-motion is enabled
    const staticProfile = [0.04, 0.54, 1.0, 0.52, 0.4, 0.04, 0.04, 0.22, 0.14];

    const draw = () => {
      const w = canvas.width;
      const h = canvas.height;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      ctx.clearRect(0, 0, w, h);

      const isDark = document.documentElement.classList.contains('dark');
      const liveColor =
        variant === 'button' ? '#FFFFFF' : isDark ? '#B5E635' : '#4D7C0F';
      const connectColor = isDark ? '#FBBF24' : '#D97706';
      const barColor = active
        ? liveColor
        : connecting
          ? connectColor
          : isDark
            ? '#3F3F46'
            : '#CBD5E1';

      const cssWidth = w / dpr;

      let barCount = 9;
      let barWidthPx = 4;
      let gapPx = 3;

      if (variant === 'button') {
        barCount = 9;
        barWidthPx = 2.0;
        gapPx = 1.6;
      } else if (variant === 'compact') {
        barCount = 9;
        barWidthPx = 3.4;
        gapPx = 2.6;
      } else {
        barWidthPx = 4.6;
        gapPx = 3.8;
        const stepPx = barWidthPx + gapPx;
        barCount = Math.max(9, Math.min(24, Math.floor((cssWidth - 6) / stepPx)));
      }

      while (smoothBars.length < barCount) smoothBars.push(0);
      if (smoothBars.length > barCount) smoothBars.length = barCount;

      const totalWidth = barCount * barWidthPx + (barCount - 1) * gapPx;
      const startX = (cssWidth - totalWidth) / 2;
      const midY = h / 2;
      const maxBarHalf = Math.max(
        (barWidthPx / 2) * dpr,
        (h / 2) * (variant === 'button' ? 0.94 : 0.92),
      );

      const analyser = active ? getAnalyser?.() ?? null : null;
      const fallbackLevel = active ? getFallbackLevel?.() ?? 0 : 0;
      const { metrics, freqBuf, maxBin } = sampleAudioMetrics(
        analyser,
        freqBufRef,
        timeBufRef,
        fallbackLevel,
      );

      idlePhase += connecting ? 0.055 : 0.036;

      // Follow live spectral centroid when speaking; gently drift near resting position when quiet
      const targetCrestNorm = metrics.isSpeaking
        ? analyser
          ? metrics.centroidNorm
          : 0.16 + (Math.sin(idlePhase * 1.9) * 0.5 + 0.5) * 0.68
        : 0.24 + (Math.sin(idlePhase) * 0.5 + 0.5) * 0.48;

      smoothCrestNorm += (targetCrestNorm - smoothCrestNorm) * (metrics.isSpeaking ? 0.24 : 0.06);
      smoothAmp +=
        (metrics.amplitude - smoothAmp) * (metrics.amplitude > smoothAmp ? 0.42 : 0.16);

      const crestPos = smoothCrestNorm * (barCount - 1);
      const tailPos = crestPos + (variant === 'bar' ? 4.2 : 3.2);
      const sigmaSq = variant === 'bar' ? 3.8 : 1.75;
      const tailSigmaSq = variant === 'bar' ? 1.8 : 0.95;

      const minBin = analyser ? Math.max(1, Math.floor((100 / (analyser.context.sampleRate / 2)) * freqBuf!.length)) : 1;

      ctx.fillStyle = barColor;

      for (let i = 0; i < barCount; i++) {
        let target = 0;

        if (prefersReduced) {
          target = active
            ? staticProfile[i % staticProfile.length]
            : connecting
              ? 0.25
              : 0;
        } else if (active) {
          const distMain = i - crestPos;
          const mainPeak = Math.exp(-(distMain * distMain) / sigmaSq);
          const distTail = i - tailPos;
          const tailPeak = 0.3 * Math.exp(-(distTail * distTail) / tailSigmaSq);

          if (metrics.isSpeaking || smoothAmp > 0.04) {
            // Blend Gaussian crest shape with actual per-band speech FFT energy
            let bandFactor = 1;
            if (freqBuf && maxBin > minBin) {
              const t = i / Math.max(1, barCount - 1);
              const bin = Math.min(
                freqBuf.length - 1,
                Math.floor(minBin + Math.pow(t, 1.15) * (maxBin - minBin)),
              );
              const bandVal = Math.max(0, freqBuf[bin] - 12) / 243;
              bandFactor = 0.46 + Math.min(1, bandVal * 1.65) * 0.78;
            }
            const rawHeight = (mainPeak * 0.96 + tailPeak) * (0.28 + smoothAmp * 0.92) * bandFactor;
            target = rawHeight < 0.14 ? 0 : Math.min(1, rawHeight);
          } else {
            // Quiet armed state: crisp circular dots with a very gentle breathing pulse
            const breath = (mainPeak * 0.26 + tailPeak * 0.12) * (0.8 + 0.2 * Math.sin(idlePhase * 1.4));
            target = breath < 0.12 ? 0 : breath;
          }
        } else if (connecting) {
          const dist = i - crestPos;
          const p = 0.52 * Math.exp(-(dist * dist) / sigmaSq);
          target = p < 0.12 ? 0 : p;
        }

        if (prefersReduced) {
          smoothBars[i] = target;
        } else {
          smoothBars[i] += (target - smoothBars[i]) * (target > smoothBars[i] ? 0.44 : 0.18);
        }

        const bw = barWidthPx * dpr;
        // Exact circular dot resting height = bar width
        const minHalfH = bw / 2;
        const halfH = minHalfH + smoothBars[i] * Math.max(0, maxBarHalf - minHalfH);
        const x = (startX + i * (barWidthPx + gapPx)) * dpr;
        const bh = halfH * 2;
        const y = midY - halfH;
        const r = bw / 2;

        ctx.beginPath();
        ctx.roundRect(x, y, bw, bh, r);
        ctx.fill();
      }

      if ((active || connecting) && !prefersReduced) {
        rafId = window.requestAnimationFrame(draw);
      }
    };

    draw();

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      observer?.disconnect();
    };
  }, [active, connecting, getAnalyser, getFallbackLevel, variant]);

  const sizeClass =
    variant === 'button'
      ? 'h-4 w-[32px] shrink-0'
      : variant === 'compact'
        ? 'h-7 w-[54px] shrink-0'
        : 'h-8 w-full';

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={`block min-w-0 ${sizeClass} ${className}`}
    />
  );
};

/**
 * Sound-reactive pulsing microphone badge for "Listening live — speak now".
 * Scales the mic core and expands concentric halo rings dynamically in real time
 * with the speaker's live vocal loudness and low/high frequency energy.
 */
export const ReactiveMicBadge: React.FC<ReactiveMicBadgeProps> = ({
  active,
  getAnalyser,
  getFallbackLevel,
  className = '',
}) => {
  const outerRingRef = useRef<HTMLSpanElement | null>(null);
  const innerRingRef = useRef<HTMLSpanElement | null>(null);
  const coreRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const outer = outerRingRef.current;
    const inner = innerRingRef.current;
    const core = coreRef.current;
    if (!outer || !inner || !core) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (!active || prefersReduced) {
      outer.style.transform = 'scale(1)';
      outer.style.opacity = active ? '0.2' : '0';
      inner.style.transform = 'scale(1)';
      inner.style.opacity = active ? '0.3' : '0';
      core.style.transform = 'scale(1)';
      return;
    }

    let rafId = 0;
    let breathPhase = 0;
    let smoothAmp = 0;
    let smoothLow = 0;
    let smoothHigh = 0;
    const freqBufRef: { current: Uint8Array<ArrayBuffer> | null } = { current: null };
    const timeBufRef: { current: Uint8Array<ArrayBuffer> | null } = { current: null };

    const tick = () => {
      const analyser = getAnalyser?.() ?? null;
      const fallbackLevel = getFallbackLevel?.() ?? 0;
      const { metrics } = sampleAudioMetrics(analyser, freqBufRef, timeBufRef, fallbackLevel);

      breathPhase += 0.045;
      const idleBreath = (Math.sin(breathPhase) * 0.5 + 0.5) * 0.08;

      smoothAmp +=
        (metrics.amplitude - smoothAmp) * (metrics.amplitude > smoothAmp ? 0.42 : 0.14);
      smoothLow +=
        (metrics.lowEnergy - smoothLow) * (metrics.lowEnergy > smoothLow ? 0.36 : 0.12);
      smoothHigh +=
        (metrics.highEnergy - smoothHigh) * (metrics.highEnergy > smoothHigh ? 0.46 : 0.16);

      const coreScale = 1 + smoothAmp * 0.14 + idleBreath * 0.2;
      const innerScale = 1 + smoothAmp * 0.36 + smoothHigh * 0.14 + idleBreath * 1.0;
      const outerScale = 1 + smoothAmp * 0.52 + smoothLow * 0.22 + idleBreath * 1.4;

      const innerOpacity = Math.min(0.68, 0.16 + smoothAmp * 0.45 + smoothHigh * 0.14);
      const outerOpacity = Math.min(0.42, 0.08 + smoothAmp * 0.28 + smoothLow * 0.12);

      core.style.transform = `scale(${coreScale.toFixed(3)})`;
      inner.style.transform = `scale(${innerScale.toFixed(3)})`;
      inner.style.opacity = innerOpacity.toFixed(3);
      outer.style.transform = `scale(${outerScale.toFixed(3)})`;
      outer.style.opacity = outerOpacity.toFixed(3);

      rafId = window.requestAnimationFrame(tick);
    };

    tick();

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [active, getAnalyser, getFallbackLevel]);

  return (
    <div
      className={`relative w-14 h-14 flex items-center justify-center shrink-0 mb-1 ${className}`}
      aria-hidden="true"
    >
      <span
        ref={outerRingRef}
        className="absolute w-9 h-9 rounded-full bg-[#4D7C0F]/30 dark:bg-[#B5E635]/25 will-change-transform"
      />
      <span
        ref={innerRingRef}
        className="absolute w-9 h-9 rounded-full border border-[#4D7C0F]/55 dark:border-[#B5E635]/55 bg-[#4D7C0F]/15 dark:bg-[#B5E635]/15 will-change-transform"
      />
      <div
        ref={coreRef}
        className="relative w-9 h-9 rounded-full bg-[#ECFCCB] dark:bg-[#B5E635]/15 border border-[#4D7C0F]/45 dark:border-[#B5E635]/45 flex items-center justify-center will-change-transform"
      >
        <Mic className="w-4 h-4 text-[#3F6212] dark:text-[#B5E635]" />
      </div>
    </div>
  );
};
