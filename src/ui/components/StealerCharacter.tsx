import { useEffect, useRef, useState } from 'react';
import { playStealerHoverSfx, playStealerTapSfx } from '../sfx';

export interface StealerCharacterProps {
  x: number;
  y: number;
  targetX: number;
  targetY: number;
  targetLabel: string;
  blocked: boolean;
  showBubbles: boolean;
  reducedMotion: boolean;
  draggable?: boolean;
  onBodyPointerDown?: (e: React.PointerEvent<SVGGElement>) => void;
  onBodyClick?: () => boolean;
  rattleNonce?: number;
  isInvalidPlacement?: boolean;
}

const SCALE = 2.6;

export function StealerCharacter({
  x,
  y,
  targetX,
  targetY,
  targetLabel,
  blocked,
  showBubbles,
  reducedMotion,
  draggable = false,
  onBodyPointerDown,
  onBodyClick,
  rattleNonce = 0,
  isInvalidPlacement = false,
}: StealerCharacterProps) {
  const [tapBurst, setTapBurst] = useState(0);
  const bodyRef = useRef<SVGGElement | null>(null);
  const dx = targetX - x;
  const dy = targetY - y;
  const dist = Math.max(1, Math.hypot(dx, dy));
  // Stop beam slightly before target center so it meets the node body cleanly.
  const stopInset = Math.min(dist * 0.45, 32);
  const ex = x + (dx / dist) * (dist - stopInset);
  const ey = y + (dy / dist) * (dist - stopInset);
  const sx = x + (dx / dist) * 18;
  const sy = y + (dy / dist) * 14 - 8;

  const bubbleText = blocked ? 'WAF blocked my keys!' : 'Spraying leaked passwords!';
  const bubbleW = Math.max(118, bubbleText.length * 5.6 + 14);
  const statusTag = blocked ? 'BLOCKED BY WAF' : `HITTING ${targetLabel.toUpperCase()}`;

  useEffect(() => {
    if (tapBurst === 0 || reducedMotion || !bodyRef.current) return;
    bodyRef.current.animate(
      [
        { transform: 'translate(0px, 0px) scale(1)' },
        { transform: 'translate(-4px, 2px) rotate(-6deg) scale(0.92)' },
        { transform: 'translate(3px, -1px) rotate(4deg) scale(1.05)' },
        { transform: 'translate(0px, 0px) scale(1)' },
      ],
      { duration: 240, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
    );
  }, [tapBurst, reducedMotion]);

  useEffect(() => {
    if (rattleNonce === 0 || reducedMotion || !bodyRef.current) return;
    bodyRef.current.animate(
      [
        { transform: 'translateX(0px)' },
        { transform: 'translateX(-6px)' },
        { transform: 'translateX(6px)' },
        { transform: 'translateX(-4px)' },
        { transform: 'translateX(4px)' },
        { transform: 'translateX(0px)' },
      ],
      { duration: 320, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
    );
  }, [rattleNonce, reducedMotion]);

  const beamPath = `M${sx.toFixed(1)},${sy.toFixed(1)} L${ex.toFixed(1)},${ey.toFixed(1)}`;
  const beamColor = isInvalidPlacement ? '#ff2e4c' : blocked ? '#c084fc' : '#ff2e4c';

  return (
    <g className="stealer-group stealer-entry" aria-label={`Password Stealer villain — ${statusTag}`}>
      {/* Live attack beam from Stealer toward target node */}
      <g pointerEvents="none">
        <path
          d={beamPath}
          stroke={beamColor}
          strokeOpacity={blocked ? 0.35 : 0.25}
          strokeWidth={4}
          fill="none"
        />
        <path
          d={beamPath}
          className={`stealer-beam ${blocked ? 'is-blocked' : ''} ${isInvalidPlacement ? 'is-invalid' : ''}`}
          fill="none"
        />

        {blocked ? (
          <g transform={`translate(${ex.toFixed(1)}, ${ey.toFixed(1)})`}>
            <rect x={-5} y={-5} width={10} height={10} fill="#c084fc" opacity={0.28} />
            <path
              d="M-6,-6 L6,6 M6,-6 L-6,6"
              stroke="#e9d5ff"
              strokeWidth={1.6}
              strokeLinecap="square"
            />
          </g>
        ) : (
          !reducedMotion && (
            <rect width={7} height={4} x={-3.5} y={-2} fill="#fde047" stroke="#ff2e4c" strokeWidth={0.8}>
              <animateMotion dur="0.95s" repeatCount="indefinite" path={beamPath} />
            </rect>
          )
        )}
      </g>

      {/* Villain sprite positioned at (x, y) */}
      <g transform={`translate(${x}, ${y})`}>
        {/* Subtle ground shadow */}
        <ellipse
          cx={0}
          cy={20}
          rx={19}
          ry={3.8}
          fill="rgba(0, 0, 0, 0.38)"
          pointerEvents="none"
        />

        {/* Speech bubble */}
        {showBubbles && (
          <g transform={`translate(${-bubbleW / 2}, -54)`} pointerEvents="none">
            <rect
              x={0}
              y={0}
              width={bubbleW}
              height={16}
              fill="rgba(19, 14, 24, 0.96)"
              stroke={blocked ? '#c084fc' : '#e04f5f'}
              strokeWidth={1}
            />
            <text
              x={bubbleW / 2}
              y={10.8}
              textAnchor="middle"
              fill={blocked ? '#e9d5ff' : '#ffc5cc'}
              fontFamily="ui-monospace, Consolas, monospace"
              fontSize={8}
              fontWeight={600}
            >
              {bubbleText}
            </text>
          </g>
        )}

        {/* Interactive pixel villain body */}
        <g
          ref={bodyRef}
          className={`stealer-body ${blocked ? 'is-blocked' : ''} ${draggable ? 'is-draggable' : ''}`}
          role="button"
          tabIndex={0}
          aria-label="Password Stealer — hover, click, or drag to move"
          onPointerDown={onBodyPointerDown}
          onPointerEnter={(e) => {
            if (e.pointerType === 'mouse') playStealerHoverSfx();
          }}
          onClick={() => {
            if (onBodyClick && !onBodyClick()) return;
            playStealerTapSfx();
            setTapBurst((n) => n + 1);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              playStealerTapSfx();
              setTapBurst((n) => n + 1);
            }
          }}
        >
          <g
            className="hit-body"
            transform={`translate(${-9 * SCALE}, ${-10 * SCALE}) scale(${SCALE})`}
          >
            {/* Transparent snug hit area */}
            <rect x={0} y={0} width={20} height={17} fill="transparent" />

            <g shapeRendering="crispEdges">
              {/* Outer dark silhouette */}
              <rect x={4} y={0} width={8} height={2} fill="#090b0f" />
              <rect x={2} y={2} width={12} height={7} fill="#090b0f" />
              <rect x={1} y={9} width={14} height={6} fill="#090b0f" />
              <rect x={3} y={14} width={4} height={3} fill="#090b0f" />
              <rect x={9} y={14} width={4} height={3} fill="#090b0f" />

              {/* Pointed dark-plum hood & cloak */}
              <rect x={5} y={1} width={6} height={2} fill="#59203c" />
              <rect x={3} y={3} width={10} height={6} fill="#3b162a" />
              <rect x={3} y={3} width={5} height={2} fill="#59203c" />
              <rect x={2} y={9} width={12} height={5} fill="#1e1424" />
              <rect x={4} y={14} width={2} height={2} fill="#1e1424" />
              <rect x={10} y={14} width={2} height={2} fill="#1e1424" />

              {/* Crimson scarf */}
              <rect x={3} y={8} width={10} height={2} fill="#c82842" />
              <rect x={10} y={10} width={2} height={3} fill="#a31d34" />

              {/* Shadowed face recess */}
              <rect x={4} y={4} width={8} height={4} fill="#0d0812" />

              {/* Visor eyes — wide/rattled when blocked, sinister slit when spraying */}
              {blocked ? (
                <>
                  <rect x={5} y={4} width={2} height={3} fill="#f0f2f8" />
                  <rect x={6} y={5} width={1} height={1} fill="#090b0f" />
                  <rect x={9} y={4} width={2} height={3} fill="#f0f2f8" />
                  <rect x={9} y={5} width={1} height={1} fill="#090b0f" />
                </>
              ) : (
                <>
                  <rect x={5} y={5} width={2} height={1} fill="#ff2e4c" />
                  <rect x={5} y={5} width={1} height={1} fill="#ffd6dc" />
                  <rect x={9} y={5} width={2} height={1} fill="#ff2e4c" />
                  <rect x={10} y={5} width={1} height={1} fill="#ffd6dc" />
                </>
              )}

              {/* Golden skeleton key jabbing toward target */}
              <g className={blocked ? '' : 'stealer-key'}>
                <rect x={13} y={7} width={3} height={3} fill="#090b0f" />
                <rect x={13} y={8} width={2} height={1} fill="#e8b85f" />
                <rect x={15} y={8} width={4} height={1} fill="#fff2b2" />
                <rect x={17} y={9} width={1} height={2} fill="#e8b85f" />
                <rect x={19} y={9} width={1} height={2} fill="#e8b85f" />
              </g>
            </g>
          </g>
        </g>

        {/* Labels below villain */}
        <text
          x={0}
          y={33}
          textAnchor="middle"
          fill={blocked ? '#c084fc' : '#ef6b78'}
          fontFamily="ui-monospace, Consolas, monospace"
          fontSize={9}
          fontWeight={700}
          letterSpacing="0.1em"
          pointerEvents="none"
        >
          STEALER
        </text>
        <g transform="translate(-44, 38)" pointerEvents="none">
          <rect
            x={0}
            y={0}
            width={88}
            height={14}
            fill="rgba(19, 14, 24, 0.94)"
            stroke={blocked ? 'rgba(192, 132, 252, 0.5)' : 'rgba(224, 79, 95, 0.5)'}
            strokeWidth={1}
          />
          <text
            x={44}
            y={9.8}
            textAnchor="middle"
            fill={blocked ? '#e9d5ff' : '#ffc5cc'}
            fontFamily="ui-monospace, Consolas, monospace"
            fontSize={7.2}
            letterSpacing="0.06em"
          >
            {statusTag}
          </text>
        </g>
      </g>
    </g>
  );
}
