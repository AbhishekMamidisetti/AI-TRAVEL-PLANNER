'use strict';

const db = require('../db');
db.exec(`
  CREATE TABLE IF NOT EXISTS image_cache (
    query TEXT PRIMARY KEY,
    url TEXT NOT NULL,
    credit TEXT NOT NULL,
    fetched_at INTEGER NOT NULL,
    metadata TEXT NOT NULL
  )
`);
const read = db.prepare('SELECT * FROM image_cache WHERE query = ?');
const write = db.prepare(`
  INSERT INTO image_cache VALUES (?, ?, ?, ?, ?)
  ON CONFLICT(query) DO UPDATE SET url=excluded.url, credit=excluded.credit,
    fetched_at=excluded.fetched_at, metadata=excluded.metadata
`);
const prune = db.prepare('DELETE FROM image_cache WHERE fetched_at <= ?');
const day = 86400000;
const inflight = new Map();
let active = 0;
let wikiCooldown = 0;
const waiting = [];

function queued(work) {
  if (waiting.length >= 80) return Promise.resolve(null);
  return new Promise(resolve => {
    waiting.push(async () => {
      try { resolve(await work()); }
      catch { resolve(null); }
    });
    drain();
  });
}

function drain() {
  while (active < 3 && waiting.length) {
    active++;
    waiting.shift()().finally(() => { active--; drain(); });
  }
}

async function request(url, headers, budget) {
  const response = await fetch(url, { headers, signal: AbortSignal.any([budget, AbortSignal.timeout(3200)]), redirect: 'error' });
  if ([429, 503].includes(response.status) && url.hostname.endsWith('wikipedia.org')) {
    wikiCooldown = Date.now() + 60_000;
  }
  return response.ok ? response.json() : null;
}

const agent = () => ({ 'User-Agent': process.env.WIKIMEDIA_USER_AGENT || 'RoamlyTravelPlanner/2.0' });
const plain = text => String(text || '').replace(/<[^>]*>/g, '').trim().slice(0, 240);
function safeURL(value, host) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname === host ? url.href : '';
  } catch { return ''; }
}

async function wikipedia(query, budget) {
  if (Date.now() < wikiCooldown) return null;
  const summaryURL = new URL('/api/rest_v1/page/summary/' + encodeURIComponent(query.replaceAll(' ', '_')), 'https://en.wikipedia.org');
  const page = await request(summaryURL, agent(), budget);
  const image = [page?.thumbnail, page?.originalimage].find(item => item?.width >= item?.height &&
    safeURL(item.source, 'upload.wikimedia.org'));
  if (!image || page.type === 'disambiguation' || image.source.endsWith('.svg')) return null;
  const source = new URL(image.source);
  const match = source.pathname.match(/^\/wikipedia\/commons\/(?:thumb\/)?[^/]+\/[^/]+\/([^/]+)/);
  if (!match) return null;
  const title = decodeURIComponent(match[1]);
  if (!/\.(?:jpe?g|png|webp)$/i.test(title) || /(?:logo|flag|coat of arms|locator map)/i.test(title)) return null;
  const commons = new URL('https://commons.wikimedia.org/w/api.php');
  commons.search = new URLSearchParams({ action: 'query', titles: 'File:' + title, prop: 'imageinfo',
    iiprop: 'extmetadata|url', iiurlwidth: '1000', format: 'json', formatversion: '2' });
  const info = (await request(commons, agent(), budget))?.query?.pages?.[0]?.imageinfo?.[0];
  return licensed(info, title, image.source);
}

function licensed(info, title, fallback = '') {
  const license = plain(info?.extmetadata?.LicenseShortName?.value);
  if (!/^(?:CC BY(?:-SA)? [\d.]+|CC0(?: [\d.]+)?|Public domain)$/i.test(license)) return null;
  const url = safeURL(info.thumburl, 'upload.wikimedia.org') || safeURL(fallback, 'upload.wikimedia.org');
  const link = safeURL(info.descriptionurl, 'commons.wikimedia.org');
  if (!url || !link) return null;
  return { url, link, license, title: title.replaceAll('_', ' '),
    credit: (plain(info.extmetadata?.Artist?.value) || 'Wikimedia Commons') + ' · ' + license };
}

async function commonsSearch(name, budget) {
  const url = new URL('https://commons.wikimedia.org/w/api.php');
  url.search = new URLSearchParams({ action: 'query', generator: 'search', gsrsearch: '"' + name.replaceAll('"', '') + '" filetype:bitmap',
    gsrnamespace: '6', gsrlimit: '5', prop: 'imageinfo', iiprop: 'size|url|extmetadata', iiurlwidth: '1000',
    format: 'json', formatversion: '2' });
  const pages = (await request(url, agent(), budget))?.query?.pages || [];
  for (const page of pages) {
    const info = page.imageinfo?.[0];
    const title = page.title.replace(/^File:/, '');
    const subject = name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    const filename = title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ');
    if (info?.width >= info?.height && filename.includes(subject) &&
      /\.(?:jpe?g|png|webp)$/i.test(title) && !/(?:logo|flag|coat of arms|locator map)/i.test(title)) {
      const match = licensed(info, title);
      if (match) return match;
    }
  }
  return null;
}

async function pexels(query, budget) {
  const key = process.env.PEXELS_API_KEY?.trim();
  if (!key || key === 'disabled') return null;
  const url = new URL('https://api.pexels.com/v1/search');
  url.search = new URLSearchParams({ query, orientation: 'landscape', per_page: '3' });
  const photos = (await request(url, { Authorization: key }, budget))?.photos || [];
  const image = photos.find(item => safeURL(item.src?.large, 'images.pexels.com') && safeURL(item.url, 'www.pexels.com'));
  return image ? { url: image.src.large, link: image.url, credit: image.photographer + ' · Pexels', title: query } : null;
}

function photo(name, destination) {
  const key = JSON.stringify([name.toLowerCase(), destination.toLowerCase()]);
  const cached = read.get(key);
  if (cached && Date.now() - cached.fetched_at < (cached.url ? 30 * day : day / 24)) {
    return Promise.resolve(cached.url ? { url: cached.url, credit: cached.credit, ...JSON.parse(cached.metadata) } : null);
  }
  if (inflight.has(key)) return inflight.get(key);
  const budget = AbortSignal.timeout(9000);
  const task = queued(async () => {
    if (budget.aborted) return null;
    const same = name.toLowerCase() === destination.toLowerCase();
    const exactQueries = same ? [destination] : [name + ' ' + destination, name];
    let result;
    for (const query of exactQueries) {
      result = await wikipedia(query, budget).catch(() => null);
      if (result) break;
    }
    if (!result && !same && Date.now() >= wikiCooldown) result = await commonsSearch(name, budget).catch(() => null);
    if (!result) result = await pexels(name + (same ? ' travel' : ' ' + destination), budget).catch(() => null);
    if (!result) {
      result = await wikipedia(destination + ' tourism', budget).catch(() => null);
      if (!result && !same) result = await wikipedia(destination, budget).catch(() => null);
      if (result) result.context = !same;
    }
    if (result) {
      const { url, credit, ...metadata } = result;
      write.run(key, url, credit, Date.now(), JSON.stringify(metadata));
    } else {
      write.run(key, '', '', Date.now(), '{}');
    }
    prune.run(Date.now() - 35 * day);
    return result || null;
  }).finally(() => inflight.delete(key));
  const bounded = Promise.race([task, new Promise(resolve => budget.addEventListener('abort', () => resolve(null), { once: true }))]);
  inflight.set(key, bounded);
  return bounded;
}

module.exports = photo;
