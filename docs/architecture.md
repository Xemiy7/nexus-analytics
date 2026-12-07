# Architecture

## Overview

Nexus Analytics is an npm-workspaces monorepo with three packages:

| Package                    | Role                                                                                                                                                                       |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `shared` (`@nexus/shared`) | Zod schemas, DTO types, constants (statuses, channels, roles, permissions, limits), money and CSV helpers. Shipped as TypeScript source and bundled into the server build. |
| `server` (`@nexus/server`) | Express 5 REST API under `/api/v1`, Prisma data access, MySQL.                                                                                                             |
| `client` (`@nexus/client`) | React 19 single-page app built with Vite.                                                                                                                                  |

```mermaid
sequenceDiagram
  participant B as Browser (React)
  participant A as Express API
  participant D as MySQL
  B->>A: GET /api/v1/dashboard/summary?preset=last_30_days<br/>Cookie: nexus_sid · X-Workspace-Id
  A->>A: rate limit → CSRF/Origin check (non-GET only)
  A->>D: look up session by SHA-256(token)
  A->>D: check WorkspaceMember(user, workspace)
  A->>A: validate query (Zod) → resolve range in workspace timezone
  A->>D: aggregate qualifying orders (current + previous period)
  A-->>B: { data: DashboardSummaryDto }
```

## Server

```
server/src
├── app.ts              middleware order and router mounting
├── server.ts           process start and graceful shutdown
├── config/env.ts       validated environment
├── lib/                prisma client, logger, AppError, validate()
├── middleware/         auth (session + workspace), csrf, rateLimit, errorHandler
├── services/           dateRange (timezone-aware ranges), aggregate (bucketing)
└── modules/<area>/     *.routes.ts (HTTP) → *.service.ts (business logic + Prisma)
```

- **Routes stay thin.** They validate input with the shared Zod schemas, call a service, and wrap the result as `{ data }`.
- **Errors.** Services throw `AppError(status, code, message, fieldErrors?)`. The error handler turns them into `{ error: { code, message, fieldErrors? } }`. Unknown errors are logged with a request ID and returned as a generic `INTERNAL_ERROR`, so no stack traces or SQL ever reach the client.
- **Middleware order.** helmet → CORS (credentials, allow-listed origins) → JSON body limit of 100 kB → cookies → pino-http with redaction → API rate limit → CSRF → routers → 404 → error handler.

### Authentication and sessions

- Registration creates a user, a workspace and an owner membership in one transaction.
- Sign-in verifies an Argon2id hash. A missing user and a wrong password take the same code path and return the same message.
- A session is a random 32-byte token sent in the `nexus_sid` cookie. The database stores only `SHA-256(token)`, an expiry (`SESSION_TTL_HOURS`) and `lastUsedAt`.
- Changing the password revokes every other session of that user. Signing out deletes the current session.

### CSRF

The API uses cookie authentication, so every non-GET request must:

1. Send `X-Requested-With: nexus`. Browsers cannot send this cross-site without a CORS preflight, and the preflight fails for origins not on the list.
2. Have an `Origin` header, if present, that is in `CLIENT_ORIGIN`.

`SameSite=Lax` on the cookie adds a third layer.

### Tenancy and roles

- The client sends the active workspace in `X-Workspace-Id`. `requireWorkspace` loads the membership. If the user is not a member, the API returns **404**, so outsiders can't tell whether a workspace exists.
- Every service query includes `workspaceId`. Composite unique keys start with `workspaceId`, so a reference or SKU only needs to be unique within its own workspace.
- Permissions are defined once in `shared/src/constants.ts` (`PERMISSIONS`) and enforced by `requirePermission`. The client reads the same table only to hide controls.

| Permission                | owner | admin             | analyst |
| ------------------------- | ----- | ----------------- | ------- |
| view, export, import data | ✓     | ✓                 | ✓       |
| edit workspace settings   | ✓     | ✓                 |         |
| manage members            | ✓     | ✓ (analysts only) |         |
| change roles              | ✓     |                   |         |

## Metric rules

These rules live in code, not in each chart, so every view agrees.

- **Qualifying orders:** status `paid`, `processing` or `completed` (`REVENUE_STATUSES`). `pending`, `cancelled` and `refunded` are excluded from all revenue metrics. The dashboard notes how many orders were excluded.
- **Total revenue:** sum of qualifying `Order.total`, calculated in integer cents.
- **Total orders:** count of qualifying orders.
- **Active customers:** distinct customers with at least one qualifying order in the range.
- **Average order value:** revenue ÷ orders, rounded half-up to cents. Shown as "—" when there are no orders.
- **Conversion rate:** qualifying storefront orders (`online_store` and `mobile_app`) ÷ storefront sessions from `TrafficDaily`. When there are no sessions the value is `null` (shown as "—"), never 0%.
- **Comparison:** the previous period has the same number of days and ends the day before the range starts. Change is `(current − previous) ÷ previous`. When the previous value is 0, the change is `null` and the UI shows "No previous-period data".
- **Date ranges** are calendar days in the **workspace timezone**, converted to UTC boundaries `[start, end)` for queries. Presets end today in that timezone. Custom ranges are limited to 731 days.
- **Trend buckets:** day, week (ISO weeks, starting Monday) or month, filled with zeros so gaps show up as gaps.

## CSV import pipeline

1. **Upload** (`POST /imports/preview`, multipart). multer keeps the file in memory: at most 2 MB, one file, `.csv` only.
2. **Parse.** Strips the BOM and matches headers case-insensitively in any order. Missing required columns, unknown or duplicate columns, an empty file, or more than 5,000 rows all fail with `422 IMPORT_INVALID`.
3. **Validate rows.** Checks types, enums, real calendar dates between 2000-01-01 and today, quantity between 1 and 10,000, and prices with at most two decimals. Dates without a time are set to noon in the workspace timezone.
4. **Group by `order_reference`.** If any line of an order fails, all of its lines are rejected. All lines must agree on date, customer, status and channel.
5. **Database checks.** An existing reference rejects the order. A known product name or SKU with a different category or SKU is rejected rather than remapped.
6. **Duplicate file.** If a completed import with the same SHA-256 already exists, the API returns `409 IMPORT_DUPLICATE`.
7. **Preview.** The normalised rows are stored on an `ImportJob` with status `previewed` and expire after 60 minutes. The response includes counts, the first 50 rows and up to 200 errors.
8. **Confirm** (`POST /imports/confirm`). Only the uploader can confirm. In one transaction the job is claimed (guarding against a double confirm), references are re-checked, and customers, categories, products, orders and items are created. The job is then marked `completed` and an audit log entry is written.

## Client

```
client/src
├── app/            routes, providers (QueryClient, session, toasts)
├── components/     ui/ (Button, Field, Card, States, Badge, Toast, ConfirmDialog), layout/ (AppShell)
├── features/       auth · dashboard · reports · imports · settings
├── lib/            api client, formatting, query client
└── styles/         Tailwind v4 theme tokens
```

- **Server state.** TanStack Query, with keys `['ws', workspaceId, area, params]`. Switching workspaces never shows another workspace's cached data, and signing out removes every cached query.
- **URL state.** Date range, filters, sort and page live in the query string, so views can be bookmarked and shared.
- **Formatting.** All times use the workspace timezone (`Intl.DateTimeFormat` with `timeZone`). Money uses `Intl.NumberFormat` with the workspace currency.
- **Accessibility.** Labelled form controls with `aria-invalid` and `aria-describedby`, `role="alert"` for errors, status badges with an icon and a label (never colour alone), a table view for the trend chart, keyboard-reachable menus and dialogs, and respect for `prefers-reduced-motion`.

## Deployment notes

The repository targets local development and CI. To deploy:

1. Provision MySQL 8.x and create the database and user.
2. Set `NODE_ENV=production`, `DATABASE_URL` and `CLIENT_ORIGIN` (the public web origin). Set `TRUST_PROXY` to the number of proxies in front of the API. `COOKIE_SECURE` defaults to `true` and the API must be served over HTTPS.
3. Run `npm ci && npm run build`, then `npx prisma migrate deploy` in `server/`.
4. Start the API with `node server/dist/server.js` (it handles `SIGTERM` gracefully).
5. Serve `client/dist` as static files. Either put the API behind the same origin under `/api`, or build the client with `VITE_API_URL=https://api.example.com/api/v1` and add that web origin to `CLIENT_ORIGIN`. Same-origin is simpler because the cookie stays first-party.

Do not run the demo seed against production data.
