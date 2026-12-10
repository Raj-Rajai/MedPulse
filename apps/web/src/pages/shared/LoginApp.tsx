import { storeSessionPreview } from '../../shared/session';
/**
 * login.html: student / faculty admin / patient / hospital sign-in (plus patient registration).
 * Port of the inline scripts of frontend/shared/login.html.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type FormEvent, type KeyboardEvent, type ClipboardEvent } from 'react';
import { BodyPortal, removePreloadTransitions, runWhenActive } from './page-utils';
import { StudentRegisterForm, type AuthAlerts } from './StudentRegisterForm';
import { homeUrl, loginUrl, type Portal } from '../../shared/portal-host';
import { PortalGlyph } from '../../shared/portal-glyphs';

/** Demo sign-in buttons only appear in `npm run dev`, never on the deployed site. */
const SHOW_DEMO = import.meta.env.DEV;

type AuthMode = 'login' | 'admin' | 'patient' | 'hospital';
type PatientSubMode = 'login' | 'register';

/** Pending OTP verification state — holds auth data between credential check and OTP step */
interface OtpPendingState {
    role: AuthMode;
    displayName: string;
    responseData: unknown;
    redirectUrl: string;
    storageKey: string;
    clearKeys: string[];
}

interface ApiError {
    error?: string;
}
interface StudentLoginResponse extends ApiError {
    student?: { roll_number?: string; name?: string; [k: string]: unknown };
}
interface AdminLoginResponse extends ApiError {
    admin?: { name?: string; [k: string]: unknown };
}
interface PatientLoginResponse extends ApiError {
    patient?: { name?: string; [k: string]: unknown };
}
interface ReferralStudent {
    name?: string;
    roll_number?: string;
    college_name?: string;
}
interface ReferralResponse extends ApiError {
    valid?: boolean;
    student?: ReferralStudent;
}

const ARROW = '→';

const MODE_PORTAL: Record<AuthMode, Portal> = { login: 'student', admin: 'admin', patient: 'patient', hospital: 'hospital' };
const PORTAL_MODE: Record<Portal, AuthMode> = { student: 'login', admin: 'admin', patient: 'patient', hospital: 'hospital' };

/**
 * Copy of each portal's sign-in page. Colours are not here: login.css derives every colour of the
 * page (brand panel, card, buttons, OTP step) from <html data-portal="...">, using the same palette
 * as that portal's own dashboard, favicon and installed-app icon.
 */
const MODE_VIEW: Record<AuthMode, {
    label: string; kicker: string; headline: string; lead: string; points: string[];
    title: string; subtitle: string; focus: string;
}> = {
    login: {
        label: 'Student Portal',
        kicker: 'For medical students',
        headline: 'Your field work, all in one place.',
        lead: 'Adopted families, surveys, attendance and exam results, kept in step with your faculty.',
        points: ['Follow every adopted family and visit', 'Mark class attendance in seconds', 'See schedules, exams and analytics'],
        title: 'Sign in to Student Portal',
        subtitle: 'Use your roll number and PIN.',
        focus: 'rollInput',
    },
    admin: {
        label: 'Faculty & Admin Portal',
        kicker: 'For faculty and administrators',
        headline: 'Run the programme with clarity.',
        lead: 'Student rosters, attendance, colleges, campaigns and exports, with role-based control.',
        points: ['Manage students, colleges and admins', 'Run live attendance sessions', 'Export reports in one click'],
        title: 'Sign in to Faculty & Admin Portal',
        subtitle: 'Use your administrator username and PIN.',
        focus: 'adminUserInput',
    },
    patient: {
        label: 'Patient Portal',
        kicker: 'For patients and families',
        headline: 'Your care. Your privacy.',
        lead: 'Ask SAL Hospital for a call or appointment, check hospital charges and keep your family records in one private place.',
        points: ['Request a call or appointment', 'See clear, upfront hospital charges', 'Keep family records and health cards'],
        title: 'Sign in to Patient Portal',
        subtitle: 'Use your mobile number or Patient UID and PIN.',
        focus: 'patientLoginId',
    },
    hospital: {
        label: 'Hospital Portal',
        kicker: 'For hospital staff',
        headline: 'Every adopted family, one control centre.',
        lead: 'Patients, visits, callback requests and privacy requests from the Family Adoption Programme.',
        points: ['Answer patient callback requests fast', 'Register visits and print visit slips', 'Handle privacy requests with an audit trail'],
        title: 'Sign in to Hospital Portal',
        subtitle: 'Use your staff username and security PIN.',
        focus: 'hospUsernameInput',
    },
};

/** Where each role goes after signing in (the `redirect` query param, if it belongs to that portal). */
function studentTarget(): string {
    const target = new URLSearchParams(window.location.search).get('redirect');
    if (!target || target === '/' || target === '/index.html' || target.indexOf('login') !== -1 ||
        target.startsWith('/patient') || target.startsWith('/hospital') || target.startsWith('/admin')) {
        return '/profile.html';
    }
    return target;
}
function portalTarget(prefix: '/admin' | '/patient' | '/hospital', fallback: string): string {
    const target = new URLSearchParams(window.location.search).get('redirect');
    if (!target || target === '/' || target === '/index.html' || target.indexOf('login') !== -1 ||
        (!target.startsWith(prefix) && target !== prefix + '.html')) {
        return fallback;
    }
    return target;
}

const Req = () => <span style={{ color: '#ef4444' }}>*</span>;

interface FeedbackState {
    shown: boolean;
    ok: boolean | null;
    student?: ReferralStudent;
    error?: string;
}

/** One sign-in page per portal: /student/login, /admin/login, /patient/login, /hospital/login. */
export function LoginApp({ portal }: { portal: Portal }) {
    const ownMode = PORTAL_MODE[portal];
    const [mode, setMode] = useState<AuthMode>(ownMode);
    const [patientSub, setPatientSub] = useState<PatientSubMode>('login');
    const [alert, setAlert] = useState<{ text: string; shown: boolean }>({ text: '', shown: false });
    const [success, setSuccess] = useState<{ text: string; shown: boolean }>({ text: '', shown: false });
    const [focusReq, setFocusReq] = useState<{ id: string; seq: number } | null>(null);
    const [paneSeq, setPaneSeq] = useState(0);
    const paneRefs = useRef<Record<string, HTMLDivElement | null>>({});
    const lastPane = useRef<{ mode: AuthMode; seq: number } | null>(null);

    // OTP verification state
    const [otpPending, setOtpPending] = useState<OtpPendingState | null>(null);
    const [otpDigits, setOtpDigits] = useState<string[]>(['', '', '', '', '', '']);
    const [otpBusy, setOtpBusy] = useState(false);
    const [otpResendTimer, setOtpResendTimer] = useState(30);
    const otpInputRefs = useRef<(HTMLInputElement | null)[]>([]);
    const otpTimerRef = useRef<number | undefined>(undefined);

    // Student
    const [roll, setRoll] = useState('235');
    const [pin, setPin] = useState('1234');
    const [loginBusy, setLoginBusy] = useState(false);
    // Admin
    const [adminUser, setAdminUser] = useState('admin');
    const [adminPin, setAdminPin] = useState('9999');
    const [adminBusy, setAdminBusy] = useState(false);
    // Patient sign-in
    const [patientId, setPatientId] = useState('9876543210');
    const [patientPin, setPatientPin] = useState('1234');
    const [patientBusy, setPatientBusy] = useState(false);
    // Patient registration
    const [pName, setPName] = useState('');
    const [pPhone, setPPhone] = useState('');
    const [pPin, setPPin] = useState('');
    const [pAge, setPAge] = useState('');
    const [pGender, setPGender] = useState('M');
    const [pAdopted, setPAdopted] = useState(false);
    const [pRefCode, setPRefCode] = useState('');
    const [pRegBusy, setPRegBusy] = useState(false);
    const [refIcon, setRefIcon] = useState<{ shown: boolean; text: string }>({ shown: false, text: '' });
    const [refFeedback, setRefFeedback] = useState<FeedbackState>({ shown: false, ok: null });
    const referralTimer = useRef<number | undefined>(undefined);
    // Hospital
    const [hospUser, setHospUser] = useState('hosp_superadmin');
    const [hospPin, setHospPin] = useState('8888');
    const [hospBusy, setHospBusy] = useState(false);

    const hideAlerts = useCallback(() => {
        setAlert((a) => ({ ...a, shown: false }));
        setSuccess((s) => ({ ...s, shown: false }));
    }, []);
    const showError = useCallback((text: string) => setAlert({ text, shown: true }), []);
    const showSuccess = useCallback((text: string) => setSuccess({ text, shown: true }), []);
    const alerts: AuthAlerts = { hide: hideAlerts, error: showError, success: showSuccess };

    const focus = (id: string) => setFocusReq((f) => ({ id, seq: (f?.seq || 0) + 1 }));

    const setAuthMode = useCallback((next: AuthMode | 'register') => {
        const m: AuthMode = next === 'register' ? 'admin' : next;
        // Other roles sign in on their own page.
        if (MODE_PORTAL[m] !== portal) {
            window.location.href = loginUrl(MODE_PORTAL[m]);
            return;
        }
        hideAlerts();
        setMode(m);
        setPaneSeq((s) => s + 1);
        history.replaceState(null, '', '#' + m);
        focus(MODE_VIEW[m].focus);
    }, [hideAlerts, portal]);

    const switchPatientSubMode = (sub: PatientSubMode) => {
        setPatientSub(sub);
        hideAlerts();
        focus(sub === 'register' ? 'patientRegName' : 'patientLoginId');
    };

    // Focus after the target pane / form is displayed (the original focused synchronously).
    useLayoutEffect(() => {
        if (focusReq) document.getElementById(focusReq.id)?.focus();
    }, [focusReq]);

    // Re-selecting a pane replays its slide animation (remove classes, reflow, add back).
    useLayoutEffect(() => {
        const prev = lastPane.current;
        lastPane.current = { mode, seq: paneSeq };
        if (!prev || prev.mode !== mode || prev.seq === paneSeq) return;
        const el = paneRefs.current[mode];
        if (!el) return;
        const slide = mode === 'login' ? 'slide-left' : 'slide-right';
        el.classList.remove('active', slide);
        void el.offsetWidth;
        el.classList.add('active', slide);
    }, [mode, paneSeq]);

    // DOMContentLoaded: pick the mode from the URL, session-expired notice, prefill roll number.
    useEffect(() => {
        removePreloadTransitions();
        return runWhenActive(() => {
            const initial = ownMode;
            setAuthMode(initial);
            const params = new URLSearchParams(window.location.search);
            if (params.get('session_expired')) {
                setAlert({ text: 'Your session has expired or requires authentication. Please sign in.', shown: true });
            }
            const user = localStorage.getItem('medpulse_user');
            if (user && initial === 'login') {
                try {
                    const parsed = JSON.parse(user) as { roll_number?: string } | null;
                    if (parsed && parsed.roll_number) setRoll(String(parsed.roll_number));
                } catch {
                    /* ignore */
                }
            }
        });
    }, [setAuthMode, ownMode]);

    useEffect(() => () => window.clearTimeout(referralTimer.current), []);

    // OTP resend countdown timer
    useEffect(() => {
        if (!otpPending) return;
        setOtpResendTimer(30);
        otpTimerRef.current = window.setInterval(() => {
            setOtpResendTimer((t) => {
                if (t <= 1) { window.clearInterval(otpTimerRef.current); return 0; }
                return t - 1;
            });
        }, 1000);
        return () => window.clearInterval(otpTimerRef.current);
    }, [otpPending]);

    /** Transition to OTP screen after successful credential check */
    const enterOtpFlow = (pending: OtpPendingState) => {
        hideAlerts();
        setOtpDigits(['', '', '', '', '', '']);
        setOtpPending(pending);
        window.scrollTo({ top: 0, behavior: 'smooth' });
        setTimeout(() => otpInputRefs.current[0]?.focus({ preventScroll: true }), 150);
    };

    /** Complete login: store session data and redirect */
    const completeLogin = (pending: OtpPendingState) => {
        pending.clearKeys.forEach((k) => localStorage.removeItem(k));
        storeSessionPreview(pending.storageKey, pending.responseData);
        window.location.href = pending.redirectUrl;
    };

    /** Handle "Proceed Without OTP" click */
    const handleSkipOtp = () => {
        if (!otpPending) return;
        setOtpBusy(true);
        showSuccess(`✅ OTP verification skipped. Redirecting...`);
        setTimeout(() => completeLogin(otpPending), 600);
    };

    /** Handle OTP verification (placeholder — always succeeds for now) */
    const handleVerifyOtp = () => {
        if (!otpPending) return;
        const code = otpDigits.join('');
        if (code.length < 6) {
            showError('Please enter the complete 6-digit OTP.');
            return;
        }
        setOtpBusy(true);
        showSuccess(`✅ OTP verified successfully. Redirecting...`);
        setTimeout(() => completeLogin(otpPending), 600);
    };

    /** Handle resend OTP */
    const handleResendOtp = () => {
        if (otpResendTimer > 0) return;
        showSuccess('📨 A new OTP has been sent (simulated).');
        setOtpResendTimer(30);
        window.clearInterval(otpTimerRef.current);
        otpTimerRef.current = window.setInterval(() => {
            setOtpResendTimer((t) => {
                if (t <= 1) { window.clearInterval(otpTimerRef.current); return 0; }
                return t - 1;
            });
        }, 1000);
    };

    /** Go back from OTP screen to login form (and revoke pending server cookie) */
    const handleOtpBack = () => {
        if (otpPending) {
            const portalRole = otpPending.role === 'login' ? 'student' : otpPending.role;
            fetch(`/api/session/${portalRole}/logout`, { method: 'POST', credentials: 'same-origin', cache: 'no-store' }).catch(() => {});
        }
        hideAlerts();
        setOtpPending(null);
        setOtpDigits(['', '', '', '', '', '']);
        setOtpBusy(false);
        window.clearInterval(otpTimerRef.current);
    };

    /** OTP digit input handlers */
    const handleOtpDigitChange = (index: number, value: string) => {
        const digitsOnly = value.replace(/\D/g, '');
        if (!digitsOnly) {
            const next = [...otpDigits];
            next[index] = '';
            setOtpDigits(next);
            return;
        }
        // If mobile SMS autofill or paste entered multiple digits
        if (digitsOnly.length > 1) {
            const next = [...otpDigits];
            for (let i = 0; i < 6; i++) {
                if (index + i < 6 && i < digitsOnly.length) {
                    next[index + i] = digitsOnly[i];
                }
            }
            setOtpDigits(next);
            const nextFocus = Math.min(index + digitsOnly.length, 5);
            otpInputRefs.current[nextFocus]?.focus({ preventScroll: true });
            return;
        }
        // Single digit entered
        const next = [...otpDigits];
        next[index] = digitsOnly;
        setOtpDigits(next);
        if (index < 5) {
            otpInputRefs.current[index + 1]?.focus({ preventScroll: true });
        }
    };

    const handleOtpKeyDown = (index: number, e: KeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'Backspace') {
            if (!otpDigits[index] && index > 0) {
                const next = [...otpDigits];
                next[index - 1] = '';
                setOtpDigits(next);
                otpInputRefs.current[index - 1]?.focus({ preventScroll: true });
            }
        }
        if (e.key === 'Enter' && otpDigits.join('').length === 6) {
            handleVerifyOtp();
        }
    };

    const handleOtpPaste = (e: ClipboardEvent<HTMLInputElement>) => {
        e.preventDefault();
        const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
        if (!pasted) return;
        const next = [...otpDigits];
        for (let i = 0; i < 6; i++) next[i] = pasted[i] || '';
        setOtpDigits(next);
        const focusIdx = Math.min(pasted.length, 5);
        otpInputRefs.current[focusIdx]?.focus({ preventScroll: true });
    };

    /* ---- Student ---- */
    const handleLogin = async (rollValue: string, pinValue: string) => {
        hideAlerts();
        const rollNumber = rollValue.trim();
        const pinV = pinValue.trim();
        if (!rollNumber) {
            showError('Please enter your roll number');
            return;
        }
        setLoginBusy(true);
        try {
            const res = await fetch('/api/auth/login', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ roll_number: rollNumber, pin: pinV }),
            });
            const data = (await res.json()) as StudentLoginResponse;
            if (!res.ok) throw new Error(data.error || 'Login failed');

            enterOtpFlow({
                role: 'login',
                displayName: data.student?.name || rollNumber,
                responseData: data.student,
                redirectUrl: studentTarget(),
                storageKey: 'medpulse_user',
                clearKeys: ['medpulse_patient', 'medpulse_hospital_admin'],
            });
        } catch (err) {
            showError((err as Error).message);
        } finally {
            setLoginBusy(false);
        }
    };

    const quickDemoLogin = () => {
        setAuthMode('login');
        setRoll('235');
        setPin('1234');
        void handleLogin('235', '1234');
    };

    /* ---- Faculty / Admin ---- */
    const handleAdminLogin = async (userValue: string, pinValue: string) => {
        hideAlerts();
        const username = userValue.trim();
        const pinV = pinValue.trim();
        if (!username) {
            showError('Please enter your administrator username');
            return;
        }
        setAdminBusy(true);
        try {
            const res = await fetch('/api/admin/login', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ username, pin: pinV }),
            });
            const data = (await res.json()) as AdminLoginResponse;
            if (!res.ok) throw new Error(data.error || 'Authentication failed');

            enterOtpFlow({
                role: 'admin',
                displayName: data.admin?.name || username,
                responseData: data.admin,
                redirectUrl: portalTarget('/admin', '/admin/admin.html'),
                storageKey: 'medpulse_admin',
                clearKeys: ['medpulse_patient', 'medpulse_hospital_admin'],
            });
        } catch (err) {
            showError((err as Error).message);
        } finally {
            setAdminBusy(false);
        }
    };

    const quickDemoAdminLogin = () => {
        setAuthMode('admin');
        setAdminUser('admin');
        setAdminPin('9999');
        void handleAdminLogin('admin', '9999');
    };

    /* ---- Patient ---- */
    const handlePatientLogin = async (idValue: string, pinValue: string) => {
        hideAlerts();
        const identifier = idValue.trim();
        const pinV = pinValue.trim();
        if (!identifier) {
            showError('Please enter your phone number or Patient UID.');
            return;
        }
        setPatientBusy(true);
        try {
            const res = await fetch('/api/patient/login', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ identifier, pin: pinV }),
            });
            const data = (await res.json()) as PatientLoginResponse;
            if (!res.ok) throw new Error(data.error || 'Patient login failed');

            enterOtpFlow({
                role: 'patient',
                displayName: data.patient?.name || identifier,
                responseData: data.patient,
                redirectUrl: portalTarget('/patient', '/patient/patient.html'),
                storageKey: 'medpulse_patient',
                clearKeys: ['medpulse_user', 'medpulse_admin', 'medpulse_hospital_admin'],
            });
        } catch (err) {
            showError((err as Error).message);
        } finally {
            setPatientBusy(false);
        }
    };

    const quickDemoPatientLogin = () => {
        setAuthMode('patient');
        switchPatientSubMode('login');
        setPatientId('9876543210');
        setPatientPin('1234');
        void handlePatientLogin('9876543210', '1234');
    };

    const togglePatientReferralInput = (checked: boolean) => {
        setPAdopted(checked);
        if (checked) {
            focus('patientReferralCode');
        } else {
            setPRefCode('');
            setRefFeedback((f) => ({ ...f, shown: false }));
            setRefIcon((i) => ({ ...i, shown: false }));
        }
    };

    const verifyPatientReferralCode = async (raw: string) => {
        const code = raw.trim().toUpperCase();
        if (code.length < 4) {
            setRefIcon((i) => ({ ...i, shown: false }));
            setRefFeedback((f) => ({ ...f, shown: false }));
            return;
        }
        setRefIcon({ shown: true, text: '⏳' });
        try {
            const res = await fetch('/api/patient/verify-referral', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ referral_code: code }),
            });
            const data = (await res.json()) as ReferralResponse;
            if (res.ok && data.valid && data.student) {
                setRefIcon({ shown: true, text: '✅' });
                setRefFeedback({ shown: true, ok: true, student: data.student });
            } else {
                setRefIcon({ shown: true, text: '❌' });
                setRefFeedback({ shown: true, ok: false, error: data.error || 'Invalid cadet referral code. Please verify with your medical student.' });
            }
        } catch {
            setRefIcon({ shown: true, text: '⚠' });
        }
    };

    const debounceVerifyReferral = (value: string) => {
        window.clearTimeout(referralTimer.current);
        referralTimer.current = window.setTimeout(() => void verifyPatientReferralCode(value), 350);
    };

    const handlePatientRegister = async (e: FormEvent) => {
        e.preventDefault();
        hideAlerts();
        const name = pName.trim();
        const phone = pPhone.trim().replace(/[^0-9]/g, '');
        const pinV = pPin.trim();
        const age = pAge.trim();
        const refCode = pRefCode.trim();

        if (!name) {
            showError('Please enter patient full name.');
            return;
        }
        if (phone.length < 10) {
            showError('Please enter a valid 10-digit mobile phone number.');
            return;
        }
        if (pAdopted && !refCode) {
            showError('Please enter the cadet referral code or uncheck the adoption box.');
            return;
        }

        setPRegBusy(true);
        try {
            const res = await fetch('/api/patient/register', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    name,
                    phone,
                    pin: pinV,
                    age_years: age ? parseInt(age, 10) : null,
                    gender: pGender,
                    is_adopted: pAdopted,
                    referral_code: refCode,
                }),
            });
            const data = (await res.json()) as PatientLoginResponse;
            if (!res.ok) throw new Error(data.error || 'Patient registration failed');

            showSuccess(`🎉 Registration successful! Welcome, ${data.patient!.name}. Launching health dashboard...`);
            localStorage.removeItem('medpulse_user');
            localStorage.removeItem('medpulse_admin');
            localStorage.removeItem('medpulse_hospital_admin');
            storeSessionPreview('medpulse_patient', data.patient);
            setTimeout(() => {
                window.location.href = portalTarget('/patient', '/patient/patient.html');
            }, 1100);
        } catch (err) {
            showError((err as Error).message);
        } finally {
            setPRegBusy(false);
        }
    };

    /* ---- Hospital ---- */
    const handleHospitalLogin = async (userValue: string, pinValue: string) => {
        hideAlerts();
        const username = userValue.trim();
        const pinV = pinValue.trim();
        if (!username || !pinV) {
            showError('Please enter your hospital staff username and security PIN.');
            return;
        }
        setHospBusy(true);
        try {
            const res = await fetch('/api/hospital/login', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ username, pin: pinV }),
            });
            const data = (await res.json()) as AdminLoginResponse;
            if (!res.ok) throw new Error(data.error || 'Hospital sign in failed');

            enterOtpFlow({
                role: 'hospital',
                displayName: data.admin?.name || username,
                responseData: data.admin,
                redirectUrl: portalTarget('/hospital', '/hospital/hospital.html'),
                storageKey: 'medpulse_hospital_admin',
                clearKeys: ['medpulse_user', 'medpulse_admin', 'medpulse_patient'],
            });
        } catch (err) {
            showError((err as Error).message);
        } finally {
            setHospBusy(false);
        }
    };

    const quickDemoHospitalLogin = () => {
        setAuthMode('hospital');
        setHospUser('hosp_superadmin');
        setHospPin('8888');
        void handleHospitalLogin('hosp_superadmin', '8888');
    };


    const paneClass = (m: AuthMode) => (mode === m ? `auth-pane active ${m === 'login' ? 'slide-left' : 'slide-right'}` : 'auth-pane');
    const paneRef = (m: string) => (el: HTMLDivElement | null) => {
        paneRefs.current[m] = el;
    };
    const view = MODE_VIEW[otpPending ? otpPending.role : mode];
    const wrapperRegister = mode === 'patient' && patientSub === 'register' && !otpPending;
    const wrongPortal = (
        <p className="lp-help">Wrong portal? <a href={homeUrl()}>Choose another portal {ARROW}</a></p>
    );

    return (
        <BodyPortal>
            <main className="lp">
                {/* Brand panel: the portal's own gradient, mark and promise */}
                <aside className="lp-hero">
                    <div className="lp-hero-art" aria-hidden="true">
                        <PortalGlyph mark={portal} size={420} strokeWidth={1.1} />
                    </div>
                    <div className="lp-hero-inner">
                        <a href={homeUrl()} className="lp-brand" title="MedPulseOS home">
                            <span className="lp-brand-mark"><PortalGlyph mark={portal} size={24} strokeWidth={2.1} /></span>
                            <span className="lp-brand-text">
                                <span className="lp-brand-name">MedPulse</span>
                                <span className="lp-brand-portal">{view.label}</span>
                            </span>
                        </a>
                        <div className="lp-hero-copy">
                            <span className="lp-kicker">{view.kicker}</span>
                            <h1 className="lp-headline">{view.headline}</h1>
                            <p className="lp-lead">{view.lead}</p>
                            <ul className="lp-points">
                                {view.points.map((p) => (
                                    <li key={p}>
                                        <span className="lp-check" aria-hidden="true">
                                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5" /></svg>
                                        </span>
                                        {p}
                                    </li>
                                ))}
                            </ul>
                        </div>
                        <div className="lp-hero-foot">
                            <svg className="lp-pulse" viewBox="0 0 240 40" preserveAspectRatio="none" aria-hidden="true">
                                <path d="M0 20h70l8-14 12 28 10-22 7 8h133" />
                            </svg>
                            <span>
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg>
                                Private, secured sign-in with OTP verification
                            </span>
                        </div>
                    </div>
                </aside>

                <section className="lp-main">
                    <div className={wrapperRegister ? 'lp-card is-wide' : 'lp-card'} id="loginWrapper">
                        {otpPending ? (
                            <OtpVerificationPane
                                pending={otpPending}
                                portalLabel={view.label}
                                digits={otpDigits}
                                busy={otpBusy}
                                resendTimer={otpResendTimer}
                                inputRefs={otpInputRefs}
                                alert={alert}
                                success={success}
                                onDigitChange={handleOtpDigitChange}
                                onKeyDown={handleOtpKeyDown}
                                onPaste={handleOtpPaste}
                                onVerify={handleVerifyOtp}
                                onSkip={handleSkipOtp}
                                onResend={handleResendOtp}
                                onBack={handleOtpBack}
                            />
                        ) : (
                            <>
                        <div className="lp-head">
                            <div id="authHeaderIcon" className="lp-head-icon"><PortalGlyph mark={portal} size={24} strokeWidth={2.1} /></div>
                            <div style={{ minWidth: 0 }}>
                                <h2 id="authTitle">{view.title}</h2>
                                <p id="authSubtitle">{view.subtitle}</p>
                            </div>
                        </div>

                        <div id="authAlert" style={{ display: alert.shown ? 'block' : 'none' }} className="alert alert-error" role="alert">{alert.text}</div>
                        <div id="authSuccess" style={{ display: success.shown ? 'block' : 'none' }} className="alert alert-success" role="status">{success.text}</div>

                        {/* PANE 1: Student Sign In */}
                        <div id="loginPane" className={paneClass('login')} ref={paneRef('login')}>
                            <form id="loginForm" onSubmit={(e) => { e.preventDefault(); void handleLogin(roll, pin); }}>
                                <div className="form-group lp-field">
                                    <label htmlFor="rollInput">Student roll number</label>
                                    <input type="text" id="rollInput" placeholder="e.g. 235" required autoFocus autoComplete="username" value={roll} onChange={(e) => setRoll(e.target.value)} />
                                </div>
                                <div className="form-group lp-field">
                                    <label htmlFor="pinInput">PIN</label>
                                    <input type="password" id="pinInput" placeholder="Your PIN" required autoComplete="current-password" inputMode="numeric" value={pin} onChange={(e) => setPin(e.target.value)} />
                                </div>
                                <button type="submit" id="loginSubmitBtn" className="lp-submit" disabled={loginBusy}>
                                    {loginBusy ? 'Signing in…' : <>Sign in <span aria-hidden="true">{ARROW}</span></>}
                                </button>
                            </form>

                            {SHOW_DEMO && (
                                <>
                                    <div className="lp-divider"><span>Field testing or faculty review</span></div>
                                    <button type="button" className="lp-ghost" onClick={quickDemoLogin}>Quick demo sign-in (Roll 235 · Dhruv Patel)</button>
                                </>
                            )}
                            <p className="lp-help">New medical student? Ask your faculty administrator to register you from the Admin portal.</p>
                        </div>

                        {/* PANE 2: Student Registration Panel (not reachable: "register" mode opens the admin pane) */}
                        <div id="registerPane" className="auth-pane" ref={paneRef('register')}>
                            <StudentRegisterForm variant="login" alerts={alerts} />
                            <p className="lp-help">Already registered? <a href={loginUrl('student')}>Sign in {ARROW}</a></p>
                        </div>

                        {/* PANE 3: Faculty / Admin Sign In */}
                        <div id="adminPane" className={paneClass('admin')} ref={paneRef('admin')}>
                            <form id="adminLoginForm" onSubmit={(e) => { e.preventDefault(); void handleAdminLogin(adminUser, adminPin); }}>
                                <div className="form-group lp-field">
                                    <label htmlFor="adminUserInput">Username <Req /></label>
                                    <input type="text" id="adminUserInput" placeholder="e.g. admin" required autoComplete="username" value={adminUser} onChange={(e) => setAdminUser(e.target.value)} />
                                </div>
                                <div className="form-group lp-field">
                                    <label htmlFor="adminPinInput">Security PIN <Req /></label>
                                    <input type="password" id="adminPinInput" placeholder="Your PIN" required autoComplete="current-password" value={adminPin} onChange={(e) => setAdminPin(e.target.value)} />
                                </div>
                                <button type="submit" id="adminSubmitBtn" className="lp-submit" disabled={adminBusy}>
                                    {adminBusy ? 'Signing in…' : <>Sign in <span aria-hidden="true">{ARROW}</span></>}
                                </button>
                            </form>

                            {SHOW_DEMO && (
                                <>
                                    <div className="lp-divider"><span>Faculty testing access</span></div>
                                    <button type="button" className="lp-ghost" onClick={quickDemoAdminLogin}>Quick demo admin sign-in (admin / 9999)</button>
                                </>
                            )}
                            {wrongPortal}
                        </div>

                        {/* PANE 4: Patient Portal (sign in or register) */}
                        <div id="patientPane" className={paneClass('patient')} ref={paneRef('patient')}>
                            <div className="lp-seg" role="group" aria-label="Patient sign in or registration">
                                <button type="button" id="btnPatientSignInMode" aria-pressed={patientSub === 'login'} onClick={() => switchPatientSubMode('login')}>Sign in</button>
                                <button type="button" id="btnPatientRegisterMode" aria-pressed={patientSub === 'register'} onClick={() => switchPatientSubMode('register')}>New patient</button>
                            </div>

                            <form
                                id="patientLoginForm" style={{ display: patientSub === 'login' ? 'block' : 'none' }}
                                onSubmit={(e) => { e.preventDefault(); void handlePatientLogin(patientId, patientPin); }}
                            >
                                <div className="form-group lp-field">
                                    <label htmlFor="patientLoginId">Mobile number or Patient UID <Req /></label>
                                    <input type="text" id="patientLoginId" placeholder="e.g. 9876543210 or PAT-2026-XXXXX" required autoComplete="username" value={patientId} onChange={(e) => setPatientId(e.target.value)} />
                                </div>
                                <div className="form-group lp-field">
                                    <label htmlFor="patientLoginPin">Access PIN <Req /></label>
                                    <input type="password" id="patientLoginPin" placeholder="4-digit PIN" required autoComplete="current-password" inputMode="numeric" value={patientPin} onChange={(e) => setPatientPin(e.target.value)} />
                                </div>
                                <button type="submit" id="patientLoginBtn" className="lp-submit" disabled={patientBusy}>
                                    {patientBusy ? 'Signing in…' : <>Sign in <span aria-hidden="true">{ARROW}</span></>}
                                </button>
                                {SHOW_DEMO && (
                                    <>
                                        <div className="lp-divider"><span>Patient testing access</span></div>
                                        <button type="button" className="lp-ghost" onClick={quickDemoPatientLogin}>Quick demo patient sign-in (9876543210 / 1234)</button>
                                    </>
                                )}
                            </form>

                            <form id="patientRegisterForm" onSubmit={handlePatientRegister} style={{ display: patientSub === 'register' ? 'block' : 'none' }}>
                                <div className="form-group lp-field">
                                    <label htmlFor="patientRegName">Full name <Req /></label>
                                    <input type="text" id="patientRegName" placeholder="e.g. Rajeshbhai Vora" required autoComplete="name" value={pName} onChange={(e) => setPName(e.target.value)} />
                                </div>
                                <div className="reg-grid-2 lp-field">
                                    <div className="form-group">
                                        <label htmlFor="patientRegPhone">Mobile number <Req /></label>
                                        <input type="tel" id="patientRegPhone" placeholder="10 digits" required maxLength={10} autoComplete="tel-national" value={pPhone} onChange={(e) => setPPhone(e.target.value)} />
                                    </div>
                                    <div className="form-group">
                                        <label htmlFor="patientRegPin">Choose a PIN <Req /></label>
                                        <input type="password" id="patientRegPin" placeholder="4–6 digits" minLength={4} maxLength={6} required autoComplete="new-password" inputMode="numeric" value={pPin} onChange={(e) => setPPin(e.target.value)} />
                                    </div>
                                </div>
                                <div className="reg-grid-2 lp-field">
                                    <div className="form-group">
                                        <label htmlFor="patientRegAge">Age (years)</label>
                                        <input type="number" id="patientRegAge" placeholder="e.g. 48" min={0} max={120} value={pAge} onChange={(e) => setPAge(e.target.value)} />
                                    </div>
                                    <div className="form-group">
                                        <label htmlFor="patientRegGender">Gender</label>
                                        <select id="patientRegGender" value={pGender} onChange={(e) => setPGender(e.target.value)}>
                                            <option value="M">Male</option>
                                            <option value="F">Female</option>
                                            <option value="Other">Other</option>
                                        </select>
                                    </div>
                                </div>

                                <div className="lp-ref">
                                    <label className="lp-ref-toggle">
                                        <input type="checkbox" id="patientIsAdopted" checked={pAdopted} onChange={(e) => togglePatientReferralInput(e.target.checked)} />
                                        <span>Adopted by a medical student? Link to them</span>
                                    </label>
                                    <div id="patientReferralArea" className="lp-ref-body" style={{ display: pAdopted ? 'block' : 'none' }}>
                                        <label htmlFor="patientReferralCode">Student referral code *</label>
                                        <div style={{ position: 'relative' }}>
                                            <input
                                                type="text" id="patientReferralCode" placeholder="e.g. SAL-235-DA9B" value={pRefCode}
                                                onChange={(e) => { setPRefCode(e.target.value); debounceVerifyReferral(e.target.value); }}
                                            />
                                            <span id="patientRefStatusIcon" className="lp-ref-status" style={{ display: refIcon.shown ? 'block' : 'none' }}>{refIcon.text}</span>
                                        </div>
                                        <ReferralFeedback state={refFeedback} />
                                    </div>
                                </div>

                                <button type="submit" id="patientRegBtn" className="lp-submit" disabled={pRegBusy}>
                                    {pRegBusy ? 'Registering…' : <>Register and open my portal <span aria-hidden="true">{ARROW}</span></>}
                                </button>
                            </form>

                            {wrongPortal}
                        </div>

                        {/* PANE 5: Hospital staff sign in */}
                        <div id="hospitalPane" className={paneClass('hospital')} ref={paneRef('hospital')}>
                            <form id="hospitalLoginForm" onSubmit={(e) => { e.preventDefault(); void handleHospitalLogin(hospUser, hospPin); }}>
                                <div className="lp-note">
                                    <PortalGlyph mark="hospital" size={18} />
                                    <div><strong>Hospital staff only.</strong> Super admins (1–3) and admins (up to 20) see Family Adoption Programme patients across institutions.</div>
                                </div>
                                <div className="form-group lp-field">
                                    <label htmlFor="hospUsernameInput">Staff username or ID</label>
                                    <input type="text" id="hospUsernameInput" placeholder="e.g. hosp_superadmin or phone" required autoComplete="username" value={hospUser} onChange={(e) => setHospUser(e.target.value)} />
                                </div>
                                <div className="form-group lp-field">
                                    <label htmlFor="hospPinInput">Security PIN</label>
                                    <input type="password" id="hospPinInput" placeholder="Your PIN" required autoComplete="current-password" value={hospPin} onChange={(e) => setHospPin(e.target.value)} />
                                </div>
                                <button type="submit" id="hospSubmitBtn" className="lp-submit" disabled={hospBusy}>
                                    {hospBusy ? 'Signing in…' : <>Sign in <span aria-hidden="true">{ARROW}</span></>}
                                </button>
                            </form>

                            {SHOW_DEMO && (
                                <>
                                    <div className="lp-divider"><span>Hospital testing access</span></div>
                                    <button type="button" className="lp-ghost" onClick={quickDemoHospitalLogin}>Quick demo hospital sign-in (hosp_superadmin / 8888)</button>
                                </>
                            )}
                            {wrongPortal}
                        </div>
                            </>
                        )}
                    </div>

                    <footer className="lp-foot">
                        MedPulse &middot; SAL Education &copy; 2026 &middot; <a href={homeUrl()}>MedPulseOS</a>
                    </footer>
                </section>
            </main>
        </BodyPortal>
    );
}

function ReferralFeedback({ state }: { state: FeedbackState }) {
    const base: CSSProperties = { fontSize: '0.78rem', marginTop: 6, display: state.shown ? 'block' : 'none' };
    if (state.ok === null) return <div id="patientRefFeedback" style={base} />;
    const tone: CSSProperties = state.ok
        ? { color: '#065f46', background: '#ecfdf5', border: '1px solid #a7f3d0', padding: '6px 10px', borderRadius: 6 }
        : { color: '#b91c1c', background: '#fef2f2', border: '1px solid #fecaca', padding: '6px 10px', borderRadius: 6 };
    return (
        <div id="patientRefFeedback" style={{ ...base, ...tone }}>
            {state.ok && state.student ? (
                <>
                    <strong>Linked Cadet:</strong> {state.student.name} • Roll {state.student.roll_number} • {state.student.college_name || 'Medical College'}
                </>
            ) : (
                state.error
            )}
        </div>
    );
}

/* ─── OTP Verification Pane (colours come from the portal palette in login.css) ─── */
interface OtpPaneProps {
    pending: OtpPendingState;
    portalLabel: string;
    digits: string[];
    busy: boolean;
    resendTimer: number;
    inputRefs: React.MutableRefObject<(HTMLInputElement | null)[]>;
    alert: { text: string; shown: boolean };
    success: { text: string; shown: boolean };
    onDigitChange: (index: number, value: string) => void;
    onKeyDown: (index: number, e: KeyboardEvent<HTMLInputElement>) => void;
    onPaste: (e: ClipboardEvent<HTMLInputElement>) => void;
    onVerify: () => void;
    onSkip: () => void;
    onResend: () => void;
    onBack: () => void;
}

function OtpVerificationPane({ pending, portalLabel, digits, busy, resendTimer, inputRefs, alert, success, onDigitChange, onKeyDown, onPaste, onVerify, onSkip, onResend, onBack }: OtpPaneProps) {
    const otpFilled = digits.join('').length === 6;
    const mark = MODE_PORTAL[pending.role];

    return (
        <div className="lp-otp" id="otpPane">
            <div className="lp-otp-top">
                <button type="button" className="lp-back" onClick={onBack}>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M19 12H5" /><path d="m12 19-7-7 7-7" />
                    </svg>
                    <span>Back</span>
                </button>
                <span className="lp-badge"><PortalGlyph mark={mark} size={13} strokeWidth={2.4} />{portalLabel}</span>
            </div>

            <div className="lp-otp-head">
                <div className="lp-otp-icon" aria-hidden="true">
                    <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                        <rect x="4" y="11" width="16" height="10" rx="2.5" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /><path d="M12 15v2" />
                    </svg>
                </div>
                <h2>Verify it&rsquo;s you</h2>
                <p>Enter the 6-digit code sent to your registered contact.</p>
                <span className="lp-who"><PortalGlyph mark={mark} size={14} strokeWidth={2.3} />{pending.displayName}</span>
            </div>

            <div id="otpAlert" style={{ display: alert.shown ? 'block' : 'none' }} className="alert alert-error" role="alert">{alert.text}</div>
            <div id="otpSuccess" style={{ display: success.shown ? 'block' : 'none' }} className="alert alert-success" role="status">{success.text}</div>

            <div className="lp-otp-boxes" role="group" aria-label="6-digit verification code">
                {digits.map((d, i) => (
                    <input
                        key={i}
                        ref={(el) => { inputRefs.current[i] = el; }}
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        autoComplete={i === 0 ? 'one-time-code' : 'off'}
                        maxLength={1}
                        value={d}
                        aria-label={`Digit ${i + 1}`}
                        onChange={(e) => onDigitChange(i, e.target.value)}
                        onKeyDown={(e) => onKeyDown(i, e)}
                        onPaste={i === 0 ? onPaste : undefined}
                        className={d ? 'lp-otp-digit is-filled' : 'lp-otp-digit'}
                        disabled={busy}
                        id={`otpDigit${i}`}
                    />
                ))}
            </div>

            <div className="lp-resend">
                {resendTimer > 0 ? (
                    <span>Resend code in <strong>{resendTimer}s</strong></span>
                ) : (
                    <button type="button" onClick={onResend}>Resend code</button>
                )}
            </div>

            <button type="button" id="otpVerifyBtn" onClick={onVerify} disabled={!otpFilled || busy} className={otpFilled ? 'lp-submit' : 'lp-submit is-empty'}>
                {busy ? 'Verifying…' : <>Verify and continue <span aria-hidden="true">{ARROW}</span></>}
            </button>

            <button type="button" id="otpSkipBtn" onClick={onSkip} disabled={busy} className="lp-ghost">
                Continue without OTP
            </button>

            <div className="lp-note">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10" /><path d="M12 16v-4" /><path d="M12 8h.01" /></svg>
                <div>
                    <strong>OTP provider not configured yet.</strong> Once SMS/email OTP is connected, verification becomes mandatory. Until then you can continue without OTP.
                </div>
            </div>
        </div>
    );
}
