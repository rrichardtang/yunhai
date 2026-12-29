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
});
after(() => planner?.close());
beforeEach(async () => {
  chats = {};
  planner.stubChatHistory((sessionId) => chats[sessionId] || []);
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

// Holds back the next answer of a stub until it is released.
function hold(path) {
  const answer = planner.stubs[path];
  let release;
  const asked = new Promise((resolve) => {
    planner.stubs[path] = (req, res, next) => {
      if (req.method === 'GET') return next();
      release = () => (answer ? answer(req, res, next) : next());
      if (answer) planner.stubs[path] = answer;
      else delete planner.stubs[path];
      return resolve();
    };
  });
  return { asked, release: () => release() };
}
const slowHistory = (ms) => planner.stubChatHistory(async (sessionId) => {
  const seen = [...(chats[sessionId] || [])];
  await new Promise((resolve) => { setTimeout(resolve, ms); });
  return seen;
});
const canSend = async () => {
  await page.locator('#chatInput').fill('Next question');
  return page.locator('#chatSend').isEnabled();
};
const messagesShown = () => page.evaluate(() => state.chatHistory.map(({ content }) => content));

for (const [name, slot] of [['resuming the draft', 'draft'], ['opening a saved trip', 'saved']]) {
  test(`a question asked right after ${name}, before its chat has loaded, is answered`, async () => {
    planner.saveTrip(SAVED);
    await freshPage();
    slowHistory(700);
    await WAYS[name]();
    await ask(`Early ${slot}`);
    await page.waitForTimeout(1200);
    assert.deepEqual(await messagesShown(), [`Early ${slot}`, `Reply to Early ${slot}`]);
    assert.equal(await canSend(), true);
  });
}

test('a reply still shows up after leaving its trip and coming back', async () => {
  planner.saveTrip(SAVED);
  await freshPage();
  await WAYS['resuming the draft']();
  const { asked, release } = hold('/api/chat/message');
  await ask('Slow question');
  await asked;
  await page.locator('#chatClose').click();
  await goTo(page, 'Setup');
  await WAYS['opening a saved trip']();
  await goTo(page, 'Setup');
  await WAYS['resuming the draft']();
  await page.waitForTimeout(200);
  assert.equal(await page.evaluate(() => state.chatLoading), true);
  release();
  await page.waitForFunction(() => !state.chatLoading);
  assert.ok((await messagesShown()).includes('Reply to Slow question'));
  await page.locator('#chatBubble').click();
  assert.equal(await canSend(), true);
});

test('text typed but not sent does not move to the next trip', async () => {
  planner.saveTrip(SAVED);
  await freshPage();
  await WAYS['resuming the draft']();
  await page.locator('#chatBubble').click();
  await page.locator('#chatInput').fill('Half a question');
  await page.locator('#chatClose').click();
  await goTo(page, 'Setup');
  await WAYS['opening a saved trip']();
  assert.equal(await page.locator('#chatInput').inputValue(), '');
});

test('a share link opens in the reading view without waiting for its chat', async () => {
  const { id } = planner.saveTrip(SAVED);
  slowHistory(1500);
  page = await planner.openPlanner(context, `?itinerary=${id}`);
  await page.waitForFunction(() => state.currentItineraryId);
  assert.equal(await page.evaluate(() => state.viewMode), 'itinerary');
  await page.evaluate(() => setViewMode('planning'));
  await page.waitForTimeout(1800);
  assert.equal(await page.evaluate(() => state.viewMode), 'planning');
});

test('a trip deleted elsewhere keeps its chat after saving and reloading', async () => {
  await context.close();
  context = await planner.newVisitor();
  planner.saveTrip(SAVED);
  page = await planner.openPlanner(context);
  await openTrip(page, 'Saved trip');
  await ask('Before it was deleted');
  await page.locator('#chatMessages', { hasText: 'Reply to Before' }).waitFor();
  await page.locator('#chatClose').click();
  planner.clearTrips();
  await page.locator('#step4 .save-progress-btn').click();
  await page.waitForFunction(() => !state.currentItineraryId);
  await page.reload();
  await page.locator('#resumeTripsList [data-resume-draft]').click();
  await page.locator('#chatMessages', { hasText: 'Reply to Before' }).waitFor({ state: 'attached' });
});

test('opening another trip while Finalize is saving keeps both trips', async () => {
  const { id } = planner.saveTrip(SAVED);
  await freshPage();
  await WAYS['resuming the draft']();
  await goTo(page, 'Setup');
  const { asked, release } = hold('/api/itinerary');
  await page.evaluate(() => { generateItinerary(); });
  await asked;
  await WAYS['opening a saved trip']();
  release();
  await page.locator('#myTripsList .draft-item').waitFor({ state: 'detached' });
  assert.equal(await page.evaluate(() => state.currentItineraryId), id);
  await goTo(page, 'Setup');
  await page.locator('#step1 .save-progress-btn').click();
  await page.waitForTimeout(300);
  const trips = await page.evaluate(async () => (await (await fetch('/api/itineraries')).json()).itineraries.map(({ tripName }) => tripName));
  assert.deepEqual(trips.sort(), ['My draft', 'Saved trip']);
  await openAfterReload('My draft');
  assert.equal(await page.evaluate(() => state.activities[0].name), 'Activity D');
});

async function openAfterReload(name) {
  await page.reload();
  await openTrip(page, name);
}

test('a trip that loads slowly does not disturb one opened after it', async () => {
  const { id } = planner.saveTrip({ ...SAVED, tripName: 'Slow trip' });
  planner.saveTrip(SAVED);
  planner.stubs[`/api/itinerary/${id}/attachments`] = (_req, res) => setTimeout(() => res.json({ attachments: [{ id: 'x', activityId: 'D' }] }), 800);
  try {
    await freshPage();
    await row('Slow trip').getByText('Open', { exact: true }).click();
    await page.locator('#step4.active').waitFor();
    await goTo(page, 'Setup');
    await WAYS['resuming the draft']();
    await page.waitForTimeout(1200);
    assert.deepEqual(await page.evaluate(() => [state.tripName, state.step, state.attachmentsByItem]), ['My draft', 2, {}]);
  } finally {
    delete planner.stubs[`/api/itinerary/${id}/attachments`];
  }
});

test('of two trips opened quickly, the last one clicked stays open', async () => {
  const slow = planner.saveTrip({ ...SAVED, tripName: 'Slow trip' });
  planner.saveTrip(SAVED);
  await freshPage();
  await page.route(`**/api/itinerary/${slow.id}`, async (route) => {
    await new Promise((resolve) => { setTimeout(resolve, 600); });
    await route.continue();
  });
  await row('Slow trip').getByText('Open', { exact: true }).click();
  await row('Saved trip').getByText('Open', { exact: true }).click();
  await page.waitForTimeout(1200);
  assert.equal(await page.evaluate(() => state.tripName), 'Saved trip');
});

test('an activity still being added does not follow into another trip', async () => {
  planner.saveTrip(SAVED);
  planner.stubs['/api/activity/add'] = (_req, res) => res.json({ activity: { name: 'Late', city: 'Paris', type: 'tour' } });
  planner.stubs['/api/places/resolve'] = (_req, res) => res.json({ placeId: 'p', name: 'Late' });
  await freshPage();
  await WAYS['resuming the draft']();
  const { asked, release } = hold('/api/activity/add');
  await page.locator('.add-activity-card').first().click();
  await page.locator('#addActivityName').fill('Late');
  await page.locator('#addActivitySubmit').click();
  await asked;
  await goTo(page, 'Setup');
  await WAYS['opening a saved trip']();
  release();
  await page.waitForTimeout(400);
  assert.deepEqual(await page.evaluate(() => [state.activities.length, Object.keys(state.reviewed)]), [1, ['S']]);
});

const storedTrips = () => page.evaluate(async () => {
  const { itineraries } = await (await fetch('/api/itineraries')).json();
  const trips = await Promise.all(itineraries.map(async ({ id }) => (await (await fetch(`/api/itinerary/${id}`)).json()).itinerary));
  return trips.map(({ tripName, tripBudget }) => [tripName, tripBudget ?? null]).sort();
});
async function saveBudget(value) {
  await page.locator('#tripBudget').fill(String(value));
  await page.locator('#step1 .save-progress-btn').click();
}
const settled = () => page.waitForFunction(() => !savingTrips.size);

for (const comeBack of [false, true]) {
  test(`changes saved while Finalize is still saving are kept (${comeBack ? 'same trip resumed' : 'another trip opened'})`, async () => {
    planner.saveTrip(SAVED);
    await freshPage();
    await WAYS['resuming the draft']();
    const { asked, release } = hold('/api/itinerary');
    await page.evaluate(() => { generateItinerary(); });
    await asked;
    await goTo(page, 'Setup');
    if (comeBack) {
      await WAYS['resuming the draft']();
      await goTo(page, 'Setup');
    }
    await saveBudget(4321);
    if (!comeBack) await WAYS['opening a saved trip']();
    release();
    await settled();
    await page.waitForTimeout(200);
    assert.deepEqual(await storedTrips(), [['My draft', 4321], ['Saved trip', null]]);
    if (!comeBack) return;
    assert.equal(await page.evaluate(() => state.step), 1, 'the page stays where the user went');
    await saveBudget(5000);
    await page.waitForTimeout(200);
    assert.deepEqual(await storedTrips(), [['My draft', 5000], ['Saved trip', null]]);
  });
}

test('pressing Finalize twice saves the trip once', async () => {
  await freshPage();
  await WAYS['resuming the draft']();
  await page.locator('#continueArrangeBtn').click();
  await page.locator('#step3.active').waitFor();
  await page.locator('#generateBtn').dblclick();
  await page.locator('#step4.active').waitFor();
  await settled();
  assert.deepEqual(await storedTrips(), [['My draft', 700]]);
});

test('a reply the server had already stored is not shown twice', async () => {
  planner.saveTrip(SAVED);
  await freshPage();
  await WAYS['resuming the draft']();
  let release;
  const answer = planner.stubs['/api/chat/message'];
  const asked = new Promise((resolve) => {
    planner.stubs['/api/chat/message'] = (req, res) => {
      answer(req, { json: (body) => { release = () => res.json(body); } });
      resolve();
    };
  });
  try {
    await ask('Q');
    await asked;
    await page.locator('#chatClose').click();
    await goTo(page, 'Setup');
    await WAYS['opening a saved trip']();
    await goTo(page, 'Setup');
    await WAYS['resuming the draft']();
    await page.waitForFunction(() => state.chatHistory.length === 2);
    release();
    await page.waitForFunction(() => !state.chatLoading);
    assert.deepEqual(await messagesShown(), ['Q', 'Reply to Q']);
  } finally {
    planner.stubs['/api/chat/message'] = answer;
  }
});

test('a trip that fails to load says nothing once another one is open', async () => {
  const slow = planner.saveTrip({ ...SAVED, tripName: 'Slow trip' });
  planner.saveTrip(SAVED);
  await freshPage();
  await page.route(`**/api/itinerary/${slow.id}`, async (route) => {
    await new Promise((resolve) => { setTimeout(resolve, 400); });
    await route.abort();
  });
  await row('Slow trip').getByText('Open', { exact: true }).click();
  await WAYS['opening a saved trip']();
  await page.waitForTimeout(700);
  assert.equal(await page.locator('#errorBanner').count(), 0);
});

test('a trip whose files load slowly does not pull the user back to Finalize', async () => {
  const { id } = planner.saveTrip(SAVED);
  planner.stubs[`/api/itinerary/${id}/attachments`] = (_req, res) => setTimeout(() => res.json({ attachments: [{ id: 'x', activityId: 'S' }] }), 600);
  try {
    await freshPage();
    await row('Saved trip').getByText('Open', { exact: true }).click();
    await page.waitForFunction(() => state.tripName === 'Saved trip');
    await goTo(page, 'Setup');
    await page.waitForFunction(() => state.attachmentsByItem.S);
    await page.waitForTimeout(200);
    assert.equal(await page.evaluate(() => state.step), 1);
  } finally {
    delete planner.stubs[`/api/itinerary/${id}/attachments`];
  }
});

test('a second press of Finalize does not save over a trip reopened since', async () => {
  const { id } = planner.saveTrip(SAVED);
  await freshPage();
  await WAYS['opening a saved trip']();
  let releaseFirst;
  let puts = 0;
  await page.route(`**/api/itinerary/${id}`, async (route) => {
    if (route.request().method() !== 'PUT') return route.continue();
    puts += 1;
    if (puts === 1) await new Promise((resolve) => { releaseFirst = resolve; });
    return route.continue();
  });
  await page.evaluate(() => { generateItinerary(); generateItinerary(); });
  await page.waitForTimeout(150);
  await goTo(page, 'Setup');
  await WAYS['opening a saved trip']();
  await page.waitForTimeout(150);
  releaseFirst();
  await settled();
  await page.waitForTimeout(200);
  assert.equal(puts, 1);
});
