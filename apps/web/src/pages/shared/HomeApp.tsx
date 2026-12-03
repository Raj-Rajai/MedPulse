/**
 * MedPulseOS home page (served at "/" on the bare domain and other shared hosts).
 * A hero plus one entry card per portal. Portal links are plain paths ("/admin/"); when the server knows
 * the public domain (MEDPULSE_PORTAL_DOMAIN) it forwards them to the portal's own subdomain.
 */
import type { ReactNode } from 'react';
import type { Portal } from '../../shared/portal-host';

interface PortalCard {
    portal: Portal;
    name: string;
    audience: string;
    description: string;
    action: string;
    icon: ReactNode;
}

const svg = (children: ReactNode) => (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {children}
    </svg>
);

const PORTAL_CARDS: PortalCard[] = [
    {
        portal: 'student',
        name: 'Student Portal',
        audience: 'Medical students',
        description: 'Organise your assigned families, complete field visits, record structured health data and track follow-ups.',
        action: 'Student sign in',
        icon: svg(<><path d="M22 10v6M2 10l10-5 10 5-10 5z" /><path d="M6 12v5c3 3 9 3 12 0v-5" /></>),
    },
    {
        portal: 'admin',
        name: 'Faculty & Admin',
        audience: 'Colleges and faculty',
        description: 'Monitor academic activity, FAP progress, field performance and programme outcomes from one console.',
        action: 'Faculty sign in',
        icon: svg(<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />),
    },
    {
        portal: 'patient',
        name: 'Patient & Family',
        audience: 'Patients and families',
        description: 'See your family health record, referrals and follow-ups, and reach the right care more easily.',
        action: 'Patient sign in',
        icon: svg(<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z" />),
    },
    {
        portal: 'hospital',
        name: 'Hospital',
        audience: 'Hospital staff',
        description: 'Receive referrals, register visits and keep follow-up care moving together with the programme team.',
        action: 'Hospital sign in',
        icon: svg(<><rect x="3" y="3" width="18" height="18" rx="3" /><path d="M12 8v8M8 12h8" /></>),
    },
];

const STEPS = [
    { title: 'Assigned families', text: 'Each student gets clear ownership of their adopted families.' },
    { title: 'Field visits', text: 'Household and health details captured during community visits.' },
    { title: 'Structured data', text: 'Clean digital records instead of paper registers.' },
    { title: 'Hospital referrals', text: 'Families who need care move straight into a referral workflow.' },
    { title: 'Academic monitoring', text: 'Faculty see progress, follow-ups and participation at a glance.' },
];

const Pulse = ({ size = 20 }: { size?: number }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M22 12h-4l-3 9L9 3l-3 9H2" />
    </svg>
);

const Arrow = () => (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
);

/** "One connected workflow": the platform in the middle, the four groups it connects around it. */
function ConnectedDiagram() {
    const nodes = [
        { x: 92, y: 86, label: 'Students', tone: 'student' },
        { x: 348, y: 86, label: 'Faculty', tone: 'admin' },
        { x: 92, y: 314, label: 'Families', tone: 'patient' },
        { x: 348, y: 314, label: 'Hospitals', tone: 'hospital' },
    ];
    return (
        <svg className="hp-diagram" viewBox="0 0 440 400" role="img" aria-label="MedPulseOS connects students, faculty, families and hospitals">
            <defs>
                <pattern id="hp-dots" width="22" height="22" patternUnits="userSpaceOnUse">
                    <circle cx="2" cy="2" r="1.2" className="hp-dot" />
                </pattern>
                <radialGradient id="hp-glow" cx="50%" cy="50%" r="50%">
                    <stop offset="0%" className="hp-glow-in" />
                    <stop offset="100%" className="hp-glow-out" />
                </radialGradient>
            </defs>
            <rect x="0" y="0" width="440" height="400" rx="28" fill="url(#hp-dots)" />
            <circle cx="220" cy="200" r="150" fill="url(#hp-glow)" />
            <path className="hp-ecg" d="M24 200 H150 l14 -34 l18 68 l16 -92 l18 110 l14 -52 H416" pathLength={1} />
            {nodes.map((n) => (
                <line key={n.label} className="hp-link" x1="220" y1="200" x2={n.x} y2={n.y} />
            ))}
            {nodes.map((n, i) => (
                <line key={`flow-${n.label}`} className="hp-flow" style={{ animationDelay: `${i * 0.6}s` }} x1="220" y1="200" x2={n.x} y2={n.y} />
            ))}
            <circle cx="220" cy="200" r="52" className="hp-core" />
            <g transform="translate(202 182)" className="hp-core-icon">
                <path d="M34 18h-6l-4.5 13.5L14.5 4.5 10 18H2" fill="none" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
            </g>
            {nodes.map((n) => (
                <g key={`node-${n.label}`} transform={`translate(${n.x} ${n.y})`}>
                    <rect x="-58" y="-21" width="116" height="42" rx="21" className="hp-node" />
                    <circle cx="-36" cy="0" r="6" className={`hp-node-dot tone-${n.tone}`} />
                    <text x="-22" y="5" className="hp-node-label">{n.label}</text>
                </g>
            ))}
        </svg>
    );
}

export function HomeApp() {
    return (
        <div className="hp">
            <header className="hp-nav">
                <a href="/" className="hp-brand" aria-label="MedPulseOS home">
                    <span className="hp-brand-mark"><Pulse /></span>
                    <span className="hp-brand-name">MedPulse<span>OS</span></span>
                </a>
                <nav className="hp-nav-links" aria-label="Page sections">
                    <a href="#portals">Portals</a>
                    <a href="#how">How it works</a>
                    <a href="/brochure/index.html">Brochure</a>
                </nav>
            </header>

            <main>
                <section className="hp-hero">
                    <div className="hp-hero-copy">
                        <p className="hp-eyebrow hp-rise" style={{ animationDelay: '0ms' }}>Family Adoption Programme · Digital platform</p>
                        <h1 className="hp-rise" style={{ animationDelay: '60ms' }}>
                            Better learning.<br />
                            <em>Healthier lives.</em>
                        </h1>
                        <p className="hp-lede hp-rise" style={{ animationDelay: '120ms' }}>
                            MedPulseOS brings students, faculty, families and hospitals into one secure workflow,
                            from student assignment to family follow-up.
                        </p>
                        <div className="hp-cta hp-rise" style={{ animationDelay: '180ms' }}>
                            <a href="#portals" className="hp-btn hp-btn-primary">Choose your portal <Arrow /></a>
                            <a href="/brochure/index.html" className="hp-btn hp-btn-ghost">Read the brochure</a>
                        </div>
                    </div>
                    <div className="hp-hero-art hp-rise" style={{ animationDelay: '120ms' }}>
                        <ConnectedDiagram />
                    </div>
                </section>

                <section id="portals" className="hp-section" aria-labelledby="portals-title">
                    <div className="hp-section-head">
                        <p className="hp-kicker">Sign in</p>
                        <h2 id="portals-title">Choose your portal</h2>
                        <p>Each group has its own secure portal and sign-in.</p>
                    </div>
                    <div className="hp-portals">
                        {PORTAL_CARDS.map((card) => (
                            <a key={card.portal} href={`/${card.portal}/`} className={`hp-portal tone-${card.portal}`}>
                                <span className="hp-portal-icon">{card.icon}</span>
                                <span className="hp-portal-audience">{card.audience}</span>
                                <span className="hp-portal-name">{card.name}</span>
                                <span className="hp-portal-desc">{card.description}</span>
                                <span className="hp-portal-action">{card.action} <Arrow /></span>
                            </a>
                        ))}
                    </div>
                </section>

                <section id="how" className="hp-section" aria-labelledby="how-title">
                    <div className="hp-section-head">
                        <p className="hp-kicker">How it works</p>
                        <h2 id="how-title">One connected workflow</h2>
                        <p>A structured digital backbone for the programme, from field visit to follow-up.</p>
                    </div>
                    <ol className="hp-steps">
                        {STEPS.map((step, i) => (
                            <li key={step.title}>
                                <span className="hp-step-num">{String(i + 1).padStart(2, '0')}</span>
                                <span className="hp-step-title">{step.title}</span>
                                <span className="hp-step-text">{step.text}</span>
                            </li>
                        ))}
                    </ol>
                </section>
            </main>

            <footer className="hp-footer">
                <span className="hp-brand-name small">MedPulse<span>OS</span></span>
                <span>Family Adoption Programme · SAL Education © 2026</span>
            </footer>
        </div>
    );
}
