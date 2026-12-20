import { useRef } from 'react';
import { playHoverSfx, playUiAckSfx, unlockSfx } from '../sfx';
import { CustomSelect, type SelectOption } from './Controls';

export type AppMode = 'sandbox' | 'custom' | 'incident' | 'replay';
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

export interface TopBarProps {
  mode: AppMode;
  onModeChange: (mode: AppMode) => void;
  onGoHome: () => void;
  preset: PresetKey;
  onPresetChange: (preset: PresetKey) => void;
  isPlaying: boolean;
  onTogglePlay: () => void;
  onStep: () => void;
  speed: number;
  onSpeedChange: (speed: number) => void;
  seed: string;
  onSeedChange: (seed: string) => void;
  onReset: () => void;
  simTimeS: number;
  showBubbles: boolean;
  onToggleBubbles: () => void;
  reducedMotion: boolean;
  onToggleMotion: () => void;
  sfxOn: boolean;
  onToggleSfx: () => void;
  conservationDelta: number;
}

const SPEEDS = [0.5, 1, 2, 4];

export function TopBar({
  mode,
  onModeChange,
  onGoHome,
  preset,
  onPresetChange,
  isPlaying,
  onTogglePlay,
  onStep,
  speed,
  onSpeedChange,
  seed,
  onSeedChange,
  onReset,
  simTimeS,
  showBubbles,
  onToggleBubbles,
  reducedMotion,
  onToggleMotion,
  sfxOn,
  onToggleSfx,
  conservationDelta,
}: TopBarProps) {
  const conservationOk = conservationDelta === 0;
  const brandBadgeRef = useRef<HTMLSpanElement | null>(null);

  const handleGoHome = () => {
    unlockSfx();
    playUiAckSfx();
    if (!reducedMotion && brandBadgeRef.current) {
      brandBadgeRef.current.animate(
        [
          { transform: 'scale(0.88)' },
          { transform: 'scale(1.12)' },
          { transform: 'scale(1)' },
        ],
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
          className="brand-btn"
          onClick={handleGoHome}
          onPointerEnter={(e) => {
            if (e.pointerType === 'mouse') playHoverSfx('waf');
          }}
          title="Return to Sandbox home"
          aria-label="NetCollapse home"
        >
          <span ref={brandBadgeRef} className="brand-idx" aria-hidden="true">
            NC
          </span>
          <span className="brand-word">
            <span className="brand-net">NET</span>
            <span className="brand-collapse">COLLAPSE</span>
          </span>
          <span className="brand-underline" aria-hidden="true" />
        </button>

        <button
          type="button"
          className={`sys-btn ${mode === 'sandbox' ? 'active' : ''}`}
          onClick={() => onModeChange('sandbox')}
        >
          Sandbox
        </button>
        <button
          type="button"
          className={`sys-btn ${mode === 'incident' ? 'active' : ''}`}
          onClick={() => onModeChange('incident')}
        >
          Incident
        </button>
        <button
          type="button"
          className={`sys-btn ${mode === 'replay' ? 'active' : ''}`}
          onClick={() => onModeChange('replay')}
        >
          Replay
        </button>

        <span className="topbar-sep" aria-hidden="true" />

        <button
          type="button"
          className={`sys-btn custom-tab ${mode === 'custom' ? 'active' : ''}`}
          onClick={() => onModeChange('custom')}
          title="Open editable Custom Architecture Builder"
        >
          ◆ Custom
        </button>

        {mode === 'sandbox' && (
          <CustomSelect
            ariaLabel="Architecture preset"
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
      </div>

      {(mode === 'sandbox' || mode === 'custom') && (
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
          <input
            type="text"
            className="sys-input tabular"
            aria-label="PRNG Seed"
            value={seed}
            placeholder="seed"
            onChange={(e) => onSeedChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') onReset();
            }}
          />
          <button type="button" className="sys-btn" onClick={onReset} title="Reset (R)">
            RESET
          </button>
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
        <button
          type="button"
          className={`sys-btn ${showBubbles ? 'active' : ''}`}
          onClick={onToggleBubbles}
          title="Toggle live diagnostic bubbles"
        >
          BUB
        </button>
        <button
          type="button"
          className={`sys-btn ${!reducedMotion ? 'active' : ''}`}
          onClick={onToggleMotion}
          title="Toggle motion"
        >
          FX
        </button>
        <button
          type="button"
          className={`sys-btn ${sfxOn ? 'active' : ''}`}
          onClick={onToggleSfx}
          title="Toggle procedural sound effects"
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
