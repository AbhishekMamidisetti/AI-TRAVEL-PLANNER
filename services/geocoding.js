'use strict';
const { cleanText } = require('./input');
const db = require('../db');
const { catalog } = require('../planner');
const cachedSearch = db.prepare('SELECT payload FROM geocache WHERE query = ? AND fetched_at > ?');
const storeSearch = db.prepare(`
  INSERT INTO geocache (query, payload, fetched_at) VALUES (?, ?, ?)
  ON CONFLICT(query) DO UPDATE SET payload = excluded.payload, fetched_at = excluded.fetched_at
`);
const expireSearches = db.prepare('DELETE FROM geocache WHERE fetched_at <= ?');
let lookupPending = false;
let lastLookup = -Infinity;
async function search(query) {
  const key = query.toLowerCase();
  const local = catalog(query);
  if (local) return [{ name: local.name, region: local.region, lat: local.lat, lon: local.lon }];
  const expiresBefore = Date.now() - 86400000;
  const cached = cachedSearch.get(key, expiresBefore);
  if (cached) return JSON.parse(cached.payload);
  if (lookupPending || performance.now() - lastLookup < 1100) {
    throw Object.assign(new Error('Search is busy. Try again in a moment.'), { status: 429 });
  }
  lookupPending = true;
  lastLookup = performance.now();
  try {
    const url = new URL(process.env.NOMINATIM_SEARCH_URL || 'https://nominatim.openstreetmap.org/search');
    url.searchParams.set('q', query);
    url.searchParams.set('format', 'jsonv2');
    url.searchParams.set('limit', '5');
    const response = await fetch(url, {
      headers: {
        'User-Agent': process.env.NOMINATIM_USER_AGENT || 'AITravelPlannerStudentProject/1.0',
        'Accept-Language': 'en'
      },
      signal: AbortSignal.timeout(8500),
      redirect: 'error'
    });
    if (!response.ok) throw new Error('Search unavailable');
    const rows = await response.json();
    const items = rows.slice(0, 5).flatMap(row => {
      const region = cleanText(row?.display_name).slice(0, 240);
      const name = (cleanText(row?.name) || region.split(',')[0]).slice(0, 100);
      const lat = Number(row?.lat);
      const lon = Number(row?.lon);
      return name && region && row.lat != null && row.lon != null && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ?
        [{ name, region, lat, lon }] : [];
    });
    expireSearches.run(expiresBefore);
    storeSearch.run(key, JSON.stringify(items), Date.now());
    return items;
  } catch {
    throw Object.assign(new Error('OpenStreetMap search is unavailable. Try one of the eight built-in destinations.'), { status: 503 });
  } finally {
    lookupPending = false;
  }
}

module.exports = search;
