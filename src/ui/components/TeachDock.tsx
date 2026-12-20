export type TeachDemoKind = 'bots' | 'stealer' | 'cache' | 'slow-db' | 'scale';

export interface TeachStep {
  id: string;
  nodeId: string | null;
  title: string;
  role: string;
  howItWorks: string;
  mascotLine: string;
  demoLabel?: string;
  demoKind?: TeachDemoKind;
}

export const TEACH_STEPS: readonly TeachStep[] = [
  {
    id: 'source',
    nodeId: 'source',
    title: 'Traffic Source',
    role: 'Client Origin',
    howItWorks:
      'Every request starts here — real users, retry loops, bot floods, and password stealers. Source shows the live RPS and highlights when bots or retries drive excess load.',
    mascotLine: 'Everything bad starts right here at Source.',
    demoLabel: 'Send Bot Burst',
    demoKind: 'bots',
  },
  {
    id: 'dns',
    nodeId: 'dns',
    title: 'DNS Resolver',
    role: 'Address Lookup',
    howItWorks:
      'Translates hostnames into IP addresses at the public edge so clients know where to send traffic before hitting security filters.',
    mascotLine: 'DNS is the phonebook. Fast, until it is not.',
  },
  {
    id: 'waf',
    nodeId: 'waf',
    title: 'WAF Firewall',
    role: 'Perimeter Filter',
    howItWorks:
      'Inspects incoming traffic and drops malicious bots and credential-stuffing sprays before they consume TLS CPU, API workers, or DB connections.',
    mascotLine: 'WAF blocks bots so your servers stay sane.',
    demoLabel: 'Password Stealer',
    demoKind: 'stealer',
  },
  {
    id: 'tls',
    nodeId: 'tls',
    title: 'TLS / Encryption',
    role: 'Crypto Handshake',
    howItWorks:
      'Decrypts HTTPS traffic and validates secure auth sessions. Password-stealer attacks spike CPU here because password hashing is intentionally expensive.',
    mascotLine: 'Locks keep secrets safe, but hashing burns CPU.',
  },
  {
    id: 'lb',
    nodeId: 'lb',
    title: 'Load Balancer',
    role: 'Traffic Router',
    howItWorks:
      'Spreads incoming connections evenly across healthy API workers (least in-flight) and stops sending traffic to crashed pods.',
    mascotLine: 'LB splits the pain across every API bot.',
  },
  {
    id: 'api-1',
    nodeId: 'api-1',
    title: 'API Worker Pool',
    role: 'Compute Tier',
    howItWorks:
      'Each API pod has a fixed worker count and queue cap. Its side gauge fills strictly from live worker busy fraction and queue depth. Timeouts release stuck workers.',
    mascotLine: 'Watch that side gauge climb under load.',
    demoLabel: 'Scale to 4 Pods',
    demoKind: 'scale',
  },
  {
    id: 'cache',
    nodeId: 'cache',
    title: 'Hot-Key Cache',
    role: 'Fast Read Layer',
    howItWorks:
      'Serves popular reads in milliseconds before touching the DB. When TTL expires without coalescing, every miss stampedes the database at once.',
    mascotLine: 'Cache is cheap speed until TTL hits zero.',
    demoLabel: 'Expire Cache',
    demoKind: 'cache',
  },
  {
    id: 'server',
    nodeId: 'server',
    title: 'App / Broker Server',
    role: 'Internal Service',
    howItWorks:
      'Handles specialized backend work like message routing or seat registration. Guard it with a circuit breaker so stalls fail fast instead of piling up.',
    mascotLine: 'Brokers stall quietly, then take APIs down.',
  },
  {
    id: 'db',
    nodeId: 'db',
    title: 'Primary Database',
    role: 'Persistence Tier',
    howItWorks:
      'The hardest component to scale horizontally. Shield it behind Cache, rate limits, and a circuit breaker so retries never melt disk I/O.',
    mascotLine: 'Protect the DB. Always protect the DB.',
    demoLabel: 'Slow DB ×12',
    demoKind: 'slow-db',
  },
  {
    id: 'overview',
    nodeId: null,
    title: 'How They Work Together',
    role: 'Full Pipeline',
    howItWorks:
      'Traffic flows left to right: Source → DNS → WAF → TLS → LB → API Pool → Cache / Server / DB. Defences stop failures from cascading backwards: filter bad traffic at the edge, coalesce cache misses, and trip breakers before queues saturate.',
    mascotLine: 'Class dismissed. Go break Sandbox mode.',
  },
];

export interface TeachDockProps {
  stepIdx: number;
  onPrev: () => void;
  onNext: () => void;
  onSelectStep: (idx: number) => void;
  onRunDemo: (kind: TeachDemoKind) => void;
  onFinishToSandbox: () => void;
}

export function TeachDock({
  stepIdx,
  onPrev,
  onNext,
  onSelectStep,
  onRunDemo,
  onFinishToSandbox,
}: TeachDockProps) {
  const step = TEACH_STEPS[stepIdx] ?? TEACH_STEPS[0]!;
  const isFirst = stepIdx === 0;
  const isLast = stepIdx === TEACH_STEPS.length - 1;

  return (
    <footer className="teach-dock" aria-label="Guided architecture tour">
      <div className="teach-dock-main">
        <div className="teach-dock-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span className="teach-step-idx tabular">
              {String(stepIdx + 1).padStart(2, '0')} / {String(TEACH_STEPS.length).padStart(2, '0')}
            </span>
            <h2 className="teach-title">{step.title}</h2>
            <span className="teach-role">{step.role}</span>
          </div>
          <div className="teach-dots" role="tablist" aria-label="Tour steps">
            {TEACH_STEPS.map((s, i) => (
              <button
                key={s.id}
                type="button"
                role="tab"
                aria-selected={i === stepIdx}
                aria-label={`Step ${i + 1}: ${s.title}`}
                className={`teach-dot ${i === stepIdx ? 'is-active' : i < stepIdx ? 'is-done' : ''}`}
                onClick={() => onSelectStep(i)}
              />
            ))}
          </div>
        </div>

        <p className="teach-copy">{step.howItWorks}</p>
      </div>

      <div className="teach-dock-nav">
        <div style={{ display: 'flex', gap: 6 }}>
          <button
            type="button"
            className="sys-btn"
            disabled={isFirst}
            onClick={onPrev}
          >
            ← Prev
          </button>
          {step.demoKind && step.demoLabel && (
            <button
              type="button"
              className="sys-btn good"
              onClick={() => onRunDemo(step.demoKind!)}
            >
              Try: {step.demoLabel}
            </button>
          )}
        </div>

        {isLast ? (
          <button
            type="button"
            className="sys-btn active"
            style={{ fontWeight: 600, padding: '0 14px' }}
            onClick={onFinishToSandbox}
          >
            Open Sandbox →
          </button>
        ) : (
          <button
            type="button"
            className="sys-btn active"
            style={{ fontWeight: 600, padding: '0 14px' }}
            onClick={onNext}
          >
            Next →
          </button>
        )}
      </div>
    </footer>
  );
}
