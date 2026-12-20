import { useEffect, useRef, useState } from 'react';
import { playStealerHoverSfx, playStealerTapSfx } from '../sfx';

export interface BotnetCharacterProps {
  x: number;
  y: number;
  targetX: number;
  targetY: number;
  targetLabel: string;
  blocked: boolean;
  wafDown?: boolean;
  showBubbles: boolean;
  reducedMotion: boolean;
  draggable?: boolean;
  onBodyPointerDown?: (e: React.PointerEvent<SVGGElement>) => void;
  onBodyClick?: () => boolean;
  rattleNonce?: number;
  isInvalidPlacement?: boolean;
}

const SCALE = 2.6;

export function BotnetCharacter({
  x,
  y,
  targetX,
  targetY,
  targetLabel,
  blocked,
  wafDown = false,
  showBubbles,
  reducedMotion,
  draggable = false,
  onBodyPointerDown,
  onBodyClick,
  rattleNonce = 0,
  isInvalidPlacement = false,
}: BotnetCharacterProps) {
  const [tapBurst, setTapBurst] = useState(0);
  const bodyRef = useRef<SVGGElement | null>(null);
  const dx = targetX - x;
  const dy = targetY - y;
  const dist = Math.max(1, Math.hypot(dx, dy));
  const stopInset = Math.min(dist * 0.45, 32);
  const ex = x + (dx / dist) * (dist - stopInset);
  const ey = y + (dy / dist) * (dist - stopInset);
  const sx = x + (dx / dist) * 18;
  const sy = y + (dy / dist) * 14 + 2;

  const bubbleText = blocked
    ? 'WAF dropping my bots!'
    : wafDown
      ? 'WAF crashed! Flooding through!'
      : 'Flooding fake bot traffic!';
  const bubbleW = Math.max(122, bubbleText.length * 5.6 + 14);
  const statusTag = blocked
    ? 'BLOCKED BY WAF'
    : wafDown
      ? 'WAF DOWN · DDOS'
      : `DDOS → ${targetLabel.toUpperCase()}`;

  useEffect(() => {
    if (tapBurst === 0 || reducedMotion || !bodyRef.current) return;
    bodyRef.current.animate(
      [
        { transform: 'translate(0px, 0px) scale(1)' },
        { transform: 'translate(4px, 2px) rotate(6deg) scale(0.92)' },
        { transform: 'translate(-3px, -1px) rotate(-4deg) scale(1.06)' },
        { transform: 'translate(0px, 0px) scale(1)' },
      ],
      { duration: 220, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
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
  const beamColor = isInvalidPlacement ? '#ff2e4c' : blocked ? '#c084fc' : '#f43f5e';

  return (
    <g className="stealer-group stealer-entry" aria-label={`Evil Botnet drone — ${statusTag}`}>
      {/* Live flood beam from Evil Botnet toward target node */}
      <g pointerEvents="none">
        <path
          d={beamPath}
          stroke={beamColor}
          strokeOpacity={blocked ? 0.34 : 0.24}
          strokeWidth={4}
          fill="none"
        />
        <path
          d={beamPath}
          className={`botnet-beam ${blocked ? 'is-blocked' : ''} ${isInvalidPlacement ? 'is-invalid' : ''}`}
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
            <>
              <rect width={5} height={5} x={-2.5} y={-2.5} fill="#f472b6">
                <animateMotion dur="0.58s" repeatCount="indefinite" path={beamPath} />
              </rect>
              <rect width={5} height={5} x={-2.5} y={-2.5} fill="#ff2e4c">
                <animateMotion dur="0.58s" begin="0.29s" repeatCount="indefinite" path={beamPath} />
              </rect>
            </>
          )
        )}
      </g>

      <g transform={`translate(${x}, ${y})`}>
        <ellipse
          cx={0}
          cy={20}
          rx={19}
          ry={3.8}
          fill="rgba(0, 0, 0, 0.38)"
          pointerEvents="none"
        />

        {showBubbles && (
          <g transform={`translate(${-bubbleW / 2}, -54)`} pointerEvents="none">
            <rect
              x={0}
              y={0}
              width={bubbleW}
              height={16}
              fill="rgba(22, 11, 20, 0.96)"
              stroke={blocked ? '#c084fc' : '#f43f5e'}
              strokeWidth={1}
            />
            <text
              x={bubbleW / 2}
              y={10.8}
              textAnchor="middle"
              fill={blocked ? '#e9d5ff' : '#fbcfe8'}
              fontFamily="ui-monospace, Consolas, monospace"
              fontSize={8}
              fontWeight={600}
            >
              {bubbleText}
            </text>
          </g>
        )}

        <g
          ref={bodyRef}
          className={`stealer-body ${blocked ? 'is-blocked' : ''} ${draggable ? 'is-draggable' : ''}`}
          role="button"
          tabIndex={0}
          aria-label="Evil Botnet — hover, click, or drag to move"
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
            transform={`translate(${-8.5 * SCALE}, ${-9 * SCALE}) scale(${SCALE})`}
          >
            <rect x={0} y={0} width={17} height={16} fill="transparent" />

            <g shapeRendering="crispEdges">
              {/* Evil twin horns & crackling tips */}
              <rect x={3} y={0} width={2} height={3} fill="#090b0f" />
              <rect x={4} y={0} width={1} height={2} fill="#f43f5e" />
              <rect x={12} y={0} width={2} height={3} fill="#090b0f" />
              <rect x={12} y={0} width={1} height={2} fill="#f43f5e" />

              {/* Dark chassis outline */}
              <rect x={2} y={3} width={13} height={9} fill="#090b0f" />
              <rect x={1} y={5} width={15} height={5} fill="#090b0f" />
              <rect x={3} y={12} width={3} height={3} fill="#090b0f" />
              <rect x={11} y={12} width={3} height={3} fill="#090b0f" />

              {/* Evil crimson-obsidian body (evil twin of cyan Source) */}
              <rect x={3} y={4} width={11} height={7} fill="#361322" />
              <rect x={2} y={6} width={13} height={3} fill="#361322" />
              <rect x={3} y={4} width={11} height={2} fill="#6e1d3b" />
              <rect x={4} y={12} width={2} height={2} fill="#260c18" />
              <rect x={11} y={12} width={2} height={2} fill="#260c18" />

              {/* Glowing visor screen */}
              <rect x={4} y={6} width={9} height={4} fill="#0b0710" />

              {blocked ? (
                <>
                  <rect x={5} y={6} width={2} height={3} fill="#f0f2f8" />
                  <rect x={6} y={7} width={1} height={1} fill="#090b0f" />
                  <rect x={10} y={6} width={2} height={3} fill="#f0f2f8" />
                  <rect x={10} y={7} width={1} height={1} fill="#090b0f" />
                </>
              ) : (
                <>
                  {/* Angry slanted magenta eyes */}
                  <rect x={5} y={7} width={2} height={2} fill="#f472b6" />
                  <rect x={5} y={7} width={1} height={1} fill="#fff0f6" />
                  <rect x={10} y={7} width={2} height={2} fill="#f472b6" />
                  <rect x={11} y={7} width={1} height={1} fill="#fff0f6" />
                  <rect x={7} y={9} width={3} height={1} fill="#ff2e4c" />
                </>
              )}

              {/* Side flood nozzle spraying bots */}
              <rect x={14} y={6} width={3} height={3} fill="#090b0f" />
              <rect x={14} y={7} width={2} height={1} fill={blocked ? '#c084fc' : '#f472b6'} />
            </g>
          </g>
        </g>

        <text
          x={0}
          y={33}
          textAnchor="middle"
          fill={blocked ? '#c084fc' : '#f472b6'}
          fontFamily="ui-monospace, Consolas, monospace"
          fontSize={8.5}
          fontWeight={700}
          letterSpacing="0.09em"
          pointerEvents="none"
        >
          EVIL BOTNET
        </text>
        <g transform="translate(-44, 38)" pointerEvents="none">
          <rect
            x={0}
            y={0}
            width={88}
            height={14}
            fill="rgba(22, 11, 20, 0.94)"
            stroke={blocked ? 'rgba(192, 132, 252, 0.5)' : 'rgba(244, 63, 94, 0.52)'}
            strokeWidth={1}
          />
          <text
            x={44}
            y={9.8}
            textAnchor="middle"
            fill={blocked ? '#e9d5ff' : '#fbcfe8'}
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
