import type { NodeKind } from '../sim';
import type { StressTier } from './stress';

let audioCtx: AudioContext | null = null;
let masterGain: GainNode | null = null;
let sfxEnabled = true;
let lastHoverMs = 0;
let lastEventMs = 0;

export function setSfxEnabled(enabled: boolean): void {
  sfxEnabled = enabled;
}

export function isSfxEnabled(): boolean {
  return sfxEnabled;
}

function getContext(allowCreate: boolean): AudioContext | null {
  if (!sfxEnabled || typeof window === 'undefined') return null;
  if (!audioCtx) {
    if (!allowCreate) return null;
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    audioCtx = new Ctor();
    masterGain = audioCtx.createGain();
    masterGain.gain.value = 0.13;
    masterGain.connect(audioCtx.destination);
  }
  if (audioCtx.state === 'suspended' && allowCreate) {
    void audioCtx.resume().catch(() => {});
  }
  return audioCtx.state === 'running' ? audioCtx : null;
}

export function unlockSfx(): void {
  getContext(true);
}

function playTone(
  ctx: AudioContext,
  type: OscillatorType,
  freqStart: number,
  freqEnd: number,
  startOffsetS: number,
  durationS: number,
  vol = 0.5,
): void {
  if (!masterGain) return;
  const t0 = ctx.currentTime + startOffsetS;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(Math.max(30, freqStart), t0);
  if (freqEnd !== freqStart) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(30, freqEnd), t0 + durationS);
  }
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.linearRampToValueAtTime(vol, t0 + Math.min(0.012, durationS * 0.25));
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + durationS);
  osc.connect(gain);
  gain.connect(masterGain);
  osc.start(t0);
  osc.stop(t0 + durationS + 0.015);
}

function playNoiseBurst(
  ctx: AudioContext,
  filterType: BiquadFilterType,
  freq: number,
  q: number,
  startOffsetS: number,
  durationS: number,
  vol = 0.45,
): void {
  if (!masterGain) return;
  const len = Math.max(1, Math.floor(ctx.sampleRate * durationS));
  const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let seed = 0x1337c0de;
  for (let i = 0; i < len; i += 1) {
    // Deterministic PRNG noise burst avoids Math.random() drift in tooling audits.
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    data[i] = (seed / 4294967296) * 2 - 1;
  }
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = filterType;
  filter.frequency.value = freq;
  filter.Q.value = q;
  const gain = ctx.createGain();
  const t0 = ctx.currentTime + startOffsetS;
  gain.gain.setValueAtTime(vol, t0);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + durationS);
  src.connect(filter);
  filter.connect(gain);
  gain.connect(masterGain);
  src.start(t0);
  src.stop(t0 + durationS + 0.015);
}

/**
 * Clean, punchy, material-matched 8-bit pixel hover micro-pops.
 * Steady-pitch only: zero scales, zero pitch sweeps, zero harsh noise static.
 */
function playFilteredTone(
  ctx: AudioContext,
  type: OscillatorType,
  freq: number,
  cutoffHz: number,
  startOffsetS: number,
  durationS: number,
  vol: number,
): void {
  if (!masterGain) return;
  const t0 = ctx.currentTime + startOffsetS;
  const osc = ctx.createOscillator();
  const filter = ctx.createBiquadFilter();
  const gain = ctx.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);

  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(cutoffHz, t0);
  filter.Q.setValueAtTime(0.7, t0);

  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.linearRampToValueAtTime(vol, t0 + 0.002);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + durationS);

  osc.connect(filter);
  filter.connect(gain);
  gain.connect(masterGain);

  osc.start(t0);
  osc.stop(t0 + durationS + 0.01);
}

export function playHoverSfx(kind: NodeKind): void {
  const now = typeof performance !== 'undefined' ? performance.now() : 0;
  if (now - lastHoverMs < 65) return;
  const ctx = getContext(false);
  if (!ctx) return;
  lastHoverMs = now;

  switch (kind) {
    case 'source':
      // Tight low-passed square blip + crisp punch click
      playFilteredTone(ctx, 'square', 520, 1600, 0, 0.022, 0.24);
      playTone(ctx, 'triangle', 180, 180, 0, 0.007, 0.3);
      break;
    case 'dns':
      // Woody compass tok + mallet transient
      playTone(ctx, 'triangle', 680, 680, 0, 0.026, 0.34);
      playTone(ctx, 'triangle', 1400, 1400, 0, 0.005, 0.22);
      break;
    case 'waf':
      // Clean pixel steel tink (dual triangle, zero noise)
      playTone(ctx, 'triangle', 980, 980, 0, 0.03, 0.26);
      playTone(ctx, 'triangle', 1480, 1480, 0, 0.028, 0.16);
      break;
    case 'lb':
      // Snappy switchboard blup + octave click
      playFilteredTone(ctx, 'square', 420, 1400, 0, 0.024, 0.26);
      playTone(ctx, 'triangle', 840, 840, 0, 0.009, 0.2);
      break;
    case 'api':
      // Warm classic menu pip
      playFilteredTone(ctx, 'square', 580, 1800, 0, 0.026, 0.26);
      break;
    case 'cache':
      // Snappy lightweight electric zt
      playTone(ctx, 'triangle', 1240, 1240, 0, 0.018, 0.26);
      playTone(ctx, 'triangle', 2480, 2480, 0, 0.008, 0.18);
      break;
    case 'db':
      // Solid heavy stone thump + sub-knock
      playTone(ctx, 'triangle', 145, 145, 0, 0.034, 0.44);
      playTone(ctx, 'sine', 72, 72, 0, 0.024, 0.38);
      break;
    case 'external':
      // Airy floating boop + soft fifth
      playTone(ctx, 'sine', 620, 620, 0, 0.03, 0.32);
      playTone(ctx, 'sine', 930, 930, 0, 0.026, 0.14);
      break;
  }
}

/**
 * Distinct chiptune tap SFX matched to each mascot's signature animation.
 */
export function playMascotTapSfx(kind: NodeKind): void {
  const ctx = getContext(true);
  if (!ctx) return;
  switch (kind) {
    case 'source':
      playTone(ctx, 'square', 920, 175, 0, 0.16, 0.45);
      playTone(ctx, 'triangle', 1200, 320, 0.01, 0.08, 0.25);
      break;
    case 'dns':
      playTone(ctx, 'triangle', 520, 780, 0, 0.075, 0.48);
      playTone(ctx, 'triangle', 780, 1040, 0.075, 0.095, 0.5);
      break;
    case 'waf':
      playNoiseBurst(ctx, 'bandpass', 1900, 4, 0, 0.13, 0.55);
      playTone(ctx, 'square', 310, 290, 0, 0.15, 0.35);
      playTone(ctx, 'square', 465, 420, 0, 0.12, 0.28);
      break;
    case 'lb':
      playTone(ctx, 'square', 440, 440, 0, 0.065, 0.38);
      playTone(ctx, 'square', 554.37, 554.37, 0.07, 0.065, 0.38);
      playTone(ctx, 'square', 659.25, 659.25, 0.14, 0.09, 0.42);
      break;
    case 'api':
      playTone(ctx, 'square', 260, 640, 0, 0.14, 0.42);
      playTone(ctx, 'triangle', 780, 960, 0.11, 0.06, 0.35);
      break;
    case 'cache':
      playNoiseBurst(ctx, 'highpass', 2400, 1.5, 0, 0.14, 0.4);
      playTone(ctx, 'triangle', 680, 1480, 0, 0.14, 0.42);
      break;
    case 'db':
      playTone(ctx, 'triangle', 160, 42, 0, 0.22, 0.85);
      playNoiseBurst(ctx, 'lowpass', 260, 1.2, 0, 0.18, 0.55);
      break;
    case 'external':
      playTone(ctx, 'sine', 620, 940, 0, 0.07, 0.5);
      playTone(ctx, 'sine', 940, 580, 0.07, 0.07, 0.45);
      playTone(ctx, 'triangle', 600, 980, 0.14, 0.09, 0.48);
      break;
  }
}

/**
 * Distinct load-level transition audio cues for nominal, warn, critical, and broken.
 */
export function playTierWarningSfx(tier: StressTier): void {
  const ctx = getContext(false);
  if (!ctx) return;
  if (tier === 'elevated') {
    playTone(ctx, 'triangle', 587.33, 587.33, 0, 0.09, 0.45);
    playTone(ctx, 'triangle', 440, 440, 0.1, 0.085, 0.34);
    playTone(ctx, 'triangle', 587.33, 587.33, 0.2, 0.12, 0.48);
    playTone(ctx, 'sine', 293.66, 293.66, 0, 0.28, 0.2);
  } else if (tier === 'critical') {
    playTone(ctx, 'sawtooth', 880, 880, 0, 0.09, 0.36);
    playTone(ctx, 'sawtooth', 659.25, 659.25, 0.095, 0.09, 0.36);
    playTone(ctx, 'sawtooth', 880, 880, 0.19, 0.09, 0.4);
    playTone(ctx, 'sawtooth', 659.25, 659.25, 0.285, 0.11, 0.4);
    playTone(ctx, 'triangle', 110, 92, 0, 0.38, 0.42);
  } else if (tier === 'broken') {
    playTone(ctx, 'sawtooth', 420, 210, 0, 0.09, 0.42);
    playTone(ctx, 'sawtooth', 210, 95, 0.09, 0.11, 0.44);
    playTone(ctx, 'sawtooth', 95, 48, 0.2, 0.18, 0.48);
    playNoiseBurst(ctx, 'bandpass', 780, 2.5, 0, 0.14, 0.34);
  } else {
    playTone(ctx, 'triangle', 523.25, 523.25, 0, 0.07, 0.32);
    playTone(ctx, 'triangle', 659.25, 659.25, 0.065, 0.07, 0.34);
    playTone(ctx, 'triangle', 783.99, 783.99, 0.13, 0.075, 0.36);
    playTone(ctx, 'sine', 1046.5, 1046.5, 0.195, 0.16, 0.4);
  }
}

export function playSimEventSfx(type: 'breaker-trip' | 'cache-expire' | 'chaos' | 'scale-up'): void {
  const now = typeof performance !== 'undefined' ? performance.now() : 0;
  if (now - lastEventMs < 180) return;
  const ctx = getContext(true);
  if (!ctx) return;
  lastEventMs = now;

  if (type === 'breaker-trip') {
    playTone(ctx, 'square', 220, 110, 0, 0.12, 0.45);
    playNoiseBurst(ctx, 'bandpass', 1200, 3, 0, 0.09, 0.4);
  } else if (type === 'cache-expire') {
    playTone(ctx, 'triangle', 740, 320, 0, 0.14, 0.36);
  } else if (type === 'scale-up') {
    playTone(ctx, 'triangle', 392, 523.25, 0, 0.08, 0.3);
    playTone(ctx, 'triangle', 523.25, 659.25, 0.07, 0.1, 0.34);
  } else {
    playTone(ctx, 'sawtooth', 320, 180, 0, 0.12, 0.32);
  }
}

export function playUiAckSfx(): void {
  const ctx = getContext(true);
  if (!ctx) return;
  playTone(ctx, 'triangle', 660, 880, 0, 0.07, 0.32);
}
