import { type CSSProperties, useEffect, useRef, useState } from 'react';
import { playHoverSfx, playLegacyWafHoverSfx, playUiAckSfx, unlockSfx } from '../sfx';
import { CustomSelect, type SelectOption } from './Controls';

export type AppMode = 'sandbox' | 'custom' | 'learn' | 'incident' | 'replay';
export type PresetKey =
  | 'ecommerce-checkout'
  | 'payment-gateway'
  | 'read-heavy-catalog'
  | 'messaging-app'
  | 'university-portal';

const PRESET_OPTIONS: readonly SelectOption<PresetKey>[] = [
  { value: 'ecommerce-checkout', label: 'E-Commerce Checkout', meta: '8 nodes · full stack' },
  { value: 'messaging-app', label: 'Messaging App', meta: '9 nodes · TLS + broker' },
  { value: 'university-portal', label: 'University Portal', meta: '8 nodes · auth + reg' },
  { value: 'payment-gateway', label: 'Payment Gateway', meta: '4 nodes · 3rd-party' },
  { value: 'read-heavy-catalog', label: 'Read-Heavy Catalog', meta: '4 nodes · cache-first' },
];

type ModeIconProps = {
  mode: AppMode;
  size?: number;
};

function ModeIcon({ mode, size = 15 }: ModeIconProps) {
  return (
    <svg
      viewBox="0 0 16 16"
      width={size}
      height={size}
      fill="none"
      aria-hidden="true"
      className="mode-svg"
    >
      {mode === 'sandbox' && (
        <>
          <rect x={1.5} y={2.5} width={13} height={11} rx={1} stroke="currentColor" strokeWidth={1.35} />
          <polyline
            points="3.4,8.6 5.6,8.6 6.9,5.1 9.1,10.9 10.3,8.6 12.6,8.6"
            stroke="currentColor"
            strokeWidth={1.35}
            strokeLinecap="square"
            strokeLinejoin="miter"
          />
        </>
      )}
      {mode === 'custom' && (
        <>
          <path
            d="M6.2 4.3H9.8M4.1 6.4L7.1 9.8M11.9 6.4L8.9 9.8"
            stroke="currentColor"
            strokeWidth={1.25}
          />
          <rect x={2} y={2.2} width={4.2} height={4.2} stroke="currentColor" strokeWidth={1.3} />
          <rect x={9.8} y={2.2} width={4.2} height={4.2} stroke="currentColor" strokeWidth={1.3} />
          <rect x={5.9} y={9.8} width={4.2} height={4.2} fill="currentColor" />
        </>
      )}
      {mode === 'learn' && (
        <>
          <circle cx={8} cy={8} r={5.9} stroke="currentColor" strokeWidth={1.35} />
          <path
            d="M8 3.6L9.1 6.9L12.4 8L9.1 9.1L8 12.4L6.9 9.1L3.6 8L6.9 6.9Z"
            fill="currentColor"
          />
        </>
      )}
      {mode === 'incident' && (
        <>
          <path
            d="M8 1.6L13.4 3.6V7.6C13.4 11 11.1 13.4 8 14.5C4.9 13.4 2.6 11 2.6 7.6V3.6L8 1.6Z"
            stroke="currentColor"
            strokeWidth={1.35}
            strokeLinejoin="miter"
          />
          <path d="M8.9 4.5L6 8.6H8.2L7.1 11.8L10 7.7H7.8L8.9 4.5Z" fill="currentColor" />
        </>
      )}
      {mode === 'replay' && (
        <>
          <path
            d="M3.2 8A4.8 4.8 0 1 1 5.2 11.9"
            stroke="currentColor"
            strokeWidth={1.35}
            strokeLinecap="square"
          />
          <path
            d="M1.6 6.4L3.2 8.4L5.2 6.8"
            stroke="currentColor"
            strokeWidth={1.3}
            strokeLinecap="square"
            strokeLinejoin="miter"
          />
          <path d="M7.2 5.9L10.6 8L7.2 10.1Z" fill="currentColor" />
        </>
      )}
    </svg>
  );
}

const MODE_OPTIONS: ReadonlyArray<{
  mode: AppMode;
  label: string;
  shortLabel: string;
  meta: string;
  sfxKind: 'api' | 'lb' | 'dns' | 'waf' | 'cache';
}> = [
  { mode: 'sandbox', label: 'Sandbox Lab', shortLabel: 'Sandbox', meta: 'Live chaos & defences', sfxKind: 'api' },
  { mode: 'custom', label: 'Custom Architect', shortLabel: 'Custom', meta: 'Build, tune & arrange nodes', sfxKind: 'lb' },
  { mode: 'learn', label: 'Guided Tour', shortLabel: 'Learn', meta: 'Mascot teaches every part', sfxKind: 'dns' },
  { mode: 'incident', label: 'Incident Commander', shortLabel: 'Incident', meta: 'Scored outage quizzes', sfxKind: 'waf' },
  { mode: 'replay', label: 'Traffic Replay', shortLabel: 'Replay', meta: 'HAR / access-log forensics', sfxKind: 'cache' },
];

export interface TopBarProps {
  mode: AppMode;
  onModeChange: (mode: AppMode) => void;
  onGoHome: () => void;
  homeIntroKey?: number;
  preset: PresetKey;
  onPresetChange: (preset: PresetKey) => void;
  isPlaying: boolean;
  onTogglePlay: () => void;
  onStep: () => void;
  speed: number;
  onSpeedChange: (speed: number) => void;
  seed: string;
  seedDirty?: boolean;
  onSeedChange: (seed: string) => void;
  onReset: () => void;
  simTimeS: number;
  showBubbles: boolean;
  onToggleBubbles: () => void;
  reducedMotion: boolean;
  onToggleMotion: () => void;
  sfxOn: boolean;
  onToggleSfx: () => void;
  onOpenSelfTest?: () => void;
  conservationDelta: number;
}

const SPEEDS = [0.5, 1, 2, 4];

export function TopBar({
  mode,
  onModeChange,
  onGoHome,
  homeIntroKey = 0,
  preset,
  onPresetChange,
  isPlaying,
  onTogglePlay,
  onStep,
  speed,
  onSpeedChange,
  seed,
  seedDirty = false,
  onSeedChange,
  onReset,
  simTimeS,
  showBubbles,
  onToggleBubbles,
  reducedMotion,
  onToggleMotion,
  sfxOn,
  onToggleSfx,
  onOpenSelfTest,
  conservationDelta,
}: TopBarProps) {
  const conservationOk = conservationDelta === 0;
  const brandBadgeRef = useRef<HTMLSpanElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  const activeModeMeta = MODE_OPTIONS.find((m) => m.mode === mode) ?? MODE_OPTIONS[0]!;
  const isLiveMode = mode === 'sandbox' || mode === 'custom' || mode === 'learn';

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  const handleGoHome = () => {
    unlockSfx();
    playUiAckSfx();
    setMenuOpen(false);
    if (!reducedMotion && brandBadgeRef.current) {
      brandBadgeRef.current.animate(
        [{ transform: 'scale(0.88)' }, { transform: 'scale(1.12)' }, { transform: 'scale(1)' }],
        { duration: 280, easing: 'cubic-bezier(0.32, 0.72, 0, 1)' },
      );
    }
    onGoHome();
  };

  return (
    <header className="topbar" onPointerDown={() => unlockSfx()}>
      <div className="topbar-group">
        <button
          type="button"
          className={`brand-btn ${reducedMotion ? 'is-reduced' : ''}`}
          onClick={handleGoHome}
          onPointerEnter={(e) => {
            if (e.pointerType === 'mouse') playLegacyWafHoverSfx();
          }}
          title="Return to Sandbox home"
          aria-label="NetCollapse home"
        >
          <span key={homeIntroKey} className="brand-intro-wrap">
            <span ref={brandBadgeRef} className="brand-mark" aria-hidden="true">
              {/* Miniature Auditor bot peeking from behind the logo plate on hover */}
              <svg className="brand-peek-bot" viewBox="0 0 18 11" width={18} height={11} shapeRendering="crispEdges">
                <rect x={2} y={0} width={3} height={2} fill="#090b0f" />
                <rect x={3} y={1} width={1} height={1} fill="#464b68" />
                <rect x={13} y={0} width={3} height={2} fill="#090b0f" />
                <rect x={14} y={1} width={1} height={1} fill="#464b68" />
                <rect x={2} y={2} width={14} height={9} fill="#090b0f" />
                <rect x={3} y={3} width={12} height={8} fill="#2d3247" />
                <rect x={3} y={3} width={12} height={1} fill="#4d5478" />
                <rect x={4} y={5} width={10} height={4} fill="#0e1019" />
                <rect x={5} y={6} width={2} height={2} fill="#e8b85f" />
                <rect x={5} y={6} width={1} height={1} fill="#fff4d6" />
                <rect x={11} y={6} width={2} height={2} fill="#e8b85f" />
                <rect x={11} y={6} width={1} height={1} fill="#fff4d6" />
                <rect x={10} y={5} width={4} height={1} fill="#8fa6ec" />
                <rect x={10} y={8} width={4} height={1} fill="#8fa6ec" />
                <rect x={13} y={6} width={1} height={2} fill="#8fa6ec" />
              </svg>
              <svg className="brand-logo-svg" viewBox="0 0 32 32" width={26} height={26} fill="none">
                <defs>
                  <linearGradient id="nc-hdr-bg" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0%" stopColor="#172245" />
                    <stop offset="100%" stopColor="#0b0e18" />
                  </linearGradient>
                  <linearGradient id="nc-hdr-rim" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#94abff" />
                    <stop offset="100%" stopColor="#2b48e0" />
                  </linearGradient>
                </defs>
                <rect
                  className="brand-plate"
                  x={0.5}
                  y={0.5}
                  width={31}
                  height={31}
                  fill="url(#nc-hdr-bg)"
                  stroke="url(#nc-hdr-rim)"
                  strokeWidth={1}
                />
                <line x1={1} y1={1.5} x2={31} y2={1.5} stroke="#c8d6ff" strokeOpacity={0.48} strokeWidth={0.75} />
                <g className="brand-pillar-l">
                  <rect x={6.5} y={7} width={4.5} height={18} fill="#f2f4fb" />
                  <rect x={6.5} y={7} width={4.5} height={2.4} fill="#4cc38a" />
                </g>
                <g className="brand-pillar-r">
                  <rect x={21} y={7} width={4.5} height={18} fill="#6f8bff" />
                  <rect x={21} y={22.6} width={4.5} height={2.4} fill="#3b63d9" />
                </g>
                <polygon className="brand-diag-l" points="11,7 14.9,13.1 12.6,15.4 11,12.8" fill="#dce4ff" />
                <polygon className="brand-diag-r" points="21,25 17.1,18.9 19.4,16.6 21,19.2" fill="#8fa6ec" />
                <g className="brand-spark-grp">
                  <rect x={13.9} y={13.9} width={4.2} height={4.2} fill="#ff3b5c" />
                  <rect x={14.9} y={14.9} width={2.2} height={2.2} fill="#fde047" />
                </g>
              </svg>
              {/* Tiny gloved hands gripping the top rim to pry the N pillars open on hover */}
              <svg className="brand-peek-hands" viewBox="0 0 26 6" width={26} height={6} shapeRendering="crispEdges">
                <rect x={4} y={0} width={5} height={4} fill="#090b0f" />
                <rect x={5} y={1} width={3} height={2} fill="#5c658a" />
                <rect x={5} y={1} width={3} height={1} fill="#8fa6ec" />
                <rect x={17} y={0} width={5} height={4} fill="#090b0f" />
                <rect x={18} y={1} width={3} height={2} fill="#5c658a" />
                <rect x={18} y={1} width={3} height={1} fill="#8fa6ec" />
              </svg>
            </span>
            <span className="brand-word">
              <span className="brand-net">NET</span>
              <span className="brand-collapse">COLLAPSE</span>
            </span>
          </span>
          <span className="brand-underline" aria-hidden="true" />
        </button>

        {/* Clean Mode & View Menu */}
        <div ref={menuRef} className={`mode-menu ${menuOpen ? 'is-open' : ''}`}>
          <button
            type="button"
            className="mode-menu-trigger"
            data-mode={mode}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((o) => !o)}
          >
            <ModeIcon mode={mode} size={13} />
            <span>{activeModeMeta.shortLabel}</span>
            <svg className="preset-dd-chevron" viewBox="0 0 12 12" fill="none" aria-hidden="true">
              <path d="M2.5 4.5L6 8L9.5 4.5" stroke="currentColor" strokeWidth={1.5} strokeLinecap="square" />
            </svg>
          </button>

          {menuOpen && (
            <div className="mode-menu-pop" role="menu" aria-label="Modes">
              <div className="mode-menu-sec">MODES</div>
              {MODE_OPTIONS.map((item, idx) => {
                const isActive = mode === item.mode;
                const itemStyle = { '--item-idx': idx } as CSSProperties;
                return (
                  <button
                    key={item.mode}
                    type="button"
                    role="menuitemradio"
                    aria-checked={isActive}
                    data-mode={item.mode}
                    style={itemStyle}
                    className={`mode-menu-item ${isActive ? 'is-active' : ''}`}
                    onPointerEnter={(e) => {
                      if (e.pointerType !== 'mouse') return;
                      if (item.sfxKind === 'waf') playLegacyWafHoverSfx();
                      else playHoverSfx(item.sfxKind);
                    }}
                    onClick={() => {
                      playUiAckSfx();
                      onModeChange(item.mode);
                      setMenuOpen(false);
                    }}
                  >
                    <span className="mode-menu-icon" aria-hidden="true">
                      <ModeIcon mode={item.mode} size={15} />
                    </span>
                    <span className="mode-menu-copy">
                      <span className="mode-menu-item-title">{item.label}</span>
                      <span className="mode-menu-item-meta">{item.meta}</span>
                    </span>
                    <span className="mode-menu-dot" aria-hidden="true" />
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {(mode === 'sandbox' || mode === 'learn') && (
          <CustomSelect
            ariaLabel={mode === 'learn' ? 'Guided tour scenario' : 'Architecture preset'}
            options={PRESET_OPTIONS}
            value={preset}
            onChange={onPresetChange}
          />
        )}

        {mode === 'custom' && (
          <span className="custom-mode-pill" title="Add, remove, tune, and arrange nodes freely">
            ARCHITECT · EDITABLE
          </span>
        )}

        {mode === 'learn' && (
          <span className="learn-mode-pill" title="Follow the Auditor across every component">
            GUIDED TOUR
          </span>
        )}
      </div>

      {isLiveMode && (
        <div className="topbar-group">
          <button
            type="button"
            className={`sys-btn ${isPlaying ? 'ok-active' : 'active'}`}
            onClick={onTogglePlay}
            title="Play/Pause (Space)"
          >
            {isPlaying ? '● RUN' : '❚❚ PAUSE'}
          </button>
          <button type="button" className="sys-btn" onClick={onStep} title="Step +0.5s (.)">
            +0.5s
          </button>
          {SPEEDS.map((sp) => (
            <button
              key={sp}
              type="button"
              className={`sys-btn ${speed === sp ? 'active' : ''}`}
              style={{ padding: '0 6px' }}
              onClick={() => onSpeedChange(sp)}
            >
              {sp}×
            </button>
          ))}
          {mode !== 'learn' && (
            <>
              <input
                id="nc-seed-input"
                name="seed"
                type="text"
                className={`sys-input tabular ${seedDirty ? 'is-dirty' : ''}`}
                aria-label="PRNG Seed"
                value={seed}
                placeholder="seed"
                title={
                  seedDirty
                    ? 'Pending seed change — press Enter or click RESET to apply'
                    : 'PRNG seed — press Enter or click RESET to apply'
                }
                onChange={(e) => onSeedChange(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') onReset();
                }}
              />
              <button
                type="button"
                className={`sys-btn ${seedDirty ? 'active' : ''}`}
                onClick={onReset}
                title={seedDirty ? 'Apply new seed and reset (R)' : 'Reset (R)'}
              >
                {seedDirty ? 'APPLY' : 'RESET'}
              </button>
            </>
          )}
          <span
            className="tabular"
            style={{
              fontFamily: 'var(--mono)',
              fontSize: 10.5,
              color: 'var(--tx-2)',
              minWidth: 48,
              textAlign: 'right',
            }}
          >
            T+{simTimeS.toFixed(1)}s
          </span>
        </div>
      )}

      <div className="topbar-group">
        {onOpenSelfTest && (
          <button
            type="button"
            className="sys-btn"
            onClick={onOpenSelfTest}
            title="Run live M/M/1 queueing validation in your browser"
          >
            M/M/1
          </button>
        )}
        <button
          type="button"
          className={`sys-btn ${showBubbles ? 'active' : ''}`}
          onClick={onToggleBubbles}
          title="Bubbles: toggle live diagnostic speech bubbles above nodes"
        >
          BUB
        </button>
        <button
          type="button"
          className={`sys-btn ${!reducedMotion ? 'active' : ''}`}
          onClick={onToggleMotion}
          title="FX: toggle motion & animations"
        >
          FX
        </button>
        <button
          type="button"
          className={`sys-btn ${sfxOn ? 'active' : ''}`}
          onClick={onToggleSfx}
          title="SFX: toggle procedural Web Audio sound effects (on after first click)"
        >
          SFX
        </button>
        {!conservationOk && (
          <span
            className="conservation-pill tabular bad"
            title="User-request conservation mismatch: arrivals !== succeeded + failed + dropped + inFlight"
          >
            <span className="status-dot" />
            Δ={conservationDelta}
          </span>
        )}
      </div>
    </header>
  );
}
