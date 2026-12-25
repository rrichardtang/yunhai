const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, '..', 'data');
const STORES = ['google-calendar-tokens.json', 'calendar-sync-state.json'].map((f) => path.join(DATA_DIR, f));
const {
  buildCalendarItems, setUserGoogleToken, getUserGoogleToken, getValidAccessToken, getSyncedEvents, syncItems, detectConflicts
} = require('./calendarSync');

const USER = `test-calendar-${process.pid}`;
const TRIP = 'it_test';
const HOUR = 3600 * 1000;
const realFetch = global.fetch;
const reply = (status, body) => ({ ok: status < 400, status, text: async () => (body ? JSON.stringify(body) : ''), json: async () => body });

function trip(overrides = {}) {
  return {
    id: TRIP,
    cities: [{ name: 'Tokyo', latitude: 35.68, longitude: 139.76 }],
    days: [{ id: 'd1', city: 'Tokyo', date: '2026-05-01' }],
    activities: [{ id: 'a1', name: 'Temple', timing: { duration_minutes: 90 } }],
    reviewed: { a1: { approved: true } },
    placements: { a1: { dayId: 'd1', time: '10:00' } },
    ...overrides
  };
}

function fakeCalendar() {
  const events = new Map();
  let nextId = 1;
  global.fetch = async (url, { method, body }) => {
    const id = url.match(/events\/([^?]+)/)?.[1];
    if (method === 'POST') {
      const event = { ...JSON.parse(body), id: `e${nextId++}` };
      events.set(event.id, event);
      return reply(200, event);
    }
    if (method === 'GET') return reply(200, { items: [...events.values()] });
    if (!events.has(id)) return reply(404, { error: { message: 'Not Found' } });
    if (method === 'DELETE') { events.delete(id); return reply(204); }
    events.set(id, { ...events.get(id), ...JSON.parse(body) });
    return reply(200, events.get(id));
  };
  return events;
}

const originals = STORES.map((file) => (fs.existsSync(file) ? fs.readFileSync(file) : null));
test.beforeEach(() => setUserGoogleToken(USER, { accessToken: 'live', refreshToken: 'r1', expiryDate: Date.now() + HOUR }));
test.afterEach(() => { global.fetch = realFetch; });
test.after(() => STORES.forEach((file, i) => (originals[i] ? fs.writeFileSync(file, originals[i]) : fs.rmSync(file, { force: true }))));

test('events use the city timezone, including across daylight saving', () => {
  const [tokyo] = buildCalendarItems(trip());
  assert.equal(tokyo.start.toISOString(), '2026-05-01T01:00:00.000Z');
  assert.equal(tokyo.end.toISOString(), '2026-05-01T02:30:00.000Z');

  const paris = (date) => buildCalendarItems(trip({
    cities: [{ name: 'Paris', latitude: 48.85, longitude: 2.35 }],
    days: [{ id: 'd1', city: 'Paris', date }]
  }))[0].start.toISOString();
  assert.equal(paris('2026-03-28'), '2026-03-28T09:00:00.000Z');
  assert.equal(paris('2026-03-29'), '2026-03-29T08:00:00.000Z');
});

test('trips saved with activities nested in days still export', () => {
  const [item] = buildCalendarItems(trip({ placements: {}, days: [{ city: 'Tokyo', date: '2026-05-01', activities: [{ id: 'a1', name: 'Temple', time: '10:00' }] }] }));
  assert.equal(item.start.toISOString(), '2026-05-01T01:00:00.000Z');
});

test('an edited activity updates its event; a removed one is deleted; a missing one is recreated', async () => {
  const events = fakeCalendar();
  const sync = (t) => syncItems({ userId: USER, itineraryId: TRIP, items: buildCalendarItems(t) });

  assert.deepEqual(await sync(trip()), { created: 1, updated: 0, removed: 0 });
  assert.deepEqual(await sync(trip({ placements: { a1: { dayId: 'd1', time: '14:00' } } })), { created: 0, updated: 1, removed: 0 });
  assert.deepEqual([...events.values()].map((e) => e.start.dateTime), ['2026-05-01T05:00:00.000Z']);

  events.clear();
  assert.deepEqual(await sync(trip()), { created: 1, updated: 0, removed: 0 });
  assert.deepEqual(await sync(trip({ reviewed: {} })), { created: 0, updated: 0, removed: 1 });
  assert.equal(events.size, 0);
  assert.deepEqual(getSyncedEvents(USER, TRIP), {});
});

test('conflict check ignores events this trip created', async () => {
  const events = fakeCalendar();
  const items = buildCalendarItems(trip());
  await syncItems({ userId: USER, itineraryId: TRIP, items });
  assert.equal((await detectConflicts({ userId: USER, items, ownEventIds: new Set(events.keys()) })).length, 0);
  assert.equal((await detectConflicts({ userId: USER, items })).length, 1);
});

test('an expired token is refreshed and keeps its refresh token', async () => {
  setUserGoogleToken(USER, { accessToken: 'old', refreshToken: 'r1', expiryDate: Date.now() - 1 });
  let sent;
  global.fetch = async (_url, { body }) => { sent = body; return reply(200, { access_token: 'new', expires_in: 3600 }); };
  assert.equal(await getValidAccessToken(USER), 'new');
  assert.equal(sent.get('grant_type'), 'refresh_token');
  assert.equal(getUserGoogleToken(USER).refreshToken, 'r1');
});

test('revoked access disconnects, a temporary refresh failure does not', async () => {
  const expired = { accessToken: 'old', refreshToken: 'r1', expiryDate: Date.now() - 1 };
  setUserGoogleToken(USER, expired);
  global.fetch = async () => reply(503, { error: 'backend_error' });
  await assert.rejects(getValidAccessToken(USER), /backend_error/);
  assert.deepEqual(getUserGoogleToken(USER), expired);

  global.fetch = async () => reply(400, { error: 'invalid_grant' });
  await assert.rejects(getValidAccessToken(USER), /not connected/);
  assert.equal(getUserGoogleToken(USER), null);

  setUserGoogleToken(USER, { accessToken: 'live', refreshToken: 'r1', expiryDate: Date.now() + HOUR });
  global.fetch = async () => reply(401, { error: { message: 'Invalid Credentials' } });
  await assert.rejects(detectConflicts({ userId: USER, items: buildCalendarItems(trip()) }), /not connected/);
  assert.equal(getUserGoogleToken(USER), null);
});
