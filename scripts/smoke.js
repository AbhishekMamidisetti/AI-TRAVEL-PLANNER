'use strict';

const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('node:child_process');
const { once } = require('node:events');
const { mkdtempSync, readdirSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');

process.chdir(path.join(__dirname, '..'));

async function main() {
  const files = ['server.js', 'planner.js', ...['db', 'routes', 'services', 'public/js', 'scripts']
    .flatMap(dir => readdirSync(dir).filter(file => file.endsWith('.js')).map(file => path.join(dir, file)))];
  for (const file of files) {
    const check = spawnSync(process.execPath, ['--check', file], { stdio: 'inherit' });
    assert.equal(check.status, 0, file);
  }

  const directory = mkdtempSync(path.join(tmpdir(), 'roamly-smoke-'));
  const server = spawn(process.execPath, ['server.js'], { env: {
    ...process.env, PORT: '0', GEMINI_API_KEY: '', PEXELS_API_KEY: '', TRAVEL_STORAGE: directory,
    CORS_ORIGIN: '', TRUST_PROXY: '0', RENDER: 'false', NO_PROXY: 'localhost,127.0.0.1',
    no_proxy: 'localhost,127.0.0.1'
  }, stdio: ['ignore', 'pipe', 'inherit'] });
  const closed = once(server, 'close');
  try {
    const port = await new Promise((resolve, reject) => {
      let log = '';
      const timeout = setTimeout(() => reject(new Error('Server startup timed out.')), 8000);
      server.on('error', reject);
      server.once('exit', () => { clearTimeout(timeout); reject(new Error('Server exited during startup.')); });
      server.stdout.on('data', data => {
        log += data;
        const match = log.match(/Roamly listening on port (\d+)/);
        if (match) { clearTimeout(timeout); resolve(match[1]); }
      });
    });
    const base = 'http://127.0.0.1:' + port;
    const request = (route, options) => fetch(base + route, { signal: AbortSignal.timeout(4000), ...options });
    const json = body => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const health = await request('/health');
    assert.deepEqual(await health.json(), { status: 'ok' });
    assert(health.headers.get('content-security-policy')?.includes('object-src'));
    for (const route of ['/', '/about', '/contact', '/trips', '/results', '/js/app.js', '/css/base.css',
      '/leaflet/leaflet.js', '/images/social.png']) assert.equal((await request(route)).status, 200, route);
    assert.equal((await request('/missing')).status, 404);
    assert.equal((await request('/.env')).status, 404);
    const origin = await request('/api/destinations', { headers: { Origin: 'https://example.invalid' } });
    assert.equal(origin.headers.get('access-control-allow-origin'), null);
    assert.equal((await origin.json()).length, 8);
    assert.equal((await request('/api/trips')).status, 200);
    assert.equal((await request('/api/trips/invalid')).status, 400);
    assert.equal((await request('/api/photos?q=%00&destination=Goa')).status, 400);
    assert.equal((await request('/api/plan', { method: 'POST', body: 'text' })).status, 415);
    const plan = { destination: 'Goa', style: 'budget', budget: 15000, days: 3, travellers: 2 };
    const result = await request('/api/plan', json(plan));
    assert.equal(result.status, 200);
    const draft = await result.json();
    assert.equal(draft.trip.source, 'Offline guide');
    assert.equal(draft.trip.itinerary.length, 3);
    assert(draft.trip.total <= plan.budget);
    const edited = await request('/api/day', json({ draft, day: 0, order: ['evening', 'morning', 'afternoon'] }));
    assert.equal(edited.status, 200);
    const saved = await request('/api/trips', json(await edited.json()));
    assert.equal(saved.status, 201);
    const { id } = await saved.json();
    assert.equal((await request('/api/trips/' + id)).status, 200);
    assert.equal((await request('/api/trips/' + id, { method: 'DELETE' })).status, 204);
    assert.equal((await request('/api/contact', json({ message: 'Smoke test feedback.' }))).status, 204);
    for (let i = 0; i < 9; i++) {
      assert.equal((await request('/api/plan', json({}))).status, 400);
    }
    assert.equal((await request('/api/plan', json(plan))).status, 429);
    process.stdout.write('Smoke checks passed.\n');
  } finally {
    server.kill();
    await closed;
    rmSync(directory, { recursive: true, force: true });
  }
}

main().catch(error => { process.stderr.write(error.message + '\n'); process.exitCode = 1; });
