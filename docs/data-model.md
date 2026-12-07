# Data model

The source of truth is [`server/prisma/schema.prisma`](../server/prisma/schema.prisma). Migrations are
in `server/prisma/migrations`.

```mermaid
erDiagram
  User ||--o{ WorkspaceMember : "belongs via"
  Workspace ||--o{ WorkspaceMember : has
  User ||--o{ Session : has
  Workspace ||--o{ Customer : has
  Workspace ||--o{ Category : has
  Category ||--o{ Product : groups
  Workspace ||--o{ Order : has
  Customer ||--o{ Order : places
  Order ||--|{ OrderItem : contains
  Product ||--o{ OrderItem : "sold as"
  Workspace ||--o{ TrafficDaily : records
  Workspace ||--o{ ImportJob : has
  ImportJob |o--o{ Order : created
  User |o--o{ Order : recorded
  Workspace ||--o{ Expense : has
  User |o--o{ Expense : recorded
  Workspace ||--o{ AuditLog : has
```

## Conventions

- **Tenancy.** Every tenant-owned table has `workspaceId`. Natural keys are unique per workspace through composite keys: `(workspaceId, reference)` on orders, `(workspaceId, name)` and `(workspaceId, sku)` on products, `(workspaceId, name)` on categories, `(workspaceId, email)` on customers.
- **Money.** `DECIMAL(12,2)`, never floating point. Arithmetic happens in integer cents. Each order also stores its own `currency`, so its amounts are correct on their own.
- **Time.** `DATETIME(3)` in UTC. `TrafficDaily.date` is a calendar `DATE` in the workspace timezone.
- **IDs.** CUIDs, which are not sequential and so can't be enumerated.
- **Deletes.** Deleting a workspace cascades to its data. Products and customers referenced by orders use `Restrict`, so history can't be orphaned. When an import job or the user who recorded an order is deleted, orders keep existing (`SetNull`). Deleting an order deletes its lines (`Cascade`).

## Tables

| Table             | Purpose                                                    | Notable columns and keys                                                                                                                                                   |
| ----------------- | ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `User`            | Account                                                    | unique `email`, `passwordHash` (Argon2id), `status`                                                                                                                        |
| `Session`         | Server-side session                                        | unique `tokenHash` (SHA-256 of the cookie token), `expiresAt`, `lastUsedAt`                                                                                                |
| `Workspace`       | Tenant                                                     | `currency` (ISO 4217), `timezone` (IANA), `isDemo`                                                                                                                         |
| `WorkspaceMember` | User ↔ workspace with `role` (`owner`, `admin`, `analyst`) | unique `(userId, workspaceId)`                                                                                                                                             |
| `Customer`        | Buyer within a workspace                                   | optional `email`, unique per workspace                                                                                                                                     |
| `Category`        | Product grouping                                           | unique name per workspace                                                                                                                                                  |
| `Product`         | Catalogue item                                             | `unitPrice`, optional `sku`                                                                                                                                                |
| `Order`           | One purchase                                               | `reference`, `orderDate`, `status`, `channel`, `subtotal`, `total`, `source` (`manual`, `import`, `seed`), optional `notes`, `importJobId` and `createdById`               |
| `OrderItem`       | Order line                                                 | `quantity`, `unitPrice`, `lineTotal` (= quantity × unitPrice), `position` (line order as entered)                                                                          |
| `Expense`         | Money spent by the business                                | `spentOn` (calendar `DATE` in the workspace timezone), `category` (fixed enum), `description`, optional `vendor` and `notes`, `amount`, `currency`, optional `createdById` |
| `TrafficDaily`    | Storefront sessions per day                                | unique `(workspaceId, date)`. Denominator of the conversion rate                                                                                                           |
| `ImportJob`       | CSV upload lifecycle                                       | `fileHash`, `status` (`previewed`, `completed`, `failed`, `expired`), counts, `payload` (normalised rows until confirm), `errors`, `expiresAt`                             |
| `AuditLog`        | Who changed what                                           | `action`, `entityType`, `entityId`, `metadata`                                                                                                                             |

### Order status rules

| Status       | Counts as revenue? | Meaning                     |
| ------------ | ------------------ | --------------------------- |
| `pending`    | no                 | Placed, not yet paid        |
| `paid`       | **yes**            | Payment captured            |
| `processing` | **yes**            | Being fulfilled             |
| `completed`  | **yes**            | Delivered                   |
| `cancelled`  | no                 | Cancelled before fulfilment |
| `refunded`   | no                 | Money returned              |

The reports page and the CSV export include every status. Dashboard metrics use only the
revenue statuses (`REVENUE_STATUSES` in `shared/src/constants.ts`).

## Indexes

They are chosen for the dashboard and report queries, which always filter by workspace and date:

- `Order(workspaceId, orderDate)`, `(workspaceId, status, orderDate)`, `(workspaceId, channel, orderDate)`
- `OrderItem(orderId)`, `(productId)`
- `ImportJob(workspaceId, createdAt)`, `(workspaceId, fileHash)`
- `Session(userId)`, `(expiresAt)`, `AuditLog(workspaceId, createdAt)`

## Migrations and seed

| Task                                      | Command                                                          |
| ----------------------------------------- | ---------------------------------------------------------------- |
| Create or apply migrations in development | `npm run db:migrate`                                             |
| Apply migrations in CI or production      | `cd server && npx prisma migrate deploy`                         |
| Refresh the demo data                     | `npm run db:seed`. Replaces only workspaces with `isDemo = true` |
| Wipe and rebuild the dev database         | `npm run db:reset`. **Deletes all data**                         |

`prisma migrate dev` needs a temporary shadow database. The local MySQL init script grants the
`nexus` user rights on `prisma_migrate_shadow_db%` for this; nothing else needs those rights.

The seed fixtures (workspaces, catalogue, volumes) are in `server/prisma/demoWorkspaces.ts`. A
fixed PRNG seed makes the data reproducible.

## Backup and restore (local Docker)

```bash
# Backup. Reads the password from the container's own environment.
docker exec nexus-mysql sh -c 'exec mysqldump -uroot -p"$MYSQL_ROOT_PASSWORD" --single-transaction --routines nexus' > nexus-backup.sql

# Restore into the dev database
docker exec -i nexus-mysql sh -c 'exec mysql -uroot -p"$MYSQL_ROOT_PASSWORD" nexus' < nexus-backup.sql
```

`npm run db:down` stops the container and keeps the `nexus-mysql-data` volume. To delete the
data as well, run `docker compose down -v`.
