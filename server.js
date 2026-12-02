'use strict';

const { readFileSync } = require('node:fs');
const path = require('node:path');
const { createHmac, randomBytes, timingSafeEqual } = require('node:crypto');
require('dotenv').config({ path: path.join(__dirname, '.env'), quiet: true });
const express = require('express');
const { destinations, catalog, validate, buildTrip } = require('./planner');

const { gemini } = require('./services/ai');
const app = express();
const publicDir = path.join(__dirname, 'public');
const db = require('./db');
const insertTrip = db.prepare('INSERT INTO trips (payload, draft) VALUES (?, ?) ON CONFLICT(draft) DO NOTHING');
const getState = db.prepare('SELECT value FROM state WHERE name = ?');
const setState = db.prepare('INSERT INTO state (name, value) VALUES (?, ?)');
db.transaction(() => {
  if (!getState.get('secret')) setState.run('secret', randomBytes(32).toString('hex'));
  if (getState.get('seeded')) return;
  for (const [destination, budget] of [['Goa', 12000], ['Jaipur', 9500]]) {
    const trip = buildTrip({ destination, budget, days: 3, travellers: 2, style: 'budget' }, catalog(destination));
    insertTrip.run(JSON.stringify(trip), null);
  }
  setState.run('seeded', '1');
}).immediate();

const secret = getState.get('secret').value;
const sign = (trip, nonce) => createHmac('sha256', secret)
  .update(JSON.stringify({ trip, nonce })).digest('hex');

const search = require('./services/geocoding');
const helmet = require('helmet');
const cors = require('cors');
const { rateLimit } = require('express-rate-limit');
const compression = require('compression');
const { cleanText } = require('./services/input');

app.disable('x-powered-by');
if (process.env.RENDER === 'true' || process.env.TRUST_PROXY === '1') app.set('trust proxy', 1);
const corsOrigin = process.env.CORS_ORIGIN?.trim();
app.use(helmet({
  crossOriginEmbedderPolicy: false,
  strictTransportSecurity: process.env.RENDER === 'true' ? undefined : false,
  referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  contentSecurityPolicy: { useDefaults: false, directives: {
    defaultSrc: ["'self'"], baseUri: ["'none'"], objectSrc: ["'none'"],
    frameAncestors: ["'none'"], formAction: ["'self'"],
    scriptSrc: ["'self'", 'https://cdn.jsdelivr.net'],
    styleSrc: ["'self'", "'unsafe-inline'"],
    fontSrc: ["'self'", 'https://cdn.jsdelivr.net'],
    imgSrc: ["'self'", 'data:', 'https://tile.openstreetmap.org', 'https://upload.wikimedia.org', 'https://images.pexels.com'],
    connectSrc: ["'self'"]
  } }
}));
app.use(compression());
function limit(max, windowMs) {
  return rateLimit({ limit: max, windowMs, standardHeaders: 'draft-8', legacyHeaders: false,
    message: { error: 'Too many requests. Wait a moment and try again.' } });
}
app.use('/api', cors({
  origin: (origin, callback) => callback(null, Boolean(origin && corsOrigin && origin === corsOrigin)),
  methods: ['GET', 'POST', 'DELETE'], allowedHeaders: ['Content-Type'], maxAge: 600, preflightContinue: true
}), limit(180, 60000), (req, res, next) => {
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});
app.use('/api', express.json({ limit: '80kb' }), (req, res, next) => {
  if (req.method === 'POST' && !req.is('application/json')) {
    return res.status(415).json({ error: 'Send this request as JSON.' });
  }
  next();
});
app.use('/api/photos', require('./routes/photos'));
app.use('/leaflet', express.static(path.dirname(require.resolve('leaflet')), { maxAge: '1d' }));
app.use(express.static(publicDir, { index: false, maxAge: '1h', setHeaders: (res, file) => {
  if (file.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache');
} }));
app.get('/health', (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    db.prepare('SELECT 1 FROM sqlite_schema LIMIT 1').get();
    res.json({ status: 'ok' });
  } catch {
    res.status(503).json({ status: 'unavailable' });
  }
});

app.get('/api/destinations', (req, res) => res.json(destinations.map(({ name, region }) => ({ name, region }))));
app.get('/api/search', async (req, res) => {
  const query = cleanText(req.query.q);
  if (query.length < 2 || query.length > 100) {
    return res.status(400).json({ error: 'Enter a search term between 2 and 100 characters.' });
  }
  res.json(await search(query));
});
let activePlans = 0;
app.post('/api/plan', limit(10, 60000), async (req, res) => {
  let input;
  try { input = validate(req.body); }
  catch (error) { return res.status(400).json({ error: error.message }); }
  const { lat, lon } = req.body;
  if ((lat !== undefined || lon !== undefined) && (!Number.isFinite(lat) || !Number.isFinite(lon) ||
      Math.abs(lat) > 90 || Math.abs(lon) > 180)) {
    return res.status(400).json({ error: 'Choose a valid destination from the search results.' });
  }
  if (activePlans >= 4) return res.status(429).json({ error: 'The planner is busy. Try again in a moment.' });
  activePlans++;
  try {
    let base = catalog(input.destination);
    if (!base) {
      const matches = await search(input.destination);
      base = matches.find(item => item.lat === lat && item.lon === lon) || matches[0];
      if (!base) return res.status(404).json({ error: 'Destination not found. Check the spelling or choose a built-in destination.' });
    }
    const trip = buildTrip(input, base, await gemini(base, input));
    res.json(makeDraft(trip));
  } finally {
    activePlans--;
  }
});
app.get('/api/trips', (req, res) => {
  const trips = db.prepare('SELECT id, payload, created_at FROM trips ORDER BY id DESC').all();
  res.json(trips.map(({ id, payload, created_at }) => {
    const { destination, region, days, travellers, total, budget } = JSON.parse(payload);
    return { id, destination, region, days, travellers, total, budget, created_at };
  }));
});
function makeDraft(trip) {
  const nonce = randomBytes(16).toString('hex');
  return { trip, nonce, signature: sign(trip, nonce) };
}

function verifiedDraft(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const { trip, nonce, signature } = value;
  return Boolean(trip && typeof nonce === 'string' && typeof signature === 'string' &&
    /^[a-f0-9]{32}$/.test(nonce) && /^[a-f0-9]{64}$/.test(signature) &&
    timingSafeEqual(Buffer.from(signature, 'hex'), Buffer.from(sign(trip, nonce), 'hex')));
}

app.post('/api/day', async (req, res) => {
  const { draft, id, day, order } = req.body || {};
  const stored = Number.isSafeInteger(id) && id > 0 ? db.prepare('SELECT payload FROM trips WHERE id = ?').get(id) : null;
  const trip = stored ? JSON.parse(stored.payload) : draft && verifiedDraft(draft) ? draft.trip : null;
  if (!trip || !Number.isInteger(day) || day < 0 || day >= trip.days) {
    return res.status(400).json({ error: 'Open a valid itinerary and try again.' });
  }
  const slots = ['morning', 'afternoon', 'evening'];
  const previous = trip.itinerary[day];
  if (order !== undefined) {
    if (!Array.isArray(order) || order.length !== 3 || new Set(order).size !== 3 || order.some(slot => !slots.includes(slot))) {
      return res.status(400).json({ error: 'Choose a valid activity order.' });
    }
    trip.itinerary[day] = Object.fromEntries(slots.map((slot, index) => [slot, previous[order[index]]]));
    if (trip.activities?.[day]) {
      const details = trip.activities[day];
      trip.activities[day] = Object.fromEntries(slots.map((slot, index) => [slot, details[order[index]]]));
    }
  } else {
    const base = catalog(trip.destination);
    const activities = base?.places.filter(item => item[3] === 0).map(([name, lat, lon, cost]) => ({ name, lat, lon, cost })) ||
      trip.places.filter(item => item.cost === 0);
    if (!activities.length) {
      trip.itinerary[day] = { ...previous, morning: 'Explore the streets around ' + trip.destination + ' on a self-guided walk.', evening: 'Spend the evening near your accommodation.' };
      if (trip.activities?.[day]) trip.activities[day] = { morning: null, afternoon: trip.activities[day].afternoon, evening: null };
    } else {
      const current = activities.findIndex(item => previous.morning === 'Visit ' + item.name + ' · free stop');
      const morning = activities[(current + 1) % activities.length];
      const evening = activities[(current + 2) % activities.length];
      trip.itinerary[day] = { ...previous, morning: 'Visit ' + morning.name + ' · free stop',
        evening: evening === morning ? 'Take an evening walk near your accommodation.' : 'Visit ' + evening.name + ' · free stop' };
      if (trip.activities?.[day]) trip.activities[day] = { ...trip.activities[day], morning, evening: evening === morning ? null : evening };
      for (const item of [morning, evening]) {
        if (!trip.places.some(place => place.name === item.name)) trip.places.push(item);
      }
    }
    // Keep the original activities allowance as a spending cap after substituting free stops.
  }
  res.json(makeDraft(trip));
});

app.post('/api/trips', (req, res) => {
  const { trip, nonce, signature } = req.body || {};
  if (!verifiedDraft({ trip, nonce, signature })) {
    return res.status(400).json({ error: 'Generate a new plan before saving this trip.' });
  }
  const result = insertTrip.run(JSON.stringify(trip), nonce);
  const { id } = db.prepare('SELECT id FROM trips WHERE draft = ?').get(nonce);
  res.status(result.changes ? 201 : 200).json({ id });
});
app.param('id', (req, res, next, value) => {
  const id = Number(value);
  if (!/^[1-9][0-9]*$/.test(value) || !Number.isSafeInteger(id)) {
    return res.status(400).json({ error: 'That saved trip ID is invalid.' });
  }
  res.locals.tripId = id;
  next();
});
app.get('/api/trips/:id', (req, res) => {
  const trip = db.prepare('SELECT payload FROM trips WHERE id = ?').get(res.locals.tripId);
  if (!trip) return res.status(404).json({ error: 'This saved trip could not be found.' });
  res.json(JSON.parse(trip.payload));
});
app.delete('/api/trips/:id', (req, res) => {
  if (!db.prepare('DELETE FROM trips WHERE id = ?').run(res.locals.tripId).changes) {
    return res.status(404).json({ error: 'This trip has already been removed.' });
  }
  res.sendStatus(204);
});
app.post('/api/contact', (req, res) => {
  const message = cleanText(req.body?.message, true);
  if (message.length < 10 || message.length > 2000) {
    return res.status(400).json({ error: 'Write feedback between 10 and 2,000 characters.' });
  }
  db.prepare('INSERT INTO feedback (message) VALUES (?)').run(message);
  res.sendStatus(204);
});

const shell = readFileSync(path.join(publicDir, 'index.html'), 'utf8');
const pageTitles = {
  '/': 'Plan your next trip', '/results': 'Itinerary', '/trips': 'My Trips',
  '/about': 'About Roamly', '/contact': 'Contact'
};
const externalURL = process.env.PUBLIC_ORIGIN || process.env.RENDER_EXTERNAL_URL;
let socialImage = '/images/social.png';
try {
  const origin = new URL(externalURL);
  if (origin.protocol === 'https:' || origin.protocol === 'http:') socialImage = new URL(socialImage, origin.origin).href;
} catch { /* Local previews use the local image path. */ }

function page(req, res, title, code = 200) {
  const fullTitle = req.path === '/' ? 'Roamly | ' + title : title + ' | Roamly';
  const html = shell.replace('<title>Roamly | Plan your next trip</title>', '<title>' + fullTitle + '</title>')
    .replace('property="og:title" content="Roamly | Plan your next trip"', 'property="og:title" content="' + fullTitle + '"')
    .replace('content="/images/social.png"', 'content="' + socialImage + '"');
  res.set('Cache-Control', 'no-cache').status(code).type('html').send(html);
}

for (const [route, title] of Object.entries(pageTitles)) {
  app.get(route, (req, res) => page(req, res, title));
}
app.use((req, res) => {
  if (req.path === '/api' || req.path.startsWith('/api/')) {
    return res.status(404).json({ error: 'This API route could not be found.' });
  }
  page(req, res, 'Page not found', 404);
});
app.use((error, req, res, _next) => {
  if (res.headersSent) return res.destroy();
  const status = [400, 413, 415, 429, 503].includes(error.status) ? error.status : 500;
  const message = { 400: 'The request must contain valid JSON.', 413: 'This request is too large.', 415: 'This request format is unsupported.',
    429: 'Search is busy. Try again in a moment.', 503: 'OpenStreetMap search is unavailable. Try one of the eight built-in destinations.', 500: 'Something went wrong. Try again in a moment.' };
  res.status(status).json({ error: message[status] });
});

if (require.main === module) {
  const port = Number(process.env.PORT || 3000);
  const server = app.listen(port, '0.0.0.0', () => process.stdout.write('Roamly listening on port ' + server.address().port + '\n'));
  server.on('error', () => { process.stderr.write('Roamly could not start. Check whether the port is available.\n'); process.exitCode = 1; });
}

module.exports = app;
