const { minutesBetween, minutesFromTime, parseTimeTo24 } = require('../../shared/timeHelpers');

function scheduledHours(activity, placement) {
  // An end past midnight is carried by the duration; an earlier endTime is left over from an older version.
  if (placement.endTime > placement.time) return minutesBetween(placement.time, placement.endTime) / 60;
  return activity.timing?.duration_minutes ? activity.timing.duration_minutes / 60 : activity.duration_hours;
}

// Autosave stores `days` without their activities, so placements are the source of truth for what
// happens when. Trips saved before placements existed keep the activities nested in each day.
function scheduledDays(itinerary = {}) {
  const days = Array.isArray(itinerary.days) ? itinerary.days : [];
  const placements = itinerary.placements || {};
  if (!Object.values(placements).some((p) => p?.dayId)) return days;

  // A city visited twice in a row yields the same city-date day twice.
  const dayById = new Map(days.map((day) => [day.id || `${day.city}-${day.date}`, day]));
  return [...dayById].map(([dayId, day]) => ({
    ...day,
    activities: (itinerary.activities || [])
      .filter((a) => itinerary.reviewed?.[a.id]?.approved && placements[a.id]?.dayId === dayId)
      .map((a) => ({
        ...a,
        time: placements[a.id].time || a.timing?.preferred_time || a.suggested_time,
        duration_hours: scheduledHours(a, placements[a.id])
      }))
      .sort((a, b) => minutesFromTime(parseTimeTo24(a.time)) - minutesFromTime(parseTimeTo24(b.time)))
  }));
}

module.exports = { scheduledDays };
