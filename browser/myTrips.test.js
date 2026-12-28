const { test, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { startPlanner, parisTrip, goTo, openTrip } = require('./planner');

let planner;
let context;
before(async () => { planner = await startPlanner(); });
after(() => planner?.close());
beforeEach(async () => { context = await planner.newVisitor(); });
afterEach(async () => {
  await context.close();
  planner.clearTrips();
  assert.deepEqual(planner.pageErrors, []);
});

const saveTrips = (...names) => names.forEach((tripName) => planner.saveTrip(parisTrip({ A: { time: '10:00' } }, { tripName })));
const visibleNames = (page, list) => page.locator(`${list} h4:visible`).allInnerTexts();
const row = (page, list, name) => page.locator(`${list} .saved-itinerary-item`, { hasText: name });
const confirmDialog = (page) => page.locator('#confirmDialog').getByRole('button', { name: 'Delete' }).click();

test('the 3 newest trips show first, and older ones stay unfolded after a delete', async () => {
  saveTrips('One', 'Two', 'Three', 'Four', 'Five', 'Six');
  const page = await planner.openPlanner(context);
  await page.locator('#resumeTripsClose').click();
  assert.deepEqual(await visibleNames(page, '#myTripsList'), ['Six', 'Five', 'Four']);
  await page.locator('#myTripsList summary').click();
  await row(page, '#myTripsList', 'Two').getByText('Delete').click();
  await confirmDialog(page);
  await row(page, '#myTripsList', 'Two').waitFor({ state: 'detached' });
  assert.deepEqual(await visibleNames(page, '#myTripsList'), ['Six', 'Five', 'Four', 'Three', 'One']);
});

test('a dropped list request does not empty My Trips', async () => {
  saveTrips('One', 'Two');
  const page = await planner.openPlanner(context);
  await page.locator('#resumeTripsClose').click();
  planner.stubs['/api/itineraries'] = (req) => req.socket.destroy();
  try {
    await row(page, '#myTripsList', 'Two').getByText('Delete').click();
    await confirmDialog(page);
    await row(page, '#myTripsList', 'Two').waitFor({ state: 'detached' });
    assert.deepEqual(await visibleNames(page, '#myTripsList'), ['One']);
  } finally {
    delete planner.stubs['/api/itineraries'];
  }
});

test('deleting the open trip closes its Trip Health popover', async () => {
  saveTrips('Paris');
  const page = await planner.openPlanner(context);
  await openTrip(page, 'Paris');
  await goTo(page, 'Setup');
  await page.locator('#tripHealthBadge').click();
  await row(page, '#myTripsList', 'Paris').getByText('Delete').click();
  await confirmDialog(page);
  await page.locator('#tripHealthPopover').waitFor({ state: 'hidden' });
  assert.equal(await page.locator('#tripHealthBadge').isVisible(), false);
});

test('renaming an open trip renames it in the list', async () => {
  saveTrips('Old name', 'Other');
  const page = await planner.openPlanner(context);
  await openTrip(page, 'Old name');
  await goTo(page, 'Setup');
  await page.locator('#tripName').fill('New name');
  await page.locator('#step1 .save-progress-btn').click();
  assert.deepEqual((await visibleNames(page, '#myTripsList')).sort(), ['New name', 'Other']);
});

test('a trip saved without cities does not show the last trip\'s', async () => {
  saveTrips('Paris');
  planner.saveTrip({ tripName: 'Bare', activities: [] });
  const page = await planner.openPlanner(context);
  await openTrip(page, 'Paris');
  await goTo(page, 'Setup');
  await row(page, '#myTripsList', 'Bare').getByText('Open', { exact: true }).click();
  await page.locator('#step4.active').waitFor();
  await goTo(page, 'Setup');
  assert.doesNotMatch(await page.locator('#citiesContainer').innerText(), /Paris/);
});

test('Resume in a second tab opens the draft as last saved in the first', async () => {
  await context.close();
  context = await planner.newVisitor({ draft: parisTrip({ A: { time: '10:00' } }, { tripName: 'First draft', currentStep: 2 }) });
  const secondTab = await planner.openPlanner(context);
  const firstTab = await planner.openPlanner(context);
  await row(firstTab, '#resumeTripsList', 'First draft').getByText('Resume').click();
  await goTo(firstTab, 'Setup');
  await firstTab.locator('#tripName').fill('Second draft');
  await firstTab.locator('#step1 .save-progress-btn').click();
  await row(secondTab, '#resumeTripsList', 'Second draft').getByText('Resume').click();
  assert.equal(await secondTab.locator('#tripName').inputValue(), 'Second draft');
});
