const { asyncHandler } = require('../middleware/asyncHandler');
const { getAuthedUserId, parseUserId } = require('../middleware/auth');
const { getItineraryById } = require('../itineraryStore');
const {
  buildCalendarItems,
  getGoogleOAuthConfig,
  isGoogleConfigured,
  getUserGoogleToken,
  connectGoogleAccount,
  getValidAccessToken,
  getSyncedEvents,
  syncItems,
  detectConflicts
} = require('../calendarSync');
const { buildItineraryIcs } = require('../services/calendarIcs');

const activeSyncs = new Set();

function register(app) {
  app.get('/api/calendar/google/auth-url', (req, res) => {
    if (!isGoogleConfigured()) {
      return res.status(503).json({ error: 'Google OAuth not configured. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.' });
    }

    const userId = parseUserId(getAuthedUserId(req));
    const { clientId, redirectUri } = getGoogleOAuthConfig();
    const state = Buffer.from(JSON.stringify({ userId, ts: Date.now() })).toString('base64url');
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      access_type: 'offline',
      prompt: 'consent',
      scope: 'https://www.googleapis.com/auth/calendar.events',
      state
    });
    return res.json({ authUrl: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}` });
  });

  app.get('/api/calendar/google/status', (req, res) => {
    const userId = parseUserId(getAuthedUserId(req));
    const token = getUserGoogleToken(userId);
    return res.json({ connected: Boolean(token?.accessToken) });
  });

  app.get('/api/calendar/google/oauth/callback', asyncHandler(async (req, res) => {
    try {
      const code = String(req.query.code || '').trim();
      const stateRaw = String(req.query.state || '').trim();
      if (!code || !stateRaw) return res.status(400).send('Missing code/state');
      if (!isGoogleConfigured()) return res.status(503).send('Google OAuth not configured');

      const parsedState = JSON.parse(Buffer.from(stateRaw, 'base64url').toString('utf8'));
      const userId = String(parsedState?.userId || '').trim();
      if (!userId || userId !== parseUserId(getAuthedUserId(req))) return res.status(400).send('Invalid OAuth state');

      await connectGoogleAccount(userId, code);
      return res.send('Google Calendar connected. You can close this tab and return to TravelPlanner.');
    } catch (error) {
      return res.status(500).send(`OAuth callback failed: ${error.message || 'unknown error'}`);
    }
  }));

  app.post('/api/itinerary/:id/calendar/google/precheck', asyncHandler(async (req, res) => {
    try {
      const userId = parseUserId(getAuthedUserId(req));
      const itinerary = getItineraryById(req.params.id, userId);
      if (!itinerary) return res.status(404).json({ error: 'Itinerary not found' });

      await getValidAccessToken(userId);

      const metadataMode = String(req.body?.metadataMode || 'compact').toLowerCase() === 'full' ? 'full' : 'compact';
      const items = buildCalendarItems(itinerary, { metadataMode });
      const ownEventIds = new Set(Object.values(getSyncedEvents(userId, itinerary.id)).map((e) => e.eventId));
      const conflicts = await detectConflicts({ userId, items, ownEventIds });
      return res.json({ ok: true, conflictCount: conflicts.length, conflicts });
    } catch (error) {
      return res.status(error.statusCode || 500).json({ error: error.message || 'Conflict check failed' });
    }
  }));

  app.post('/api/itinerary/:id/calendar/google/sync', asyncHandler(async (req, res) => {
    try {
      const userId = parseUserId(getAuthedUserId(req));
      const itinerary = getItineraryById(req.params.id, userId);
      if (!itinerary) return res.status(404).json({ error: 'Itinerary not found' });

      await getValidAccessToken(userId);

      const metadataMode = String(req.body?.metadataMode || 'compact').toLowerCase() === 'full' ? 'full' : 'compact';
      const items = buildCalendarItems(itinerary, { metadataMode });

      if (activeSyncs.has(itinerary.id)) return res.status(409).json({ error: 'This trip is already syncing' });
      activeSyncs.add(itinerary.id);
      const counts = await syncItems({ userId, itineraryId: itinerary.id, items })
        .finally(() => activeSyncs.delete(itinerary.id));
      return res.json({ ok: true, total: items.length, ...counts, metadataMode });
    } catch (error) {
      return res.status(error.statusCode || 500).json({ error: error.message || 'Google Calendar sync failed' });
    }
  }));

  app.get('/api/itinerary/:id/calendar.ics', (req, res) => {
    const userId = parseUserId(getAuthedUserId(req));
    const itinerary = getItineraryById(req.params.id, userId);
    if (!itinerary) return res.status(404).json({ error: 'Itinerary not found' });

    const metadataMode = String(req.query.metadata || 'compact').toLowerCase() === 'full' ? 'full' : 'compact';
    const ics = buildItineraryIcs(itinerary, { metadataMode });
    const safeName = String(itinerary.tripName || 'itinerary').replace(/[^a-z0-9-_]+/gi, '-').replace(/-+/g, '-').toLowerCase();
    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName || 'itinerary'}.ics"`);
    return res.send(ics);
  });
}

module.exports = { register };
