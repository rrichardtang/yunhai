const { test, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { startPlanner, parisTrip, goTo, openTrip, drag } = require('./planner');

let planner;
let context;
let page;
before(async () => { planner = await startPlanner(); });
after(() => planner?.close());
beforeEach(async () => { context = await planner.newVisitor(); });
afterEach(async () => {
  await context.close();
  planner.clearTrips();
  assert.deepEqual(planner.pageErrors, []);
});

const CLASH = ['Schedule conflict: "Activity A" and "Activity B".'];
const OVERLAPPING = { A: { time: '10:00' }, B: { time: '10:30' } };
const APART = { A: { time: '10:00' }, B: { time: '11:30' } };
const autoArranged = (times) => Object.fromEntries(Object.entries(times)
  .map(([id, { time }]) => [id, { time, endTime: time.replace(/^\d+/, (hour) => Number(hour) + 1) }]));

// Opens the trip with the Trip Health popover showing, and leaves it open.
async function openAt(step, trip) {
  planner.saveTrip(trip);
  page = await planner.openPlanner(context);
  await openTrip(page, trip.tripName);
  await goTo(page, step);
  await page.locator('#tripHealthBadge').click();
}

async function showsIssues(expected) {
  const issues = () => page.locator('#tripHealthPopoverIssues li').allTextContents();
  for (let tries = 0; tries < 20 && String(await issues()) !== String(expected); tries += 1) await page.waitForTimeout(100);
  assert.deepEqual(await issues(), expected);
}

const reviewCard = (id) => page.locator(`#activitiesGrid [data-activity-id="${id}"]`);
const placedCard = (id) => page.locator(`#dayColumns .placed-card[data-id="${id}"]`);
const timesOf = (id) => placedCard(id).locator('.placed-time').innerText();

const stretch = (id, factor) => drag(
  page,
  placedCard(id),
  ({ width, height }) => ({ x: width / 2, y: height - 3 }),
  ({ x, y, width, height }) => ({ x: x + width / 2, y: y + height * factor - 3 })
);

test('declining an activity clears its conflict from the open popover', async () => {
  await openAt('Review', parisTrip(OVERLAPPING));
  await showsIssues(CLASH);
  await reviewCard('A').locator('.decline').click();
  await showsIssues([]);
});

test('replacing an activity clears its conflict', async () => {
  planner.stubs['/api/activity/replace'] = (_req, res) => res.json({ activity: { name: 'Boat trip', city: 'Paris', type: 'tour' } });
  await openAt('Review', parisTrip(OVERLAPPING));
  await showsIssues(CLASH);
  await reviewCard('A').locator('.decline').click();
  await reviewCard('A').locator('.decline-reason').fill('Too long');
  await reviewCard('A').locator('.confirm-replace').click();
  await page.locator('#activitiesGrid h3', { hasText: 'Boat trip' }).waitFor();
  await showsIssues([]);
});

test('looking at Trip Health keeps the number of a declined booking', async () => {
  await openAt('Review', parisTrip(APART, {
    bookingChecklist: { checklist: [{ type: 'activity', activityId: 'A', name: 'Activity A', verified: true, referenceNum: 'REF-A' }] }
  }));
  await reviewCard('A').locator('.decline').click();
  await page.locator('#tripHealthBadge').click();
  await reviewCard('A').locator('.approve').click();
  await page.locator('#checklistBtn').click();
  const row = page.locator('#checklistModal [data-cl-item]', { hasText: 'Activity A' });
  await row.locator('.cl-item-name').click();
  assert.equal(await row.locator('[data-cl="referenceNum"]').inputValue(), 'REF-A');
});

for (const [kind, times] of [['placed by hand', APART], ['auto-arranged', autoArranged(APART)]]) {
  test(`resizing a card ${kind} sticks and updates conflicts`, async () => {
    await openAt('Arrange', parisTrip(times));
    await showsIssues([]);
    await stretch('A', 2);
    await showsIssues(CLASH);
    await goTo(page, 'Review');
    await goTo(page, 'Arrange');
    assert.match(await timesOf('A'), /10:00 AM.*12:00 PM/);
    await stretch('A', 0.5);
    await showsIssues([]);
    assert.match(await timesOf('A'), /10:00 AM.*11:00 AM/);
  });
}

test('dragging a card to another day clears its conflict', async () => {
  await openAt('Arrange', parisTrip(OVERLAPPING));
  await drag(page, placedCard('B'), ({ width, height }) => ({ x: width / 2, y: height / 2 }), async ({ y, height }) => {
    const nextDay = await page.locator('#dayColumns .day-grid-wrap').nth(2).boundingBox();
    return { x: nextDay.x + nextDay.width / 2, y: y + height / 2 };
  });
  await showsIssues([]);
  assert.equal(await page.locator('.day-col').nth(2).locator('[data-id="B"]').count(), 1);
});

test('editing times on a card clears its conflict', async () => {
  await openAt('Arrange', parisTrip(OVERLAPPING));
  await placedCard('B').locator('.placed-time').click();
  await page.locator('.tep-start').fill('13:00');
  await page.locator('.tep-end').fill('14:30');
  await page.locator('.tep-btn.save').click();
  await showsIssues([]);
  assert.match(await timesOf('B'), /1:00 PM.*2:30 PM/);
});

test('checklist edits update the issues while the popover is open', async () => {
  await openAt('Arrange', parisTrip(APART));
  await page.locator('#checklistBtn').click();
  const row = page.locator('#checklistModal [data-cl-item]', { hasText: 'Activity A' });
  await row.locator('[data-cl-check]').click();
  await showsIssues(['Activity A is marked booked but has no confirmation number.']);
  await row.locator('.cl-item-name').click();
  await row.locator('[data-cl="referenceNum"]').fill('REF-A');
  await showsIssues([]);
});

test('the popover lists every issue', async () => {
  await openAt('Arrange', parisTrip({ A: { time: '10:00' }, B: { time: '10:00' }, C: { time: '10:00' } }));
  assert.equal(await page.locator('#tripHealthPopoverIssues li').count(), 3);
});

test('Next opens once one activity is approved, and closes when none is', async () => {
  planner.saveTrip(parisTrip(APART, { reviewed: {} }));
  page = await planner.openPlanner(context);
  await openTrip(page, 'Paris');
  await goTo(page, 'Review');
  const next = page.locator('#continueArrangeBtn');
  assert.equal(await next.isEnabled(), false);
  await reviewCard('A').locator('.approve').click();
  assert.equal(await next.isEnabled(), true);
  await reviewCard('A').locator('.decline').click();
  assert.equal(await next.isEnabled(), false);
});
