const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { violations, repoViolations } = require('../scripts/checkPractices');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'practices-'));
test.after(() => fs.rmSync(dir, { recursive: true }));
const write = (name, body) => {
  const file = path.join(dir, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, body);
  return file;
};

test('flags the markers CLAUDE.md forbids', () => {
  for (const marker of ['// TODO: finish', '// FIXME later', '/* XXX */', '// HACK around it', "throw new Error('not implemented')"]) {
    const found = violations(write('m.js', `const a = 1;\n${marker}\n`));
    assert.equal(found.length, 1, marker);
    assert.equal(found[0].line, 2);
  }
});

test('leaves clean code alone', () => {
  assert.deepEqual(violations(write('clean.js', 'const sum = (a, b) => a + b;\n')), []);
});

test('does not fire on words that merely contain a marker', () => {
  // "todos" and "hackathon" are ordinary content; a checker that trips on them
  // gets switched off, taking the real check with it.
  assert.deepEqual(violations(write('words.js', 'const todos = [];\nconst hackathonEntry = 1;\n')), []);
});

test('ignores files it has no opinion about', () => {
  assert.deepEqual(violations(write('notes.md', '# TODO: write this\n')), []);
  assert.deepEqual(violations(path.join(dir, 'missing.js')), []);
});

test('reports every occurrence with its line number', () => {
  const found = violations(write('many.js', 'const a = 1;\n// TODO one\nconst b = 2;\n// FIXME two\n'));
  assert.deepEqual(found.map((v) => v.line), [2, 4]);
});

const PAST_BUGS = {
  L2: {
    bugs: ["app.post('/x', async (req, res) => {", '    async (req, res) => {', "router.get('/x', async function (req, res) {"],
    fine: ["app.post('/x', asyncHandler(async (req, res) => {", "app.get('/x', (req, res) => { // not async"]
  },
  L3: { bugs: ["const s = JSON.parse(fs.readFileSync(FILE, 'utf8'));"], fine: ['const s = readJson(FILE, {});'] },
  L4: {
    bugs: ['if (Number.isFinite(Number(merged.location?.lat))) {', '[a.lat, a.lng].map(Number)', 'const p = { lat: +a.lat };'],
    fine: ['const late = Number(platform.latency) + toCoords(a.lat, a.lng).lat;', '// Number(a.lat) would be 0 here']
  },
  L5: {
    bugs: ['new Date(y, m - 1, d, h, min, 0);', 'new Date(`${date}T${time}:00`);', "new Date(date + 'T09:00:00');"],
    fine: ['new Date(Date.UTC(y, m - 1, d, h, min));', 'new Date(`${date}T00:00:00Z`);', 'new Date(startDate);']
  },
  L6: {
    bugs: ['for (const day of itinerary.days) {', 'const { days, cities } = itinerary;'],
    fine: ['for (const day of scheduledDays(itinerary)) {', 'if (!itinerary.days?.length) return;']
  },
  L9: {
    bugs: [
      'if (updates.name && updates.name !== activity.name) {',
      'const venueName = suggested.venue_name ?? (activity.venue_name ? suggested.name : null);',
      'const searchName = updates.venue_name || activity.venue_name || updatedName;'
    ],
    fine: [
      'const query = replacement.venue_name || replacement.name;',
      'const venue = activity.venue_name || activity.name;',
      'if (updates.name !== undefined) city.name = updates.name;',
      'const updatedName = updates.name || activity.name;',
      'const searchName = venueAfter(activity, updates) || updatedName;'
    ]
  },
  L11: {
    bugs: ["document.addEventListener('mouseup', () => {", "window.addEventListener('pointermove', (e) => {"],
    fine: ["document.addEventListener('mouseup', up);", "card.addEventListener('mousedown', (e) => {", "document.addEventListener('click', () => {"]
  },
  L13: {
    bugs: ['const m = minutesFromTime(e.endTime) - minutesFromTime(e.time);', 'if (minutesFromTime(item.activityEndTime) > minutesFromTime(time)) {'],
    fine: ['const m = minutesBetween(e.time, e.endTime);', 'minutesFromTime(a.time) - minutesFromTime(b.time)']
  }
};

test('each rule catches the bug it came from and accepts the fix', () => {
  const ids = (line) => violations(write('src/sample.js', line), dir).map((v) => v.id);
  for (const [id, { bugs, fine }] of Object.entries(PAST_BUGS)) {
    for (const line of bugs) assert.deepEqual(ids(line), [id], line);
    for (const line of fine) assert.deepEqual(ids(line), [], line);
  }
});

test('a repo cloned under a folder named src is judged by its own layout', () => {
  const root = path.join(dir, 'src', 'clone');
  const script = write('src/clone/scripts/tool.js', "JSON.parse(fs.readFileSync(FILE, 'utf8'));");
  assert.deepEqual(violations(script, root), []);
});

test('finds functions nothing calls and modules only tests load', () => {
  const root = path.join(dir, 'repo');
  write('repo/src/server.js', "const { live } = require('./live');\nlive();\n");
  write('repo/src/live.js', 'function live() {}\nfunction orphan() {}\nmodule.exports = { live, orphan };\n');
  write('repo/src/copy.js', 'function copied() {}\nmodule.exports = { copied };\n');
  write('repo/src/copy.test.js', "const { copied } = require('./copy');\ncopied();\n");
  assert.deepEqual(repoViolations(root).map((v) => `${v.id} ${v.text}`), ['L7 orphan', 'L8 copy.js']);
});

test('an activity field nobody classified is reported', () => {
  const root = path.join(dir, 'fields');
  write('fields/src/services/changeVenue.js', "module.exports = { CLASSIFIED_FIELDS: new Set(['name']) };\n");
  write('fields/src/server.js', "require('./services/changeVenue');\nconsole.log(activity.name, linkedActivity?.chef_name, activity.toString());\n// activity.old_note\nconsole.log(session.lastActivity.timestamp, recentActivity.length);\n");
  assert.deepEqual(repoViolations(root).map((v) => `${v.id} ${v.text}`), ['L10 chef_name']);
});

test('opening a trip may not fall back to the last one', () => {
  const root = path.join(dir, 'opening');
  write('opening/public/app.js', [
    'hydrateTrip(); setKeys();',
    'function hydrateTrip(trip) {',
    '  state.prefs = trip.prefs || state.prefs;',
    '  state.cities = Array.isArray(trip.cities)',
    '    ? trip.cities',
    '    : state.cities;',
    '  state.arrangeCity = trip.arrangeCity || state.days[0]?.city || null;',
    '}',
    'function setKeys(data) {',
    '  state.keys = data.keys || state.keys;',
    '}'
  ].join('\n'));
  assert.deepEqual(repoViolations(root).map((v) => `${v.id} ${v.line} ${v.text}`), ['L12 3 state.prefs', 'L12 4 state.cities']);
});

test('the repo it guards currently passes it', () => {
  assert.deepEqual(repoViolations().map((v) => `${v.id} ${v.file}:${v.line}`), []);
});
