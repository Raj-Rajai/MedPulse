/**
 * Browser side of the portal subdomains (server side: apps/api/src/portals/portal-hosts.ts).
 *
 * A host whose first label is a portal name (student., admin., patient., hospital.<domain>)
 * serves only that portal. Any other host serves every portal under its own path, as before.
 */
export const PORTALS = ['student', 'admin', 'patient', 'hospital'] as const;
export type Portal = (typeof PORTALS)[number];

/** The portal this host is dedicated to, or null on a shared host. */
export function hostPortal(hostname: string = window.location.hostname): Portal | null {
    const host = hostname.toLowerCase();
    const dot = host.indexOf('.');
    if (dot <= 0 || dot === host.length - 1) return null;
    const label = host.slice(0, dot);
    return (PORTALS as readonly string[]).includes(label) ? (label as Portal) : null;
}

/**
 * Link to `path` in `portal`. On a dedicated portal host this points at that portal's own host
 * (same domain, port and scheme); on a shared host it is just the path.
 */
export function portalUrl(portal: Portal, path: string): string {
    if (!hostPortal() || hostPortal() === portal) return path;
    const { protocol, host } = window.location;
    return `${protocol}//${portal}.${host.slice(host.indexOf('.') + 1)}${path}`;
}

/** Absolute form of a link from portalUrl/loginUrl, for links that are copied or shared. */
export function absoluteUrl(url: string): string {
    return url.startsWith('/') ? window.location.origin + url : url;
}

/**
 * Each portal has its own sign-in page: `/login` on its dedicated host, `/<portal>/login` on a shared host.
 * `query` is appended as-is (e.g. { redirect: '/admin.html', session_expired: '1' }).
 */
export function loginUrl(portal: Portal, query: Record<string, string> = {}): string {
    const qs = new URLSearchParams(query).toString();
    const path = (hostPortal() ? '/login' : `/${portal}/login`) + (qs ? `?${qs}` : '');
    return portalUrl(portal, path);
}

/** The MedPulseOS home page (portal chooser): the bare domain from a portal host, "/" elsewhere. */
export function homeUrl(): string {
    if (!hostPortal()) return '/';
    const { protocol, host } = window.location;
    return `${protocol}//${host.slice(host.indexOf('.') + 1)}/`;
}
