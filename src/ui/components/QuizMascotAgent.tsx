import { useCallback, useEffect, useRef, useState } from 'react';
import {
  playJudgeHoverSfx,
  playJudgeTapSfx,
  playJudgeWarpSfx,
  playMemeLoomSfx,
  playPixelSpeechBlip,
} from '../sfx';
import type { StressTier } from '../stress';
import type { AppMode } from './TopBar';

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

const DOCK_W = 96;
const DOCK_H = 104;
const DRAG_THRESHOLD_PX = 5;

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
  replay: [
    'Forensics mode. Who broke it last time?',
    'Ah, replaying yesterday’s mistake.',
    'HAR files never lie. Engineers do.',
    'Let us see how bad that spike really was.',
  ],
};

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
  'Tap me to pause my visits.',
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

const MELTDOWN_LINES = [
  'Oh! Red lights! My favorite.',
  'Have you tried turning off retries?',
  'Everything is fine. Literally on fire.',
  'Queue depth says goodbye.',
  'I told you not to poke the DB.',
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

function getObstacleRects(): DOMRect[] {
  if (typeof document === 'undefined') return [];
  return Array.from(
    document.querySelectorAll<HTMLElement>(
      '.incident-card, .inspector, .topbar, .side-panel, .telemetry-dock, .stage-reset-btn, .sprite-group',
    ),
  )
    .map((el) => el.getBoundingClientRect())
    .filter((r) => r.width > 0 && r.height > 0);
}

/**
 * If dropped on top of a modal, inspector, or topbar, slide smoothly to the
 * nearest clear margin spot so the mascot never obstructs active controls.
 */
function nudgeOutOfObstacles(pt: Pos): Pos {
  if (typeof document === 'undefined' || typeof window === 'undefined') return pt;
  const obstacles = Array.from(
    document.querySelectorAll<HTMLElement>('.incident-card, .inspector, .topbar'),
  ).map((el) => el.getBoundingClientRect());

  if (!obstacles.some((ob) => rectsOverlap(makeRect(pt), ob))) {
    return pt;
  }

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
    if (obstacles.some((ob) => rectsOverlap(makeRect(cand), ob))) continue;
    const d = Math.hypot(cand.x - pt.x, cand.y - pt.y);
    if (d < bestDist) {
      bestDist = d;
      best = cand;
    }
  }
  return best;
}

/**
 * Picks a random open roaming spot across the viewport that avoids modals,
 * panels, dock, toolbar, and pipeline mascot nodes.
 */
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

  // Sample interior open grid spots across the stage so it floats freely around items.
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
    .filter((cand) => !obstacles.some((ob) => rectsOverlap(makeRect(cand), ob, 12)));

  if (clearSpots.length === 0) return current;

  if (preferNearby) {
    const nearby = clearSpots.filter((p) => {
      const d = Math.hypot(p.x - current.x, p.y - current.y);
      return d >= 70 && d <= 300;
    });
    if (nearby.length > 0) {
      return nearby[Math.floor(rng() * nearby.length)] ?? nearby[0]!;
    }
  }

  const distant = clearSpots.filter((p) => Math.hypot(p.x - current.x, p.y - current.y) > 90);
  const pool = distant.length > 0 ? distant : clearSpots;
  return pool[Math.floor(rng() * pool.length)] ?? pool[0]!;
}

function AuditorSprite({
  gaze,
  showScan,
  showCable,
}: {
  gaze: Gaze;
  showScan?: boolean;
  showCable?: boolean;
}) {
  const isMeme = gaze === 'meme-stare';
  const eyeOffsetX = gaze === 'quiz' ? -1 : 0;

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
        {/* Pointed hood ears */}
        <rect x={3} y={1} width={3} height={3} fill="#090b0f" />
        <rect x={4} y={2} width={2} height={2} fill="#464b68" />
        <rect x={18} y={1} width={3} height={3} fill="#090b0f" />
        <rect x={18} y={2} width={2} height={2} fill="#464b68" />

        {/* Silhouette outline */}
        <rect x={4} y={4} width={16} height={15} fill="#090b0f" />
        <rect x={2} y={7} width={20} height={11} fill="#090b0f" />
        <rect x={5} y={18} width={14} height={5} fill="#090b0f" />
        <rect x={3} y={21} width={4} height={3} fill="#090b0f" />
        <rect x={10} y={22} width={4} height={3} fill="#090b0f" />
        <rect x={17} y={21} width={4} height={3} fill="#090b0f" />

        {/* Cloak body with top specular ridge */}
        <rect x={5} y={5} width={14} height={12} fill="#2d3247" />
        <rect x={3} y={8} width={18} height={9} fill="#2d3247" />
        <rect x={5} y={5} width={14} height={2} fill="#4d5478" />
        <rect x={5} y={7} width={1} height={9} fill="#3f4666" />
        <rect x={18} y={7} width={1} height={9} fill="#1b1f2e" />
        <rect x={6} y={17} width={12} height={5} fill="#202436" />
        <rect x={4} y={20} width={3} height={3} fill="#202436" />
        <rect x={10} y={20} width={4} height={4} fill="#202436" />
        <rect x={17} y={20} width={3} height={3} fill="#202436" />

        {/* Visor shadow */}
        <rect x={5} y={8} width={14} height={7} fill="#0e1019" />
        <rect x={6} y={16} width={12} height={1} fill="#6b5fa8" />
        <rect x={11} y={17} width={2} height={2} fill="#d49a3a" />

        {/* Snipped spark prop for cable-snatch skit */}
        {showCable && (
          <g>
            <rect x={0} y={14} width={4} height={2} fill="#8fa6ec" />
            <rect x={1} y={13} width={2} height={1} fill="#e8b85f" />
            <rect x={0} y={16} width={2} height={1} fill="#e04f5f" />
          </g>
        )}
      </svg>

      {/* Foreground depth plane: eyes, monocle, scan beam */}
      <svg
        className="quiz-sprite quiz-layer-front"
        viewBox="0 0 24 26"
        width={72}
        height={78}
        shapeRendering="crispEdges"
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
      </svg>
    </div>
  );
}

function InternSprite({ panicked, covered }: { panicked: boolean; covered: boolean }) {
  return (
    <div className="quiz-3d-layers" aria-hidden="true">
      {/* Back depth shadow */}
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

      {/* Main body */}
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

      {/* Front eyes & muffled hand */}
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
  systemTier: StressTier;
  quizChoiceKey?: string;
  reducedMotion: boolean;
}

export function QuizMascotAgent({
  mode,
  systemTier,
  quizChoiceKey,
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
  const [isRoaming, setIsRoaming] = useState(false);
  const [isHovered, setIsHovered] = useState(false);

  const rngRef = useRef(makeLcg(0x7c9b31));
  const variantIdxRef = useRef(0);
  const skitIdxRef = useRef(0);
  const cycleCountRef = useRef(0);
  const mountChoiceRef = useRef(true);
  const pauseMountedRef = useRef(false);
  const lastTierRef = useRef<StressTier>(systemTier);
  const modeRef = useRef<AppMode>(mode);
  modeRef.current = mode;
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const hasMovedRef = useRef(hasMoved);
  hasMovedRef.current = hasMoved;
  const sceneRef = useRef<ScenePhase>(scene);
  sceneRef.current = scene;
  const posRef = useRef<Pos>(pos);
  posRef.current = pos;
  const reducedRef = useRef(reducedMotion);
  reducedRef.current = reducedMotion;

  const anchorRef = useRef<HTMLDivElement | null>(null);
  const rigRef = useRef<HTMLDivElement | null>(null);
  const auditorBtnRef = useRef<HTMLButtonElement | null>(null);
  const timersRef = useRef<number[]>([]);
  const speechIntervalRef = useRef<number | null>(null);
  const hoverClearTimerRef = useRef<number | null>(null);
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

  const pick = useCallback(<T,>(list: readonly T[]): T => {
    const idx = Math.floor(rngRef.current() * list.length);
    return list[idx] ?? list[0]!;
  }, []);

  const say = useCallback((text: string, voice: VoiceKind = 'auditor', transientMs?: number) => {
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
      }, 26);
    }

    if (transientMs !== undefined) {
      hoverClearTimerRef.current = window.setTimeout(() => {
        setSpeechFull((cur) => (cur === text ? '' : cur));
        setSpeechShown((cur) => (cur === text ? '' : cur));
      }, transientMs);
    }
  }, []);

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

      // Intern sneaks in → Auditor looms → mouth covered (or cable snipped) → drag off → solo return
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
      if (pausedRef.current) return;
      // Explicit readable farewell phase BEFORE exiting!
      const byeText = pick(EXIT_LINES);
      setScene('auditor-farewell');
      setGaze('squint');
      say(byeText, 'auditor');
      const readMs = Math.max(2400, byeText.length * 26 + 1400);

      scheduleTimer(() => {
        if (pausedRef.current) {
          setScene('auditor-idle');
          setGaze('user');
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
            // Pick a fresh non-blocking open spot on every re-entry
            if (!pausedRef.current && !hasMovedRef.current) {
              setIsRoaming(false);
              setPos(pickOpenRoamingSpot(posRef.current, rngRef.current));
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

  // Main autonomous choreography loop — honours `paused` cleanly with zero dead-end states.
  const startAuditorCycle = useCallback(
    (returnFromSkit = false) => {
      clearScheduled();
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

  // Start initial cycle on mount (pick a clean open spot after layout paints)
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
      if (speechIntervalRef.current !== null) window.clearInterval(speechIntervalRef.current);
      if (hoverClearTimerRef.current !== null) window.clearTimeout(hoverClearTimerRef.current);
    };
  }, [startAuditorCycle, clearScheduled]);

  // React to pause toggle cleanly (skipping initial mount so it never interrupts entry)
  useEffect(() => {
    if (!pauseMountedRef.current) {
      pauseMountedRef.current = true;
      return;
    }
    clearScheduled();
    if (paused) {
      setIsRoaming(false);
      setScene('auditor-idle');
      setGaze('user');
    } else {
      setScene('auditor-idle');
      setGaze('user');
      scheduleCycleExit();
    }
  }, [paused, clearScheduled, scheduleCycleExit]);

  // Subtle nearby autonomous drifting while idle & unpaused
  useEffect(() => {
    if (paused || isDragging || controlsOpen || isHovered || reducedMotion) return;
    const id = window.setInterval(() => {
      if (sceneRef.current !== 'auditor-idle') return;
      const next = pickOpenRoamingSpot(posRef.current, rngRef.current, true);
      if (Math.hypot(next.x - posRef.current.x, next.y - posRef.current.y) > 40) {
        setIsRoaming(true);
        setPos(next);
      }
    }, 13000);
    return () => window.clearInterval(id);
  }, [paused, isDragging, controlsOpen, isHovered, reducedMotion]);

  // React to live mode switches
  useEffect(() => {
    if (sceneRef.current === 'auditor-idle') {
      say(pick(INTRO_LINES[mode]), 'auditor', 3000);
    }
  }, [mode, pick, say]);

  // React to quiz choice clicks
  useEffect(() => {
    if (mountChoiceRef.current) {
      mountChoiceRef.current = false;
      return;
    }
    if (!quizChoiceKey) return;
    const cur = sceneRef.current;
    if (cur !== 'auditor-idle' && cur !== 'auditor-enter' && cur !== 'auditor-return') return;
    setGaze('quiz');
    say(pick(JUDGE_LINES), 'auditor', 3200);
    const t = window.setTimeout(() => {
      setGaze(rngRef.current() > 0.5 ? 'squint' : 'user');
    }, 360);
    return () => window.clearTimeout(t);
  }, [quizChoiceKey, pick, say]);

  // React when simulation enters critical/broken meltdown
  useEffect(() => {
    const prev = lastTierRef.current;
    lastTierRef.current = systemTier;
    if (prev !== systemTier && (systemTier === 'critical' || systemTier === 'broken')) {
      if (sceneRef.current === 'auditor-idle') {
        setGaze('wide');
        say(pick(MELTDOWN_LINES), 'auditor', 3200);
      }
    }
  }, [systemTier, pick, say]);

  // Subtle 3D perspective tilt tracking cursor (direct DOM write — ZERO 60Hz React state)
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (reducedRef.current || !rigRef.current || !anchorRef.current) return;
      const rect = anchorRef.current.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const dx = Math.max(-1, Math.min(1, (e.clientX - cx) / 280));
      const dy = Math.max(-1, Math.min(1, (e.clientY - cy) / 280));
      const rotY = (dx * 13).toFixed(2);
      const rotX = (-dy * 11).toFixed(2);
      rigRef.current.style.transform = `perspective(420px) rotateX(${rotX}deg) rotateY(${rotY}deg)`;
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    return () => window.removeEventListener('pointermove', onMove);
  }, []);

  // Keep default corner synced on window resize (never relocate if paused or moved)
  useEffect(() => {
    const onResize = () => {
      setPos((prev) => (hasMovedRef.current || pausedRef.current ? clampToViewport(prev) : defaultPos()));
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Close pause/play pill when clicking outside
  useEffect(() => {
    if (!controlsOpen) return;
    const onDown = (e: PointerEvent) => {
      const target = e.target as Element | null;
      if (target?.closest('.quiz-ctrl-pill') || target?.closest('.quiz-auditor')) return;
      setControlsOpen(false);
    };
    window.addEventListener('pointerdown', onDown);
    return () => window.removeEventListener('pointerdown', onDown);
  }, [controlsOpen]);

  // Drag-to-move with obstacle auto-nudge so mascot never blocks anything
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
        setIsRoaming(false);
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
      setPos(safePos);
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
  }, []);

  const handleActorPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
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

  const handleHover = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.pointerType !== 'mouse' || isDragging) return;
    setIsHovered(true);
    const cur = sceneRef.current;
    if (cur !== 'auditor-idle' && cur !== 'auditor-return') return;
    playJudgeHoverSfx();
    setGaze('squint');
    say(pick(HOVER_LINES), 'auditor', 2600);
  };

  const handleLeave = () => {
    setIsHovered(false);
    if (sceneRef.current === 'auditor-idle' || sceneRef.current === 'auditor-return') {
      setGaze('user');
    }
  };

  // Tap toggles Pause/Play control pill (does NOT speak text on tap)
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

  const showSpeech = speechFull.length > 0 && scene !== 'away' && scene !== 'drag-away';
  const whoLabel =
    speechVoice === 'intern' || speechVoice === 'muffled' ? 'INTERN' : 'AUDITOR';

  // Smart speech bubble orientation so it stays inside the viewport
  const onLeftSide = typeof window !== 'undefined' && pos.x < window.innerWidth * 0.35;
  const nearTop = pos.y < 140;

  return (
    <div className="quiz-agent-dock" aria-live="polite">
      <div
        ref={anchorRef}
        className={`quiz-agent-anchor ${isDragging ? 'is-dragging' : isRoaming ? 'is-roaming' : ''}`}
        style={{ transform: `translate3d(${pos.x.toFixed(1)}px, ${pos.y.toFixed(1)}px, 0)` }}
      >
        {showSpeech && (
          <div
            className={`quiz-speech voice-${speechVoice} ${onLeftSide ? 'align-left' : 'align-right'} ${nearTop ? 'pos-below' : 'pos-above'}`}
          >
            <span className="quiz-speech-who">{whoLabel}</span>
            <span className="quiz-speech-text">{speechShown}</span>
          </div>
        )}

        {controlsOpen && scene !== 'away' && scene !== 'drag-away' && (
          <div
            className={`quiz-ctrl-pill ${onLeftSide ? 'align-left' : 'align-right'}`}
            role="toolbar"
            aria-label="Auditor controls"
          >
            <button
              type="button"
              className={`sys-btn ${paused ? 'ok-active' : 'active'}`}
              style={{ height: 24, padding: '0 8px', fontSize: 10 }}
              onClick={() => setPaused((p) => !p)}
            >
              {paused ? '▶ Play' : '❚❚ Pause'}
            </button>
            {hasMoved && (
              <button
                type="button"
                className="sys-btn"
                style={{ height: 24, padding: '0 7px', fontSize: 10 }}
                title="Reset mascot to corner"
                onClick={() => {
                  setPos(defaultPos());
                  setHasMoved(false);
                }}
              >
                ↻
              </button>
            )}
          </div>
        )}

        <div className={`quiz-ground-shadow ${scene === 'away' ? 'is-hidden' : ''}`} />
        <div ref={rigRef} className="quiz-3d-rig">
          <div className="quiz-stage">
            {showAuditorSolo && (
              <button
                ref={auditorBtnRef}
                type="button"
                className={`quiz-actor quiz-auditor variant-${variant} state-${scene} ${paused ? 'is-paused' : ''}`}
                onPointerDown={handleActorPointerDown}
                onPointerEnter={handleHover}
                onPointerLeave={handleLeave}
                onClick={handleTap}
                aria-label="Auditor mascot — hover for remarks, tap for pause controls, drag to move"
              >
                <AuditorSprite
                  gaze={gaze}
                  showScan={scene === 'auditor-scan'}
                />
              </button>
            )}

            {showMemeScene && (
              <div className={`quiz-meme-pair state-${scene}`}>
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

            {paused && (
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
