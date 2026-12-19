import { useEffect, useRef } from 'react';

export interface CustomCursorProps {
  reducedMotion: boolean;
}

type CursorState = 'default' | 'interactive' | 'good' | 'danger' | 'amber' | 'pressed' | 'hidden';

const SNAP_DISTANCE_PX = 400;
const SETTLE_EPS_PX = 0.05;
const SMOOTH_RATE = 24;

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

    const html = document.documentElement;
    html.classList.add('has-custom-cursor');

    let targetX = -100;
    let targetY = -100;
    let ringX = -100;
    let ringY = -100;
    let visible = false;
    let pressed = false;
    let baseState: CursorState = 'default';
    let rafId = 0;
    let lastTs = 0;

    const applyState = () => {
      const root = rootRef.current;
      if (!root) return;
      root.dataset.state =
        !visible || baseState === 'hidden' ? 'hidden' : pressed ? 'pressed' : baseState;
    };

    const writeTransforms = (x: number, y: number) => {
      if (ringRef.current) {
        ringRef.current.style.transform = `translate3d(${x}px, ${y}px, 0)`;
      }
    };

    const stopLoop = () => {
      if (rafId !== 0) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      lastTs = 0;
    };

    const tick = (ts: number) => {
      const dt = lastTs === 0 ? 1 / 60 : Math.min(0.05, Math.max(0.001, (ts - lastTs) / 1000));
      lastTs = ts;
      const alpha = reducedRef.current ? 1 : 1 - Math.exp(-SMOOTH_RATE * dt);
      ringX += (targetX - ringX) * alpha;
      ringY += (targetY - ringY) * alpha;

      if (Math.hypot(targetX - ringX, targetY - ringY) < SETTLE_EPS_PX) {
        ringX = targetX;
        ringY = targetY;
        writeTransforms(ringX, ringY);
        stopLoop();
        return;
      }

      writeTransforms(ringX, ringY);
      rafId = window.requestAnimationFrame(tick);
    };

    const ensureLoop = () => {
      if (rafId === 0) {
        lastTs = 0;
        rafId = window.requestAnimationFrame(tick);
      }
    };

    const hide = () => {
      visible = false;
      pressed = false;
      stopLoop();
      applyState();
    };

    const onMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') {
        html.classList.remove('has-custom-cursor');
        hide();
        return;
      }
      if (e.pointerType !== 'mouse') return;

      html.classList.add('has-custom-cursor');
      targetX = e.clientX;
      targetY = e.clientY;
      pressed = (e.buttons & 1) !== 0;

      if (!visible || Math.hypot(targetX - ringX, targetY - ringY) > SNAP_DISTANCE_PX) {
        visible = true;
        ringX = targetX;
        ringY = targetY;
        writeTransforms(ringX, ringY);
      } else {
        ensureLoop();
      }

      if (coreRef.current) {
        coreRef.current.style.transform = `translate3d(${targetX}px, ${targetY}px, 0)`;
      }

      baseState = classifyTarget(e.target);
      applyState();
    };

    const onDown = (e: PointerEvent) => {
      if (e.pointerType === 'touch') {
        html.classList.remove('has-custom-cursor');
        hide();
        return;
      }
      if (e.pointerType !== 'mouse') return;
      pressed = true;
      baseState = classifyTarget(e.target);
      applyState();
    };

    const onUp = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      pressed = (e.buttons & 1) !== 0;
      baseState = classifyTarget(e.target);
      applyState();
    };

    const onVisibility = () => {
      if (document.hidden) hide();
    };

    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerdown', onDown, { passive: true });
    window.addEventListener('pointerup', onUp, { passive: true });
    window.addEventListener('pointercancel', hide, { passive: true });
    window.addEventListener('blur', hide);
    document.addEventListener('mouseleave', hide);
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      stopLoop();
      html.classList.remove('has-custom-cursor');
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', hide);
      window.removeEventListener('blur', hide);
      document.removeEventListener('mouseleave', hide);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  // Outer refs only receive translate3d; inner nodes own scale/rotate/color transitions.
  return (
    <div ref={rootRef} className="nc-cursor-root" data-state="hidden" aria-hidden="true">
      <div ref={ringRef} className="nc-cursor-ring">
        <svg className="nc-cursor-ring-svg" viewBox="0 0 26 26" width={26} height={26} fill="none">
          <path d="M2 8V2H8" stroke="currentColor" strokeWidth={1.6} />
          <path d="M18 2H24V8" stroke="currentColor" strokeWidth={1.6} />
          <path d="M24 18V24H18" stroke="currentColor" strokeWidth={1.6} />
          <path d="M8 24H2V18" stroke="currentColor" strokeWidth={1.6} />
        </svg>
      </div>
      <div ref={coreRef} className="nc-cursor-core">
        <div className="nc-cursor-core-dot" />
      </div>
    </div>
  );
}
