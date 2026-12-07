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
import { PrismaClient, type Channel, type OrderStatus, type Prisma } from '@prisma/client';
import { centsToDecimal } from '@nexus/shared';
import { formatInTimeZone, fromZonedTime } from 'date-fns-tz';
import { randomUUID } from 'node:crypto';
import { hashPassword } from '../src/modules/auth/password';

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

interface WorkspaceFixture {
  name: string;
  currency: string;
  timezone: string;
  referencePrefix: string;
  customerCount: number;
  baseDailyOrders: number;
  days: number;
  seed: number;
  catalogue: Record<string, Array<[name: string, sku: string, price: number]>>;
}

const NORTHWIND: WorkspaceFixture = {
  name: 'Northwind Home & Living',
  currency: 'USD',
  timezone: 'America/New_York',
  referencePrefix: 'NW',
  customerCount: 220,
  baseDailyOrders: 9,
  days: 430,
  seed: 20_261_207,
  catalogue: {
    'Home Decor': [
      ['Stoneware Vase', 'HD-VAS-01', 38],
      ['Woven Wall Hanging', 'HD-WWH-02', 64],
      ['Oak Picture Frame Set', 'HD-OPF-03', 42],
      ['Linen Cushion Cover', 'HD-LCC-04', 26],
    ],
    Kitchen: [
      ['Cast Iron Skillet', 'KT-CIS-01', 55],
      ['Ceramic Mug Set', 'KT-CMS-02', 32],
      ['Acacia Serving Board', 'KT-ASB-03', 45],
      ['Glass Storage Jars', 'KT-GSJ-04', 28],
      ['Chef Knife 8"', 'KT-CK8-05', 89],
    ],
    Bedding: [
      ['Percale Sheet Set', 'BD-PSS-01', 129],
      ['Wool Throw Blanket', 'BD-WTB-02', 98],
      ['Down Alternative Pillow', 'BD-DAP-03', 48],
      ['Waffle Duvet Cover', 'BD-WDC-04', 149],
    ],
    Bath: [
      ['Turkish Towel Bundle', 'BT-TTB-01', 68],
      ['Bamboo Bath Mat', 'BT-BBM-02', 34],
      ['Botanical Soap Trio', 'BT-BST-03', 22],
    ],
    Lighting: [
      ['Brass Table Lamp', 'LT-BTL-01', 145],
      ['Paper Pendant Shade', 'LT-PPS-02', 58],
      ['Rechargeable Lantern', 'LT-RCL-03', 49],
    ],
    Outdoor: [
      ['Teak Folding Chair', 'OD-TFC-01', 119],
      ['Outdoor String Lights', 'OD-OSL-02', 39],
      ['Terracotta Planter', 'OD-TCP-03', 29.5],
    ],
  },
};

const HARBOR: WorkspaceFixture = {
  name: 'Harbor Coffee Roasters',
  currency: 'GBP',
  timezone: 'Europe/London',
  referencePrefix: 'HC',
  customerCount: 90,
  baseDailyOrders: 4,
  days: 200,
  seed: 4_242,
  catalogue: {
    'Whole Bean': [
      ['House Espresso 1kg', 'WB-HE-1K', 28],
      ['Single Origin Ethiopia 250g', 'WB-ET-250', 11.5],
      ['Decaf Swiss Water 250g', 'WB-DC-250', 10.75],
    ],
    Equipment: [
      ['Pour Over Kit', 'EQ-POK', 42],
      ['Burr Grinder', 'EQ-BGR', 129],
    ],
    Subscriptions: [['Monthly Roaster Box', 'SB-MRB', 24]],
  },
};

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

  return { workspace, orders: orders.length, items: items.length };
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

  console.log(`Seeded "${nw.workspace.name}": ${nw.orders} orders, ${nw.items} order lines.`);
  console.log(`Seeded "${hc.workspace.name}": ${hc.orders} orders, ${hc.items} order lines.`);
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
