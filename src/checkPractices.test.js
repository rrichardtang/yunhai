const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { violations, repoViolations } = require('../scripts/checkPractices');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'practices-'));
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
  L2: ["app.post('/api/arrange', async (req, res) => {", "app.post('/api/arrange', asyncHandler(async (req, res) => {"],
  L3: ["const s = JSON.parse(fs.readFileSync(FILE, 'utf8'));", 'const s = readJson(FILE, {});'],
  L4: ['if (Number.isFinite(Number(merged.location?.lat))) {', 'const late = Number(platform.latency) + toCoords(a.lat, a.lng).lat;'],
  L5: ['const start = new Date(y, m - 1, d, h, min, 0);', 'const start = new Date(Date.UTC(y, m - 1, d, h, min));'],
  L6: ['for (const day of itinerary.days) {', 'for (const day of scheduledDays(itinerary)) {']
};

test('each rule catches the bug it came from and accepts the fix', () => {
  for (const [id, [bug, fixed]] of Object.entries(PAST_BUGS)) {
    assert.deepEqual(violations(write('src/bug.js', bug)).map((v) => v.id), [id], bug);
    assert.deepEqual(violations(write('src/fixed.js', fixed)), [], fixed);
  }
});

test('finds functions nothing calls and modules only tests load', () => {
  const root = path.join(dir, 'repo');
  write('repo/src/server.js', "const { live } = require('./live');\nlive();\n");
  write('repo/src/live.js', 'function live() {}\nfunction orphan() {}\nmodule.exports = { live, orphan };\n');
  write('repo/src/copy.js', 'function copied() {}\nmodule.exports = { copied };\n');
  write('repo/src/copy.test.js', "const { copied } = require('./copy');\ncopied();\n");
  assert.deepEqual(repoViolations(root).map((v) => `${v.id} ${v.text}`), ['L7 orphan', 'L8 copy.js']);
});

test('the repo it guards currently passes it', () => {
  assert.deepEqual(repoViolations().map((v) => `${v.id} ${v.file}:${v.line}`), []);
});
