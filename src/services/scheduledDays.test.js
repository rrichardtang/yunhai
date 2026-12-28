const test = require('node:test');
const assert = require('node:assert/strict');
const { scheduledDays } = require('./scheduledDays');

test('exported length follows the schedule, and ignores an end left before the start', () => {
  const hours = (placement) => scheduledDays({
    days: [{ id: 'd', city: 'Paris', date: '2027-05-01' }],
    activities: [{ id: 'a', timing: { duration_minutes: 120 } }],
    reviewed: { a: { approved: true } },
    placements: { a: { dayId: 'd', ...placement } }
  })[0].activities[0].duration_hours;
  assert.equal(hours({ time: '10:00', endTime: '13:00' }), 3);
  assert.equal(hours({ time: '22:30', endTime: null }), 2);
  assert.equal(hours({ time: '23:00', endTime: '11:00' }), 2);
});
