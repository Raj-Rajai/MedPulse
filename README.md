# MedPulse (TypeScript)

TypeScript rewrite of MedPulse: **NestJS** API (`apps/api`) and **React** portals (`apps/web`).
The original Express app is the reference; the API is checked against it request by request (see *Parity check*).

## Layout
```
apps/api/            NestJS API (TypeScript)
  prisma/schema.prisma PostgreSQL schema (Prisma ORM, 39 models)
  scripts/             SQLite -> PostgreSQL migration & verification script
  src/main.ts          server entry: body parsers, portal pages, /api prefix
  src/database/        Prisma PostgreSQL service, PG triggers, Roll 235 seeder
  src/auth/            student / admin / patient / hospital guards + access checks
  src/common/          error rendering, JSON adapter, pre-route middleware (geofence, FAP auth)
  src/modules/<domain> one Nest module per domain: admin, campaign, college, engagement, export,
                       geofence, hospital, patient, student, survey
  PORTING.md           conventions used for the port
apps/web/            React + Vite portals: all portals are ported (student, admin, patient, hospital,
                       login/register/home); `npm start` serves the React build (apps/web/dist)
database/            legacy SQLite backup / seed references
tools/parity/        replays ~350 requests against the original and the new API and diffs them
tools/ui-parity/     screenshot harness comparing original HTML pages with the React pages
```

## Run
```bash
npm install
cp .env.example .env          # set DATABASE_URL to your PostgreSQL instance
npm run db:push               # create PostgreSQL tables from Prisma schema
npm run build
npm start                     # http://localhost:3000
```
Environment: `DATABASE_URL`, `PORT`, `MEDPULSE_FRONTEND_DIR`, `MEDPULSE_ROOT`.

## Home page, sign-in pages and portal subdomains

**Home page.** `/` on the main domain is the MedPulseOS home page: a hero plus one card per portal.

**Separate sign-in pages.** Each portal has its own sign-in page that signs in that role only:
`/student/login`, `/admin/login`, `/patient/login`, `/hospital/login` (or `/login` on the portal's own
subdomain). The old shared `/login.html?admin=1` style links still work and forward to the right page.
`/register` opens the admin sign-in, because faculty register students.

**Subdomains.** Each portal can also run on its own subdomain from the same server and build:

| Host | Opens at `/` | Sign-in |
|---|---|---|
| `medpulseos.com` (and `www.`) | home page | (links to each portal) |
| `student.medpulseos.com` | student portal (`/profile.html`) | `/login` |
| `admin.medpulseos.com` | admin console | `/login` |
| `patient.medpulseos.com` | patient portal | `/login` |
| `hospital.medpulseos.com` | hospital portal | `/login` |

If the first label of the host is a portal name, that host serves only that portal. Any other host
(`*.onrender.com`, `localhost`) keeps the all-in-one layout with every portal under its own path. On a portal host:

- pages that belong to another portal redirect to that portal's host;
- the API only signs in that portal's role (`403` otherwise). Session cookies are host-only, so a
  session on one portal is never sent to another.

Set `MEDPULSE_PORTAL_DOMAIN=medpulseos.com` so the home page's portal links (and any old portal URL opened on
the main domain) go to the subdomains. Without it, they open in place on the same host.

Deployment: point the main domain, `www.` and the four subdomains (or `*.<domain>`) at the server and proxy them
to the app with `proxy_set_header Host $host`. See [deploy/nginx/medpulse-portals.conf](deploy/nginx/medpulse-portals.conf).
Don't host the all-in-one site on a domain that itself starts with `admin.`, `student.`, `patient.` or `hospital.`.

Local testing needs no DNS, because browsers resolve `*.localhost` to your machine:
`http://localhost:3000` (home), `http://admin.localhost:3000` (after `npm start`), or port `5173` with `npm run dev`.

Routing tests (after building the API): `node --test apps/api/test/portal-hosts.test.cjs`

## Member identity on local and hosted servers

The backend assigns every saved family member a permanent `medpulse_id` (for example,
`MP-00000001`). A startup migration backfills existing members and installs a database-wide
unique index and assignment/immutability triggers. This applies to all students, bulk family
creation, and patient-added members. The browser displays the API value; it never allocates IDs.
The database assigns and checks the ID atomically during insertion, so concurrent requests
cannot reserve the same ID. A failed insert does not return a member or an assigned ID.

Deploy the backend and frontend together and restart the backend to apply the migration.
Use one persistent SQLite database for the deployment, set `MEDPULSE_DB_PATH` to that file on a
persistent volume, and retain it across deployments and restarts. The supplied free Render
configuration does not configure a persistent volume; configure persistent storage before using
it for live data. Independent SQLite files are independent databases, not a shared ID registry.

Identity checks (Node 22.5+ after building the API):
```bash
npm --prefix apps/api run build
node --test apps/api/test/member-identity.test.cjs
```

## Parity check
```bash
npm run build
node tools/parity/run.mjs --legacy "/path/to/unzipped/MedPulse-before-typescript/MedPulse" --db /path/to/health_survey.db [--verbose]
```
Starts both servers on private copies of the same database, sends every request in
`tools/parity/scenario.mjs` to both, and compares status, headers and JSON bodies
(clock timestamps and random IDs are masked). The bug fixes listed in `tools/parity/intended.mjs`
are the only expected differences; `--strict` reports them too.

The original Express backend and HTML pages are in `MedPulse-before-typescript.zip` / `docs/README-original.md`.
