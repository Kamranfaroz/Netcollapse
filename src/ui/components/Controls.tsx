import { useEffect, useId, useRef, useState } from 'react';

export interface ToggleSwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  badge?: string;
  accent?: 'ok' | 'ac';
}

export function ToggleSwitch({
  checked,
  onChange,
  label,
  badge,
  accent = 'ok',
}: ToggleSwitchProps) {
  const id = useId();
  return (
    <label
      htmlFor={id}
      className={`hw-toggle ${checked ? 'is-on' : ''} accent-${accent}`}
    >
      <input
        id={id}
        type="checkbox"
        className="sr-only"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className="hw-toggle-left">
        <span className="hw-toggle-track" aria-hidden="true">
          <span className="hw-toggle-led" />
          <span className="hw-toggle-thumb" />
        </span>
        <span className="hw-toggle-label">{label}</span>
      </span>
      {badge !== undefined && (
        <span className="hw-toggle-badge tabular">{badge}</span>
      )}
    </label>
  );
}

export interface RangeSliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  displayValue: string;
  onChange: (value: number) => void;
  accent?: 'ac' | 'ok' | 'crit';
  disabled?: boolean;
  ariaLabel?: string;
}

export function RangeSlider({
  label,
  value,
  min,
  max,
  step,
  displayValue,
  onChange,
  accent = 'ac',
  disabled = false,
  ariaLabel,
}: RangeSliderProps) {
  const [dragging, setDragging] = useState(false);
  const ratio = max > min ? Math.max(0, Math.min(1, (value - min) / (max - min))) : 0;

  return (
    <div className={`hw-slider accent-${accent} ${dragging ? 'is-dragging' : ''} ${disabled ? 'is-disabled' : ''}`}>
      <div className="hw-slider-head">
        <span className="hw-slider-label">{label}</span>
        <span className="hw-slider-val tabular">{displayValue}</span>
      </div>
      <div className="hw-slider-control">
        <div className="hw-slider-track" aria-hidden="true">
          <div
            className="hw-slider-fill"
            style={{ transform: `scaleX(${ratio.toFixed(4)})` }}
          />
          <div className="hw-slider-ticks">
            <i />
            <i />
            <i />
            <i className="is-mid" />
            <i />
            <i />
            <i />
          </div>
        </div>
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          disabled={disabled}
          aria-label={ariaLabel ?? label}
          onPointerDown={() => setDragging(true)}
          onPointerUp={() => setDragging(false)}
          onPointerCancel={() => setDragging(false)}
          onBlur={() => setDragging(false)}
          onChange={(e) => onChange(Number(e.target.value))}
          className="hw-slider-input"
        />
      </div>
    </div>
  );
}

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
}

export interface SegmentedControlProps<T extends string> {
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  ariaLabel: string;
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
}: SegmentedControlProps<T>) {
  const activeIdx = Math.max(
    0,
    options.findIndex((o) => o.value === value),
  );
  const count = Math.max(1, options.length);

  return (
    <div
      className="hw-seg"
      role="radiogroup"
      aria-label={ariaLabel}
      style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}
    >
      <span
        className="hw-seg-indicator"
        aria-hidden="true"
        style={{
          width: `${100 / count}%`,
          transform: `translateX(${activeIdx * 100}%)`,
        }}
      />
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={active}
            className={`hw-seg-btn ${active ? 'is-active' : ''}`}
            onClick={() => onChange(opt.value)}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

export interface SelectOption<T extends string> {
  value: T;
  label: string;
  meta?: string;
}

export interface CustomSelectProps<T extends string> {
  options: readonly SelectOption<T>[];
  value: T;
  onChange: (value: T) => void;
  ariaLabel: string;
}

export function CustomSelect<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
}: CustomSelectProps<T>) {
  const [open, setOpen] = useState(false);
  const [highlightIdx, setHighlightIdx] = useState(0);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const listId = useId();

  const selectedIdx = Math.max(
    0,
    options.findIndex((o) => o.value === value),
  );
  const selected = options[selectedIdx] ?? options[0];

  useEffect(() => {
    if (!open) return;
    setHighlightIdx(selectedIdx);

    const onPointerDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setHighlightIdx((i) => (i + 1) % options.length);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setHighlightIdx((i) => (i - 1 + options.length) % options.length);
      } else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        const opt = options[highlightIdx];
        if (opt) onChange(opt.value);
        setOpen(false);
      }
    };

    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, options, highlightIdx, selectedIdx, onChange]);

  return (
    <div ref={rootRef} className={`preset-dd ${open ? 'is-open' : ''}`}>
      <button
        type="button"
        className="preset-dd-trigger"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => setOpen((o) => !o)}
      >
        <span>{selected?.label ?? value}</span>
        <svg
          className="preset-dd-chevron"
          viewBox="0 0 12 12"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M2.5 4.5L6 8L9.5 4.5"
            stroke="currentColor"
            strokeWidth={1.5}
            strokeLinecap="square"
          />
        </svg>
      </button>

      {open && (
        <div
          id={listId}
          role="listbox"
          aria-label={ariaLabel}
          className="preset-dd-menu"
        >
          {options.map((opt, idx) => {
            const isSelected = opt.value === value;
            const isHighlighted = idx === highlightIdx;
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={isSelected}
                className={`preset-dd-item ${isSelected ? 'is-selected' : ''} ${isHighlighted ? 'is-highlighted' : ''}`}
                onMouseEnter={() => setHighlightIdx(idx)}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
              >
                <span className="preset-dd-title">{opt.label}</span>
                {opt.meta && <span className="preset-dd-meta">{opt.meta}</span>}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
