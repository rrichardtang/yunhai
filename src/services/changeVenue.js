const { enrichWithPlaceDetails } = require('./placesEnrich');

// What becomes of each activity field when the activity moves to another venue. Every field must be in
// one of these four lists; lint rule L10 refuses a field that is in none.

// Facts about the old venue, replaced by what Places says about the new one.
const BLANK_VENUE = {
  place_id: null,
  imageUrl: '',
  price_level: null,
  google_rating: null,
  opening_hours: '',
  openingHours: '',
  place_lat: null,
  place_lng: null,
  start_location: '',
  end_location: '',
  start_latitude: null,
  start_longitude: null,
  end_latitude: null,
  end_longitude: null
};
// Text about the old venue, replaced by what the model wrote for the new one.
const VENUE_ADVICE = ['why_it_fits', 'pitfall', 'booking_advice', 'insider_tips', 'smarter_alternative'];
// Worked out below, or by the refine route for the booking fields.
const REBUILT_FIELDS = ['venue_name', 'location', 'timing', 'booking', 'booking_type', 'booking_links'];
// The traveller's plan and bookings, plus cost, type and duration, where a blank would be worse than the
// old value. The refine prompt asks for a new cost.
const KEPT_FIELDS = [
  'id', 'name', 'city', 'type', 'tags', 'experience', 'dedicated_time_block',
  'time', 'suggested_time', 'scheduled_date', 'duration', 'duration_hours',
  'cost', 'cost_type', 'estimated_cost_usd', 'bookingRef', 'confirmationCode',
  'hotel_location', 'hotel_latitude', 'hotel_longitude'
];
const CLASSIFIED_FIELDS = new Set([...Object.keys(BLANK_VENUE), ...VENUE_ADVICE, ...REBUILT_FIELDS, ...KEPT_FIELDS]);

// venue_name identifies the place and name is only a label, so an answer about the venue wins, even
// "none": an activity without a venue must not be given a business's hours. The refine prompt asks for
// venue_name with every new name; if the model leaves it out, the new label is taken as the new place.
function venueAfter(activity, updates) {
  if ('venue_name' in updates) return updates.venue_name || null;
  const renamed = updates.name && updates.name !== activity.name;
  return renamed && activity.venue_name ? updates.name : activity.venue_name || null;
}

// The client lays `updates` over the old activity, so a field left out keeps the old venue's value.
async function groundChangedVenue(activity, updates, city, enrich = enrichWithPlaceDetails) {
  const suggested = { ...updates };
  const venueName = venueAfter(activity, suggested);
  const place = venueName || suggested.name || activity.name;
  const venueRemoved = activity.venue_name && !venueName;
  if (!venueRemoved && place === (activity.venue_name || activity.name)) return;
  const openingHours = suggested.timing?.opening_hours || suggested.opening_hours || '';

  for (const [field, blank] of Object.entries(BLANK_VENUE)) {
    if (field in activity || field in suggested) updates[field] = blank;
  }
  for (const field of VENUE_ADVICE) updates[field] = suggested[field] || '';
  Object.assign(updates, {
    venue_name: venueName,
    opening_hours: openingHours,
    location: {
      name: place,
      address: suggested.location?.address || suggested.start_location || '',
      lat: null,
      lng: null
    }
  });
  if (activity.timing) updates.timing = { ...activity.timing, ...suggested.timing, opening_hours: openingHours };

  const venue = { ...activity, ...updates, city };
  await enrich([venue], city);
  for (const field of ['location', 'opening_hours', 'imageUrl', 'price_level']) {
    if (field in venue) updates[field] = venue[field];
  }
  updates.price_level ??= suggested.price_level ?? null;
}

module.exports = { venueAfter, groundChangedVenue, VENUE_ADVICE, KEPT_FIELDS, CLASSIFIED_FIELDS };
