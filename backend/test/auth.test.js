// Needs a running server. BASE_URL and SEED_PASSWORD come from the environment.
const test = require('node:test');
const assert = require('node:assert');

const base = process.env.BASE_URL ?? 'http://localhost:8080/api';
const login = (body) => fetch(`${base}/auth/login`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
});

test('login and me', async () => {
  const res = await login({ username: 'owner', password: process.env.SEED_PASSWORD });
  assert.strictEqual(res.status, 200);
  const { token, role } = await res.json();
  assert.strictEqual(role, 'OWNER');
  const me = await fetch(`${base}/auth/me`, { headers: { Authorization: `Bearer ${token}` } });
  assert.strictEqual((await me.json()).username, 'owner');
});

test('rejects bad input', async () => {
  assert.strictEqual((await login({ username: 'owner', password: 'wrong-password' })).status, 401);
  assert.strictEqual((await login({})).status, 400);
  assert.strictEqual((await fetch(`${base}/auth/me`)).status, 401);
  assert.strictEqual((await fetch(`${base}/auth/me`, { headers: { Authorization: 'Bearer junk' } })).status, 401);
});
