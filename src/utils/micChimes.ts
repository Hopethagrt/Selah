// Subtle Web Audio broadcast-booth chimes for mic activation / deactivation.
// Uses pure synthesized tones so it works completely offline with zero assets.

export function playMicChime(state: 'on' | 'off'): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime;
    const notes = state === 'on' ? [523.25, 783.99] : [587.33, 440.0]; // C5->G5 on, D5->A4 off
    const duration = state === 'on' ? 0.14 : 0.12;
    const spacing = 0.085;

    notes.forEach((freq, i) => {
      const start = now + i * spacing;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);

      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.075, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(start);
      osc.stop(start + duration + 0.02);
    });

    const totalMs = Math.ceil((spacing * notes.length + duration + 0.15) * 1000);
    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, totalMs);
  } catch {
    // Ignore audio feedback errors (e.g., restricted browser autoplay policy)
  }
}
