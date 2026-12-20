import { useRef, useState } from 'react';
import type { ActiveFault, NodeKind } from '../../sim';
import { RangeSlider } from './Controls';

export interface ChaosPanelProps {
  baseRate: number;
  onBaseRateChange: (rate: number) => void;
  simTimeS: number;
  isPlaying?: boolean;
  activeFaults: ActiveFault[];
  customMode?: boolean;
  hasDns?: boolean;
  hasWaf?: boolean;
  hasTls?: boolean;
  hasLb?: boolean;
  apiCount?: number;
  hasCache: boolean;
  hasDb: boolean;
  hasServer?: boolean;
  hasExternal: boolean;
  hasWafOn?: boolean;
  hasWafUp?: boolean;
  hasTlsUp?: boolean;
  hasRlOn?: boolean;
  onToggleNode?: (kind: Exclude<NodeKind, 'source' | 'api'>) => void;
  onAddApiNode?: () => void;
  onInjectDdos: () => void;
  onInjectCredStuffing?: (targetNodeId?: string) => void;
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
  isPlaying = true,
  activeFaults,
  customMode = false,
  hasDns = false,
  hasWaf = false,
  hasTls = false,
  hasLb = false,
  apiCount = 1,
  hasCache,
  hasDb,
  hasServer = false,
  hasExternal,
  hasWafOn = false,
  hasWafUp = true,
  hasTlsUp = true,
  hasRlOn = false,
  onToggleNode,
  onAddApiNode,
  onInjectDdos,
  onInjectCredStuffing,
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
  const hasCredStuffing = activeFaults.some((f) => f.kind === 'cred-stuffing');
  const hasStorm = activeFaults.some((f) => f.kind === 'retry-storm');
  const hasDbSlow = activeFaults.some((f) => f.kind === 'latency' && f.nodeId === 'db' && f.magnitude > 1);
  const hasExtSlow = activeFaults.some((f) => f.kind === 'latency' && f.nodeId === 'external' && f.magnitude > 1);
  const hasApiCrash = activeFaults.some(
    (f) => f.kind === 'crash' && (f.nodeId?.startsWith('api-') ?? false),
  );

  return (
    <aside className="side-panel" aria-label="Chaos injectors">
      {customMode && (
        <div className="arch-panel-card">
          <div className="sec-bar">
            <span className="idx idx-arch">00</span>
            <span style={{ color: '#e8b85f' }}>Architect</span>
            <span className="rule" />
          </div>
          <div className="arch-grid">
            <button
              type="button"
              className={`arch-btn ${hasDns ? 'is-present' : ''}`}
              onClick={() => onToggleNode?.('dns')}
            >
              <span>{hasDns ? '− DNS' : '+ DNS'}</span>
              <span>{hasDns ? 'ON' : 'OFF'}</span>
            </button>
            <button
              type="button"
              className={`arch-btn ${hasWaf ? 'is-present' : ''}`}
              onClick={() => onToggleNode?.('waf')}
            >
              <span>{hasWaf ? '− WAF' : '+ WAF'}</span>
              <span>{hasWaf ? 'ON' : 'OFF'}</span>
            </button>
            <button
              type="button"
              className={`arch-btn ${hasLb ? 'is-present' : ''}`}
              onClick={() => onToggleNode?.('lb')}
            >
              <span>{hasLb ? '− LB' : '+ LB'}</span>
              <span>{hasLb ? 'ON' : 'OFF'}</span>
            </button>
            <button
              type="button"
              className="arch-btn is-present"
              disabled={apiCount >= 6}
              onClick={() => onAddApiNode?.()}
              title="Add another API worker node (up to 6)"
            >
              <span>+ API</span>
              <span className="tabular">{apiCount}/6</span>
            </button>
            <button
              type="button"
              className={`arch-btn ${hasCache ? 'is-present' : ''}`}
              onClick={() => onToggleNode?.('cache')}
            >
              <span>{hasCache ? '− CACHE' : '+ CACHE'}</span>
              <span>{hasCache ? 'ON' : 'OFF'}</span>
            </button>
            <button
              type="button"
              className={`arch-btn ${hasDb ? 'is-present' : ''}`}
              onClick={() => onToggleNode?.('db')}
            >
              <span>{hasDb ? '− DB' : '+ DB'}</span>
              <span>{hasDb ? 'ON' : 'OFF'}</span>
            </button>
            <button
              type="button"
              className={`arch-btn ${hasTls ? 'is-present' : ''}`}
              onClick={() => onToggleNode?.('encryption')}
            >
              <span>{hasTls ? '− TLS' : '+ TLS'}</span>
              <span>{hasTls ? 'ON' : 'OFF'}</span>
            </button>
            <button
              type="button"
              className={`arch-btn ${hasServer ? 'is-present' : ''}`}
              onClick={() => onToggleNode?.('server')}
            >
              <span>{hasServer ? '− SRV' : '+ SRV'}</span>
              <span>{hasServer ? 'ON' : 'OFF'}</span>
            </button>
            <button
              type="button"
              className={`arch-btn ${hasExternal ? 'is-present' : ''}`}
              style={{ gridColumn: '1 / -1' }}
              onClick={() => onToggleNode?.('external')}
            >
              <span>{hasExternal ? '− PAY (3RD PARTY)' : '+ PAY (3RD PARTY)'}</span>
              <span>{hasExternal ? 'ON' : 'OFF'}</span>
            </button>
          </div>
          {onInjectCredStuffing && (() => {
            const wafActive = hasWaf && hasWafOn && hasWafUp;
            const wafDown = hasWaf && hasWafOn && !hasWafUp;
            const tlsActive = hasTls && hasTlsUp;
            const tlsDown = hasTls && !hasTlsUp;
            const noteCls = wafActive ? 'is-waf' : tlsActive ? 'is-tls' : 'is-exposed';
            const noteText = wafActive
              ? 'WAF blocking stealer at edge'
              : tlsActive
                ? wafDown
                  ? 'WAF crashed — TLS hides reads, load still hits'
                  : 'TLS hides reads — enable WAF to stop load'
                : tlsDown
                  ? 'Auth TLS crashed — stealer can read passwords!'
                  : wafDown
                    ? 'WAF crashed — stealer can read passwords!'
                    : 'No Auth TLS — stealer can read passwords!';
            return (
              <div className="custom-stealer-strip">
                <div className="custom-stealer-head">
                  <span>STEALER</span>
                  <span className="tabular">
                    <em className={wafActive ? 'is-on' : ''}>WAF</em> ·{' '}
                    <em className={tlsActive ? 'is-on' : ''}>TLS</em> ·{' '}
                    <em className={hasRlOn ? 'is-on' : ''}>RL</em>
                  </span>
                </div>
                <div className="custom-stealer-targets">
                  {[
                    { id: 'tls', label: 'TLS', show: hasTls },
                    { id: 'waf', label: 'WAF', show: hasWaf },
                    { id: 'api-1', label: 'API-1', show: apiCount > 0 },
                    { id: 'server', label: 'SRV', show: hasServer },
                    { id: 'db', label: 'DB', show: hasDb },
                  ]
                    .filter((t) => t.show)
                    .map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        className="sys-btn danger"
                        style={{ height: 22, padding: '0 6px', fontSize: 9 }}
                        disabled={!isPlaying}
                        title={isPlaying ? `Target Password Stealer at ${t.label}` : 'Press Play to inject timed faults'}
                        onClick={() => fire(`cred-${t.id}`, () => onInjectCredStuffing(t.id))}
                      >
                        {t.label}
                      </button>
                    ))}
                </div>
                <div className={`custom-stealer-note ${noteCls}`}>{noteText}</div>
              </div>
            );
          })()}
        </div>
      )}

      <div className="sec-bar">
        <span className="idx">01</span>
        <span>Chaos Lab</span>
        <span className="rule" />
      </div>

      <p className="starter-hint">
        Try: press <strong>DDoS Bot Flood</strong>, then switch on <strong>Rate Limiter</strong> or <strong>WAF</strong>.
      </p>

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
        <span className="panel-sub-lbl">
          FAULT INJECTORS{!isPlaying ? ' · PAUSED' : ''}
        </span>

        <button
          type="button"
          className={`chaos-btn ${hasDdos ? 'is-active' : ''} ${firingId === 'ddos' ? 'is-firing' : ''}`}
          disabled={!isPlaying}
          title={isPlaying ? 'Inject +250 rps DDoS bot wave for 12s' : 'Press Play to inject timed faults'}
          onClick={() => fire('ddos', onInjectDdos)}
        >
          <span className="chaos-btn-left">
            <svg
              viewBox="0 0 12 12"
              width={13}
              height={13}
              shapeRendering="crispEdges"
              aria-hidden="true"
              style={{ flexShrink: 0 }}
            >
              <rect x={2} y={0} width={1.5} height={2.5} fill="#f43f5e" />
              <rect x={8.5} y={0} width={1.5} height={2.5} fill="#f43f5e" />
              <rect x={2} y={2.5} width={8} height={6} fill="#361322" />
              <rect x={3} y={4} width={6} height={3} fill="#0b0710" />
              <rect x={4} y={4.8} width={1.5} height={1.4} fill="#f472b6" />
              <rect x={6.5} y={4.8} width={1.5} height={1.4} fill="#f472b6" />
              <rect x={3} y={8.5} width={2} height={2} fill="#6e1d3b" />
              <rect x={7} y={8.5} width={2} height={2} fill="#6e1d3b" />
            </svg>
            <span>DDoS Bot Flood</span>
          </span>
          <span className="mag">+250 rps</span>
        </button>

        {onInjectCredStuffing && (
          <button
            type="button"
            className={`chaos-btn ${hasCredStuffing ? 'is-active' : ''} ${firingId === 'cred' ? 'is-firing' : ''}`}
            disabled={!isPlaying}
            title={isPlaying ? 'Inject +180 rps Password Stealer wave for 12s' : 'Press Play to inject timed faults'}
            onClick={() => fire('cred', onInjectCredStuffing)}
          >
            <span className="chaos-btn-left">
              <svg
                viewBox="0 0 12 12"
                width={13}
                height={13}
                shapeRendering="crispEdges"
                aria-hidden="true"
                style={{ flexShrink: 0 }}
              >
                <rect x={3} y={1} width={6} height={2} fill="#59203c" />
                <rect x={2} y={3} width={8} height={5} fill="#3b162a" />
                <rect x={3} y={4} width={6} height={3} fill="#0d0812" />
                <rect x={4} y={5} width={1.6} height={1.2} fill="#ff2e4c" />
                <rect x={6.4} y={5} width={1.6} height={1.2} fill="#ff2e4c" />
                <rect x={2} y={8} width={8} height={2} fill="#c82842" />
              </svg>
              <span>Password Stealer</span>
            </span>
            <span className="mag">+180 rps</span>
          </button>
        )}

        <button
          type="button"
          className={`chaos-btn ${hasStorm ? 'is-active' : ''} ${firingId === 'storm' ? 'is-firing' : ''}`}
          disabled={!isPlaying}
          title={isPlaying ? 'Trigger blind retry storm for 15s' : 'Press Play to inject timed faults'}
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
            disabled={!isPlaying}
            title={isPlaying ? 'Slow DB by 25× for 12s' : 'Press Play to inject timed faults'}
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
            disabled={!isPlaying}
            title={isPlaying ? 'Slow external payment API by 20× for 12s' : 'Press Play to inject timed faults'}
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
          disabled={!isPlaying}
          title={isPlaying ? 'Crash an API node for 10s' : 'Press Play to inject timed faults'}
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
            disabled={!isPlaying}
            title={isPlaying ? 'Expire hot cache and spike DB ×6' : 'Press Play to inject timed faults'}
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
