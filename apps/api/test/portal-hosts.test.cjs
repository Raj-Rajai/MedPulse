const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const http = require('node:http');
const express = require('express');
const { portalForHost, portalForPage, portalHostUrl, portalHostMiddleware, pathOnPortalHost, loginRole, searchWithoutRoleFlags } = require('../dist/portals/portal-hosts');

test('portalForHost: only a portal name as the first label selects a portal', () => {
    assert.equal(portalForHost('admin.medpulse.in'), 'admin');
    assert.equal(portalForHost('Hospital.MedPulse.in:8443'), 'hospital');
    assert.equal(portalForHost('student.localhost:3000'), 'student');
    assert.equal(portalForHost('patient.localhost'), 'patient');
    for (const host of ['medpulse.in', 'www.medpulse.in', 'localhost:3000', '127.0.0.1:3000', 'admin', 'admin.', 'medpulse.onrender.com', 'superadmin.medpulse.in', undefined]) {
        assert.equal(portalForHost(host), null, String(host));
    }
});

test('portalForPage: pages map to their portal, assets and shared pages do not', () => {
    assert.equal(portalForPage('/admin'), 'admin');
    assert.equal(portalForPage('/admin.html'), 'admin');
    assert.equal(portalForPage('/admin/admin.html'), 'admin');
    assert.equal(portalForPage('/hospital/login'), 'hospital');
    assert.equal(portalForPage('/patient/patient.html'), 'patient');
    assert.equal(portalForPage('/profile.html'), 'student');
    assert.equal(portalForPage('/family-manage.html'), 'student');
    assert.equal(portalForPage('/register'), 'admin');
    assert.equal(portalForPage('/student/login'), 'student');
    assert.equal(portalForPage('/hospital/login.html'), 'hospital');
    assert.equal(portalForPage('/student/'), 'student');
    assert.equal(portalForPage('/login.html', { admin: '1' }), 'admin');
    assert.equal(portalForPage('/login.html', { patient: '1' }), 'patient');
    assert.equal(portalForPage('/login', { hospital: '1' }), 'hospital');
    assert.equal(portalForPage('/login.html'), null);
    assert.equal(portalForPage('/hospital/sal-hospital-logo.webp'), null);
    assert.equal(portalForPage('/sw.js'), null);
    assert.equal(portalForPage('/manifest.webmanifest'), null);
});

test('login helpers: legacy role flags pick the portal and are dropped from the URL', () => {
    assert.equal(loginRole({}), 'student');
    assert.equal(loginRole({ admin: '1' }), 'admin');
    assert.equal(loginRole({ hospital: '1', redirect: '/x' }), 'hospital');
    assert.equal(searchWithoutRoleFlags('/login.html?admin=1&redirect=%2Fadmin.html'), '?redirect=%2Fadmin.html');
    assert.equal(searchWithoutRoleFlags('/login.html?patient=1'), '');
    assert.equal(searchWithoutRoleFlags('/login.html'), '');
    assert.equal(pathOnPortalHost('admin', '/login.html', '/login.html?admin=1&session_expired=1'), '/login?session_expired=1');
    assert.equal(pathOnPortalHost('admin', '/admin/login', '/admin/login'), '/login');
    assert.equal(pathOnPortalHost('admin', '/register.html', '/register.html'), '/login');
    assert.equal(pathOnPortalHost('admin', '/admin/', '/admin/'), '/');
    assert.equal(pathOnPortalHost('student', '/profile.html', '/profile.html?tab=2'), '/profile.html?tab=2');
});

test('portalHostUrl swaps the portal label and keeps domain and port', () => {
    assert.equal(portalHostUrl('student.medpulse.in', 'patient', '/login.html?patient=1'), '//patient.medpulse.in/login.html?patient=1');
    assert.equal(portalHostUrl('admin.localhost:3000', 'student', '/profile.html'), '//student.localhost:3000/profile.html');
});

test('portalHostMiddleware routes each portal host over HTTP', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'medpulse-portal-hosts-'));
    for (const portal of ['admin', 'hospital', 'patient', 'student']) {
        mkdirSync(join(dir, portal));
        writeFileSync(join(dir, portal, `${portal}.html`), `<h1>${portal} home</h1>`);
        writeFileSync(join(dir, portal, 'login.html'), `<h1>${portal} login</h1>`);
    }
    const app = express();
    app.use(portalHostMiddleware(dir, { domain: 'medpulseos.com' }));
    app.use((req, res) => res.status(200).send(`fallthrough ${req.path}`));
    const server = app.listen(0);
    const port = server.address().port;
    const get = (host, path) => new Promise((resolve, reject) => {
        http.get({ host: '127.0.0.1', port, path, headers: { host } }, (res) => {
            let body = '';
            res.setEncoding('utf8');
            res.on('data', (chunk) => { body += chunk; });
            res.on('end', () => resolve({ status: res.statusCode, headers: { get: (name) => res.headers[name] }, text: async () => body }));
        }).on('error', reject);
    });

    try {
        let res = await get('admin.medpulse.in', '/');
        assert.equal(res.status, 200);
        assert.equal(await res.text(), '<h1>admin home</h1>');

        res = await get('hospital.medpulse.in', '/');
        assert.equal(await res.text(), '<h1>hospital home</h1>');

        res = await get('student.medpulse.in', '/');
        assert.equal(res.status, 302);
        assert.equal(res.headers.get('location'), '/profile.html');

        res = await get('student.medpulse.in', '/admin/admin.html');
        assert.equal(res.status, 302);
        assert.equal(res.headers.get('location'), '//admin.medpulse.in/admin/admin.html');

        res = await get('admin.medpulse.in', '/profile.html?x=1');
        assert.equal(res.headers.get('location'), '//student.medpulse.in/profile.html?x=1');

        res = await get('student.medpulse.in', '/login.html?patient=1&redirect=%2F');
        assert.equal(res.headers.get('location'), '//patient.medpulse.in/login?redirect=%2F');

        res = await get('admin.medpulse.in', '/student/login');
        assert.equal(res.headers.get('location'), '//student.medpulse.in/login');

        // Each portal host serves its own sign-in page at /login.
        for (const portal of ['student', 'admin', 'patient', 'hospital']) {
            res = await get(`${portal}.medpulse.in`, '/login');
            assert.equal(res.status, 200);
            assert.equal(await res.text(), `<h1>${portal} login</h1>`);
        }
        res = await get('hospital.medpulse.in', '/login.html?session_expired=1');
        assert.equal(await res.text(), '<h1>hospital login</h1>');

        // Own pages, shared pages, assets and the API pass through untouched.
        for (const [host, path] of [
            ['admin.medpulse.in', '/admin.html'],
            ['patient.medpulse.in', '/hospital/sal-hospital-logo.webp'],
            ['patient.medpulse.in', '/api/hospital/list'],
            ['student.medpulse.in', '/assets/app.js'],
        ]) {
            res = await get(host, path);
            assert.equal(res.status, 200, `${host}${path}`);
            assert.equal(await res.text(), `fallthrough ${path}`);
        }

        // The configured bare domain keeps its home page and sends portal pages to their subdomains.
        res = await get('medpulseos.com', '/');
        assert.equal(await res.text(), 'fallthrough /');
        res = await get('medpulseos.com', '/admin/');
        assert.equal(res.headers.get('location'), '//admin.medpulseos.com/');
        res = await get('www.medpulseos.com', '/patient/login');
        assert.equal(res.headers.get('location'), '//patient.medpulseos.com/login');
        res = await get('medpulseos.com', '/login.html?hospital=1');
        assert.equal(res.headers.get('location'), '//hospital.medpulseos.com/login');
        res = await get('medpulseos.com', '/login');
        assert.equal(res.headers.get('location'), '//student.medpulseos.com/login');
        res = await get('medpulseos.com', '/profile.html');
        assert.equal(res.headers.get('location'), '//student.medpulseos.com/profile.html');
        res = await get('medpulseos.com', '/brochure/index.html');
        assert.equal(await res.text(), 'fallthrough /brochure/index.html');

        // Any other shared host keeps the original all-portals layout.
        res = await get('medpulse.in', '/admin/admin.html');
        assert.equal(res.status, 200);
        assert.equal(await res.text(), 'fallthrough /admin/admin.html');
    } finally {
        server.close();
        rmSync(dir, { recursive: true, force: true });
    }
});
