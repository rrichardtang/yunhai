const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const request = require('supertest');
const { asyncHandler } = require('./asyncHandler');
const { nominatimFetch } = require('./nominatim');

test('a rejected async handler reaches the error middleware instead of exiting the process', async () => {
  const app = express();
  app.get('/', asyncHandler(async () => { throw new Error('boom'); }));
  app.use((err, _req, res, _next) => res.status(500).json({ message: err.message }));
  const res = await request(app).get('/');
  assert.equal(res.status, 500);
  assert.equal(res.body.message, 'boom');
});

test('one failed geocode does not poison the queue for the next', async (t) => {
  let calls = 0;
  t.mock.method(global, 'fetch', async () => {
    calls += 1;
    if (calls === 1) throw new Error('network');
    return { ok: true };
  });
  await assert.rejects(nominatimFetch('a'), /network/);
  assert.deepEqual(await nominatimFetch('b'), { ok: true });
});
