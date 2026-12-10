/** Hospital info tab: SAL Hospital contacts plus the published room, test and OPD charges. */
import { useT } from './i18n';
import {
    CHARGES_EFFECTIVE, formatPhone, hospitalContacts, OPD_CHARGES, ROOM_NOTE, ROOM_TARIFFS, rupees, SERVICE_CHARGES,
    type RoomTariff, type ServiceCharge,
} from './hospitalInfo';
import type { PortalState } from './types';
import { isMobile, waLink } from './util';

const ROOM_ICON = (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M2 20V8" /><path d="M2 16h20" /><path d="M22 20v-6a3 3 0 0 0-3-3H10v5" /><circle cx="6.5" cy="12" r="2" />
    </svg>
);

function RoomCard({ r }: { r: RoomTariff }) {
    const t = useT();
    const rows: [string, number | null][] = [['Room charge', r.room], ["Doctor's visit", r.doctorVisit], ['Nursing charge', r.nursing]];
    return (
        <article className={`hi-room hi-room-${r.id}`}>
            <header>
                <span className="hi-room-ic">{ROOM_ICON}</span>
                <div><h3>{t(r.name)}</h3><p>{t(r.note)}</p></div>
            </header>
            <dl>
                {rows.map(([label, amount]) => (
                    <div key={label}>
                        <dt>{t(label)}</dt>
                        <dd className={amount === null ? 'na' : undefined}>{amount === null ? t('NA') : rupees(amount)}</dd>
                    </div>
                ))}
            </dl>
        </article>
    );
}

function ChargeList({ title, items }: { title: string; items: ServiceCharge[] }) {
    const t = useT();
    return (
        <div className="hi-list">
            <h3>{t(title)}</h3>
            <ul>
                {items.map((c) => (
                    <li key={c.name}>
                        <span className="nm">{t(c.name)}{c.detail ? <small>{t(c.detail)}</small> : null}</span>
                        <span className={c.amount === 0 ? 'amt free' : 'amt'}>{c.amount === 0 ? t('Free') : rupees(c.amount)}</span>
                    </li>
                ))}
            </ul>
        </div>
    );
}

export function InfoPanel({ s, active }: { s: PortalState; active: boolean }) {
    const t = useT();
    const { opd, emergency } = hospitalContacts(s.hospital);
    const name = s.hospital?.name || 'SAL Hospital';
    return (
        <section className={`pt-panel${active ? ' active' : ''}`} id="panel-info" role="tabpanel" aria-labelledby="tab-info" tabIndex={0}>
            <div className="pt-card hi-hero">
                <div className="hi-hero-id">
                    <img className="hi-logo" src="/hospital/sal-hospital-logo.webp" alt="SAL Hospital - Healthcare with Human Touch" width="2559" height="1493" />
                    <div style={{ minWidth: 0 }}>
                        <p className="hi-eyebrow">{t('HOSPITAL INFO & CHARGES')}</p>
                        <h2>{t(name)}</h2>
                        <p className="pt-sub">{t('Science City, Ahmedabad · Healthcare with Human Touch')}</p>
                        <span className="hi-wef">{t(`Charges with effect from ${CHARGES_EFFECTIVE}`)}</span>
                    </div>
                </div>
                <div className="hi-contacts">
                    {opd ? (
                        <div className="hi-contact">
                            <span className="lbl">{t('OPD & appointments')}</span>
                            <a className="num" href={`tel:${opd}`}>{formatPhone(opd)}</a>
                            <div className="acts">
                                <a className="pt-btn sm call" href={`tel:${opd}`}>{t('📞 Call OPD')}</a>
                                {isMobile(opd) ? <a className="pt-btn sm wa" href={waLink(opd)} target="_blank" rel="noopener">{t('💬 WhatsApp')}</a> : null}
                            </div>
                        </div>
                    ) : null}
                    {emergency && emergency !== opd ? (
                        <div className="hi-contact sos">
                            <span className="lbl">{t('Emergency · 24×7')}</span>
                            <a className="num" href={`tel:${emergency}`}>{formatPhone(emergency)}</a>
                            <div className="acts"><a className="pt-btn sm sos" href={`tel:${emergency}`}>{t('🚑 Call emergency')}</a></div>
                        </div>
                    ) : null}
                </div>
            </div>

            <div className="pt-card">
                <div className="pt-card-h">
                    <div><h2>{t('🛏 Room charges')}</h2><p className="pt-sub">{t('Per day, for admitted patients.')}</p></div>
                </div>
                <div className="hi-rooms">
                    {ROOM_TARIFFS.map((r) => <RoomCard key={r.id} r={r} />)}
                </div>
                <div className="hi-note" role="note"><span aria-hidden="true">i</span>{t(ROOM_NOTE)}</div>
            </div>

            <div className="pt-card">
                <div className="pt-card-h">
                    <div><h2>{t('🧾 Other charges')}</h2><p className="pt-sub">{t('Tests, day care and OPD consultations.')}</p></div>
                </div>
                <div className="hi-lists">
                    <ChargeList title="Tests & day care" items={SERVICE_CHARGES} />
                    <ChargeList title="OPD consultations" items={OPD_CHARGES} />
                </div>
            </div>

            <p className="hi-foot">{t('Charges are as published by SAL Hospital and may change. Please confirm at the billing counter before treatment.')}</p>
        </section>
    );
}
