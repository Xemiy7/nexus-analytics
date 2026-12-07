/**
 * Deterministic demo seed.
 *
 * - Every name, email and business here is fictional (emails use the reserved example.com domain).
 * - A fixed PRNG seed makes the dataset reproducible. Dates are generated relative to the day the
 *   seed runs, so "Last 30 days" always has data; re-running on the same day yields identical data.
 * - Re-running replaces the demo workspaces only; other workspaces are untouched.
 *
 * Usage: SEED_DEMO_PASSWORD=... npm run db:seed
 */
import { PrismaClient, type Channel, type ExpenseCategory, type OrderStatus, type Prisma } from '@prisma/client';
import { centsToDecimal, REVENUE_STATUSES } from '@nexus/shared';
import { formatInTimeZone, fromZonedTime } from 'date-fns-tz';
import { randomUUID } from 'node:crypto';
import { hashPassword } from '../src/modules/auth/password';
import { HARBOR, NORTHWIND, type WorkspaceFixture } from './demoWorkspaces';

const prisma = new PrismaClient();

/* ------------------------------ Deterministic RNG ----------------------------- */

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Rng = () => number;
const int = (rng: Rng, min: number, max: number) => min + Math.floor(rng() * (max - min + 1));
const pick = <T>(rng: Rng, items: readonly T[]): T => items[Math.floor(rng() * items.length)]!;
function weighted<T>(rng: Rng, entries: ReadonlyArray<readonly [T, number]>): T {
  const total = entries.reduce((s, [, w]) => s + w, 0);
  let r = rng() * total;
  for (const [value, weight] of entries) {
    r -= weight;
    if (r <= 0) return value;
  }
  return entries[entries.length - 1]![0];
}

/* ---------------------------------- Fixtures ---------------------------------- */

const FIRST_NAMES = [
  'Amara',
  'Bastian',
  'Celine',
  'Dario',
  'Elif',
  'Farah',
  'Gideon',
  'Hana',
  'Idris',
  'Juno',
  'Kofi',
  'Linnea',
  'Mateo',
  'Nadia',
  'Osric',
  'Priya',
  'Quinn',
  'Rafael',
  'Saoirse',
  'Tobias',
  'Uma',
  'Viktor',
  'Wren',
  'Yara',
  'Zane',
  'Adaeze',
  'Bram',
  'Cleo',
  'Dmitri',
  'Esme',
  'Femi',
  'Greta',
  'Hugo',
  'Ines',
  'Jasper',
  'Kaia',
];
const LAST_NAMES = [
  'Ashdown',
  'Brightwater',
  'Calloway',
  'Dunmore',
  'Everly',
  'Fairbank',
  'Greystone',
  'Hollis',
  'Ivers',
  'Jessup',
  'Kestrel',
  'Lindqvist',
  'Marlowe',
  'Northcott',
  'Okonkwo-Hale',
  'Pemberton',
  'Quarry',
  'Rosewood',
  'Starling',
  'Thornbury',
  'Underhill',
  'Valcourt',
  'Whitlock',
  'Yardley',
];

/* ---------------------------------- Helpers ----------------------------------- */

const DAY_MS = 86_400_000;
const addDays = (date: string, days: number) =>
  new Date(Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10)) + days * DAY_MS)
    .toISOString()
    .slice(0, 10);

const CHANNEL_WEIGHTS: ReadonlyArray<readonly [Channel, number]> = [
  ['online_store', 48],
  ['mobile_app', 26],
  ['marketplace', 20],
  ['wholesale', 6],
];

function statusFor(rng: Rng, daysAgo: number): OrderStatus {
  // Recent orders are still moving through fulfilment; older ones have settled.
  if (daysAgo <= 2)
    return weighted(rng, [
      ['pending', 30],
      ['paid', 30],
      ['processing', 30],
      ['cancelled', 10],
    ] as const);
  if (daysAgo <= 10) {
    return weighted(rng, [
      ['paid', 15],
      ['processing', 25],
      ['completed', 45],
      ['cancelled', 8],
      ['refunded', 7],
    ] as const);
  }
  return weighted(rng, [
    ['completed', 86],
    ['cancelled', 7],
    ['refunded', 7],
  ] as const);
}

async function clearDemoWorkspaces() {
  const demo = await prisma.workspace.findMany({ where: { isDemo: true }, select: { id: true } });
  const ids = demo.map((w) => w.id);
  if (!ids.length) return;
  const scope = { workspaceId: { in: ids } };
  await prisma.expense.deleteMany({ where: scope });
  await prisma.orderItem.deleteMany({ where: { order: scope } });
  await prisma.order.deleteMany({ where: scope });
  await prisma.product.deleteMany({ where: scope });
  await prisma.category.deleteMany({ where: scope });
  await prisma.customer.deleteMany({ where: scope });
  await prisma.trafficDaily.deleteMany({ where: scope });
  await prisma.importJob.deleteMany({ where: scope });
  await prisma.auditLog.deleteMany({ where: scope });
  await prisma.workspaceMember.deleteMany({ where: scope });
  await prisma.workspace.deleteMany({ where: { id: { in: ids } } });
}

async function seedWorkspace(
  fx: WorkspaceFixture,
  members: Array<{ userId: string; role: 'owner' | 'admin' | 'analyst' }>,
) {
  const rng = mulberry32(fx.seed);
  const workspace = await prisma.workspace.create({
    data: { name: fx.name, currency: fx.currency, timezone: fx.timezone, isDemo: true },
  });
  await prisma.workspaceMember.createMany({
    data: members.map((m) => ({ workspaceId: workspace.id, userId: m.userId, role: m.role })),
  });

  // Catalogue
  const products: Array<{ id: string; priceCents: number; categoryName: string }> = [];
  for (const [categoryName, items] of Object.entries(fx.catalogue)) {
    const category = await prisma.category.create({ data: { workspaceId: workspace.id, name: categoryName } });
    for (const [name, sku, price] of items) {
      const priceCents = Math.round(price * 100);
      const product = await prisma.product.create({
        data: { workspaceId: workspace.id, categoryId: category.id, name, sku, unitPrice: centsToDecimal(priceCents) },
      });
      products.push({ id: product.id, priceCents, categoryName });
    }
  }

  // Customers (unique fictional names; every third customer has no email on file)
  const customerIds: string[] = [];
  const usedNames = new Set<string>();
  const customerRows: Prisma.CustomerCreateManyInput[] = [];
  while (customerRows.length < fx.customerCount) {
    const name = `${pick(rng, FIRST_NAMES)} ${pick(rng, LAST_NAMES)}`;
    if (usedNames.has(name)) continue;
    usedNames.add(name);
    const id = randomUUID();
    const slug = name.toLowerCase().replace(/[^a-z]+/g, '.');
    customerRows.push({
      id,
      workspaceId: workspace.id,
      name,
      email: customerRows.length % 3 === 2 ? null : `${slug}@example.com`,
    });
    customerIds.push(id);
  }
  await prisma.customer.createMany({ data: customerRows });

  // Orders, spread across days with weekly seasonality, growth and a November peak.
  const today = formatInTimeZone(new Date(), fx.timezone, 'yyyy-MM-dd');
  const orders: Prisma.OrderCreateManyInput[] = [];
  const items: Prisma.OrderItemCreateManyInput[] = [];
  const storefrontByDay = new Map<string, number>();
  let sequence = 100_001;

  for (let daysAgo = fx.days - 1; daysAgo >= 0; daysAgo--) {
    const date = addDays(today, -daysAgo);
    const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
    const month = Number(date.slice(5, 7));
    const weekly = dow === 0 || dow === 6 ? 1.35 : dow === 1 ? 0.85 : 1;
    const seasonal = month === 11 ? 1.6 : month === 12 ? 1.4 : month === 1 ? 0.8 : 1;
    const growth = 0.75 + 0.5 * (1 - daysAgo / fx.days);
    const expected = fx.baseDailyOrders * weekly * seasonal * growth;
    const count = Math.max(0, Math.round(expected * (0.7 + rng() * 0.6)));

    for (let n = 0; n < count; n++) {
      const channel = weighted(rng, CHANNEL_WEIGHTS);
      const status = statusFor(rng, daysAgo);
      const hour = int(rng, 7, 22);
      const minute = int(rng, 0, 59);
      const orderDate = fromZonedTime(
        `${date}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00`,
        fx.timezone,
      );
      // A loyal core of customers orders more often than the long tail.
      const customerId =
        rng() < 0.4 ? customerIds[int(rng, 0, Math.floor(customerIds.length / 5))]! : pick(rng, customerIds);

      const orderId = randomUUID();
      const lineCount = weighted(rng, [
        [1, 50],
        [2, 30],
        [3, 15],
        [4, 5],
      ] as const);
      const chosen = new Set<number>();
      let subtotal = 0;
      for (let l = 0; l < lineCount; l++) {
        let index = int(rng, 0, products.length - 1);
        while (chosen.has(index)) index = (index + 1) % products.length;
        chosen.add(index);
        const product = products[index]!;
        const quantity =
          channel === 'wholesale'
            ? int(rng, 2, 6)
            : weighted(rng, [
                [1, 70],
                [2, 22],
                [3, 8],
              ] as const);
        const lineTotal = product.priceCents * quantity;
        subtotal += lineTotal;
        items.push({
          id: randomUUID(),
          orderId,
          productId: product.id,
          quantity,
          unitPrice: centsToDecimal(product.priceCents),
          lineTotal: centsToDecimal(lineTotal),
        });
      }

      orders.push({
        id: orderId,
        workspaceId: workspace.id,
        customerId,
        reference: `${fx.referencePrefix}-${sequence++}`,
        orderDate,
        status,
        channel,
        currency: fx.currency,
        subtotal: centsToDecimal(subtotal),
        total: centsToDecimal(subtotal),
        source: 'seed',
      });

      if (
        (channel === 'online_store' || channel === 'mobile_app') &&
        ['paid', 'processing', 'completed'].includes(status)
      ) {
        storefrontByDay.set(date, (storefrontByDay.get(date) ?? 0) + 1);
      }
    }
  }

  for (let i = 0; i < orders.length; i += 1000) await prisma.order.createMany({ data: orders.slice(i, i + 1000) });
  for (let i = 0; i < items.length; i += 2000) await prisma.orderItem.createMany({ data: items.slice(i, i + 2000) });

  // Storefront sessions consistent with a ~2–4% conversion rate.
  const traffic: Prisma.TrafficDailyCreateManyInput[] = [];
  for (let daysAgo = fx.days - 1; daysAgo >= 0; daysAgo--) {
    const date = addDays(today, -daysAgo);
    const conversions = storefrontByDay.get(date) ?? 0;
    const rate = 0.022 + rng() * 0.018;
    const sessions = Math.max(40, Math.round(conversions / rate + rng() * 30));
    traffic.push({ workspaceId: workspace.id, date: new Date(`${date}T00:00:00Z`), sessions });
  }
  await prisma.trafficDaily.createMany({ data: traffic });

  const expenses = expenseRows(workspace.id, fx, orders, today, addDays(today, -(fx.days - 1)));
  await prisma.expense.createMany({ data: expenses });

  return { workspace, orders: orders.length, items: items.length, expenses: expenses.length };
}

/* --------------------------------- Expenses --------------------------------- */

const VENDORS = {
  cost_of_goods: ['Kilnworth Ceramics Supply', 'Fernhollow Textiles', 'Brightmoor Wholesale'],
  shipping: ['Parcelwing Couriers', 'Tidewater Freight'],
  marketing: ['Lumen Ads Network', 'Sparrowline Social', 'Brookfield Print Co.'],
  rent: ['Harlow Street Properties'],
  salaries: ['Payroll'],
  software: ['Stackmint', 'Ledgerleaf', 'Shopkeep Cloud'],
  utilities: ['Riverbend Power & Water'],
  fees: ['Payment processor'],
  taxes: ['Revenue office'],
} as const satisfies Partial<Record<ExpenseCategory, readonly string[]>>;

/**
 * Realistic monthly costs for a demo workspace, scaled to its own revenue: cost of goods, shipping
 * and payment fees track each month's sales; rent, salaries, software and utilities are fixed;
 * taxes are paid quarterly. Uses its own random stream so orders and traffic stay unchanged.
 */
function expenseRows(
  workspaceId: string,
  fx: WorkspaceFixture,
  orders: Prisma.OrderCreateManyInput[],
  today: string,
  firstDay: string,
): Prisma.ExpenseCreateManyInput[] {
  const rng = mulberry32(fx.seed + 7);
  const revenueByMonth = new Map<string, number>();
  for (const order of orders) {
    if (!(REVENUE_STATUSES as readonly string[]).includes(order.status)) continue;
    const month = formatInTimeZone(order.orderDate as Date, fx.timezone, 'yyyy-MM');
    revenueByMonth.set(month, (revenueByMonth.get(month) ?? 0) + Math.round(Number(order.total) * 100));
  }
  const full = [...revenueByMonth.values()];
  const average = full.reduce((a, b) => a + b, 0) / Math.max(1, full.length);

  const rows: Prisma.ExpenseCreateManyInput[] = [];
  const add = (date: string, category: ExpenseCategory, description: string, vendor: string | null, cents: number) => {
    if (date < firstDay || date > today || cents <= 0) return;
    rows.push({
      workspaceId,
      spentOn: new Date(`${date}T00:00:00Z`),
      category,
      description,
      vendor,
      amount: centsToDecimal(Math.round(cents)),
      currency: fx.currency,
    });
  };
  const jitter = (base: number, spread: number) => base * (1 - spread + rng() * spread * 2);

  for (let month = firstDay.slice(0, 7); month <= today.slice(0, 7);) {
    const day = (d: number) => `${month}-${String(d).padStart(2, '0')}`;
    const [y, m] = month.split('-').map(Number) as [number, number];
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const revenue = revenueByMonth.get(month) ?? 0;

    add(
      day(Math.min(last, 5)),
      'cost_of_goods',
      'Stock purchase',
      pick(rng, VENDORS.cost_of_goods),
      revenue * jitter(0.22, 0.1),
    );
    add(
      day(Math.min(last, 19)),
      'cost_of_goods',
      'Restock order',
      pick(rng, VENDORS.cost_of_goods),
      revenue * jitter(0.18, 0.1),
    );
    add(
      day(Math.min(last, 14)),
      'shipping',
      'Outbound shipping, first half',
      VENDORS.shipping[0],
      revenue * jitter(0.035, 0.15),
    );
    add(day(last), 'shipping', 'Outbound shipping, second half', VENDORS.shipping[0], revenue * jitter(0.035, 0.15));
    add(day(last), 'fees', 'Card and marketplace fees', VENDORS.fees[0], revenue * 0.029);
    const campaigns = int(rng, 1, 3);
    for (let c = 0; c < campaigns; c++) {
      add(
        day(int(rng, 2, Math.min(last, 26))),
        'marketing',
        pick(rng, ['Search ads', 'Social campaign', 'Catalogue mailer', 'Influencer feature']),
        pick(rng, VENDORS.marketing),
        (average * jitter(0.08, 0.3)) / campaigns,
      );
    }
    add(day(1), 'rent', 'Warehouse and studio rent', VENDORS.rent[0], average * 0.07);
    add(day(Math.min(last, 28)), 'salaries', 'Monthly payroll', VENDORS.salaries[0], average * 0.16);
    add(day(3), 'software', 'Storefront subscription', VENDORS.software[2], 7900);
    add(day(3), 'software', 'Accounting software', VENDORS.software[1], 3200);
    add(day(9), 'software', 'Email and design tools', VENDORS.software[0], jitter(6500, 0.1));
    add(
      day(Math.min(last, 12)),
      'utilities',
      'Electricity and water',
      VENDORS.utilities[0],
      average * jitter(0.009, 0.2),
    );
    if (m % 3 === 1)
      add(day(Math.min(last, 20)), 'taxes', 'Quarterly tax payment', VENDORS.taxes[0], average * 3 * 0.03);

    month = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
  }
  return rows;
}

async function upsertUser(email: string, name: string, passwordHash: string) {
  return prisma.user.upsert({
    where: { email },
    update: { name, passwordHash, status: 'active' },
    create: { email, name, passwordHash },
  });
}

async function main() {
  const password = process.env.SEED_DEMO_PASSWORD;
  if (!password || password.length < 10 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    throw new Error('Set SEED_DEMO_PASSWORD (10+ characters with a letter and a number) in .env before seeding.');
  }
  const passwordHash = await hashPassword(password);

  console.log('Clearing previous demo workspaces…');
  await clearDemoWorkspaces();

  const owner = await upsertUser('demo@example.com', 'Morgan Ellery', passwordHash);
  const admin = await upsertUser('admin@example.com', 'Riley Okafor', passwordHash);
  const analyst = await upsertUser('analyst@example.com', 'Sam Lindqvist', passwordHash);
  // Sessions of re-seeded demo users are revoked so the new password takes effect everywhere.
  await prisma.session.deleteMany({ where: { userId: { in: [owner.id, admin.id, analyst.id] } } });

  const nw = await seedWorkspace(NORTHWIND, [
    { userId: owner.id, role: 'owner' },
    { userId: admin.id, role: 'admin' },
    { userId: analyst.id, role: 'analyst' },
  ]);
  const hc = await seedWorkspace(HARBOR, [{ userId: owner.id, role: 'owner' }]);

  console.log(`Seeded "${nw.workspace.name}": ${nw.orders} orders, ${nw.items} order lines, ${nw.expenses} expenses.`);
  console.log(`Seeded "${hc.workspace.name}": ${hc.orders} orders, ${hc.items} order lines, ${hc.expenses} expenses.`);
  console.log(
    'Demo accounts (password = SEED_DEMO_PASSWORD): demo@example.com (owner), admin@example.com, analyst@example.com',
  );
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
