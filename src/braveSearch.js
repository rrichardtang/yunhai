const { retrieve, buildPromptFragment, shouldUseBrave, isConfigured } = require('./braveRetrieval');

async function search(query, { count = 5, freshness, task = 'general' } = {}) {
  const retrieval = await retrieve(query, { count, freshness, task });
  return (retrieval.results || []).map((r) => ({
    title: r.title || '',
    url: r.url || '',
    description: r.snippet || ''
  }));
}

async function planningFragment(query, title, count) {
  const retrieval = await retrieve(query, { count, task: 'planning', freshness: 'year' });
  return retrieval.results?.length ? buildPromptFragment(retrieval, { title, maxItems: count }) : '';
}

function searchCityActivities(cityName, { year = new Date().getFullYear() } = {}) {
  return planningFragment(`best things to do in ${cityName} ${year}`, 'Web research', 5);
}

function searchTopRestaurants(cityName, { year = new Date().getFullYear() } = {}) {
  return planningFragment(`best restaurants in ${cityName} ${year} must order dishes`, 'Top restaurant research', 7);
}

function searchInsiderTips(cityName, { year = new Date().getFullYear() } = {}) {
  return planningFragment(`${cityName} travel tips locals only mistakes avoid ${year}`, 'Local knowledge', 5);
}

function searchShoppingDistricts(cityName, interests = '', { year = new Date().getFullYear() } = {}) {
  const interestText = String(interests || '').trim();
  const query = interestText
    ? `best places to buy ${interestText} in ${cityName} ${year}`
    : `best shopping districts neighborhoods stores ${cityName} ${year}`;
  return planningFragment(query, 'Shopping research', 5);
}

module.exports = {
  search,
  searchCityActivities,
  searchTopRestaurants,
  searchInsiderTips,
  searchShoppingDistricts,
  isConfigured,
  shouldUseBrave
};
