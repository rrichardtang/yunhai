const { test, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { startPlanner, parisTrip, goTo, openTrip, drag } = require('./planner');

let planner;
let context;
let page;
let sentLocks;
before(async () => {
  planner = await startPlanner();
  planner.stubs['/api/arrange'] = (req, res) => {
    sentLocks = Object.fromEntries(req.body.lockedActivities.map(({ id, ...lock }) => [id, lock]));
    res.json({ placements: {}, unplaced: [] });
  };
});
after(() => planner?.close());
beforeEach(async () => {
  sentLocks = null;
  context = await planner.newVisitor();
});
afterEach(async () => {
  await context.close();
  planner.clearTrips();
  assert.deepEqual(planner.pageErrors, []);
});

// A checklist row as the planner saves it once edited: `dateTime` repeats the day and start, `city` the place.
const booking = (id, { activityDate, activityTime, ...overrides } = {}) => ({
  bookingChecklist: {
    checklist: [{
      type: 'activity',
      activityId: id,
      name: `Activity ${id}`,
      verified: true,
      referenceNum: 'REF',
      activityDate,
      activityTime,
      dateTime: activityDate && `${activityDate}T${activityTime}`,
      city: 'Paris',
      ...overrides
    }]
  }
});
const BOOKED_AT_TEN = booking('A', { activityDate: '2027-05-02', activityTime: '10:00', activityEndTime: '11:00' });

async function openAt(step, trip) {
  planner.saveTrip(trip);
  page = await planner.openPlanner(context);
  await openTrip(page, trip.tripName);
  await goTo(page, step);
}

const card = (id) => page.locator(`#dayColumns .placed-card[data-id="${id}"]`);
const day = (n) => page.locator('#dayColumns .day-col').nth(n);
const middle = ({ width, height }) => ({ x: width / 2, y: height / 2 });

async function shows(id, dayIndex, times) {
  const placed = day(dayIndex).locator(`.placed-card[data-id="${id}"]`);
  await placed.locator('.placed-time', { hasText: times }).waitFor();
}

const field = (id, name) => page.locator('#checklistModal [data-cl-item]', { hasText: `Activity ${id}` }).locator(`[data-cl="${name}"]`);

async function openRow(id) {
  await page.locator('#checklistBtn').click();
  await page.locator('#checklistModal [data-cl-item]', { hasText: `Activity ${id}` }).locator('.cl-item-name').click();
}

async function edit(id, name, value) {
  await field(id, name).fill(value);
  await field(id, name).blur();
}

const formTimes = async (id) => [await field(id, 'activityDate').inputValue(), await field(id, 'activityTime').inputValue(), await field(id, 'activityEndTime').inputValue()];
const closeChecklist = () => page.locator('#checklistModalClose').click();
const finalizeRow = (id) => page.locator('#finalizeModal .finalize-item', { hasText: `Activity ${id}` });
const openFinalize = () => page.locator('#finalizeArrangeBtn').click();

async function confirmFinalize() {
  await page.locator('#finalizeConfirmBtn').click();
  await page.locator('#finalizeModal').waitFor({ state: 'detached' });
  await page.locator('.placed-card--locked').first().waitFor();
}

test('Finalize keeps the new length of a resized booking', async () => {
  await openAt('Arrange', parisTrip({ A: { time: '10:00', endTime: '11:00' } }, BOOKED_AT_TEN));
  await drag(page, card('A'), ({ width, height }) => ({ x: width / 2, y: height - 3 }), ({ x, y, width, height }) => ({ x: x + width / 2, y: y + height * 2 - 3 }));
  await shows('A', 1, '10:00 AM – 12:00 PM');
  await openFinalize();
  await confirmFinalize();
  await shows('A', 1, '10:00 AM – 12:00 PM');
  assert.equal(sentLocks, null, 'a fully locked city needs no arranging');
});

test('Finalize keeps a booking on the day it was dragged to, and locks it', async () => {
  await openAt('Arrange', parisTrip({ A: { time: '10:00' }, B: { time: '14:00' } }, BOOKED_AT_TEN));
  await drag(page, card('A'), middle, async ({ y, height }) => {
    const target = await day(2).locator('.day-grid-wrap').boundingBox();
    return { x: target.x + target.width / 2, y: y + height / 2 };
  });
  await shows('A', 2, '10:00 AM – 11:00 AM');
  await openFinalize();
  await confirmFinalize();
  await shows('A', 2, '10:00 AM – 11:00 AM');
  assert.equal(sentLocks.A.date, '2027-05-03');
  assert.equal(sentLocks.A.duration_minutes, 60);
});

test('Finalize without edits changes nothing about a booking that runs past midnight', async () => {
  const trip = parisTrip({ A: { time: '22:30' }, B: { time: '14:00' } }, booking('A'));
  trip.activities[0].timing.duration_minutes = 120;
  await openAt('Arrange', trip);
  await openFinalize();
  assert.equal(await finalizeRow('A').locator('[data-finalize-time="end"]').inputValue(), '00:30');
  await confirmFinalize();
  await shows('A', 1, '10:30 PM – 12:30 AM');
  assert.equal(sentLocks.A.duration_minutes, 120);
});

test('an end edited in Finalize sets the length, and an impossible one is refused', async () => {
  await openAt('Arrange', parisTrip({ A: { time: '10:00' }, B: { time: '14:00' } }, BOOKED_AT_TEN));
  await openFinalize();
  for (const impossible of ['09:00', '']) {
    await finalizeRow('A').locator('[data-finalize-time="end"]').fill(impossible);
    await page.locator('#finalizeConfirmBtn').click();
    await page.locator('#errorBanner', { hasText: 'End time must be after start time' }).waitFor();
    await page.locator('#errorBanner .error-banner-dismiss').click();
  }
  await finalizeRow('A').locator('[data-finalize-time="end"]').fill('12:30');
  await confirmFinalize();
  await shows('A', 1, '10:00 AM – 12:30 PM');
  assert.equal(sentLocks.A.duration_minutes, 150);
});

const romeActivity = (id) => ({ id, name: `Activity ${id}`, city: 'Rome', type: 'tour', timing: { duration_minutes: 60 }, booking: { type: 'required', links: [] } });

// Paris 1 to 4 May, Rome 4 to 6 May: A is on the shared day and B on the next.
function sharedDayTrip(dayOfA, overrides) {
  const paris = parisTrip({}, overrides);
  return {
    ...paris,
    cities: [...paris.cities, { name: 'Rome', startDate: '2027-05-04', endDate: '2027-05-06', latitude: 41.9, longitude: 12.5 }],
    days: [...paris.days, ...['2027-05-04', '2027-05-05', '2027-05-06'].map((date) => ({ id: `Rome-${date}`, city: 'Rome', date }))],
    activities: [romeActivity('A'), romeActivity('B')],
    reviewed: { A: { approved: true }, B: { approved: true } },
    placements: { A: { dayId: dayOfA, time: '15:00' }, B: { dayId: 'Rome-2027-05-05', time: '10:00' } }
  };
}

test('on a day shared by two cities, a booking stays in its city and stays locked', async () => {
  await openAt('Arrange', sharedDayTrip('Rome-2027-05-04', booking('A')));
  await page.locator('[data-city-tab="Rome"]').click();
  await openRow('A');
  await edit('A', 'referenceNum', 'REF-2');
  await edit('A', 'activityTime', '16:00');
  await edit('A', 'activityDate', '2027-05-05');
  await edit('A', 'activityDate', '2027-05-04');
  await closeChecklist();
  await shows('A', 0, '4:00 PM – 5:00 PM');
  await openFinalize();
  await confirmFinalize();
  await shows('A', 0, '4:00 PM – 5:00 PM');
  assert.equal(sentLocks.A.date, '2027-05-04');
});

test('a booking an older version moved to the other city on a shared day comes back, locked', async () => {
  await openAt('Arrange', sharedDayTrip('Paris-2027-05-04', booking('A')));
  await page.locator('[data-city-tab="Rome"]').click();
  await shows('A', 0, '3:00 PM – 4:00 PM');
  await openFinalize();
  await confirmFinalize();
  assert.equal(sentLocks.A.date, '2027-05-04');
});

test('opening a trip from an older version keeps the longer time of an activity', async () => {
  for (const { start, rowStart = start, typedEnd, minutes = 60, verified = true, dateTime = `2027-05-02T${rowStart}`, shown } of [
    { start: '10:00', typedEnd: '13:30', shown: '10:00 AM – 1:30 PM' },
    { start: '10:00', typedEnd: '13:30', verified: false, shown: '10:00 AM – 1:30 PM' },
    { start: '10:00', typedEnd: '11:00', minutes: 120, shown: '10:00 AM – 12:00 PM' },
    { start: '22:00', typedEnd: '01:00', shown: '10:00 PM – 1:00 AM' },
    { start: '23:00', typedEnd: '11:00', shown: '11:00 PM – 12:00 AM' }, // moved from 10:00, so the end is a leftover
    { start: '12:00', rowStart: '15:00', typedEnd: '16:00', shown: '12:00 PM – 1:00 PM' }, // dragged after the row was edited
    { start: '12:00', rowStart: '15:00', typedEnd: '18:00', shown: '12:00 PM – 3:00 PM' },
    { start: '14:00', typedEnd: '17:00', dateTime: '', shown: '2:00 PM – 5:00 PM' }, // typed without a date, then dragged onto a day
    { start: '09:00', typedEnd: '12:00', dateTime: '2027-05-02', shown: '9:00 AM – 12:00 PM' } // typed without a start
  ]) {
    const trip = parisTrip({ A: { time: start, endTime: null } }, booking('A', { verified, activityDate: '2027-05-02', activityTime: start, activityEndTime: typedEnd, dateTime }));
    trip.activities[0].timing.duration_minutes = minutes;
    await openAt('Arrange', trip);
    await shows('A', 1, shown);
    await page.close();
    planner.clearTrips();
  }
});

test('times typed in an older version for an unscheduled activity appear once it has a date', async () => {
  await openAt('Arrange', parisTrip({ A: { dayId: null, time: '16:00' } }, booking('A', { activityTime: '16:00', activityEndTime: '18:30' })));
  await openRow('A');
  await edit('A', 'activityDate', '2027-05-03');
  assert.deepEqual(await formTimes('A'), ['2027-05-03', '16:00', '18:30']);
});

test('a booking shortened on Arrange is still short after saving and reopening', async () => {
  const trip = parisTrip({ A: { time: '10:00' } }, booking('A', { activityDate: '2027-05-02', activityTime: '10:00', activityEndTime: '12:00' }));
  await openAt('Arrange', trip);
  await drag(page, card('A'), ({ width, height }) => ({ x: width / 2, y: height - 3 }), ({ x, y, width, height }) => ({ x: x + width / 2, y: y + height / 2 - 3 }));
  await shows('A', 1, '10:00 AM – 11:00 AM');
  const saved = page.waitForResponse((response) => response.request().method() === 'PUT');
  await page.locator('#step3 .save-progress-btn').click();
  await saved;
  await page.close();
  page = await planner.openPlanner(context);
  await openTrip(page, 'Paris');
  await goTo(page, 'Arrange');
  await shows('A', 1, '10:00 AM – 11:00 AM');
});

const LOST_DAYS = [['on no day', { dayId: null, time: null }], ['on a day no longer in the trip', { dayId: 'Paris-2027-04-30', time: '11:00' }]];
for (const [where, slot] of LOST_DAYS) {
  test(`a booking ${where}, placed in Finalize, stays there when arranging fails`, async () => {
    await openAt('Arrange', parisTrip({ A: slot, B: { time: '14:00' } }, booking('A')));
    const arrange = planner.stubs['/api/arrange'];
    planner.stubs['/api/arrange'] = (_req, res) => res.status(500).json({});
    try {
      await openFinalize();
      await finalizeRow('A').locator('[data-finalize-check]').click();
      const start = await finalizeRow('A').locator('[data-finalize-time="start"]').inputValue();
      await confirmFinalize();
      await shows('A', 0, start === '11:00' ? '11:00 AM – 12:00 PM' : '10:00 AM – 11:00 AM');
    } finally {
      planner.stubs['/api/arrange'] = arrange;
    }
  });
}

test('checklist: a new start keeps the length, a new end sets it, and Arrange follows', async () => {
  await openAt('Arrange', parisTrip({ A: { time: '10:00', endTime: '11:00' }, B: { time: '14:00' } }));
  await openRow('A');
  await edit('A', 'activityTime', '12:00');
  assert.deepEqual(await formTimes('A'), ['2027-05-02', '12:00', '13:00']);
  await edit('A', 'activityEndTime', '14:30');
  assert.deepEqual(await page.locator('#tripHealthPopoverIssues li').allTextContents(), ['Schedule conflict: "Activity A" and "Activity B".']);
  await edit('A', 'name', 'Activity A renamed');
  await closeChecklist();
  await shows('A', 1, '12:00 PM – 2:30 PM');
  assert.match(await day(1).locator('.day-head__pill').innerText(), /3\.5h/);
});

test('checklist: typing a start one key at a time keeps the length', async () => {
  await openAt('Arrange', parisTrip({ A: { time: '10:00' } }));
  await openRow('A');
  await field('A', 'activityTime').click({ position: { x: 12, y: 12 } });
  await page.keyboard.type('0430PM', { delay: 30 });
  await field('A', 'name').click();
  assert.deepEqual(await formTimes('A'), ['2027-05-02', '16:30', '17:30']);
});

test('checklist: an evening activity can end after midnight', async () => {
  await openAt('Arrange', parisTrip({ A: { time: '22:00' } }));
  await openRow('A');
  await edit('A', 'activityEndTime', '01:00');
  assert.deepEqual(await formTimes('A'), ['2027-05-02', '22:00', '01:00']);
  await closeChecklist();
  await shows('A', 1, '10:00 PM – 1:00 AM');
  await goTo(page, 'Finalize');
  await page.locator('#finItinList .item__time', { hasText: '22:00–01:00' }).waitFor();
});

test('checklist: impossible and blank times are put back', async () => {
  await openAt('Arrange', parisTrip({ A: { time: '05:00', endTime: '08:00' } }));
  await openRow('A');
  await edit('A', 'activityEndTime', '04:00');
  await page.locator('#errorBanner', { hasText: 'End time must be after start time' }).waitFor();
  for (const name of ['activityEndTime', 'activityTime', 'activityDate']) await edit('A', name, '');
  assert.deepEqual(await formTimes('A'), ['2027-05-02', '05:00', '08:00']);
  await closeChecklist();
  await shows('A', 1, '5:00 AM – 8:00 AM');
});

test('checklist: a date the trip does not cover is refused', async () => {
  await openAt('Arrange', parisTrip({ A: { time: '10:00' } }));
  await openRow('A');
  await edit('A', 'activityDate', '2027-06-20');
  await page.locator('#errorBanner', { hasText: 'not one of your days in Paris' }).waitFor();
  assert.deepEqual(await formTimes('A'), ['2027-05-02', '10:00', '11:00']);
});

const ENTRIES = { activityDate: '2027-05-03', activityTime: '16:00', activityEndTime: '18:30' };
const ORDERS = [
  ['activityDate', 'activityTime', 'activityEndTime'], ['activityDate', 'activityEndTime', 'activityTime'],
  ['activityTime', 'activityDate', 'activityEndTime'], ['activityTime', 'activityEndTime', 'activityDate'],
  ['activityEndTime', 'activityDate', 'activityTime'], ['activityEndTime', 'activityTime', 'activityDate']
];
test('checklist: an unscheduled activity can be filled in in any order', async () => {
  for (const order of ORDERS) {
    await openAt('Arrange', parisTrip({ A: { dayId: null, time: null } }));
    await openRow('A');
    for (const name of order) await edit('A', name, ENTRIES[name]);
    await closeChecklist();
    await shows('A', 2, '4:00 PM – 6:30 PM');
    await page.close();
    planner.clearTrips();
  }
});

test('dragging a booking off the board clears its date and its conflict', async () => {
  await openAt('Arrange', parisTrip({ A: { time: '10:00' }, B: { time: '10:30' } }, BOOKED_AT_TEN));
  await drag(page, card('A'), middle, async () => {
    const staging = await page.locator('#stagingArea').boundingBox();
    return { x: staging.x + 20, y: staging.y + 10 };
  });
  await page.locator('#stagingArea [data-id="A"]').waitFor();
  assert.equal(await page.locator('#tripHealthPopoverIssues li').count(), 0);
  await openRow('A');
  assert.deepEqual(await formTimes('A'), ['', '', '']);
  assert.equal(await field('A', 'referenceNum').inputValue(), 'REF');
});

test('the time popup accepts an end after midnight, and saving it unchanged changes nothing', async () => {
  await openAt('Arrange', parisTrip({ A: { time: '22:00' } }));
  await card('A').locator('.placed-time').click();
  await page.locator('.tep-end').fill('01:30');
  await page.locator('.tep-btn.save').click();
  await shows('A', 1, '10:00 PM – 1:30 AM');
  await card('A').locator('.placed-time').click();
  await page.locator('.tep-btn.save').click();
  await shows('A', 1, '10:00 PM – 1:30 AM');
});

test('swapping an auto-arranged activity for a shorter one uses the new length', async () => {
  planner.stubs['/api/activity/refine'] = (req, res) => res.json({
    updates: { name: `Cheaper ${req.body.activity.name}`, cost: { estimated_usd: 5, type: 'per_person' }, timing: { duration_minutes: 30 } }
  });
  const trip = parisTrip({ A: { time: '10:00', endTime: '11:00' }, B: { time: '10:30', endTime: '11:30' } }, { tripBudget: 60 });
  trip.activities.forEach((activity) => { activity.cost = { estimated_usd: 50, type: 'per_person' }; });
  await openAt('Review', trip);
  await page.locator('#budgetOptimizeBtn').click();
  await page.locator('#budgetOptGrid .opt-lock-btn').first().click();
  await page.locator('#budgetOptConfirmLocksBtn').click();
  await page.locator('#budgetOptConfirmLocksBtn', { hasText: 'Confirm Selections' }).click();
  await goTo(page, 'Arrange');
  await shows('A', 1, '10:00 AM – 10:30 AM');
  assert.equal(await page.locator('#tripHealthPopoverIssues li').count(), 0);
});
