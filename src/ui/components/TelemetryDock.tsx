import { useEffect, useRef } from 'react';
import type { MetricSample, SimEventLogEntry } from '../../sim';

interface SparkProps {
  label: string;
  value: string;
  color: string;
  data: readonly number[];
  maxFloor: number;
  unit?: string;
}

function Sparkline({ label, value, color, data, maxFloor, unit = '' }: SparkProps) {
  const w = 180;
  const h = 68;
  const pad = 3;
  const maxVal = Math.max(maxFloor, ...data, 1);

  let linePath = '';
  let areaPath = '';
  if (data.length > 0) {
    const stepX = data.length === 1 ? 0 : (w - pad * 2) / (data.length - 1);
    const pts = data.map((v, i) => {
      const x = pad + i * stepX;
      const y = h - pad - (Math.max(0, v) / maxVal) * (h - pad * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    });
    linePath = `M${pts.join(' L')}`;
    const lastX = pad + (data.length - 1) * stepX;
    areaPath = `M${pad},${h - pad} L${pts.join(' L')} L${lastX.toFixed(1)},${h - pad} Z`;
  }

  return (
    <div className="spark-card">
      <div className="spark-head">
        <span className="spark-label">{label}</span>
        <span className="spark-val tabular" style={{ color }}>
          {value}
        </span>
      </div>
      <svg className="spark-svg" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-hidden="true">
        <line x1={0} y1={h / 2} x2={w} y2={h / 2} stroke="#141a33" strokeWidth={1} strokeDasharray="3 4" />
        {areaPath && <path d={areaPath} fill={color} opacity={0.14} />}
        {linePath && <path d={linePath} fill="none" stroke={color} strokeWidth={1.7} />}
      </svg>
      <div className="spark-foot tabular">
        <span>0</span>
        <span>
          max {maxVal.toFixed(maxVal >= 10 ? 0 : 1)}
          {unit}
        </span>
      </div>
    </div>
  );
}

export interface TelemetryDockProps {
  history: readonly MetricSample[];
  latest: MetricSample;
  events: readonly SimEventLogEntry[];
}

export function TelemetryDock({ history, latest, events }: TelemetryDockProps) {
  const logEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    logEndRef.current?.scrollIntoView({ block: 'end' });
  }, [events.length]);

  const rpsSeries = history.map((s) => s.rps);
  const p95Series = history.map((s) => s.p95Ms);
  const errSeries = history.map((s) => s.errorRate * 100);
  const revSeries = history.map((s) => s.revenueLoss);
  const frustSeries = history.map((s) => s.frustration * 100);

  return (
    <footer className="telemetry-dock" aria-label="Telemetry and event timeline">
      <div className="spark-grid">
        <Sparkline
          label="Throughput"
          value={`${latest.rps.toFixed(0)} rps`}
          color="#22d3ee"
          data={rpsSeries}
          maxFloor={100}
        />
        <Sparkline
          label="p95 Latency"
          value={`${latest.p95Ms.toFixed(0)} ms`}
          color={latest.p95Ms > 600 ? '#ff2e4c' : latest.p95Ms > 250 ? '#f59e0b' : '#9aaeff'}
          data={p95Series}
          maxFloor={200}
          unit="ms"
        />
        <Sparkline
          label="Error Rate"
          value={`${(latest.errorRate * 100).toFixed(1)}%`}
          color={latest.errorRate > 0.15 ? '#ff2e4c' : latest.errorRate > 0.03 ? '#f59e0b' : '#6ee7a8'}
          data={errSeries}
          maxFloor={20}
          unit="%"
        />
        <Sparkline
          label="Rev Loss"
          value={`$${latest.revenueLoss.toFixed(0)}`}
          color={latest.revenueLoss > 1000 ? '#ff2e4c' : '#fb923c'}
          data={revSeries}
          maxFloor={100}
        />
        <Sparkline
          label="Frustration"
          value={`${Math.round(latest.frustration * 100)}%`}
          color={latest.frustration > 0.65 ? '#ff2e4c' : latest.frustration > 0.35 ? '#f59e0b' : '#c084fc'}
          data={frustSeries}
          maxFloor={100}
          unit="%"
        />
      </div>

      <section className="event-log" aria-label="Incident event timeline">
        <div className="sec-bar">
          <span className="idx">03</span>
          <span>Timeline ({events.length})</span>
          <span className="rule" />
        </div>
        <div className="event-list">
          {events.length === 0 ? (
            <div style={{ color: 'var(--dim)', padding: '6px 0' }}>
              Awaiting simulation events...
            </div>
          ) : (
            events.slice(-60).map((ev) => (
              <div key={ev.seq} className={`event-item ${ev.severity}`}>
                <span className="ev-t tabular">T+{ev.timeS.toFixed(1)}s</span>
                <span>{ev.message}</span>
              </div>
            ))
          )}
          <div ref={logEndRef} />
        </div>
      </section>
    </footer>
  );
}
