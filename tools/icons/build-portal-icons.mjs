/**
 * Builds the favicon + installable-app icon set of every MedPulse app:
 * the MedPulseOS home (main domain) and the four portal subdomains.
 *
 *   node tools/icons/build-portal-icons.mjs
 *
 * Writes apps/web/public/shared/icons/<app>/:
 *   favicon.svg            browser tab icon (rounded tile, portal gradient)
 *   favicon-32.png         PNG fallback for browsers without SVG favicons
 *   apple-touch-icon.png   180px, full bleed (iOS rounds the corners itself)
 *   icon-192.png / -512    "any" purpose app icons (rounded tile on transparent)
 *   maskable-192.png / -512 "maskable" app icons (full bleed, glyph inside the safe zone)
 *
 * Colours mirror each portal's own UI (login, OTP and dashboard share them).
 * PNGs are rendered with Playwright's Chromium, so no image library is needed.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const outRoot = join(root, 'apps', 'web', 'public', 'shared', 'icons');

/** 24×24 line glyphs (stroke = currentColor). */
const GLYPHS = {
    pulse: '<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>',
    student: '<path d="M22 9.5 12 4.5 2 9.5l10 5 10-5Z"/><path d="M6 11.6v4.9c3.4 2.9 8.6 2.9 12 0v-4.9"/><path d="M22 9.5v5.5"/>',
    admin: '<path d="M12 21.5s7.5-3.6 7.5-9.6V5.4L12 2.5 4.5 5.4v6.5c0 6 7.5 9.6 7.5 9.6Z"/><path d="m8.8 12 2.2 2.2 4.2-4.4"/>',
    patient: '<path d="M19.5 13.6c1.5-1.5 2.5-3 2.5-5A5.1 5.1 0 0 0 16.9 3.5c-1.9 0-3.3.7-4.9 2.3C10.4 4.2 9 3.5 7.1 3.5A5.1 5.1 0 0 0 2 8.6c0 2 1 3.5 2.5 5L12 21Z"/><path d="M3.5 12h5l1.5-2.5 2.5 5 2-3.5h6"/>',
    hospital: '<path d="M12 6.5v5"/><path d="M9.5 9h5"/><path d="M17.5 21.5V4.5a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v17"/><path d="M6.5 11.5H4.5a2 2 0 0 0-2 2v8"/><path d="M17.5 11.5h2a2 2 0 0 1 2 2v8"/><path d="M10 21.5v-4h4v4"/><path d="M1.5 21.5h21"/>',
};

/** Must match apps/web/src/shared/portal-theme.ts. */
export const APPS = {
    main: { glyph: 'pulse', stops: ['#0f6b5f', '#0c5a50', '#073f38'], ink: '#f0c879' },
    student: { glyph: 'student', stops: ['#7c3aed', '#6d28d9', '#4f46e5'], ink: '#ffffff' },
    admin: { glyph: 'admin', stops: ['#3b82f6', '#1d4ed8', '#1e3a8a'], ink: '#ffffff' },
    patient: { glyph: 'patient', stops: ['#14907f', '#0f766e', '#102e2a'], ink: '#ffffff' },
    hospital: { glyph: 'hospital', stops: ['#12a58f', '#087e72', '#06564f'], ink: '#ffffff' },
};

function gradient(id, stops) {
    return `<linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1">` +
        stops.map((c, i) => `<stop offset="${(i / (stops.length - 1)).toFixed(2)}" stop-color="${c}"/>`).join('') +
        '</linearGradient>';
}

/**
 * One icon as SVG.
 * shape: 'tile' = rounded square with padding (favicons, "any" icons); 'bleed' = full square (maskable, apple).
 * glyphRatio: glyph width as a share of the canvas.
 */
function iconSvg(app, { size, shape, glyphRatio, stroke = 2 }) {
    const a = APPS[app];
    const pad = shape === 'tile' ? Math.round(size * 0.04) : 0;
    const tile = size - pad * 2;
    const radius = shape === 'tile' ? Math.round(tile * 0.24) : 0;
    const g = size * glyphRatio;
    const scale = g / 24;
    const offset = (size - g) / 2;
    const id = `g-${app}`;
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">` +
        `<defs>${gradient(id, a.stops)}<radialGradient id="${id}-hl" cx="0.25" cy="0.15" r="0.9"><stop offset="0" stop-color="#fff" stop-opacity="0.28"/><stop offset="0.55" stop-color="#fff" stop-opacity="0"/></radialGradient></defs>` +
        `<rect x="${pad}" y="${pad}" width="${tile}" height="${tile}" rx="${radius}" fill="url(#${id})"/>` +
        `<rect x="${pad}" y="${pad}" width="${tile}" height="${tile}" rx="${radius}" fill="url(#${id}-hl)"/>` +
        `<g transform="translate(${offset.toFixed(2)} ${offset.toFixed(2)}) scale(${scale.toFixed(4)})" fill="none" stroke="${a.ink}" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round">${GLYPHS[a.glyph]}</g>` +
        '</svg>';
}

const PNGS = [
    { file: 'favicon-32.png', size: 32, shape: 'tile', glyphRatio: 0.62, stroke: 2.6 },
    { file: 'apple-touch-icon.png', size: 180, shape: 'bleed', glyphRatio: 0.5 },
    { file: 'icon-192.png', size: 192, shape: 'tile', glyphRatio: 0.5 },
    { file: 'icon-512.png', size: 512, shape: 'tile', glyphRatio: 0.5, stroke: 1.8 },
    { file: 'maskable-192.png', size: 192, shape: 'bleed', glyphRatio: 0.42 },
    { file: 'maskable-512.png', size: 512, shape: 'bleed', glyphRatio: 0.42, stroke: 1.8 },
];

/** Playwright's bundled Chromium, else an installed Chrome or Edge. */
async function launch() {
    for (const opts of [{}, { channel: 'chrome' }, { channel: 'msedge' }]) {
        try { return await chromium.launch(opts); } catch { /* try the next one */ }
    }
    throw new Error('No Chromium found: run `npx playwright install chromium` or install Chrome/Edge.');
}

const browser = await launch();
const page = await browser.newPage({ deviceScaleFactor: 1 });
for (const app of Object.keys(APPS)) {
    const dir = join(outRoot, app);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'favicon.svg'), iconSvg(app, { size: 64, shape: 'tile', glyphRatio: 0.58, stroke: 2.3 }) + '\n');
    for (const spec of PNGS) {
        const svg = iconSvg(app, spec);
        await page.setViewportSize({ width: spec.size, height: spec.size });
        await page.setContent(`<html><body style="margin:0;background:transparent">${svg}</body></html>`);
        await page.locator('svg').screenshot({ path: join(dir, spec.file), omitBackground: true });
    }
    console.log(`icons: ${app}`);
}
await browser.close();
