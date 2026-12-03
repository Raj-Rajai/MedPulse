import * as path from 'node:path';
import express, { Express, Request, Response } from 'express';
import { REPO_ROOT } from '../database/paths';
import { loginRole, portalHostMiddleware, searchWithoutRoleFlags } from './portal-hosts';

/**
 * Page routes + static folders for the four portals and the shared pages.
 * Mirrors backend/portals/*.portal.js and the static/alias routes in backend/server.js.
 *
 * FRONTEND_DIR points at the built React portals (default: <repo>/apps/web/dist). When the React build
 * replaces a portal, its route here is switched to the React bundle.
 */
export const FRONTEND_DIR = process.env.MEDPULSE_FRONTEND_DIR
    ? path.resolve(process.env.MEDPULSE_FRONTEND_DIR)
    : path.join(REPO_ROOT, 'apps', 'web', 'dist');

export const SHARED_DIR = path.join(FRONTEND_DIR, 'shared');
export const SPA_INDEX = path.join(SHARED_DIR, 'index.html');
export const HOME_PAGE = path.join(SHARED_DIR, 'home.html');

export function registerPortals(app: Express): void {
    // Dedicated portal hosts (student./admin./patient./hospital.<domain>); a no-op on any other host.
    app.use(portalHostMiddleware(FRONTEND_DIR));

    // ADMIN portal
    {
        const dir = path.join(FRONTEND_DIR, 'admin');
        app.get(['/admin', '/admin/'], (_req: Request, res: Response) => res.sendFile(path.join(dir, 'admin.html')));
        app.get(['/admin/admin.html', '/admin.html'], (_req: Request, res: Response) => res.sendFile(path.join(dir, 'admin.html')));
        app.get('/admin/login', (_req: Request, res: Response) => res.sendFile(path.join(dir, 'login.html')));
        app.use('/admin', express.static(dir));
    }
    // HOSPITAL portal
    {
        const dir = path.join(FRONTEND_DIR, 'hospital');
        app.get(['/hospital', '/hospital/'], (_req: Request, res: Response) => res.sendFile(path.join(dir, 'hospital.html')));
        app.get(['/hospital/hospital.html', '/hospital.html'], (_req: Request, res: Response) => res.sendFile(path.join(dir, 'hospital.html')));
        app.get('/hospital/login', (_req: Request, res: Response) => res.sendFile(path.join(dir, 'login.html')));
        app.use('/hospital', express.static(dir));
    }
    // PATIENT portal
    {
        const dir = path.join(FRONTEND_DIR, 'patient');
        app.get(['/patient', '/patient/'], (_req: Request, res: Response) => res.sendFile(path.join(dir, 'patient.html')));
        app.get(['/patient/patient.html', '/patient.html'], (_req: Request, res: Response) => res.sendFile(path.join(dir, 'patient.html')));
        app.get('/patient/login', (_req: Request, res: Response) => res.sendFile(path.join(dir, 'login.html')));
        app.use('/patient', express.static(dir));
    }
    // STUDENT portal
    {
        const dir = path.join(FRONTEND_DIR, 'student');
        app.get(['/student', '/student/'], (_req: Request, res: Response) => res.sendFile(path.join(dir, 'profile.html')));
        for (const page of ['index', 'family-manage', 'entry', 'analytics', 'exams', 'profile', 'schedule']) {
            app.get([`/student/${page}.html`, `/${page}.html`], (_req: Request, res: Response) => res.sendFile(path.join(dir, `${page}.html`)));
        }
        app.get(['/student/attendance.html', '/attendance.html', '/attendance'], (_req: Request, res: Response) => res.redirect('/profile.html'));
        app.get('/student/login', (_req: Request, res: Response) => res.sendFile(path.join(dir, 'login.html')));
        app.use('/student', express.static(dir));
    }

    // MedPulseOS home page: hero + links to the four portals
    app.get(['/', '/home.html'], (_req: Request, res: Response) => res.sendFile(HOME_PAGE));

    // Each portal has its own sign-in page; the old shared one forwards there (?admin=1 etc. pick the portal).
    app.get(['/login', '/login.html'], (req: Request, res: Response) =>
        res.redirect(`/${loginRole(req.query as Record<string, unknown>)}/login${searchWithoutRoleFlags(req.originalUrl)}`));
    // Students are registered by faculty from the admin console.
    app.get(['/register', '/register.html'], (_req: Request, res: Response) => res.redirect('/admin/login'));

    // Vite content-hashed assets (immutable 1-year cache; eliminates 304 round-trips)
    app.use('/assets', express.static(path.join(SHARED_DIR, 'assets'), { maxAge: '1y', immutable: true }));

    // Shared frontend assets (styles, scripts, icons, vendor, login, index)
    app.use(express.static(SHARED_DIR, { maxAge: '1h' }));
    // Legacy public directory for full fallback safety
    app.use(express.static(path.join(FRONTEND_DIR, '..', 'public'), { maxAge: '1h' }));
}
