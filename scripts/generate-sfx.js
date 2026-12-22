import fs from 'fs';
import path from 'path';

function createWavFile(sampleRate, samples) {
  const numChannels = 1;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const byteRate = sampleRate * blockAlign;
  const dataSize = samples.length * bytesPerSample;
  const buffer = Buffer.alloc(44 + dataSize);

  // RIFF identifier
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8);

  // fmt subchunk
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16); // SubChunk1Size (16 for PCM)
  buffer.writeUInt16LE(1, 20); // AudioFormat (1 for PCM)
  buffer.writeUInt16LE(numChannels, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(byteRate, 28);
  buffer.writeUInt16LE(blockAlign, 32);
  buffer.writeUInt16LE(16, 34); // BitsPerSample

  // data subchunk
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataSize, 40);

  // Write 16-bit PCM samples
  for (let i = 0; i < samples.length; i++) {
    // Clamp sample between -1 and 1
    const s = Math.max(-1, Math.min(1, samples[i]));
    const intSample = s < 0 ? s * 0x8000 : s * 0x7fff;
    buffer.writeInt16LE(Math.floor(intSample), 44 + i * bytesPerSample);
  }

  return buffer;
}

const sampleRate = 44100;
const sfxDir = path.resolve('public/sfx');
if (!fs.existsSync(sfxDir)) {
  fs.mkdirSync(sfxDir, { recursive: true });
}

// 1. Whoosh: Shaped noise burst
function generateWhoosh() {
  const duration = 0.45; // seconds
  const totalSamples = Math.floor(sampleRate * duration);
  const samples = new Float32Array(totalSamples);
  let noiseFilter = 0;

  for (let i = 0; i < totalSamples; i++) {
    const t = i / totalSamples;
    // Envelope: rises quickly to 0.45, then decays
    const env = Math.pow(Math.sin(t * Math.PI), 2.2);
    const white = Math.random() * 2 - 1;
    // Low pass filter that opens and closes
    const cutoff = 0.05 + 0.3 * Math.sin(t * Math.PI);
    noiseFilter += cutoff * (white - noiseFilter);
    samples[i] = noiseFilter * env * 0.7;
  }
  return samples;
}

// 2. Bass hit / drop: punchy kick down to sub bass
function generateBassDrop() {
  const duration = 0.65;
  const totalSamples = Math.floor(sampleRate * duration);
  const samples = new Float32Array(totalSamples);

  for (let i = 0; i < totalSamples; i++) {
    const t = i / sampleRate;
    const progress = i / totalSamples;
    const freq = 110 * Math.exp(-progress * 6) + 38;
    const env = Math.exp(-progress * 5.5);
    const click = progress < 0.02 ? (Math.random() * 2 - 1) * 0.4 * (1 - progress / 0.02) : 0;
    samples[i] = (Math.sin(2 * Math.PI * freq * t) * 0.85 + click) * env;
  }
  return samples;
}

// 3. Pop / Click
function generatePop() {
  const duration = 0.1;
  const totalSamples = Math.floor(sampleRate * duration);
  const samples = new Float32Array(totalSamples);

  for (let i = 0; i < totalSamples; i++) {
    const progress = i / totalSamples;
    const freq = 450 * (1 - progress * 0.8);
    const env = Math.exp(-progress * 25);
    samples[i] = Math.sin(2 * Math.PI * freq * (i / sampleRate)) * env * 0.75;
  }
  return samples;
}

// 4. Shimmer / Chime
function generateShimmer() {
  const duration = 0.9;
  const totalSamples = Math.floor(sampleRate * duration);
  const samples = new Float32Array(totalSamples);

  const freqs = [880, 1108.73, 1318.51, 1760, 2217.46]; // A maj harmonics
  for (let i = 0; i < totalSamples; i++) {
    const t = i / sampleRate;
    const progress = i / totalSamples;
    const env = Math.exp(-progress * 4.5);
    let wave = 0;
    freqs.forEach((f, idx) => {
      const trem = 1 + 0.15 * Math.sin(12 * Math.PI * t + idx);
      wave += Math.sin(2 * Math.PI * f * t) * (0.2 / (idx + 1)) * trem;
    });
    samples[i] = wave * env * 0.7;
  }
  return samples;
}

// 5. Cinematic Ambient Bed (20s chord progression with synth pulse)
function generateAmbientBed() {
  const duration = 20.0;
  const totalSamples = Math.floor(sampleRate * duration);
  const samples = new Float32Array(totalSamples);

  // Chords: Dm9 -> Bbmaj7 -> Fmaj7 -> C(add9) (5s each)
  const chords = [
    [146.83, 220.0, 261.63, 329.63, 440.0], // Dm9
    [116.54, 233.08, 293.66, 349.23, 440.0], // Bbmaj7
    [174.61, 261.63, 329.63, 392.0, 523.25], // Fmaj7
    [130.81, 196.0, 293.66, 329.63, 392.0], // C add9
  ];

  for (let i = 0; i < totalSamples; i++) {
    const t = i / sampleRate;
    const chordIndex = Math.min(chords.length - 1, Math.floor(t / 5.0));
    const chord = chords[chordIndex];

    // Smooth envelope across chord boundaries
    const tInChord = (t % 5.0) / 5.0;
    const chordEnv = Math.sin(tInChord * Math.PI);

    let val = 0;
    chord.forEach((freq, idx) => {
      // Detuned dual oscillators + subtle stereo/tremolo
      const osc1 = Math.sin(2 * Math.PI * freq * t);
      const osc2 = Math.sin(2 * Math.PI * (freq * 1.002) * t);
      const sub = idx === 0 ? Math.sin(2 * Math.PI * (freq * 0.5) * t) * 0.4 : 0;
      val += (osc1 + osc2 + sub) * (0.12 / Math.sqrt(idx + 1));
    });

    // Gentle rhythmic 1/8th note pulse (120 BPM = 2Hz)
    const pulse = 1 + 0.18 * Math.sin(2 * Math.PI * 4 * t);

    // Master fade-in and fade-out
    let masterEnv = 1;
    if (t < 0.8) masterEnv = t / 0.8;
    if (t > duration - 1.2) masterEnv = (duration - t) / 1.2;

    samples[i] = val * (0.65 + 0.35 * chordEnv) * pulse * masterEnv * 0.45;
  }
  return samples;
}

fs.writeFileSync(path.join(sfxDir, 'whoosh.wav'), createWavFile(sampleRate, generateWhoosh()));
fs.writeFileSync(path.join(sfxDir, 'bass-drop.wav'), createWavFile(sampleRate, generateBassDrop()));
fs.writeFileSync(path.join(sfxDir, 'pop.wav'), createWavFile(sampleRate, generatePop()));
fs.writeFileSync(path.join(sfxDir, 'shimmer.wav'), createWavFile(sampleRate, generateShimmer()));
fs.writeFileSync(path.join(sfxDir, 'ambient-bed.wav'), createWavFile(sampleRate, generateAmbientBed()));

console.log('SFX generated successfully into public/sfx');
