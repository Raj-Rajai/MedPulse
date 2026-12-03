import * as path from 'node:path';
import type { NextFunction, Request, Response } from 'express';

/**
 * Subdomain routing for the four portals.
 *
 * When the first label of the request host is a portal name, that host serves only that portal:
 *   student.<domain>  -> student pages      admin.<domain>    -> admin console
 *   patient.<domain>  -> patient portal     hospital.<domain> -> hospital portal
 * Any other host (the bare domain, www., *.onrender.com, localhost, an IP) keeps the original
 * single-host layout where every portal lives under its own path.
 *
 * Nothing needs configuring: the browser-side helper (apps/web/src/shared/portal-host.ts) uses the
 * same rule, so pages and server always agree. Local testing works with student.localhost:3000 etc.
 *
 * Optional MEDPULSE_PORTAL_DOMAIN (e.g. medpulseos.com): on that bare domain (and www.) the home page
 * stays, and every portal page is sent to its subdomain, e.g. medpulseos.com/admin/ -> admin.medpulseos.com/.
 */
export const PORTALS = ['student', 'admin', 'patient', 'hospital'] as const;
export type Portal = (typeof PORTALS)[number];

const isPortal = (value: string): value is Portal => (PORTALS as readonly string[]).includes(value);

/** The portal a host is dedicated to, or null for a shared (all-portals) host. */
export function portalForHost(host: string | undefined): Portal | null {
    if (!host) return null;
    const hostname = host.replace(/:\d+$/, '').toLowerCase();
    const dot = hostname.indexOf('.');
    if (dot <= 0 || dot === hostname.length - 1) return null;
    const label = hostname.slice(0, dot);
    return isPortal(label) ? label : null;
}

/**
 * Absolute (scheme-relative) URL of `pathAndQuery` on another portal's host, keeping the domain and port.
 * Scheme-relative so it stays on https behind a TLS-terminating proxy without trusting X-Forwarded-Proto.
 */
export function portalHostUrl(currentHost: string, portal: Portal, pathAndQuery: string): string {
    const rest = currentHost.slice(currentHost.indexOf('.') + 1);
    return `//${portal}.${rest}${pathAndQuery}`;
}

const STUDENT_PAGES = new Set(['index', 'family-manage', 'entry', 'analytics', 'exams', 'profile', 'schedule', 'attendance']);
const ROLE_FLAGS = ['admin', 'patient', 'hospital'] as const;

/** Pages are extension-less paths or .html files; everything else (scripts, images, fonts) is an asset. */
function isPageRequest(pathname: string): boolean {
    const ext = path.posix.extname(pathname);
    return ext === '' || ext === '.html';
}

/**
 * Which portal a page path belongs to. null means a shared page (`/`, login, 404) that every host serves.
 * The legacy shared login page belongs to whichever portal its query string selects (?admin=1, ...);
 * registration is done by faculty, so /register belongs to the admin portal.
 */
export function portalForPage(pathname: string, query: Record<string, unknown> = {}): Portal | null {
    if (!isPageRequest(pathname)) return null;
    const p = pathname.toLowerCase();
    for (const portal of ['admin', 'hospital', 'patient', 'student'] as const) {
        if (p === `/${portal}` || p === `/${portal}.html` || p.startsWith(`/${portal}/`)) return portal;
    }
    const page = p.replace(/^\//, '').replace(/\.html$/, '');
    if (STUDENT_PAGES.has(page)) return 'student';
    if (page === 'register') return 'admin';
    if (page === 'login') return ROLE_FLAGS.find((role) => query[role] === '1') ?? null;
    return null;
}

/** Role selected by a legacy /login.html?admin=1 style URL (student when none). */
export function loginRole(query: Record<string, unknown> = {}): Portal {
    return ROLE_FLAGS.find((role) => query[role] === '1') ?? 'student';
}

/** The query string of `originalUrl` without the legacy role flags ("" when nothing is left). */
export function searchWithoutRoleFlags(originalUrl: string): string {
    const q = originalUrl.indexOf('?');
    if (q === -1) return '';
    const params = new URLSearchParams(originalUrl.slice(q + 1));
    for (const role of ROLE_FLAGS) params.delete(role);
    const rest = params.toString();
    return rest ? `?${rest}` : '';
}

const isLoginPath = (p: string) => /^\/((student|admin|patient|hospital)\/)?(login|register)(\.html)?$/i.test(p);

/**
 * The path a portal page has on that portal's own host: sign-in pages become /login,
 * /<portal> and /<portal>/ become /, everything else keeps its path. Legacy role flags are dropped.
 */
export function pathOnPortalHost(portal: Portal, pathname: string, originalUrl: string): string {
    const search = searchWithoutRoleFlags(originalUrl);
    if (isLoginPath(pathname)) return `/login${search}`;
    const p = pathname.toLowerCase();
    if (p === `/${portal}` || p === `/${portal}/`) return `/${search}`;
    const q = originalUrl.indexOf('?');
    return q === -1 ? originalUrl : originalUrl.slice(0, q) + search;
}

/** Host of the configured bare domain (with any port), when `host` is that domain or its www. alias. */
function bareDomainHost(host: string, domain: string | undefined): string | null {
    if (!domain) return null;
    const name = host.replace(/:\d+$/, '').toLowerCase();
    const want = domain.trim().toLowerCase().replace(/^www\./, '');
    if (name !== want && name !== `www.${want}`) return null;
    return host.replace(/^www\./i, '');
}

/** The page each dedicated host opens at "/". */
const HOME_PAGE: Record<Exclude<Portal, 'student'>, string> = {
    admin: path.join('admin', 'admin.html'),
    hospital: path.join('hospital', 'hospital.html'),
    patient: path.join('patient', 'patient.html'),
};

/**
 * Mounted before the portal page routes. On a dedicated portal host it:
 *  - opens that portal at "/" (the student host keeps its /profile.html home),
 *  - serves the portal's own sign-in page at /login,
 *  - sends pages of other portals to their own host,
 *  - leaves /api, assets and shared pages alone.
 * On the configured bare domain it sends portal pages to their subdomains. Elsewhere it does nothing.
 */
export function portalHostMiddleware(frontendDir: string, opts: { domain?: string } = {}) {
    return (req: Request, res: Response, next: NextFunction) => {
        const host = req.headers.host;
        if (!host) return next();
        if (req.method !== 'GET' && req.method !== 'HEAD') return next();
        if (req.path === '/api' || req.path.startsWith('/api/') || req.path.startsWith('/assets/')) return next();
        const query = req.query as Record<string, unknown>;
        const hostPortal = portalForHost(host);

        if (!hostPortal) {
            const bare = bareDomainHost(host, opts.domain ?? process.env.MEDPULSE_PORTAL_DOMAIN);
            if (!bare || req.path === '/') return next();
            const pagePortal = isLoginPath(req.path) && !portalForPage(req.path, query)
                ? loginRole(query)
                : portalForPage(req.path, query);
            if (!pagePortal) return next();
            return res.redirect(302, `//${pagePortal}.${bare}${pathOnPortalHost(pagePortal, req.path, req.originalUrl)}`);
        }

        if (req.path === '/') {
            if (hostPortal === 'student') return res.redirect('/profile.html');
            return res.sendFile(path.join(frontendDir, HOME_PAGE[hostPortal]));
        }

        const pagePortal = portalForPage(req.path, query);
        if (pagePortal && pagePortal !== hostPortal) {
            return res.redirect(302, portalHostUrl(host, pagePortal, pathOnPortalHost(pagePortal, req.path, req.originalUrl)));
        }
        if (req.path === '/login' || req.path === '/login.html') {
            return res.sendFile(path.join(frontendDir, hostPortal, 'login.html'));
        }
        next();
    };
}
