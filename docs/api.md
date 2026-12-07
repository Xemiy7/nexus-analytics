# API reference

Base URL: `/api/v1` (development: `http://localhost:4000/api/v1`, also proxied by Vite at
`http://localhost:5173/api/v1`).

## Conventions

| Topic       | Rule                                                                                                                                                                                                                                                        |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Success     | `200`/`201` with `{ "data": ... }`. `204` with no body for logout and deletes.                                                                                                                                                                              |
| Errors      | `{ "error": { "code": "...", "message": "...", "fieldErrors": { "field": ["..."] } } }`. `fieldErrors` only appears on validation errors.                                                                                                                   |
| Auth        | Session cookie `nexus_sid` (HttpOnly, SameSite=Lax, Secure in production). Send requests with credentials.                                                                                                                                                  |
| CSRF        | Every non-GET request must include `X-Requested-With: nexus`. If an `Origin` header is sent, it must be in `CLIENT_ORIGIN`.                                                                                                                                 |
| Workspace   | Endpoints marked **WS** need `X-Workspace-Id: <workspaceId>`. Non-members get `404 NOT_FOUND`.                                                                                                                                                              |
| Money       | Decimal strings with two places, e.g. `"1234.50"`, in the workspace currency.                                                                                                                                                                               |
| Times       | ISO 8601 UTC instants. Calendar dates are `YYYY-MM-DD` in the workspace timezone.                                                                                                                                                                           |
| Rate limits | All API calls: 3,000 per 15 min per IP. Sign-in and sign-up: `AUTH_RATE_LIMIT_MAX` (default 20) per 15 min. Password change: half of that, minimum 5. Import preview and confirm: 60 per 15 min. Limits return `429 RATE_LIMITED` with `RateLimit` headers. |

### Error codes

| Status | Code                     | When                                                                         |
| ------ | ------------------------ | ---------------------------------------------------------------------------- |
| 400    | `VALIDATION_ERROR`       | Body or query failed validation (see `fieldErrors`)                          |
| 401    | `UNAUTHENTICATED`        | No session, or the session expired                                           |
| 401    | `INVALID_CREDENTIALS`    | Wrong email or password (one generic message for both)                       |
| 403    | `FORBIDDEN`              | Role not allowed to perform the action                                       |
| 403    | `CSRF_REJECTED`          | Missing `X-Requested-With` header or origin not allowed                      |
| 404    | `NOT_FOUND`              | Unknown route or resource, or a workspace you are not a member of            |
| 409    | `EMAIL_UNAVAILABLE`      | Registration with an email that cannot be used (deliberately vague)          |
| 409    | `IMPORT_DUPLICATE`       | The same file was already imported                                           |
| 409    | `CONFLICT`               | State conflict, e.g. an import that is already confirmed                     |
| 409    | `STALE_UPDATE`           | The sale or expense changed after it was opened for editing                  |
| 410    | `IMPORT_EXPIRED`         | Preview older than 60 minutes                                                |
| 413    | `PAYLOAD_TOO_LARGE`      | Upload larger than 2 MB                                                      |
| 415    | `UNSUPPORTED_MEDIA_TYPE` | Upload is not a `.csv`                                                       |
| 422    | `IMPORT_INVALID`         | Unreadable CSV, missing or unknown columns, too many rows, nothing to import |
| 429    | `RATE_LIMITED`           | Too many requests                                                            |
| 500    | `INTERNAL_ERROR`         | Unexpected error. Details are logged with a request ID, never returned       |

## Health

`GET /health` returns `200 { data: { status: "ok", database: "up", uptimeSeconds, version, timestamp } }`,
or `503` with `status: "degraded"` when the database is unreachable. No authentication needed.

## Auth

| Method | Path             | Body                                       | Result                                                                                                                                       |
| ------ | ---------------- | ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST` | `/auth/register` | `{ name, email, password, workspaceName }` | `201` session payload. Sets the cookie and creates a workspace you own. Password: 10–128 characters with at least one letter and one number. |
| `POST` | `/auth/login`    | `{ email, password }`                      | `200` session payload. Sets the cookie.                                                                                                      |
| `POST` | `/auth/logout`   | none                                       | `204`. Ends the session and clears the cookie.                                                                                               |
| `GET`  | `/auth/me`       | none                                       | `200` session payload                                                                                                                        |

Session payload: `{ user: { id, name, email, createdAt }, workspaces: [{ id, name, role, currency, timezone, isDemo }] }`.

`GET /workspaces` returns the same workspace list.

## Dashboard (WS, all roles)

Shared query parameters:

| Param        | Values                                                              | Default        |
| ------------ | ------------------------------------------------------------------- | -------------- |
| `preset`     | `last_7_days`, `last_30_days`, `last_90_days`, `custom`             | `last_30_days` |
| `from`, `to` | `YYYY-MM-DD`; required when `preset=custom`; at most 731 days apart | none           |

| Method | Path                       | Extra params                                                | Returns                                                                                                                                                                   |
| ------ | -------------------------- | ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET`  | `/dashboard/summary`       | `compare=true\|false` (default `true`)                      | `range`, `comparisonRange`, `metrics` (totalRevenue, totalOrders, activeCustomers, averageOrderValue, conversionRate), `statusCounts`                                     |
| `GET`  | `/dashboard/revenue-trend` | `granularity=day\|week\|month`, `compare` (default `false`) | `points: [{ bucket, label, revenue, orders }]`. When comparing, each point also has `previousRevenue` and `previousOrders` for the matching bucket of the previous period |
| `GET`  | `/dashboard/breakdowns`    | none                                                        | `byChannel`, `byCategory` (`{ key, label, revenue, orders, share }`), `topProducts`                                                                                       |

Each metric has a `comparison`: `{ previous, change, trend }`. `change` is a fraction (`0.25` means +25%)
or `null` when the previous value is 0. See the metric rules in [architecture.md](architecture.md#metric-rules).

## Reports (WS)

`GET /reports/orders` (all roles)

| Param              | Notes                                                                                          |
| ------------------ | ---------------------------------------------------------------------------------------------- |
| `from`, `to`       | Optional `YYYY-MM-DD`                                                                          |
| `q`                | Case-insensitive search of order reference, customer name and product name. Max 100 characters |
| `status`           | Repeat the parameter or comma-separate: `status=paid,completed`                                |
| `channel`          | Same format as `status`                                                                        |
| `categoryId`       | Only orders containing a product in this category                                              |
| `sort`             | `orderDate` (default), `total`, `status`                                                       |
| `dir`              | `desc` (default) or `asc`                                                                      |
| `page`, `pageSize` | `page` starts at 1. `pageSize` is 1–100, default 25                                            |

Returns `{ items, page, pageSize, total, totalPages, filteredTotal, currency }`. Unlike the
dashboard, the report includes orders of every status.

`GET /reports/categories` returns `[{ id, name }]` for the filter.

`GET /exports/orders.csv` takes the same filters (without paging) and streams a CSV attachment
with a UTF-8 BOM. Values that start with `= + - @` are prefixed with `'` to block formula injection.

## Sales (WS)

| Method   | Path          | Roles                 | Notes                                                       |
| -------- | ------------- | --------------------- | ----------------------------------------------------------- |
| `GET`    | `/orders/:id` | all                   | One sale with its items, source, importer and recorder      |
| `POST`   | `/orders`     | owner, admin, analyst | Record a sale. Returns `201` with the sale                  |
| `PUT`    | `/orders/:id` | owner, admin, analyst | Replace a sale's fields and lines. Returns the updated sale |
| `DELETE` | `/orders/:id` | owner, admin          | Delete a sale and its lines. Returns `204`                  |

Request body for `POST` and `PUT`:

| Field                                               | Notes                                                                                                                                                                                                                               |
| --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `reference`                                         | Optional, up to 40 characters (letters, digits, `. _ - / #`). Blank generates `S-yyMMdd-XXXX` on create and keeps the current one on edit. Unique per workspace                                                                     |
| `orderDate`                                         | `YYYY-MM-DD`, from 2000-01-01, not in the future. Read as a calendar date in the workspace timezone                                                                                                                                 |
| `orderTime`                                         | Optional `HH:MM`. Without it a past date is placed at 12:00 and today at the current time                                                                                                                                           |
| `customerId` or `customerName` (+ `customerEmail?`) | An existing customer by id, or a name. A name is matched by email if given, else by name among customers without an email, else a new customer is created                                                                           |
| `status`, `channel`                                 | As in the reports filters                                                                                                                                                                                                           |
| `notes`                                             | Optional, up to 500 characters                                                                                                                                                                                                      |
| `lines`                                             | 1–100 of `{ productId?, productName?, category?, quantity, unitPrice }`. Without `productId`, a product is matched by name (case-insensitive) or created; `category` is then required and must match an existing product's category |
| `expectedUpdatedAt`                                 | `PUT` only, optional. The `updatedAt` the edit was based on. If the sale changed since, the request fails with `409 STALE_UPDATE`                                                                                                   |

`quantity` is an integer from 1 to 10,000 and `unitPrice` a decimal string with at most two
decimals, up to 1,000,000.00. Totals are computed on the server. Field errors come back in
`fieldErrors` with dotted keys, e.g. `lines.1.category`. Every create, edit and delete is
written to the audit log.

`GET /catalog/customers` and `GET /catalog/products` (all roles) take `q` (max 100 characters)
and `limit` (1–50, default 10). Customers match on name or email; active products on name or SKU.
They return `[{ id, name, email }]` and `[{ id, name, sku, category: { id, name }, unitPrice }]`.

## Expenses (WS)

| Method   | Path                   | Roles                 | Notes                                                                                             |
| -------- | ---------------------- | --------------------- | ------------------------------------------------------------------------------------------------- |
| `GET`    | `/expenses`            | all                   | Paginated ledger. Returns `{ items, page, pageSize, total, totalPages, filteredTotal, currency }` |
| `GET`    | `/expenses/export.csv` | all                   | Same filters, streamed as CSV with a UTF-8 BOM and formula escaping                               |
| `GET`    | `/expenses/:id`        | all                   | One expense                                                                                       |
| `POST`   | `/expenses`            | owner, admin, analyst | Record an expense. Returns `201` with the expense                                                 |
| `PUT`    | `/expenses/:id`        | owner, admin, analyst | Replace an expense's fields                                                                       |
| `DELETE` | `/expenses/:id`        | owner, admin          | Returns `204`                                                                                     |

Ledger query: `from`, `to` (`YYYY-MM-DD`), `q` (description or vendor, max 100 characters),
`category` (repeat or comma-separate), `sort` (`spentOn` default, or `amount`), `dir`, `page`,
`pageSize` (1–100, default 25).

Body for `POST` and `PUT`: `spentOn` (`YYYY-MM-DD`, from 2000-01-01, not in the future in the
workspace timezone), `category` (`cost_of_goods`, `shipping`, `marketing`, `salaries`, `rent`,
`software`, `utilities`, `fees`, `taxes`, `other`), `description` (1–200 characters), `vendor?`
(max 120), `amount` (above 0, up to 1,000,000.00, at most two decimals), `notes?` (max 500), and on
`PUT` an optional `expectedUpdatedAt` (a mismatch returns `409 STALE_UPDATE`). The expense takes the
workspace currency. Every create, edit, delete and export is written to the audit log.

## Profit & Loss (WS, all roles)

`GET /accounting/profit-loss?from=YYYY-MM&to=YYYY-MM`. Both ends are optional; the default is the
12 months ending with the current month in the workspace timezone. At most 24 months.

Returns `{ from, to, timezone, currency, months: [{ month, label, income, expenses, net }],
totals: { income, expenses, net, margin, sales }, expensesByCategory: [{ category, label, amount,
share }], generatedAt }`. Income uses the dashboard's revenue rule (paid, processing and completed
orders, bucketed by their local date). `net` is negative for a loss, and `margin` is `null` when
there is no income.

## Imports (WS, all roles)

| Method | Path                    | Notes                                                                                                                                                                                                    |
| ------ | ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET`  | `/imports/template.csv` | Template with header and example rows                                                                                                                                                                    |
| `GET`  | `/imports`              | The 20 most recent jobs: `[{ id, filename, status, totalRows, acceptedRows, rejectedRows, ordersCreated, importedBy, createdAt, completedAt }]`                                                          |
| `GET`  | `/imports/:id`          | One job                                                                                                                                                                                                  |
| `POST` | `/imports/preview`      | `multipart/form-data` with field `file`. Returns `201 { importId, totalRows, acceptedRows, rejectedRows, acceptedOrders, errors: [{ row, column?, message }], errorsTruncated, previewRows, expiresAt }` |
| `POST` | `/imports/confirm`      | `{ importId }`. Only the uploader can confirm, and only before `expiresAt`. Returns the completed job                                                                                                    |

Columns: `order_reference`, `order_date`, `customer_name`, `customer_email?`, `status`, `channel`,
`product_name`, `sku?`, `category`, `quantity`, `unit_price`. The template and the in-app
"CSV format" panel describe each column.

## Settings

| Method   | Path                          | Who                                    | Body                                                                                                             |
| -------- | ----------------------------- | -------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `PATCH`  | `/settings/profile`           | signed in                              | `{ name }`                                                                                                       |
| `POST`   | `/settings/profile/password`  | signed in                              | `{ currentPassword, newPassword }`. Revokes your other sessions                                                  |
| `GET`    | `/settings/workspace`         | WS, all roles                          | none                                                                                                             |
| `PATCH`  | `/settings/workspace`         | WS, owner/admin                        | Any of `{ name, currency, timezone }`. Currency is one of USD, EUR, GBP, NGN, CAD, AUD. Timezone is an IANA name |
| `GET`    | `/settings/members`           | WS, all roles                          | none                                                                                                             |
| `PATCH`  | `/settings/members/:memberId` | WS, owner                              | `{ role: "admin" \| "analyst" }`                                                                                 |
| `DELETE` | `/settings/members/:memberId` | WS, owner (admins may remove analysts) | none                                                                                                             |

You cannot change your own membership, and the owner's membership cannot be changed.

## Example

```bash
# Sign in (stores the cookie in a jar), then read the summary for a workspace.
curl -c jar.txt -H 'Content-Type: application/json' -H 'X-Requested-With: nexus' \
  -d '{"email":"demo@example.com","password":"<your SEED_DEMO_PASSWORD>"}' \
  http://localhost:4000/api/v1/auth/login

curl -b jar.txt -H 'X-Workspace-Id: <workspace id from the login response>' \
  'http://localhost:4000/api/v1/dashboard/summary?preset=last_7_days'
```
