# Nexus Analytics

[![CI](https://github.com/Xemiy7/nexus-analytics/actions/workflows/ci.yml/badge.svg)](https://github.com/Xemiy7/nexus-analytics/actions/workflows/ci.yml)
![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178c6)
![Node](https://img.shields.io/badge/Node-%E2%89%A520.19-339933)
![License: MIT](https://img.shields.io/badge/License-MIT-blue)

A full-stack, multi-workspace business analytics dashboard. Teams sign in, pick a workspace and see
revenue, orders, customers and conversion for any date range, compared with the previous period.
They can drill into an orders report, export it as CSV, and bring in their own order data through a
validated CSV import.

> **Demo data:** every business, person, product and figure in the seeded workspaces is fictional.
> Emails use the reserved `example.com` domain.

![Dashboard](docs/screenshots/dashboard.png)

## Contents

- [Features](#features)
- [Screenshots](#screenshots)
- [Tech stack](#tech-stack)
- [Architecture](#architecture)
- [Getting started](#getting-started)
- [Configuration](#configuration)
- [Scripts](#scripts)
- [Testing](#testing)
- [API overview](#api-overview)
- [Security](#security)
- [Known limitations](#known-limitations)
- [Roadmap](#roadmap)

## Features

**Accounts and workspaces**

- Register, sign in and sign out with server-side sessions in an HttpOnly cookie.
- A user can belong to several workspaces with a role in each: **owner**, **admin** or **analyst**.
- Each workspace has its own currency and timezone. Every date bucket and displayed time uses the workspace timezone.

**Dashboard**

- KPI cards: total revenue, total orders, active customers, average order value and conversion rate.
- Each card shows the change against the previous period of equal length. When the previous period has no data, the card says so instead of showing `Infinity`.
- Revenue trend by day, week or month, with an optional previous-period overlay and an accessible table view.
- Orders per period, revenue by channel and by category, top products and recent orders.
- Presets for the last 7, 30 or 90 days, or a custom range of up to 731 days. The chosen range is kept in the URL, so views can be shared.

**Reports**

- An orders report with search, status, channel, category and date filters, server-side sorting and pagination.
- CSV export of the filtered report. The export is streamed, safe against spreadsheet formula injection, and opens correctly in Excel thanks to a UTF-8 BOM.

**Record sales by hand**

- Enter a sale with its date (and optional time), customer, status, channel, notes and any number of product lines. Line totals and the order total update as you type, using exact cents arithmetic.
- Pick existing customers and products from suggestions, or type new ones: they are created when the sale is saved. A new product needs a category; existing categories are suggested.
- Leave the reference blank to get a generated one (`S-yyMMdd-XXXX`), or enter your own invoice number. Duplicate references are rejected on the field.
- Each sale has its own page with its items, source (entered manually, CSV import or demo data) and who recorded it. Owners, admins and analysts can record and edit sales; owners and admins can delete them.
- Two people editing the same sale can't overwrite each other: the second save is refused with an explanation.
- Manual sales count on the dashboard and in reports straight away, and are tagged **Manual** in the orders report.

**Accounting book: expenses and Profit & Loss**

- An expenses ledger with date, category, description, vendor, amount and notes. It has search, category and date filters, sorting, pagination, a total for the filtered expenses, and CSV export.
- Ten fixed expense categories (cost of goods, shipping, marketing, salaries, rent, software, utilities, fees, taxes, other), so every workspace groups costs the same way.
- Profit & Loss by month: income (the same revenue the dashboard counts) minus expenses, with net profit or loss, profit margin, a monthly chart, a monthly statement with totals, and a breakdown of where the money went.
- Choose the last 12 months, this year, last year or any custom span of up to 24 months. Months follow the workspace timezone, and the chosen period is kept in the URL.
- Editing an expense is protected against overwriting someone else's change. Owners, admins and analysts can record expenses; only owners and admins can delete them.
- The demo workspaces come with a year of realistic, fictional expenses.

**CSV import**

- Upload a CSV of order lines (up to 2 MB and 5,000 rows).
- The server validates every row and returns a preview with row-level errors. Nothing is saved until you confirm.
- Orders are all-or-nothing: if any line of an order is invalid, the whole order is rejected.
- Re-uploading an already imported file is blocked, and existing order references are never overwritten.
- Import history per workspace, plus a downloadable template.

**Settings**

- Edit your profile and change your password. Changing the password signs out your other sessions.
- Owners and admins can edit workspace name, currency and timezone.
- Member management: the owner can change roles and remove any member. Admins can remove analysts. Nobody can change their own membership or the owner's.

**Every data view** has loading skeletons, empty states, and error states with retry.

## Screenshots

| Orders report                                  | CSV import preview                                     |
| ---------------------------------------------- | ------------------------------------------------------ |
| ![Orders report](docs/screenshots/reports.png) | ![Import preview](docs/screenshots/import-preview.png) |

| Record a sale                                      | Sale detail                                      |
| -------------------------------------------------- | ------------------------------------------------ |
| ![Record a sale](docs/screenshots/record-sale.png) | ![Sale detail](docs/screenshots/sale-detail.png) |

| Profit & Loss                                      | Expenses ledger                            |
| -------------------------------------------------- | ------------------------------------------ |
| ![Profit & Loss](docs/screenshots/profit-loss.png) | ![Expenses](docs/screenshots/expenses.png) |

| Settings                                   | Mobile                                                     | Sign in                                |
| ------------------------------------------ | ---------------------------------------------------------- | -------------------------------------- |
| ![Settings](docs/screenshots/settings.png) | ![Mobile dashboard](docs/screenshots/dashboard-mobile.png) | ![Sign in](docs/screenshots/login.png) |

The screenshots were captured from the running app with the seeded demo data.

## Tech stack

| Layer    | Choices                                                                                                                          |
| -------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Client   | React 19, TypeScript, Vite 7, Tailwind CSS 4, React Router 7, TanStack Query 5, React Hook Form + Zod, Recharts 3, lucide-react  |
| Server   | Node.js, Express 5, TypeScript, Prisma 6, Zod, pino, helmet, express-rate-limit, multer, csv-parse, Argon2id (`@node-rs/argon2`) |
| Database | MySQL 8.4, run locally with Docker Compose                                                                                       |
| Shared   | `@nexus/shared`: Zod schemas, DTO types, constants, and money and CSV helpers used by both client and server                     |
| Tooling  | npm workspaces, Vitest, Testing Library, MSW, Supertest, ESLint 9, Prettier, GitHub Actions                                      |

**Why these choices**

- **Shared schemas.** The same Zod schemas validate forms in the browser and requests on the server, so the two cannot drift apart.
- **Integer-cent money.** Amounts are stored as `DECIMAL(12,2)`, calculated in integer cents and sent as decimal strings. Floating-point rounding never reaches a total.
- **Server-side sessions over JWTs.** Sign-out and password changes revoke sessions immediately. Only a SHA-256 hash of the token is stored.
- **Pinned majors.** Prisma 6 and Zod 3 are deliberately kept on their current stable majors. TypeScript is on 5.9, the version typescript-eslint supports.

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    UI[React SPA<br/>React Router + TanStack Query]
  end
  subgraph API[Express API /api/v1]
    MW[helmet · CORS · rate limits<br/>CSRF check · session auth<br/>workspace membership]
    MOD[Modules<br/>auth · dashboard · reports<br/>imports · settings · workspaces]
  end
  DB[(MySQL 8.4<br/>Prisma)]
  SH[[@nexus/shared<br/>schemas · DTOs · money · CSV]]
  UI -- "fetch, cookie + X-Workspace-Id" --> MW --> MOD --> DB
  SH -.-> UI
  SH -.-> MOD
```

- Every tenant-owned row carries a `workspaceId`, and services always filter by it. A user who is not a member of a workspace gets `404`, so other workspaces' IDs are not revealed.
- One function, `qualifyingOrdersWhere`, defines which orders count as revenue (paid, processing, completed). Every metric, chart and breakdown builds on it, so cards and charts always agree.

More detail:

- [docs/architecture.md](docs/architecture.md): request flow, modules, metric rules, design decisions.
- [docs/api.md](docs/api.md): every endpoint with parameters and error codes.
- [docs/data-model.md](docs/data-model.md): tables, keys, indexes, backups.
- [docs/testing.md](docs/testing.md): test strategy and how to run each suite.

```
nexus-analytics/
├── client/          React SPA (src/features/<area>, src/components, src/lib)
├── server/          Express API (src/modules/<area>, src/middleware, src/services)
│   └── prisma/      schema, migrations, deterministic demo seed
├── shared/          @nexus/shared: code used by both client and server
├── docker/          MySQL init script (creates the test database)
└── docs/            architecture, API, data model, testing, screenshots
```

## Getting started

**Prerequisites:** Node.js 20.19 or newer (CI uses 22), npm 10, and Docker Desktop or another Docker engine.

```bash
git clone https://github.com/Xemiy7/nexus-analytics.git
cd nexus-analytics
npm install

cp .env.example .env          # then set SEED_DEMO_PASSWORD and the MySQL passwords
npm run db:up                 # MySQL 8.4 on localhost:3307 (creates nexus and nexus_test)
npm run db:migrate            # apply Prisma migrations
npm run db:seed               # load the fictional demo workspaces
npm run dev                   # API on :4000, web app on :5173
```

Open http://localhost:5173 and sign in with one of the seeded accounts. Their password is the
`SEED_DEMO_PASSWORD` you set in `.env`.

| Email                 | Role in "Northwind Home & Living"          |
| --------------------- | ------------------------------------------ |
| `demo@example.com`    | owner (also owns "Harbor Coffee Roasters") |
| `admin@example.com`   | admin                                      |
| `analyst@example.com` | analyst (read-only settings)               |

The seed is deterministic and its dates are relative to the day it runs, so recent ranges always
have data. Re-running it replaces only the demo workspaces. To rebuild the database from scratch,
run `npm run db:reset`, which drops all data in the dev database.

> MySQL listens on **127.0.0.1:3307** only, so it does not clash with a local MySQL on 3306 and is
> not reachable from your network. Change `MYSQL_PORT` and the URLs in `.env` if you need another
> port. The compose file has no fallback passwords: `npm run db:up` fails until `.env` sets them.

## Configuration

All configuration comes from environment variables. The server validates them at startup and
refuses to boot with an invalid configuration. `.env.example` documents every variable. Never commit `.env`.

| Variable                                | Default                 | Purpose                                                              |
| --------------------------------------- | ----------------------- | -------------------------------------------------------------------- |
| `DATABASE_URL`                          | none (required)         | MySQL connection string for the app                                  |
| `TEST_DATABASE_URL`                     | none (tests only)       | Separate database for API tests. Its name must contain `test`        |
| `PORT`                                  | `4000`                  | API port                                                             |
| `NODE_ENV`                              | `development`           | `development`, `test` or `production`                                |
| `CLIENT_ORIGIN`                         | `http://localhost:5173` | Comma-separated browser origins allowed by CORS and the CSRF check   |
| `SESSION_TTL_HOURS`                     | `168`                   | Session lifetime                                                     |
| `COOKIE_SECURE`                         | `true` in production    | Secure flag on the session cookie. `false` is rejected in production |
| `TRUST_PROXY`                           | `0`                     | Number of reverse proxies in front of the API                        |
| `AUTH_RATE_LIMIT_MAX`                   | `20`                    | Sign-in and sign-up attempts per IP per 15 minutes                   |
| `LOG_LEVEL`                             | `info`                  | pino log level                                                       |
| `SEED_DEMO_PASSWORD`                    | none (seed only)        | Password for the seeded demo accounts                                |
| `MYSQL_ROOT_PASSWORD`, `MYSQL_PASSWORD` | none (required)         | Docker Compose MySQL passwords. `MYSQL_PASSWORD` must match the URLs |
| `MYSQL_PORT`                            | `3307`                  | Host port for MySQL (bound to 127.0.0.1)                             |
| `VITE_API_URL`                          | `/api/v1`               | Client API base URL. In development, Vite proxies `/api` to `:4000`  |

## Scripts

Run from the repository root:

| Command                           | What it does                                                     |
| --------------------------------- | ---------------------------------------------------------------- |
| `npm run dev`                     | API (tsx watch) and client (Vite) together                       |
| `npm run db:up` / `db:down`       | Start or stop MySQL in Docker                                    |
| `npm run db:migrate`              | Apply migrations (`prisma migrate dev`)                          |
| `npm run db:seed`                 | Load or refresh the demo workspaces                              |
| `npm run db:reset`                | Drop and recreate the dev database, then seed                    |
| `npm run lint`                    | ESLint, with zero warnings allowed                               |
| `npm run format` / `format:check` | Prettier                                                         |
| `npm run typecheck`               | `tsc --noEmit` in every workspace                                |
| `npm test`                        | All test suites                                                  |
| `npm run build`                   | Production builds: `server/dist` (tsup) and `client/dist` (Vite) |
| `npm run check`                   | The full CI gate: format, lint, typecheck, test, build           |

## Testing

| Suite                | Tools                                                 | Covers                                                                                                                                                                                                                 |
| -------------------- | ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `shared` (65 tests)  | Vitest                                                | money arithmetic, comparisons, CSV escaping, schemas                                                                                                                                                                   |
| `server` (153 tests) | Vitest + Supertest against a real MySQL test database | auth and sessions, CSRF, tenancy isolation, roles, dashboard maths, reports and export, CSV import (preview, confirm, duplicates, expiry), recording, editing and deleting sales, expenses and Profit & Loss, settings |
| `client` (55 tests)  | Vitest + Testing Library + MSW                        | sign-in validation and errors, redirects and sign-out, dashboard states, filters in the URL, pagination, import flow, sale form, sale detail and delete, expenses ledger and form, Profit & Loss, formatting           |

The API tests need MySQL running (`npm run db:up`). They apply migrations to `TEST_DATABASE_URL`
and refuse any database whose name does not contain `test`. See [docs/testing.md](docs/testing.md).

GitHub Actions runs `format:check`, `lint`, `typecheck`, migrations, every test suite and both
builds against a MySQL 8.4 service on every push and pull request.

## API overview

Base path `/api/v1`. Responses are `{ "data": ... }` on success and
`{ "error": { "code", "message", "fieldErrors?" } }` on failure. State-changing requests must send
`X-Requested-With: nexus`. Workspace-scoped endpoints take the workspace in `X-Workspace-Id`.

| Method                 | Path                                                | Purpose                                   |
| ---------------------- | --------------------------------------------------- | ----------------------------------------- |
| `POST`                 | `/auth/register`, `/auth/login`, `/auth/logout`     | Account and session                       |
| `GET`                  | `/auth/me`                                          | Current user and their workspaces         |
| `GET`                  | `/dashboard/summary`                                | KPI cards with comparison                 |
| `GET`                  | `/dashboard/revenue-trend`                          | Revenue and orders per day, week or month |
| `GET`                  | `/dashboard/breakdowns`                             | By channel, by category, top products     |
| `GET`                  | `/reports/orders`, `/reports/categories`            | Filtered, paginated orders report         |
| `GET`                  | `/exports/orders.csv`                               | Streamed CSV export of the report         |
| `POST`                 | `/orders`                                           | Record a sale                             |
| `GET` `PUT` `DELETE`   | `/orders/:id`                                       | Read, edit or delete one sale             |
| `GET`                  | `/catalog/customers`, `/catalog/products`           | Suggestions for the sale form             |
| `GET` `POST`           | `/expenses`                                         | Expenses ledger, record an expense        |
| `GET` `PUT` `DELETE`   | `/expenses/:id`                                     | Read, edit or delete one expense          |
| `GET`                  | `/expenses/export.csv`                              | Streamed CSV export of the ledger         |
| `GET`                  | `/accounting/profit-loss`                           | Monthly income, expenses and net profit   |
| `GET`                  | `/imports`, `/imports/:id`, `/imports/template.csv` | Import history, job detail, template      |
| `POST`                 | `/imports/preview`, `/imports/confirm`              | Validate an upload, then commit it        |
| `GET` `PATCH`          | `/settings/workspace`                               | Workspace settings                        |
| `PATCH` `POST`         | `/settings/profile`, `/settings/profile/password`   | Profile and password                      |
| `GET` `PATCH` `DELETE` | `/settings/members[/:memberId]`                     | Members and roles                         |
| `GET`                  | `/health`                                           | Liveness and database check               |

The full reference, with query parameters and error codes, is in [docs/api.md](docs/api.md).

## Security

- Passwords are hashed with Argon2id. Sign-in failures return one generic message, and sign-in and sign-up are rate limited per IP.
- Sessions are random 256-bit tokens. Only their SHA-256 hash is stored. The cookie is `HttpOnly` and `SameSite=Lax`, and `Secure` in production.
- CSRF protection: state-changing requests need a custom header and an allowed `Origin`.
- Tenancy is checked on every request. Non-members get `404` and roles are enforced on the server; the UI only mirrors them.
- All input is validated with Zod. Uploads are size-limited, CSV-only and parsed in memory. Filenames are sanitised.
- CSV exports neutralise spreadsheet formula injection (`=`, `+`, `-`, `@` prefixes).
- helmet security headers and request size limits are on. Logs never contain passwords, tokens or cookies.
- Secrets live only in environment variables, and `.env` is git-ignored.

## Known limitations

- **No member invitations yet.** Workspaces get members from the seed. A newly registered user owns a new, empty workspace.
- **No email flows.** There is no password-reset email and no email change.
- **Conversion rate needs traffic data.** Storefront sessions come from the `TrafficDaily` table, which only the demo seed fills. Without it the card shows "—" instead of a misleading 0%.
- **Imports run synchronously** within the 2 MB / 5,000-row limit. There is no background queue.
- **One currency per workspace**, with no FX conversion. Each sale and expense stores the currency it was recorded in, but changing a workspace's currency does not convert existing records, so totals assume a single currency.
- **Profit & Loss is cash-style.** Income is counted on the sale date and expenses on the day they were paid. There are no accruals, inventory valuation, tax calculation or balance sheet.
- Light theme only.
- Docker Compose covers MySQL for local development. There is no production deployment manifest yet; see the deployment notes in [docs/architecture.md](docs/architecture.md#deployment-notes).

## Roadmap

- Email invitations and pending-member management
- Password reset by email
- Traffic data import, so conversion works for non-demo workspaces
- Background import jobs for larger files
- Saved report views and scheduled CSV exports
- Recurring expenses, receipt attachments and budgets per category
- Dark theme
- Container image and deployment manifest for the API

## Contributing

1. Create a branch from `main`.
2. Keep `npm run check` green. CI runs the same gate.
3. Use [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `docs:` …).

## License

[MIT](LICENSE) © 2026 Xemiy7
