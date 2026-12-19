import type { ActiveFault } from '../../sim';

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
}: ChaosPanelProps) {
  return (
    <aside className="side-panel" aria-label="Chaos injectors">
      <div className="sec-bar">
        <span className="idx">01</span>
        <span>Chaos Lab</span>
        <span className="rule" />
      </div>

      <div className="panel-block">
        <div className="panel-row">
          <span>TRAFFIC RATE</span>
          <span className="tabular" style={{ color: 'var(--tx)', fontWeight: 700 }}>
            {baseRate.toFixed(0)} rps
          </span>
        </div>
        <input
          className="range-input"
          type="range"
          min={5}
          max={260}
          step={5}
          value={baseRate}
          aria-label="Base arrival rate RPS"
          onChange={(e) => onBaseRateChange(Number(e.target.value))}
        />
      </div>

      <div className="panel-block">
        <span style={{ fontFamily: 'var(--mono)', fontSize: 9.5, letterSpacing: '0.1em', color: 'var(--dim)' }}>
          FAULT INJECTORS
        </span>

        <button type="button" className="chaos-btn" onClick={onInjectDdos}>
          <span>DDoS Bot Flood</span>
          <span className="mag">+250 rps</span>
        </button>

        <button type="button" className="chaos-btn" onClick={onInjectRetryStorm}>
          <span>Retry Storm</span>
          <span className="mag">blind ×3</span>
        </button>

        {hasDb && (
          <button
            type="button"
            className="chaos-btn"
            onClick={() => onInjectLatencySpike('db', 8)}
          >
            <span>DB Latency Spike</span>
            <span className="mag">×8 / 12s</span>
          </button>
        )}

        {hasExternal && (
          <button
            type="button"
            className="chaos-btn"
            onClick={() => onInjectLatencySpike('external', 10)}
          >
            <span>Payment Slow</span>
            <span className="mag">×10 / 12s</span>
          </button>
        )}

        <button type="button" className="chaos-btn" onClick={onInjectCrashApi}>
          <span>Crash API Node</span>
          <span className="mag">10s</span>
        </button>

        {hasCache && (
          <button type="button" className="chaos-btn" onClick={onInjectCacheExpire}>
            <span>Expire Hot Cache</span>
            <span className="mag">stampede</span>
          </button>
        )}
      </div>

      <div className="panel-block" style={{ borderBottom: 0 }}>
        <span style={{ fontFamily: 'var(--mono)', fontSize: 9.5, letterSpacing: '0.1em', color: 'var(--dim)' }}>
          ACTIVE FAULTS ({activeFaults.length})
        </span>
        {activeFaults.length === 0 ? (
          <span style={{ fontFamily: 'var(--mono)', fontSize: 10, color: 'var(--dim)' }}>
            Nominal — no active injections
          </span>
        ) : (
          activeFaults.map((f) => {
            const left = Math.max(0, f.endsAtS - simTimeS);
            return (
              <div key={f.id} className="fault-pill tabular">
                <span>
                  {f.kind.toUpperCase()}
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
