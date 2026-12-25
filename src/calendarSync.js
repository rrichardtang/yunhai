const path = require('path');
const tzLookup = require('@photostructure/tz-lookup');
const { readJson, writeJson } = require('./services/jsonStore');
const { fetchWithTimeout } = require('./services/fetchWithTimeout');
const { parseClockTime } = require('../shared/timeHelpers');
const { activityLocationLabel } = require('./services/calendarShared');
const { scheduledDays } = require('./services/scheduledDays');

const DATA_DIR = path.join(__dirname, '..', 'data');
const TOKENS_PATH = path.join(DATA_DIR, 'google-calendar-tokens.json');
const SYNC_STATE_PATH = path.join(DATA_DIR, 'calendar-sync-state.json');
const TOKEN_EXPIRY_MARGIN_MS = 5 * 60 * 1000;

function timeZoneFor(day, activity, cities = []) {
  const city = cities.find((c) => c?.name === day.city);
  const [lat, lng] = Number.isFinite(city?.latitude) && Number.isFinite(city?.longitude)
    ? [city.latitude, city.longitude]
    : [activity?.location?.lat, activity?.location?.lng];
  return Number.isFinite(lat) && Number.isFinite(lng)
    ? tzLookup(lat, lng)
    : Intl.DateTimeFormat().resolvedOptions().timeZone;
}

function zonedInstant(date, { hours = 0, minutes = 0 } = {}, timeZone) {
  const [y, m, d] = date.split('-').map(Number);
  const wallClock = Date.UTC(y, m - 1, d, hours, minutes);
  const offsetAt = (ms) => Date.parse(`${new Date(ms).toLocaleString('sv-SE', { timeZone }).replace(' ', 'T')}Z`) - ms;
  return new Date(wallClock - offsetAt(wallClock - offsetAt(wallClock)));
}

function buildCalendarItems(itinerary = {}, { metadataMode = 'compact' } = {}) {
  const items = [];
  for (const day of scheduledDays(itinerary)) {
    const date = String(day?.date || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;

    const activities = Array.isArray(day?.activities) ? day.activities : [];
    for (const activity of activities) {
      const startTime = parseClockTime(activity?.time || activity?.suggested_time || '09:00');
      const durationMinutes = Math.max(30, Math.round(Math.max(0.5, Number(activity?.duration_hours || 1.5)) * 60));
      const timeZone = timeZoneFor(day, activity, itinerary.cities);
      const start = zonedInstant(date, startTime, timeZone);
      const end = new Date(start.getTime() + (durationMinutes * 60 * 1000));

      const title = String(activity?.name || 'Travel activity').trim();
      const location = activityLocationLabel(activity, day);
      const fullDescription = [
        `Type: ${activity?.type || 'activity'}`,
        activity?.why_it_fits ? `Why it fits: ${activity.why_it_fits}` : '',
        activity?.booking_advice ? `Booking advice: ${activity.booking_advice}` : '',
        activity?.pitfall ? `Pitfall: ${activity.pitfall}` : '',
        activity?.confirmationCode ? `Confirmation: ${activity.confirmationCode}` : '',
        activity?.bookingRef ? `Booking ref: ${activity.bookingRef}` : ''
      ].filter(Boolean).join('\n');

      items.push({
        activityId: String(activity?.id || `${date}-${title}`),
        title,
        location,
        start,
        end,
        timeZone,
        description: metadataMode === 'full' ? fullDescription : ''
      });
    }
  }
  return items;
}

function getGoogleOAuthConfig() {
  const clientId = String(process.env.GOOGLE_CLIENT_ID || '').trim();
  const clientSecret = String(process.env.GOOGLE_CLIENT_SECRET || '').trim();
  const redirectUri = String(process.env.GOOGLE_REDIRECT_URI || 'http://localhost:3457/api/calendar/google/oauth/callback').trim();
  return { clientId, clientSecret, redirectUri };
}

function isGoogleConfigured() {
  const cfg = getGoogleOAuthConfig();
  return Boolean(cfg.clientId && cfg.clientSecret);
}

function getTokenStore() {
  return readJson(TOKENS_PATH, { byUser: {} });
}

function getUserGoogleToken(userId) {
  const store = getTokenStore();
  return store.byUser?.[userId] || null;
}

function setUserGoogleToken(userId, token) {
  const store = getTokenStore();
  store.byUser = store.byUser || {};
  store.byUser[userId] = token;
  writeJson(TOKENS_PATH, store);
}

function readSyncState() {
  return readJson(SYNC_STATE_PATH, { byUser: {} });
}

function getSyncedEvents(userId, itineraryId) {
  return readSyncState().byUser?.[userId]?.[itineraryId] || {};
}

function setSyncedEvent(userId, itineraryId, activityId, eventId) {
  const state = readSyncState();
  state.byUser = state.byUser || {};
  state.byUser[userId] = state.byUser[userId] || {};
  const events = state.byUser[userId][itineraryId] = state.byUser[userId][itineraryId] || {};
  if (eventId) events[activityId] = { eventId, updatedAt: new Date().toISOString() };
  else delete events[activityId];
  writeJson(SYNC_STATE_PATH, state);
}

async function requestGoogleToken(params) {
  const { clientId, clientSecret } = getGoogleOAuthConfig();
  const response = await fetchWithTimeout('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ ...params, client_id: clientId, client_secret: clientSecret })
  });
  const data = await response.json();
  if (!response.ok) throw Object.assign(new Error(data?.error || 'unknown error'), { statusCode: 502 });
  return {
    accessToken: data.access_token,
    ...(data.refresh_token && { refreshToken: data.refresh_token }),
    tokenType: data.token_type || 'Bearer',
    expiryDate: Date.now() + (Number(data.expires_in || 0) * 1000)
  };
}

async function connectGoogleAccount(userId, code) {
  const { redirectUri } = getGoogleOAuthConfig();
  setUserGoogleToken(userId, await requestGoogleToken({ code, redirect_uri: redirectUri, grant_type: 'authorization_code' }));
}

function disconnectGoogle(userId) {
  setUserGoogleToken(userId, null);
  return Object.assign(new Error('Google Calendar not connected. Please connect it again.'), { statusCode: 401 });
}

async function getValidAccessToken(userId) {
  const token = getUserGoogleToken(userId);
  if (token?.accessToken && Date.now() < token.expiryDate - TOKEN_EXPIRY_MARGIN_MS) return token.accessToken;

  if (token?.refreshToken) {
    try {
      const refreshed = { ...token, ...await requestGoogleToken({ refresh_token: token.refreshToken, grant_type: 'refresh_token' }) };
      setUserGoogleToken(userId, refreshed);
      return refreshed.accessToken;
    } catch (error) {
      if (error.message !== 'invalid_grant') throw error;
    }
  }
  throw disconnectGoogle(userId);
}

async function callGoogleCalendarApi({ userId, method = 'GET', path, body }) {
  const accessToken = await getValidAccessToken(userId);
  const response = await fetchWithTimeout(`https://www.googleapis.com/calendar/v3${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json'
    },
    body: body ? JSON.stringify(body) : undefined
  });

  const text = await response.text();
  const data = text ? (() => { try { return JSON.parse(text); } catch { return { raw: text }; } })() : {};

  if (response.status === 401) throw disconnectGoogle(userId);
  if (!response.ok) {
    const msg = data?.error?.message || data?.raw || `Google Calendar API ${response.status}`;
    const error = new Error(msg);
    error.statusCode = response.status;
    throw error;
  }

  return data;
}

async function changeEventIfPresent(request) {
  try {
    return await callGoogleCalendarApi(request);
  } catch (error) {
    if (error.statusCode === 404 || error.statusCode === 410) return null;
    throw error;
  }
}

async function syncItems({ userId, itineraryId, items }) {
  const synced = getSyncedEvents(userId, itineraryId);
  if (!items.length && Object.keys(synced).length) {
    throw Object.assign(new Error('This trip has no scheduled activities, so your Google Calendar was left unchanged.'), { statusCode: 409 });
  }
  const counts = { created: 0, updated: 0, removed: 0 };
  const eventPath = (eventId) => `/calendars/primary/events/${encodeURIComponent(eventId)}`;

  for (const item of items) {
    const body = {
      status: 'confirmed',
      summary: item.title,
      location: item.location,
      description: item.description,
      start: { dateTime: item.start.toISOString(), timeZone: item.timeZone },
      end: { dateTime: item.end.toISOString(), timeZone: item.timeZone }
    };
    const eventId = synced[item.activityId]?.eventId;
    if (eventId && await changeEventIfPresent({ userId, method: 'PATCH', path: eventPath(eventId), body })) {
      counts.updated += 1;
      continue;
    }
    const created = await callGoogleCalendarApi({ userId, method: 'POST', path: '/calendars/primary/events', body });
    setSyncedEvent(userId, itineraryId, item.activityId, created.id);
    counts.created += 1;
  }

  // Also clears the duplicates left by earlier versions, which keyed records by a content hash.
  const current = new Set(items.map((item) => item.activityId));
  for (const [activityId, { eventId }] of Object.entries(synced)) {
    if (current.has(activityId)) continue;
    await changeEventIfPresent({ userId, method: 'DELETE', path: eventPath(eventId) });
    setSyncedEvent(userId, itineraryId, activityId, null);
    counts.removed += 1;
  }
  return counts;
}

function eventInstant(when, timeZone) {
  if (when?.dateTime) return new Date(when.dateTime).getTime();
  return when?.date ? zonedInstant(when.date, {}, timeZone).getTime() : NaN;
}

async function detectConflicts({ userId, calendarId = 'primary', items = [], ownEventIds = new Set() }) {
  if (!items.length) return [];

  const minStart = new Date(Math.min(...items.map((i) => i.start.getTime()))).toISOString();
  const maxEnd = new Date(Math.max(...items.map((i) => i.end.getTime()))).toISOString();

  const existing = await callGoogleCalendarApi({
    userId,
    path: `/calendars/${encodeURIComponent(calendarId)}/events?singleEvents=true&orderBy=startTime&timeMin=${encodeURIComponent(minStart)}&timeMax=${encodeURIComponent(maxEnd)}&maxResults=2500`
  });

  const existingEvents = (existing?.items || []).filter((event) => !ownEventIds.has(event.id));
  const conflicts = [];

  for (const item of items) {
    const itemStart = item.start.getTime();
    const itemEnd = item.end.getTime();
    for (const event of existingEvents) {
      const existingStart = eventInstant(event?.start, item.timeZone);
      // All-day end.date is exclusive per the Calendar API, so the event ends at midnight of that date
      const existingEnd = eventInstant(event?.end, item.timeZone);
      if (!Number.isFinite(existingStart) || !Number.isFinite(existingEnd)) continue;
      if (itemStart < existingEnd && existingStart < itemEnd) {
        conflicts.push({
          itemTitle: item.title,
          itemStart: item.start.toISOString(),
          itemEnd: item.end.toISOString(),
          existingTitle: event.summary || 'Untitled event',
          existingStart: event?.start?.dateTime || event?.start?.date || '',
          existingEnd: event?.end?.dateTime || event?.end?.date || ''
        });
      }
    }
  }

  return conflicts;
}

module.exports = {
  buildCalendarItems,
  getGoogleOAuthConfig,
  isGoogleConfigured,
  getUserGoogleToken,
  setUserGoogleToken,
  connectGoogleAccount,
  getValidAccessToken,
  getSyncedEvents,
  syncItems,
  detectConflicts
};
