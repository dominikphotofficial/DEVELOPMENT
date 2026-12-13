import test from 'node:test';
import assert from 'node:assert/strict';
import { createHandler } from '../handler.js';
import { CONSENT_VERSION } from '../shared/schema.js';

const ORIGIN = 'https://dev.dominikphotofficial.lt';

function fakeDb() {
  const store = new Map();
  const ref = (path) => ({ path });
  return {
    store,
    collection: (name) => ({ doc: (id) => ref(`${name}/${id}`) }),
    runTransaction: (fn) => fn({
      get: async (r) => ({ exists: store.has(r.path), data: () => store.get(r.path) }),
      set: (r, value) => store.set(r.path, value),
    }),
  };
}

const valid = (extra = {}) => ({
  requestId: 'req-0000000000000001', consentVersion: CONSENT_VERSION, elapsedMs: 9000, website: '',
  name: 'Test Person', email: 'Test@Example.com', language: 'lt', title: 'My site',
  category: 'portfolio', description: 'A portfolio for my photographs and short films.',
  consent: true, answers: { work: 'Photos', hacked: 'x' }, ...extra,
});

async function call(handler, body, { method = 'POST', origin = ORIGIN, ip = '203.0.113.5' } = {}) {
  const headers = { origin, 'x-forwarded-for': `10.0.0.1, ${ip}` };
  const res = { code: 0, body: null, set() {}, status(c) { this.code = c; return this; }, json(b) { this.body = b; } };
  await handler({ method, body, rawBody: Buffer.from(JSON.stringify(body)), get: (h) => headers[h], is: () => true }, res);
  return res;
}

const setup = () => {
  const db = fakeDb();
  const handler = createHandler({ db, salt: () => 'salt', allowedOrigins: [ORIGIN], mailCollection: 'mail', notifyTo: 'dev@dominikphotofficial.lt' });
  return { db, handler, keys: (p) => [...db.store.keys()].filter((k) => k.startsWith(p)) };
};

test('stores a valid submission and queues two emails', async () => {
  const { db, handler, keys } = setup();
  const res = await call(handler, valid());
  assert.equal(res.code, 200);
  assert.match(res.body.reference, /^AID-[0-9A-F]{8}$/);
  const saved = db.store.get('submissions/req-0000000000000001');
  assert.equal(saved.email, 'test@example.com');
  assert.deepEqual(saved.answers, { work: 'Photos' });
  assert.equal(keys('mail/').length, 2);
  const sender = db.store.get('mail/req-0000000000000001-sender');
  assert.ok(!sender.message.text.includes('My site'), 'confirmation must not echo input');
  assert.ok(![...db.store.values()].some((v) => JSON.stringify(v).includes('203.0.113.5')), 'raw IP stored');
});

test('a retry returns the same reference without duplicating', async () => {
  const { handler, keys } = setup();
  const first = await call(handler, valid());
  const second = await call(handler, valid());
  assert.equal(second.body.reference, first.body.reference);
  assert.equal(keys('submissions/').length, 1);
});

test('rejects bad requests without writing', async () => {
  const { db, handler } = setup();
  const cases = [
    [valid(), { method: 'GET' }, 405],
    [valid(), { origin: 'https://evil.example' }, 403],
    [valid({ website: 'spam' }), {}, 400],
    [valid({ elapsedMs: 100 }), {}, 400],
    [valid({ consent: false }), {}, 400],
    [valid({ email: 'nope' }), {}, 400],
    [valid({ category: 'shop' }), {}, 400],
    [valid({ description: 'short' }), {}, 400],
    [valid({ description: 'x'.repeat(4001) }), {}, 400],
    [valid({ requestId: '../etc' }), {}, 400],
    [valid({ name: { a: 1 } }), {}, 400],
  ];
  for (const [body, options, status] of cases) assert.equal((await call(handler, body, options)).code, status, JSON.stringify(body).slice(0, 120));
  assert.equal(db.store.size, 0);
});

test('limits repeat submissions per email', async () => {
  const { handler } = setup();
  const codes = [];
  for (let i = 1; i <= 4; i += 1) codes.push((await call(handler, valid({ requestId: `req-000000000000010${i}` }), { ip: `198.51.100.${i}` })).code);
  assert.deepEqual(codes, [200, 200, 200, 429]);
});

test('limits repeat submissions per address', async () => {
  const { handler } = setup();
  const codes = [];
  for (let i = 1; i <= 6; i += 1) codes.push((await call(handler, valid({ requestId: `req-000000000000020${i}`, email: `p${i}@example.com` }))).code);
  assert.deepEqual(codes, [200, 200, 200, 200, 200, 429]);
});
