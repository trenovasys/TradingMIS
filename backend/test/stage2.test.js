// Needs a running server on an empty test database. BASE_URL and SEED_PASSWORD come from the environment.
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
  return { status: res.status, body: await res.json() };
}

const run = Date.now().toString(36);

test('receive the same product at two costs', async () => {
  const units = (await call('GET', '/units')).body;
  const piece = units.find((u) => u.name === 'Piece').id;
  const carton = units.find((u) => u.name === 'Carton').id;

  const product = await call('POST', '/products', {
    sku: `PA-${run}`, name: 'Product A', baseUnitId: piece, sellingPrice: 650, minStock: 5,
    units: [{ unitId: carton, factor: 200 }],
  });
  assert.strictEqual(product.status, 200);
  const edited = await call('PUT', `/products/${product.body.id}`, {
    sku: `PA-${run}`, name: 'Product A2', baseUnitId: piece, units: [{ unitId: carton, factor: 200 }],
  });
  assert.strictEqual(edited.status, 200);
  assert.strictEqual(edited.body.units.length, 1);

  const supplier = await call('POST', '/suppliers', { name: 'Shenzhen Traders', openingBalance: 100 });
  assert.strictEqual(supplier.status, 200);
  const supplierId = supplier.body.id;

  const first = await call('POST', '/shipments', {
    containerNo: `C1-${run}`, supplierId, payableAmount: 5000,
    lines: [{ productId: product.body.id, unitId: piece, qty: 10, unitCost: 500 }],
  });
  assert.strictEqual(first.status, 200);
  assert.strictEqual(first.body.totalCost, 5000);
  const second = await call('POST', '/shipments', {
    containerNo: `C2-${run}`, supplierId,
    lines: [{ productId: product.body.id, unitId: carton, qty: 1, unitCost: 110000 }],
  });
  assert.strictEqual(second.body.batches[0].unitCost, 550);
  assert.strictEqual(second.body.batches[0].receivedQty, 200);

  const row = (await call('GET', '/products')).body.find((r) => r.product.id === product.body.id);
  assert.deepStrictEqual([row.onHand, row.stockValue, row.lastCost, row.lowStock], [210, 115000, 550, false]);
  const batches = (await call('GET', `/products/${product.body.id}/batches`)).body;
  assert.deepStrictEqual(batches.map((b) => b.available), [10, 200]);
  const owed = (await call('GET', '/suppliers')).body.find((r) => r.supplier.id === supplierId);
  assert.strictEqual(owed.balance, 5100);
  const detail = (await call('GET', `/shipments/${first.body.id}`)).body;
  assert.strictEqual(detail.batches[0].onHand, 10);
});

test('a rejected shipment saves nothing', async () => {
  const before = (await call('GET', '/shipments')).body.length;
  const supplierId = (await call('GET', '/suppliers')).body[0].supplier.id;
  const productId = (await call('GET', '/products')).body[0].product.id;
  const res = await call('POST', '/shipments', {
    containerNo: `C3-${run}`, supplierId, payableAmount: 999999,
    lines: [{ productId, qty: 1, unitCost: 1 }],
  });
  assert.strictEqual(res.status, 400);
  assert.match(res.body.message, /Payable to supplier/);
  assert.strictEqual((await call('GET', '/shipments')).body.length, before);
});

test('roles match the Java version', async () => {
  assert.strictEqual((await call('GET', '/shipments', undefined, 'sales')).status, 403);
  assert.strictEqual((await call('POST', '/suppliers', { name: 'X' }, 'storekeeper')).status, 403);
  assert.strictEqual((await call('GET', '/customers', undefined, 'sales')).status, 200);
  assert.strictEqual((await call('GET', '/customers', undefined, 'storekeeper')).status, 403);
});
