/**
 * Demo workspace fixtures used by the seed. Kept separate from seed.ts so tests can check
 * them (e.g. that the published CSV template never collides with the demo catalogue).
 * Every business and product name here is fictional.
 */
export interface WorkspaceFixture {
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

export const NORTHWIND: WorkspaceFixture = {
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

export const HARBOR: WorkspaceFixture = {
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

export const DEMO_WORKSPACES: readonly WorkspaceFixture[] = [NORTHWIND, HARBOR];
