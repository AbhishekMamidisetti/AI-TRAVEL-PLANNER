'use strict';

const { cleanText } = require('./services/input');
const destinations = require('./data/destinations.json');
const styles = { budget: 1, comfort: 1.55, luxury: 2.7 };
const clean = value => typeof value === 'string' ? value.trim() : '';
const normalized = value => clean(value).toLowerCase().replace(/[,.]/g, ' ').replace(/\s+/g, ' ').trim();
const money = amount => '₹' + amount.toLocaleString('en-IN');
const catalog = query => destinations.find(item =>
  [item.name.toLowerCase(), ...item.aliases].includes(normalized(query))
);

function validate(body) {
  const destination = cleanText(body?.destination);
  const { budget, days, travellers, style } = body || {};
  if (destination.length < 2 || destination.length > 100) {
    throw new Error('Enter a destination between 2 and 100 characters.');
  }
  for (const [value, min, max, label] of [
    [budget, 500, 5000000, 'Budget in INR'], [days, 1, 14, 'Days'], [travellers, 1, 10, 'Travellers']
  ]) {
    if (!Number.isInteger(value) || value < min || value > max) {
      throw new Error(label + ' must be a whole number from ' + min + ' to ' + max + '.');
    }
  }
  if (typeof style !== 'string' || !Object.hasOwn(styles, style)) throw new Error('Choose Budget, Comfort or Luxury.');
  return { destination, budget, days, travellers, style };
}

function offline(base) {
  if (base.places) return base;
  return {
    ...base,
    rates: [2000, 900, 500],
    places: [[base.name + ' centre', base.lat, base.lon, 0]],
    restaurants: []
  };
}

function buildTrip(input, base, ai) {
  const data = ai || offline(base);
  const { budget, days, travellers, style } = input;
  const factor = styles[style];
  const [room, meal, ride] = data.rates;
  const baseline = {
    stay: Math.round(room * factor) * (days - 1) * Math.ceil(travellers / 2),
    food: Math.round(meal * factor) * days * travellers,
    transport: Math.round(ride * factor) * days * travellers
  };
  const baseTotal = Object.values(baseline).reduce((sum, value) => sum + value, 0);
  const tight = baseTotal > budget;
  const costs = { ...baseline, activities: 0 };
  if (tight) {
    for (const category of Object.keys(baseline)) {
      costs[category] = Math.floor(baseline[category] * budget / baseTotal);
    }
  }
  let available = budget - Object.values(costs).reduce((sum, value) => sum + value, 0);
  const free = data.places.filter(place => place[3] === 0);
  const usedPlaces = new Set();
  const usedRestaurants = new Set();
  const dailyFood = Math.floor(costs.food / (days * travellers));
  let lastPlace;
  let visited;
  const activities = [];
  function visit(choice, day) {
    visited = null;
    let place = data.places[choice];
    if (!place || place === lastPlace || place[3] * travellers > available || (tight && place[3])) {
      const choices = free.filter(item => item !== lastPlace);
      place = choices[day % choices.length] || free[0];
    }
    if (!place) return 'Take a self-guided walk near your accommodation.';
    if (place === lastPlace) return 'Explore the streets around ' + base.name + ' at your own pace.';
    const fee = place[3] * travellers;
    costs.activities += fee;
    available -= fee;
    usedPlaces.add(place);
    lastPlace = place;
    visited = place;
    return 'Visit ' + place[0] + (fee ? ' · ' + money(fee) + ' for the group' : ' · free stop');
  }
  const mapEntry = ([name, lat, lon, cost]) => ({ name, lat, lon, cost });
  const itinerary = Array.from({ length: days }, (_, index) => {
    const suggestion = ai?.days[index];
    const morning = visit(suggestion?.[0] ?? (index * 2) % data.places.length, index);
    const morningVenue = visited;
    const restaurant = data.restaurants[suggestion?.[1] ?? index % data.restaurants.length];
    const lunch = restaurant && restaurant[3] <= dailyFood * 0.55 && !tight;
    if (lunch) usedRestaurants.add(restaurant);
    const evening = visit(suggestion?.[2] ?? (index * 2 + 1) % data.places.length, index + 1);
    activities.push({ morning: morningVenue && mapEntry(morningVenue), afternoon: lunch ? mapEntry(restaurant) : null, evening: visited && mapEntry(visited) });
    return {
      morning,
      afternoon: lunch ? 'Lunch at ' + restaurant[0] + ' · about ' + money(restaurant[3]) + ' per person' :
        'Pick up a simple lunch from a local market or grocery shop.',
      evening
    };
  });
  return {
    ...input,
    destination: base.name,
    region: base.region,
    lat: base.lat,
    lon: base.lon,
    source: ai ? 'Gemini' : base.places ? 'Offline guide' : 'Basic local plan',
    costs,
    total: budget - available,
    baseline: baseTotal,
    tight,
    places: [...usedPlaces].map(mapEntry),
    restaurants: [...new Set([...usedRestaurants, ...data.restaurants])].map(mapEntry),
    itinerary,
    activities
  };
}

module.exports = { destinations, catalog, validate, clean, normalized, buildTrip };
