import { useEffect, useRef } from 'react';

export interface CustomCursorProps {
  reducedMotion: boolean;
}

type CursorState = 'default' | 'interactive' | 'good' | 'danger' | 'amber' | 'pressed' | 'hidden';

function classifyTarget(target: EventTarget | null): CursorState {
  if (!(target instanceof Element)) return 'default';
  if (
    target.closest(
      'input[type="text"], input[type="search"], input[type="number"], textarea, [contenteditable="true"]',
    )
  ) {
    return 'hidden';
  }
  if (target.closest('.sys-btn.danger, .chaos-btn')) return 'danger';
  if (target.closest('.sys-btn.good')) return 'good';
  if (target.closest('.custom-tab, .arch-btn')) return 'amber';
  if (
    target.closest(
      'button, a, [role="button"], [role="option"], [role="radio"], label, select, .hit-body, .hw-slider-input',
    )
  ) {
    return 'interactive';
  }
  return 'default';
}

export function CustomCursor({ reducedMotion }: CustomCursorProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const coreRef = useRef<HTMLDivElement | null>(null);
  const ringRef = useRef<HTMLDivElement | null>(null);
  const reducedRef = useRef(reducedMotion);
  reducedRef.current = reducedMotion;

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(hover: hover) and (pointer: fine)');
    if (!mq.matches) return;

    document.documentElement.classList.add('has-custom-cursor');

    let targetX = -100;
    let targetY = -100;
    let ringX = -100;
    let ringY = -100;
    let visible = false;
    let pressed = false;
    let baseState: CursorState = 'default';
    let rafId = 0;

    const applyState = () => {
      if (!rootRef.current) return;
      if (!visible || baseState === 'hidden') {
        rootRef.current.dataset.state = 'hidden';
      } else if (pressed) {
        rootRef.current.dataset.state = 'pressed';
      } else {
        rootRef.current.dataset.state = baseState;
      }
    };

    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      targetX = e.clientX;
      targetY = e.clientY;
      if (!visible) {
        visible = true;
        ringX = targetX;
        ringY = targetY;
      }
      baseState = classifyTarget(e.target);
      applyState();

      if (coreRef.current) {
        coreRef.current.style.transform = `translate3d(${targetX.toFixed(1)}px, ${targetY.toFixed(1)}px, 0)`;
      }
    };

    const onDown = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      pressed = true;
      baseState = classifyTarget(e.target);
      applyState();
    };

    const onUp = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      pressed = false;
      baseState = classifyTarget(e.target);
      applyState();
    };

    const onLeave = () => {
      visible = false;
      applyState();
    };

    const tick = () => {
      const lerp = reducedRef.current ? 1 : 0.24;
      ringX += (targetX - ringX) * lerp;
      ringY += (targetY - ringY) * lerp;
      if (ringRef.current) {
        ringRef.current.style.transform = `translate3d(${ringX.toFixed(1)}px, ${ringY.toFixed(1)}px, 0)`;
      }
      rafId = window.requestAnimationFrame(tick);
    };

    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerdown', onDown, { passive: true });
    window.addEventListener('pointerup', onUp, { passive: true });
    document.addEventListener('pointerleave', onLeave);
    rafId = window.requestAnimationFrame(tick);

    return () => {
      document.documentElement.classList.remove('has-custom-cursor');
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointerup', onUp);
      document.removeEventListener('pointerleave', onLeave);
      window.cancelAnimationFrame(rafId);
    };
  }, []);

  return (
    <div ref={rootRef} className="nc-cursor-root" data-state="hidden" aria-hidden="true">
      <div ref={ringRef} className="nc-cursor-ring">
        <svg viewBox="0 0 26 26" width={26} height={26} fill="none">
          <path d="M2 8V2H8" stroke="currentColor" strokeWidth={1.6} />
          <path d="M18 2H24V8" stroke="currentColor" strokeWidth={1.6} />
          <path d="M24 18V24H18" stroke="currentColor" strokeWidth={1.6} />
          <path d="M8 24H2V18" stroke="currentColor" strokeWidth={1.6} />
        </svg>
      </div>
      <div ref={coreRef} className="nc-cursor-core" />
    </div>
  );
}
