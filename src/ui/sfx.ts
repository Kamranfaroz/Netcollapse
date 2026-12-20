import type { NodeKind } from '../sim';
import type { StressTier } from './stress';

let audioCtx: AudioContext | null = null;
let masterGain: GainNode | null = null;
let sfxEnabled = true;
let lastHoverMs = 0;
let lastEventMs = 0;
let unlockListenersAttached = false;

const UNLOCK_EVENTS = ['pointerdown', 'pointerup', 'mousedown', 'keydown', 'touchstart', 'click'] as const;

function detachUnlockListeners(): void {
  if (!unlockListenersAttached || typeof window === 'undefined') return;
  for (const ev of UNLOCK_EVENTS) {
    window.removeEventListener(ev, handleUnlockGesture, true);
  }
  unlockListenersAttached = false;
}

function handleUnlockGesture(): void {
  if (!sfxEnabled) return;
  const ctx = getContext(true);
  if (ctx?.state === 'running') {
    detachUnlockListeners();
  }
}

function ensureUnlockListeners(): void {
  if (unlockListenersAttached || typeof window === 'undefined') return;
  if (audioCtx?.state === 'running') return;
  for (const ev of UNLOCK_EVENTS) {
    window.addEventListener(ev, handleUnlockGesture, { capture: true, passive: true });
  }
  unlockListenersAttached = true;
}

export function setSfxEnabled(enabled: boolean): void {
  sfxEnabled = enabled;
  if (!enabled || typeof window === 'undefined') return;
  ensureUnlockListeners();
  // Create/resume eagerly so permissive browsers play hover & sim SFX with zero clicks.
  const ctx = getContext(true);
  if (ctx?.state === 'running') {
    detachUnlockListeners();
  }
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
    // Detach gesture listeners once the browser transitions the context to running.
    audioCtx.addEventListener('statechange', () => {
      if (audioCtx?.state === 'running') detachUnlockListeners();
    });
  }
  if (audioCtx.state === 'suspended' && allowCreate) {
    void audioCtx.resume().catch(() => {});
  }
  return audioCtx.state === 'running' ? audioCtx : null;
}

export function unlockSfx(): void {
  ensureUnlockListeners();
  const ctx = getContext(true);
  if (ctx?.state === 'running') {
    detachUnlockListeners();
  }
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
 * Distinct, punchy 8-bit pixel hover SFX (~130–160ms each).
 * Rhythmic, textured chip signatures tailored to each mascot's personality.
 */
export function playHoverSfx(kind: NodeKind): void {
  const now = typeof performance !== 'undefined' ? performance.now() : 0;
  if (now - lastHoverMs < 130) return;
  const ctx = getContext(false);
  if (!ctx) return;
  lastHoverMs = now;

  switch (kind) {
    case 'source':
      // 8-bit Phaser Pulse: 3 rapid gated square+triangle pulses (alien emitter charging)
      playTone(ctx, 'square', 320, 320, 0, 0.034, 0.24);
      playTone(ctx, 'triangle', 640, 640, 0, 0.034, 0.22);
      playTone(ctx, 'square', 320, 320, 0.05, 0.034, 0.24);
      playTone(ctx, 'triangle', 640, 640, 0.05, 0.034, 0.22);
      playTone(ctx, 'square', 320, 320, 0.1, 0.035, 0.26);
      playTone(ctx, 'triangle', 640, 640, 0.1, 0.035, 0.24);
      break;
    case 'dns':
      // Mechanical Owl Morse Cadence: rhythmic woodblock-triangle ticks
      playTone(ctx, 'triangle', 540, 540, 0, 0.03, 0.42);
      playTone(ctx, 'square', 1080, 1080, 0, 0.012, 0.12);
      playTone(ctx, 'triangle', 540, 540, 0.044, 0.03, 0.42);
      playTone(ctx, 'square', 1080, 1080, 0.044, 0.012, 0.12);
      playTone(ctx, 'triangle', 405, 405, 0.088, 0.068, 0.46);
      break;
    case 'waf':
      // Double-Tap Aegis Shield Parry: crisp impact + steel brush + dual-step shield ring
      playTone(ctx, 'square', 240, 240, 0, 0.03, 0.3);
      playNoiseBurst(ctx, 'bandpass', 2650, 6.5, 0, 0.04, 0.28);
      playTone(ctx, 'triangle', 880, 880, 0.012, 0.075, 0.26);
      playTone(ctx, 'sine', 1320, 1320, 0.056, 0.115, 0.24);
      playTone(ctx, 'triangle', 1760, 1760, 0.062, 0.095, 0.12);
      break;
    case 'encryption':
      // Padlock tumbler click + crisp vault harmonic chime
      playNoiseBurst(ctx, 'bandpass', 2800, 8, 0, 0.024, 0.28);
      playTone(ctx, 'square', 660, 660, 0.018, 0.045, 0.22);
      playTone(ctx, 'triangle', 990, 990, 0.068, 0.082, 0.3);
      break;
    case 'server':
      // Rack fan whir + dual drive seek clicks
      playNoiseBurst(ctx, 'bandpass', 820, 2.5, 0, 0.04, 0.24);
      playTone(ctx, 'square', 165, 165, 0.048, 0.035, 0.22);
      playNoiseBurst(ctx, 'bandpass', 1240, 3.2, 0.086, 0.055, 0.26);
      break;
    case 'lb':
      // Switchboard Flipper Clack: alternating relay groove + crisp snap
      playTone(ctx, 'square', 480, 480, 0, 0.035, 0.24);
      playNoiseBurst(ctx, 'bandpass', 1650, 5, 0, 0.018, 0.22);
      playTone(ctx, 'square', 360, 360, 0.046, 0.035, 0.26);
      playTone(ctx, 'square', 480, 480, 0.092, 0.055, 0.24);
      playNoiseBurst(ctx, 'bandpass', 1900, 5, 0.092, 0.018, 0.2);
      break;
    case 'api':
      // Friendly 8-Bit Droid Chirp: warm two-syllable GameBoy greeting
      playTone(ctx, 'square', 520, 520, 0, 0.046, 0.2);
      playTone(ctx, 'triangle', 520, 520, 0, 0.046, 0.34);
      playTone(ctx, 'square', 680, 680, 0.058, 0.075, 0.22);
      playTone(ctx, 'triangle', 680, 680, 0.058, 0.075, 0.36);
      break;
    case 'cache':
      // Electric Wing-Flutter Whir: 3 crisp highpass puffs + triangle flutter accents
      playNoiseBurst(ctx, 'highpass', 3600, 2, 0, 0.034, 0.26);
      playTone(ctx, 'triangle', 920, 920, 0, 0.03, 0.26);
      playNoiseBurst(ctx, 'highpass', 3800, 2, 0.048, 0.034, 0.26);
      playTone(ctx, 'triangle', 920, 920, 0.048, 0.03, 0.26);
      playNoiseBurst(ctx, 'highpass', 4000, 2, 0.096, 0.038, 0.28);
      playTone(ctx, 'triangle', 920, 920, 0.096, 0.036, 0.28);
      break;
    case 'db':
      // Deep Hydraulic Disk Chug: weighty two-beat bass thrum + seek click
      playTone(ctx, 'triangle', 112, 112, 0, 0.052, 0.56);
      playTone(ctx, 'square', 112, 112, 0, 0.032, 0.2);
      playNoiseBurst(ctx, 'lowpass', 340, 1.5, 0, 0.026, 0.32);
      playTone(ctx, 'triangle', 90, 90, 0.064, 0.088, 0.62);
      playTone(ctx, 'square', 90, 90, 0.064, 0.044, 0.18);
      break;
    case 'external':
      // Sci-Fi Satellite Sonar Ping: crystalline space-probe ping + sparkle harmonic
      playTone(ctx, 'sine', 740, 740, 0, 0.155, 0.42);
      playTone(ctx, 'triangle', 740, 740, 0, 0.12, 0.18);
      playTone(ctx, 'sine', 1110, 1110, 0.015, 0.135, 0.22);
      break;
  }
}

/** Original resonant shield-ring hover cue reserved for non-WAF-node chrome (logo, menus). */
export function playLegacyWafHoverSfx(): void {
  const now = typeof performance !== 'undefined' ? performance.now() : 0;
  if (now - lastHoverMs < 130) return;
  const ctx = getContext(false);
  if (!ctx) return;
  lastHoverMs = now;
  playTone(ctx, 'square', 220, 220, 0, 0.034, 0.34);
  playNoiseBurst(ctx, 'bandpass', 2400, 7, 0, 0.048, 0.32);
  playTone(ctx, 'triangle', 980, 980, 0.008, 0.145, 0.28);
  playTone(ctx, 'sine', 1480, 1480, 0.008, 0.135, 0.2);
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
      // Heavy Deflect Barrier Slam: punchy shield thud + bright metallic deflect tail
      playTone(ctx, 'square', 190, 150, 0, 0.09, 0.42);
      playNoiseBurst(ctx, 'bandpass', 2100, 4.5, 0, 0.11, 0.48);
      playTone(ctx, 'triangle', 1174, 1174, 0.02, 0.14, 0.26);
      playTone(ctx, 'sine', 1760, 1760, 0.025, 0.12, 0.18);
      break;
    case 'encryption':
      playTone(ctx, 'triangle', 580, 880, 0, 0.06, 0.42);
      playTone(ctx, 'square', 1174, 1174, 0.06, 0.08, 0.28);
      break;
    case 'server':
      playTone(ctx, 'triangle', 200, 140, 0, 0.08, 0.48);
      playNoiseBurst(ctx, 'bandpass', 960, 2.5, 0.02, 0.09, 0.36);
      playTone(ctx, 'square', 240, 240, 0.08, 0.06, 0.22);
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

/**
 * Short 8-bit rejection double-buzz for invalid node drops.
 */
export function playInvalidPlacementSfx(): void {
  const ctx = getContext(true);
  if (!ctx) return;
  playTone(ctx, 'square', 175, 160, 0, 0.055, 0.34);
  playTone(ctx, 'square', 135, 118, 0.07, 0.065, 0.36);
}

/**
 * Retro game-style typewriter voice blips for the floating Quiz Judge & Intern mascots.
 */
export function playPixelSpeechBlip(
  voice: 'auditor' | 'intern' | 'muffled',
  charCode: number,
): void {
  const ctx = getContext(false);
  if (!ctx) return;

  if (voice === 'auditor') {
    const f = 210 + (charCode % 7) * 18;
    playTone(ctx, 'square', f, f, 0, 0.032, 0.14);
    playTone(ctx, 'triangle', f * 0.5, f * 0.5, 0, 0.03, 0.14);
  } else if (voice === 'intern') {
    const f = 460 + (charCode % 6) * 28;
    playTone(ctx, 'triangle', f, f + 24, 0, 0.028, 0.22);
  } else {
    const f = 125 + (charCode % 4) * 10;
    playTone(ctx, 'triangle', f, f - 18, 0, 0.028, 0.26);
    playNoiseBurst(ctx, 'lowpass', 380, 2.2, 0, 0.026, 0.2);
  }
}

/**
 * Crisp monocle/scanner double-chirp when hovering the Quiz Judge.
 */
export function playJudgeHoverSfx(): void {
  const now = typeof performance !== 'undefined' ? performance.now() : 0;
  if (now - lastHoverMs < 130) return;
  const ctx = getContext(false);
  if (!ctx) return;
  lastHoverMs = now;

  playTone(ctx, 'square', 360, 360, 0, 0.04, 0.16);
  playTone(ctx, 'triangle', 720, 720, 0, 0.036, 0.22);
  playTone(ctx, 'square', 480, 480, 0.055, 0.07, 0.18);
  playTone(ctx, 'triangle', 960, 960, 0.055, 0.064, 0.18);
}

/**
 * Cheeky 2-note robot scoff when clicking/tapping the Quiz Judge.
 */
export function playJudgeTapSfx(): void {
  const ctx = getContext(true);
  if (!ctx) return;
  playTone(ctx, 'square', 290, 240, 0, 0.065, 0.26);
  playTone(ctx, 'triangle', 380, 260, 0.072, 0.075, 0.3);
}

/**
 * Retro warp/slide cue when the Quiz Judge enters or leaves.
 */
export function playJudgeWarpSfx(dir: 'in' | 'out'): void {
  const ctx = getContext(false);
  if (!ctx) return;
  if (dir === 'in') {
    playTone(ctx, 'triangle', 220, 560, 0, 0.14, 0.22);
    playTone(ctx, 'square', 140, 360, 0.02, 0.11, 0.1);
  } else {
    playTone(ctx, 'triangle', 520, 175, 0, 0.15, 0.22);
    playNoiseBurst(ctx, 'bandpass', 980, 3.5, 0.03, 0.12, 0.12);
  }
}

/**
 * Dramatic low 2-note sting when the Auditor looms behind the Intern in the meme gag.
 */
export function playMemeLoomSfx(): void {
  const ctx = getContext(false);
  if (!ctx) return;
  playTone(ctx, 'sawtooth', 145, 110, 0, 0.14, 0.26);
  playTone(ctx, 'triangle', 72.5, 55, 0, 0.21, 0.38);
  playTone(ctx, 'square', 108, 82, 0.09, 0.12, 0.18);
}

/**
 * Snappy 8-bit portal rift zip when the Auditor teleports across the screen.
 */
export function playPortalJumpSfx(): void {
  const ctx = getContext(false);
  if (!ctx) return;
  playTone(ctx, 'triangle', 320, 780, 0, 0.08, 0.22);
  playTone(ctx, 'sine', 780, 240, 0.075, 0.085, 0.2);
  playNoiseBurst(ctx, 'bandpass', 1800, 4, 0.02, 0.09, 0.12);
}

/**
 * Punchy RPG ignition whoosh + ascending whistle.
 */
export function playRpgLaunchSfx(): void {
  const ctx = getContext(true);
  if (!ctx) return;
  playNoiseBurst(ctx, 'bandpass', 1100, 1.8, 0, 0.22, 0.36);
  playTone(ctx, 'square', 190, 520, 0, 0.2, 0.18);
  playTone(ctx, 'triangle', 120, 260, 0, 0.14, 0.24);
}

/**
 * Weighty 8-bit explosion on RPG impact.
 */
export function playRpgBoomSfx(): void {
  const ctx = getContext(true);
  if (!ctx) return;
  playTone(ctx, 'triangle', 135, 36, 0, 0.32, 0.72);
  playNoiseBurst(ctx, 'lowpass', 620, 1.0, 0, 0.34, 0.56);
  playTone(ctx, 'square', 96, 42, 0.02, 0.18, 0.24);
  playNoiseBurst(ctx, 'bandpass', 2200, 2.5, 0.04, 0.12, 0.2);
}

/**
 * Rising mechanical lock-on whine before firing the dramatic RPG.
 */
export function playRpgChargeSfx(): void {
  const ctx = getContext(true);
  if (!ctx) return;
  playTone(ctx, 'triangle', 220, 740, 0, 0.42, 0.24);
  playTone(ctx, 'square', 110, 370, 0.04, 0.38, 0.12);
}

/**
 * Cheeky 3-beat "uh-uh-uh" synth for the finger-wag refusal meme.
 */
export function playMemeNoSfx(): void {
  const ctx = getContext(true);
  if (!ctx) return;
  playTone(ctx, 'square', 330, 300, 0, 0.08, 0.24);
  playTone(ctx, 'square', 294, 260, 0.13, 0.08, 0.24);
  playTone(ctx, 'square', 246, 210, 0.26, 0.12, 0.26);
}

/**
 * Sharp 8-bit breach double-chirp when a password-stealer wave hits.
 */
export function playStealerAlertSfx(): void {
  const ctx = getContext(true);
  if (!ctx) return;
  playTone(ctx, 'sawtooth', 620, 440, 0, 0.075, 0.28);
  playTone(ctx, 'square', 880, 520, 0.085, 0.085, 0.24);
  playNoiseBurst(ctx, 'bandpass', 2400, 4, 0, 0.07, 0.18);
}

/**
 * Snappy mischievous glitch chirp on hovering the Password Stealer villain.
 */
export function playStealerHoverSfx(): void {
  const now = performance.now();
  if (now - lastHoverMs < 75) return;
  lastHoverMs = now;
  const ctx = getContext(false);
  if (!ctx) return;
  playTone(ctx, 'sawtooth', 520, 290, 0, 0.09, 0.24);
  playTone(ctx, 'square', 390, 210, 0.045, 0.07, 0.18);
  playNoiseBurst(ctx, 'bandpass', 1900, 3.5, 0.01, 0.06, 0.14);
}

/**
 * Quick electric zap recoil when tapping the Password Stealer villain.
 */
export function playStealerTapSfx(): void {
  const ctx = getContext(true);
  if (!ctx) return;
  playTone(ctx, 'square', 460, 140, 0, 0.11, 0.28);
  playTone(ctx, 'triangle', 760, 320, 0.02, 0.09, 0.22);
  playNoiseBurst(ctx, 'bandpass', 2800, 4.2, 0, 0.08, 0.22);
}
