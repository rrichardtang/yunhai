function haversineKm(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLng = (lng2 - lng1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

// The only place a raw coordinate pair becomes numbers: Number(null) and Number('') are both 0, which
// passes Number.isFinite and points at the sea off West Africa.
function toCoords(rawLat, rawLng) {
  if ([rawLat, rawLng].some((raw) => raw == null || raw === '')) return null;
  const [lat, lng] = [rawLat, rawLng].map(Number);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) return null;
  return { lat, lng };
}

function activityCoords(activity) {
  return toCoords(activity?.location?.lat, activity?.location?.lng)
    || toCoords(activity?.start_latitude, activity?.start_longitude);
}

module.exports = { haversineKm, toCoords, activityCoords };
