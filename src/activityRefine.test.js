const test = require('node:test');
const assert = require('node:assert/strict');
const { applyCostShapeToUpdates } = require('./routes/activities');
const { groundChangedVenue, CLASSIFIED_FIELDS, TRAVELLER_FIELDS } = require('./services/changeVenue');
const { normalizeActivity } = require('./claude');

const nestedActivity = () => ({
  name: 'Fancy Dinner',
  cost: { estimated_usd: 120, type: 'per_person' }
});

const legacyActivity = () => ({
  name: 'Fancy Dinner',
  estimated_cost_usd: 120,
  cost_type: 'per_person'
});

test('nested activity + top-level update folds into cost object', () => {
  const updates = applyCostShapeToUpdates(nestedActivity(), { estimated_cost_usd: 45 });
  assert.deepEqual(updates.cost, { estimated_usd: 45, type: 'per_person' });
  assert.equal(updates.estimated_cost_usd, undefined);
  assert.equal(updates.cost_type, undefined);
});

test('nested activity + top-level update with cost_type carries the new type', () => {
  const updates = applyCostShapeToUpdates(nestedActivity(), { estimated_cost_usd: 45, cost_type: 'per_group' });
  assert.deepEqual(updates.cost, { estimated_usd: 45, type: 'per_group' });
});

test('nested activity + nested update is left as-is', () => {
  const updates = applyCostShapeToUpdates(nestedActivity(), { cost: { estimated_usd: 45, type: 'per_person' } });
  assert.deepEqual(updates.cost, { estimated_usd: 45, type: 'per_person' });
});

test('legacy activity + nested update folds into top-level fields', () => {
  const updates = applyCostShapeToUpdates(legacyActivity(), { cost: { estimated_usd: 45, type: 'per_group' } });
  assert.equal(updates.estimated_cost_usd, 45);
  assert.equal(updates.cost_type, 'per_group');
  assert.equal(updates.cost, undefined);
});

test('legacy activity + nested update without type falls back to activity cost_type', () => {
  const updates = applyCostShapeToUpdates(legacyActivity(), { cost: { estimated_usd: 45 } });
  assert.equal(updates.estimated_cost_usd, 45);
  assert.equal(updates.cost_type, 'per_person');
});

test('legacy activity + top-level update is left as-is', () => {
  const updates = applyCostShapeToUpdates(legacyActivity(), { estimated_cost_usd: 45 });
  assert.equal(updates.estimated_cost_usd, 45);
  assert.equal(updates.cost, undefined);
});

test('update with no cost fields is untouched', () => {
  const updates = applyCostShapeToUpdates(nestedActivity(), { name: 'Cheap Eats', why_it_fits: 'budget' });
  assert.deepEqual(updates, { name: 'Cheap Eats', why_it_fits: 'budget' });
});

test('non-numeric cost values are ignored', () => {
  const updates = applyCostShapeToUpdates(nestedActivity(), { estimated_cost_usd: 'free' });
  assert.equal(updates.cost, undefined);
  assert.equal(updates.estimated_cost_usd, 'free');
});

const oldVenue = {
  name: 'Old Bistro',
  venue_name: 'Old Bistro, Paris',
  place_id: 'OLDID',
  imageUrl: 'OLDPHOTO',
  price_level: 3,
  opening_hours: '18:00-23:00',
  start_location: '1 Old Street',
  start_latitude: 48.85,
  start_longitude: 2.35,
  timing: { duration_minutes: 90, opening_hours: '18:00-23:00' },
  location: { name: 'Old Bistro', address: '1 Old Street', lat: 48.85, lng: 2.35 }
};

async function refine(activity, updates, enrich) {
  const before = structuredClone(activity);
  await groundChangedVenue(activity, updates, 'Paris', enrich);
  assert.deepEqual(activity, before, 'the original is not changed');
  return { ...activity, ...updates };
}

test('a renamed activity keeps nothing of the old venue when the new one is not found', async () => {
  const renamed = await refine(oldVenue, { name: 'New Cafe' }, async () => {});
  assert.deepEqual(renamed.location, { name: 'New Cafe', address: '', lat: null, lng: null });
  assert.equal(renamed.timing.duration_minutes, 90);
  assert.doesNotMatch(JSON.stringify(renamed), /old|48\.85|2\.35|18:00/i);
});

test('a renamed activity takes on the venue that was found', async () => {
  const renamed = await refine(oldVenue, { name: 'New Cafe' }, async ([a]) => {
    assert.equal(a.venue_name, 'New Cafe');
    Object.assign(a.location, { lat: 48.9, lng: 2.4 });
    Object.assign(a.timing, { opening_hours: '08:00-16:00' });
    Object.assign(a, { opening_hours: '08:00-16:00', price_level: 1, imageUrl: 'NEWPHOTO' });
  });
  assert.equal(renamed.location.lat, 48.9);
  assert.equal(renamed.timing.opening_hours, '08:00-16:00');
  assert.equal(renamed.price_level, 1);
  assert.equal(renamed.imageUrl, 'NEWPHOTO');
  assert.equal(renamed.place_id, null);
});

test('a renamed activity without a venue stays without one', async () => {
  const walk = { name: 'Canal walk', venue_name: null, location: { address: '', lat: 1, lng: 2 } };
  const renamed = await refine(walk, { name: 'Free sunset walk', opening_hours: '18:00-22:00' }, async ([a]) => assert.equal(a.venue_name, null));
  assert.equal(renamed.venue_name, null);
  assert.equal(renamed.location.name, 'Free sunset walk');
  assert.equal(renamed.opening_hours, '18:00-22:00');
});

test('a new venue under the same label clears the old one', async () => {
  const swapped = await refine(oldVenue, { venue_name: 'Taberna Nueva, Paris' }, async () => {});
  assert.equal(swapped.name, 'Old Bistro');
  assert.deepEqual(swapped.location, { name: 'Taberna Nueva, Paris', address: '', lat: null, lng: null });
  assert.doesNotMatch(JSON.stringify({ ...swapped, name: '' }), /old|48\.85|2\.35|18:00/i);
});

test('nothing but the traveller\'s own fields survives a change of venue', async () => {
  const generated = Object.keys(normalizeActivity({ name: 'x' }));
  assert.deepEqual(generated.filter((field) => !CLASSIFIED_FIELDS.has(field)), [], 'classify these in changeVenue.js');

  const everyField = Object.fromEntries([...CLASSIFIED_FIELDS].map((field) => [field, 'STALE']));
  const old = { ...everyField, timing: { opening_hours: 'STALE' }, location: { name: 'STALE', address: 'STALE', lat: 1, lng: 2 } };
  const swapped = await refine(old, { venue_name: 'New Cafe' }, async () => {});
  const stale = Object.keys(swapped).filter((field) => JSON.stringify(swapped[field])?.includes('STALE'));
  // The refine route rebuilds the booking fields after this step.
  assert.deepEqual(stale.sort(), [...TRAVELLER_FIELDS, 'booking', 'booking_type', 'booking_links'].sort());
});

test('advice written for the new venue is kept', async () => {
  const swapped = await refine(oldVenue, { venue_name: 'New Cafe', insider_tips: 'Sit outside' }, async () => {});
  assert.equal(swapped.insider_tips, 'Sit outside');
  assert.equal(swapped.pitfall, '');
});

test('a venue the model removed stays removed', async () => {
  for (const venue_name of [null, '']) {
    const walk = await refine(oldVenue, { name: 'Free sunset walk', venue_name }, async ([a]) => assert.equal(a.venue_name, null));
    assert.equal(walk.venue_name, null);
    assert.equal(walk.place_id, null);
  }
  const sameText = { ...oldVenue, venue_name: oldVenue.name };
  assert.equal((await refine(sameText, { venue_name: null }, async () => {})).place_id, null);
});

test('a new label for the same venue keeps its details and skips the lookup', async () => {
  const lookup = async () => assert.fail('looked up');
  for (const updates of [{ name: 'Late dinner', venue_name: oldVenue.venue_name }, { why_it_fits: 'cheap' }]) {
    const relabelled = await refine(oldVenue, updates, lookup);
    assert.deepEqual(relabelled.location, oldVenue.location);
    assert.equal(relabelled.place_id, 'OLDID');
  }
});
