const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const request = require('supertest');

const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
process.env.CLERK_JWT_KEY = publicKey.export({ type: 'spki', format: 'pem' });
process.env.CLERK_PUBLISHABLE_KEY = `pk_live_${Buffer.from('clerk.example.test$').toString('base64')}`;
process.env.CLERK_SECRET_KEY = 'sk_live_not-a-real-key';
const app = require('./server');

// A redirect would do harm here: browsers repeat a PUT at the new address, whose 404 reads as "no such trip".
test('a request that is not signed in is refused, never redirected', async () => {
  for (const [method, path] of [['get', '/api/itineraries'], ['put', '/api/itinerary/it_1'], ['post', '/api/itinerary'], ['delete', '/api/itinerary/it_1']]) {
    const res = await request(app)[method](path).send({});
    assert.equal(res.status, 401, `${method} ${path}`);
    assert.deepEqual(res.body, { error: 'not_signed_in' });
  }
});

function sessionToken({ key = privateKey, expiresIn = 60 } = {}) {
  const now = Math.floor(Date.now() / 1000);
  const encode = (part) => Buffer.from(JSON.stringify(part)).toString('base64url');
  const body = [
    { alg: 'RS256', typ: 'JWT', kid: 'ins_test' },
    { sub: 'user_test', sid: 'sess_test', iss: 'https://clerk.example.test', iat: now - 120, nbf: now - 120, exp: now + expiresIn }
  ].map(encode).join('.');
  return `${body}.${crypto.sign('RSA-SHA256', Buffer.from(body), key).toString('base64url')}`;
}
const asUser = (token) => request(app).get('/api/auth/entitlement').set('Authorization', `Bearer ${token}`);

test('a page opened while signed out goes to the start page', async () => {
  const browserAccept = 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8';
  for (const path of ['/api/calendar/google/oauth/callback', '/api/itinerary/it_1/calendar.ics', '/debug']) {
    const res = await request(app).get(path).set('Accept', browserAccept);
    assert.equal(res.status, 302, path);
    assert.equal(res.headers.location, '/');
  }
});

test('a genuine session gets in', async () => {
  const res = await asUser(sessionToken());
  assert.equal(res.status, 200);
  assert.equal(res.body.userId, 'user_test');
});

test('a forged, expired or malformed session does not', async () => {
  const forger = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;
  for (const [name, token] of [['forged', sessionToken({ key: forger })], ['expired', sessionToken({ expiresIn: -60 })], ['malformed', 'garbage']]) {
    const res = await asUser(token);
    assert.ok(res.status >= 400, `${name} got ${res.status}`);
    assert.equal(res.body.userId, undefined);
  }
});

test('public trips and status stay open', async () => {
  assert.equal((await request(app).get('/api/public/itinerary/none')).status, 404);
  assert.equal((await request(app).get('/api/status')).status, 200);
});
