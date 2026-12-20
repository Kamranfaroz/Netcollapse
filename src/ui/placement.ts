import type { NodeKind } from '../sim';

export interface StagePoint {
  x: number;
  y: number;
}

export interface StageZone {
  id: string;
  label: string;
  x1: number;
  x2: number;
}

export const STAGE_MIN_X = 48;
export const STAGE_MAX_X = 932;
export const STAGE_MIN_Y = 56;
export const STAGE_MAX_Y = 372;
export const MIN_HORIZONTAL_GAP = 54;
export const MIN_NODE_SPACING = 64;

export const STAGE_ZONES: readonly StageZone[] = [
  { id: 'edge', label: '01 EDGE', x1: 48, x2: 375 },
  { id: 'gateway', label: '02 GATEWAY', x1: 375, x2: 515 },
  { id: 'compute', label: '03 COMPUTE', x1: 515, x2: 695 },
  { id: 'data', label: '04 DATA / 3RD PARTY', x1: 695, x2: 932 },
];

export interface PlacementValidation {
  valid: boolean;
  reason?: string;
  suitablePlace?: string;
  suggestedPos: StagePoint;
}

interface RuleCopy {
  reason: string;
  suitablePlace: string;
}

const KIND_RULE_COPY: Record<NodeKind, RuleCopy> = {
  source: {
    reason:
      'Traffic Source is the external client origin — it must stay on the far left ahead of all ingress infrastructure.',
    suitablePlace: 'Zone 01 · Far-Left Origin (left of DNS / WAF / LB)',
  },
  dns: {
    reason:
      'DNS resolves client hostnames at the public edge before traffic reaches WAF, Load Balancer, or API tiers.',
    suitablePlace: 'Zone 01 · Edge Entry (right of Source, left of WAF / LB)',
  },
  waf: {
    reason:
      'WAF filters malicious bot traffic at the perimeter before it consumes Load Balancer or API workers.',
    suitablePlace: 'Zone 01 · Edge Perimeter (between DNS and TLS / LB)',
  },
  encryption: {
    reason:
      'TLS / Encryption terminates secure handshakes at the edge before traffic reaches internal routing or API pools.',
    suitablePlace: 'Zone 01/02 · Edge Crypto (right of WAF, left of LB / API)',
  },
  lb: {
    reason:
      'Load Balancer distributes ingress connections across the API pool — placing it behind API or Data breaks routing.',
    suitablePlace: 'Zone 02 · Ingress Gateway (right of Edge, left of API pool)',
  },
  api: {
    reason:
      'API workers belong in the middle compute tier — receiving balanced traffic and calling Cache, DB, Server, or 3rd-Party APIs downstream.',
    suitablePlace: 'Zone 03 · Compute Tier (between LB and Data / Server)',
  },
  cache: {
    reason:
      'Cache fronts the database to absorb hot-key reads — placing it before API or behind DB defeats read-through caching.',
    suitablePlace: 'Zone 04 · Fast Data Layer (right of API pool, in front of DB)',
  },
  db: {
    reason:
      'The primary database must stay shielded behind API and Cache so it never takes raw public ingress directly.',
    suitablePlace: 'Zone 04 · Persistence (rightmost behind API / Cache)',
  },
  server: {
    reason:
      'Internal backend servers (brokers / registration engines) serve requests from API workers — never exposed at the public edge.',
    suitablePlace: 'Zone 04 · Backend Server (right of API pool)',
  },
  external: {
    reason:
      'External 3rd-party services (Payment API) are outbound dependencies called by API workers — never inline at the public edge.',
    suitablePlace: 'Zone 04 · Outbound 3rd-Party (right of API pool)',
  },
};

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function clampStage(p: StagePoint): StagePoint {
  return {
    x: clamp(p.x, STAGE_MIN_X, STAGE_MAX_X),
    y: clamp(p.y, STAGE_MIN_Y, STAGE_MAX_Y),
  };
}

function computeHorizontalBounds(
  nodeId: string,
  kind: NodeKind,
  allPositions: ReadonlyMap<string, StagePoint>,
  nodeKinds: ReadonlyMap<string, NodeKind>,
): { minX: number; maxX: number } {
  let minX = STAGE_MIN_X;
  let maxX = STAGE_MAX_X;

  const isUpstream = (otherKind: NodeKind): boolean => {
    switch (kind) {
      case 'source':
        return false;
      case 'dns':
        return otherKind === 'source';
      case 'waf':
        return otherKind === 'source' || otherKind === 'dns';
      case 'encryption':
        return otherKind === 'source' || otherKind === 'dns' || otherKind === 'waf';
      case 'lb':
        return (
          otherKind === 'source' ||
          otherKind === 'dns' ||
          otherKind === 'waf' ||
          otherKind === 'encryption'
        );
      case 'api':
        return (
          otherKind === 'source' ||
          otherKind === 'dns' ||
          otherKind === 'waf' ||
          otherKind === 'encryption' ||
          otherKind === 'lb'
        );
      case 'cache':
      case 'server':
      case 'external':
        return (
          otherKind === 'source' ||
          otherKind === 'dns' ||
          otherKind === 'waf' ||
          otherKind === 'encryption' ||
          otherKind === 'lb' ||
          otherKind === 'api'
        );
      case 'db':
        return (
          otherKind === 'source' ||
          otherKind === 'dns' ||
          otherKind === 'waf' ||
          otherKind === 'encryption' ||
          otherKind === 'lb' ||
          otherKind === 'api' ||
          otherKind === 'cache'
        );
    }
  };

  const isDownstream = (otherKind: NodeKind): boolean => {
    switch (kind) {
      case 'source':
        return otherKind !== 'source';
      case 'dns':
        return otherKind !== 'source' && otherKind !== 'dns';
      case 'waf':
        return otherKind !== 'source' && otherKind !== 'dns' && otherKind !== 'waf';
      case 'encryption':
        return (
          otherKind === 'lb' ||
          otherKind === 'api' ||
          otherKind === 'cache' ||
          otherKind === 'db' ||
          otherKind === 'server' ||
          otherKind === 'external'
        );
      case 'lb':
        return (
          otherKind === 'api' ||
          otherKind === 'cache' ||
          otherKind === 'db' ||
          otherKind === 'server' ||
          otherKind === 'external'
        );
      case 'api':
        return (
          otherKind === 'cache' ||
          otherKind === 'db' ||
          otherKind === 'server' ||
          otherKind === 'external'
        );
      case 'cache':
        return otherKind === 'db';
      case 'db':
      case 'server':
      case 'external':
        return false;
    }
  };

  for (const [otherId, pt] of allPositions.entries()) {
    if (otherId === nodeId) continue;
    const otherKind = nodeKinds.get(otherId);
    if (!otherKind) continue;
    if (isUpstream(otherKind)) {
      minX = Math.max(minX, pt.x + MIN_HORIZONTAL_GAP);
    }
    if (isDownstream(otherKind)) {
      maxX = Math.min(maxX, pt.x - MIN_HORIZONTAL_GAP);
    }
  }

  if (kind === 'source') {
    maxX = Math.min(maxX, 185);
  }

  if (minX > maxX) {
    const mid = clamp((minX + maxX) / 2, STAGE_MIN_X, STAGE_MAX_X);
    minX = mid;
    maxX = mid;
  }

  return { minX, maxX };
}

function hasOverlap(
  nodeId: string,
  pt: StagePoint,
  allPositions: ReadonlyMap<string, StagePoint>,
): boolean {
  for (const [otherId, other] of allPositions.entries()) {
    if (otherId === nodeId) continue;
    if (Math.hypot(pt.x - other.x, pt.y - other.y) < MIN_NODE_SPACING) {
      return true;
    }
  }
  return false;
}

const Y_OFFSETS = [0, -76, 76, -148, 148, -220, 220];
const X_OFFSETS = [0, -24, 24];

function findSuggestedPoint(
  nodeId: string,
  anchor: StagePoint,
  minX: number,
  maxX: number,
  allPositions: ReadonlyMap<string, StagePoint>,
): StagePoint {
  const base: StagePoint = {
    x: clamp(anchor.x, minX, maxX),
    y: clamp(anchor.y, STAGE_MIN_Y, STAGE_MAX_Y),
  };

  if (!hasOverlap(nodeId, base, allPositions)) {
    return base;
  }

  let best: StagePoint | null = null;
  let bestDist = Infinity;

  for (const dy of Y_OFFSETS) {
    for (const dx of X_OFFSETS) {
      const candidate: StagePoint = {
        x: clamp(base.x + dx, minX, maxX),
        y: clamp(base.y + dy, STAGE_MIN_Y, STAGE_MAX_Y),
      };
      if (!hasOverlap(nodeId, candidate, allPositions)) {
        const d = Math.hypot(candidate.x - anchor.x, candidate.y - anchor.y);
        if (d < bestDist) {
          bestDist = d;
          best = candidate;
        }
      }
    }
  }

  if (best) return best;

  // Dense vertical fallback sweep across full stage height inside allowed [minX, maxX]
  for (let y = STAGE_MIN_Y; y <= STAGE_MAX_Y; y += 20) {
    for (const x of [base.x, minX, maxX]) {
      const candidate: StagePoint = { x: clamp(x, minX, maxX), y };
      if (!hasOverlap(nodeId, candidate, allPositions)) {
        const d = Math.hypot(candidate.x - anchor.x, candidate.y - anchor.y);
        if (d < bestDist) {
          bestDist = d;
          best = candidate;
        }
      }
    }
  }

  return best ?? base;
}

export function validateNodePlacement(
  nodeId: string,
  kind: NodeKind,
  candidate: StagePoint,
  allPositions: ReadonlyMap<string, StagePoint>,
  nodeKinds: ReadonlyMap<string, NodeKind>,
): PlacementValidation {
  const clamped = clampStage(candidate);
  const { minX, maxX } = computeHorizontalBounds(nodeId, kind, allPositions, nodeKinds);
  const zoneViolation = clamped.x < minX || clamped.x > maxX;
  const overlapViolation = hasOverlap(nodeId, clamped, allPositions);

  if (!zoneViolation && !overlapViolation) {
    return { valid: true, suggestedPos: clamped };
  }

  const copy = KIND_RULE_COPY[kind];
  const suggestedPos = findSuggestedPoint(nodeId, clamped, minX, maxX, allPositions);

  if (zoneViolation) {
    return {
      valid: false,
      reason: copy.reason,
      suitablePlace: copy.suitablePlace,
      suggestedPos,
    };
  }

  return {
    valid: false,
    reason: 'Too close to another node — nodes need clear spacing so routing lines and traffic stay readable.',
    suitablePlace: copy.suitablePlace,
    suggestedPos,
  };
}

export function validateAttackerPlacement(
  attacker: 'stealer' | 'botnet',
  candidate: StagePoint,
  allPositions: ReadonlyMap<string, StagePoint>,
  nodeKinds: ReadonlyMap<string, NodeKind>,
): PlacementValidation {
  const clamped = clampStage(candidate);
  const internalKinds = new Set<NodeKind>(['lb', 'api', 'cache', 'db', 'server', 'external']);
  let earliestInternalX = Infinity;
  for (const [id, pt] of allPositions.entries()) {
    const kind = nodeKinds.get(id);
    if (kind && internalKinds.has(kind)) {
      earliestInternalX = Math.min(earliestInternalX, pt.x);
    }
  }
  const maxX = clamp(
    Number.isFinite(earliestInternalX) ? earliestInternalX - 44 : 360,
    160,
    390,
  );
  const minX = STAGE_MIN_X + 20;

  const isTooClose = (pt: StagePoint): boolean => {
    for (const other of allPositions.values()) {
      if (Math.hypot(pt.x - other.x, pt.y - other.y) < 56) return true;
    }
    return false;
  };

  const zoneViolation = clamped.x > maxX;
  const overlapViolation = isTooClose(clamped);
  if (!zoneViolation && !overlapViolation) {
    return { valid: true, suggestedPos: clamped };
  }

  const suitablePlace = 'Zone 01 · Public Edge (left of LB / APIs, clear of nodes)';
  const reason = zoneViolation
    ? attacker === 'stealer'
      ? 'Password Stealer is an external attacker — he cannot teleport inside your private backend; he must hit the public edge first.'
      : 'Evil Botnet floods from the public internet — it cannot spawn inside your private backend.'
    : 'Too close to an infrastructure node — keep the attacker in open space at the public edge.';

  const src = allPositions.get('source');
  const preferredYs =
    attacker === 'stealer'
      ? [clamp((src?.y ?? 215) + 124, STAGE_MIN_Y, STAGE_MAX_Y), 344, 86, 148, 286]
      : [clamp((src?.y ?? 215) - 122, STAGE_MIN_Y, STAGE_MAX_Y), 84, 344, 144, 288];
  const baseX = clamp(clamped.x, minX, maxX);
  const candidateXs = [baseX, src ? clamp(src.x + 58, minX, maxX) : 140, 110, 180, 240, maxX];

  let suggestedPos: StagePoint = { x: clamp(140, minX, maxX), y: preferredYs[0] ?? 88 };
  outer: for (const py of preferredYs) {
    for (const px of candidateXs) {
      const test: StagePoint = { x: clamp(px, minX, maxX), y: clamp(py, STAGE_MIN_Y, STAGE_MAX_Y) };
      if (!isTooClose(test)) {
        suggestedPos = test;
        break outer;
      }
    }
  }

  return { valid: false, reason, suitablePlace, suggestedPos };
}
