// Cancelling and correcting invoices. Needs a running server on a test database.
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

const run = `cr${Date.now().toString(36)}`;
let product, customer;

/** Everything a sale moves: stock, the customer's balance, and every account head and cash account. */
async function books() {
  const trial = await ok('GET', '/reports/trial-balance');
  return {
    stock: (await ok('GET', `/products/${product.id}/batches`)).reduce((s, b) => s + b.available, 0),
    owed: (await ok('GET', '/customers')).find((c) => c.customer.id === customer.id).balance,
    accounts: (await ok('GET', '/accounts')).map((a) => [a.account.id, a.balance]),
    trial: trial.rows.map((r) => Object.values(r).join('|')).sort(),
  };
}
const sale = (qty, rate, paidAmount, extra) => ({
  type: 'WHOLESALE', customerId: customer.id, paymentMethod: paidAmount ? 'CASH' : 'CREDIT', paidAmount,
  lines: [{ productId: product.id, qty, rate }], ...extra,
});

test('cancelling an invoice puts stock, balance and accounts back exactly', async () => {
  const piece = (await ok('GET', '/units')).find((u) => u.name === 'Piece').id;
  product = await ok('POST', '/products', { sku: run, name: `Kettle ${run}`, baseUnitId: piece });
  const supplier = await ok('POST', '/suppliers', { name: `Maker ${run}` });
  await ok('POST', '/shipments', {
    containerNo: `BOX-${run}`, supplierId: supplier.id, lines: [{ productId: product.id, unitId: piece, qty: 10, unitCost: 40 }],
  });
  customer = await ok('POST', '/customers', { name: `Shop ${run}` });

  const before = await books();
  const made = await ok('POST', '/sales', sale(10, 60, 100));
  assert.notDeepStrictEqual(await books(), before);
  assert.strictEqual((await call('POST', `/sales/${made.id}/cancel`, {})).status, 400, 'a reason is required');
  assert.strictEqual((await call('POST', `/sales/${made.id}/cancel`, { reason: 'x' }, 'sales')).status, 403);
  await ok('POST', `/sales/${made.id}/cancel`, { reason: 'Entered twice' });
  assert.deepStrictEqual(await books(), before);
  assert.strictEqual((await call('GET', `/sales/${made.id}`)).status, 404);
  const logged = (await ok('GET', '/sale-cancellations'))[0];
  assert.deepStrictEqual([logged.invoiceNo, logged.total, logged.reason, logged.replacedBy], [made.invoiceNo, 600, 'Entered twice', null]);
});

test('correcting replaces the invoice, or changes nothing if the new one is refused', async () => {
  const before = await books();
  const wrong = await ok('POST', '/sales', sale(10, 60, 0));
  // The invoice holds all the stock, yet it can be chosen again while correcting.
  assert.deepStrictEqual(await ok('GET', `/products/${product.id}/batches`), []);
  assert.strictEqual((await ok('GET', `/products/${product.id}/batches?excludeSale=${wrong.id}`))[0].available, 10);
  await ok('POST', '/receipts', { customerId: customer.id, amount: 250, method: 'CASH' });

  const held = await books();
  const refused = await call('POST', `/sales/${wrong.id}/correct`, { ...sale(11, 60, 0), reason: 'Too many' });
  assert.strictEqual(refused.status, 409, JSON.stringify(refused.body));
  assert.deepStrictEqual(await books(), held, 'a refused correction leaves the old invoice alone');
  assert.strictEqual((await ok('GET', `/sales/${wrong.id}`)).paidAmount, 250);

  const right = await ok('POST', `/sales/${wrong.id}/correct`, { ...sale(4, 60, 0), reason: 'Wrong quantity' });
  assert.notStrictEqual(right.invoiceNo, wrong.invoiceNo);
  assert.deepStrictEqual([right.total, right.paidAmount, right.outstanding], [240, 240, 0], 'the later payment moves across');
  const after = await books();
  assert.strictEqual(after.stock, before.stock - 4);
  assert.strictEqual(after.owed, before.owed + 240 - 250);
  assert.strictEqual((await ok('GET', '/sale-cancellations'))[0].replacedBy, right.invoiceNo);
});

test('an invoice with returns cannot be cancelled', async () => {
  const made = await ok('POST', '/sales', sale(2, 60, 0));
  await ok('POST', '/sale-returns', { saleId: made.id, lines: [{ saleLineId: made.lines[0].id, qty: 1 }] });
  const res = await call('POST', `/sales/${made.id}/cancel`, { reason: 'x' });
  assert.strictEqual(res.status, 409);
  assert.match(res.body.message, /has returns/);
});
