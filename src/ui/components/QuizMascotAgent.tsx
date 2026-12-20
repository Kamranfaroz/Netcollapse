import { useCallback, useEffect, useRef, useState } from 'react';
import type { NodeKind } from '../../sim';
import {
  playJudgeHoverSfx,
  playJudgeTapSfx,
  playJudgeWarpSfx,
  playMemeLoomSfx,
  playMemeNoSfx,
  playPixelSpeechBlip,
  playPortalJumpSfx,
  playRpgBoomSfx,
  playRpgChargeSfx,
  playRpgLaunchSfx,
} from '../sfx';
import type { StressTier } from '../stress';
import type { AppMode, PresetKey } from './TopBar';

type AnimVariant =
  | 'warp'
  | 'drop'
  | 'peek'
  | 'glitch'
  | 'portal-spin'
  | 'hatch-pop'
  | 'zip-corner'
  | 'phase-cloak';

type Gaze = 'quiz' | 'user' | 'squint' | 'wide' | 'meme-stare';
type VoiceKind = 'auditor' | 'intern' | 'muffled';
type PortalPhase = 'none' | 'leaving' | 'arriving';

type ScenePhase =
  | 'auditor-enter'
  | 'auditor-idle'
  | 'auditor-scan'
  | 'auditor-farewell'
  | 'auditor-exit'
  | 'away'
  | 'intern-enter'
  | 'auditor-loom'
  | 'mouth-cover'
  | 'drag-away'
  | 'auditor-return';

type SkitKind = 'meme-silence' | 'coffee-panic' | 'cable-snatch' | 'audit-scan';

interface Pos {
  x: number;
  y: number;
}

export interface HotNodeInfo {
  id: string;
  label: string;
  kind: NodeKind;
  tier: StressTier;
  status: string;
}

const DOCK_W = 96;
const DOCK_H = 104;
const DRAG_THRESHOLD_PX = 5;

const OBSTACLE_SELECTOR =
  '.incident-card, .inspector, .topbar, .side-panel, .telemetry-dock, .teach-dock, .replay-log-dock, .stage-reset-btn, .sprite-group, .preset-dd-menu';

const VARIANTS: readonly AnimVariant[] = [
  'warp',
  'drop',
  'peek',
  'glitch',
  'portal-spin',
  'hatch-pop',
  'zip-corner',
  'phase-cloak',
];

const SKITS: readonly SkitKind[] = [
  'meme-silence',
  'coffee-panic',
  'cable-snatch',
  'audit-scan',
];

const INTRO_LINES: Record<AppMode, readonly string[]> = {
  sandbox: [
    'Monitoring your chaos experiment.',
    'Go ahead. Break prod again.',
    'Try turning off the rate limiter. Dare you.',
    'Everything looks calm. Suspicious.',
    'Logging every click for SRE review.',
  ],
  custom: [
    'Architect mode? Brave.',
    'Do not put the database at the edge.',
    'One API node. Bold single point of failure.',
    'Drag responsibly. My lines are watching.',
    'Ooh, custom wiring. Let us break it.',
  ],
  incident: [
    'Oh. You again. Pick fast.',
    'Checking your architecture IQ...',
    'I see two bad guesses already.',
    'Take your time. Production is burning.',
    'Hm. Confident posture. Let us see.',
    'Logging this decision for the post-mortem.',
  ],
  learn: [
    'Class is in session. Follow me.',
    'Time to learn how servers survive.',
  ],
  replay: [
    'Forensics mode. Who broke it last time?',
    'Ah, replaying yesterday’s mistake.',
    'HAR files never lie. Engineers do.',
    'Let us see how bad that spike really was.',
  ],
};

const STEALER_LINES = [
  'No Auth TLS! Stealer is reading plaintext passwords!',
  'Password stealers reading logins! Add Auth TLS or WAF!',
  'Someone brought a leaked password list — lock the gates!',
] as const;

const STEALER_LEARN_LINES = [
  'No Auth TLS! He can read passwords — add TLS or WAF!',
  'Live attack! Without Auth TLS, passwords leak in plaintext!',
] as const;

const STEALER_TLS_LINES = [
  'Auth TLS stopped plaintext reading! Add WAF to drop spray!',
  'Passwords encrypted by TLS! Enable WAF to cut the load!',
] as const;

const DDOS_LINES = [
  'Evil Botnet flooding the edge! Enable WAF or RL!',
  'DDoS spike incoming! Not real users — turn on WAF!',
  'Bot army spotted at Source! Lock down the edge!',
] as const;

const DDOS_LEARN_LINES = [
  'Evil Botnet flooding! Not innocent Source — enable WAF!',
  'DDoS bots hitting the edge! Turn on WAF or Rate Limit!',
] as const;

const ATTACK_BLOCKED_LINES = {
  stealer: 'Nice! WAF blocked the Password Stealer!',
  ddos: 'Nice! WAF is dropping the Evil Botnet flood!',
  both: 'Perimeter held! WAF is blocking both attacks!',
} as const;

const EXIT_LINES = [
  'I cannot watch this. Stepping out.',
  'Paging SRE. Do not touch anything.',
  'Need coffee before I grade that.',
  'Saving this replay for the comedy reel.',
  'Going offline to contemplate your timeout.',
  'Be right back. Probably.',
  'Taking five. Keep the queue under 90%.',
] as const;

const HOVER_LINES = [
  'Stop hovering me. Watch the graphs.',
  'My monocle detects hesitation.',
  'I am not a hint button.',
  'Tap me for Pause or BOOM.',
  'Suspicious cursor movement.',
  'Drag me if I am in the way.',
  'Do I look like documentation?',
] as const;

const JUDGE_LINES = [
  'Bold choice. Are you sure?',
  'Interesting... wrong? Or genius?',
  'Mm. That is definitely a button.',
  'The previous engineer tried that too.',
  'Huh. Bold move in production.',
  'My logs say "maybe." Very helpful.',
  'Whoa. Did you read the other column?',
  'Suspiciously fast click.',
  'Wait — you really want to ship that?',
  'I am writing that down. No comment.',
  'Could save us. Could double the fire.',
  'Oh, sure, blame the traffic.',
] as const;

const WARN_LINES = [
  '{node} is sweating. Keep an eye on it.',
  'Queue climbing at {node}. Cute.',
  '{node} just entered warning zone.',
] as const;

const CRIT_LINES = [
  '{node} is glowing red! Good luck!',
  '{node} latency is screaming right now.',
  'Oh! {node} is melting! My favorite.',
  'Have you tried NOT overloading {node}?',
] as const;

const CRASH_LINES = [
  'RIP {node}. Gone but not forgotten.',
  '{node} just flatlined. Did you push prod?',
  'Zero sympathy for {node}.',
  'Crash confirmed on {node}. Nice work.',
] as const;

const PRESET_LINES: Partial<Record<PresetKey, readonly string[]>> = {
  'messaging-app': [
    'Encrypted chat surge! Watch TLS Crypto.',
    'Do not let the Msg Broker stall.',
  ],
  'university-portal': [
    '9 AM course registration? Brace yourself.',
    'Seat-sniper bots incoming on Auth TLS.',
  ],
};

const REFUSAL_LINES = [
  'Ah-ah-ah. No RPGs here.',
  'Nope. Put the launcher down.',
  'Nice try. Incident mode is read-only.',
  'Uh-uh. Not blowing up this screen.',
] as const;

const INTERN_LEAK_LINES = [
  'Psst! Pick the one with the—',
  'Hey! Quick tip, never do blind—',
  'I read the runbook! You should—',
  'Secret hint! The best fix is—',
] as const;

const INTERN_COFFEE_LINES = [
  'Boss! The DB queue is at 99%!',
  'Sir! Someone deployed on Friday!',
  'Alert! Cache TTL just hit zero!',
] as const;

const INTERN_CABLE_LINES = [
  'Psst, I found the cheat sheet—',
  'Hey! I got the admin password—',
  'Look! I fixed it with a fork—',
] as const;

const AUDITOR_LOOM_LINES = [
  'Sounds like a user problem.',
  'Nobody asked for your input.',
  'We do not speak of runbooks.',
] as const;

const AUDITOR_CABLE_LINES = [
  'Oops. Packet loss.',
  'Unplugged that for compliance.',
  'Redacting that hint immediately.',
] as const;

const MUFFLED_LINES = [
  'MMMPH!! MMMPHH!!',
  'MMFF! MMPH! HMPFF!!',
  'MMPH—! HMMMMFF!!',
] as const;

const SOLO_RETURN_LINES = [
  'Anyway. Where were we?',
  'Nobody was here. Keep guessing.',
  'What intern? We do not have interns.',
  'Ignore that noise. Carry on.',
  'False alarm. Keep clicking.',
] as const;

const SCAN_LINES = [
  'Scanning posture... 14% confidence.',
  'Diagnostic complete: needs more cache.',
  'Visor check: user appears caffeinated.',
  'Checking vibes... elevated latency.',
] as const;

function makeLcg(seed = 0x51a7f31) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function defaultPos(): Pos {
  if (typeof window === 'undefined') return { x: 1120, y: 560 };
  return {
    x: Math.max(16, window.innerWidth - 118),
    y: Math.max(64, window.innerHeight - 134),
  };
}

function clampToViewport(p: Pos): Pos {
  if (typeof window === 'undefined') return p;
  return {
    x: Math.max(16, Math.min(window.innerWidth - DOCK_W - 12, p.x)),
    y: Math.max(58, Math.min(window.innerHeight - DOCK_H - 12, p.y)),
  };
}

function rectsOverlap(a: DOMRect, b: DOMRect, pad = 10): boolean {
  return !(
    a.right + pad < b.left ||
    a.left - pad > b.right ||
    a.bottom + pad < b.top ||
    a.top - pad > b.bottom
  );
}

function makeRect(p: Pos): DOMRect {
  return {
    left: p.x,
    top: p.y,
    right: p.x + DOCK_W,
    bottom: p.y + DOCK_H,
    width: DOCK_W,
    height: DOCK_H,
    x: p.x,
    y: p.y,
    toJSON: () => ({}),
  } as DOMRect;
}

function getObstacleRects(selector = OBSTACLE_SELECTOR): DOMRect[] {
  if (typeof document === 'undefined') return [];
  return Array.from(document.querySelectorAll<HTMLElement | SVGElement>(selector))
    .map((el) => el.getBoundingClientRect())
    .filter((r) => r.width > 0 && r.height > 0);
}

function isPosBlocked(pt: Pos, obstacles: readonly DOMRect[], pad = 10): boolean {
  const rect = makeRect(pt);
  return obstacles.some((ob) => rectsOverlap(rect, ob, pad));
}

function nudgeOutOfObstacles(pt: Pos): Pos {
  if (typeof document === 'undefined' || typeof window === 'undefined') return pt;
  const obstacles = getObstacleRects('.incident-card, .inspector, .topbar, .side-panel, .telemetry-dock');
  if (!isPosBlocked(pt, obstacles, 8)) return pt;

  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const candidates: Pos[] = [
    { x: vw - DOCK_W - 18, y: vh - DOCK_H - 18 },
    { x: 18, y: vh - DOCK_H - 18 },
    { x: vw - DOCK_W - 18, y: 66 },
    { x: 18, y: 66 },
    { x: vw - DOCK_W - 18, y: vh / 2 - DOCK_H / 2 },
    { x: 18, y: vh / 2 - DOCK_H / 2 },
  ].map(clampToViewport);

  let best = defaultPos();
  let bestDist = Infinity;
  for (const cand of candidates) {
    if (isPosBlocked(cand, obstacles, 8)) continue;
    const d = Math.hypot(cand.x - pt.x, cand.y - pt.y);
    if (d < bestDist) {
      bestDist = d;
      best = cand;
    }
  }
  return best;
}

function pickQuizSpot(): Pos | null {
  if (typeof document === 'undefined' || typeof window === 'undefined') return null;
  const card = document.querySelector<HTMLElement>('.incident-card.is-alert');
  if (!card) return null;
  const rect = card.getBoundingClientRect();
  if (rect.width === 0) return null;

  const obstacles = getObstacleRects('.incident-card, .topbar');
  const candidates: Pos[] = [
    { x: rect.right + 16, y: rect.bottom - DOCK_H },
    { x: rect.right + 16, y: rect.top + 8 },
    { x: rect.left - DOCK_W - 16, y: rect.bottom - DOCK_H },
    { x: rect.left - DOCK_W - 16, y: rect.top + 8 },
    { x: window.innerWidth - DOCK_W - 18, y: window.innerHeight - DOCK_H - 18 },
  ].map(clampToViewport);

  for (const cand of candidates) {
    if (!isPosBlocked(cand, obstacles, 8)) return cand;
  }
  return candidates[0] ?? null;
}

function pickOpenRoamingSpot(current: Pos, rng: () => number, preferNearby = false): Pos {
  if (typeof window === 'undefined') return current;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const obstacles = getObstacleRects();

  const raw: Pos[] = [
    { x: 18, y: 66 },
    { x: vw - DOCK_W - 18, y: 66 },
    { x: 18, y: vh - DOCK_H - 18 },
    { x: vw - DOCK_W - 18, y: vh - DOCK_H - 18 },
    { x: 18, y: vh / 2 - DOCK_H / 2 },
    { x: vw - DOCK_W - 18, y: vh / 2 - DOCK_H / 2 },
  ];

  const cols = 5;
  const rows = 4;
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      raw.push({
        x: 24 + ((vw - DOCK_W - 48) * c) / Math.max(1, cols - 1),
        y: 66 + ((vh - DOCK_H - 88) * r) / Math.max(1, rows - 1),
      });
    }
  }

  const clearSpots = raw
    .map(clampToViewport)
    .filter((cand) => !isPosBlocked(cand, obstacles, 12));

  if (clearSpots.length === 0) {
    return nudgeOutOfObstacles(current);
  }

  if (preferNearby) {
    const nearby = clearSpots.filter((p) => {
      const d = Math.hypot(p.x - current.x, p.y - current.y);
      return d >= 90 && d <= 360;
    });
    if (nearby.length > 0) {
      return nearby[Math.floor(rng() * nearby.length)] ?? nearby[0]!;
    }
  }

  const distant = clearSpots.filter((p) => Math.hypot(p.x - current.x, p.y - current.y) > 90);
  const pool = distant.length > 0 ? distant : clearSpots;
  return pool[Math.floor(rng() * pool.length)] ?? pool[0]!;
}

interface RpgAim {
  /** Local pitch angle in degrees after horizontal mirroring (clamped so it stays clear of the head). */
  angleDeg: number;
  /** True when targeting to the left of the mascot; flips horizontally while keeping grip & sight upright. */
  flipX: boolean;
}

function computeRpgAim(sx: number, sy: number, tx: number, ty: number): RpgAim {
  const dx = tx - sx;
  const dy = ty - sy;
  const flipX = dx < 0;
  const rawDeg = (Math.atan2(dy, Math.abs(dx)) * 180) / Math.PI;
  return {
    angleDeg: Math.max(-42, Math.min(42, rawDeg)),
    flipX,
  };
}

function AuditorSprite({
  gaze,
  showScan,
  showCable,
  showRpg,
  rpgAim = null,
  threatMode = 'none',
}: {
  gaze: Gaze;
  showScan?: boolean;
  showCable?: boolean;
  showRpg?: boolean;
  rpgAim?: RpgAim | null;
  threatMode?: 'none' | 'alert' | 'tls' | 'shielded';
}) {
  const isMeme = gaze === 'meme-stare';
  const eyeOffsetX = showRpg && rpgAim ? (rpgAim.flipX ? -1 : 1) : gaze === 'quiz' ? -1 : 0;

  return (
    <div className="quiz-3d-layers" aria-hidden="true">
      {/* Back cloak depth plane */}
      <svg
        className="quiz-sprite quiz-layer-back"
        viewBox="0 0 24 26"
        width={72}
        height={78}
        shapeRendering="crispEdges"
      >
        <rect x={3} y={2} width={3} height={3} fill="#0b0d14" />
        <rect x={18} y={2} width={3} height={3} fill="#0b0d14" />
        <rect x={3} y={5} width={18} height={15} fill="#0b0d14" />
        <rect x={5} y={19} width={14} height={5} fill="#141824" />
        <rect x={2} y={7} width={2} height={11} fill="#3d375e" />
        <rect x={20} y={7} width={2} height={11} fill="#25293b" />
      </svg>

      {/* Main crisp 16-bit body plane */}
      <svg
        className="quiz-sprite quiz-layer-mid"
        viewBox="0 0 24 26"
        width={72}
        height={78}
        shapeRendering="crispEdges"
      >
        <rect x={3} y={1} width={3} height={3} fill="#090b0f" />
        <rect x={4} y={2} width={2} height={2} fill="#464b68" />
        <rect x={18} y={1} width={3} height={3} fill="#090b0f" />
        <rect x={18} y={2} width={2} height={2} fill="#464b68" />

        <rect x={4} y={4} width={16} height={15} fill="#090b0f" />
        <rect x={2} y={7} width={20} height={11} fill="#090b0f" />
        <rect x={5} y={18} width={14} height={5} fill="#090b0f" />
        <rect x={3} y={21} width={4} height={3} fill="#090b0f" />
        <rect x={10} y={22} width={4} height={3} fill="#090b0f" />
        <rect x={17} y={21} width={4} height={3} fill="#090b0f" />

        <rect x={5} y={5} width={14} height={12} fill="#2d3247" />
        <rect x={3} y={8} width={18} height={9} fill="#2d3247" />
        <rect x={5} y={5} width={14} height={2} fill="#4d5478" />
        <rect x={5} y={7} width={1} height={9} fill="#3f4666" />
        <rect x={18} y={7} width={1} height={9} fill="#1b1f2e" />
        <rect x={6} y={17} width={12} height={5} fill="#202436" />
        <rect x={4} y={20} width={3} height={3} fill="#202436" />
        <rect x={10} y={20} width={4} height={4} fill="#202436" />
        <rect x={17} y={20} width={3} height={3} fill="#202436" />

        <rect x={5} y={8} width={14} height={7} fill="#0e1019" />
        <rect x={6} y={16} width={12} height={1} fill="#6b5fa8" />
        <rect x={11} y={17} width={2} height={2} fill="#d49a3a" />

        {showCable && (
          <g>
            <rect x={0} y={14} width={4} height={2} fill="#8fa6ec" />
            <rect x={1} y={13} width={2} height={1} fill="#e8b85f" />
            <rect x={0} y={16} width={2} height={1} fill="#e04f5f" />
          </g>
        )}
      </svg>

      {/* Foreground depth plane: eyes, monocle, scan beam, RPG launcher */}
      <svg
        className="quiz-sprite quiz-layer-front"
        viewBox="0 0 24 26"
        width={72}
        height={78}
        shapeRendering="crispEdges"
        style={{ overflow: 'visible' }}
      >
        {isMeme ? (
          <>
            <rect x={6} y={9} width={4} height={4} fill="#f0f2f8" />
            <rect x={7} y={10} width={2} height={3} fill="#090b0f" />
            <rect x={7} y={10} width={1} height={1} fill="#ffffff" />
            <rect x={14} y={9} width={4} height={4} fill="#f0f2f8" />
            <rect x={15} y={10} width={2} height={3} fill="#090b0f" />
            <rect x={15} y={10} width={1} height={1} fill="#ffffff" />
            <rect x={11} y={13} width={2} height={1} fill="#8e96a8" />
          </>
        ) : gaze === 'squint' ? (
          <>
            <rect x={6 + eyeOffsetX} y={11} width={4} height={1} fill="#e8b85f" />
            <rect x={14 + eyeOffsetX} y={11} width={4} height={1} fill="#e8b85f" />
            <rect x={6 + eyeOffsetX} y={10} width={3} height={1} fill="#a88038" />
            <rect x={15 + eyeOffsetX} y={10} width={3} height={1} fill="#a88038" />
          </>
        ) : gaze === 'wide' ? (
          <>
            <rect x={6 + eyeOffsetX} y={9} width={4} height={4} fill="#f0f2f8" />
            <rect x={8 + eyeOffsetX} y={10} width={1} height={2} fill="#090b0f" />
            <rect x={14 + eyeOffsetX} y={9} width={4} height={4} fill="#f0f2f8" />
            <rect x={16 + eyeOffsetX} y={10} width={1} height={2} fill="#090b0f" />
          </>
        ) : (
          <>
            <rect x={6 + eyeOffsetX} y={10} width={3} height={3} fill="#e8b85f" />
            <rect x={6 + eyeOffsetX} y={10} width={1} height={1} fill="#fff4d6" />
            <rect x={15 + eyeOffsetX} y={10} width={3} height={3} fill="#e8b85f" />
            <rect x={15 + eyeOffsetX} y={10} width={1} height={1} fill="#fff4d6" />
            <rect x={14 + eyeOffsetX} y={9} width={5} height={1} fill="#8fa6ec" />
            <rect x={14 + eyeOffsetX} y={13} width={5} height={1} fill="#8fa6ec" />
            <rect x={18 + eyeOffsetX} y={10} width={1} height={3} fill="#8fa6ec" />
            <rect x={19 + eyeOffsetX} y={14} width={1} height={2} fill="#8fa6ec" />
          </>
        )}

        {showScan && (
          <rect
            className="quiz-scan-beam"
            x={4}
            y={8}
            width={16}
            height={1}
            fill="#e8b85f"
          />
        )}

        {threatMode === 'alert' && (
          <g className="quiz-threat-badge">
            <rect x={10} y={-5} width={4} height={5} fill="#090b0f" />
            <rect x={11} y={-4} width={2} height={3} fill="#ff2e4c" />
            <rect x={10} y={1} width={4} height={3} fill="#090b0f" />
            <rect x={11} y={2} width={2} height={1} fill="#fde047" />
          </g>
        )}

        {threatMode === 'tls' && (
          <g>
            <rect x={10} y={-5} width={4} height={4} fill="#090b0f" />
            <rect x={11} y={-4} width={2} height={2} fill="#38bdf8" />
          </g>
        )}

        {threatMode === 'shielded' && (
          <g>
            <rect x={10} y={-4} width={4} height={4} fill="#090b0f" />
            <rect x={11} y={-3} width={2} height={2} fill="#c084fc" />
          </g>
        )}

        {showRpg && (() => {
          const flipX = rpgAim?.flipX ?? false;
          const angle = rpgAim?.angleDeg ?? 0;
          const txForm = `translate(12, 17.5) ${flipX ? 'scale(-1, 1)' : ''} rotate(${angle.toFixed(1)}) translate(-11, -14)`;
          return (
            <g transform={txForm}>
              {/* Rear flared exhaust venturi + dark silhouette */}
              <rect x={-4} y={10} width={3} height={8} fill="#090b0f" />
              <rect x={-3} y={11} width={2} height={6} fill="#394055" />
              <rect x={-3} y={11} width={1} height={2} fill="#6b7694" />
              <rect x={-4} y={13} width={2} height={2} fill="#f59e0b" />
              <rect x={-5} y={13.5} width={1} height={1} fill="#fde047" />

              {/* Main olive-steel RPG-7 launch tube */}
              <rect x={-1} y={11} width={17} height={6} fill="#090b0f" />
              <rect x={0} y={12} width={15} height={4} fill="#3f5236" />
              <rect x={0} y={12} width={15} height={1} fill="#728f61" />
              <rect x={0} y={15} width={15} height={1} fill="#253220" />

              {/* Mahogany wood heat-shield band */}
              <rect x={4} y={11} width={5} height={6} fill="#090b0f" />
              <rect x={5} y={12} width={3} height={4} fill="#7a4427" />
              <rect x={5} y={12} width={3} height={1} fill="#b06b42" />

              {/* Top flip-up iron sight & tiny blue optic glint */}
              <rect x={9} y={8} width={4} height={4} fill="#090b0f" />
              <rect x={10} y={9} width={2} height={2} fill="#464f69" />
              <rect x={11} y={9} width={1} height={1} fill="#8fa6ec" />

              {/* Dual vertical pistol grips */}
              <rect x={3} y={16} width={3} height={4} fill="#090b0f" />
              <rect x={4} y={17} width={1} height={2} fill="#5c3621" />
              <rect x={10} y={16} width={3} height={4} fill="#090b0f" />
              <rect x={11} y={17} width={1} height={2} fill="#3a4259" />

              {/* Muzzle collar ring */}
              <rect x={14} y={10} width={3} height={8} fill="#090b0f" />
              <rect x={15} y={11} width={1} height={6} fill="#6b7694" />

              {/* Classic protruding conical pixel RPG warhead */}
              <rect x={17} y={12} width={2} height={4} fill="#090b0f" />
              <rect x={17} y={13} width={2} height={2} fill="#c5cad6" />
              <rect x={18} y={10} width={4} height={8} fill="#090b0f" />
              <rect x={19} y={11} width={3} height={6} fill="#a81d34" />
              <rect x={19} y={11} width={3} height={2} fill="#e04f5f" />
              <rect x={22} y={11} width={2} height={6} fill="#090b0f" />
              <rect x={22} y={12} width={2} height={4} fill="#ff2e4c" />
              <rect x={24} y={13} width={2} height={2} fill="#090b0f" />
              <rect x={24} y={13} width={1} height={2} fill="#fde047" />
              <rect x={25} y={13.5} width={1} height={1} fill="#fff8cc" />
            </g>
          );
        })()}
      </svg>
    </div>
  );
}

function InternSprite({ panicked, covered }: { panicked: boolean; covered: boolean }) {
  return (
    <div className="quiz-3d-layers" aria-hidden="true">
      <svg
        className="quiz-sprite quiz-layer-back"
        viewBox="0 0 22 22"
        width={60}
        height={60}
        shapeRendering="crispEdges"
      >
        <rect x={3} y={5} width={16} height={13} fill="#0b0d14" />
        <rect x={2} y={8} width={18} height={7} fill="#1b4d42" />
      </svg>

      <svg
        className="quiz-sprite quiz-layer-mid"
        viewBox="0 0 22 22"
        width={60}
        height={60}
        shapeRendering="crispEdges"
      >
        <rect x={10} y={1} width={2} height={3} fill="#090b0f" />
        <rect x={10} y={1} width={2} height={2} fill="#4cc38a" />
        <rect x={4} y={4} width={14} height={13} fill="#090b0f" />
        <rect x={2} y={7} width={18} height={8} fill="#090b0f" />
        <rect x={6} y={17} width={4} height={3} fill="#090b0f" />
        <rect x={12} y={17} width={4} height={3} fill="#090b0f" />
        <rect x={5} y={5} width={12} height={11} fill="#2e7d6c" />
        <rect x={3} y={8} width={16} height={6} fill="#2e7d6c" />
        <rect x={5} y={5} width={12} height={2} fill="#4cc38a" />
        <rect x={7} y={17} width={2} height={2} fill="#235c50" />
        <rect x={13} y={17} width={2} height={2} fill="#235c50" />
        <rect x={5} y={7} width={12} height={7} fill="#0d131a" />
      </svg>

      <svg
        className="quiz-sprite quiz-layer-front"
        viewBox="0 0 22 22"
        width={60}
        height={60}
        shapeRendering="crispEdges"
      >
        {panicked ? (
          <>
            <rect x={6} y={8} width={4} height={4} fill="#eef1fb" />
            <rect x={7} y={9} width={1} height={2} fill="#090b0f" />
            <rect x={12} y={8} width={4} height={4} fill="#eef1fb" />
            <rect x={13} y={9} width={1} height={2} fill="#090b0f" />
          </>
        ) : (
          <>
            <rect x={7} y={9} width={2} height={2} fill="#a3f0c8" />
            <rect x={13} y={9} width={2} height={2} fill="#a3f0c8" />
            <rect x={9} y={12} width={4} height={1} fill="#4cc38a" />
          </>
        )}

        {covered && (
          <g>
            <rect x={3} y={11} width={16} height={5} fill="#090b0f" />
            <rect x={4} y={12} width={14} height={3} fill="#464d6d" />
            <rect x={5} y={12} width={12} height={1} fill="#6e7699" />
            <rect x={8} y={13} width={1} height={2} fill="#202436" />
            <rect x={11} y={13} width={1} height={2} fill="#202436" />
            <rect x={14} y={13} width={1} height={2} fill="#202436" />
          </g>
        )}
      </svg>
    </div>
  );
}

export interface QuizMascotAgentProps {
  mode: AppMode;
  preset?: PresetKey;
  systemTier: StressTier;
  hotNode?: HotNodeInfo | null;
  selectedNodeId?: string | null;
  quizActive?: boolean;
  quizChoiceKey?: string;
  teachTargetNodeId?: string | null;
  teachLine?: string;
  hasCredStuffing?: boolean;
  hasDdos?: boolean;
  wafEnabled?: boolean;
  hasTls?: boolean;
  canBoom?: boolean;
  simPaused?: boolean;
  onBoomNode?: (nodeId: string) => void;
  reducedMotion: boolean;
}

export function QuizMascotAgent({
  mode,
  preset,
  systemTier,
  hotNode = null,
  selectedNodeId = null,
  quizActive = false,
  quizChoiceKey,
  teachTargetNodeId = null,
  teachLine,
  hasCredStuffing = false,
  hasDdos = false,
  wafEnabled = false,
  hasTls = false,
  canBoom = false,
  simPaused = false,
  onBoomNode,
  reducedMotion,
}: QuizMascotAgentProps) {
  const [scene, setScene] = useState<ScenePhase>('auditor-enter');
  const [variant, setVariant] = useState<AnimVariant>('warp');
  const [activeSkit, setActiveSkit] = useState<SkitKind>('meme-silence');
  const [gaze, setGaze] = useState<Gaze>('user');
  const [speechFull, setSpeechFull] = useState<string>('');
  const [speechShown, setSpeechShown] = useState<string>('');
  const [speechVoice, setSpeechVoice] = useState<VoiceKind>('auditor');
  const [paused, setPaused] = useState(false);
  const [controlsOpen, setControlsOpen] = useState(false);
  const [pos, setPos] = useState<Pos>(() => defaultPos());
  const [hasMoved, setHasMoved] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const [portalPhase, setPortalPhase] = useState<PortalPhase>('none');
  const [firingRpg, setFiringRpg] = useState(false);
  const [rpgAim, setRpgAim] = useState<RpgAim | null>(null);
  const [fingerWag, setFingerWag] = useState(false);
  const [rocketState, setRocketState] = useState<{ x: number; y: number; angle: number } | null>(
    null,
  );
  const [boomFx, setBoomFx] = useState<{ x: number; y: number; id: number } | null>(null);

  const rngRef = useRef(makeLcg(0x7c9b31));
  const variantIdxRef = useRef(0);
  const skitIdxRef = useRef(0);
  const cycleCountRef = useRef(0);
  const mountChoiceRef = useRef(true);
  const pauseMountedRef = useRef(false);
  const lastAlertKeyRef = useRef<string>('');
  const lastAlertAtRef = useRef<number>(0);
  const lastCredRef = useRef<boolean>(hasCredStuffing);
  const lastDdosRef = useRef<boolean>(hasDdos);
  const lastWafRef = useRef<boolean>(wafEnabled);
  const lastTlsRef = useRef<boolean>(hasTls);
  const restoreTeachTimerRef = useRef<number | null>(null);
  const boomSeqRef = useRef(0);
  const rpgBusyRef = useRef(false);
  const portalBusyRef = useRef(false);

  const prevModeRef = useRef<AppMode>(mode);
  const modeRef = useRef<AppMode>(mode);
  modeRef.current = mode;
  const teachLineRef = useRef<string | undefined>(teachLine);
  teachLineRef.current = teachLine;
  const learnBoomCountRef = useRef(0);
  const learnBoomThresholdRef = useRef(0);
  const isPaused = paused || simPaused;
  const pausedRef = useRef(isPaused);
  pausedRef.current = isPaused;
  const hasMovedRef = useRef(hasMoved);
  hasMovedRef.current = hasMoved;
  const sceneRef = useRef<ScenePhase>(scene);
  sceneRef.current = scene;
  const posRef = useRef<Pos>(pos);
  posRef.current = pos;
  const reducedRef = useRef(reducedMotion);
  reducedRef.current = reducedMotion;
  const onBoomNodeRef = useRef(onBoomNode);
  onBoomNodeRef.current = onBoomNode;

  const anchorRef = useRef<HTMLDivElement | null>(null);
  const rigRef = useRef<HTMLDivElement | null>(null);
  const auditorBtnRef = useRef<HTMLButtonElement | null>(null);
  const timersRef = useRef<number[]>([]);
  const speechIntervalRef = useRef<number | null>(null);
  const hoverClearTimerRef = useRef<number | null>(null);
  const portalTimersRef = useRef<number[]>([]);
  const rpgRafRef = useRef<number | null>(null);
  const rpgChargeTimerRef = useRef<number | null>(null);
  const boomTimerRef = useRef<number | null>(null);
  const fingerTimerRef = useRef<number | null>(null);
  const suppressTapRef = useRef(false);
  const dragRef = useRef<{
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    lastPos: Pos;
    moved: boolean;
  } | null>(null);

  const scheduleTimer = useCallback((fn: () => void, ms: number) => {
    const id = window.setTimeout(() => {
      timersRef.current = timersRef.current.filter((t) => t !== id);
      fn();
    }, ms);
    timersRef.current.push(id);
    return id;
  }, []);

  const clearScheduled = useCallback(() => {
    for (const id of timersRef.current) window.clearTimeout(id);
    timersRef.current = [];
  }, []);

  const clearPortalTimers = useCallback(() => {
    for (const id of portalTimersRef.current) window.clearTimeout(id);
    portalTimersRef.current = [];
    portalBusyRef.current = false;
  }, []);

  const pick = useCallback(<T,>(list: readonly T[]): T => {
    const idx = Math.floor(rngRef.current() * list.length);
    return list[idx] ?? list[0]!;
  }, []);

  const say = useCallback(
    (text: string, voice: VoiceKind = 'auditor', transientMs?: number, charMs = 26) => {
      if (speechIntervalRef.current !== null) {
        window.clearInterval(speechIntervalRef.current);
        speechIntervalRef.current = null;
      }
      if (hoverClearTimerRef.current !== null) {
        window.clearTimeout(hoverClearTimerRef.current);
        hoverClearTimerRef.current = null;
      }

      setSpeechVoice(voice);
      setSpeechFull(text);

      if (reducedRef.current) {
        setSpeechShown(text);
      } else {
        setSpeechShown('');
        let i = 0;
        let blip = 0;
        speechIntervalRef.current = window.setInterval(() => {
          i += 1;
          const ch = text[i - 1] ?? '';
          setSpeechShown(text.slice(0, i));
          if (ch !== ' ' && ch !== '' && blip % 2 === 0) {
            playPixelSpeechBlip(voice, ch.charCodeAt(0));
          }
          if (ch !== ' ') blip += 1;
          if (i >= text.length && speechIntervalRef.current !== null) {
            window.clearInterval(speechIntervalRef.current);
            speechIntervalRef.current = null;
          }
        }, charMs);
      }

      if (transientMs !== undefined) {
        hoverClearTimerRef.current = window.setTimeout(() => {
          hoverClearTimerRef.current = null;
          setSpeechFull((cur) => (cur === text ? '' : cur));
          setSpeechShown((cur) => (cur === text ? '' : cur));
        }, transientMs);
      }
    },
    [],
  );

  // Portal teleport instead of sliding across components
  const portalHopTo = useCallback(
    (dest: Pos, playSound = true) => {
      const clamped = clampToViewport(dest);
      if (Math.hypot(clamped.x - posRef.current.x, clamped.y - posRef.current.y) < 18) {
        return;
      }
      if (reducedRef.current) {
        setPos(clamped);
        return;
      }
      clearPortalTimers();
      portalBusyRef.current = true;
      if (playSound) playPortalJumpSfx();
      setPortalPhase('leaving');

      const t1 = window.setTimeout(() => {
        setPos(clamped);
        setPortalPhase('arriving');
        const t2 = window.setTimeout(() => {
          setPortalPhase('none');
          portalBusyRef.current = false;
        }, 260);
        portalTimersRef.current.push(t2);
      }, 220);
      portalTimersRef.current.push(t1);
    },
    [clearPortalTimers],
  );

  const runSkit = useCallback(
    (onDone: () => void) => {
      const skit = SKITS[skitIdxRef.current % SKITS.length]!;
      skitIdxRef.current += 1;
      setActiveSkit(skit);

      if (skit === 'audit-scan') {
        setVariant('phase-cloak');
        setScene('auditor-scan');
        setGaze('squint');
        playJudgeWarpSfx('in');
        const scanLine = pick(SCAN_LINES);
        say(scanLine, 'auditor');
        scheduleTimer(() => {
          setScene('auditor-idle');
          setGaze('user');
          onDone();
        }, Math.max(2400, scanLine.length * 26 + 900));
        return;
      }

      const internLine =
        skit === 'coffee-panic'
          ? pick(INTERN_COFFEE_LINES)
          : skit === 'cable-snatch'
            ? pick(INTERN_CABLE_LINES)
            : pick(INTERN_LEAK_LINES);

      const loomLine =
        skit === 'cable-snatch'
          ? pick(AUDITOR_CABLE_LINES)
          : skit === 'coffee-panic'
            ? pick(AUDITOR_LOOM_LINES)
            : '';

      setScene('intern-enter');
      setGaze('meme-stare');
      playJudgeWarpSfx('in');
      say(internLine, 'intern');

      scheduleTimer(() => {
        setScene('auditor-loom');
        playMemeLoomSfx();
        if (loomLine) say(loomLine, 'auditor');
      }, 1750);

      scheduleTimer(() => {
        setScene('mouth-cover');
        say(pick(MUFFLED_LINES), 'muffled');
      }, 2850);

      scheduleTimer(() => {
        setScene('drag-away');
        playJudgeWarpSfx('out');
      }, 4200);

      scheduleTimer(() => {
        setScene('away');
        setControlsOpen(false);
        setSpeechFull('');
        setSpeechShown('');
        scheduleTimer(onDone, 780);
      }, 4700);
    },
    [pick, say, scheduleTimer],
  );

  const startAuditorCycleRef = useRef<(returnFromSkit?: boolean) => void>(() => {});

  const scheduleCycleExit = useCallback(() => {
    const dwellMs = 11000 + Math.floor(rngRef.current() * 2800);
    scheduleTimer(() => {
      if (pausedRef.current || rpgBusyRef.current || modeRef.current === 'learn') {
        if (!pausedRef.current) scheduleCycleExit();
        return;
      }
      const byeText = pick(EXIT_LINES);
      setScene('auditor-farewell');
      setGaze('squint');
      say(byeText, 'auditor');
      const readMs = Math.max(2400, byeText.length * 26 + 1400);

      scheduleTimer(() => {
        if (pausedRef.current || rpgBusyRef.current) {
          setScene('auditor-idle');
          setGaze('user');
          if (!pausedRef.current) scheduleCycleExit();
          return;
        }
        setScene('auditor-exit');
        playJudgeWarpSfx('out');

        scheduleTimer(() => {
          setScene('away');
          setControlsOpen(false);
          setSpeechFull('');
          setSpeechShown('');

          scheduleTimer(() => {
            if (pausedRef.current) {
              setScene('auditor-idle');
              setGaze('user');
              return;
            }
            if (!hasMovedRef.current) {
              const spot = pickQuizSpot() ?? pickOpenRoamingSpot(posRef.current, rngRef.current);
              setPos(spot);
            }
            cycleCountRef.current += 1;
            if (cycleCountRef.current % 2 === 1) {
              runSkit(() => startAuditorCycleRef.current(true));
            } else {
              startAuditorCycleRef.current(false);
            }
          }, 2000);
        }, 380);
      }, readMs);
    }, dwellMs);
  }, [pick, runSkit, say, scheduleTimer]);

  const startAuditorCycle = useCallback(
    (returnFromSkit = false) => {
      clearScheduled();
      if (modeRef.current === 'learn') {
        setScene('auditor-idle');
        setGaze('quiz');
        return;
      }
      const nextVar = VARIANTS[variantIdxRef.current % VARIANTS.length]!;
      variantIdxRef.current += 1;
      setVariant(nextVar);
      setScene(returnFromSkit ? 'auditor-return' : 'auditor-enter');
      setGaze(returnFromSkit ? 'squint' : 'quiz');
      playJudgeWarpSfx('in');
      const introText = returnFromSkit
        ? pick(SOLO_RETURN_LINES)
        : pick(INTRO_LINES[modeRef.current]);
      say(introText, 'auditor', 3600);

      scheduleTimer(() => {
        setScene('auditor-idle');
        setGaze('user');
      }, 420);

      if (!pausedRef.current) {
        scheduleCycleExit();
      }
    },
    [clearScheduled, pick, say, scheduleCycleExit, scheduleTimer],
  );
  startAuditorCycleRef.current = startAuditorCycle;

  useEffect(() => {
    const initSpot = window.setTimeout(() => {
      if (!pausedRef.current && !hasMovedRef.current) {
        setPos(pickOpenRoamingSpot(posRef.current, rngRef.current));
      }
    }, 60);
    startAuditorCycle(false);
    return () => {
      window.clearTimeout(initSpot);
      clearScheduled();
      clearPortalTimers();
      if (speechIntervalRef.current !== null) window.clearInterval(speechIntervalRef.current);
      if (hoverClearTimerRef.current !== null) window.clearTimeout(hoverClearTimerRef.current);
      if (rpgRafRef.current !== null) window.cancelAnimationFrame(rpgRafRef.current);
      if (rpgChargeTimerRef.current !== null) window.clearTimeout(rpgChargeTimerRef.current);
      if (boomTimerRef.current !== null) window.clearTimeout(boomTimerRef.current);
      if (fingerTimerRef.current !== null) window.clearTimeout(fingerTimerRef.current);
      if (restoreTeachTimerRef.current !== null) window.clearTimeout(restoreTeachTimerRef.current);
    };
  }, [startAuditorCycle, clearScheduled, clearPortalTimers]);

  // Clean pause / resume toggle (tracks both mascot pause and simulation pause)
  useEffect(() => {
    if (!pauseMountedRef.current) {
      pauseMountedRef.current = true;
      return;
    }
    clearScheduled();
    clearPortalTimers();
    if (isPaused) {
      // Cancel any in-flight RPG launch so nothing explodes or hangs while paused.
      if (rpgRafRef.current !== null) {
        window.cancelAnimationFrame(rpgRafRef.current);
        rpgRafRef.current = null;
      }
      if (rpgChargeTimerRef.current !== null) {
        window.clearTimeout(rpgChargeTimerRef.current);
        rpgChargeTimerRef.current = null;
      }
      if (boomTimerRef.current !== null) {
        window.clearTimeout(boomTimerRef.current);
        boomTimerRef.current = null;
      }
      if (fingerTimerRef.current !== null) {
        window.clearTimeout(fingerTimerRef.current);
        fingerTimerRef.current = null;
      }
      if (restoreTeachTimerRef.current !== null) {
        window.clearTimeout(restoreTeachTimerRef.current);
        restoreTeachTimerRef.current = null;
      }
      rpgBusyRef.current = false;
      setFiringRpg(false);
      setRpgAim(null);
      setFingerWag(false);
      setRocketState(null);
      setBoomFx(null);
      setPortalPhase('none');
      setScene('auditor-idle');
      setGaze('user');
      say(simPaused ? 'Simulation paused — press Play to resume.' : 'Paused — press Play to resume.', 'auditor', undefined, 0);
    } else {
      setScene('auditor-idle');
      setGaze(modeRef.current === 'learn' ? 'quiz' : 'user');
      if (modeRef.current === 'learn' && teachLineRef.current) {
        say(teachLineRef.current, 'auditor', undefined, 34);
      } else {
        setSpeechFull('');
        setSpeechShown('');
        scheduleCycleExit();
      }
    }
  }, [isPaused, simPaused, clearScheduled, clearPortalTimers, say, scheduleCycleExit]);

  // Periodic portal jump to a fresh open spot while idle & unpaused
  useEffect(() => {
    if (
      isPaused ||
      isDragging ||
      controlsOpen ||
      isHovered ||
      quizActive ||
      firingRpg ||
      mode === 'learn'
    ) {
      return;
    }
    const id = window.setInterval(() => {
      if (sceneRef.current !== 'auditor-idle' || portalBusyRef.current || rpgBusyRef.current) return;
      const next = pickOpenRoamingSpot(posRef.current, rngRef.current, true);
      portalHopTo(next);
    }, 13000);
    return () => window.clearInterval(id);
  }, [isPaused, isDragging, controlsOpen, isHovered, quizActive, firingRpg, mode, portalHopTo]);

  // Guided Tour (Learn Mode): cancel ambient skits/exits, only speak teaching lines at a crisp pace.
  useEffect(() => {
    if (restoreTeachTimerRef.current !== null) {
      window.clearTimeout(restoreTeachTimerRef.current);
      restoreTeachTimerRef.current = null;
    }
    if (mode !== 'learn') {
      learnBoomCountRef.current = 0;
      learnBoomThresholdRef.current = 0;
      return;
    }
    clearScheduled();
    const t = window.setTimeout(() => {
      setScene('auditor-idle');
      setGaze('quiz');
      if (teachLine) {
        say(teachLine, 'auditor', undefined, 34);
      }
      if (!teachTargetNodeId) {
        portalHopTo(defaultPos());
        return;
      }
      const el =
        teachTargetNodeId === 'source'
          ? document.querySelector<SVGGElement>('.stage-svg .sprite-group[aria-label^="Source"]')
          : document.querySelector<SVGGElement>(`.stage-svg [data-node-id="${teachTargetNodeId}"]`);
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const aboveY = rect.top - DOCK_H - 12;
      const belowY = rect.bottom + 14;
      const candidate: Pos = clampToViewport({
        x: rect.left + rect.width / 2 - DOCK_W / 2,
        y: aboveY >= 64 ? aboveY : belowY,
      });
      portalHopTo(candidate);
    }, 100);
    return () => {
      window.clearTimeout(t);
      if (restoreTeachTimerRef.current !== null) {
        window.clearTimeout(restoreTeachTimerRef.current);
        restoreTeachTimerRef.current = null;
      }
    };
  }, [mode, teachTargetNodeId, teachLine, clearScheduled, portalHopTo, say]);

  // React to Password Stealer, Evil Botnet (DDoS), and WAF block transitions in EVERY mode.
  useEffect(() => {
    const prevCred = lastCredRef.current;
    const prevDdos = lastDdosRef.current;
    const prevWaf = lastWafRef.current;
    const prevTls = lastTlsRef.current;
    lastCredRef.current = hasCredStuffing;
    lastDdosRef.current = hasDdos;
    lastWafRef.current = wafEnabled;
    lastTlsRef.current = hasTls;

    if (rpgBusyRef.current || pausedRef.current) return;

    const credStarted = !prevCred && hasCredStuffing;
    const ddosStarted = !prevDdos && hasDdos;
    const wafToggled = prevWaf !== wafEnabled && (hasCredStuffing || hasDdos);
    const tlsToggled = prevTls !== hasTls && hasCredStuffing && !wafEnabled;
    const attackEnded = (prevCred || prevDdos) && !hasCredStuffing && !hasDdos;

    if (!credStarted && !ddosStarted && !wafToggled && !tlsToggled) {
      if (attackEnded && (sceneRef.current === 'auditor-idle' || sceneRef.current === 'auditor-return')) {
        setGaze(modeRef.current === 'learn' ? 'quiz' : 'user');
      }
      return;
    }

    const isLearn = modeRef.current === 'learn';
    const speakThreat = (text: string, nextGaze: Gaze) => {
      if (sceneRef.current === 'away') {
        if (pausedRef.current) return;
        clearScheduled();
        setScene('auditor-idle');
        if (!isLearn) scheduleCycleExit();
      } else {
        const cur = sceneRef.current;
        if (cur !== 'auditor-idle' && cur !== 'auditor-return' && cur !== 'auditor-enter') {
          return;
        }
      }
      lastAlertAtRef.current = performance.now();
      setGaze(nextGaze);
      if (restoreTeachTimerRef.current !== null) {
        window.clearTimeout(restoreTeachTimerRef.current);
        restoreTeachTimerRef.current = null;
      }
      const charMs = isLearn ? 34 : 26;
      const holdMs = Math.max(2600, text.length * charMs + 1200);
      say(text, 'auditor', isLearn ? undefined : holdMs, charMs);
      if (isLearn) {
        restoreTeachTimerRef.current = window.setTimeout(() => {
          restoreTeachTimerRef.current = null;
          if (modeRef.current === 'learn' && teachLineRef.current) {
            say(teachLineRef.current, 'auditor', undefined, 34);
            setGaze('quiz');
          }
        }, holdMs);
      }
    };

    if (wafToggled) {
      if (wafEnabled) {
        const key = hasCredStuffing && hasDdos ? 'both' : hasCredStuffing ? 'stealer' : 'ddos';
        speakThreat(ATTACK_BLOCKED_LINES[key], 'squint');
      } else {
        const who = hasCredStuffing && hasDdos ? 'Attacks are' : hasCredStuffing ? 'Stealer is' : 'Botnet is';
        speakThreat(`WAF offline! ${who} getting through!`, 'wide');
      }
      return;
    }

    if (tlsToggled) {
      if (hasTls) {
        speakThreat('Auth TLS active! Stealer can no longer read passwords!', 'squint');
      } else {
        speakThreat('Auth TLS offline! Stealer can read plaintext passwords!', 'wide');
      }
      return;
    }

    if (credStarted) {
      const msg = wafEnabled
        ? 'Password Stealer spotted — WAF is already blocking him!'
        : hasTls
          ? pick(STEALER_TLS_LINES)
          : pick(isLearn ? STEALER_LEARN_LINES : STEALER_LINES);
      speakThreat(msg, wafEnabled || hasTls ? 'squint' : 'wide');
      return;
    }

    if (ddosStarted) {
      const msg = wafEnabled
        ? 'Evil Botnet spotted — WAF is already dropping bots!'
        : pick(isLearn ? DDOS_LEARN_LINES : DDOS_LINES);
      speakThreat(msg, wafEnabled ? 'squint' : 'wide');
    }
  }, [hasCredStuffing, hasDdos, wafEnabled, hasTls, clearScheduled, pick, say, scheduleCycleExit]);

  // Auto-dodge on mode switch, inspector open, or quiz modal appearance
  useEffect(() => {
    const t = window.setTimeout(() => {
      if (isDragging || rpgBusyRef.current) return;

      if (quizActive) {
        const quizSpot = pickQuizSpot();
        if (quizSpot) {
          setGaze('quiz');
          portalHopTo(quizSpot);
        }
        return;
      }

      const obstacles = getObstacleRects();
      if (isPosBlocked(posRef.current, obstacles, 8)) {
        const safe = pickOpenRoamingSpot(posRef.current, rngRef.current);
        portalHopTo(safe);
      }
    }, 80);
    return () => window.clearTimeout(t);
  }, [mode, selectedNodeId, quizActive, isDragging, portalHopTo]);

  // React to mode or preset switches with a contextual line
  useEffect(() => {
    const prevMode = prevModeRef.current;
    prevModeRef.current = mode;
    if (mode === 'learn') return;
    if (prevMode === 'learn' && !pausedRef.current) {
      scheduleCycleExit();
    }
    if (sceneRef.current === 'auditor-idle' && !rpgBusyRef.current) {
      const presetLines = preset ? PRESET_LINES[preset] : undefined;
      if (mode === 'sandbox' && presetLines) {
        say(pick(presetLines), 'auditor', 3200);
      } else {
        say(pick(INTRO_LINES[mode]), 'auditor', 3000);
      }
    }
  }, [mode, preset, pick, say, scheduleCycleExit]);

  // React to quiz choice clicks
  useEffect(() => {
    if (mountChoiceRef.current) {
      mountChoiceRef.current = false;
      return;
    }
    if (!quizChoiceKey || modeRef.current === 'learn') return;
    const cur = sceneRef.current;
    if (cur !== 'auditor-idle' && cur !== 'auditor-enter' && cur !== 'auditor-return') return;
    setGaze('quiz');
    say(pick(JUDGE_LINES), 'auditor', 3200);
    const t = window.setTimeout(() => {
      setGaze(rngRef.current() > 0.5 ? 'squint' : 'user');
    }, 360);
    return () => window.clearTimeout(t);
  }, [quizChoiceKey, pick, say]);

  // React to live node stress, critical alerts, and crashes
  const hotNodeId = hotNode?.id ?? '';
  const hotNodeLabel = hotNode?.label ?? '';
  const hotNodeTier = hotNode?.tier ?? 'nominal';
  const hotNodeStatus = hotNode?.status ?? 'ok';

  useEffect(() => {
    if (modeRef.current === 'learn' || pausedRef.current) return;
    if (!hotNodeId || rpgBusyRef.current) {
      if (systemTier === 'nominal') lastAlertKeyRef.current = '';
      return;
    }
    const alertKey =
      hotNodeStatus === 'crashed'
        ? `${hotNodeId}:crashed`
        : hotNodeTier === 'critical'
          ? `${hotNodeId}:critical`
          : hotNodeTier === 'elevated'
            ? `${hotNodeId}:elevated`
            : '';

    if (!alertKey || alertKey === lastAlertKeyRef.current) return;
    const now = performance.now();
    if (now - lastAlertAtRef.current < 4500 && hotNodeStatus !== 'crashed') return;
    if (sceneRef.current !== 'auditor-idle' && sceneRef.current !== 'auditor-return') return;

    lastAlertKeyRef.current = alertKey;
    lastAlertAtRef.current = now;

    if (hotNodeStatus === 'crashed') {
      setGaze('wide');
      say(pick(CRASH_LINES).replace('{node}', hotNodeLabel), 'auditor', 3600);
    } else if (hotNodeTier === 'critical') {
      setGaze('wide');
      say(pick(CRIT_LINES).replace('{node}', hotNodeLabel), 'auditor', 3400);
    } else {
      setGaze('quiz');
      say(pick(WARN_LINES).replace('{node}', hotNodeLabel), 'auditor', 3000);
    }
  }, [hotNodeId, hotNodeLabel, hotNodeTier, hotNodeStatus, systemTier, pick, say]);

  // Subtle 3D perspective tilt tracking cursor (direct DOM write — ZERO 60Hz React state)
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (reducedRef.current || !rigRef.current || !anchorRef.current) return;
      const rect = anchorRef.current.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const dx = Math.max(-1, Math.min(1, (e.clientX - cx) / 280));
      const dy = Math.max(-1, Math.min(1, (e.clientY - cy) / 280));
      rigRef.current.style.transform = `perspective(420px) rotateX(${(-dy * 11).toFixed(2)}deg) rotateY(${(dx * 13).toFixed(2)}deg)`;
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    return () => window.removeEventListener('pointermove', onMove);
  }, []);

  // Keep inside viewport on resize
  useEffect(() => {
    const onResize = () => {
      setPos((prev) =>
        hasMovedRef.current || pausedRef.current ? clampToViewport(prev) : defaultPos(),
      );
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Close pause/BOOM pill when clicking outside
  useEffect(() => {
    if (!controlsOpen) return;
    const onDown = (e: PointerEvent) => {
      const target = e.target as Element | null;
      if (
        target?.closest('.quiz-ctrl-pill') ||
        target?.closest('.quiz-auditor') ||
        target?.closest('.quiz-meme-pair')
      ) {
        return;
      }
      setControlsOpen(false);
    };
    window.addEventListener('pointerdown', onDown);
    return () => window.removeEventListener('pointerdown', onDown);
  }, [controlsOpen]);

  // Manual drag-to-move
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      const dx = e.clientX - d.startX;
      const dy = e.clientY - d.startY;
      if (!d.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
      if (!d.moved) {
        d.moved = true;
        suppressTapRef.current = true;
        setIsDragging(true);
        setControlsOpen(false);
      }
      const next = clampToViewport({ x: d.originX + dx, y: d.originY + dy });
      d.lastPos = next;
      setPos(next);
      setHasMoved(true);
    };

    const onUp = () => {
      const d = dragRef.current;
      if (!d) return;
      dragRef.current = null;
      if (!d.moved) return;
      setIsDragging(false);
      const safePos = nudgeOutOfObstacles(d.lastPos);
      if (Math.hypot(safePos.x - d.lastPos.x, safePos.y - d.lastPos.y) > 12) {
        portalHopTo(safePos);
      }
      window.setTimeout(() => {
        suppressTapRef.current = false;
      }, 0);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [portalHopTo]);

  const handleActorPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    suppressTapRef.current = false;
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      originX: pos.x,
      originY: pos.y,
      lastPos: pos,
      moved: false,
    };
  };

  const handleHover = (e: React.PointerEvent<HTMLElement>) => {
    if (e.pointerType !== 'mouse' || isDragging) return;
    setIsHovered(true);
    const cur = sceneRef.current;
    if (cur !== 'auditor-idle' && cur !== 'auditor-return') return;
    setGaze('squint');
    // Don't interrupt a line while paused, in learn mode, firing RPG, or still typing out.
    if (
      pausedRef.current ||
      modeRef.current === 'learn' ||
      rpgBusyRef.current ||
      speechIntervalRef.current !== null
    ) {
      return;
    }
    playJudgeHoverSfx();
    say(pick(HOVER_LINES), 'auditor', 2600);
  };

  const handleLeave = () => {
    setIsHovered(false);
    if (sceneRef.current === 'auditor-idle' || sceneRef.current === 'auditor-return') {
      setGaze(modeRef.current === 'learn' ? 'quiz' : 'user');
    }
  };

  const handleTap = () => {
    if (suppressTapRef.current) return;
    playJudgeTapSfx();
    setControlsOpen((o) => !o);
    if (!reducedRef.current && auditorBtnRef.current) {
      auditorBtnRef.current.animate(
        [
          { transform: 'translateY(0) scale(1)' },
          { transform: 'translateY(-4px) rotate(-5deg) scale(1.06)' },
          { transform: 'translateY(0) scale(1)' },
        ],
        { duration: 240, easing: 'cubic-bezier(0.32, 0.72, 0, 1)' },
      );
    }
  };

  const triggerFingerWag = (msg?: string, restoreTeach = false) => {
    setControlsOpen(false);
    setFingerWag(true);
    setGaze('squint');
    playMemeNoSfx();
    if (modeRef.current !== 'learn' || msg) {
      say(msg ?? pick(REFUSAL_LINES), 'auditor', restoreTeach ? 1600 : 2600);
    }
    if (fingerTimerRef.current !== null) window.clearTimeout(fingerTimerRef.current);
    fingerTimerRef.current = window.setTimeout(() => {
      setFingerWag(false);
      setGaze('user');
      if (restoreTeach && modeRef.current === 'learn' && teachLineRef.current) {
        say(teachLineRef.current, 'auditor', undefined, 34);
      }
    }, restoreTeach ? 1650 : 1400);
  };

  // BOOM: dramatic charge wind-up + oversized pixel RPG + huge explosion + screen shake!
  const handleBoom = () => {
    if (rpgBusyRef.current || pausedRef.current) return;
    if (!canBoom) {
      triggerFingerWag();
      return;
    }
    if (modeRef.current === 'learn') {
      if (learnBoomThresholdRef.current === 0) {
        // Pick a fresh unpredictable refusal streak (2–5 clicks) per lesson/explosion.
        learnBoomThresholdRef.current = 2 + Math.floor(rngRef.current() * 4);
      }
      learnBoomCountRef.current += 1;
      if (learnBoomCountRef.current < learnBoomThresholdRef.current) {
        const refusal =
          learnBoomCountRef.current === 1
            ? 'Class is in session. No RPGs.'
            : pick([
                'Again?! Put the launcher down.',
                'Stop poking BOOM. Watch the lesson.',
                'Nope. Still teaching.',
                'My patience has a timeout too.',
              ]);
        triggerFingerWag(refusal, true);
        return;
      }
      learnBoomCountRef.current = 0;
      learnBoomThresholdRef.current = 0;
    }

    const allTargets = Array.from(
      document.querySelectorAll<SVGGElement>('.stage-svg [data-node-id]'),
    );
    const healthy = allTargets.filter((el) => el.getAttribute('data-status') === 'ok');
    const pool = healthy.length > 0 ? healthy : allTargets;
    if (pool.length === 0) {
      triggerFingerWag('No targets in range.');
      return;
    }

    const targetEl = pick(pool);
    const targetId = targetEl.getAttribute('data-node-id');
    if (!targetId) return;
    const targetLabel = (targetEl.getAttribute('aria-label') ?? targetId).split(' (')[0] ?? targetId;

    const initRect = targetEl.getBoundingClientRect();
    const initSx = posRef.current.x + DOCK_W / 2;
    const initSy = posRef.current.y + 42;
    const initTx = initRect.left + initRect.width / 2;
    const initTy = initRect.top + initRect.height / 2;

    rpgBusyRef.current = true;
    setControlsOpen(false);
    setRpgAim(computeRpgAim(initSx, initSy, initTx, initTy));
    setFiringRpg(true);
    setGaze('squint');
    playRpgChargeSfx();
    const lockText =
      modeRef.current === 'learn'
        ? 'Fine! You asked for it!'
        : `Locking warhead on ${targetLabel}...`;
    const lockReadMs = Math.max(850, lockText.length * 26 + 260);
    say(lockText, 'auditor', lockReadMs + 800);

    const detonate = (tx: number, ty: number) => {
      setRocketState(null);
      setFiringRpg(false);
      setRpgAim(null);
      onBoomNodeRef.current?.(targetId);
      playRpgBoomSfx();
      boomSeqRef.current += 1;
      setBoomFx({ x: tx, y: ty, id: boomSeqRef.current });

      if (!reducedRef.current) {
        const stage = document.querySelector<HTMLElement>('.stage-container');
        stage?.animate(
          [
            { transform: 'translate(0, 0)' },
            { transform: 'translate(-7px, 5px)' },
            { transform: 'translate(7px, -4px)' },
            { transform: 'translate(-6px, -3px)' },
            { transform: 'translate(5px, 3px)' },
            { transform: 'translate(-3px, 2px)' },
            { transform: 'translate(0, 0)' },
          ],
          { duration: 340, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' },
        );
      }

      if (boomTimerRef.current !== null) window.clearTimeout(boomTimerRef.current);
      boomTimerRef.current = window.setTimeout(() => {
        setBoomFx(null);
        rpgBusyRef.current = false;
        setGaze('user');
        if (modeRef.current === 'learn' && teachLineRef.current) {
          say(teachLineRef.current, 'auditor', undefined, 34);
        }
      }, 680);
    };

    const launch = () => {
      const liveRect = targetEl.getBoundingClientRect();
      const tx = liveRect.left + liveRect.width / 2;
      const ty = liveRect.top + liveRect.height / 2;
      const cx = posRef.current.x + DOCK_W / 2;
      const cy = posRef.current.y + 46;
      const liveAim = computeRpgAim(cx, cy, tx, ty);
      setRpgAim(liveAim);
      const aimRad = Math.atan2(ty - cy, tx - cx);
      // Spawn rocket cleanly from the launcher muzzle pointing toward the target.
      const sx = cx + Math.cos(aimRad) * 32;
      const sy = cy + Math.sin(aimRad) * 20;

      playRpgLaunchSfx();
      if (modeRef.current !== 'learn') {
        say(`Fire in the hole!`, 'auditor', 1800);
      }

      if (!reducedRef.current && auditorBtnRef.current) {
        const rx = -Math.cos(aimRad) * 11;
        const ry = -Math.sin(aimRad) * 6;
        const tilt = liveAim.flipX ? -10 : 10;
        auditorBtnRef.current.animate(
          [
            { transform: 'translate(0, 0) rotate(0deg)' },
            { transform: `translate(${rx.toFixed(1)}px, ${ry.toFixed(1)}px) rotate(${tilt}deg)` },
            { transform: `translate(${(-rx * 0.2).toFixed(1)}px, ${(-ry * 0.2).toFixed(1)}px) rotate(${(-tilt * 0.2).toFixed(1)}deg)` },
            { transform: 'translate(0, 0) rotate(0deg)' },
          ],
          { duration: 320, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' },
        );
      }

      if (reducedRef.current) {
        detonate(tx, ty);
        return;
      }

      const durationMs = 480;
      const startTs = performance.now();
      const arcLift = Math.min(130, Math.max(40, Math.hypot(tx - sx, ty - sy) * 0.24));

      const step = (ts: number) => {
        const t = Math.min(1, Math.max(0, (ts - startTs) / durationMs));
        const e = t * t;
        const x = sx + (tx - sx) * e;
        const y = sy + (ty - sy) * e - Math.sin(t * Math.PI) * arcLift;

        const tNext = Math.min(1, t + 0.02);
        const eNext = tNext * tNext;
        const nx = sx + (tx - sx) * eNext;
        const ny = sy + (ty - sy) * eNext - Math.sin(tNext * Math.PI) * arcLift;
        const angle = (Math.atan2(ny - y, nx - x) * 180) / Math.PI;

        setRocketState({ x, y, angle });

        if (t < 1) {
          rpgRafRef.current = window.requestAnimationFrame(step);
        } else {
          rpgRafRef.current = null;
          detonate(tx, ty);
        }
      };
      rpgRafRef.current = window.requestAnimationFrame(step);
    };

    if (reducedRef.current) {
      launch();
    } else {
      rpgChargeTimerRef.current = window.setTimeout(() => {
        rpgChargeTimerRef.current = null;
        launch();
      }, lockReadMs);
    }
  };

  const showAuditorSolo =
    scene === 'auditor-enter' ||
    scene === 'auditor-idle' ||
    scene === 'auditor-scan' ||
    scene === 'auditor-farewell' ||
    scene === 'auditor-exit' ||
    scene === 'auditor-return';

  const showMemeScene =
    scene === 'intern-enter' ||
    scene === 'auditor-loom' ||
    scene === 'mouth-cover' ||
    scene === 'drag-away';

  const showSpeech =
    speechFull.length > 0 && scene !== 'away' && scene !== 'drag-away' && portalPhase !== 'leaving';
  const whoLabel =
    speechVoice === 'intern' || speechVoice === 'muffled' ? 'INTERN' : 'AUDITOR';
  const attackActive = hasCredStuffing || hasDdos;
  const threatMode: 'none' | 'alert' | 'tls' | 'shielded' =
    isPaused || !attackActive
      ? 'none'
      : wafEnabled
        ? 'shielded'
        : hasCredStuffing && hasTls && !hasDdos
          ? 'tls'
          : 'alert';

  const onLeftSide = typeof window !== 'undefined' && pos.x < window.innerWidth * 0.35;
  const nearTop = pos.y < 140;

  return (
    <div className="quiz-agent-dock" aria-live="polite">
      {/* Live flying dramatic oversized pixel RPG rocket */}
      {rocketState && (
        <div
          className="quiz-rpg-rocket"
          style={{
            transform: `translate3d(${rocketState.x.toFixed(1)}px, ${rocketState.y.toFixed(1)}px, 0) rotate(${rocketState.angle.toFixed(1)}deg)`,
          }}
          aria-hidden="true"
        >
          <svg viewBox="0 0 32 14" width={44} height={19} shapeRendering="crispEdges">
            {/* 3-layer stepped exhaust thruster plume */}
            <rect x={0} y={5} width={6} height={4} fill="#ff2e4c" opacity={0.85} />
            <rect x={2} y={5} width={6} height={4} fill="#f59e0b" />
            <rect x={4} y={6} width={5} height={2} fill="#fff8cc" />
            {/* Dark silhouette + angled stabilizer fins */}
            <rect x={8} y={2} width={4} height={10} fill="#090b0f" />
            <rect x={9} y={3} width={2} height={2} fill="#464f69" />
            <rect x={9} y={9} width={2} height={2} fill="#2c3242" />
            {/* Olive-steel fuselage */}
            <rect x={9} y={4} width={12} height={6} fill="#090b0f" />
            <rect x={10} y={5} width={10} height={4} fill="#3f5236" />
            <rect x={10} y={5} width={10} height={1} fill="#728f61" />
            <rect x={19} y={5} width={2} height={4} fill="#c5cad6" />
            {/* Crimson & gold conical RPG warhead */}
            <rect x={21} y={2} width={6} height={10} fill="#090b0f" />
            <rect x={22} y={3} width={4} height={8} fill="#a81d34" />
            <rect x={22} y={3} width={4} height={3} fill="#e04f5f" />
            <rect x={26} y={4} width={3} height={6} fill="#090b0f" />
            <rect x={26} y={5} width={3} height={4} fill="#ff2e4c" />
            <rect x={29} y={6} width={3} height={2} fill="#090b0f" />
            <rect x={29} y={6} width={2} height={2} fill="#fde047" />
            <rect x={30} y={6.5} width={1} height={1} fill="#fff8cc" />
          </svg>
        </div>
      )}

      {/* Enlarged dramatic pixel explosion burst on impact */}
      {boomFx && (
        <div
          key={boomFx.id}
          className="quiz-boom-fx"
          style={{
            transform: `translate3d(${boomFx.x.toFixed(1)}px, ${boomFx.y.toFixed(1)}px, 0)`,
          }}
          aria-hidden="true"
        >
          <span className="boom-ring" />
          <span className="boom-ring r2" />
          <span className="boom-core" />
          <span className="boom-spark s1" />
          <span className="boom-spark s2" />
          <span className="boom-spark s3" />
          <span className="boom-spark s4" />
          <span className="boom-spark s5" />
          <span className="boom-spark s6" />
          <span className="boom-spark s7" />
          <span className="boom-spark s8" />
          <span className="boom-spark s9" />
          <span className="boom-spark s10" />
        </div>
      )}

      <div
        ref={anchorRef}
        className={`quiz-agent-anchor ${isDragging ? 'is-dragging' : ''}`}
        style={{ transform: `translate3d(${pos.x.toFixed(1)}px, ${pos.y.toFixed(1)}px, 0)` }}
      >
        {showSpeech && (
          <div
            className={`quiz-speech voice-${speechVoice} ${threatMode === 'alert' ? 'threat-alert' : threatMode === 'tls' ? 'threat-tls' : threatMode === 'shielded' ? 'threat-shielded' : ''} ${onLeftSide ? 'align-left' : 'align-right'} ${nearTop ? 'pos-below' : 'pos-above'}`}
          >
            <span className="quiz-speech-who">{whoLabel}</span>
            <span className="quiz-speech-text">{speechShown}</span>
          </div>
        )}

        {controlsOpen && scene !== 'away' && scene !== 'drag-away' && (
          <div
            className={`quiz-ctrl-pill ${onLeftSide ? 'align-left' : 'align-right'}`}
            role="toolbar"
            aria-label="Auditor mascot controls"
          >
            <span
              className="quiz-ctrl-label"
              title="Auditor mascot — reacts to live stress, attacks, and quizzes. Drag to move."
            >
              AUDITOR
            </span>
            <button
              type="button"
              className={`sys-btn ${paused ? 'ok-active' : 'active'}`}
              style={{ height: 24, padding: '0 8px', fontSize: 10 }}
              disabled={simPaused}
              title={
                simPaused
                  ? 'Simulation is paused — press Play in the top bar to resume'
                  : paused
                    ? 'Resume Auditor roaming & reactions'
                    : 'Pause Auditor in place'
              }
              onClick={() => setPaused((p) => !p)}
            >
              {paused ? '▶ Play' : '❚❚ Pause'}
            </button>
            <button
              type="button"
              className="sys-btn danger"
              style={{ height: 24, padding: '0 8px', fontSize: 10, fontWeight: 700 }}
              disabled={isPaused}
              title={
                isPaused
                  ? 'Disabled while paused — resume Play first'
                  : canBoom
                    ? 'Playful chaos: fire RPG at a live node and crash it'
                    : 'RPGs blocked in this mode'
              }
              onClick={handleBoom}
            >
              BOOM
            </button>
            {hasMoved && (
              <button
                type="button"
                className="sys-btn"
                style={{ height: 24, padding: '0 7px', fontSize: 10 }}
                title="Reset mascot to corner"
                onClick={() => {
                  setHasMoved(false);
                  portalHopTo(defaultPos());
                }}
              >
                ↻
              </button>
            )}
          </div>
        )}

        {portalPhase !== 'none' && (
          <div className={`quiz-portal-ring phase-${portalPhase}`} aria-hidden="true" />
        )}

        <div className={`quiz-ground-shadow ${scene === 'away' || portalPhase === 'leaving' ? 'is-hidden' : ''}`} />
        <div ref={rigRef} className="quiz-3d-rig">
          <div className="quiz-stage">
            {showAuditorSolo && (
              <button
                ref={auditorBtnRef}
                type="button"
                className={`quiz-actor quiz-auditor variant-${variant} state-${scene} ${isPaused ? 'is-paused' : ''} ${threatMode === 'alert' ? 'is-threat' : threatMode === 'tls' ? 'is-tls' : threatMode === 'shielded' ? 'is-shielded' : ''} ${portalPhase !== 'none' ? `portal-${portalPhase}` : ''}`}
                onPointerDown={handleActorPointerDown}
                onPointerEnter={handleHover}
                onPointerLeave={handleLeave}
                onClick={handleTap}
                aria-label="Auditor mascot — hover for remarks, tap for controls, drag to move"
              >
                <AuditorSprite
                  gaze={gaze}
                  showScan={scene === 'auditor-scan'}
                  showRpg={firingRpg}
                  rpgAim={rpgAim}
                  threatMode={threatMode}
                />
              </button>
            )}

            {showMemeScene && (
              <div
                className={`quiz-meme-pair state-${scene}`}
                role="button"
                tabIndex={0}
                aria-label="Intern and Auditor skit — tap for controls, drag to move"
                onPointerDown={handleActorPointerDown}
                onPointerEnter={handleHover}
                onPointerLeave={handleLeave}
                onClick={handleTap}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    handleTap();
                  }
                }}
              >
                {(scene === 'auditor-loom' || scene === 'mouth-cover' || scene === 'drag-away') && (
                  <div className={`quiz-meme-auditor state-${scene}`} aria-hidden="true">
                    <AuditorSprite
                      gaze="meme-stare"
                      showCable={activeSkit === 'cable-snatch'}
                    />
                  </div>
                )}
                <div className={`quiz-meme-intern state-${scene}`} aria-hidden="true">
                  <InternSprite
                    panicked={scene === 'mouth-cover' || scene === 'drag-away'}
                    covered={scene === 'mouth-cover' || scene === 'drag-away'}
                  />
                </div>
              </div>
            )}

            {fingerWag && (
              <div className="quiz-finger-wag" aria-hidden="true">
                {/* Mirrored so thumb and index finger sit on the inner side facing the mascot */}
                <svg
                  viewBox="0 0 14 18"
                  width={28}
                  height={36}
                  shapeRendering="crispEdges"
                  style={{ transform: 'scaleX(-1)' }}
                >
                  <rect x={2} y={0} width={4} height={9} fill="#090b0f" />
                  <rect x={3} y={1} width={2} height={8} fill="#eceef4" />
                  <rect x={0} y={8} width={3} height={5} fill="#090b0f" />
                  <rect x={1} y={9} width={2} height={3} fill="#cfd6e8" />
                  <rect x={2} y={7} width={11} height={9} fill="#090b0f" />
                  <rect x={3} y={8} width={9} height={7} fill="#d2d6e0" />
                  <rect x={6} y={7} width={2} height={5} fill="#090b0f" />
                  <rect x={7} y={8} width={1} height={3} fill="#b5bccf" />
                  <rect x={9} y={8} width={1} height={4} fill="#090b0f" />
                  <rect x={10} y={9} width={2} height={3} fill="#b5bccf" />
                  <rect x={3} y={13} width={9} height={2} fill="#464d6d" />
                </svg>
              </div>
            )}

            {isPaused && (
              <span className="quiz-paused-badge" aria-hidden="true">
                PAUSED
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
