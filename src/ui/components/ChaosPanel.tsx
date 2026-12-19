import { useRef, useState } from 'react';
import type { ActiveFault } from '../../sim';
import { RangeSlider } from './Controls';

export interface ChaosPanelProps {
  baseRate: number;
  onBaseRateChange: (rate: number) => void;
  simTimeS: number;
  activeFaults: ActiveFault[];
  hasCache: boolean;
  hasDb: boolean;
  hasExternal: boolean;
  onInjectDdos: () => void;
  onInjectRetryStorm: () => void;
  onInjectLatencySpike: (nodeId: string, factor: number) => void;
  onInjectCrashApi: () => void;
  onInjectCacheExpire: () => void;
  onClearAllFaults: () => void;
}

export function ChaosPanel({
  baseRate,
  onBaseRateChange,
  simTimeS,
  activeFaults,
  hasCache,
  hasDb,
  hasExternal,
  onInjectDdos,
  onInjectRetryStorm,
  onInjectLatencySpike,
  onInjectCrashApi,
  onInjectCacheExpire,
  onClearAllFaults,
}: ChaosPanelProps) {
  const [firingId, setFiringId] = useState<string | null>(null);
  const fireTimerRef = useRef<number | null>(null);

  const fire = (id: string, fn: () => void) => {
    fn();
    setFiringId(id);
    if (fireTimerRef.current !== null) window.clearTimeout(fireTimerRef.current);
    fireTimerRef.current = window.setTimeout(() => setFiringId(null), 240);
  };

  const hasDdos = activeFaults.some((f) => f.kind === 'ddos');
  const hasStorm = activeFaults.some((f) => f.kind === 'retry-storm');
  const hasDbSlow = activeFaults.some((f) => f.kind === 'latency' && f.nodeId === 'db' && f.magnitude > 1);
  const hasExtSlow = activeFaults.some((f) => f.kind === 'latency' && f.nodeId === 'external' && f.magnitude > 1);
  const hasApiCrash = activeFaults.some((f) => f.kind === 'crash');

  return (
    <aside className="side-panel" aria-label="Chaos injectors">
      <div className="sec-bar">
        <span className="idx">01</span>
        <span>Chaos Lab</span>
        <span className="rule" />
      </div>

      <div className="panel-block">
        <RangeSlider
          label="TRAFFIC RATE"
          value={baseRate}
          min={5}
          max={260}
          step={5}
          displayValue={`${baseRate.toFixed(0)} rps`}
          accent="ac"
          ariaLabel="Base arrival rate RPS"
          onChange={onBaseRateChange}
        />
      </div>

      <div className="panel-block">
        <span style={{ fontFamily: 'var(--mono)', fontSize: 9.5, letterSpacing: '0.1em', color: 'var(--dim)' }}>
          FAULT INJECTORS
        </span>

        <button
          type="button"
          className={`chaos-btn ${hasDdos ? 'is-active' : ''} ${firingId === 'ddos' ? 'is-firing' : ''}`}
          onClick={() => fire('ddos', onInjectDdos)}
        >
          <span className="chaos-btn-left">
            <span className="chaos-dot" aria-hidden="true" />
            <span>DDoS Bot Flood</span>
          </span>
          <span className="mag">+250 rps</span>
        </button>

        <button
          type="button"
          className={`chaos-btn ${hasStorm ? 'is-active' : ''} ${firingId === 'storm' ? 'is-firing' : ''}`}
          onClick={() => fire('storm', onInjectRetryStorm)}
        >
          <span className="chaos-btn-left">
            <span className="chaos-dot" aria-hidden="true" />
            <span>Retry Storm</span>
          </span>
          <span className="mag">blind ×25</span>
        </button>

        {hasDb && (
          <button
            type="button"
            className={`chaos-btn ${hasDbSlow ? 'is-active' : ''} ${firingId === 'db' ? 'is-firing' : ''}`}
            onClick={() => fire('db', () => onInjectLatencySpike('db', 25))}
          >
            <span className="chaos-btn-left">
              <span className="chaos-dot" aria-hidden="true" />
              <span>DB Latency Spike</span>
            </span>
            <span className="mag">×25 / 12s</span>
          </button>
        )}

        {hasExternal && (
          <button
            type="button"
            className={`chaos-btn ${hasExtSlow ? 'is-active' : ''} ${firingId === 'ext' ? 'is-firing' : ''}`}
            onClick={() => fire('ext', () => onInjectLatencySpike('external', 20))}
          >
            <span className="chaos-btn-left">
              <span className="chaos-dot" aria-hidden="true" />
              <span>Payment Slow</span>
            </span>
            <span className="mag">×20 / 12s</span>
          </button>
        )}

        <button
          type="button"
          className={`chaos-btn ${hasApiCrash ? 'is-active' : ''} ${firingId === 'crash' ? 'is-firing' : ''}`}
          onClick={() => fire('crash', onInjectCrashApi)}
        >
          <span className="chaos-btn-left">
            <span className="chaos-dot" aria-hidden="true" />
            <span>Crash API Node</span>
          </span>
          <span className="mag">10s</span>
        </button>

        {hasCache && (
          <button
            type="button"
            className={`chaos-btn ${firingId === 'cache' ? 'is-firing' : ''}`}
            onClick={() => fire('cache', onInjectCacheExpire)}
          >
            <span className="chaos-btn-left">
              <span className="chaos-dot" aria-hidden="true" />
              <span>Cache Stampede</span>
            </span>
            <span className="mag">exp + DB ×6</span>
          </button>
        )}
      </div>

      <div className="panel-block" style={{ borderBottom: 0 }}>
        <div className="panel-row">
          <span style={{ fontFamily: 'var(--mono)', fontSize: 9.5, letterSpacing: '0.1em', color: 'var(--dim)' }}>
            ACTIVE FAULTS ({activeFaults.length})
          </span>
          {activeFaults.length > 0 && (
            <button
              type="button"
              className="sys-btn good"
              style={{ height: 22, padding: '0 7px', fontSize: 9.5 }}
              onClick={onClearAllFaults}
            >
              CLEAR ALL
            </button>
          )}
        </div>
        {activeFaults.length === 0 ? (
          <span style={{ fontFamily: 'var(--mono)', fontSize: 10, color: 'var(--dim)' }}>
            Nominal — no active injections
          </span>
        ) : (
          activeFaults.map((f) => {
            const left = Math.max(0, f.endsAtS - simTimeS);
            const label = f.magnitude < 1 && f.kind === 'latency' ? 'BOOST' : f.kind.toUpperCase();
            return (
              <div
                key={f.id}
                className="fault-pill tabular"
                style={
                  label === 'BOOST'
                    ? { borderColor: 'rgba(110, 231, 168, 0.5)', color: 'var(--ok)', background: 'rgba(110, 231, 168, 0.08)' }
                    : undefined
                }
              >
                <span>
                  {label}
                  {f.nodeId ? ` [${f.nodeId}]` : ''}
                </span>
                <span>{left.toFixed(1)}s</span>
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
}
