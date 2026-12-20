import type { CSSProperties } from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { NodeKind, NodeMetricsSnapshot } from '../../sim';
import { playHoverSfx, playMascotTapSfx } from '../sfx';
import { computeNodeVisualState } from '../stress';

interface PixelRect {
  x: number;
  y: number;
  w: number;
  cls: string;
}

const MAP_CLS: Record<string, string> = {
  o: 'px-o',
  d: 'px-d',
  b: 'px-b',
  h: 'px-h',
  a: 'px-a',
  s: 'px-s',
  w: 'px-w',
  e: 'px-e',
};

function mergeRows(rows: readonly string[], ox = 0, oy = 0): PixelRect[] {
  const rects: PixelRect[] = [];
  for (let y = 0; y < rows.length; y += 1) {
    const row = rows[y]!;
    let x = 0;
    while (x < row.length) {
      const ch = row[x]!;
      const cls = MAP_CLS[ch];
      if (!cls) {
        x += 1;
        continue;
      }
      let end = x + 1;
      while (end < row.length && row[end] === ch) end += 1;
      rects.push({ x: ox + x, y: oy + y, w: end - x, cls });
      x = end;
    }
  }
  return rects;
}

function PixelLayer({ rows, ox = 0, oy = 0 }: { rows: readonly string[]; ox?: number; oy?: number }) {
  const rects = useMemo(() => mergeRows(rows, ox, oy), [rows, ox, oy]);
  return (
    <>
      {rects.map((r, i) => (
        <rect key={i} className={r.cls} x={r.x} y={r.y} width={r.w} height={1} />
      ))}
    </>
  );
}

type EyeMode = 'wide' | 'narrow' | 'mini';

function PixelEyes({
  cx,
  cy,
  mode = 'wide',
  expr,
}: {
  cx: number;
  cy: number;
  mode?: EyeMode;
  expr: string;
}) {
  if (mode === 'mini') {
    const lx = cx - 2;
    const rx = cx + 1;
    if (expr === 'broken') {
      return (
        <g>
          <rect fill="#ff1e42" x={lx} y={cy} width={1} height={1} />
          <rect fill="#ff1e42" x={lx} y={cy + 2} width={1} height={1} />
          <rect fill="#ff1e42" x={rx} y={cy} width={1} height={1} />
          <rect fill="#ff1e42" x={rx} y={cy + 2} width={1} height={1} />
        </g>
      );
    }
    if (expr === 'critical') {
      return (
        <g>
          <rect className="px-w" x={lx} y={cy} width={2} height={2} />
          <rect fill="#ff2e4c" x={lx} y={cy + 1} width={1} height={1} />
          <rect className="px-w" x={rx - 1} y={cy} width={2} height={2} />
          <rect fill="#ff2e4c" x={rx} y={cy + 1} width={1} height={1} />
        </g>
      );
    }
    if (expr === 'elevated') {
      return (
        <g>
          <rect className="px-e" x={lx} y={cy + 1} width={2} height={1} />
          <rect className="px-e" x={rx - 1} y={cy + 1} width={2} height={1} />
        </g>
      );
    }
    if (expr === 'tap-happy') {
      return (
        <g>
          <rect className="px-e" x={lx} y={cy} width={1} height={1} />
          <rect className="px-e" x={rx} y={cy} width={1} height={1} />
        </g>
      );
    }
    if (expr === 'tap-alert') {
      return (
        <g>
          <rect className="px-w" x={lx} y={cy} width={1} height={1} />
          <rect className="px-w" x={lx} y={cy + 2} width={1} height={1} />
          <rect className="px-w" x={rx} y={cy} width={1} height={1} />
          <rect className="px-w" x={rx} y={cy + 2} width={1} height={1} />
        </g>
      );
    }
    return (
      <g>
        <rect className="px-e" x={lx} y={cy} width={1} height={2} />
        <rect className="px-w" x={lx} y={cy} width={1} height={1} />
        <rect className="px-e" x={rx} y={cy} width={1} height={2} />
        <rect className="px-w" x={rx} y={cy} width={1} height={1} />
      </g>
    );
  }

  const lx = mode === 'narrow' ? cx - 3 : cx - 4;
  const rx = mode === 'narrow' ? cx + 1 : cx + 2;

  if (expr === 'broken') {
    return (
      <g>
        <rect fill="#ff1e42" x={lx} y={cy} width={1} height={1} />
        <rect fill="#ff1e42" x={lx + 1} y={cy + 1} width={1} height={1} />
        <rect fill="#ff1e42" x={lx} y={cy + 2} width={1} height={1} />
        <rect fill="#ff1e42" x={rx + 1} y={cy} width={1} height={1} />
        <rect fill="#ff1e42" x={rx} y={cy + 1} width={1} height={1} />
        <rect fill="#ff1e42" x={rx + 1} y={cy + 2} width={1} height={1} />
      </g>
    );
  }
  if (expr === 'critical') {
    return (
      <g>
        <rect className="px-w" x={lx} y={cy - 1} width={2} height={4} />
        <rect fill="#ff2e4c" x={lx} y={cy} width={1} height={2} />
        <rect className="px-w" x={rx} y={cy - 1} width={2} height={4} />
        <rect fill="#ff2e4c" x={rx + 1} y={cy} width={1} height={2} />
      </g>
    );
  }
  if (expr === 'elevated') {
    return (
      <g>
        <rect className="px-e" x={lx} y={cy + 1} width={2} height={1} />
        <rect className="px-e" x={lx} y={cy} width={1} height={1} />
        <rect className="px-e" x={rx} y={cy + 1} width={2} height={1} />
        <rect className="px-e" x={rx + 1} y={cy} width={1} height={1} />
      </g>
    );
  }
  if (expr === 'tap-happy') {
    return (
      <g>
        <rect className="px-e" x={lx - 1} y={cy + 1} width={1} height={1} />
        <rect className="px-e" x={lx} y={cy} width={1} height={1} />
        <rect className="px-e" x={lx + 1} y={cy + 1} width={1} height={1} />
        <rect className="px-e" x={rx} y={cy + 1} width={1} height={1} />
        <rect className="px-e" x={rx + 1} y={cy} width={1} height={1} />
        <rect className="px-e" x={rx + 2} y={cy + 1} width={1} height={1} />
      </g>
    );
  }
  if (expr === 'tap-alert') {
    return (
      <g>
        <rect className="px-w" x={lx} y={cy - 1} width={2} height={2} />
        <rect className="px-w" x={lx} y={cy + 2} width={2} height={1} />
        <rect className="px-w" x={rx} y={cy - 1} width={2} height={2} />
        <rect className="px-w" x={rx} y={cy + 2} width={2} height={1} />
      </g>
    );
  }
  return (
    <g>
      <rect className="px-e" x={lx} y={cy} width={2} height={3} />
      <rect className="px-w" x={lx} y={cy} width={1} height={1} />
      <rect className="px-e" x={rx} y={cy} width={2} height={3} />
      <rect className="px-w" x={rx} y={cy} width={1} height={1} />
    </g>
  );
}

// Static pixel sprite definitions (exact v5 approved artwork)
const SRC_HORNS = ['oao..oao', '.o....o.'];
const SRC_BODY = [
  '....oooooooo....',
  '..oohhhhhhhhoo..',
  '.ohbbbbbbbbbbho.',
  '.obssssssssssbo.',
  'oobssssssssssboo',
  'obbssssssssssbbo',
  'odbbssssssssbbdo',
  '.odbbbbbbbbbbdo.',
  '..odddaaaadddo..',
  '..oo..oooo..oo..',
  '.oao..o..o..oao.',
];
const SRC_NOZZLE = ['oooo.', 'ohhwo', 'obbao', 'odddo', 'oooo.'];

const DNS_TIP = ['oa', 'oo'];
const DNS_HEAD = [
  '..oooooooo..',
  '.ohhhhhhhho.',
  'ohbssssssbho',
  'obbssssssbbo',
  'odbssssssbdo',
  '.odbbbbbbdo.',
  '..oooddooo..',
];
const DNS_POST = ['odbo', 'odbo', 'odbo', 'odbo', 'odbo', 'odbo', 'odbo', 'odbo'];
const DNS_BASE = ['..oooooooo..', '.ohbbbbbbho.', 'oddddddddddo'];
const DNS_SIGN_A = ['oooooooooo..', 'ohhhhhhhbho.', 'obbaaaabbbao', 'oddddddddbo.', 'oooooooooo..'];
const DNS_SIGN_B = ['..oooooooooo', '.ohbbbbhhhho', 'oabbbbaabbbo', '.odddddddddo', '..oooooooooo'];

const WAF_BIT = ['ooo', 'oho', 'oao', 'ooo'];
const WAF_BODY = [
  '...oaaaao...',
  '..oohhhhoo..',
  '.oohbbbbhoo.',
  '.obssssssbo.',
  '.obssssssbo.',
  '.obssssssbo.',
  '.odbbbbbbdo.',
  '..oohhhhoo..',
  '.obbbbbbbbo.',
  '.obbaaaabbo.',
  '.oddddddddo.',
  '..odo..odo..',
  '..ooo..ooo..',
];
const WAF_SHIELD = [
  'oooooooo',
  'ohhhhhho',
  'ohbwwbho',
  'obbaabbo',
  'obbaabbo',
  'odbwwbdo',
  '.odbbdo.',
  '..oddo..',
  '...oo...',
];
const WAF_HEX = [
  '.oooooooo.',
  'o........o',
  'o........o',
  'o........o',
  'o........o',
  'o........o',
  '.o......o.',
  '..o....o..',
  '...oooo...',
];

const LB_FLAG_L = ['oooo.', 'oahwo', 'oabbo', 'oo..o', '....o'];
const LB_FLAG_R = ['.oooo', 'owhao', 'obbao', 'o..oo', 'o....'];
const LB_HEAD = [
  '...oooooooo...',
  '..ohhhhhhhho..',
  '.ohbbbbbbbbho.',
  'oobssssssssboo',
  'obbssssssssbbo',
  'odbssssssssbdo',
  '.odbbbbbbbbdo.',
  '..odddddbbdo..',
  '...oooooooo...',
];
const LB_LEGS = ['.o..o..o.', 'oo..o..oo', 'o...o...o'];
const LB_FEET = ['ooo.ooo.ooo', 'o.o.o.o.o.o'];

const API_HAND = ['ooo', 'oho', 'odo', 'ooo'];
const API_BODY = [
  '..oooooooooo..',
  '.ohhhhhhhhhho.',
  'ohbbbbbbbbbbho',
  'obssssssssssbo',
  'obssssssssssbo',
  'obssssssssssbo',
  'odbbbbbbbbbbdo',
  '.oddddddddddo.',
  '..obbbbbbbbo..',
  '..ob.o..o.bo..',
  '..oddddddddo..',
  '...oo....oo...',
  '...oo....oo...',
];
const API_GAUGE = ['ooo', 'oso', 'oso', 'oso', 'oso', 'oso', 'oso', 'ooo'];

const CACHE_WL = ['ooo...', 'ohho..', 'ohbho.', '.odddo', '..ooo.'];
const CACHE_WR = ['...ooo', '..ohho', '.ohbho', 'odddo.', '.ooo..'];
const CACHE_BODY = [
  '....oo....',
  '...ohho...',
  '..ohbbho..',
  '.obssssbo.',
  'oobssssboo',
  'obbssssbbo',
  '.odbbbbdo.',
  '..oddddo..',
  '...oaao...',
  '....oo....',
];

const DB_DRUM = ['.oooooooooooo.', 'ohbbbbbbbbbbho', 'oddddddddddaao', '.oooooooooooo.'];
const DB_TOP = [
  '..oooooooooo..',
  '.ohhhhhhhhhho.',
  'ohbssssssssbho',
  'obbssssssssbbo',
  'odbssssssssbdo',
  '.odbbbbbbbbdo.',
  '..oddddddddd..',
];

const PAY_DISH = ['.oao', 'ooho', '.oo.', '..o.'];
const PAY_CLOUD = [
  '.....ooooooo....',
  '...oohhhhhhhoo..',
  '.oohbbbbbbbbhho.',
  'ohbbssssssssbbho',
  'obbssssssssssbbo',
  'odbssssssssssbdo',
  'odbbbbbbbbbbbbdo',
  '.odddddddddddddo',
  '..ooo..ooo..ooo.',
];

// Encryption / TLS padlock sentinel
const ENC_SHACKLE = [
  '..oooooo..',
  '.ohhhhhoo.',
  'oh......ho',
  'oh......ho',
  'ob......bo',
];
const ENC_BODY = [
  'oooooooooooo',
  'ohhhhhhhhhho',
  'ohbbbbbbbbho',
  'obssssssssbo',
  'obssssssssbo',
  'obssssssssbo',
  'obbbbaabbbbo',
  'obbbbaabbbbo',
  'oddddddddddo',
  '.oooooooooo.',
];

// Server / Broker rack tower
const SRV_TOWER = [
  'oooooooooooo',
  'ohhhhhhhhhho',
  'obssssssssbo',
  'obssssssssbo',
  'odbbbbbbbbdo',
  'obbaaaabbbbo',
  'oddddddddddo',
  'obbaaaabbbbo',
  'oddddddddddo',
  'obbbbbbbbbbo',
  'oddddddddddo',
  '.oo......oo.',
];

export interface NodeCharacterProps {
  x: number;
  y: number;
  scale?: number;
  kind: NodeKind;
  label: string;
  node?: NodeMetricsSnapshot;
  baselineP95Ms: number;
  showBubbles: boolean;
  selected?: boolean;
  reducedMotion?: boolean;
  onSelect?: (nodeId: string) => void;
  draggable?: boolean;
  onBodyPointerDown?: (e: React.PointerEvent<SVGRectElement>) => void;
  rattleNonce?: number;
  isInvalidPlacement?: boolean;
  /** Optional synthetic snapshot override for the Source node. */
  syntheticBubble?: string;
  syntheticStress?: number;
}

export function NodeCharacter({
  x,
  y,
  scale = 3.2,
  kind,
  label,
  node,
  baselineP95Ms,
  showBubbles,
  selected = false,
  reducedMotion = false,
  onSelect,
  draggable = false,
  onBodyPointerDown,
  rattleNonce = 0,
  isInvalidPlacement = false,
  syntheticBubble,
  syntheticStress,
}: NodeCharacterProps) {
  const tapRef = useRef<SVGGElement | null>(null);
  const boltRef = useRef<SVGGElement | null>(null);
  const hexRef = useRef<SVGGElement | null>(null);
  const flipRef = useRef<SVGGElement | null>(null);
  const quakeRef = useRef<SVGGElement | null>(null);
  const uplinkRef = useRef<SVGGElement | null>(null);
  const tapTimerRef = useRef<number | null>(null);
  const [tapExpr, setTapExpr] = useState<'tap-happy' | 'tap-alert' | null>(null);

  useEffect(() => {
    return () => {
      if (tapTimerRef.current !== null) window.clearTimeout(tapTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!rattleNonce || reducedMotion || !tapRef.current) return;
    tapRef.current.animate(
      [
        { transform: 'translateX(0px)' },
        { transform: 'translateX(-3.4px)' },
        { transform: 'translateX(3.0px)' },
        { transform: 'translateX(-2.2px)' },
        { transform: 'translateX(1.5px)' },
        { transform: 'translateX(-0.7px)' },
        { transform: 'translateX(0px)' },
      ],
      { duration: 260, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' },
    );
  }, [rattleNonce, reducedMotion]);

  const visual = useMemo(() => {
    if (node) {
      return computeNodeVisualState(node, baselineP95Ms);
    }
    const s = Math.max(0, Math.min(1, syntheticStress ?? 0.1));
    const tier = s >= 0.7 ? 'critical' : s >= 0.4 ? 'elevated' : 'nominal';
    const pseudoNode: NodeMetricsSnapshot = {
      id: 'source',
      kind,
      label,
      status: 'ok',
      workers: 1,
      busy: s > 0 ? 1 : 0,
      busyFraction: s,
      queueLength: 0,
      queueCap: 1,
      queueFill: 0,
      dropped503: 0,
      completed: 0,
      p95Ms: 0,
      errorRate: 0,
      latencyFactor: 1,
    };
    const base = computeNodeVisualState(pseudoNode, baselineP95Ms);
    return {
      ...base,
      stress: s,
      tier,
      bubbleText: syntheticBubble ?? 'idle',
      sweatCount: Math.floor(s * 5),
      shakePx: s > 0.5 ? s * s * 3 : 0,
    };
  }, [node, baselineP95Ms, kind, label, syntheticBubble, syntheticStress]);

  const eyeExpr = tapExpr && !visual.broken ? tapExpr : visual.tier;
  const shakeAmp = visual.shakePx > 0 ? (visual.shakePx / 3) * 0.65 : 0;

  const paletteStyle = {
    '--px-o': visual.palette.o,
    '--px-d': visual.palette.d,
    '--px-b': visual.palette.b,
    '--px-h': visual.palette.h,
    '--px-a': visual.palette.a,
    '--px-s': visual.palette.s,
    '--px-e': visual.palette.e,
    '--amp': `${shakeAmp.toFixed(2)}px`,
  } as CSSProperties;

  const handleClick = () => {
    playMascotTapSfx(kind);
    if (node && onSelect) onSelect(node.id);

    if (!reducedMotion && tapRef.current) {
      const rig = tapRef.current;
      switch (kind) {
        case 'source':
          rig.animate(
            [{ transform: 'translateX(-2.2px)' }, { transform: 'translateX(0.6px)' }, { transform: 'translateX(0)' }],
            { duration: 320, easing: 'cubic-bezier(0.32, 0.72, 0, 1)' },
          );
          boltRef.current?.animate(
            [
              { opacity: 1, transform: 'translateX(0)' },
              { opacity: 1, transform: 'translateX(5px)' },
              { opacity: 0, transform: 'translateX(9px)' },
            ],
            { duration: 280, easing: 'steps(5)' },
          );
          break;
        case 'dns':
          flipRef.current?.animate(
            [
              { transform: 'scaleX(1)' },
              { transform: 'scaleX(0.1)' },
              { transform: 'scaleX(-1)' },
              { transform: 'scaleX(0.1)' },
              { transform: 'scaleX(1)' },
            ],
            { duration: 420, easing: 'cubic-bezier(0.32, 0.72, 0, 1)' },
          );
          break;
        case 'waf':
          rig.animate(
            [
              { transform: 'rotate(-8deg) scale(0.95)' },
              { transform: 'translateX(1.8px) scale(1.08)' },
              { transform: 'translateX(0) scale(1)' },
            ],
            { duration: 340, easing: 'cubic-bezier(0.32, 0.72, 0, 1)' },
          );
          hexRef.current?.animate(
            [{ opacity: 0.95, transform: 'scale(0.9)' }, { opacity: 0, transform: 'scale(1.38)' }],
            { duration: 380, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' },
          );
          break;
        case 'encryption':
          rig.animate(
            [
              { transform: 'translateY(-2.4px) scale(1.04)' },
              { transform: 'translateY(0.8px) scale(0.97)' },
              { transform: 'translateY(0) scale(1)' },
            ],
            { duration: 340, easing: 'cubic-bezier(0.32, 0.72, 0, 1)' },
          );
          break;
        case 'server':
          rig.animate(
            [
              { transform: 'translateY(1px)' },
              { transform: 'translateY(-2.2px)' },
              { transform: 'translateY(0)' },
            ],
            { duration: 300, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' },
          );
          break;
        case 'lb':
          rig.animate(
            [{ transform: 'translateY(-1.6px) scale(1.06)' }, { transform: 'translateY(0) scale(1)' }],
            { duration: 300, easing: 'cubic-bezier(0.32, 0.72, 0, 1)' },
          );
          break;
        case 'api':
          rig.animate(
            [
              { transform: 'translateY(1px) scale(1.08, 0.88)' },
              { transform: 'translateY(-3.2px) scale(0.94, 1.08)' },
              { transform: 'translateY(0) scale(1, 1)' },
            ],
            { duration: 400, easing: 'cubic-bezier(0.32, 0.72, 0, 1)' },
          );
          break;
        case 'cache':
          rig.animate(
            [
              { transform: 'translateX(-1.5px)' },
              { transform: 'translateX(4.2px) skewX(-8deg)' },
              { transform: 'translateX(-0.6px)' },
              { transform: 'translateX(0)' },
            ],
            { duration: 340, easing: 'cubic-bezier(0.32, 0.72, 0, 1)' },
          );
          break;
        case 'db':
          rig.animate(
            [
              { transform: 'translateY(-1.8px)' },
              { transform: 'translateY(1.2px) scale(1.08, 0.88)' },
              { transform: 'translateY(0) scale(1, 1)' },
            ],
            { duration: 380, easing: 'cubic-bezier(0.32, 0.72, 0, 1)' },
          );
          quakeRef.current?.animate(
            [{ opacity: 0.95, transform: 'scaleX(0.6)' }, { opacity: 0, transform: 'scaleX(1.35)' }],
            { duration: 380, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' },
          );
          break;
        case 'external':
          rig.animate(
            [{ transform: 'translateY(1.1px)' }, { transform: 'translateY(-1.1px)' }, { transform: 'translateY(0)' }],
            { duration: 360, easing: 'cubic-bezier(0.32, 0.72, 0, 1)' },
          );
          uplinkRef.current?.animate(
            [{ opacity: 1, transform: 'translateY(0.5px)' }, { opacity: 0, transform: 'translateY(-2.8px)' }],
            { duration: 360, easing: 'steps(4)' },
          );
          break;
      }
    }

    if (!visual.broken) {
      setTapExpr(visual.tier === 'nominal' ? 'tap-happy' : 'tap-alert');
      if (tapTimerRef.current !== null) window.clearTimeout(tapTimerRef.current);
      tapTimerRef.current = window.setTimeout(() => setTapExpr(null), 420);
    }
  };

  const handlePointerEnter = (e: React.PointerEvent<SVGGElement>) => {
    if (e.pointerType === 'mouse') playHoverSfx(kind);
  };

  const busyLeds = node ? Math.min(4, Math.ceil((node.busy / Math.max(1, node.workers)) * 4)) : 0;
  const individualLoad =
    node && !visual.broken
      ? Math.min(1, Math.max(node.busyFraction, node.queueFill))
      : 0;
  const apiLoadColor =
    individualLoad >= 0.75
      ? '#ff2e4c'
      : individualLoad >= 0.45
        ? '#f59e0b'
        : '#4cc38a';
  const apiBarHeight = Math.max(individualLoad > 0.02 ? 1 : 0, Math.round(individualLoad * 6));
  const apiBarWidth = Math.max(individualLoad > 0.02 ? 1 : 0, Math.round(individualLoad * 14));
  const ttlRatio =
    node?.cacheTtlRemainingS !== undefined && node.cacheTtlS
      ? Math.max(0, Math.min(1, node.cacheTtlRemainingS / node.cacheTtlS))
      : 1;
  const ttlLit = visual.broken ? 0 : Math.round(ttlRatio * 4);

  const halfW = (28 * scale) / 2;
  const halfH = (24 * scale) / 2;

  // Snug hit box tailored tightly to each mascot's actual pixel silhouette.
  const hitBox =
    kind === 'source'
      ? { x: 4, y: 4, w: 20, h: 13 }
      : kind === 'dns'
        ? { x: 6, y: 2, w: 16, h: 20 }
        : kind === 'waf'
          ? { x: 5, y: 4, w: 19, h: 15 }
          : kind === 'encryption'
            ? { x: 7, y: 3, w: 14, h: 16 }
            : kind === 'server'
              ? { x: 7, y: 5, w: 14, h: 14 }
              : kind === 'lb'
            ? { x: 3, y: 4, w: 22, h: 15 }
            : kind === 'api'
              ? { x: 5, y: 3, w: 17, h: 14 }
              : kind === 'cache'
                ? { x: 4, y: 5, w: 20, h: 13 }
                : kind === 'db'
                  ? { x: 7, y: 5, w: 14, h: 15 }
                  : { x: 6, y: 5, w: 17, h: 13 };

  return (
    <g transform={`translate(${x - halfW}, ${y - halfH})`}>
      <g
        className={`sprite-group ${draggable ? 'is-draggable' : ''}`}
        data-node-id={node?.id}
        data-tier={visual.tier}
        data-status={node?.status ?? 'ok'}
        style={paletteStyle}
        transform={`scale(${scale})`}
        onClick={handleClick}
        onPointerEnter={handlePointerEnter}
        role="button"
        tabIndex={0}
        aria-label={`${label} (${visual.tier})`}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            handleClick();
          }
        }}
      >
        {/* Snug invisible body hitbox — avoids triggering hover far from the mascot */}
        <rect
          className="hit-body"
          x={hitBox.x}
          y={hitBox.y}
          width={hitBox.w}
          height={hitBox.h}
          fill="transparent"
          pointerEvents="all"
          onPointerDown={onBodyPointerDown}
        />

        {/* Selected indicator: crisp 1px bottom bar beneath floor glow (no enclosing rectangle) */}
        {selected && (
          <rect
            x={7}
            y={22.2}
            width={14}
            height={0.9}
            fill={visual.ringColor}
            pointerEvents="none"
          />
        )}

        <rect
          className="floor-glow"
          x={6}
          y={20}
          width={16}
          height={2}
          fill={isInvalidPlacement ? '#ff2e4c' : visual.ringColor}
          pointerEvents="none"
        />

        <g ref={tapRef} style={{ transformOrigin: '14px 16px' }} pointerEvents="none">
          <g className={`tremor ${shakeAmp > 0 ? 'is-shaking' : ''}`}>
            <g className="broken-rig">
              {kind === 'source' && (
                <g className="anim-src-lift">
                  <g className="anim-src">
                    <g className="src-horns">
                      <PixelLayer rows={SRC_HORNS} ox={8} oy={2} />
                    </g>
                    <PixelLayer rows={SRC_BODY} ox={4} oy={5} />
                    <g className="src-nozzle">
                      <PixelLayer rows={SRC_NOZZLE} ox={20} oy={9} />
                    </g>
                    <PixelEyes cx={12} cy={9} expr={eyeExpr} />
                    <g ref={boltRef} style={{ opacity: 0, pointerEvents: 'none' }}>
                      <rect fill="#a5f3fc" x={25} y={10} width={4} height={3} />
                      <rect fill="#ffffff" x={26} y={11} width={3} height={1} />
                    </g>
                  </g>
                </g>
              )}

              {kind === 'dns' && (
                <g ref={flipRef} style={{ transformOrigin: '14px 12px' }}>
                  <g className="dns-tip">
                    <PixelLayer rows={DNS_TIP} ox={13} oy={1} />
                  </g>
                  <PixelLayer rows={DNS_HEAD} ox={8} oy={3} />
                  <PixelEyes cx={14} cy={5} mode="narrow" expr={eyeExpr} />
                  <PixelLayer rows={DNS_POST} ox={12} oy={10} />
                  <PixelLayer rows={DNS_BASE} ox={8} oy={19} />
                  <g className="dns-sign-a-h">
                    <g className="dns-sign-a">
                      <PixelLayer rows={DNS_SIGN_A} ox={11} oy={10} />
                    </g>
                  </g>
                  <g className="dns-sign-b-h">
                    <g className="dns-sign-b">
                      <PixelLayer rows={DNS_SIGN_B} ox={5} oy={15} />
                    </g>
                  </g>
                </g>
              )}

              {kind === 'waf' && (
                <g className="anim-waf">
                  <g className="waf-bit-l">
                    <PixelLayer rows={WAF_BIT} ox={1} oy={9} />
                  </g>
                  <g className="waf-bit-r">
                    <PixelLayer rows={WAF_BIT} ox={24} oy={9} />
                  </g>
                  <PixelLayer rows={WAF_BODY} ox={6} oy={4} />
                  <PixelEyes cx={11} cy={7} mode="narrow" expr={eyeExpr} />
                  <g className="waf-shield">
                    <PixelLayer rows={WAF_SHIELD} ox={16} oy={10} />
                    <rect className="waf-sheen" fill="#ffffff" x={17} y={11} width={1} height={6} opacity={0} />
                  </g>
                  <g ref={hexRef} style={{ opacity: 0, transformOrigin: '19px 14px', pointerEvents: 'none' }}>
                    <PixelLayer rows={WAF_HEX} ox={15} oy={10} />
                  </g>
                </g>
              )}

              {kind === 'lb' && (
                <g>
                  <PixelLayer rows={DNS_TIP} ox={13} oy={2} />
                  <g className="lb-flag-l-h">
                    <g className="lb-flag-l">
                      <PixelLayer rows={LB_FLAG_L} ox={2} oy={7} />
                    </g>
                  </g>
                  <g className="lb-flag-r-h">
                    <g className="lb-flag-r">
                      <PixelLayer rows={LB_FLAG_R} ox={21} oy={7} />
                    </g>
                  </g>
                  <PixelLayer rows={LB_HEAD} ox={7} oy={5} />
                  <PixelEyes cx={14} cy={8} mode="narrow" expr={eyeExpr} />
                  <PixelLayer rows={LB_LEGS} ox={9} oy={14} />
                  <rect className="px-a lb-led-1" x={8} y={17} width={3} height={3} />
                  <rect className="px-a lb-led-2" x={12.5} y={17} width={3} height={3} />
                  <rect className="px-a lb-led-3" x={17} y={17} width={3} height={3} />
                  <PixelLayer rows={LB_FEET} ox={8} oy={17} />
                </g>
              )}

              {kind === 'api' && (
                <g className="anim-api">
                  <PixelLayer rows={DNS_TIP} ox={12} oy={2} />
                  <g className="api-hand-l">
                    <PixelLayer rows={API_HAND} ox={2} oy={13} />
                  </g>
                  <g className="api-hand-r-h">
                    <PixelLayer rows={API_HAND} ox={21} oy={13} />
                  </g>
                  <PixelLayer rows={API_BODY} ox={6} oy={4} />
                  {[0, 1, 2, 3].map((idx) => (
                    <rect
                      key={idx}
                      x={9 + idx * 2}
                      y={13}
                      width={1}
                      height={1}
                      fill={
                        !visual.broken && idx < busyLeds
                          ? apiLoadColor
                          : '#1f2430'
                      }
                    />
                  ))}
                  <g className="api-eyes-h">
                    <g className="api-eye-blink">
                      <PixelEyes cx={13} cy={8} expr={eyeExpr} />
                    </g>
                  </g>
                  <PixelLayer rows={API_GAUGE} ox={24} oy={6} />
                  {apiBarHeight > 0 && (
                    <rect x={25} y={13 - apiBarHeight} width={1} height={apiBarHeight} fill={apiLoadColor} />
                  )}
                  {/* Slim individual API load bar beneath pod base */}
                  <rect x={6} y={18.2} width={14} height={1.4} fill="#141824" />
                  {apiBarWidth > 0 && (
                    <rect x={6} y={18.2} width={apiBarWidth} height={1.4} fill={apiLoadColor} />
                  )}
                </g>
              )}

              {kind === 'encryption' && (
                <g className="anim-enc">
                  <g className="enc-shackle">
                    <PixelLayer rows={ENC_SHACKLE} ox={9} oy={3} />
                  </g>
                  <PixelLayer rows={ENC_BODY} ox={8} oy={8} />
                  <PixelEyes cx={14} cy={11} mode="narrow" expr={eyeExpr} />
                  <rect className="enc-led px-a" x={13} y={15} width={2} height={1} />
                </g>
              )}

              {kind === 'server' && (
                <g className="anim-srv">
                  <PixelLayer rows={SRV_TOWER} ox={8} oy={6} />
                  <PixelEyes cx={14} cy={8} mode="mini" expr={eyeExpr} />
                  {[0, 1, 2, 3].map((idx) => (
                    <rect
                      key={idx}
                      x={10 + idx * 2}
                      y={11}
                      width={1}
                      height={1}
                      fill={!visual.broken && idx < busyLeds ? '#f97316' : '#1f2430'}
                    />
                  ))}
                  <rect className="srv-led px-a" x={17} y={13} width={1} height={1} />
                  <rect className="srv-led-2 px-h" x={17} y={15} width={1} height={1} />
                </g>
              )}

              {kind === 'cache' && (
                <g className="cache-lean">
                  <g className="cache-speed">
                    <rect className="px-h" x={0} y={9} width={4} height={1} />
                    <rect className="px-a" x={1} y={12} width={3} height={1} />
                    <rect className="px-h" x={0} y={15} width={4} height={1} />
                  </g>
                  <g className="anim-cache">
                    <g className="cache-wl">
                      <PixelLayer rows={CACHE_WL} ox={3} oy={7} />
                    </g>
                    <g className="cache-wr">
                      <PixelLayer rows={CACHE_WR} ox={19} oy={7} />
                    </g>
                    <PixelLayer rows={CACHE_BODY} ox={9} oy={5} />
                    <PixelEyes cx={13} cy={8} mode="mini" expr={eyeExpr} />
                    <PixelLayer rows={['oooooooooooo', 'o..........o', 'oooooooooooo']} ox={8} oy={17} />
                    {[0, 1, 2, 3].map((i) => (
                      <rect
                        key={i}
                        className="px-b"
                        x={9 + i * 2.5}
                        y={18}
                        width={2}
                        height={1}
                        opacity={i < ttlLit ? 1 : 0.14}
                      />
                    ))}
                  </g>
                </g>
              )}

              {kind === 'db' && (
                <g className="anim-db">
                  <g ref={quakeRef} style={{ opacity: 0, transformOrigin: '14px 20px', pointerEvents: 'none' }}>
                    <rect className="px-a" x={2} y={20} width={24} height={1} />
                  </g>
                  <rect className="db-core px-a" x={9} y={11} width={10} height={2} />
                  <rect className="db-core px-a" x={9} y={15} width={10} height={2} />
                  <g className="db-t3">
                    <PixelLayer rows={DB_DRUM} ox={7} oy={16} />
                    <rect className="px-w db-led-3" x={18} y={18} width={1} height={1} />
                  </g>
                  <g className="db-t2">
                    <PixelLayer rows={DB_DRUM} ox={7} oy={12} />
                    <rect className="px-w db-led-2" x={18} y={14} width={1} height={1} />
                  </g>
                  <g className="db-t1">
                    <PixelLayer rows={DB_TOP} ox={7} oy={5} />
                    <PixelEyes cx={14} cy={7} mode="narrow" expr={eyeExpr} />
                    <rect className="px-w db-led-1" x={19} y={10} width={1} height={1} />
                  </g>
                </g>
              )}

              {kind === 'external' && (
                <g className="anim-pay">
                  <g className="pay-sig">
                    <rect className="px-a" x={19} y={2} width={1} height={1} />
                    <rect className="px-a" x={21} y={1} width={2} height={1} />
                    <rect className="px-a" x={23} y={2} width={1} height={1} />
                  </g>
                  <g className="pay-dish">
                    <PixelLayer rows={PAY_DISH} ox={16} oy={4} />
                  </g>
                  <PixelLayer rows={PAY_CLOUD} ox={6} oy={8} />
                  <PixelEyes cx={14} cy={11} mode="narrow" expr={eyeExpr} />
                  <g className="pay-moon">
                    <rect className="px-o" x={22} y={11} width={4} height={4} />
                    <rect className="px-a" x={23} y={12} width={2} height={2} />
                    <rect className="px-w" x={23} y={12} width={1} height={1} />
                  </g>
                  <g ref={uplinkRef} style={{ opacity: 0, pointerEvents: 'none' }}>
                    <rect className="px-h" x={17} y={1} width={7} height={1} />
                    <rect className="px-a" x={15} y={-1} width={11} height={1} />
                  </g>
                </g>
              )}
            </g>

            {/* Pixel Sweat Drops (driven strictly by floor(stress * 5)) */}
            {visual.sweatCount > 0 && (
              <g className="sweat">
                <rect x={3} y={6} width={1} height={2} fill="#93c5fd" />
                <rect x={2} y={7} width={1} height={1} fill="#e0f2fe" />
              </g>
            )}
            {visual.sweatCount > 1 && (
              <g className="sweat" style={{ animationDelay: '180ms' }}>
                <rect x={24} y={6} width={1} height={2} fill="#93c5fd" />
                <rect x={25} y={7} width={1} height={1} fill="#e0f2fe" />
              </g>
            )}
            {visual.sweatCount > 2 && (
              <g className="sweat" style={{ animationDelay: '360ms' }}>
                <rect x={2} y={12} width={1} height={2} fill="#93c5fd" />
              </g>
            )}
            {visual.sweatCount > 3 && (
              <g className="sweat" style={{ animationDelay: '540ms' }}>
                <rect x={25} y={12} width={1} height={2} fill="#93c5fd" />
              </g>
            )}
            {visual.sweatCount > 4 && (
              <g className="sweat" style={{ animationDelay: '720ms' }}>
                <rect x={5} y={3} width={1} height={2} fill="#93c5fd" />
              </g>
            )}

            {/* Broken Electric Sparks */}
            {visual.broken && (
              <g className="spark">
                <rect x={22} y={4} width={1} height={2} fill="#ff1e42" />
                <rect x={23} y={5} width={2} height={1} fill="#fde047" />
                <rect x={24} y={3} width={1} height={2} fill="#ff1e42" />
                <rect x={4} y={16} width={1} height={2} fill="#fde047" />
                <rect x={3} y={17} width={2} height={1} fill="#ff1e42" />
              </g>
            )}
          </g>
        </g>
      </g>

      {/* Node Label */}
      <text
        x={halfW}
        y={24 * scale + 6}
        textAnchor="middle"
        fill={visual.ringColor}
        fontFamily="ui-monospace, Consolas, monospace"
        fontSize={10}
        fontWeight={700}
        letterSpacing="0.1em"
        pointerEvents="none"
      >
        {label.toUpperCase()}
      </text>

      {/* Live Speech Bubble */}
      {showBubbles && (
        <g transform={`translate(${halfW - 44}, ${24 * scale + 12})`} pointerEvents="none">
          <rect
            x={0}
            y={0}
            width={88}
            height={17}
            fill="rgba(10,14,29,0.94)"
            stroke={visual.tier === 'nominal' ? '#2c3242' : visual.ringColor}
            strokeWidth={1}
          />
          <text
            x={44}
            y={11.5}
            textAnchor="middle"
            fill={visual.tier === 'critical' ? '#ffd4dc' : visual.tier === 'elevated' ? '#fde68a' : '#e6e9f5'}
            fontFamily="ui-monospace, Consolas, monospace"
            fontSize={9.2}
          >
            {visual.bubbleText}
          </text>
        </g>
      )}
    </g>
  );
}
