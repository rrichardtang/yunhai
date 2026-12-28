const { test, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { startPlanner, parisTrip, goTo, openTrip } = require('./planner');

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

const BOOKED = {
  bookingChecklist: {
    checklist: [{ type: 'activity', activityId: 'A', name: 'Activity A', verified: true, referenceNum: 'REF-A', budgetUsd: 42, budgetUsdAuto: 75 }]
  }
};
const CLASHING = { A: { time: '10:00' }, B: { time: '10:30' } };

async function openAt(step, trip) {
  const { id } = planner.saveTrip(trip);
  await reopenAt(step);
  return id;
}

async function reopenAt(step) {
  page = await planner.openPlanner(context);
  await openTrip(page, 'Paris');
  await goTo(page, step);
}

const reviewButton = (name) => page.locator('#activitiesGrid [data-activity-id="A"]').locator(`.${name}`);
const row = () => page.locator('#checklistModal [data-cl-item]', { hasText: 'Activity A' });

async function openRow() {
  await page.locator('#checklistBtn').click();
  await row().waitFor();
  if (!await row().locator('[data-cl="referenceNum"]').count()) await row().locator('.cl-item-name').click();
}

async function assertNotListed() {
  await page.locator('#checklistBtn').click();
  await page.locator('#checklistModal [data-cl-item]', { hasText: 'Activity B' }).waitFor();
  assert.equal(await row().count(), 0);
  await page.locator('#checklistModalClose').click();
}

async function assertBookingIsBack() {
  await openRow();
  assert.equal(await row().locator('[data-cl-check]').getAttribute('aria-pressed'), 'true');
  assert.equal(await row().locator('[data-cl="referenceNum"]').inputValue(), 'REF-A');
  assert.equal(await row().locator('[data-cl="budgetUsd"]').inputValue(), '42');
  await page.locator('#checklistModalClose').click();
}

async function save() {
  const saved = page.waitForResponse((response) => response.request().method() === 'PUT');
  await page.locator('#step2 .save-progress-btn').click();
  await saved;
}

async function saveAndReopen() {
  await save();
  await page.close();
  await reopenAt('Review');
}

const sharedTrip = (id) => page.evaluate(async (tripId) => (await fetch(`/api/public/itinerary/${tripId}`)).text(), id);

for (const [verdict, button] of [['declined', 'decline'], ['set back to undecided', 'approve']]) {
  for (const tripBudget of [null, 500]) {
    test(`a booking ${verdict} leaves the checklist and comes back when approved (budget ${tripBudget})`, async () => {
      await openAt('Review', parisTrip(CLASHING, { ...BOOKED, tripBudget }));
      await reviewButton(button).click();
      await assertNotListed();
      assert.equal(await page.locator('#tripHealthPopoverIssues li').count(), 0);
      await goTo(page, 'Finalize');
      await goTo(page, 'Review');
      await saveAndReopen();
      await assertNotListed();
      await reviewButton('approve').click();
      await assertBookingIsBack();
    });
  }
}

test('approving, declining and approving again keeps an edit made in between', async () => {
  await openAt('Review', parisTrip(CLASHING, BOOKED));
  await reviewButton('decline').click();
  await assertNotListed();
  await reviewButton('approve').click();
  await openRow();
  await row().locator('[data-cl="referenceNum"]').fill('REF-NEW');
  await page.locator('#checklistModalClose').click();
  await reviewButton('decline').click();
  await assertNotListed();
  await reviewButton('approve').click();
  await openRow();
  assert.equal(await row().locator('[data-cl="referenceNum"]').inputValue(), 'REF-NEW');
});

for (const button of ['decline', 'approve']) {
  test(`a returning booking counts at once, before the checklist is opened (${button} first)`, async () => {
    const id = await openAt('Review', parisTrip(CLASHING, BOOKED));
    await reviewButton(button).click();
    await goTo(page, 'Arrange');
    await goTo(page, 'Review');
    await reviewButton('approve').click();
    await save();
    assert.match(await sharedTrip(id), /REF-A/);
    await goTo(page, 'Arrange');
    assert.equal(await page.locator('#finalizeArrangeBtn').isEnabled(), true);
  });
}

test('a shared link does not carry the number of a declined booking, even saved at once', async () => {
  const id = await openAt('Review', parisTrip(CLASHING, BOOKED));
  await reviewButton('decline').click();
  await save();
  const shared = await sharedTrip(id);
  assert.match(shared, /Activity A/);
  assert.doesNotMatch(shared, /REF-A/);
});

test('a shared link opens when a review entry is empty', async () => {
  const { id } = planner.saveTrip(parisTrip(CLASHING, { reviewed: { A: null, B: { approved: true } } }));
  page = await planner.openPlanner(context);
  assert.match(await sharedTrip(id), /Activity B/);
});

test('the price of a declined booking follows the number of travellers', async () => {
  const [booked] = BOOKED.bookingChecklist.checklist;
  await openAt('Review', parisTrip(CLASHING, { tripBudget: 900, bookingChecklist: { checklist: [{ ...booked, budgetUsd: 75 }] } }));
  const price = (id) => page.locator(`#activitiesGrid [data-cost-chip="${id}"]`).first().innerText();
  await reviewButton('decline').click();
  const before = await price('B');
  await goTo(page, 'Setup');
  await page.locator('#numTravelers').fill('3');
  await page.locator('#step1 .save-progress-btn').click();
  await goTo(page, 'Review');
  assert.notEqual(await price('B'), before);
  assert.equal(await price('A'), await price('B'));
});

for (const [verdict, approved] of [['approved', true], ['undecided', null]]) {
  test(`regenerating a city keeps a confirmed booking that is ${verdict}`, async () => {
    planner.stubs['/api/plan'] = (_req, res) => {
      res.setHeader('content-type', 'text/event-stream');
      res.write(`data: ${JSON.stringify({ type: 'city', city: 'Paris', activities: [{ name: 'New idea', city: 'Paris', type: 'tour' }] })}\n\n`);
      res.end('data: {"type":"done"}\n\n');
    };
    await openAt('Setup', parisTrip(CLASHING, { ...BOOKED, reviewed: { A: { approved }, B: { approved: true } } }));
    await page.locator('#citiesContainer [data-field="dateTo"]').fill('2027-05-05');
    await page.locator('#planBtn').click();
    await page.locator('#regenNext').click();
    await page.locator('#regenConfirm').click();
    for (const name of ['New idea', 'Activity A']) await page.locator('#activitiesGrid h3', { hasText: name }).waitFor();
    assert.equal(await page.locator('#activitiesGrid h3', { hasText: 'Activity B' }).count(), 0);
    if (!approved) await reviewButton('approve').click();
    await assertBookingIsBack();
  });
}

for (const [verdict, button] of [['declined', 'decline'], ['undecided', 'approve']]) {
  test(`editing through your own share link keeps a booking that is ${verdict}`, async () => {
    const id = await openAt('Review', parisTrip(CLASHING, BOOKED));
    await reviewButton(button).click();
    await save();
    await page.close();
    page = await planner.openPlanner(context, `?itinerary=${id}`);
    await page.locator('#checklistBtn').click();
    const other = page.locator('#checklistModal [data-cl-item]', { hasText: 'Activity B' });
    if (!await other.locator('[data-cl="referenceNum"]').count()) await other.locator('.cl-item-name').click();
    const saved = page.waitForResponse((response) => response.request().method() === 'PUT');
    if (!await other.locator('[data-cl="referenceNum"]').isVisible()) await other.locator('[data-cl-more]').click();
    await other.locator('[data-cl="referenceNum"]').fill('REF-B');
    await saved;
    await context.close(); // the reading view a link opens in is remembered
    context = await planner.newVisitor();
    await reopenAt('Review');
    await reviewButton('approve').click();
    await assertBookingIsBack();
  });
}

test('someone else opening a share link sees the trip without set-aside bookings', async () => {
  const [booked] = BOOKED.bookingChecklist.checklist;
  const { id } = planner.saveTrip(parisTrip(CLASHING, { reviewed: { A: { approved: false, booking: booked }, B: { approved: true } } }), 'the-owner');
  page = await planner.openPlanner(context, `?itinerary=${id}`);
  await page.getByText('Activity B').locator('visible=true').first().waitFor();
  assert.doesNotMatch(await page.evaluate(() => JSON.stringify(state)), /REF-A/);
});
