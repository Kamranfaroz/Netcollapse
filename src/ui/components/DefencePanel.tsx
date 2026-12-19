import type { Defences, DefencesPatch, RetryPolicy } from '../../sim';
import { RangeSlider, SegmentedControl, ToggleSwitch } from './Controls';

export interface DefencePanelProps {
  defences: Defences;
  hasWaf: boolean;
  hasCache: boolean;
  hasDb: boolean;
  hasExternal: boolean;
  onPatch: (patch: DefencesPatch) => void;
}

const RETRY_OPTIONS = [
  { value: 'none' as RetryPolicy, label: 'NONE' },
  { value: 'blind' as RetryPolicy, label: 'BLIND' },
  { value: 'backoff' as RetryPolicy, label: 'BACKOFF' },
] as const;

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
          <ToggleSwitch
            checked={rl.enabled}
            label="RATE LIMITER"
            badge={`${rl.ratePerS} rps`}
            onChange={(checked) =>
              onPatch({ rateLimiter: { ...rl, enabled: checked } })
            }
          />
          <RangeSlider
            label="LIMIT"
            value={rl.ratePerS}
            min={20}
            max={260}
            step={5}
            displayValue={`${rl.ratePerS} rps`}
            accent={rl.enabled ? 'ok' : 'ac'}
            disabled={!rl.enabled}
            ariaLabel="Rate limiter RPS"
            onChange={(val) =>
              onPatch({ rateLimiter: { ...rl, ratePerS: val } })
            }
          />
          <RangeSlider
            label="BURST"
            value={rl.burst}
            min={5}
            max={100}
            step={5}
            displayValue={`${rl.burst}`}
            accent={rl.enabled ? 'ok' : 'ac'}
            disabled={!rl.enabled}
            ariaLabel="Rate limiter burst"
            onChange={(val) =>
              onPatch({ rateLimiter: { ...rl, burst: val } })
            }
          />
        </div>
      )}

      {/* WAF */}
      {hasWaf && waf && (
        <div className="panel-block">
          <ToggleSwitch
            checked={waf.enabled}
            label="WAF RULE"
            badge={`${Math.round(waf.detectRate * 100)}%`}
            onChange={(checked) =>
              onPatch({ waf: { ...waf, enabled: checked } })
            }
          />
          <RangeSlider
            label="DETECT RATE"
            value={waf.detectRate}
            min={0.5}
            max={0.99}
            step={0.01}
            displayValue={`${Math.round(waf.detectRate * 100)}%`}
            accent={waf.enabled ? 'ok' : 'ac'}
            disabled={!waf.enabled}
            ariaLabel="WAF detect rate"
            onChange={(val) =>
              onPatch({ waf: { ...waf, detectRate: val } })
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
            <ToggleSwitch
              checked={dbCb.enabled}
              label="DB Breaker"
              badge={`${Math.round(dbCb.errorRate * 100)}%`}
              onChange={(checked) => toggleBreaker('db', checked)}
            />
          )}
          {hasExternal && extCb && (
            <ToggleSwitch
              checked={extCb.enabled}
              label="Payment Breaker"
              badge={`${Math.round(extCb.errorRate * 100)}%`}
              onChange={(checked) => toggleBreaker('external', checked)}
            />
          )}
        </div>
      )}

      {/* Auto-Scaler */}
      {scaler && (
        <div className="panel-block">
          <ToggleSwitch
            checked={scaler.enabled}
            label="AUTO-SCALER"
            badge={`max ${scaler.maxNodes}`}
            accent="ac"
            onChange={(checked) =>
              onPatch({ autoScaler: { ...scaler, enabled: checked } })
            }
          />
          <RangeSlider
            label="MAX PODS"
            value={scaler.maxNodes}
            min={2}
            max={6}
            step={1}
            displayValue={`${scaler.maxNodes} pods`}
            accent="ac"
            disabled={!scaler.enabled}
            ariaLabel="Auto-scaler max nodes"
            onChange={(val) =>
              onPatch({ autoScaler: { ...scaler, maxNodes: val } })
            }
          />
        </div>
      )}

      {/* Cache Coalescing */}
      {hasCache && (
        <div className="panel-block">
          <ToggleSwitch
            checked={Boolean(defences.cacheCoalescing)}
            label="CACHE COALESCING"
            badge={defences.cacheCoalescing ? '1-FLIGHT' : 'OFF'}
            onChange={(checked) => onPatch({ cacheCoalescing: checked })}
          />
        </div>
      )}

      {/* Retry Policy */}
      <div className="panel-block" style={{ borderBottom: 0 }}>
        <span style={{ fontFamily: 'var(--mono)', fontSize: 9.5, letterSpacing: '0.1em', color: 'var(--dim)' }}>
          CLIENT RETRY POLICY
        </span>
        <SegmentedControl
          options={RETRY_OPTIONS}
          value={defences.retry.policy}
          ariaLabel="Client retry policy"
          onChange={(pol) => onPatch({ retry: { policy: pol } })}
        />
        <RangeSlider
          label="MAX RETRIES"
          value={defences.retry.maxRetries}
          min={0}
          max={5}
          step={1}
          displayValue={`×${defences.retry.maxRetries}`}
          accent={defences.retry.policy === 'blind' ? 'crit' : 'ac'}
          disabled={defences.retry.policy === 'none'}
          ariaLabel="Max retries"
          onChange={(val) => onPatch({ retry: { maxRetries: val } })}
        />
      </div>
    </aside>
  );
}
