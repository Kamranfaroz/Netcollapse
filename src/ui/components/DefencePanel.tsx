import type { Defences, DefencesPatch, RetryPolicy } from '../../sim';

export interface DefencePanelProps {
  defences: Defences;
  hasWaf: boolean;
  hasCache: boolean;
  hasDb: boolean;
  hasExternal: boolean;
  onPatch: (patch: DefencesPatch) => void;
}

export function DefencePanel({
  defences,
  hasWaf,
  hasCache,
  hasDb,
  hasExternal,
  onPatch,
}: DefencePanelProps) {
  const rl = defences.rateLimiter;
  const waf = defences.waf;
  const scaler = defences.autoScaler;
  const dbCb = defences.circuitBreakers?.find((c) => c.targetNodeId === 'db');
  const extCb = defences.circuitBreakers?.find((c) => c.targetNodeId === 'external');

  const toggleBreaker = (targetNodeId: string, enabled: boolean) => {
    const list = (defences.circuitBreakers ?? []).map((cb) =>
      cb.targetNodeId === targetNodeId ? { ...cb, enabled } : cb,
    );
    onPatch({ circuitBreakers: list });
  };

  return (
    <aside className="side-panel right" aria-label="Defences and policies">
      <div className="sec-bar">
        <span className="idx">02</span>
        <span>Defences</span>
        <span className="rule" />
      </div>

      {/* Edge Rate Limiter */}
      {rl && (
        <div className="panel-block">
          <div className="panel-row">
            <label>
              <input
                type="checkbox"
                checked={rl.enabled}
                onChange={(e) =>
                  onPatch({ rateLimiter: { ...rl, enabled: e.target.checked } })
                }
              />
              <span>RATE LIMITER</span>
            </label>
            <span className="tabular" style={{ color: rl.enabled ? 'var(--ok)' : 'var(--dim)' }}>
              {rl.ratePerS} rps
            </span>
          </div>
          <input
            className="range-input"
            type="range"
            min={20}
            max={260}
            step={5}
            value={rl.ratePerS}
            aria-label="Rate limiter RPS"
            onChange={(e) =>
              onPatch({ rateLimiter: { ...rl, ratePerS: Number(e.target.value) } })
            }
          />
          <div className="panel-row">
            <span style={{ color: 'var(--dim)' }}>BURST</span>
            <span className="tabular">{rl.burst}</span>
          </div>
          <input
            className="range-input"
            type="range"
            min={5}
            max={100}
            step={5}
            value={rl.burst}
            aria-label="Rate limiter burst"
            onChange={(e) =>
              onPatch({ rateLimiter: { ...rl, burst: Number(e.target.value) } })
            }
          />
        </div>
      )}

      {/* WAF */}
      {hasWaf && waf && (
        <div className="panel-block">
          <div className="panel-row">
            <label>
              <input
                type="checkbox"
                checked={waf.enabled}
                onChange={(e) =>
                  onPatch({ waf: { ...waf, enabled: e.target.checked } })
                }
              />
              <span>WAF RULE</span>
            </label>
            <span className="tabular" style={{ color: waf.enabled ? 'var(--ok)' : 'var(--dim)' }}>
              {Math.round(waf.detectRate * 100)}%
            </span>
          </div>
          <input
            className="range-input"
            type="range"
            min={0.5}
            max={0.99}
            step={0.01}
            value={waf.detectRate}
            aria-label="WAF detect rate"
            onChange={(e) =>
              onPatch({ waf: { ...waf, detectRate: Number(e.target.value) } })
            }
          />
        </div>
      )}

      {/* Circuit Breakers */}
      {(hasDb || hasExternal) && (
        <div className="panel-block">
          <span style={{ fontFamily: 'var(--mono)', fontSize: 9.5, letterSpacing: '0.1em', color: 'var(--dim)' }}>
            CIRCUIT BREAKERS
          </span>
          {hasDb && dbCb && (
            <div className="panel-row">
              <label>
                <input
                  type="checkbox"
                  checked={dbCb.enabled}
                  onChange={(e) => toggleBreaker('db', e.target.checked)}
                />
                <span>DB Breaker</span>
              </label>
              <span style={{ color: dbCb.enabled ? 'var(--ok)' : 'var(--dim)' }}>
                {Math.round(dbCb.errorRate * 100)}%
              </span>
            </div>
          )}
          {hasExternal && extCb && (
            <div className="panel-row">
              <label>
                <input
                  type="checkbox"
                  checked={extCb.enabled}
                  onChange={(e) => toggleBreaker('external', e.target.checked)}
                />
                <span>Payment Breaker</span>
              </label>
              <span style={{ color: extCb.enabled ? 'var(--ok)' : 'var(--dim)' }}>
                {Math.round(extCb.errorRate * 100)}%
              </span>
            </div>
          )}
        </div>
      )}

      {/* Auto-Scaler */}
      {scaler && (
        <div className="panel-block">
          <div className="panel-row">
            <label>
              <input
                type="checkbox"
                checked={scaler.enabled}
                onChange={(e) =>
                  onPatch({ autoScaler: { ...scaler, enabled: e.target.checked } })
                }
              />
              <span>AUTO-SCALER</span>
            </label>
            <span className="tabular" style={{ color: scaler.enabled ? 'var(--ok)' : 'var(--dim)' }}>
              max {scaler.maxNodes}
            </span>
          </div>
          <input
            className="range-input"
            type="range"
            min={2}
            max={6}
            step={1}
            value={scaler.maxNodes}
            aria-label="Auto-scaler max nodes"
            onChange={(e) =>
              onPatch({ autoScaler: { ...scaler, maxNodes: Number(e.target.value) } })
            }
          />
        </div>
      )}

      {/* Cache Coalescing */}
      {hasCache && (
        <div className="panel-block">
          <div className="panel-row">
            <label>
              <input
                type="checkbox"
                checked={Boolean(defences.cacheCoalescing)}
                onChange={(e) => onPatch({ cacheCoalescing: e.target.checked })}
              />
              <span>CACHE COALESCING</span>
            </label>
            <span style={{ color: defences.cacheCoalescing ? 'var(--ok)' : 'var(--dim)' }}>
              {defences.cacheCoalescing ? '1-FLIGHT' : 'OFF'}
            </span>
          </div>
        </div>
      )}

      {/* Retry Policy */}
      <div className="panel-block" style={{ borderBottom: 0 }}>
        <span style={{ fontFamily: 'var(--mono)', fontSize: 9.5, letterSpacing: '0.1em', color: 'var(--dim)' }}>
          CLIENT RETRY POLICY
        </span>
        <div className="panel-row" style={{ gap: 4 }}>
          {(['none', 'blind', 'backoff'] as RetryPolicy[]).map((pol) => (
            <button
              key={pol}
              type="button"
              className={`sys-btn ${defences.retry.policy === pol ? 'active' : ''}`}
              style={{ flex: 1, padding: '0 4px', fontSize: 9.5 }}
              onClick={() => onPatch({ retry: { policy: pol } })}
            >
              {pol.toUpperCase()}
            </button>
          ))}
        </div>
        <div className="panel-row">
          <span style={{ color: 'var(--dim)' }}>MAX RETRIES</span>
          <span className="tabular">{defences.retry.maxRetries}</span>
        </div>
        <input
          className="range-input"
          type="range"
          min={0}
          max={5}
          step={1}
          value={defences.retry.maxRetries}
          aria-label="Max retries"
          onChange={(e) => onPatch({ retry: { maxRetries: Number(e.target.value) } })}
        />
      </div>
    </aside>
  );
}
