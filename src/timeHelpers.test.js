const test = require('node:test');
const assert = require('node:assert/strict');
const { minutesBetween, clockTime } = require('../shared/timeHelpers');

test('length between two clock times', () => {
  for (const [start, end, minutes] of [
    ['10:00', '11:30', 90],
    ['22:30', '00:30', 120],
    ['22:00', '00:00', 120],
    ['18:00', '06:00', 720],
    ['19:00', '18:00', null],
    ['10:00', '09:00', null],
    ['10:00', '10:00', null],
    ['', '10:00', null],
    ['10:00', '', null]
  ]) assert.equal(minutesBetween(start, end), minutes, `${start}-${end}`);
});

test('a time past midnight shows as the clock does', () => {
  assert.deepEqual([600, 1440, 1590].map(clockTime), ['10:00', '00:00', '02:30']);
});
