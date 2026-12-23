// Runs the same business on the Java app and this one, then reads everything back and lists every difference.
// Both must start on EMPTY databases (the Java app with SAMPLE_DATA=false) and in the same time zone.
// With SAME_DATABASE=1 nothing is written: both apps read one existing database, which checks data carried over.
//   JAVA_URL=... NEST_URL=... JAVA_PASSWORD=... NEST_PASSWORD=... node test/compare-java.js
const need = (name) => {
  if (!process.env[name]) throw new Error(`Set ${name}`);
  return process.env[name];
};

const DAY = 86_400_000;
const pad = (n) => String(n).padStart(2, '0');
const ago = (days) => {
  const d = new Date(Date.now() - days * DAY);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

async function play(base, password) {
  const tokens = {};
  const log = [];
  const auth = async (user) => {
    tokens[user] ??= (await (await fetch(`${base}/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: user, password }),
    })).json()).token;
    return { Authorization: `Bearer ${tokens[user]}` };
  };
  /** Calls the app, remembers the answer under [label] and returns the body. */
  async function call(method, path, body, { user = 'owner', label = `${method} ${path}` } = {}) {
    const form = body instanceof FormData;
    const res = await fetch(base + path, {
      method, headers: { ...(!form && { 'Content-Type': 'application/json' }), ...(await auth(user)) },
      body: form ? body : body && JSON.stringify(body),
    });
    const text = await res.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { json = text; }
    log.push({ label: `${log.length} ${user === 'owner' ? '' : `[${user}] `}${label}`, status: res.status, body: json });
    return json;
  }
  const get = (path, options) => call('GET', path, undefined, options);
  const post = (path, body, label, options) => call('POST', path, body, { label: `POST ${path} ${label ?? ''}`, ...options });

  if (process.env.SAME_DATABASE) {
    await readExisting(get);
    return log;
  }

  // ---- what a new installation contains
  const units = await get('/units');
  await get('/warehouses');
  const categories = await get('/expense-categories');
  const accounts = await get('/accounts');
  const customers = await get('/customers');
  await get('/settings');
  await get('/auth/me');
  await get('/dashboard', { label: 'empty dashboard' });
  await get('/reports/cash-flow', { label: 'empty cash flow' });
  const unit = (name) => units.find((u) => u.name === name).id;
  const category = (name) => categories.find((c) => c.name === name).id;
  const cash = accounts.find((a) => a.account.type === 'CASH').account.id;
  const bank = accounts.find((a) => a.account.type === 'BANK').account.id;
  const walkIn = customers[0]?.customer?.id;

  // ---- masters
  await post('/units', { name: 'Roll' });
  await post('/units', { name: 'roll' }, 'duplicate');
  const lamp = await post('/products', {
    sku: 'LMP-1', name: 'Lamp', category: 'Lighting', brand: 'Acme', baseUnitId: unit('Piece'), sellingPrice: 650,
    wholesalePrice: 640, retailPrice: 660, minStock: 500, units: [{ unitId: unit('Carton'), factor: 200 }],
  });
  const wire = await post('/products', { sku: 'WIR-1', name: 'Wire', baseUnitId: unit('Meter'), sellingPrice: 45.55, minStock: 5 });
  await post('/products', { sku: 'LMP-1', name: 'Copy', baseUnitId: unit('Piece') }, 'duplicate sku');
  await post('/products', { sku: 'X', name: '', baseUnitId: unit('Piece') }, 'no name');
  await post('/products', { sku: 'Y', name: 'No unit' }, 'no unit');
  await call('PUT', `/products/${wire.id}`, {
    sku: 'WIR-1', name: 'Copper wire', category: 'Cable', baseUnitId: unit('Meter'), sellingPrice: 45.55, minStock: 5, active: true,
  });
  const maker = await post('/suppliers', { name: 'Shenzhen Traders', country: 'China', phone: '123', openingBalance: 250 });
  const other = await post('/suppliers', { name: 'Karachi Wholesale' });
  await call('PUT', `/suppliers/${other.id}`, { ...other, contactPerson: 'Ali', email: 'ali@example.com' });
  await get(`/suppliers/${maker.id}`);
  const shop = await post('/customers', {
    name: 'Al-Noor Stores', type: 'WHOLESALE', phone: '0300', creditLimit: 100000, creditDays: 15, openingBalance: 1000,
  });
  const small = await post('/customers', { name: 'Small Mart', creditLimit: 1000, creditDays: 0 });
  await call('PUT', `/customers/${small.id}`, { ...small, address: 'Mall Road' });
  await post('/customers', { name: '' }, 'no name');

  // ---- receiving, some of it back-dated
  const box1 = await post('/shipments', {
    containerNo: 'BOX-1', supplierId: maker.id, payableAmount: 50000, arrivalDate: ago(150),
    lines: [{ productId: lamp.id, unitId: unit('Piece'), qty: 100, unitCost: 500 },
      { productId: wire.id, unitId: unit('Meter'), qty: 300.5, unitCost: 33.3333 }],
  }, 'box 1');
  await post('/shipments', {
    containerNo: 'BOX-2', supplierId: other.id, arrivalDate: ago(120), notes: 'Second lot',
    lines: [{ productId: lamp.id, unitId: unit('Carton'), qty: 1, unitCost: 110000, batchNo: 'LAMP-B2' }],
  }, 'box 2');
  await post('/shipments', { supplierId: maker.id, lines: [] }, 'no lines');
  await post('/shipments', { supplierId: maker.id, lines: [{ productId: lamp.id, qty: -1, unitCost: 5 }] }, 'negative');
  await post('/shipments', { supplierId: 9999, lines: [{ productId: lamp.id, qty: 1, unitCost: 5 }] }, 'unknown supplier');
  await get(`/products/${lamp.id}/batches`);

  // ---- sales
  const line = (product, qty, extra = {}) => ({ productId: product.id, qty, ...extra });
  const old = await post('/sales', {
    saleDate: ago(100), type: 'WHOLESALE', customerId: shop.id, lines: [line(lamp, 4, { rate: 650 })],
  }, 'old credit');
  await post('/sales', { saleDate: ago(55), customerId: shop.id, lines: [line(wire, 10.25, { rate: 47.5, discount: 3.33, taxPct: 17 })] }, 'tax');
  await post('/sales', { saleDate: ago(30), customerId: shop.id, lines: [line(lamp, 1, { rate: 655 })] }, '30 days');
  const big = await post('/sales', {
    type: 'WHOLESALE', customerId: shop.id, paymentMethod: 'CASH', paidAmount: 2000, remarks: 'Spans two batches',
    lines: [line(lamp, 120, { rate: 650, discount: 150 }), line(wire, 7, { taxPct: 17 })],
  }, 'spans batches');
  await post('/sales', { paymentMethod: 'CASH', lines: [line(lamp, 2)] }, 'retail');
  await post('/sales', { paymentMethod: 'BANK_TRANSFER', lines: [line(lamp, 1, { unitId: unit('Carton'), rate: 130000 })] }, 'too many cartons');
  await post('/sales', { paymentMethod: 'BANK_TRANSFER', accountId: bank, type: 'WHOLESALE', customerId: shop.id, paidAmount: 100, lines: [line(wire, 3)] }, 'bank part');
  await post('/sales', { customerId: small.id, lines: [line(lamp, 5, { rate: 650 })] }, 'over limit');
  await post('/sales', { customerId: small.id, overrideCreditLimit: true, lines: [line(lamp, 2, { rate: 650 })] }, 'override');
  await post('/sales', { lines: [line(lamp, 100000)] }, 'no stock');
  await post('/sales', { lines: [] }, 'no lines');
  await post('/sales', { lines: [line(lamp, 0)] }, 'zero qty');
  await post('/sales', { customerId: walkIn, paidAmount: 0, lines: [line(lamp, 1)] }, 'walk-in credit');
  await post('/sales', { paymentMethod: 'CASH', lines: [line(lamp, 1, { rate: 100, discount: 500 })] }, 'discount too big');

  // ---- returns, money in and out
  const full = await get(`/sales/${big.id}`);
  await post('/sale-returns', { saleId: big.id, notes: 'Faulty', lines: [{ saleLineId: full.lines[0].id, qty: 3 }] }, 'partial');
  await post('/sale-returns', { saleId: big.id, lines: [{ saleLineId: full.lines.at(-1).id, qty: 2 }], refundAmount: 50, refundAccountId: cash }, 'refund');
  await post('/sale-returns', { saleId: big.id, lines: [{ saleLineId: full.lines[0].id, qty: 10000 }] }, 'too many');
  await post('/sale-returns', { saleId: old.id, lines: [] }, 'no lines');
  await post('/receipts', { customerId: shop.id, amount: 3000, accountId: bank, method: 'BANK_TRANSFER', reference: 'CHQ-1' });
  await post('/receipts', { customerId: shop.id, amount: 500, date: ago(20) }, 'cash, back-dated');
  await post('/receipts', { customerId: shop.id, amount: -1 }, 'negative');
  await post('/supplier-payments', { supplierId: maker.id, amount: 2000, method: 'CASH' });
  await post('/supplier-payments', { supplierId: maker.id, amount: 1500.75, method: 'BANK_TRANSFER', accountId: bank, reference: 'TT-9', date: ago(10) });
  await post('/party-adjustments', { partyType: 'SUPPLIER', partyId: maker.id, amount: -500, reason: 'Rebate' });
  await post('/party-adjustments', { partyType: 'CUSTOMER', partyId: shop.id, amount: 75.5, reason: 'Late fee' });
  await post('/party-adjustments', { partyType: 'CUSTOMER', partyId: shop.id, amount: 0, reason: 'Nothing' }, 'zero');
  await get(`/party-adjustments?type=SUPPLIER&id=${maker.id}`);

  // ---- stock adjustments, expenses, cash and bank
  const lampBatches = await get(`/products/${lamp.id}/batches`);
  const batch = lampBatches.at(-1).batchId;
  await post('/stock-adjustments', { batchId: batch, type: 'DAMAGED', qty: 3, reason: 'Water' });
  await post('/stock-adjustments', { batchId: batch, type: 'MISSING', qty: 1, reason: 'Count', date: ago(5) });
  await post('/stock-adjustments', { batchId: batch, type: 'CORRECTION', increase: true, qty: 2, reason: 'Recount' });
  await post('/stock-adjustments', { batchId: batch, type: 'OTHER_ADJUSTMENT', qty: 1, reason: 'Sample' });
  await post('/stock-adjustments', { batchId: batch, type: 'DAMAGED', qty: 100000, reason: 'x' }, 'too many');
  await post('/expense-categories', { name: 'Tea', nature: 'OPERATING' });
  const spend = (name, amount, extra = {}) =>
    post('/expenses', { categoryId: category(name), amount, accountId: bank, method: 'BANK_TRANSFER', ...extra }, name);
  await spend('Electricity', 300);
  await spend('Rent', 1234.56, { date: ago(40), description: 'Shop rent', accountId: cash, method: 'CASH' });
  await spend('Customs duty', 40000, { shipmentId: box1.id });
  const temporary = await spend('Transport', 80);
  await call('DELETE', `/expenses/${temporary.id}`, undefined, { label: 'DELETE expense' });
  await spend('Salaries', 0);
  const till = await post('/accounts', { name: 'Till', type: 'CASH', openingBalance: 100 });
  await call('PUT', `/accounts/${till.id}`, { name: 'Front till', type: 'CASH', accountNumber: 'T-1', openingBalance: 100, active: true });
  await post('/vouchers', { kind: 'TRANSFER', accountId: bank, toAccountId: till.id, amount: 50 }, 'transfer');
  await post('/vouchers', { kind: 'RECEIPT', purpose: 'OWNER_CAPITAL', accountId: bank, amount: 500000, description: 'Capital' }, 'capital');
  await post('/vouchers', { kind: 'PAYMENT', purpose: 'OWNER_DRAWING', accountId: cash, amount: 250 }, 'drawing');
  await post('/vouchers', { kind: 'RECEIPT', purpose: 'OTHER_INCOME', accountId: cash, amount: 90, date: ago(3) }, 'income');
  const undo = await post('/vouchers', { kind: 'PAYMENT', purpose: 'OTHER', accountId: cash, amount: 5 }, 'to delete');
  if (undo?.id) await call('DELETE', `/vouchers/${undo.id}`, undefined, { label: 'DELETE voucher' });
  await post('/vouchers', { kind: 'TRANSFER', accountId: bank, toAccountId: bank, amount: 5 }, 'same account');
  await call('PUT', '/settings', { 'business.name': 'Compare Co', 'tax.defaultPct': '17', unknown: 'x' });

  // ---- everything read back
  for (const path of ['/units', '/products', '/customers', '/suppliers', '/shipments', `/shipments/${box1.id}`, '/sales',
    `/sales?customerId=${shop.id}`, '/sales?q=al-noor', `/sales?from=${ago(60)}&to=${ago(20)}`, `/sales/${big.id}`,
    `/sales/${big.id}/returns`, '/sale-returns', '/receipts', '/supplier-payments', '/expense-categories', '/expenses',
    `/expenses?from=${ago(60)}&nature=OPERATING`, '/accounts', '/vouchers', '/settings', '/dashboard']) await get(path);
  for (const q of ['a', 'la', 'lamp', 'box', 'noor', 'INV', 'zzz']) await get(`/search?q=${q}`);

  for (const code of REPORTS) {
    for (const query of ['', `?from=${ago(400)}&to=${ago(0)}`, `?from=${ago(60)}&to=${ago(20)}`]) await get(`/reports/${code}${query}`);
  }
  const range = `from=${ago(400)}&to=${ago(0)}`;
  for (const path of [`sales-by-range?${range}&q=lamp`, `sales-by-invoice?${range}&q=noor`, 'current-stock?q=wire',
    'batch-wise-stock?q=box', `batch-wise-stock?id=${lamp.id}`, `stock-movement?${range}&id=${lamp.id}`,
    `stock-movement?${range}&type=SALE`, `expense-report?${range}&type=NON_OPERATING`, `expense-report?${range}&q=rent`,
    `customer-balances?q=noor`, `overdue?id=${shop.id}`, `customer-payment-history?${range}&id=${shop.id}`,
    `supplier-transactions?${range}&id=${maker.id}`, `supplier-payment-history?${range}&id=${maker.id}`,
    `cash-book?${range}&id=${till.id}`, `customer-ledger?id=${shop.id}`, `customer-ledger?id=${shop.id}&from=${ago(40)}&to=${ago(5)}`,
    `supplier-ledger?id=${maker.id}`, `supplier-ledger?id=${maker.id}&from=${ago(40)}`, 'customer-ledger', 'nothing',
  ]) await get(`/reports/${path}`);

  // ---- attachments
  const form = new FormData();
  form.append('file', new Blob(['scan'], { type: 'application/pdf' }), 'bill.pdf');
  const saved = await call('POST', `/attachments?ownerType=shipment&ownerId=${box1.id}`, form, { label: 'upload' });
  await get(`/attachments?ownerType=SHIPMENT&ownerId=${box1.id}`);
  await get(`/attachments/${saved.id}/download`, { label: 'download' });
  await call('DELETE', `/attachments/${saved.id}`, undefined, { label: 'DELETE attachment' });

  // ---- what each role may do
  for (const user of ['accountant', 'sales', 'storekeeper', 'importdesk']) {
    for (const path of ['/dashboard', '/products', '/shipments', '/sales', '/sale-returns', '/customers', '/suppliers',
      '/receipts', '/supplier-payments', '/expenses', '/accounts', '/vouchers', '/settings', '/reports/daily-sales',
      '/reports/profit-loss', '/search?q=lamp']) {
      await get(path, { user });
      log.at(-1).body = null; // the status is what matters here
    }
    for (const path of ['/products', '/shipments', '/sales', '/sale-returns', '/customers', '/suppliers', '/receipts',
      '/supplier-payments', '/expenses', '/accounts', '/vouchers', '/stock-adjustments']) {
      await call('POST', path, {}, { user });
      log.at(-1).body = null;
    }
  }
  return log;
}

const REPORTS = ['daily-sales', 'monthly-sales', 'customer-wise-sales', 'product-wise-sales', 'gross-profit', 'wholesale-sales',
  'retail-sales', 'sales-by-invoice', 'invoice-profit', 'sales-by-range', 'sales-returns', 'container-wise-sales',
  'container-product-sales', 'current-stock', 'stock-valuation', 'low-stock', 'product-wise-stock', 'batch-wise-stock',
  'stock-received', 'stock-sold', 'stock-adjustments', 'damaged-stock', 'stock-movement', 'customer-balances',
  'receivables', 'overdue', 'customer-payment-history', 'payables', 'supplier-transactions', 'supplier-payment-history',
  'profit-loss', 'net-profit', 'expense-report', 'cash-book', 'bank-book', 'cash-flow', 'trial-balance', 'balance-sheet'];

/** Every screen's data, read from whatever the database already holds. */
async function readExisting(get) {
  const lists = {};
  for (const name of ['units', 'warehouses', 'products', 'customers', 'suppliers', 'shipments', 'sales', 'sale-returns',
    'receipts', 'supplier-payments', 'expense-categories', 'expenses', 'accounts', 'vouchers', 'settings', 'dashboard']) {
    lists[name] = await get(`/${name}`);
  }
  for (const r of lists.products) await get(`/products/${r.product.id}/batches`);
  for (const s of lists.shipments) await get(`/shipments/${s.id}`);
  for (const s of lists.sales) await get(`/sales/${s.id}`);
  const range = `from=${ago(400)}&to=${ago(0)}`;
  for (const code of REPORTS) await get(`/reports/${code}?${range}`);
  for (const r of lists.customers) await get(`/reports/customer-ledger?id=${r.customer.id}`);
  for (const r of lists.suppliers) await get(`/reports/supplier-ledger?id=${r.supplier.id}`);
  for (const q of ['a', 'co', 'SHP', 'INV']) await get(`/search?q=${q}`);
}

// Added on purpose: the dashboard screen reads recent[].day, which the Java version never sent.
const ADDED = /recent\[\d+\]\.day$/;

// Differ only because of the clock or random names.
const CLOCK = new Set(['createdAt', 'uploadedAt', 'storedName', 'token', 'timestamp']);
// Database ids can be numbered differently; their presence is still compared.
const ID = /^(id|hid|bid|cid|sid|batch_id|[a-z][A-Za-z]*Id)$/;

function differences(java, nest, path, out) {
  if (Array.isArray(java) && Array.isArray(nest)) {
    // The Java version does not fix the order of a product's extra units, so compare them by unit.
    if (path.endsWith('.units')) [java, nest] = [java, nest].map((l) => [...l].sort((a, b) => a.unit.id - b.unit.id));
    if (java.length !== nest.length) out.push(`${path}: ${java.length} items in Java, ${nest.length} here`);
    for (let i = 0; i < Math.min(java.length, nest.length); i++) differences(java[i], nest[i], `${path}[${i}]`, out);
    return;
  }
  if (java && nest && typeof java === 'object' && typeof nest === 'object') {
    for (const key of new Set([...Object.keys(java), ...Object.keys(nest)])) {
      // On one shared database even the clocks and stored names must match.
      if (CLOCK.has(key) && (!process.env.SAME_DATABASE || key === 'token')) continue;
      if (!(key in nest)) out.push(`${path}.${key}: only in Java (${JSON.stringify(java[key])?.slice(0, 80)})`);
      else if (!(key in java)) { if (!ADDED.test(`${path}.${key}`)) out.push(`${path}.${key}: only here (${JSON.stringify(nest[key])?.slice(0, 80)})`); }
      else if (!process.env.SAME_DATABASE && ID.test(key) && java[key] != null && nest[key] != null) continue;
      else differences(java[key], nest[key], `${path}.${key}`, out);
    }
    return;
  }
  // Java prints an empty sum as "0" on its built-in H2 database and "0.00" on MySQL.
  if (typeof java === 'string') java = java.replace(/(opening|closing) 0(?=,|$)/g, '$1 0.00');
  const same = typeof java === 'number' && typeof nest === 'number' ? Math.abs(java - nest) < 0.00005 : java === nest;
  if (!same) out.push(`${path}: Java ${JSON.stringify(java)?.slice(0, 120)} / here ${JSON.stringify(nest)?.slice(0, 120)}`);
}

(async () => {
  const java = await play(need('JAVA_URL'), need('JAVA_PASSWORD'));
  const nest = await play(need('NEST_URL'), need('NEST_PASSWORD'));
  let differing = 0;
  if (java.length !== nest.length) console.log(`Call counts differ: ${java.length} in Java, ${nest.length} here`);
  for (let i = 0; i < Math.min(java.length, nest.length); i++) {
    const [j, n] = [java[i], nest[i]];
    const out = [];
    if (j.status !== n.status) {
      out.push(`status: Java ${j.status} / here ${n.status} ${JSON.stringify(j.body)?.slice(0, 100)} / ${JSON.stringify(n.body)?.slice(0, 100)}`);
    } else if (j.status < 400) differences(j.body, n.body, 'body', out);
    else if (j.body?.message && !j.body.error) differences(j.body.message, n.body?.message, 'message', out);
    if (out.length) {
      differing++;
      console.log(`\n## ${j.label}\n  ${out.slice(0, 6).join('\n  ')}${out.length > 6 ? `\n  ... ${out.length - 6} more` : ''}`);
    }
  }
  console.log(`\n${java.length} calls compared, ${differing} differ`);
  process.exit(differing ? 1 : 0);
})();
