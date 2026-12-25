const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { readJson, writeJson } = require('./jsonStore');

test('a corrupt store is preserved instead of being overwritten by the next write', (t) => {
  t.mock.method(console, 'error', () => {});
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'json-store-'));
  const file = path.join(dir, 'nested', 'store.json');
  try {
    assert.deepEqual(readJson(file, { empty: true }), { empty: true }, 'a missing file yields the fallback');
    writeJson(file, { a: 1 });
    assert.deepEqual(readJson(file, {}), { a: 1 });

    fs.writeFileSync(file, '{"a": 1');
    assert.deepEqual(readJson(file, {}), {});
    writeJson(file, { b: 2 });

    const aside = fs.readdirSync(path.dirname(file)).filter((name) => name.includes('.corrupt-'));
    assert.equal(aside.length, 1);
    assert.equal(fs.readFileSync(path.join(path.dirname(file), aside[0]), 'utf8'), '{"a": 1');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('an unreadable path throws rather than reporting an empty store', () => {
  assert.throws(() => readJson(os.tmpdir(), {}), { code: 'EISDIR' });
});
