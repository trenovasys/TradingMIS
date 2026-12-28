// Needs a running server with the seeded users. BASE_URL and SEED_PASSWORD come from the environment.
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

const run = `pr${Date.now().toString(36)}`;
const unitId = async (name) => (await call('GET', '/units')).body.find((u) => u.name === name).id;
const row = async (id) => (await call('GET', '/products')).body.find((r) => r.product.id === id);

test('an unused product can change its unit and be deleted by the owner only', async () => {
  const piece = await unitId('Piece');
  const carton = await unitId('Carton');
  const input = { sku: `${run}-a`, name: 'Unused', baseUnitId: piece, units: [{ unitId: carton, factor: 10 }] };
  const { id } = (await call('POST', '/products', input)).body;
  assert.strictEqual((await row(id)).used, false);

  const changed = await call('PUT', `/products/${id}`, { ...input, baseUnitId: carton, units: [] });
  assert.strictEqual(changed.status, 200);
  assert.strictEqual(changed.body.baseUnit.id, carton);

  assert.strictEqual((await call('DELETE', `/products/${id}`, undefined, 'sales')).status, 403);
  assert.strictEqual((await call('DELETE', `/products/${id}`)).status, 204);
  assert.strictEqual(await row(id), undefined);
  assert.strictEqual((await call('DELETE', `/products/${id}`)).status, 404);
  assert.strictEqual((await call('POST', '/products', input)).status, 200, 'the code is free again');
});

test('a product with stock keeps its unit and cannot be deleted', async () => {
  const piece = await unitId('Piece');
  const carton = await unitId('Carton');
  const input = { sku: `${run}-b`, name: 'Used', baseUnitId: piece };
  const { id } = (await call('POST', '/products', input)).body;
  const supplier = (await call('POST', '/suppliers', { name: `Maker ${run}` })).body;
  const shipment = await call('POST', '/shipments', {
    containerNo: `BOX-${run}`, supplierId: supplier.id, lines: [{ productId: id, unitId: piece, qty: 5, unitCost: 10 }],
  });
  assert.strictEqual(shipment.status, 200);
  assert.strictEqual((await row(id)).used, true);

  assert.strictEqual((await call('PUT', `/products/${id}`, { ...input, baseUnitId: carton })).status, 409);
  assert.strictEqual((await call('DELETE', `/products/${id}`)).status, 409);
  assert.strictEqual((await call('PUT', `/products/${id}`, { ...input, name: 'Renamed' })).status, 200);
  assert.strictEqual((await row(id)).onHand, 5);
});
