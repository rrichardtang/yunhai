const { test, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { startPlanner, parisTrip, goTo, openTrip } = require('./planner');

let planner;
let context;
let page;
before(async () => {
  planner = await startPlanner();
  planner.stubs['/api/plan'] = (_req, res) => {
    res.setHeader('content-type', 'text/event-stream');
    res.write(`data: ${JSON.stringify({ type: 'city', city: 'Paris', activities: [{ name: 'Planned idea', city: 'Paris', type: 'tour' }] })}\n\n`);
    res.end('data: {"type":"done"}\n\n');
  };
});
after(() => planner?.close());
beforeEach(async () => { context = await planner.newVisitor({ draft: DRAFT }); });
afterEach(async () => {
  await context.close();
  planner.clearTrips();
  assert.deepEqual(planner.pageErrors, []);
});

// As older versions stored it: without a draft id.
const DRAFT = parisTrip({ D: { time: '10:00' } }, { tripName: 'My draft', currentStep: 2 });

const storedDraft = () => page.evaluate(() => JSON.parse(localStorage.travelplanner_snapshot || 'null'));
const draftRow = () => page.locator('#myTripsList .draft-item');
const dialog = () => page.locator('#confirmDialog');
const saveButton = () => page.locator('.step-panel.active .save-progress-btn');

async function saveOpenTrip() {
  const saved = page.waitForResponse((response) => response.request().method() === 'PUT' && response.url().includes('/api/itinerary/'));
  await saveButton().click();
  await saved;
}

async function assertDraftIsIntact() {
  assert.equal((await storedDraft())?.tripName, 'My draft');
  await page.reload();
  await page.locator('#resumeTripsList [data-resume-draft]').click();
  await page.locator('#activitiesGrid h3', { hasText: 'Activity D' }).waitFor();
}

async function startNewTrip(name) {
  page = await planner.openPlanner(context);
  await page.locator('#resumeTripsNew').click();
  await page.locator('#tripName').fill(name);
}

async function planParis() {
  await page.evaluate(() => {
    state.cities = [normalizeCityData({ name: 'Paris', startDate: '2027-05-01', endDate: '2027-05-04', latitude: 48.85, longitude: 2.35 })];
    renderCities();
  });
  await page.locator('#planBtn').click();
  await page.locator('#activitiesGrid h3', { hasText: 'Planned idea' }).waitFor();
  await page.locator('#planBtn:enabled').waitFor({ state: 'attached' });
}

test('editing, saving and regenerating a saved trip leaves the draft alone', async () => {
  const { id } = planner.saveTrip(parisTrip({ A: { time: '10:00' } }, { tripName: 'Saved trip' }));
  page = await planner.openPlanner(context);
  await openTrip(page, 'Saved trip');
  await goTo(page, 'Setup');
  await page.locator('#tripName').fill('Saved trip, renamed');
  await saveOpenTrip();
  assert.equal(await dialog().count(), 0);
  await draftRow().waitFor();
  await page.locator('#citiesContainer [data-field="dateTo"]').fill('2027-05-05');
  await page.locator('#planBtn').click();
  await page.locator('#regenNext').click();
  await page.locator('#regenConfirm').click();
  await page.locator('#activitiesGrid h3', { hasText: 'Planned idea' }).waitFor();
  await saveOpenTrip();
  const stored = await page.evaluate(async (tripId) => (await (await fetch(`/api/itinerary/${tripId}`)).json()).itinerary, id);
  assert.equal(stored.tripName, 'Saved trip, renamed');
  assert.deepEqual(stored.activities.map(({ name }) => name), ['Planned idea']);
  await assertDraftIsIntact();
});

test('a new trip taken all the way to Finalize never touches the draft', async () => {
  await startNewTrip('New trip');
  await planParis();
  await page.locator('#activitiesGrid .approve').first().click();
  await page.locator('#continueArrangeBtn').click();
  await page.locator('#schedulingWizardSave').click();
  await page.locator('#step3 [data-nav-next]').first().click();
  await page.locator('#step4.active').waitFor();
  assert.equal(await dialog().count(), 0);
  await assertDraftIsIntact();
});

test('saving an unfinished new trip asks first: Cancel keeps the draft', async () => {
  await startNewTrip('New trip');
  await planParis();
  await saveButton().click();
  await dialog().getByText('My draft').waitFor();
  await page.locator('#confirmNo').click();
  await page.locator('.save-activity-notes').first().click(); // saves by itself, and must not nag
  await page.waitForTimeout(200);
  assert.equal(await dialog().count(), 0);
  await saveButton().click();
  await dialog().waitFor();
  await page.locator('#confirmNo').click();
  await assertDraftIsIntact();
});

test('saving an unfinished new trip asks first: Replace stores the new trip and does not ask again', async () => {
  await startNewTrip('New trip');
  await planParis();
  await saveButton().click();
  await page.locator('#confirmYes').click();
  assert.equal((await storedDraft()).tripName, 'New trip');
  await saveButton().click();
  assert.equal(await dialog().count(), 0);
  await page.reload();
  await page.locator('#resumeTripsList [data-resume-draft]').click();
  await page.locator('#activitiesGrid h3', { hasText: 'Planned idea' }).waitFor();
});

test('a resumed draft saves without asking, and finishing it removes it from the list', async () => {
  page = await planner.openPlanner(context);
  await page.locator('#resumeTripsList [data-resume-draft]').click();
  await goTo(page, 'Setup');
  await page.locator('#tripName').fill('My draft, edited');
  await saveButton().click();
  assert.equal(await dialog().count(), 0);
  assert.equal((await storedDraft()).tripName, 'My draft, edited');
  await goTo(page, 'Review');
  await page.locator('#continueArrangeBtn').click();
  await page.locator('#step3.active').waitFor();
  await page.waitForTimeout(500);
  await page.locator('#step3 [data-nav-next]').first().click();
  await page.locator('#step4.active').waitFor();
  assert.equal(await storedDraft(), null);
});

test('planning again from a draft removes the version it replaces', async () => {
  page = await planner.openPlanner(context);
  await page.locator('#resumeTripsList [data-resume-draft]').click();
  await goTo(page, 'Setup');
  await page.locator('#citiesContainer [data-field="dateTo"]').fill('2027-05-05');
  await page.locator('#planBtn').click();
  await page.locator('#regenNext').click();
  await page.locator('#regenConfirm').click();
  await page.locator('#activitiesGrid h3', { hasText: 'Planned idea' }).waitFor();
  assert.equal(await storedDraft(), null);
});

test('deleting the draft leaves an open saved trip open', async () => {
  planner.saveTrip(parisTrip({ A: { time: '10:00' } }, { tripName: 'Saved trip' }));
  page = await planner.openPlanner(context);
  await openTrip(page, 'Saved trip');
  await goTo(page, 'Setup');
  await draftRow().getByText('Delete').click();
  await page.locator('#confirmYes').click();
  await draftRow().waitFor({ state: 'detached' });
  assert.equal(await page.locator('#tripName').inputValue(), 'Saved trip');
  await saveOpenTrip();
});

test('a draft stored by another tab is not overwritten without asking', async () => {
  const first = await planner.openPlanner(context);
  await first.locator('#resumeTripsList [data-resume-draft]').click();
  page = await planner.openPlanner(context);
  await page.locator('#resumeTripsNew').click();
  await page.locator('#tripName').fill('Other tab');
  await saveButton().click();
  await page.locator('#confirmYes').click();
  await first.locator('.step-panel.active .save-progress-btn').click();
  await first.locator('#confirmDialog').getByText('Other tab').waitFor();
  await first.locator('#confirmNo').click();
  assert.equal((await storedDraft()).tripName, 'Other tab');
});

test('the landing page demo neither replaces a visitor\'s draft nor asks about it', async () => {
  page = await planner.openPlanner(context);
  const accountWrites = [];
  page.on('request', (request) => { if (request.method() === 'PUT') accountWrites.push(request.url()); });
  await page.evaluate(() => { location.href = '/plan?embed=1'; });
  await page.locator('body.is-embed').waitFor();
  const demo = parisTrip({ E: { time: '10:00' } }, { tripName: 'Demo trip' });
  await page.evaluate((trip) => {
    window.applyDemoState(trip);
    setStep(2);
  }, demo);
  await page.locator('.save-activity-notes').first().click();
  await page.evaluate(() => clearSnapshot());
  assert.equal(await dialog().count(), 0);
  assert.deepEqual(accountWrites, []);
  assert.equal((await storedDraft())?.tripName, 'My draft');
});

test('saving someone else\'s shared trip asks before taking the draft\'s place', async () => {
  const { id } = planner.saveTrip(parisTrip({ A: { time: '10:00' } }, { tripName: 'Friend\'s trip' }), 'a-friend');
  page = await planner.openPlanner(context, `?itinerary=${id}`);
  await page.evaluate(() => { setViewMode('planning'); setStep(2); });
  await saveButton().click();
  await dialog().getByText('My draft').waitFor();
  await page.locator('#confirmYes').click();
  assert.equal((await storedDraft()).tripName, 'Friend\'s trip');
  await page.goto(page.url().split('/plan')[0] + '/plan');
  await page.locator('#resumeTripsList [data-resume-draft]').waitFor();
});

test('saving a trip that was deleted on another device asks before taking the draft\'s place', async () => {
  planner.saveTrip(parisTrip({ A: { time: '10:00' } }, { tripName: 'Saved trip' }));
  page = await planner.openPlanner(context);
  await openTrip(page, 'Saved trip');
  await goTo(page, 'Review');
  const chatSession = await page.evaluate(() => state.chatSessionId);
  planner.clearTrips();
  await saveButton().click();
  await dialog().getByText('My draft').waitFor();
  await page.locator('#confirmYes').click();
  assert.equal((await storedDraft()).tripName, 'Saved trip');
  assert.equal(await page.evaluate(() => ensureChatSessionId()), chatSession);
});

test('Save in the checklist asks again after a Cancel', async () => {
  await startNewTrip('New trip');
  await planParis();
  await saveButton().click();
  await page.locator('#confirmNo').click();
  await page.locator('#checklistBtn').click();
  await page.locator('#checklistModalSave').click();
  await dialog().getByText('My draft').waitFor();
  await page.locator('#confirmYes').click();
  assert.equal((await storedDraft()).tripName, 'New trip');
});

test('agreeing to replace a draft counts once', async () => {
  const other = await planner.openPlanner(context);
  await other.locator('#resumeTripsList [data-resume-draft]').click();
  await startNewTrip('New trip');
  await saveButton().click();
  await page.locator('#confirmYes').click();
  await other.locator('.step-panel.active .save-progress-btn').click();
  await other.locator('#confirmYes').click();
  assert.equal((await storedDraft()).tripName, 'My draft');
  await saveButton().click();
  await dialog().getByText('My draft').waitFor();
});

test('a trip finished in one tab does not overwrite its draft still open in another', async () => {
  const finished = await planner.openPlanner(context);
  await finished.locator('#resumeTripsList [data-resume-draft]').click();
  page = await planner.openPlanner(context);
  await page.locator('#resumeTripsList [data-resume-draft]').click();
  await finished.evaluate(() => generateItinerary());
  await finished.locator('#step4.active').waitFor();
  await goTo(page, 'Setup');
  await page.locator('#tripName').fill('Edited in the other tab');
  await saveButton().click();
  const saved = finished.waitForResponse((response) => response.request().method() === 'PUT' && response.url().includes('/api/itinerary/'));
  await finished.locator('.step-panel.active .save-progress-btn').click();
  await saved;
  assert.equal((await storedDraft()).tripName, 'Edited in the other tab');
});

test('a save refused because the login lapsed keeps the trip attached to the account', async () => {
  const { id } = planner.saveTrip(parisTrip({ A: { time: '10:00' } }, { tripName: 'Saved trip' }));
  page = await planner.openPlanner(context);
  await openTrip(page, 'Saved trip');
  await goTo(page, 'Setup');
  planner.stubs[`/api/itinerary/${id}`] = (_req, res) => res.status(401).json({ error: 'not_signed_in' });
  try {
    await page.locator('#tripName').fill('First edit');
    await saveOpenTrip();
  } finally {
    delete planner.stubs[`/api/itinerary/${id}`];
  }
  await page.locator('#tripName').fill('Second edit');
  await saveOpenTrip();
  assert.equal(await dialog().count(), 0);
  const stored = await page.evaluate(async (tripId) => (await (await fetch(`/api/itinerary/${tripId}`)).json()).itinerary, id);
  assert.equal(stored.tripName, 'Second edit');
  await assertDraftIsIntact();
});

test('a share link that cannot be opened says so', async () => {
  const { id } = planner.saveTrip(parisTrip({ A: { time: '10:00' } }));
  planner.stubs[`/api/itinerary/${id}`] = (_req, res) => res.status(401).json({ error: 'not_signed_in' });
  try {
    page = await planner.openPlanner(context, `?itinerary=${id}`);
    await page.locator('#errorBanner', { hasText: 'Could not open this trip' }).waitFor();
    assert.equal(await page.evaluate(() => state.currentItineraryId), null);
  } finally {
    delete planner.stubs[`/api/itinerary/${id}`];
  }
});
