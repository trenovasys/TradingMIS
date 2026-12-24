// Smart suggestions: defaults taken from earlier entries. Needs a running server on a test database.
const test = require('node:test');
const assert = require('node:assert');

const base = process.env.BASE_URL ?? 'http://localhost:8080/api';
const tokens = {};
async function call(method, path, body, user = 'owner') {
  tokens[user] ??= (await (await fetch(`${base}/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: user, password: process.env.SEED_PASSWORD }),
  })).json()).token;
  const res = await fetch(base + path, {
    method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokens[user]}` },
    body: body && JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
const ok = async (method, path, body) => {
  const res = await call(method, path, body);
  assert.strictEqual(res.status, 200, `${method} ${path}: ${JSON.stringify(res.body)}`);
  return res.body;
};

test('defaults follow the last entry for that customer, supplier and category', async () => {
  const run = `sg${Date.now().toString(36)}`;
  const piece = (await ok('GET', '/units')).find((u) => u.name === 'Piece').id;
  const product = await ok('POST', '/products', { sku: run, name: `Fan ${run}`, baseUnitId: piece });
  const supplier = await ok('POST', '/suppliers', { name: `Maker ${run}` });
  const customer = await ok('POST', '/customers', { name: `Shop ${run}` });
  const other = await ok('POST', '/customers', { name: `Other ${run}` });
  const bank = (await ok('GET', '/accounts')).find((a) => a.account.type === 'BANK').account.id;

  const empty = await ok('GET', `/suggestions/sale?customerId=${customer.id}&type=WHOLESALE`);
  assert.deepStrictEqual(empty, { method: null, accountId: null, prices: [] });

  const shipment = await ok('POST', '/shipments', {
    containerNo: `BOX-${run}`, supplierId: supplier.id, payableAmount: 1000,
    lines: [{ productId: product.id, unitId: piece, qty: 100, unitCost: 40 }],
  });
  const receiving = await ok('GET', `/suggestions/receiving?supplierId=${supplier.id}`);
  assert.strictEqual(receiving.warehouseId, shipment.warehouse.id);
  assert.deepStrictEqual(receiving.costs.map((c) => [c.productId, c.baseCost]), [[product.id, 40]]);

  const sell = (rate, paymentMethod, paidAmount, accountId) => ok('POST', '/sales', {
    type: 'WHOLESALE', customerId: customer.id, paymentMethod, paidAmount, accountId, lines: [{ productId: product.id, qty: 1, rate }],
  });
  await sell(60, 'BANK_TRANSFER', 60, bank);
  await sell(55, 'CREDIT', 0, null);
  const sale = await ok('GET', `/suggestions/sale?customerId=${customer.id}&type=WHOLESALE`);
  assert.deepStrictEqual(sale.prices.map((p) => [p.productId, p.baseRate]), [[product.id, 55]], 'the newest price wins');
  assert.deepStrictEqual([sale.method, sale.accountId], ['BANK_TRANSFER', bank], 'a credit sale does not change how they pay');
  assert.deepStrictEqual((await ok('GET', `/suggestions/sale?customerId=${customer.id}&type=RETAIL`)).prices, []);
  assert.deepStrictEqual((await ok('GET', `/suggestions/sale?customerId=${other.id}&type=WHOLESALE`)).prices, []);

  await ok('POST', '/receipts', { customerId: customer.id, amount: 10, method: 'CHEQUE', accountId: bank });
  assert.deepStrictEqual(await ok('GET', `/suggestions/receipt?customerId=${customer.id}`), { method: 'CHEQUE', accountId: bank });
  await ok('POST', '/supplier-payments', { supplierId: supplier.id, amount: 10, method: 'ONLINE', accountId: bank });
  assert.deepStrictEqual(await ok('GET', `/suggestions/supplier-payment?supplierId=${supplier.id}`), { method: 'ONLINE', accountId: bank });
  const category = await ok('POST', '/expense-categories', { name: `Fuel ${run}`, nature: 'OPERATING' });
  await ok('POST', '/expenses', { nature: 'OPERATING', categoryId: category.id, amount: 5, method: 'CASH' });
  const expense = await ok('GET', `/suggestions/expense?categoryId=${category.id}`);
  assert.strictEqual(expense.method, 'CASH');
  assert.ok(expense.accountId, 'the cash account used last time');
});

test('a role only gets suggestions for screens it can see', async () => {
  for (const path of ['/suggestions/sale?customerId=1', '/suggestions/receipt?customerId=1', '/suggestions/expense?categoryId=1']) {
    assert.strictEqual((await call('GET', path, undefined, 'storekeeper')).status, 403, path);
  }
  assert.strictEqual((await call('GET', '/suggestions/receiving?supplierId=1', undefined, 'sales')).status, 403);
  assert.strictEqual((await fetch(`${base}/suggestions/sale?customerId=1`)).status, 401);
});
