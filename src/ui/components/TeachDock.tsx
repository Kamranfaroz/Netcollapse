import type { PresetKey } from './TopBar';

export type TeachDemoKind = 'bots' | 'stealer' | 'cache' | 'slow-db' | 'slow-ext' | 'scale';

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

interface ScenarioMeta {
  label: string;
  pipeline: string;
  privacyRisk: string;
  nodes: readonly ('dns' | 'waf' | 'tls' | 'lb' | 'api-1' | 'cache' | 'server' | 'db' | 'external')[];
  labels?: Partial<Record<'tls' | 'server' | 'external', string>>;
  descriptions?: Partial<
    Record<'source' | 'dns' | 'waf' | 'tls' | 'lb' | 'api-1' | 'cache' | 'server' | 'db' | 'external', string>
  >;
}

const SCENARIO_META: Record<PresetKey, ScenarioMeta> = {
  'ecommerce-checkout': {
    label: 'E-Commerce Checkout',
    pipeline: 'Source → DNS → WAF → LB → API Pool → Cache → DB / Payment',
    privacyRisk: 'saved addresses, order history, and stored payment tokens',
    nodes: ['dns', 'waf', 'lb', 'api-1', 'cache', 'db', 'external'],
    labels: { external: 'Payment' },
    descriptions: {
      source:
        'Shoppers, checkout retries, bot floods, and password stealers all enter here. Source shows live RPS and flags excess bot or retry traffic.',
      db: 'Stores orders, inventory counts, and customer accounts. Shield it behind Cache, rate limits, and a circuit breaker so retries never melt disk I/O.',
      external:
        'Third-party card processor called during checkout. If it stalls, timeouts hold API workers busy unless a circuit breaker fails fast.',
    },
  },
  'messaging-app': {
    label: 'Messaging App',
    pipeline: 'Source → DNS → WAF → TLS Crypto → LB → API Pool → Cache / Msg Broker / DB',
    privacyRisk: 'private direct messages, contact lists, and session tokens',
    nodes: ['dns', 'waf', 'tls', 'lb', 'api-1', 'cache', 'server', 'db'],
    labels: { tls: 'TLS Crypto', server: 'Msg Broker' },
    descriptions: {
      source:
        'Chat clients, reconnect storms, spam bots, and password stealers all start here. Source displays live RPS and surfaces bot or retry surges.',
      tls: 'Encrypts every HTTPS chat message and checks auth handshakes. Password-stealer sprays spike CPU here because password hashing is intentionally expensive.',
      server:
        'Routes live messages between senders and recipients. Guard it with a circuit breaker so broker stalls fail fast instead of locking API workers.',
    },
  },
  'university-portal': {
    label: 'University Portal',
    pipeline: 'Source → WAF → Auth TLS → LB → API Pool → Cache / Reg Server / DB',
    privacyRisk: 'student IDs, grades, schedules, and personal records',
    nodes: ['waf', 'tls', 'lb', 'api-1', 'cache', 'server', 'db'],
    labels: { tls: 'Auth TLS', server: 'Reg Server' },
    descriptions: {
      source:
        '9 AM course registration spikes, seat-sniper bots, and password stealers originate here. Watch Source callouts when automated load climbs.',
      tls: 'Protects student logins and encrypts session traffic. Credential-stuffing attacks hammer this tier and burn CPU verifying bogus passwords.',
      server:
        'Processes course enrollment and waitlist locks. Protect it with a circuit breaker so registration stalls do not cascade into total downtime.',
    },
  },
  'payment-gateway': {
    label: 'Payment Gateway',
    pipeline: 'Source → LB → API Pool → Payment API',
    privacyRisk: 'cardholder records, transaction logs, and merchant API credentials',
    nodes: ['lb', 'api-1', 'external'],
    labels: { external: 'Payment API' },
    descriptions: {
      source:
        'Merchant checkout calls, webhook retries, and credential stealers enter here. Because there is no WAF or TLS layer in this minimal layout, spikes hit LB immediately.',
      external:
        'Downstream bank/payment processor. Without a circuit breaker, slow bank responses tie up every API worker until the whole gateway returns 503s.',
    },
  },
  'read-heavy-catalog': {
    label: 'Read-Heavy Catalog',
    pipeline: 'Source → LB → API-1 → Cache → DB',
    privacyRisk: 'user session preferences, browsing history, and account tokens',
    nodes: ['lb', 'api-1', 'cache', 'db'],
    descriptions: {
      source:
        'Thousands of product page views, scraper bots, and password stealers enter here. Notice this layout has only one API pod — a single bottleneck under bursts.',
      cache:
        'Handles ~95% of reads in milliseconds so the tiny DB stays cool. If TTL expires without coalescing, every concurrent miss slams the DB at once.',
    },
  },
};

const BASE_STEPS: Record<
  'source' | 'dns' | 'waf' | 'tls' | 'lb' | 'api-1' | 'cache' | 'server' | 'db' | 'external',
  Omit<TeachStep, 'id' | 'nodeId'>
> = {
  source: {
    title: 'Traffic Source',
    role: 'Innocent Users',
    howItWorks:
      'Represents normal, legitimate users opening your app. Malicious traffic does not come from here — Evil Botnet (DDoS) and Password Stealer appear as separate attacker characters at the public edge.',
    mascotLine: 'Source is innocent users. Bad bots spawn separately.',
    demoLabel: 'Send Bot Burst',
    demoKind: 'bots',
  },
  dns: {
    title: 'DNS Resolver',
    role: 'Address Lookup',
    howItWorks:
      'Translates human-readable domain names (like shop.example.com) into server IP addresses so browsers and apps know where to send requests before reaching the firewall.',
    mascotLine: 'DNS is the internet phonebook: name in, IP out.',
  },
  waf: {
    title: 'WAF Firewall',
    role: 'Perimeter Filter',
    howItWorks:
      'Inspects incoming requests at the edge and blocks bot floods and password-stealing sprays before they reach TLS, API workers, or your database.',
    mascotLine: 'WAF catches bad bots and stealers at the front door.',
    demoLabel: 'Password Stealer',
    demoKind: 'stealer',
  },
  tls: {
    title: 'TLS / Encryption',
    role: 'Privacy & Crypto',
    howItWorks:
      'Encrypts traffic in transit so the Password Stealer cannot read plaintext passwords or private data, and verifies login handshakes. Credential stuffing still spikes CPU here until WAF blocks the spray.',
    mascotLine: 'Auth TLS stops the stealer from reading your passwords.',
  },
  lb: {
    title: 'Load Balancer',
    role: 'Traffic Router',
    howItWorks:
      'Distributes incoming requests evenly across healthy API workers (least in-flight) and stops routing to crashed pods so one failure does not take everything down.',
    mascotLine: 'LB splits the traffic evenly across healthy APIs.',
  },
  'api-1': {
    title: 'API Worker Pool',
    role: 'Compute Tier',
    howItWorks:
      'Runs application logic with a fixed worker count and queue cap. Its side gauge fills from exact live worker load and queue depth. Timeouts free stuck workers.',
    mascotLine: 'Watch the side gauge fill from real worker load.',
    demoLabel: 'Scale to 4 Pods',
    demoKind: 'scale',
  },
  cache: {
    title: 'Hot-Key Cache',
    role: 'Fast Read Layer',
    howItWorks:
      'Serves popular reads in milliseconds before touching the DB. When TTL expires without coalescing, every concurrent miss stampedes the database at once.',
    mascotLine: 'Cache keeps reads fast until TTL hits zero.',
    demoLabel: 'Expire Cache',
    demoKind: 'cache',
  },
  server: {
    title: 'App / Broker Server',
    role: 'Domain Service',
    howItWorks:
      'Handles specialized stateful work behind the API tier. Guard it with a circuit breaker so stalls fail fast instead of backing up every worker queue.',
    mascotLine: 'Guard internal servers with a breaker before they stall.',
  },
  db: {
    title: 'Primary Database',
    role: 'Persistence Tier',
    howItWorks:
      'Stores permanent records and is the hardest tier to scale horizontally. Shield it with Cache, rate limits, and a circuit breaker so bursts never melt disk I/O.',
    mascotLine: 'Always protect the DB. Slow disk melts everything.',
    demoLabel: 'Slow DB ×12',
    demoKind: 'slow-db',
  },
  external: {
    title: 'External 3rd-Party API',
    role: 'Upstream Dependency',
    howItWorks:
      'Outside service you do not control (such as a payment network). If it slows down, a circuit breaker stops waiting threads from piling up inside your APIs.',
    mascotLine: 'Never trust a slow 3rd party without a breaker.',
    demoLabel: 'Slow API ×12',
    demoKind: 'slow-ext',
  },
};

export function getTeachScenarioLabel(preset: PresetKey): string {
  return SCENARIO_META[preset].label;
}

export function getTeachStepsForPreset(preset: PresetKey): readonly TeachStep[] {
  const meta = SCENARIO_META[preset];
  const hasWaf = meta.nodes.includes('waf');
  const hasTls = meta.nodes.includes('tls');

  const steps: TeachStep[] = [
    {
      id: 'source',
      nodeId: 'source',
      ...BASE_STEPS.source,
      howItWorks: meta.descriptions?.source ?? BASE_STEPS.source.howItWorks,
    },
  ];

  for (const nodeId of meta.nodes) {
    const base = BASE_STEPS[nodeId];
    const customLabel =
      nodeId === 'tls' || nodeId === 'server' || nodeId === 'external'
        ? meta.labels?.[nodeId]
        : undefined;
    steps.push({
      id: nodeId,
      nodeId,
      ...base,
      title: customLabel ? `${base.title} (${customLabel})` : base.title,
      howItWorks: meta.descriptions?.[nodeId] ?? base.howItWorks,
    });
  }

  // Dedicated security & privacy lesson tied to the draggable Password Stealer villain.
  const stealerDefence = hasWaf
    ? 'Enable WAF to drop his login-spray keys at the perimeter'
    : 'Add a WAF in Custom mode or cap bursts with the Rate Limiter';
  const tlsNote = hasTls
    ? 'Here, Auth TLS encrypts passwords so he cannot read them in transit — turn on WAF to stop the spray load too.'
    : 'Warning: this scenario has NO Auth TLS, so the stealer can read plaintext passwords in transit! Add TLS Crypto in Custom mode to stop reading.';
  steps.push({
    id: 'stealer',
    nodeId: hasTls ? 'tls' : hasWaf ? 'waf' : 'api-1',
    title: 'Password Stealer & Privacy',
    role: 'Security Threat',
    howItWorks: `Credential stuffing tries leaked email/password lists against logins. Unprotected traffic leaks privacy (${meta.privacyRisk}). ${tlsNote} ${stealerDefence}.`,
    mascotLine: hasTls
      ? 'Auth TLS stops reading passwords — turn on WAF to block the spray!'
      : 'No Auth TLS here! Stealer can read passwords in plaintext!',
    demoLabel: 'Password Stealer',
    demoKind: 'stealer',
  });

  steps.push({
    id: 'overview',
    nodeId: null,
    title: 'How They Work Together',
    role: meta.label,
    howItWorks: `Traffic flows left to right: ${meta.pipeline}. Edge filters stop bots and password stealers before they leak private data or overload compute, Cache shields the DB, and circuit breakers keep one slow tier from cascading across the whole app.`,
    mascotLine: `Tour complete for ${meta.label}. Pick another scenario or try Sandbox!`,
  });

  return steps;
}

export interface TeachDockProps {
  steps: readonly TeachStep[];
  scenarioLabel: string;
  stepIdx: number;
  onPrev: () => void;
  onNext: () => void;
  onSelectStep: (idx: number) => void;
  onRunDemo: (kind: TeachDemoKind) => void;
  onFinishToSandbox: () => void;
}

export function TeachDock({
  steps,
  scenarioLabel,
  stepIdx,
  onPrev,
  onNext,
  onSelectStep,
  onRunDemo,
  onFinishToSandbox,
}: TeachDockProps) {
  const step = steps[stepIdx] ?? steps[0]!;
  const isFirst = stepIdx === 0;
  const isLast = stepIdx === steps.length - 1;

  return (
    <footer className="teach-dock" aria-label="Guided architecture tour">
      <div className="teach-dock-main">
        <div className="teach-dock-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span className="teach-step-idx tabular">
              {String(stepIdx + 1).padStart(2, '0')} / {String(steps.length).padStart(2, '0')}
            </span>
            <h2 className="teach-title">{step.title}</h2>
            <span className="teach-role">{step.role}</span>
            <span className="teach-role" style={{ color: 'var(--dim)' }}>
              {scenarioLabel}
            </span>
          </div>
          <div className="teach-dots" role="tablist" aria-label="Tour steps">
            {steps.map((s, i) => (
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
