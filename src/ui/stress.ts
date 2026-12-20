import type { NodeKind, NodeMetricsSnapshot } from '../sim';

export type StressTier = 'nominal' | 'elevated' | 'critical' | 'broken';

export interface PixelPalette {
  o: string; // outline
  d: string; // shade
  b: string; // base
  h: string; // highlight
  a: string; // accent
  s: string; // visor screen bg
  e: string; // eye glow
}

export const NODE_PALETTES: Record<NodeKind, PixelPalette> = {
  source:     { o: '#06131c', d: '#0891b2', b: '#22d3ee', h: '#a5f3fc', a: '#f472b6', s: '#081826', e: '#cffafe' },
  dns:        { o: '#191204', d: '#ca8a04', b: '#facc15', h: '#fef08a', a: '#38bdf8', s: '#1c1505', e: '#fef9c3' },
  waf:        { o: '#080e24', d: '#2842c8', b: '#4f70ff', h: '#bfdbfe', a: '#6ee7a8', s: '#0a1230', e: '#dbeafe' },
  encryption: { o: '#0c0b24', d: '#4338ca', b: '#6366f1', h: '#c7d2fe', a: '#fbbf24', s: '#111033', e: '#e0e7ff' },
  lb:         { o: '#160926', d: '#7e22ce', b: '#c084fc', h: '#f3e8ff', a: '#22d3ee', s: '#1b0b30', e: '#f5f3ff' },
  api:        { o: '#061b14', d: '#059669', b: '#34d399', h: '#a7f3d0', a: '#facc15', s: '#071f17', e: '#ecfdf5' },
  cache:      { o: '#111d05', d: '#4d7c0f', b: '#a3e635', h: '#ecfccb', a: '#38bdf8', s: '#122106', e: '#f7fee7' },
  db:         { o: '#210e04', d: '#c2410c', b: '#fb923c', h: '#fed7aa', a: '#fde047', s: '#261105', e: '#ffedd5' },
  server:     { o: '#061a1c', d: '#0f766e', b: '#14b8a6', h: '#99f6e4', a: '#f97316', s: '#082024', e: '#ccfbf1' },
  external:   { o: '#210817', d: '#be185d', b: '#f472b6', h: '#fbcfe8', a: '#67e8f9', s: '#24091b', e: '#fdf2f8' },
};

const WARN_BASE = { o: '#1f1304', d: '#b45309', b: '#f59e0b', h: '#fde68a', s: '#211505', e: '#fef3c7' };
const CRIT_PAL: PixelPalette = { o: '#28050b', d: '#b8102c', b: '#ff2e4c', h: '#ff9eb0', a: '#fde047', s: '#24060d', e: '#ffe4e9' };
const BROK_PAL: PixelPalette = { o: '#0a0d16', d: '#2e3447', b: '#4a5269', h: '#737d98', a: '#ff1e42', s: '#11060b', e: '#ff1e42' };

export function getNodePalette(kind: NodeKind, tier: StressTier): PixelPalette {
  if (tier === 'broken') return BROK_PAL;
  if (tier === 'critical') return CRIT_PAL;
  if (tier === 'elevated') return { ...WARN_BASE, a: NODE_PALETTES[kind].b };
  return NODE_PALETTES[kind];
}

export function isNodeUp(node: Pick<NodeMetricsSnapshot, 'status'> | undefined): boolean {
  return (
    node !== undefined &&
    node.status !== 'crashed' &&
    node.status !== 'booting' &&
    node.status !== 'draining'
  );
}

export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

/**
 * Single-table honest stress formula from live simulation telemetry:
 * stress = clamp(max(queueFill, (p95 / baselineP95 - 1) / 4, errorRate / 0.2))
 */
export function computeNodeStress(node: NodeMetricsSnapshot, baselineP95Ms: number): number {
  const safeBase = Math.max(1, baselineP95Ms);
  const latencyTerm = Math.max(0, (node.p95Ms / safeBase - 1) / 4);
  const errorTerm = node.errorRate / 0.2;
  return clamp01(Math.max(node.queueFill, latencyTerm, errorTerm));
}

export interface NodeVisualState {
  stress: number;
  tier: StressTier;
  broken: boolean;
  ringColor: string;
  sweatCount: number;
  shakePx: number;
  bubbleText: string;
  palette: PixelPalette;
}

export function getTierColor(tier: StressTier, kind: NodeKind): string {
  if (tier === 'broken') return '#ff1e42';
  if (tier === 'critical') return '#ff2e4c';
  if (tier === 'elevated') return '#f59e0b';
  return NODE_PALETTES[kind].b;
}

export function formatNodeBubble(node: NodeMetricsSnapshot, stress: number, broken: boolean): string {
  if (broken) return 'CRASH 503';
  if (node.status === 'booting') return 'BOOTING';
  if (node.status === 'draining') return 'DRAINING';
  if (node.breakerState === 'OPEN') return 'OPEN 503';
  if (node.breakerState === 'HALF_OPEN') return 'PROBING';
  if (node.kind === 'cache' && node.cacheExpired) return 'TTL EXPIRED';
  if (node.kind === 'cache' && node.cacheTtlRemainingS !== undefined) {
    const waiters = node.cacheCoalescedWaiters ?? 0;
    if (waiters > 0) return `WAIT x${waiters}`;
    return `TTL ${node.cacheTtlRemainingS.toFixed(0)}s`;
  }
  if (node.queueFill >= 0.4) return `queue ${Math.round(node.queueFill * 100)}%`;
  if (node.p95Ms >= 500) return `p95 ${(node.p95Ms / 1000).toFixed(1)}s`;
  if (node.errorRate >= 0.05) return `err ${Math.round(node.errorRate * 100)}%`;
  if (node.kind === 'api' || node.kind === 'db' || node.kind === 'server' || node.kind === 'encryption') {
    return `${node.busy}/${node.workers} busy`;
  }
  if (stress < 0.05) return `${node.p95Ms.toFixed(0)}ms ok`;
  return `${Math.round(node.busyFraction * 100)}% load`;
}

export function computeNodeVisualState(
  node: NodeMetricsSnapshot,
  baselineP95Ms: number,
): NodeVisualState {
  const broken = node.status === 'crashed';
  const stress = broken ? 1 : computeNodeStress(node, baselineP95Ms);
  const tier: StressTier = broken
    ? 'broken'
    : stress >= 0.7
      ? 'critical'
      : stress >= 0.4
        ? 'elevated'
        : 'nominal';

  return {
    stress,
    tier,
    broken,
    ringColor: getTierColor(tier, node.kind),
    sweatCount: broken ? 0 : Math.floor(stress * 5),
    shakePx: !broken && stress > 0.5 ? stress * stress * 3 : 0,
    bubbleText: formatNodeBubble(node, stress, broken),
    palette: getNodePalette(node.kind, tier),
  };
}

export function computeSystemTier(nodes: readonly NodeMetricsSnapshot[], baselineP95Ms: number): StressTier {
  let hasWarn = false;
  let hasCrit = false;
  for (const n of nodes) {
    if (n.status === 'crashed') return 'broken';
    const s = computeNodeStress(n, baselineP95Ms);
    if (s >= 0.7) hasCrit = true;
    else if (s >= 0.4) hasWarn = true;
  }
  if (hasCrit) return 'critical';
  if (hasWarn) return 'elevated';
  return 'nominal';
}
