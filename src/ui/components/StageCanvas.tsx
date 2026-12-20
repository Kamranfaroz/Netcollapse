import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { MetricSample, NodeConfig, NodeKind, NodeMetricsSnapshot, VisualPacketEvent } from '../../sim';
import {
  STAGE_MAX_X,
  STAGE_MAX_Y,
  STAGE_MIN_X,
  STAGE_MIN_Y,
  STAGE_ZONES,
  validateAttackerPlacement,
  validateNodePlacement,
  type StagePoint,
} from '../placement';
import { playInvalidPlacementSfx } from '../sfx';
import { computeNodeVisualState, isNodeUp } from '../stress';
import { BotnetCharacter } from './BotnetCharacter';
import { RangeSlider } from './Controls';
import { NodeCharacter } from './NodeCharacter';
import { StealerCharacter } from './StealerCharacter';

type Point = StagePoint;

const DRAG_THRESHOLD_PX = 5;

function clampPoint(p: Point): Point {
  return {
    x: Math.max(STAGE_MIN_X, Math.min(STAGE_MAX_X, p.x)),
    y: Math.max(STAGE_MIN_Y, Math.min(STAGE_MAX_Y, p.y)),
  };
}

function clientToSvgPoint(svg: SVGSVGElement, clientX: number, clientY: number): Point | null {
  const ctm = svg.getScreenCTM();
  if (!ctm) return null;
  const inv = ctm.inverse();
  return {
    x: clientX * inv.a + clientY * inv.c + inv.e,
    y: clientX * inv.b + clientY * inv.d + inv.f,
  };
}

interface EdgeDef {
  id: string;
  from: string;
  to: string;
  a: Point;
  b: Point;
  breakerNodeId?: string;
}

interface ActivePacket {
  el: SVGRectElement;
  a: Point;
  b: Point;
  progress: number;
  speed: number;
  edgeId: string;
}

const MAX_PACKETS_PER_EDGE = 60;
const POOL_SIZE = 240;

function packetColor(evt: VisualPacketEvent): string {
  if (evt.outcome === '429' || evt.outcome === '503' || evt.outcome === 'timeout') return '#ff2e4c';
  if (evt.outcome === 'blocked') return '#c084fc';
  if (evt.isRetry) return '#f59e0b';
  if (evt.malicious) return '#f472b6';
  if (evt.coalesced) return '#38bdf8';
  return '#6ee7a8';
}

export interface StageCanvasProps {
  presetId: string;
  sample: MetricSample;
  baselineP95Ms: number;
  showBubbles: boolean;
  reducedMotion: boolean;
  selectedNodeId: string | null;
  onSelectNode: (nodeId: string | null) => void;
  onSlowNode: (nodeId: string) => void;
  onCrashNode: (nodeId: string) => void;
  onFastNode?: (nodeId: string) => void;
  onFixNode?: (nodeId: string) => void;
  allowControls?: boolean;
  /** Disable dragging in strictly read-only views like website Traffic Replay. */
  allowDragging?: boolean;
  customMode?: boolean;
  getNodeConfig?: (nodeId: string) => NodeConfig | undefined;
  onUpdateNodeConfig?: (
    nodeId: string,
    patch: Partial<Pick<NodeConfig, 'workers' | 'serviceRate' | 'queueCap' | 'timeoutS' | 'failRate'>>,
  ) => void;
  onRemoveNode?: (nodeId: string) => void;
  rateLimiterEnabled: boolean;
  cacheCoalescing: boolean;
  /** Optional live per-node incident trigger callouts rendered above affected nodes. */
  incidentCallouts?: ReadonlyMap<string, { label: string; severity: 'warn' | 'crit' }>;
  /** Optional node spotlighted during Guided Tour (Learn) mode. */
  highlightNodeId?: string | null;
  /** Render the Password Stealer villain when a credential-stuffing wave is live. */
  credStuffingActive?: boolean;
  /** Optional target node ID selected for the active Password Stealer wave. */
  stealerTargetId?: string | null;
  /** Render the Evil Botnet drone when a DDoS flood is live. */
  ddosActive?: boolean;
  /** Whether WAF defence is currently active (determines if Stealer / Botnet are blocked). */
  wafEnabled?: boolean;
  /** Optional read-only extra SVG characters injected inside the stage (e.g. CDN / Redirect in Replay). */
  extraLayer?: React.ReactNode;
  /** Mutable packet queue drained smoothly by the stage's rAF loop. */
  pendingPacketsRef: React.MutableRefObject<VisualPacketEvent[]>;
  isPlaying: boolean;
}

export function StageCanvas({
  presetId,
  sample,
  baselineP95Ms,
  showBubbles,
  reducedMotion,
  selectedNodeId,
  onSelectNode,
  onSlowNode,
  onCrashNode,
  onFastNode,
  onFixNode,
  allowControls = true,
  allowDragging = true,
  customMode = false,
  getNodeConfig,
  onUpdateNodeConfig,
  onRemoveNode,
  rateLimiterEnabled,
  cacheCoalescing,
  incidentCallouts,
  highlightNodeId = null,
  credStuffingActive = false,
  stealerTargetId = null,
  ddosActive = false,
  wafEnabled = false,
  extraLayer,
  pendingPacketsRef,
  isPlaying,
}: StageCanvasProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [customPositions, setCustomPositions] = useState<Record<string, Point>>({});
  const [isDraggingNode, setIsDraggingNode] = useState(false);
  const [invalidNodeId, setInvalidNodeId] = useState<string | null>(null);
  const [rejectedNodeId, setRejectedNodeId] = useState<string | null>(null);
  const [rattleState, setRattleState] = useState<{ id: string | null; nonce: number }>({
    id: null,
    nonce: 0,
  });
  const [placementToast, setPlacementToast] = useState<{
    nodeLabel: string;
    reason: string;
    suitablePlace: string;
  } | null>(null);

  const dragStateRef = useRef<{
    nodeId: string;
    startClientX: number;
    startClientY: number;
    origin: Point;
    offsetX: number;
    offsetY: number;
    moved: boolean;
    lastPos: Point;
  } | null>(null);
  const suppressClickRef = useRef(false);
  const glideRafRef = useRef<number | null>(null);
  const glideNodeIdRef = useRef<string | null>(null);
  const rejectTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  // Clear manual layout and transient placement alerts whenever the user switches mode/preset.
  useEffect(() => {
    setCustomPositions({});
    setInvalidNodeId(null);
    setRejectedNodeId(null);
    setPlacementToast(null);
    if (glideRafRef.current !== null) {
      window.cancelAnimationFrame(glideRafRef.current);
      glideRafRef.current = null;
      glideNodeIdRef.current = null;
    }
  }, [presetId]);

  useEffect(() => {
    return () => {
      if (glideRafRef.current !== null) window.cancelAnimationFrame(glideRafRef.current);
      if (rejectTimerRef.current !== null) window.clearTimeout(rejectTimerRef.current);
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  const nodeMap = useMemo(() => {
    const m = new Map<string, NodeMetricsSnapshot>();
    for (const n of sample.nodes) m.set(n.id, n);
    return m;
  }, [sample.nodes]);

  const nodeKinds = useMemo(() => {
    const m = new Map<string, NodeKind>();
    m.set('source', 'source');
    for (const n of sample.nodes) m.set(n.id, n.kind);
    return m;
  }, [sample.nodes]);
  const nodeKindsRef = useRef(nodeKinds);
  nodeKindsRef.current = nodeKinds;

  const apiNodes = useMemo(
    () => sample.nodes.filter((n) => n.kind === 'api'),
    [sample.nodes],
  );

  // Compute clean schematic positions for any preset and dynamic API pool count,
  // overlaid with any user-dragged customPositions.
  const layout = useMemo(() => {
    const pos = new Map<string, Point>();
    pos.set('source', { x: 76, y: 215 });

    const hasDns = nodeMap.has('dns');
    const hasWaf = nodeMap.has('waf');
    const hasTls = nodeMap.has('tls');
    const hasLb = nodeMap.has('lb');
    const hasCache = nodeMap.has('cache');
    const hasDb = nodeMap.has('db');
    const hasSrv = nodeMap.has('server');
    const hasExt = nodeMap.has('external');

    const fullEdgeRow =
      presetId === 'ecommerce-checkout' ||
      presetId === 'messaging-app' ||
      presetId === 'university-portal' ||
      presetId === 'custom-architect';

    if (fullEdgeRow) {
      if (hasDns && hasWaf && hasTls) {
        pos.set('dns', { x: 162, y: 215 });
        pos.set('waf', { x: 256, y: 215 });
        pos.set('tls', { x: 350, y: 215 });
      } else if (hasWaf && hasTls) {
        pos.set('waf', { x: 214, y: 215 });
        pos.set('tls', { x: 326, y: 215 });
      } else {
        if (hasDns) pos.set('dns', { x: 205, y: 215 });
        if (hasWaf) pos.set('waf', { x: 310, y: 215 });
        if (hasTls) pos.set('tls', { x: 365, y: 215 });
      }
      if (hasLb) pos.set('lb', { x: 458, y: 215 });
    } else if (hasLb) {
      pos.set('lb', { x: 270, y: 215 });
    }

    const apiX = fullEdgeRow ? 598 : 495;
    const count = Math.max(1, apiNodes.length);
    const span = count === 1 ? 0 : Math.min(250, (count - 1) * 124);
    const topY = 215 - span / 2;
    apiNodes.forEach((n, idx) => {
      pos.set(n.id, { x: apiX, y: topY + (count === 1 ? 0 : (span / (count - 1)) * idx) });
    });

    if (hasCache && hasDb && (hasExt || hasSrv)) {
      pos.set('cache', { x: 752, y: 120 });
      pos.set('db', { x: 896, y: 120 });
      if (hasSrv && hasExt) {
        pos.set('server', { x: 752, y: 315 });
        pos.set('external', { x: 896, y: 315 });
      } else if (hasSrv) {
        pos.set('server', { x: 824, y: 315 });
      } else {
        pos.set('external', { x: 824, y: 315 });
      }
    } else if (hasCache && hasDb) {
      pos.set('cache', { x: 720, y: 215 });
      pos.set('db', { x: 882, y: 215 });
    } else if (hasCache && !hasDb) {
      pos.set('cache', { x: 775, y: hasExt || hasSrv ? 140 : 215 });
    } else if (!hasCache && hasDb) {
      pos.set('db', { x: 810, y: hasExt || hasSrv ? 140 : 215 });
    }
    if (hasSrv && !(hasCache && hasDb)) {
      pos.set('server', { x: 790, y: hasCache || hasDb ? 295 : 215 });
    }
    if (hasExt && !(hasCache && hasDb)) {
      pos.set('external', { x: 865, y: hasCache || hasDb || hasSrv ? 315 : 215 });
    }

    // Apply user-dragged overrides so pipes, packets, and defence gates follow live.
    for (const [id, pt] of Object.entries(customPositions)) {
      if (pos.has(id)) {
        pos.set(id, pt);
      }
    }

    const edges: EdgeDef[] = [];
    const link = (from: string, to: string, breakerNodeId?: string) => {
      const a = pos.get(from);
      const b = pos.get(to);
      if (!a || !b) return;
      edges.push({ id: `${from}->${to}`, from, to, a, b, ...(breakerNodeId ? { breakerNodeId } : {}) });
    };

    const edgeChain: string[] = ['source'];
    if (hasDns) edgeChain.push('dns');
    if (hasWaf) edgeChain.push('waf');
    if (hasTls) edgeChain.push('tls');
    if (hasLb) edgeChain.push('lb');
    for (let i = 0; i < edgeChain.length - 1; i += 1) {
      link(edgeChain[i]!, edgeChain[i + 1]!);
    }

    const apiUpstream = edgeChain[edgeChain.length - 1] ?? 'source';
    for (const api of apiNodes) {
      link(apiUpstream, api.id);
      if (hasCache) link(api.id, 'cache');
      else if (hasDb) link(api.id, 'db', 'db');
      if (hasSrv) link(api.id, 'server', 'server');
      if (hasExt) link(api.id, 'external', 'external');
    }
    if (hasCache && hasDb) link('cache', 'db', 'db');

    return { pos, edges };
  }, [presetId, nodeMap, apiNodes, customPositions]);

  const startNodeDrag = useCallback(
    (nodeId: string, e: React.PointerEvent<SVGElement>, originOverride?: Point) => {
      if (!allowDragging || e.button !== 0) return;
      const svg = svgRef.current;
      const origin = originOverride ?? layout.pos.get(nodeId);
      if (!svg || !origin) return;
      const pt = clientToSvgPoint(svg, e.clientX, e.clientY);
      if (!pt) return;

      if (glideRafRef.current !== null && glideNodeIdRef.current === nodeId) {
        window.cancelAnimationFrame(glideRafRef.current);
        glideRafRef.current = null;
        glideNodeIdRef.current = null;
      }
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
      }

      suppressClickRef.current = false;
      dragStateRef.current = {
        nodeId,
        startClientX: e.clientX,
        startClientY: e.clientY,
        origin,
        offsetX: origin.x - pt.x,
        offsetY: origin.y - pt.y,
        moved: false,
        lastPos: origin,
      };
    },
    [allowDragging, layout.pos],
  );

  // Ref-pooled SVG packet animation (ZERO 60Hz React setState).
  const poolRefs = useRef<(SVGRectElement | null)[]>([]);
  const activePacketsRef = useRef<ActivePacket[]>([]);
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const reducedRef = useRef(reducedMotion);
  reducedRef.current = reducedMotion;
  const playingRef = useRef(isPlaying);
  playingRef.current = isPlaying;
  const nodeMapRef = useRef(nodeMap);
  nodeMapRef.current = nodeMap;

  const glideNodeTo = useCallback((nodeId: string, from: Point, to: Point) => {
    if (glideRafRef.current !== null) {
      window.cancelAnimationFrame(glideRafRef.current);
      glideRafRef.current = null;
    }
    if (reducedRef.current) {
      setCustomPositions((prev) => ({ ...prev, [nodeId]: to }));
      glideNodeIdRef.current = null;
      return;
    }
    glideNodeIdRef.current = nodeId;
    const startTs = performance.now();
    const durationMs = 260;

    const step = (ts: number) => {
      const t = Math.min(1, Math.max(0, (ts - startTs) / durationMs));
      const eased = 1 - Math.pow(1 - t, 3);
      const next: Point = {
        x: from.x + (to.x - from.x) * eased,
        y: from.y + (to.y - from.y) * eased,
      };
      setCustomPositions((prev) => ({ ...prev, [nodeId]: next }));
      if (t < 1) {
        glideRafRef.current = window.requestAnimationFrame(step);
      } else {
        glideRafRef.current = null;
        glideNodeIdRef.current = null;
      }
    };
    glideRafRef.current = window.requestAnimationFrame(step);
  }, []);

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const ds = dragStateRef.current;
      const svg = svgRef.current;
      if (!ds || !svg) return;
      const dx = e.clientX - ds.startClientX;
      const dy = e.clientY - ds.startClientY;
      if (!ds.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
      if (!ds.moved) {
        ds.moved = true;
        suppressClickRef.current = true;
        setIsDraggingNode(true);
        setPlacementToast(null);
      }
      const pt = clientToSvgPoint(svg, e.clientX, e.clientY);
      if (!pt) return;
      const clamped = clampPoint({ x: pt.x + ds.offsetX, y: pt.y + ds.offsetY });
      ds.lastPos = clamped;
      setCustomPositions((prev) => ({ ...prev, [ds.nodeId]: clamped }));

      if (ds.nodeId === 'stealer' || ds.nodeId === 'botnet') {
        const check = validateAttackerPlacement(
          ds.nodeId,
          clamped,
          layoutRef.current.pos,
          nodeKindsRef.current,
        );
        setInvalidNodeId(check.valid ? null : ds.nodeId);
      } else {
        const kind = nodeKindsRef.current.get(ds.nodeId);
        if (kind) {
          const check = validateNodePlacement(
            ds.nodeId,
            kind,
            clamped,
            layoutRef.current.pos,
            nodeKindsRef.current,
          );
          setInvalidNodeId(check.valid ? null : ds.nodeId);
        }
      }
    };

    const onUp = () => {
      const ds = dragStateRef.current;
      if (!ds) return;
      const didMove = ds.moved;
      const nodeId = ds.nodeId;
      const dropPos = ds.lastPos;
      dragStateRef.current = null;
      if (!didMove) return;

      setIsDraggingNode(false);
      const isAttacker = nodeId === 'stealer' || nodeId === 'botnet';
      const kind = isAttacker ? undefined : nodeKindsRef.current.get(nodeId);
      const check = isAttacker
        ? validateAttackerPlacement(nodeId, dropPos, layoutRef.current.pos, nodeKindsRef.current)
        : kind
          ? validateNodePlacement(nodeId, kind, dropPos, layoutRef.current.pos, nodeKindsRef.current)
          : null;

      if (check) {
        if (!check.valid) {
          playInvalidPlacementSfx();
          setRattleState((prev) => ({ id: nodeId, nonce: prev.nonce + 1 }));
          setRejectedNodeId(nodeId);
          setInvalidNodeId(null);
          if (rejectTimerRef.current !== null) window.clearTimeout(rejectTimerRef.current);
          rejectTimerRef.current = window.setTimeout(() => {
            setRejectedNodeId((cur) => (cur === nodeId ? null : cur));
          }, 650);

          glideNodeTo(nodeId, dropPos, check.suggestedPos);

          const label =
            nodeId === 'stealer'
              ? 'PASSWORD STEALER'
              : nodeId === 'botnet'
                ? 'EVIL BOTNET'
                : nodeId === 'source'
                  ? 'SOURCE'
                  : (nodeMapRef.current.get(nodeId)?.label ?? nodeId).toUpperCase();
          setPlacementToast({
            nodeLabel: label,
            reason: check.reason ?? 'Invalid placement for this tier.',
            suitablePlace: check.suitablePlace ?? 'Keep left-to-right traffic flow.',
          });
          if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
          toastTimerRef.current = window.setTimeout(() => {
            setPlacementToast(null);
          }, 6000);
        } else {
          setInvalidNodeId(null);
          setPlacementToast(null);
        }
      } else {
        setInvalidNodeId(null);
      }

      window.setTimeout(() => {
        suppressClickRef.current = false;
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
  }, [glideNodeTo]);

  useEffect(() => {
    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.08, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;

      const active = activePacketsRef.current;

      // Spawn pending packets into free pool slots (capped per edge)
      const pending = pendingPacketsRef.current;
      if (pending.length > 0 && !reducedRef.current) {
        pendingPacketsRef.current = [];
        const edgeCounts = new Map<string, number>();
        for (const p of active) {
          edgeCounts.set(p.edgeId, (edgeCounts.get(p.edgeId) ?? 0) + 1);
        }

        const used = new Set(active.map((p) => p.el));
        for (const evt of pending) {
          if (active.length >= POOL_SIZE) break;
          const a = layoutRef.current.pos.get(evt.fromNodeId);
          const b = layoutRef.current.pos.get(evt.toNodeId);
          if (!a || !b) continue;
          const edgeId = `${evt.fromNodeId}->${evt.toNodeId}`;
          const count = edgeCounts.get(edgeId) ?? 0;
          if (count >= MAX_PACKETS_PER_EDGE) continue;
          edgeCounts.set(edgeId, count + 1);

          const slot = poolRefs.current.find((el) => el !== null && !used.has(el));
          if (!slot) break;
          used.add(slot);
          slot.setAttribute('fill', packetColor(evt));
          slot.setAttribute('opacity', '1');
          active.push({
            el: slot,
            a,
            b,
            progress: 0,
            speed: evt.outcome === 'inflight' ? 1.8 : 2.3,
            edgeId,
          });
        }
      } else if (reducedRef.current && pending.length > 0) {
        pendingPacketsRef.current = [];
      }

      // Advance active packets directly via DOM transform
      if (playingRef.current || active.length > 0) {
        for (let i = active.length - 1; i >= 0; i -= 1) {
          const p = active[i]!;
          p.progress += dt * (playingRef.current ? p.speed : 0);
          if (p.progress >= 1 || reducedRef.current) {
            p.el.setAttribute('opacity', '0');
            active.splice(i, 1);
            continue;
          }
          const px = p.a.x + (p.b.x - p.a.x) * p.progress - 3;
          const py = p.a.y + (p.b.y - p.a.y) * p.progress - 3;
          p.el.setAttribute('transform', `translate(${px.toFixed(1)}, ${py.toFixed(1)})`);
        }
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [pendingPacketsRef]);

  const selectedNode = selectedNodeId ? nodeMap.get(selectedNodeId) : undefined;
  const selectedVisual = selectedNode ? computeNodeVisualState(selectedNode, baselineP95Ms) : undefined;
  const selectedConfig = selectedNode && getNodeConfig ? getNodeConfig(selectedNode.id) : undefined;
  const hasCustomPositions = Object.keys(customPositions).length > 0;
  const canRemoveSelected =
    customMode &&
    selectedNode !== undefined &&
    (selectedNode.kind !== 'api' || apiNodes.length > 1);

  const dbNode = nodeMap.get('db');
  const srvNode = nodeMap.get('server');
  const extNode = nodeMap.get('external');
  const cacheNode = nodeMap.get('cache');

  // Token bucket position sits right before LB
  const lbPos = layout.pos.get('lb');
  const bucketPos = lbPos ? { x: lbPos.x - 66, y: lbPos.y } : null;

  const totalArr = Math.max(1, sample.arrivalsTotal);
  const legitShare =
    sample.arrivalsTotal > 0 ? sample.legitArrivalsTotal / totalArr : 1;
  // Source represents innocent users only; keep DDoS/Stealer load off Source's stress meter.
  const sourceStress = Math.min(1, (sample.rps * legitShare) / 220);
  const retryPct =
    sample.arrivalsTotal > 0
      ? Math.round((Math.max(0, sample.totalAttempts - sample.arrivalsTotal) / totalArr) * 100)
      : 0;
  const sourceOriginTag = retryPct >= 20 ? `RTY +${retryPct}%` : '';
  const sourceBubble = sourceOriginTag
    ? `${(sample.rps * legitShare).toFixed(0)}r · ${sourceOriginTag}`
    : `${(sample.rps * legitShare).toFixed(0)} rps`;

  const displayCallouts = useMemo(() => {
    const map = new Map<string, { label: string; severity: 'warn' | 'crit' }>(incidentCallouts);
    if (sourceOriginTag && !map.has('source')) {
      map.set('source', {
        label: sourceOriginTag,
        severity: retryPct >= 40 ? 'crit' : 'warn',
      });
    }
    return map;
  }, [incidentCallouts, sourceOriginTag, retryPct]);

  // Close inspector on Escape key for clean keyboard UX.
  useEffect(() => {
    if (!selectedNodeId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onSelectNode(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedNodeId, onSelectNode]);

  return (
    <div
      className="stage-container"
      onClick={(e) => {
        if (suppressClickRef.current) return;
        if (!selectedNodeId) return;
        const target = e.target as Element | null;
        if (target?.closest('.inspector') || target?.closest('.hit-body') || target?.closest('.placement-toast')) return;
        onSelectNode(null);
      }}
    >
      <svg
        ref={svgRef}
        className={`stage-svg ${isDraggingNode ? 'is-dragging' : ''}`}
        viewBox="0 0 980 430"
        preserveAspectRatio="xMidYMid meet"
        aria-label="Distributed architecture simulation graph"
      >
        {/* Subtle architectural tier zone rails visible in Custom mode or during drags */}
        {(customMode || isDraggingNode) && (
          <g pointerEvents="none">
            {STAGE_ZONES.map((zone, idx) => (
              <g key={zone.id}>
                {idx > 0 && (
                  <line className="zone-rail" x1={zone.x1} y1={24} x2={zone.x1} y2={410} />
                )}
                <text
                  className="zone-label"
                  x={(zone.x1 + zone.x2) / 2}
                  y={20}
                  textAnchor="middle"
                >
                  {zone.label}
                </text>
              </g>
            ))}
          </g>
        )}

        {/* Subtle External 3rd-party dashed boundary frame */}
        {layout.pos.get('external') && (
          <g pointerEvents="none">
            <rect
              x={layout.pos.get('external')!.x - 68}
              y={layout.pos.get('external')!.y - 56}
              width={136}
              height={138}
              fill="none"
              stroke="#2c3242"
              strokeWidth={1.2}
              strokeDasharray="5 5"
            />
            <text
              x={layout.pos.get('external')!.x}
              y={layout.pos.get('external')!.y - 62}
              textAnchor="middle"
              fill="#7d86a6"
              fontFamily="ui-monospace, Consolas, monospace"
              fontSize={9}
              letterSpacing="0.12em"
            >
              3RD PARTY
            </text>
          </g>
        )}

        {/* Base pipes + animated flow lines */}
        {layout.edges.map((edge) => {
          const breakerOpen =
            edge.breakerNodeId !== undefined &&
            nodeMap.get(edge.breakerNodeId)?.breakerState === 'OPEN';
          const flaggedId = invalidNodeId ?? rejectedNodeId;
          const isInvalidEdge =
            flaggedId !== null && (edge.from === flaggedId || edge.to === flaggedId);
          const targetCallout = incidentCallouts?.get(edge.to);
          const incidentCls =
            !isInvalidEdge && !breakerOpen && targetCallout
              ? targetCallout.severity === 'crit'
                ? 'incident-crit'
                : 'incident-warn'
              : '';
          const d = `M${edge.a.x},${edge.a.y} L${edge.b.x},${edge.b.y}`;
          return (
            <g key={edge.id}>
              <path className={`edge-pipe ${isInvalidEdge ? 'invalid' : ''}`} d={d} />
              <path
                className={`edge-flow ${breakerOpen ? 'tripped' : ''} ${isInvalidEdge ? 'invalid' : ''} ${incidentCls}`}
                d={d}
              />
            </g>
          );
        })}

        {/* Pooled 60fps Pixel Packets */}
        <g pointerEvents="none">
          {Array.from({ length: POOL_SIZE }).map((_, i) => (
            <rect
              key={i}
              ref={(el) => {
                poolRefs.current[i] = el;
              }}
              width={6}
              height={6}
              opacity={0}
            />
          ))}
        </g>

        {/* Diegetic Edge Prop: Token Bucket Reservoir */}
        {rateLimiterEnabled && bucketPos && (
          <g transform={`translate(${bucketPos.x - 12}, ${bucketPos.y - 24})`}>
            <rect x={0} y={0} width={24} height={48} fill="#0d0f14" stroke="#3b63d9" strokeWidth={1.5} />
            <rect
              x={2}
              y={46 - Math.round((sample.rateLimiterFill ?? 0) * 44)}
              width={20}
              height={Math.round((sample.rateLimiterFill ?? 0) * 44)}
              fill={(sample.rateLimiterFill ?? 1) < 0.25 ? '#ff2e4c' : 'rgba(51,84,255,0.65)'}
            />
            <text
              x={12}
              y={-5}
              textAnchor="middle"
              fill="#9aaeff"
              fontFamily="ui-monospace, Consolas, monospace"
              fontSize={8.5}
            >
              RL
            </text>
          </g>
        )}

        {/* Diegetic Edge Prop: Circuit Breaker Gates */}
        {dbNode?.breakerState && layout.pos.get('db') && (
          <BreakerGate
            x={layout.pos.get('db')!.x - 68}
            y={layout.pos.get('db')!.y}
            state={dbNode.breakerState}
            remainingS={dbNode.breakerOpenRemainingS ?? 0}
          />
        )}
        {srvNode?.breakerState && layout.pos.get('server') && (
          <BreakerGate
            x={layout.pos.get('server')!.x - 78}
            y={layout.pos.get('server')!.y}
            state={srvNode.breakerState}
            remainingS={srvNode.breakerOpenRemainingS ?? 0}
          />
        )}
        {extNode?.breakerState && layout.pos.get('external') && (
          <BreakerGate
            x={layout.pos.get('external')!.x - 84}
            y={layout.pos.get('external')!.y}
            state={extNode.breakerState}
            remainingS={extNode.breakerOpenRemainingS ?? 0}
          />
        )}

        {/* Cache Coalescing Latch Badge (only while Cache is alive) */}
        {cacheCoalescing && isNodeUp(cacheNode) && layout.pos.get('cache') && !incidentCallouts?.has('cache') && (
          <g transform={`translate(${layout.pos.get('cache')!.x - 32}, ${layout.pos.get('cache')!.y - 54})`}>
            <rect x={0} y={0} width={64} height={14} fill="#1a1e29" stroke="#8fa6ec" strokeWidth={1} />
            <text
              x={32}
              y={10}
              textAnchor="middle"
              fill="#a5f3fc"
              fontFamily="ui-monospace, Consolas, monospace"
              fontSize={8}
              letterSpacing="0.08em"
            >
              COALESCE ON
            </text>
          </g>
        )}

        {/* Compact Part-wise Incident Trigger / Effect Callouts */}
        {Array.from(displayCallouts.entries()).map(([nodeId, callout]) => {
            const p = layout.pos.get(nodeId);
            if (!p) return null;
            const w = Math.max(44, Math.min(76, callout.label.length * 5.6 + 10));
            const color = callout.severity === 'crit' ? '#e04f5f' : '#d49a3a';
            const textColor = callout.severity === 'crit' ? '#ffc5cc' : '#f6d38b';
            return (
              <g
                key={`callout-${nodeId}`}
                transform={`translate(${p.x - w / 2}, ${p.y - 48})`}
                pointerEvents="none"
              >
                <rect
                  x={0}
                  y={0}
                  width={w}
                  height={14}
                  fill="rgba(19,22,30,0.96)"
                  stroke={color}
                  strokeWidth={1}
                />
                <text
                  x={w / 2}
                  y={9.8}
                  textAnchor="middle"
                  fill={textColor}
                  fontFamily="ui-monospace, Consolas, monospace"
                  fontSize={7.6}
                  fontWeight={700}
                  letterSpacing="0.05em"
                >
                  {callout.label}
                </text>
              </g>
            );
          })}

        {/* Guided Tour Spotlight Ring */}
        {highlightNodeId && layout.pos.get(highlightNodeId) && (
          <g
            transform={`translate(${layout.pos.get(highlightNodeId)!.x}, ${layout.pos.get(highlightNodeId)!.y})`}
            pointerEvents="none"
          >
            <rect
              className="teach-spotlight"
              x={-48}
              y={-44}
              width={96}
              height={96}
              fill="rgba(76, 195, 138, 0.06)"
              stroke="#4cc38a"
              strokeWidth={1.6}
              strokeDasharray="6 4"
            />
          </g>
        )}

        {/* Source Emitter Mascot */}
        <NodeCharacter
          x={layout.pos.get('source')!.x}
          y={layout.pos.get('source')!.y}
          scale={2.9}
          kind="source"
          label="Source"
          baselineP95Ms={baselineP95Ms}
          showBubbles={showBubbles}
          reducedMotion={reducedMotion}
          syntheticStress={sourceStress}
          syntheticBubble={sourceBubble}
          draggable={allowDragging}
          onBodyPointerDown={allowDragging ? (e) => startNodeDrag('source', e) : undefined}
          rattleNonce={rattleState.id === 'source' ? rattleState.nonce : 0}
          isInvalidPlacement={invalidNodeId === 'source' || rejectedNodeId === 'source'}
        />

        {/* All Live Simulation Nodes */}
        {sample.nodes.map((node) => {
          const p = layout.pos.get(node.id);
          if (!p) return null;
          const nodeScale = node.kind === 'api' && apiNodes.length >= 4 ? 2.4 : 2.9;
          return (
            <NodeCharacter
              key={node.id}
              x={p.x}
              y={p.y}
              scale={nodeScale}
              kind={node.kind}
              label={node.label}
              node={node}
              baselineP95Ms={baselineP95Ms}
              showBubbles={showBubbles}
              reducedMotion={reducedMotion}
              selected={selectedNodeId === node.id}
              draggable={allowDragging}
              onBodyPointerDown={allowDragging ? (e) => startNodeDrag(node.id, e) : undefined}
              rattleNonce={rattleState.id === node.id ? rattleState.nonce : 0}
              isInvalidPlacement={invalidNodeId === node.id || rejectedNodeId === node.id}
              onSelect={(id) => {
                if (suppressClickRef.current) return;
                onSelectNode(selectedNodeId === id ? null : id);
              }}
            />
          );
        })}

        {/* Evil Botnet drone sprite during DDoS flood waves */}
        {ddosActive && (() => {
          const sourcePos = layout.pos.get('source');
          if (!sourcePos) return null;
          const wafPos = layout.pos.get('waf');
          const dnsPos = layout.pos.get('dns');
          const wafUp = isNodeUp(nodeMap.get('waf'));
          const blocked = Boolean(wafEnabled && wafPos && wafUp);
          const wafDown = Boolean(wafEnabled && wafPos && !wafUp);
          const fallbackNode =
            sample.nodes.find((n) => n.id === 'lb') ??
            sample.nodes.find((n) => n.kind === 'api') ??
            sample.nodes[0];
          const fallbackPos = fallbackNode ? layout.pos.get(fallbackNode.id) : undefined;
          const targetPos = blocked && wafPos
            ? wafPos
            : wafDown
              ? (fallbackPos ?? dnsPos ?? wafPos)
              : (dnsPos ?? wafPos ?? fallbackPos);
          if (!targetPos) return null;
          const targetLabel = blocked && wafPos
            ? 'WAF'
            : wafDown
              ? (fallbackNode?.label ?? 'API')
              : dnsPos
                ? 'DNS'
                : wafPos
                  ? 'WAF'
                  : (fallbackNode?.label ?? 'API');
          const bx = Math.max(78, Math.min(280, (sourcePos.x + (dnsPos?.x ?? wafPos?.x ?? sourcePos.x + 110)) * 0.5));
          const by = sourcePos.y < 170 ? Math.min(350, sourcePos.y + 124) : Math.max(76, sourcePos.y - 122);
          const botnetPos = customPositions.botnet ?? { x: bx, y: by };
          return (
            <BotnetCharacter
              x={botnetPos.x}
              y={botnetPos.y}
              targetX={targetPos.x}
              targetY={targetPos.y}
              targetLabel={targetLabel}
              blocked={blocked}
              wafDown={wafDown}
              showBubbles={showBubbles}
              reducedMotion={reducedMotion}
              draggable={allowDragging}
              onBodyPointerDown={allowDragging ? (e) => startNodeDrag('botnet', e, botnetPos) : undefined}
              onBodyClick={() => !suppressClickRef.current}
              rattleNonce={rattleState.id === 'botnet' ? rattleState.nonce : 0}
              isInvalidPlacement={invalidNodeId === 'botnet' || rejectedNodeId === 'botnet'}
            />
          );
        })()}

        {/* Password Stealer villain sprite during credential-stuffing waves */}
        {credStuffingActive && (() => {
          const sourcePos = layout.pos.get('source');
          if (!sourcePos) return null;
          const wafPos = layout.pos.get('waf');
          const tlsPos = layout.pos.get('tls');
          const wafUp = isNodeUp(nodeMap.get('waf'));
          const tlsUp = isNodeUp(nodeMap.get('tls'));
          const explicitNode = stealerTargetId ? nodeMap.get(stealerTargetId) : undefined;
          const explicitTargetPos =
            stealerTargetId && isNodeUp(explicitNode) ? layout.pos.get(stealerTargetId) : undefined;
          const wafBlocked = Boolean(wafEnabled && wafPos && wafUp);
          const tlsShielded = Boolean(!wafBlocked && tlsPos && tlsUp);
          const wafDown = Boolean(wafEnabled && wafPos && !wafUp);
          const tlsDown = Boolean(tlsPos && !tlsUp);
          const defenseState = wafBlocked
            ? 'waf-blocked'
            : tlsShielded
              ? 'tls-shielded'
              : 'unprotected';
          const fallbackNode =
            sample.nodes.find((n) => n.id === 'lb' && isNodeUp(n)) ??
            sample.nodes.find((n) => n.kind === 'api' && isNodeUp(n)) ??
            sample.nodes.find((n) => n.kind === 'api') ??
            sample.nodes[0];
          const fallbackPos = fallbackNode ? layout.pos.get(fallbackNode.id) : undefined;
          const targetPos = wafBlocked && wafPos
            ? wafPos
            : tlsShielded && tlsPos
              ? tlsPos
              : explicitTargetPos ?? fallbackPos ?? (wafUp ? wafPos : undefined) ?? tlsPos;
          if (!targetPos) return null;
          const targetLabel = wafBlocked && wafPos
            ? 'WAF'
            : tlsShielded && tlsPos
              ? (nodeMap.get('tls')?.label ?? 'TLS')
              : explicitTargetPos && explicitNode
                ? explicitNode.label
                : (fallbackNode?.label ?? 'API');
          const sx = Math.max(78, Math.min(280, (sourcePos.x + (wafPos?.x ?? sourcePos.x + 110)) * 0.5));
          const sy = sourcePos.y > 260 ? Math.max(76, sourcePos.y - 120) : Math.min(350, sourcePos.y + 124);
          const stealerPos = customPositions.stealer ?? { x: sx, y: sy };
          return (
            <StealerCharacter
              x={stealerPos.x}
              y={stealerPos.y}
              targetX={targetPos.x}
              targetY={targetPos.y}
              targetLabel={targetLabel}
              defenseState={defenseState}
              tlsDown={tlsDown}
              wafDown={wafDown}
              showBubbles={showBubbles}
              reducedMotion={reducedMotion}
              draggable={allowDragging}
              onBodyPointerDown={allowDragging ? (e) => startNodeDrag('stealer', e, stealerPos) : undefined}
              onBodyClick={() => !suppressClickRef.current}
              rattleNonce={rattleState.id === 'stealer' ? rattleState.nonce : 0}
              isInvalidPlacement={invalidNodeId === 'stealer' || rejectedNodeId === 'stealer'}
            />
          );
        })()}

        {extraLayer}
      </svg>

      {hasCustomPositions && (
        <button
          type="button"
          className="sys-btn stage-reset-btn"
          onClick={() => setCustomPositions({})}
          title="Restore default schematic node layout"
        >
          [ RESET LAYOUT ]
        </button>
      )}

      {placementToast && (
        <div className="placement-toast" role="alert" aria-live="polite">
          <div className="placement-toast-head">
            <span>INVALID PLACEMENT · {placementToast.nodeLabel}</span>
            <button
              type="button"
              className="sys-btn"
              style={{ height: 20, padding: '0 6px', fontSize: 10 }}
              aria-label="Dismiss placement notice"
              onClick={() => {
                if (toastTimerRef.current !== null) {
                  window.clearTimeout(toastTimerRef.current);
                  toastTimerRef.current = null;
                }
                setPlacementToast(null);
              }}
            >
              ×
            </button>
          </div>
          <div>{placementToast.reason}</div>
          <div className="placement-toast-fit">
            SUITABLE PLACE: {placementToast.suitablePlace}
          </div>
        </div>
      )}

      {/* Node Inspector Popover */}
      {selectedNode && selectedVisual && (
        <aside className="inspector" aria-label={`${selectedNode.label} inspector`}>
          <div className="panel-row">
            <strong style={{ color: selectedVisual.ringColor, letterSpacing: '0.08em' }}>
              {selectedNode.label.toUpperCase()} · {selectedVisual.tier.toUpperCase()}
            </strong>
            <button
              className="sys-btn"
              type="button"
              style={{ height: 22, padding: '0 6px' }}
              onClick={() => onSelectNode(null)}
            >
              ×
            </button>
          </div>
          <dl className="tabular">
            <dt>STATUS</dt><dd>{selectedNode.status.toUpperCase()}</dd>
            <dt>WORKERS</dt><dd>{selectedNode.busy} / {selectedNode.workers}</dd>
            <dt>QUEUE</dt><dd>{selectedNode.queueLength} / {selectedNode.queueCap}</dd>
            <dt>P95</dt><dd>{selectedNode.p95Ms.toFixed(0)} ms</dd>
            <dt>ERROR RATE</dt><dd>{(selectedNode.errorRate * 100).toFixed(1)}%</dd>
            <dt>503 DROPS</dt><dd>{selectedNode.dropped503}</dd>
            <dt>LATENCY ×</dt><dd>{selectedNode.latencyFactor.toFixed(1)}×</dd>
            <dt>STRESS</dt><dd>{selectedVisual.stress.toFixed(2)}</dd>
          </dl>

          {selectedConfig && (
            <div className="inspector-formula tabular">
              <span>
                CAP = {selectedConfig.workers} × {selectedConfig.serviceRate} ={' '}
                {(selectedConfig.workers * selectedConfig.serviceRate).toFixed(0)} rps
              </span>
              <span>
                stress = max(q {(selectedNode.queueFill).toFixed(2)}, lat{' '}
                {Math.min(1, Math.max(0, (selectedNode.p95Ms / Math.max(1, baselineP95Ms) - 1) / 4)).toFixed(2)}, err{' '}
                {Math.min(1, selectedNode.errorRate / 0.2).toFixed(2)})
              </span>
            </div>
          )}

          {allowControls && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 5 }}>
              <button
                type="button"
                className="sys-btn good"
                disabled={!isPlaying}
                title={isPlaying ? 'Boost node speed 2× for 12s' : 'Press Play to apply timed boost'}
                onClick={() => onFastNode?.(selectedNode.id)}
              >
                FAST 2×
              </button>
              <button
                type="button"
                className="sys-btn good"
                onClick={() => onFixNode?.(selectedNode.id)}
              >
                FIX
              </button>
              <button
                type="button"
                className="sys-btn danger"
                disabled={!isPlaying}
                title={isPlaying ? 'Slow node 6× for 10s' : 'Press Play to inject timed slow'}
                onClick={() => onSlowNode(selectedNode.id)}
              >
                SLOW 6×
              </button>
              <button
                type="button"
                className="sys-btn danger"
                disabled={!isPlaying}
                title={isPlaying ? 'Crash node for 8s' : 'Press Play to inject timed crash'}
                onClick={() => onCrashNode(selectedNode.id)}
              >
                CRASH 8S
              </button>
            </div>
          )}

          {allowControls && selectedConfig && onUpdateNodeConfig && (
            <div className="inspector-sliders">
              <RangeSlider
                label="WORKERS"
                value={selectedConfig.workers}
                min={1}
                max={12}
                step={1}
                displayValue={`${selectedConfig.workers}`}
                accent="ac"
                onChange={(workers) => onUpdateNodeConfig(selectedNode.id, { workers })}
              />
              <RangeSlider
                label="SERVICE RATE μ"
                value={selectedConfig.serviceRate}
                min={5}
                max={Math.max(250, Math.ceil(selectedConfig.serviceRate / 50) * 50)}
                step={5}
                displayValue={`${selectedConfig.serviceRate} /s`}
                accent="ac"
                onChange={(serviceRate) => onUpdateNodeConfig(selectedNode.id, { serviceRate })}
              />
              <RangeSlider
                label="QUEUE CAP"
                value={selectedConfig.queueCap}
                min={5}
                max={Math.max(150, Math.ceil(selectedConfig.queueCap / 50) * 50)}
                step={5}
                displayValue={`${selectedConfig.queueCap}`}
                accent="ok"
                onChange={(queueCap) => onUpdateNodeConfig(selectedNode.id, { queueCap })}
              />
              <RangeSlider
                label="TIMEOUT"
                value={selectedConfig.timeoutS}
                min={0.2}
                max={4.0}
                step={0.1}
                displayValue={`${selectedConfig.timeoutS.toFixed(1)}s`}
                accent="ok"
                onChange={(timeoutS) => onUpdateNodeConfig(selectedNode.id, { timeoutS })}
              />
              <RangeSlider
                label="FAIL RATE"
                value={Math.round((selectedConfig.failRate ?? 0) * 100)}
                min={0}
                max={60}
                step={2}
                displayValue={`${Math.round((selectedConfig.failRate ?? 0) * 100)}%`}
                accent="crit"
                onChange={(pct) => onUpdateNodeConfig(selectedNode.id, { failRate: pct / 100 })}
              />
            </div>
          )}

          {customMode && onRemoveNode && (
            <button
              type="button"
              className="sys-btn danger"
              disabled={!canRemoveSelected}
              title={canRemoveSelected ? 'Remove node from custom architecture' : 'At least one API node is required'}
              onClick={() => onRemoveNode(selectedNode.id)}
            >
              [ REMOVE NODE ]
            </button>
          )}
        </aside>
      )}
    </div>
  );
}

function BreakerGate({
  x,
  y,
  state,
  remainingS,
}: {
  x: number;
  y: number;
  state: 'CLOSED' | 'OPEN' | 'HALF_OPEN';
  remainingS: number;
}) {
  const color = state === 'OPEN' ? '#ff2e4c' : state === 'HALF_OPEN' ? '#f59e0b' : '#6ee7a8';
  return (
    <g transform={`translate(${x - 14}, ${y - 22})`} pointerEvents="none">
      <rect x={0} y={0} width={28} height={44} fill="#13161e" stroke={color} strokeWidth={1.6} />
      {state === 'OPEN' ? (
        <>
          <rect x={4} y={4} width={20} height={36} fill="rgba(255,46,76,0.22)" stroke={color} strokeWidth={1} />
          <line x1={4} y1={4} x2={24} y2={40} stroke={color} strokeWidth={1.6} />
          <text x={14} y={53} textAnchor="middle" fill={color} fontFamily="ui-monospace, Consolas, monospace" fontSize={8} fontWeight={700}>
            TRIP {remainingS.toFixed(0)}s
          </text>
        </>
      ) : state === 'HALF_OPEN' ? (
        <>
          <rect x={4} y={16} width={20} height={12} fill="rgba(245,158,11,0.25)" stroke={color} strokeWidth={1} />
          <text x={14} y={53} textAnchor="middle" fill={color} fontFamily="ui-monospace, Consolas, monospace" fontSize={8}>
            PROBE
          </text>
        </>
      ) : (
        <rect x={4} y={4} width={20} height={7} fill={color} />
      )}
    </g>
  );
}
