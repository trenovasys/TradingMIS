// The Java BusinessFlowIntegrationTest (without reports), with the same expected figures.
// Needs a running server on a test database. BASE_URL and SEED_PASSWORD come from the environment.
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

const run = `s3${Date.now().toString(36)}`;
const bankBalance = async () => (await ok('GET', '/accounts')).find((a) => a.account.type === 'BANK').balance;

async function setup(tag) {
  const units = await ok('GET', '/units');
  const piece = units.find((u) => u.name === 'Piece').id;
  const carton = units.find((u) => u.name === 'Carton').id;
  const product = await ok('POST', '/products', {
    sku: `${tag}-${run}`, name: 'Product A', baseUnitId: piece, sellingPrice: 650, wholesalePrice: 640, retailPrice: 650,
    minStock: 5, units: [{ unitId: carton, factor: 200 }],
  });
  const supplier = await ok('POST', '/suppliers', { name: 'Shenzhen Traders' });
  const receive = (no, unitId, qty, unitCost, payableAmount = 0) => ok('POST', '/shipments', {
    containerNo: `${tag}${no}-${run}`, supplierId: supplier.id, payableAmount,
    lines: [{ productId: product.id, unitId, qty, unitCost }],
  });
  return { piece, carton, product, supplier, receive };
}
const onHand = async (id) => (await ok('GET', '/products')).find((r) => r.product.id === id).onHand;
const customerBalance = async (id) => (await ok('GET', '/customers')).find((r) => r.customer.id === id).balance;

test('receive, sell, damage, spend, return, collect', async () => {
  const { piece, carton, product, supplier, receive } = await setup('F');
  const s1 = await receive(1, piece, 10, 500, 5000);
  await receive(2, carton, 1, 110000);

  const customer = await ok('POST', '/customers', {
    name: 'Al-Noor Stores', type: 'WHOLESALE', creditLimit: 20000, openingBalance: 1000,
  });
  const sale = await ok('POST', '/sales', {
    type: 'WHOLESALE', customerId: customer.id, paymentMethod: 'CASH', paidAmount: 2000,
    lines: [{ productId: product.id, unitId: piece, qty: 15, rate: 650, discount: 150, taxPct: 0 }],
  });
  assert.strictEqual(sale.lines.length, 2);
  assert.deepStrictEqual([sale.total, sale.cogsTotal, sale.profit, sale.outstanding], [9600, 7750, 1850, 7600]);
  assert.strictEqual(await customerBalance(customer.id), 8600);

  const tooMuch = await call('POST', '/sales', {
    customerId: customer.id, lines: [{ productId: product.id, qty: 100, rate: 650 }],
  });
  assert.strictEqual(tooMuch.status, 409);
  assert.match(tooMuch.body.message, /Credit limit/);
  const noStock = await call('POST', '/sales', { paymentMethod: 'CASH', lines: [{ productId: product.id, qty: 300 }] });
  assert.match(noStock.body.message, /Insufficient stock/);
  // Two lines that only together exceed the 195 pieces left.
  const split = await call('POST', '/sales', { lines: [{ productId: product.id, qty: 100 }, { productId: product.id, qty: 100 }] });
  assert.match(split.body.message, /Insufficient stock/);

  const retail = await ok('POST', '/sales', { paymentMethod: 'CASH', lines: [{ productId: product.id, qty: 2 }] });
  assert.deepStrictEqual([retail.total, retail.paidAmount], [1300, 1300]);

  const batch2 = sale.lines[1].batch.id;
  await ok('POST', '/stock-adjustments', { batchId: batch2, type: 'DAMAGED', qty: 3, reason: 'Water damage' });
  assert.strictEqual(await onHand(product.id), 190);

  const bankBefore = await bankBalance();
  const categories = await ok('GET', '/expense-categories');
  const bank = (await ok('GET', '/accounts')).find((a) => a.account.type === 'BANK').account.id;
  const spend = (name, amount, extra = {}) => ok('POST', '/expenses', {
    categoryId: categories.find((c) => c.name === name).id, amount, accountId: bank, method: 'BANK_TRANSFER', ...extra,
  });
  await spend('Electricity', 300);
  const duty = await spend('Customs duty', 40000, { shipmentId: s1.id });
  assert.strictEqual(await bankBalance(), bankBefore - 40300);
  assert.strictEqual((await ok('GET', `/shipments/${s1.id}`)).payments[0].expenseNo, duty.expenseNo);

  const ret = await ok('POST', '/sale-returns', {
    saleId: sale.id, notes: 'Faulty', lines: [{ saleLineId: sale.lines[1].id, qty: 2 }],
  });
  assert.strictEqual(ret.total, 1280);
  const stock = (await ok('GET', `/products/${product.id}/batches`)).find((b) => b.batchId === batch2);
  assert.strictEqual(stock.available, 192);
  const again = await call('POST', '/sale-returns', { saleId: sale.id, lines: [{ saleLineId: sale.lines[1].id, qty: 4 }] });
  assert.match(again.body.message, /left to return/);

  await ok('POST', '/receipts', { customerId: customer.id, amount: 3000, accountId: bank, method: 'BANK_TRANSFER' });
  assert.strictEqual(await customerBalance(customer.id), 4320);
  assert.strictEqual((await ok('GET', `/sales/${sale.id}`)).paidAmount, 5000);
  assert.strictEqual((await ok('GET', `/sales?customerId=${customer.id}&q=al-noor`)).length, 1);
  assert.strictEqual((await ok('GET', `/sales/${sale.id}/returns`)).length, 1);
  assert.ok((await ok('GET', '/sale-returns')).length >= 1);

  await ok('POST', '/supplier-payments', { supplierId: supplier.id, amount: 2000, method: 'CASH' });
  await ok('POST', '/party-adjustments', { partyType: 'SUPPLIER', partyId: supplier.id, amount: -500, reason: 'Rebate' });
  const owed = (await ok('GET', '/suppliers')).find((r) => r.supplier.id === supplier.id).balance;
  assert.strictEqual(owed, 2500);
  assert.strictEqual((await ok('GET', `/party-adjustments?type=SUPPLIER&id=${supplier.id}`)).length, 1);
  for (const path of ['/receipts', '/supplier-payments', '/expenses', '/vouchers', '/settings']) await ok('GET', path);
});

test('vouchers, accounts and deletions', async () => {
  const before = await bankBalance();
  const account = await ok('POST', '/accounts', { name: `Till ${run}`, type: 'CASH', openingBalance: 100 });
  const bank = (await ok('GET', '/accounts')).find((a) => a.account.type === 'BANK').account.id;
  const transfer = await ok('POST', '/vouchers', { kind: 'TRANSFER', accountId: bank, toAccountId: account.id, amount: 50 });
  assert.strictEqual(await bankBalance(), before - 50);
  assert.strictEqual((await call('DELETE', `/vouchers/${transfer.id}`, undefined, 'accountant')).status, 403);
  await ok('DELETE', `/vouchers/${transfer.id}`);
  assert.strictEqual(await bankBalance(), before);
});

test('two sales at once cannot both take the last stock', async () => {
  const { product, piece, receive } = await setup('C');
  await receive(1, piece, 5, 100);
  const sell = () => call('POST', '/sales', { paymentMethod: 'CASH', lines: [{ productId: product.id, qty: 4 }] });
  const results = await Promise.all([sell(), sell(), sell()]);
  assert.deepStrictEqual(results.map((r) => r.status).sort(), [200, 409, 409]);
  assert.strictEqual(await onHand(product.id), 1);
});

test('two sales at once cannot both pass the credit limit', async () => {
  const { product, piece, receive } = await setup('L');
  await receive(1, piece, 50, 100);
  const customer = await ok('POST', '/customers', { name: `Limit ${run}`, creditLimit: 1000 });
  const sell = () => call('POST', '/sales', { customerId: customer.id, lines: [{ productId: product.id, qty: 1, rate: 800 }] });
  assert.deepStrictEqual((await Promise.all([sell(), sell()])).map((r) => r.status).sort(), [200, 409]);
  assert.strictEqual(await customerBalance(customer.id), 800);
});

test('roles match the Java version', async () => {
  assert.strictEqual((await call('POST', '/sales', {}, 'storekeeper')).status, 403);
  assert.strictEqual((await call('POST', '/receipts', {}, 'sales')).status, 403);
  assert.strictEqual((await call('GET', '/expenses', undefined, 'sales')).status, 403);
  assert.strictEqual((await call('GET', '/accounts', undefined, 'sales')).status, 200);
  assert.strictEqual((await call('PUT', '/settings', {}, 'accountant')).status, 403);
});
