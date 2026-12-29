const fs = require('fs');
const os = require('os');
const path = require('path');
const express = require('express');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const USER_ID = 'browser-test';

// The stores write next to the source, so each run serves the live code from its own copy.
function copyApp() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'planner-'));
  process.on('exit', () => fs.rmSync(dir, { recursive: true }));
  for (const name of ['src', 'shared', 'public']) fs.cpSync(path.join(ROOT, name), path.join(dir, name), { recursive: true });
  fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(dir, 'node_modules'));
  return dir;
}

function serve(dir, stubs) {
  const app = express();
  app.use(express.json({ limit: '5mb' }));
  app.use((req, _res, next) => {
    req.auth = () => ({ userId: USER_ID });
    next();
  });
  app.get(['/plan', '/plan/:step'], (_req, res) => res.sendFile(path.join(dir, 'public', 'planner.html')));
  app.use(express.static(path.join(dir, 'public')));
  app.use('/shared', express.static(path.join(dir, 'shared')));
  app.use((req, res, next) => (stubs[req.path] ? stubs[req.path](req, res, next) : next()));
  app.get('/api/chat/session/:id', async (req, res) => res.json({ history: await stubs.chatHistory?.(req.params.id) || [] }));
  const itineraryRoutes = require(path.join(dir, 'src', 'routes', 'itinerary'));
  itineraryRoutes.registerPublic(app);
  itineraryRoutes.register(app);
  app.use('/api', (_req, res) => res.json({}));
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => resolve(server));
  });
}

function signIn() {
  window.Clerk = {
    load: async () => {},
    user: { id: 'browser-test', primaryEmailAddress: { emailAddress: 'traveller@example.test' } },
    session: { getToken: async () => 'token' }
  };
}

// Runs the planner against stubbed AI, Google and Clerk. `stubs` maps an API path to a handler and can
// be changed while a test runs.
async function startPlanner() {
  const dir = copyApp();
  const stubs = {
    '/api/auth/entitlement': (_req, res) => res.json({ entitled: true }),
    '/api/userdata': (_req, res) => res.json({ data: { profiles: { activeId: 'me', profiles: [{ id: 'me', name: 'Me' }] } } })
  };
  const server = await serve(dir, stubs);
  server.unref(); // or a browser that will not start leaves the test run hanging
  const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  const store = require(path.join(dir, 'src', 'itineraryStore'));
  const pageErrors = [];

  return {
    stubs,
    pageErrors,
    stubChatHistory: (historyOf) => { stubs.chatHistory = historyOf; },
    saveTrip: (trip, userId = USER_ID) => store.saveItinerary(trip, userId),
    clearTrips: () => store.listItineraries(USER_ID).forEach(({ id }) => store.deleteItinerary(id, USER_ID)),
    async newVisitor({ draft } = {}) {
      const localStorage = draft ? [{ name: 'travelplanner_snapshot', value: JSON.stringify(draft) }] : [];
      const context = await browser.newContext({
        viewport: { width: 1400, height: 1000 },
        reducedMotion: 'reduce', // panels slide in, and a card grabbed by its edge would move away
        storageState: { cookies: [], origins: [{ origin, localStorage }] }
      });
      context.setDefaultTimeout(10000);
      await context.addInitScript(signIn);
      await context.route((url) => url.origin !== origin, (route) => route.abort());
      context.on('page', (page) => page.on('pageerror', (error) => pageErrors.push(error.message)));
      return context;
    },
    async openPlanner(context, query = '') {
      const page = await context.newPage();
      await page.goto(`${origin}/plan${query}`);
      await page.locator('#citiesContainer > *').first().waitFor({ state: 'attached' });
      return page;
    },
    async close() {
      await browser.close();
      server.closeAllConnections();
      server.close();
    }
  };
}

const activity = (id) => ({
  id,
  name: `Activity ${id}`,
  city: 'Paris',
  type: 'tour',
  timing: { duration_minutes: 60 },
  booking: { type: 'required', links: [] }
});

// Paris, 1 to 4 May 2027, with approved activities on 2 May at the given times.
function parisTrip(times, overrides) {
  const dates = ['2027-05-01', '2027-05-02', '2027-05-03', '2027-05-04'];
  const ids = Object.keys(times);
  return {
    tripName: 'Paris',
    cities: [{ name: 'Paris', startDate: dates[0], endDate: dates.at(-1), latitude: 48.85, longitude: 2.35 }],
    days: dates.map((date) => ({ id: `Paris-${date}`, city: 'Paris', date })),
    activities: ids.map(activity),
    reviewed: Object.fromEntries(ids.map((id) => [id, { approved: true }])),
    placements: Object.fromEntries(ids.map((id) => [id, { dayId: 'Paris-2027-05-02', ...times[id] }])),
    ...overrides
  };
}

const goTo = (page, step) => page.locator('#stepIndicator .step', { hasText: step }).click();

async function openTrip(page, tripName) {
  await page.locator('#resumeTripsModal .saved-itinerary-item', { hasText: tripName }).getByText('Open', { exact: true }).click();
  await page.locator('#step4.active').waitFor();
}

// `grip` turns the card's size into the point to press; `to` turns its place on the page into where to let go.
async function drag(page, card, grip, to) {
  await card.hover({ position: grip(await card.boundingBox()) });
  const target = await to(await card.boundingBox());
  await page.mouse.down();
  await page.waitForTimeout(150); // a resize starts only after a 100 ms hold
  await page.mouse.move(target.x, target.y, { steps: 10 });
  await page.waitForTimeout(50); // the drop target is worked out on the next frame
  await page.mouse.up();
}

module.exports = { startPlanner, parisTrip, goTo, openTrip, drag };
