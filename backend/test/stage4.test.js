// Reports, ledgers, dashboard, search and attachments, including the report figures the Java test expects.
// Needs a running server on a test database. BASE_URL and SEED_PASSWORD come from the environment.
const test = require('node:test');
const assert = require('node:assert');

const base = process.env.BASE_URL ?? 'http://localhost:8080/api';
const tokens = {};
const auth = async (user) => {
  tokens[user] ??= (await (await fetch(`${base}/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: user, password: process.env.SEED_PASSWORD }),
  })).json()).token;
  return { Authorization: `Bearer ${tokens[user]}` };
};
async function call(method, path, body, user = 'owner') {
  const form = body instanceof FormData;
  const res = await fetch(base + path, {
    method, headers: { ...(!form && { 'Content-Type': 'application/json' }), ...(await auth(user)) },
    body: form ? body : body && JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
const ok = async (method, path, body) => {
  const res = await call(method, path, body);
  assert.strictEqual(res.status, 200, `${method} ${path}: ${JSON.stringify(res.body)}`);
  return res.body;
};

const CODES = ['daily-sales', 'monthly-sales', 'customer-wise-sales', 'product-wise-sales', 'gross-profit', 'wholesale-sales',
  'retail-sales', 'sales-by-invoice', 'invoice-profit', 'sales-by-range', 'sales-returns', 'container-wise-sales',
  'container-product-sales', 'current-stock', 'stock-valuation', 'low-stock', 'product-wise-stock', 'batch-wise-stock',
  'stock-received', 'stock-sold', 'stock-adjustments', 'damaged-stock', 'stock-movement', 'customer-balances', 'receivables',
  'overdue', 'customer-payment-history', 'payables', 'supplier-transactions', 'supplier-payment-history', 'profit-loss',
  'net-profit', 'expense-report', 'cash-book', 'bank-book', 'cash-flow', 'trial-balance', 'balance-sheet'];

const report = (code, query = '') => ok('GET', `/reports/${code}${query}`);
const amount = (r, label) => r.rows.find((x) => x.line === label).amount;
const close = (a, b, message) => assert.ok(Math.abs(a - b) < 0.005, `${message}: ${a} vs ${b}`);
const MEMO = 'Memo: non-operating / shipment payments (excluded from profit, paid from cash/bank)';
const run = `s4${Date.now().toString(36)}`;
const made = {};

test('a day of business moves the profit and loss as the Java test expects', async () => {
  const units = await ok('GET', '/units');
  const piece = units.find((u) => u.name === 'Piece').id;
  const product = await ok('POST', '/products', { sku: run, name: `Lamp ${run}`, baseUnitId: piece, minStock: 500 });
  const supplier = await ok('POST', '/suppliers', { name: `Maker ${run}`, openingBalance: 250 });
  const shipment = await ok('POST', '/shipments', {
    containerNo: `BOX-${run}`, supplierId: supplier.id, payableAmount: 5000,
    lines: [{ productId: product.id, unitId: piece, qty: 100, unitCost: 500 }],
  });
  const customer = await ok('POST', '/customers', { name: `Shop ${run}`, creditLimit: 100000, openingBalance: 1000 });
  const before = await report('profit-loss');
  const sale = await ok('POST', '/sales', {
    type: 'WHOLESALE', customerId: customer.id, paymentMethod: 'CASH', paidAmount: 2000,
    lines: [{ productId: product.id, qty: 10, rate: 650 }],
  });
  await ok('POST', '/sale-returns', { saleId: sale.id, lines: [{ saleLineId: sale.lines[0].id, qty: 2 }] });
  const bank = (await ok('GET', '/accounts')).find((a) => a.account.type === 'BANK').account.id;
  const categories = await ok('GET', '/expense-categories');
  const spend = (name, value, extra = {}) => ok('POST', '/expenses', {
    categoryId: categories.find((c) => c.name === name).id, amount: value, accountId: bank, method: 'BANK_TRANSFER', ...extra,
  });
  await spend('Electricity', 300);
  await spend('Customs duty', 40000, { shipmentId: shipment.id });
  await ok('POST', '/receipts', { customerId: customer.id, amount: 3000, accountId: bank, method: 'BANK_TRANSFER', reference: 'CHQ-1' });
  await ok('POST', '/supplier-payments', { supplierId: supplier.id, amount: 2000, method: 'CASH' });
  await ok('POST', '/party-adjustments', { partyType: 'SUPPLIER', partyId: supplier.id, amount: -500, reason: 'Rebate' });

  const after = await report('profit-loss');
  const moved = (label) => amount(after, label) - amount(before, label);
  close(moved('Total operating expenses'), -300, 'operating expenses');
  close(moved(MEMO), 40000, 'non-operating memo');
  close(moved('Net sales'), 5200, 'net sales');
  close(moved('Cost of goods sold'), -4000, 'cost of goods');
  close(moved('Net profit'), 1400, 'net profit'); // 5200 - 4000 - 300, plus the 500 rebate as other income
  Object.assign(made, { product, supplier, customer, shipment, sale });
});

test('every report runs, with numbers as numbers', async () => {
  const { customer, supplier, product } = made;
  const filters = [
    () => '', () => '?from=2000-01-01&to=2999-12-31&q=a', () => `?id=${product.id}&type=SALE`,
  ];
  const all = [...CODES.map((c) => [c, filters]), ['customer-ledger', [() => `?id=${customer.id}`]],
    ['supplier-ledger', [() => `?id=${supplier.id}`]]];
  for (const [code, queries] of all) {
    for (const query of queries) {
      const r = await report(code, query());
      assert.ok(r.columns.length, `${code} has columns`);
      assert.strictEqual(r.code, code);
      for (const column of r.columns.filter((c) => !['text', 'date'].includes(c.type))) {
        for (const row of r.rows) {
          assert.ok(row[column.key] == null || typeof row[column.key] === 'number', `${code}.${column.key}: ${row[column.key]}`);
        }
      }
      for (const [key, value] of Object.entries(r.totals)) assert.ok(Number.isFinite(value), `${code} total ${key}`);
    }
  }
});

test('reports, ledgers and dashboard agree with each other', async () => {
  const { customer, supplier, product, shipment, sale } = made;
  const trial = await report('trial-balance');
  close(trial.totals.debit, trial.totals.credit, 'trial balance');
  const sheet = await report('balance-sheet');
  close(sheet.totals.assets, sheet.totals.liabilities_equity, 'balance sheet');

  const statement = await report('customer-ledger', `?id=${customer.id}`);
  assert.ok(statement.rows.length > 3);
  const owes = (await ok('GET', '/customers')).find((r) => (r.customer ?? r).id === customer.id);
  close(statement.totals.balance, owes.balance, 'customer ledger');
  const supplierStatement = await report('supplier-ledger', `?id=${supplier.id}`);
  assert.ok(supplierStatement.rows.length > 1);
  close(supplierStatement.totals.balance, 2750, 'supplier ledger'); // 250 + 5000 - 2000 - 500
  const later = await report('supplier-ledger', `?id=${supplier.id}&from=2999-01-01`);
  assert.strictEqual(later.rows.length, 1);
  close(later.rows[0].balance, 2750, 'opening balance carried forward');

  const container = (await report('container-wise-sales')).rows.find((r) => r.container === shipment.containerNo);
  assert.deepStrictEqual([container.sales, container.returns, container.cost, container.profit, container.on_hand_value],
    [6500, 1300, 4000, 1200, 46000]);
  const stock = (await report('product-wise-stock')).rows.find((r) => r.sku === product.sku);
  assert.deepStrictEqual([stock.received, stock.sold, stock.returned, stock.available], [100, 10, 2, 92]);
  const invoice = (await report('sales-by-invoice', `?q=${sale.invoiceNo}`)).rows[0];
  assert.deepStrictEqual([invoice.total, invoice.returned, invoice.net_sales, invoice.profit], [6500, 1300, 5200, 1200]);

  const home = await ok('GET', '/dashboard');
  close(home.stockValue, (await report('stock-valuation')).totals.val, 'stock value');
  close(home.totalReceivables, (await report('customer-balances')).totals.balance, 'receivables');
  close(home.totalPayables, (await report('payables')).totals.balance, 'payables');
  // As in Java, cash flow leaves out account opening balances dated inside the period.
  const openings = (await ok('GET', '/accounts')).reduce((sum, a) => sum + Number(a.account.openingBalance ?? 0), 0);
  close(home.cashBalance + home.bankBalance, (await report('cash-flow', '?from=2000-01-01&to=2999-12-31')).totals.closing + openings, 'cash and bank');
  const today = home.salesTrend.at(-1);
  assert.strictEqual(home.salesTrend.length, 14);
  close(home.todaySales, today.sales, 'today in the trend');
  close(home.todaySales, amount(await report('profit-loss', `?from=${today.day}&to=${today.day}`), 'Net sales'), 'today');
  assert.ok(home.recent.length && home.recent[0].day && typeof home.recent[0].amount === 'number');
  assert.ok(home.lowStockCount >= home.lowStock.length && home.lowStock.length > 0);
});

test('search finds records and ignores one letter', async () => {
  const hits = await ok('GET', `/search?q=${run}`);
  for (const type of ['Product', 'Shipment', 'Customer', 'Supplier', 'Invoice']) {
    assert.ok(hits.some((h) => h.type === type), `${type} in ${JSON.stringify(hits)}`);
  }
  assert.deepStrictEqual(await ok('GET', '/search?q=a'), []);
});

test('attachments upload, download and delete', async () => {
  const bytes = Buffer.from('invoice scan \u0000\u00ff');
  const form = (content, name) => {
    const data = new FormData();
    data.append('file', new Blob([content], { type: 'application/pdf' }), name);
    return data;
  };
  const path = `/attachments?ownerType=shipment&ownerId=${made.shipment.id}`;
  const saved = await ok('POST', path, form(bytes, 'b\u00edll of lading.pdf'));
  assert.deepStrictEqual([saved.ownerType, saved.fileName, saved.size], ['SHIPMENT', 'b\u00edll of lading.pdf', bytes.length]);
  assert.deepStrictEqual((await ok('GET', path)).map((a) => a.id), [saved.id]);

  const download = await fetch(`${base}/attachments/${saved.id}/download`, { headers: await auth('owner') });
  assert.strictEqual(download.status, 200);
  assert.strictEqual(download.headers.get('content-type'), 'application/pdf');
  assert.match(download.headers.get('content-disposition'), /^attachment;/);
  assert.deepStrictEqual(Buffer.from(await download.arrayBuffer()), bytes);
  assert.strictEqual((await fetch(`${base}/attachments/${saved.id}/download`)).status, 401);

  assert.strictEqual((await call('POST', '/attachments?ownerType=CUSTOMER&ownerId=1', form(bytes, 'x.pdf'))).status, 400);
  assert.strictEqual((await call('POST', path, new FormData())).status, 400);
  assert.strictEqual((await call('POST', path, form(Buffer.alloc(15 * 1024 * 1024 + 1), 'big.bin'))).status, 413);

  assert.strictEqual((await call('DELETE', `/attachments/${saved.id}`, undefined, 'accountant')).status, 403);
  await ok('DELETE', `/attachments/${saved.id}`);
  assert.deepStrictEqual(await ok('GET', path), []);
  assert.strictEqual((await call('GET', `/attachments/${saved.id}/download`)).status, 404);
});

test('report permissions and bad requests match the Java version', async () => {
  const get = async (path, user) => (await call('GET', path, undefined, user)).status;
  assert.strictEqual(await get('/reports/daily-sales', 'sales'), 200);
  assert.strictEqual(await get('/reports/profit-loss', 'sales'), 403);
  assert.strictEqual(await get('/reports/supplier-ledger?id=1', 'sales'), 403);
  assert.strictEqual(await get('/reports/daily-sales', 'storekeeper'), 403);
  assert.strictEqual(await get('/reports/profit-loss', 'accountant'), 200);
  assert.strictEqual(await get('/dashboard', 'storekeeper'), 200);
  assert.strictEqual(await get('/reports/nothing'), 400);
  assert.strictEqual(await get('/reports/constructor'), 400);
  assert.strictEqual(await get('/reports/customer-ledger'), 400);
  assert.strictEqual(await get('/reports/daily-sales?from=yesterday'), 400);
});
