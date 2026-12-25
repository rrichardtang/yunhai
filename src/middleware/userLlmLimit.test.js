const test = require('node:test');
const assert = require('node:assert/strict');
const { limitLlmPerUser, MAX_LLM_REQUESTS_PER_USER } = require('./userLlmLimit');

const settle = () => new Promise((resolve) => setImmediate(resolve));

// Each started request stays open until its entry in `finish` is called.
function harness() {
  const started = [];
  const finish = {};
  const handler = limitLlmPerUser((req) => {
    started.push(req.name);
    return new Promise((resolve, reject) => { finish[req.name] = { resolve, reject }; });
  });
  const send = (userId, name, res = {}) => handler({ name, auth: () => ({ userId }) }, res);
  return { started, finish, send };
}

test('a user\'s extra requests wait for one of their own to finish, and nobody else waits', async () => {
  const { started, finish, send } = harness();
  const names = Array.from({ length: MAX_LLM_REQUESTS_PER_USER + 2 }, (_, i) => `a${i}`);
  names.forEach((name) => send('limit-a', name));
  send('limit-b', 'b0');
  await settle();
  assert.deepEqual(started, [...names.slice(0, MAX_LLM_REQUESTS_PER_USER), 'b0']);

  finish.a1.resolve();
  await settle();
  assert.equal(started.at(-1), names[MAX_LLM_REQUESTS_PER_USER]);
  assert.ok(!started.includes(names.at(-1)));
});

test('a failed request frees its slot, and a request whose client left is not run', async () => {
  const { started, finish, send } = harness();
  const failing = send('limit-c', 'c0');
  for (let i = 1; i < MAX_LLM_REQUESTS_PER_USER; i += 1) send('limit-c', `c${i}`);
  const gone = send('limit-c', 'gone', { destroyed: true });
  send('limit-c', 'next');
  await settle();

  finish.c0.reject(new Error('model down'));
  await assert.rejects(failing, /model down/);
  await gone;
  await settle();
  assert.ok(!started.includes('gone'));
  assert.equal(started.at(-1), 'next');
});
