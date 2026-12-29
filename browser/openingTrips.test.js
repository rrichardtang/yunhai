const { test, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { startPlanner, parisTrip, goTo, openTrip } = require('./planner');

let planner;
let context;
let page;
let chats; // what the server remembers, by session
before(async () => {
  planner = await startPlanner();
  planner.stubs['/api/chat/message'] = (req, res) => {
    const { sessionId, message } = req.body;
    (chats[sessionId] ||= []).push({ role: 'user', content: message }, { role: 'assistant', content: `Reply to ${message}` });
    res.json({ reply: `Reply to ${message}` });
  };
  planner.stubChatHistory((sessionId) => chats[sessionId] || []);
});
after(() => planner?.close());
beforeEach(async () => {
  chats = {};
  context = await planner.newVisitor({ draft: DRAFT });
});
afterEach(async () => {
  await context.close();
  planner.clearTrips();
  assert.deepEqual(planner.pageErrors, []);
});

const PREFS = { dayStartTime: '07:00', dayEndTime: '20:00', _userConfirmed: true };
const DRAFT = parisTrip({ D: { time: '10:00' } }, { tripName: 'My draft', draftId: 'draft-1', currentStep: 2, tripBudget: 700, schedulingPrefs: PREFS });
const SAVED = parisTrip({ S: { time: '12:00' } }, { tripName: 'Saved trip' });

const row = (name) => page.locator('#myTripsList .saved-itinerary-item', { hasText: name });
const WAYS = {
  'opening a saved trip': async () => {
    await row('Saved trip').getByText('Open', { exact: true }).click();
    await page.locator('#step4.active').waitFor();
  },
  'resuming the draft': async () => {
    await row('My draft').getByText('Resume').click();
    await page.locator('#step2.active').waitFor();
  },
  'starting a new trip': async () => {
    await page.evaluate(() => showResumeTripsPopup());
    await page.locator('#resumeTripsNew').click();
  }
};

async function freshPage() {
  page = await planner.openPlanner(context);
  await page.locator('#resumeTripsClose').click();
}

// Everything the page knows and shows about the open trip.
async function wholeTrip() {
  await page.waitForTimeout(300);
  return page.evaluate(() => {
    const appWide = ['step', 'savedItineraries', 'chatOpen', 'chatSessionId', 'draftId', 'keys', 'isPlanning', 'profilesStore', 'profile', 'learnedPrefs',
      'viewMode', 'arrangeConfig', 'authReady', 'authUserId', 'authUserEmail', 'forwardingAddress'];
    const plain = (value) => JSON.stringify(value ?? null).replace(/\\?"(id|updatedAt)\\?":\\?"[^"\\]*\\?"/g, '');
    const trip = Object.fromEntries(Object.entries(state).filter(([key]) => !appWide.includes(key)).map(([key, value]) => [key, plain(value)]));
    for (const id of ['tripName', 'tripBudget', 'numTravelers', 'numChildren', 'reviewSearch', 'reviewCityFilter', 'reviewTypeFilter', 'reviewVerdictFilter', 'reviewSortFilter']) {
      trip[`input ${id}`] = els[id].value;
    }
    trip.chat = els.chatMessages.textContent.replace(/\s+/g, ' ');
    trip.stepsOpen = els.steps.filter((step) => step.classList.contains('reachable')).length;
    if (state.step === 4) trip.openBookings = document.getElementById('finOpenList').textContent.replace(/\s+/g, ' ');
    return trip;
  });
}

async function fillInAnotherTrip() {
  planner.saveTrip(parisTrip({ A: { time: '10:00' }, B: { time: '10:30' } }, {
    tripName: 'Other trip', tripBudget: 999, numTravelers: 5, numChildren: 4, schedulingPrefs: { ...PREFS, dayStartTime: '05:00' },
    bookingChecklist: { notificationPrefs: { emailSummary: true }, issueMeta: { x: { action: 'dismissed' } }, checklist: [{ type: 'accommodation', name: 'Old hotel' }] }
  }));
  await page.evaluate(() => fetchSavedItineraries().then(renderMyTrips));
  await row('Other trip').getByText('Open', { exact: true }).click();
  await page.locator('#step4.active').waitFor();
  await page.locator('#chatBubble').click();
  await page.locator('#chatInput').fill('About the other trip');
  await page.locator('#chatSend').click();
  await page.locator('#chatMessages', { hasText: 'Reply to About the other trip' }).waitFor();
  await page.locator('#chatClose').click();
  await goTo(page, 'Review');
  await page.locator('#reviewSearch').fill('Activity');
  await page.locator('#reviewCityFilter').selectOption('Paris');
  await page.locator('#reviewSortFilter').selectOption({ index: 1 });
  await page.evaluate(() => {
    state.arrangeUnplaced = { Paris: [{ id: 'A', name: 'Left over' }] };
    state.lastFinalizeLocks = { Paris: [{ activity: { id: 'A' } }] };
    state.attachmentsByItem = { A: [{ id: 1 }] };
    state.reviewCardFlips = { A: true };
    state.keptDraftId = 'draft-1';
  });
  await goTo(page, 'Setup');
}

for (const [name, open] of Object.entries(WAYS)) {
  test(`${name} leaves nothing of the trip open before`, async () => {
    planner.saveTrip(SAVED);
    await freshPage();
    await open();
    const clean = await wholeTrip();
    await page.close();
    await freshPage();
    await fillInAnotherTrip();
    await open();
    assert.deepEqual(await wholeTrip(), clean);
  });
}

async function ask(message) {
  if (!await page.locator('#chatInput').isVisible()) await page.locator('#chatBubble').click();
  await page.locator('#chatInput').fill(message);
  await page.locator('#chatSend').click();
}
const shownChat = () => page.locator('#chatMessages').innerText();

test('every trip has its own chat, and gets it back', async () => {
  planner.saveTrip(SAVED);
  await freshPage();
  await WAYS['resuming the draft']();
  await ask('Draft question');
  await page.locator('#chatMessages', { hasText: 'Reply to Draft question' }).waitFor();
  await page.locator('#chatClose').click();
  await goTo(page, 'Setup');
  await WAYS['starting a new trip']();
  await ask('New question');
  await page.locator('#chatMessages', { hasText: 'Reply to New question' }).waitFor();
  assert.doesNotMatch(await shownChat(), /Draft question/);
  assert.deepEqual(Object.values(chats).map((messages) => messages.length), [2, 2], 'two sessions on the server');
  await page.locator('#chatClose').click();
  await WAYS['resuming the draft']();
  await page.locator('#chatBubble').click();
  await page.locator('#chatMessages', { hasText: 'Reply to Draft question' }).waitFor();
  assert.doesNotMatch(await shownChat(), /New question/);
});

test('a chat reply that arrives late stays with its own trip', async () => {
  planner.saveTrip(SAVED);
  const answer = planner.stubs['/api/chat/message'];
  let release;
  planner.stubs['/api/chat/message'] = (req, res) => { release = () => answer(req, res); };
  try {
    await freshPage();
    await WAYS['resuming the draft']();
    await ask('Slow question');
    await page.waitForTimeout(200);
    await page.locator('#chatClose').click();
    await goTo(page, 'Setup');
    await WAYS['opening a saved trip']();
    release();
    await page.waitForTimeout(300);
    assert.doesNotMatch(await page.locator('#chatMessages').textContent(), /Slow question/);
  } finally {
    planner.stubs['/api/chat/message'] = answer;
  }
});

test('a draft keeps its own scheduling preferences', async () => {
  planner.saveTrip({ ...SAVED, schedulingPrefs: { ...PREFS, dayStartTime: '05:00' } });
  await freshPage();
  await WAYS['opening a saved trip']();
  await goTo(page, 'Setup');
  await WAYS['resuming the draft']();
  assert.equal(await page.evaluate(() => state.schedulingPrefs.dayStartTime), '07:00');
  await goTo(page, 'Setup');
  await page.locator('#step1 .save-progress-btn').click();
  await page.reload();
  await page.locator('#resumeTripsList [data-resume-draft]').click();
  assert.equal(await page.evaluate(() => state.schedulingPrefs.dayStartTime), '07:00');
});

test('reopening a trip from Finalize lists its open bookings as they are', async () => {
  const listed = { type: 'activity', name: 'Activity S', activityId: 'S' };
  planner.saveTrip({ ...SAVED, reviewed: { S: { approved: null } }, bookingChecklist: { checklist: [listed] } });
  await freshPage();
  await WAYS['opening a saved trip']();
  await page.evaluate(() => loadItineraryById(state.currentItineraryId));
  assert.doesNotMatch(await page.locator('#finOpenList').textContent(), /Activity S/);
});

test('a share link that fails to open can be reloaded', async () => {
  const { id } = planner.saveTrip(SAVED);
  planner.stubs[`/api/itinerary/${id}`] = (_req, res) => res.status(500).json({});
  try {
    page = await planner.openPlanner(context, `?itinerary=${id}`);
    await page.locator('#errorBanner', { hasText: 'Reload the page' }).waitFor();
  } finally {
    delete planner.stubs[`/api/itinerary/${id}`];
  }
  await page.reload();
  await page.getByText('Activity S').locator('visible=true').first().waitFor();
});

test('a draft keeps its chat once it becomes a saved trip', async () => {
  await freshPage();
  await WAYS['resuming the draft']();
  await ask('Draft question');
  await page.locator('#chatMessages', { hasText: 'Reply to Draft question' }).waitFor();
  await page.locator('#chatClose').click();
  await page.evaluate(() => generateItinerary());
  await page.locator('#step4.active').waitFor();
  await page.reload();
  await openTrip(page, 'My draft');
  await page.locator('#chatMessages', { hasText: 'Reply to Draft question' }).waitFor({ state: 'attached' });
});

test('deleting a draft that another tab already removed does nothing', async () => {
  await freshPage();
  await row('My draft').getByText('Delete').click();
  await page.evaluate(() => localStorage.removeItem('travelplanner_snapshot'));
  await page.locator('#confirmYes').click();
  await row('My draft').waitFor({ state: 'detached' });
});
