import { playHoverSfx } from '../sfx';

export interface ReplayExtraCharsProps {
  showCdn: boolean;
  cdnHits: number;
  cdnTotal: number;
  showRedirect: boolean;
  redirectCount: number;
  sourcePos: { x: number; y: number };
  lbPos: { x: number; y: number } | undefined;
  cachePos: { x: number; y: number } | undefined;
  showBubbles: boolean;
  reducedMotion: boolean;
}

const SCALE = 2.4;

export function ReplayExtraChars({
  showCdn,
  cdnHits,
  cdnTotal,
  showRedirect,
  redirectCount,
  sourcePos,
  lbPos,
  cachePos,
  showBubbles,
  reducedMotion,
}: ReplayExtraCharsProps) {
  const cdnX = 458;
  const cdnY = 78;
  const redirX = 458;
  const redirY = 346;

  return (
    <g className="replay-extras" aria-label="Website replay auxiliary characters">
      {showCdn && (
        <g>
          {/* Dashed CDN offload link from Source -> CDN and CDN -> Cache/LB */}
          <g pointerEvents="none">
            <path
              d={`M${sourcePos.x + 22},${sourcePos.y - 24} L${cdnX - 24},${cdnY}`}
              className="replay-cdn-link"
              fill="none"
            />
            {(cachePos ?? lbPos) && (
              <path
                d={`M${cdnX + 24},${cdnY + 4} L${(cachePos ?? lbPos)!.x - 24},${(cachePos ?? lbPos)!.y - 20}`}
                className="replay-cdn-link is-soft"
                fill="none"
              />
            )}
          </g>

          <g
            transform={`translate(${cdnX}, ${cdnY})`}
            className="replay-extra-sprite"
            onPointerEnter={(e) => {
              if (e.pointerType === 'mouse') playHoverSfx('cache');
            }}
          >
            <ellipse cx={0} cy={18} rx={17} ry={3.2} fill="rgba(0,0,0,0.34)" pointerEvents="none" />
            {showBubbles && (
              <g transform="translate(-52, -46)" pointerEvents="none">
                <rect x={0} y={0} width={104} height={15} fill="rgba(11, 22, 30, 0.96)" stroke="#38bdf8" strokeWidth={1} />
                <text
                  x={52}
                  y={10.2}
                  textAnchor="middle"
                  fill="#bae6fd"
                  fontFamily="ui-monospace, Consolas, monospace"
                  fontSize={7.6}
                  fontWeight={600}
                >
                  {cdnHits > 0 ? `CDN ${cdnHits} HIT / ${cdnTotal}` : `STATIC ${cdnTotal} FILES`}
                </text>
              </g>
            )}
            <g
              className={reducedMotion ? '' : 'replay-cdn-bob'}
              transform={`translate(${-8 * SCALE}, ${-8 * SCALE}) scale(${SCALE})`}
              shapeRendering="crispEdges"
            >
              {/* Crisp 16-bit sky-teal CDN edge crate with lightning bolt */}
              <rect x={2} y={1} width={12} height={12} fill="#090b0f" />
              <rect x={0} y={4} width={16} height={6} fill="#090b0f" />
              <rect x={3} y={2} width={10} height={10} fill="#0c4a6e" />
              <rect x={1} y={5} width={14} height={4} fill="#0284c7" />
              <rect x={3} y={2} width={10} height={2} fill="#7dd3fc" />
              <rect x={4} y={5} width={8} height={5} fill="#081826" />
              {/* Fast cache-hit bolt */}
              <rect x={8} y={5} width={2} height={2} fill="#fde047" />
              <rect x={6} y={7} width={4} height={1} fill="#fde047" />
              <rect x={6} y={8} width={2} height={2} fill="#38bdf8" />
              {/* Corner LEDs */}
              <rect x={3} y={10} width={2} height={1} fill="#6ee7a8" />
              <rect x={11} y={10} width={2} height={1} fill="#38bdf8" />
            </g>
            <text
              x={0}
              y={29}
              textAnchor="middle"
              fill="#7dd3fc"
              fontFamily="ui-monospace, Consolas, monospace"
              fontSize={8.5}
              fontWeight={700}
              letterSpacing="0.09em"
              pointerEvents="none"
            >
              CDN EDGE
            </text>
          </g>
        </g>
      )}

      {showRedirect && (
        <g>
          {lbPos && (
            <path
              d={`M${lbPos.x},${lbPos.y + 52} L${redirX},${redirY - 44}`}
              className="replay-redir-link"
              fill="none"
              pointerEvents="none"
            />
          )}
          <g
            transform={`translate(${redirX}, ${redirY})`}
            className="replay-extra-sprite"
            onPointerEnter={(e) => {
              if (e.pointerType === 'mouse') playHoverSfx('dns');
            }}
          >
            <ellipse cx={0} cy={18} rx={16} ry={3} fill="rgba(0,0,0,0.34)" pointerEvents="none" />
            {showBubbles && (
              <g transform="translate(-44, -44)" pointerEvents="none">
                <rect x={0} y={0} width={88} height={15} fill="rgba(24, 19, 10, 0.96)" stroke="#e8b85f" strokeWidth={1} />
                <text
                  x={44}
                  y={10.2}
                  textAnchor="middle"
                  fill="#fde68a"
                  fontFamily="ui-monospace, Consolas, monospace"
                  fontSize={7.6}
                  fontWeight={600}
                >
                  {`${redirectCount}× 3XX REDIR`}
                </text>
              </g>
            )}
            <g
              className={reducedMotion ? '' : 'replay-cdn-bob'}
              transform={`translate(${-7.5 * SCALE}, ${-7.5 * SCALE}) scale(${SCALE})`}
              shapeRendering="crispEdges"
            >
              {/* Crisp 16-bit amber redirect hop bot */}
              <rect x={2} y={2} width={11} height={10} fill="#090b0f" />
              <rect x={3} y={3} width={9} height={8} fill="#78350f" />
              <rect x={3} y={3} width={9} height={2} fill="#e8b85f" />
              <rect x={4} y={5} width={7} height={5} fill="#1c1505" />
              {/* Double forward/back chevron arrows */}
              <rect x={5} y={6} width={2} height={1} fill="#fde047" />
              <rect x={7} y={7} width={2} height={1} fill="#fde047" />
              <rect x={5} y={8} width={2} height={1} fill="#fde047" />
              <rect x={9} y={6} width={1} height={3} fill="#f59e0b" />
            </g>
            <text
              x={0}
              y={29}
              textAnchor="middle"
              fill="#e8b85f"
              fontFamily="ui-monospace, Consolas, monospace"
              fontSize={8.5}
              fontWeight={700}
              letterSpacing="0.09em"
              pointerEvents="none"
            >
              REDIRECT
            </text>
          </g>
        </g>
      )}
    </g>
  );
}
