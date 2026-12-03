import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { ServerResponse } from 'node:http';

const __dirname = fileURLToPath(new URL('.', import.meta.url));

/**
 * Multi-page build. Every HTML file under pages/ becomes a page at the same URL path it had
 * in the original frontend/ folder (pages/hospital/hospital.html -> dist/hospital/hospital.html),
 * so the NestJS portal routes serve the React build unchanged (MEDPULSE_FRONTEND_DIR=apps/web/dist).
 * Shared pages and their assets live in dist/shared, which the server mounts at "/".
 */
const pagesDir = resolve(__dirname, 'pages');
const inputs: Record<string, string> = {};
for (const dir of readdirSync(pagesDir)) {
    const full = resolve(pagesDir, dir);
    if (!statSync(full).isDirectory()) continue;
    for (const f of readdirSync(full)) if (f.endsWith('.html')) inputs[`${dir}/${f.replace(/\.html$/, '')}`] = resolve(full, f);
}

/** Match the page aliases and shared public files served by the API in production. */
function portalDevRoutes(): Plugin {
    const aliases: Record<string, string> = {
        '/': '/shared/home.html',
        '/home.html': '/shared/home.html',
        '/index.html': '/student/index.html',
        '/admin.html': '/admin/admin.html',
        '/hospital.html': '/hospital/hospital.html',
        '/patient.html': '/patient/patient.html',
    };
    for (const page of ['family-manage', 'entry', 'analytics', 'exams', 'profile', 'schedule']) {
        aliases[`/${page}.html`] = `/student/${page}.html`;
    }
    for (const [portal, page] of Object.entries({ admin: 'admin', hospital: 'hospital', patient: 'patient', student: 'profile' })) {
        aliases[`/${portal}`] = aliases[`/${portal}/`] = `/${portal}/${page}.html`;
        aliases[`/${portal}/login`] = `/${portal}/login.html`;
    }
    const redirects: Record<string, string> = {
        '/register': '/admin/login',
        '/register.html': '/admin/login',
        '/attendance': '/profile.html',
        '/attendance.html': '/profile.html',
        '/student/attendance.html': '/profile.html',
    };
    const sharedPublic = resolve(__dirname, 'public/shared');

    // Portal subdomains (admin.localhost:5173, ...), same rules as apps/api/src/portals/portal-hosts.ts.
    const PORTALS = ['student', 'admin', 'patient', 'hospital'];
    const ROLE_FLAGS = ['admin', 'patient', 'hospital'];
    const STUDENT_PAGES = ['index', 'family-manage', 'entry', 'analytics', 'exams', 'profile', 'schedule', 'attendance'];
    const isLoginPath = (p: string) => /^\/((student|admin|patient|hospital)\/)?(login|register)(\.html)?$/i.test(p);
    const loginRole = (params: URLSearchParams) => ROLE_FLAGS.find((r) => params.get(r) === '1') || 'student';
    const searchWithoutFlags = (params: URLSearchParams) => {
        const rest = new URLSearchParams(params);
        ROLE_FLAGS.forEach((r) => rest.delete(r));
        const qs = rest.toString();
        return qs ? `?${qs}` : '';
    };
    const hostPortal = (host = '') => {
        const name = host.replace(/:\d+$/, '').toLowerCase();
        const dot = name.indexOf('.');
        return dot > 0 && dot < name.length - 1 && PORTALS.includes(name.slice(0, dot)) ? name.slice(0, dot) : null;
    };
    const pagePortal = (pathname: string, params: URLSearchParams) => {
        if (!/(^|\/)[^.]*$|\.html$/.test(pathname)) return null;
        const p = pathname.toLowerCase();
        for (const portal of ['admin', 'hospital', 'patient', 'student']) {
            if (p === `/${portal}` || p === `/${portal}.html` || p.startsWith(`/${portal}/`)) return portal;
        }
        const page = p.replace(/^\//, '').replace(/\.html$/, '');
        if (STUDENT_PAGES.includes(page)) return 'student';
        if (page === 'register') return 'admin';
        if (page === 'login') return ROLE_FLAGS.find((r) => params.get(r) === '1') || null;
        return null;
    };
    const pathOnPortalHost = (portal: string, url: URL) => {
        const p = url.pathname.toLowerCase();
        if (isLoginPath(p)) return '/login' + searchWithoutFlags(url.searchParams);
        if (p === `/${portal}` || p === `/${portal}/`) return '/' + searchWithoutFlags(url.searchParams);
        return url.pathname + url.search;
    };
    const send302 = (res: ServerResponse, location: string) => {
        res.writeHead(302, { Location: location });
        res.end();
    };
    return {
        name: 'portal-dev-routes',
        configureServer(server) {
            server.middlewares.use((req, res, next) => {
                const url = new URL(req.url || '/', 'http://localhost');
                const host = req.headers.host || '';
                const dedicated = hostPortal(host);
                const internal = url.pathname.startsWith('/@') || url.pathname.startsWith('/src/') || url.pathname.startsWith('/node_modules/') || url.pathname.startsWith('/api/');
                if (dedicated && !internal) {
                    if (url.pathname === '/') {
                        if (dedicated === 'student') return send302(res, '/profile.html');
                        req.url = `/${dedicated}/${dedicated}.html` + url.search;
                        return next();
                    }
                    const owner = pagePortal(url.pathname, url.searchParams);
                    if (owner && owner !== dedicated) {
                        return send302(res, `//${owner}.${host.slice(host.indexOf('.') + 1)}${pathOnPortalHost(owner, url)}`);
                    }
                    if (url.pathname === '/login' || url.pathname === '/login.html') {
                        req.url = `/${dedicated}/login.html` + url.search;
                        return next();
                    }
                }
                if (url.pathname === '/login' || url.pathname === '/login.html') {
                    return send302(res, `/${loginRole(url.searchParams)}/login${searchWithoutFlags(url.searchParams)}`);
                }
                const redirect = redirects[url.pathname];
                if (redirect) return send302(res, redirect + url.search);
                if (aliases[url.pathname]) {
                    req.url = aliases[url.pathname] + url.search;
                } else {
                    const publicFile = resolve(sharedPublic, '.' + url.pathname);
                    if (publicFile.startsWith(sharedPublic + '/') || publicFile.startsWith(sharedPublic + '\\')) {
                        if (existsSync(publicFile) && statSync(publicFile).isFile()) {
                            req.url = '/shared' + url.pathname + url.search;
                        }
                    }
                }
                next();
            });
        },
    };
}

export default defineConfig({
    root: pagesDir,
    publicDir: resolve(__dirname, 'public'),
    plugins: [portalDevRoutes(), react()],
    resolve: {
        alias: { '/src': resolve(__dirname, 'src') },
    },
    build: {
        outDir: resolve(__dirname, 'dist'),
        emptyOutDir: true,
        // lightningcss (Vite 8 default) rejects ::picker(select):popover-open in controls.css
        cssMinify: 'esbuild',
        // The student portal bundle is ~560 kB (163 kB gzipped); raise the 500 kB warning threshold.
        chunkSizeWarningLimit: 700,
        assetsDir: 'shared/assets',
        rollupOptions: { input: inputs },
    },
    // Bundles are written to dist/shared/assets but served from /assets (dist/shared is the site root).
    experimental: {
        renderBuiltUrl(filename) {
            return '/' + filename.replace(/^shared\//, '');
        },
    },
    server: {
        host: true,
        port: 5173,
        // Preserve the browser-facing host so the API can verify same-origin writes.
        proxy: { '/api': { target: 'http://localhost:3000', changeOrigin: false } },
    },
});
