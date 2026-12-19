import { useId, useState } from 'react';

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
