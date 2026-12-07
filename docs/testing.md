# Testing

```bash
npm run db:up      # API tests need MySQL
npm test           # every workspace
npm run check      # the full CI gate: format, lint, typecheck, test, build
```

Run a single workspace with `npm run test --workspace <shared|server|client>`. Pass a path to run
one file: `npm run test --workspace server -- tests/api/imports.test.ts`.

## Suites

### `shared`: unit tests (Vitest)

- Money parsing and formatting in integer cents: rounding, rejecting malformed amounts, large values.
- Comparison maths: zero and missing previous values give `null`, never `Infinity` or `NaN`.
- CSV escaping (RFC 4180 quoting and formula-injection prefixes) and template layout.
- Zod schemas: password policy, date-range rules, multi-value report filters.

### `server`: unit and API integration tests (Vitest + Supertest)

- **Unit:** timezone-aware date ranges (DST edges, previous-period maths, the 731-day cap), trend bucketing, CSV parsing and row validation, and a check that the published template doesn't collide with the demo catalogue.
- **API** (`tests/api`), using the real Express app and a real MySQL database:
  - auth: register, login, generic failure message for unknown email, wrong password and disabled account, session-token hashing, expiry, logout, security headers, error shape for malformed JSON
  - CSRF: missing header and foreign `Origin` are rejected
  - tenancy: another workspace's IDs return 404, and roles are enforced (analysts can't edit settings, admins can't change roles)
  - dashboard: metric values for known fixtures, excluded statuses, comparison, empty periods, conversion rate without traffic
  - reports: filters, search, sorting, pagination, CSV export content and injection escaping
  - imports: preview counts and errors, all-or-nothing orders, duplicate file (409), existing references, expiry (410), uploader-only confirm, double confirm
  - sales: exact totals, generated and duplicate references, date placement in the workspace timezone, future dates rejected, customer and product reuse or creation, category conflicts, visibility on the dashboard and in reports, stale-edit 409, role rules for create and delete, audit entries, tenancy, catalogue lookups
  - expenses: exact amounts, field validation, future dates, stale-edit 409, delete rights, audit entries, tenancy, ledger filters, search, sorting, paging and totals, CSV export with formula escaping
  - Profit & Loss: monthly income and expenses in the workspace timezone (an order at 03:00 UTC on 1 March counts in February in New York), refunded orders excluded, totals, margin, category breakdown, empty periods, default and invalid periods
  - settings: profile, password change revokes other sessions, workspace edits, member rules

**Database safety.** `tests/globalSetup.ts` runs `prisma migrate deploy` against `TEST_DATABASE_URL`
and refuses to run unless the database name contains `test`, so the dev database can't be wiped by
accident. Test files run one at a time and clear rows between tests with helpers in `tests/helpers.ts`.

### `client`: component and flow tests (Vitest + Testing Library + MSW)

Tests render the real route tree with a memory router. MSW intercepts `fetch` and XHR, and any
unhandled request fails the test.

- auth: redirect to sign-in, client-side validation, server error display, CSRF header, return to the requested page, sign-out
- dashboard: metrics, signed changes, "No previous-period data", demo-data banner, error state with retry, empty states, preset in the URL, comparison toggle, trend table view
- reports: filters from the URL, reset, debounced search, empty state, server sort and pagination
- imports: client-side file checks, preview with row errors, confirm, duplicate rejection, nothing-to-import state
- sales: recording with new and existing customers and products, exact running totals, validation and server field errors, unsaved-changes prompt, edit with `expectedUpdatedAt`, stale-edit message, detail page, delete confirmation, analysts can't delete, report links
- expenses: ledger, filters in the URL, empty and error states, add, validation, edit with `expectedUpdatedAt`, server field errors, stale-edit message, delete confirmation, analysts can't delete
- Profit & Loss: totals, loss months, net loss and missing margin, category links, period switching, invalid custom periods, empty state
- formatting: money, signed changes, calendar ranges, workspace-timezone times

The jsdom setup (`client/tests/setup.ts`) gives Recharts a fixed container size, because jsdom has
no layout. It also adapts React Router's navigation `Request` to jsdom's `AbortSignal`, and adds `showModal()`
and `close()` to `<dialog>`, which jsdom does not implement.

## Manual end-to-end check

Before a release, run the app (`npm run dev`) against seeded data and go through:
sign-in, wrong password, every dashboard preset, the trend table, report filters and export,
a CSV preview with a deliberately bad row, confirm, re-upload of the same file (rejected), the
downloaded template (imports with zero rejections), recording a sale with a new product, a
duplicate reference (rejected), editing and deleting that sale, adding, editing and deleting an
expense and checking that Profit & Loss changes by exactly that amount, settings as owner and as analyst, sign-out,
and the dashboard, reports, sale form, expenses and Profit & Loss at a 390 px mobile width with no horizontal overflow.

## CI

`.github/workflows/ci.yml` runs on every push and pull request on Node 22 with a MySQL 8.4 service:
`npm ci` → `format:check` → `lint` → `typecheck` → `prisma migrate deploy` → `test` → `build`.
