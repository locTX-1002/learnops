# LearnOps

A self-study assistant for developers: weekly learning roadmaps, an error journal, markdown notes, and (phase 2) AI-generated review questions from your notes.

LearnOps is a solo learning project built in public. It is designed for a zero budget: at most 50 accounts and under 1 request per second, so every choice favours the simplest design that is still correct. Project documents are written in Vietnamese; code, commits and pull requests are in English.

## Status

The API is built feature by feature. Each feature ships as one pull request with integration tests on a real PostgreSQL.

| Feature | State |
|---|---|
| Sessions and refresh tokens (rotation, reuse detection) | Merged |
| Login (lockout per email and IP, Cloudflare Turnstile, rate limit) | Merged |
| Signup request and email link (outbox email with sealed content) | Merged |
| Signup completion (Have I Been Pwned check, account cap) | Merged |
| Password reset (single-use 30-minute link, revoke all sessions) | Merged |
| Password change and re-authentication | Merged |
| Account settings (language, theme) | Merged |
| Roadmaps (create, list with progress, open, rename) | Merged |
| Weeks and learning items (add, rename, edit, progress) | Merged |
| Notes (full-text search, autosave with conflict check, soft delete) | Merged |
| Error log (search, tags, autosave with conflict check, soft delete) | Merged |
| Roadmap templates (6 templates with weekly homework, Vietnamese and English) | In review |
| Dashboard (current week, progress per week, errors in 7 days) | Merged |
| Move, reorder and delete in roadmaps (deletes go to the trash) | Merged |
| Undo, trash list, restore and permanent delete | Merged |
| Cleanup job (30-day trash, expired tokens, sessions and emails) | Merged |
| Email in the job (sends due notices without links, closes expired emails) | Merged |
| Hourly schedule and operations alerts (failed or stopped job, free plan limits) | Merged, waiting for GitHub secrets |
| Web app (sign-in, dashboard, roadmaps, notes, error log, trash, settings) | Merged |
| Daily encrypted backups | Merged, waiting for GitHub secrets |
| Deployment to Render (images, migrations, version check) | In review |
| AI question generation (FastAPI) | Not started |

## Architecture

```mermaid
flowchart LR
  U[Browser] -- session cookie --> B[Next.js<br/>UI + BFF]
  B -- access token --> A[ASP.NET Core 10 API<br/>modular monolith]
  A --> D[(PostgreSQL 18)]
  A -- email worker --> M[Resend / Mailpit in dev]
  A -- bot check --> T[Cloudflare Turnstile]
  A -- leaked password check --> H[Have I Been Pwned]
```

- **The browser never holds tokens.** The Next.js backend-for-frontend (BFF) keeps them server side, so injected JavaScript cannot steal them (ADR-0003 in [docs/adr](docs/adr/)).
- **PostgreSQL does the queueing.** The email outbox, login lockouts and email quotas live in the database, because Redis or a message broker adds cost without benefit at this load (ADR-0002). Request rate limits are counted in memory, which is correct while the API runs as a single instance.
- **Email is sent outside the request.** A worker in the API process claims rows from `email_outbox`, retries failures, and sends an idempotency key so a retry never delivers twice.

## Run locally

Requirements: Docker Desktop with Compose v2, and the .NET 10 SDK for the API.

```bash
cp .env.example .env   # set POSTGRES_PASSWORD and the password in ConnectionStrings__Owner
docker compose up -d   # PostgreSQL 18 + Mailpit
```

- PostgreSQL listens on `127.0.0.1:5432`, database `learnops`; the `learnops_owner` user is for migrations only.
- Emails sent in development land in Mailpit at http://localhost:8025.
- Stop with `docker compose stop`. Avoid `docker compose down -v`, which deletes the database volume.

Run the API tests. Testcontainers starts a throwaway PostgreSQL, so Docker must be running:

```bash
cd apps/api
dotnet test
```

Run the background job by hand. It sends due notice emails, deletes expired data, records the run in `job_runs`, then emails `OPS_ALERT_EMAIL` if something needs attention. It needs `ConnectionStrings__Job` and the same email variables as the API, including the same `EMAIL_CONTENT_KEY`. On GitHub it runs every hour from [`job.yml`](.github/workflows/job.yml) once the secrets named in that file are set. It exits with a non-zero code when any step fails:

```bash
cd apps/api
DOTNET_ENVIRONMENT=Development dotnet run --project src/LearnOps.Job
```

Back up the database. [`backup.yml`](.github/workflows/backup.yml) runs every day at 02:00 Vietnam time once its secrets are set. It dumps the database as the read-only user `learnops_backup`, encrypts the file with an [age](https://age-encryption.org) public key and uploads it to a private Cloudflare R2 bucket:

- Keep the age private key in two places outside GitHub. Without it no backup can be restored.
- Set a lifecycle rule on the bucket that deletes files after 7 days. The workflow fails if a recent file is missing or an old one is still there.
- Use the direct Neon host in `BACKUP_DATABASE`, not the `-pooler` one.

Restore a backup into an empty database, then grant the runtime users their permissions again. This needs `age` and the PostgreSQL 18 client:

```bash
bash scripts/sao-luu/khoi-phuc.sh <file.dump.age> <age-key-file> <postgresql://owner@host/db>
psql <postgresql://owner@host/db> -f db/roles.sql
```

Run the web app (`apps/web`, Node 24). Its tests also start a throwaway PostgreSQL via Testcontainers, so Docker must be running:

```bash
cd apps/web
npm ci --ignore-scripts
npm run lint && npm run typecheck && npm test && npm run build
npm run dev   # http://localhost:3000
```

## Deployment

[`deploy.yml`](.github/workflows/deploy.yml) runs on every push to `main` that touches the apps. It runs the full CI, updates the database, asks Render to build that exact commit, then waits until the live site reports it. If a step fails, the previous version keeps running. Until its secrets are set it only runs CI.

- [`render.yaml`](render.yaml) describes the two free Render services and the settings each one needs.
- `node scripts/trien-khai/tao-cau-hinh.mjs <new-folder>` generates every key, password and connection string for the first deployment. The folder must be outside the repository.
- To roll back, use **Rollback** on the service's Deploys page in Render. Migrations must only add things, so the previous version still works with the newer database. `MigrationSafetyTests` fails when a new migration drops, renames or tightens a column.

## Quality checks

Every pull request runs these GitHub Actions workflows:

- **ci-api:** `dotnet format` check, build with warnings as errors, the full test suite on PostgreSQL 18, a pending-migration check and a vulnerable-package scan.
- **ci-web:** lint, type check, unit and integration tests with a coverage floor for the BFF, build, package audit, and browser tests with accessibility checks on Chromium, Firefox and WebKit.
- **codeql:** scans the C#, TypeScript and workflow code for vulnerabilities, on every change and once a week.
- **ci-docker:** builds both production images and starts them with 512 MB of memory.
- **ci-docs:** cross-checks documents against each other (requirement IDs, test cases, API specs, error codes, links) and validates the ERD.

The repository also has secret scanning with push protection, Dependabot alerts and updates, and a ruleset that keeps `main` behind pull requests.

## Documentation

All documents are in Vietnamese.

| Document | Version |
|---|---|
| [Software requirements (SRS)](docs/srs.md) | v1.30 draft (v1.29 approved 29/12/2026) |
| [Test cases, phase 1](docs/test-cases-dot-1.md) | 0.26: rounds 24 to 38 awaiting review |
| [ERD](docs/erd.dbml) | 0.21 draft awaiting approval; 0.20 approved (29/12/2026) |
| [C4 architecture](docs/kien-truc/c4.md) | 0.4 approved (21/12/2026) |
| [API design, phase 1](docs/api/README.md) | 0.13: 28 of 57 APIs approved, 5 of them gain `displayName`, BR-40 limits updated |
| [STRIDE threat model for authentication](docs/bao-mat/stride-dang-nhap.md) | 0.2 approved (21/12/2026) |
| [Sample roadmaps](docs/lo-trinh-mau.md) | 0.4 awaiting approval; 0.1 approved (21/12/2026) |
| [Architecture decision records](docs/adr/) | ADR 0001–0008 accepted |

How AI agents work in this repository: [CLAUDE.md](CLAUDE.md) and [AGENTS.md](AGENTS.md).

## License

[MIT](LICENSE)
