# MyDashboard — starter project

This is a runnable React + TypeScript + Vite frontend with a Cloudflare Worker + D1 starter backend. Programme pages are placeholders; add your validated datasets, KPIs, charts and reports later.

## Run the frontend
Install Node.js 20+, then:

```bash
npm install
cp .env.example .env
npm run dev
```

Open http://localhost:5173. The sign-in page expects the Worker API to be running.

## Configure Cloudflare D1 and Worker

```bash
npx wrangler login
npx wrangler d1 create mydashboard-db
```

Replace `REPLACE_WITH_YOUR_D1_DATABASE_ID` in `worker/wrangler.toml` with the database ID returned by Cloudflare. Apply the local schema and run the API:

```bash
npm run db:migrate:local
```

Create `worker/.dev.vars` (never commit it) containing a long one-time setup secret:

```text
BOOTSTRAP_SECRET=replace-with-a-long-random-secret
```

In another terminal:

```bash
npm run worker:dev
```

Create the first administrator once (use a strong password of at least 12 characters):

```bash
curl -X POST http://127.0.0.1:8787/api/auth/bootstrap -H "Content-Type: application/json" -H "X-Bootstrap-Secret: YOUR_SECRET" -d '{"username":"districtadmin","password":"CHANGE-THIS-STRONG-PASSWORD"}'
```

Then sign in at the frontend. The API uses an HttpOnly session cookie and password hashing. After initial setup, remove/rotate the bootstrap secret. For local development, `Secure` cookies may require HTTPS/local proxy depending on browser behavior; if login cookie is not stored locally, configure a local HTTPS origin or adjust cookie security only for local development.

## Deploy
Create the remote D1 database and update the ID in `wrangler.toml`. Set `APP_ORIGIN` to your deployed Pages URL and set `VITE_API_BASE_URL` in Cloudflare Pages to your Worker URL. Apply remote migrations and deploy:

```bash
npm run db:migrate:remote
npm run worker:deploy
```

Cloudflare Pages build command: `npm run build`; output directory: `dist`.

## Included
- Responsive navigation and dashboard landing page
- Starter sections for UWIN, HMIS vs MaNTrA, Ayushman Bharat, DVDMS, ABHA, Arogya Mela, MCH, Immunization, Reports and User Management
- D1 migrations for users, roles, sessions and audit logs
- Worker health, one-time admin bootstrap, login/logout/current-user and protected admin-user endpoints

## Before real operational use
This is a development scaffold, not a production-certified health system. Do not commit patient-identifiable or confidential health data to this public repository. Add full server-side role/ unit-level authorization to every data endpoint, CSRF protection, login rate limiting, password reset and account lifecycle workflows, backup/restore, data validation, security review and audit monitoring. Programme pages currently display placeholders, not live Ayodhya data. Validate the code and deployment settings in your environment before entering operational information.
