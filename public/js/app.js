import { api, button, el, get, icon, icons, media, money, skeleton, status, toast } from './ui.js';
import home from './home.js';
import results from './results.js';

async function trips() {
  const grid = get('trip-list');
  const empty = () => {
    const card = el('div', undefined, 'card empty');
    const link = el('a', 'Plan a trip', 'button primary');
    link.href = '/';
    card.append(icon('luggage'), el('h2', 'Your next trip starts here'), el('p', 'Saved itineraries will appear in this collection.'), link);
    grid.replaceChildren(card);
    icons();
  };
  skeleton(grid, 3);
  try {
    const items = await api('/api/trips');
    grid.replaceChildren();
    if (!items.length) empty();
    for (const trip of items) {
      const card = el('article', undefined, 'card photo-card');
      const copy = el('div', undefined, 'card-copy');
      const open = el('a', 'Open itinerary', 'button primary');
      open.href = '/results?id=' + trip.id;
      const date = new Date(trip.created_at.replace(' ', 'T') + 'Z');
      const remove = button('Delete', async () => {
        if (!confirm('Delete your saved trip to ' + trip.destination + '?')) return;
        remove.disabled = true;
        try {
          await api('/api/trips/' + trip.id, 'DELETE');
          card.remove();
          toast('Trip deleted.');
          if (!grid.children.length) empty();
        } catch (error) { toast(error.message, true); remove.disabled = false; }
      }, 'danger', 'trash-2');
      const actions = el('div', undefined, 'actions');
      actions.append(open, remove);
      copy.append(el('p', trip.region, 'eyebrow'), el('h2', trip.destination),
        el('p', trip.days + (trip.days === 1 ? ' day' : ' days') + ' · ' + money(trip.budget ?? trip.total) + ' budget', 'muted'),
        el('p', 'Saved ' + date.toLocaleDateString('en-IN', { dateStyle: 'medium' }), 'muted small'), actions);
      card.append(media(trip.destination, trip.destination, 'destination'), copy);
      grid.append(card);
    }
    icons();
  } catch (error) { grid.replaceChildren(); status('trips-status', error.message, true); }
  finally { grid.setAttribute('aria-busy', 'false'); }
}

function contact() {
  get('contact-form').addEventListener('submit', async event => {
    event.preventDefault();
    const send = event.submitter || event.currentTarget.querySelector('button');
    send.disabled = true;
    try {
      await api('/api/contact', 'POST', { message: get('message').value });
      get('message').value = '';
      status('contact-status', 'Thanks. Your feedback was saved.');
    } catch (error) { status('contact-status', error.message, true); }
    finally { send.disabled = false; }
  });
}

const themes = matchMedia('(prefers-color-scheme: dark)');
const theme = get('theme');
function dark() { return document.documentElement.dataset.theme ? document.documentElement.dataset.theme === 'dark' : themes.matches; }
function paintTheme() {
  const label = dark() ? 'Switch to light mode' : 'Switch to dark mode';
  theme.setAttribute('aria-label', label);
  theme.title = label;
  theme.replaceChildren(icon(dark() ? 'sun' : 'moon'), el('span', dark() ? 'Light' : 'Dark', 'theme-fallback'));
  icons();
}
theme.onclick = () => {
  const value = dark() ? 'light' : 'dark';
  document.documentElement.dataset.theme = value;
  try { localStorage.setItem('roamly-theme', value); } catch {}
  paintTheme();
};
themes.addEventListener('change', paintTheme);
window.addEventListener('load', icons, { once: true });
paintTheme();

const pages = { '/': 'home', '/results': 'results', '/trips': 'trips', '/about': 'about', '/contact': 'contact' };
const current = location.pathname.replace(/\/$/, '') || '/';
const page = Object.hasOwn(pages, current) ? pages[current] : 'missing';
get(page).hidden = false;
document.querySelectorAll('.nav a').forEach(link => {
  if (link.pathname === current) link.setAttribute('aria-current', 'page');
});
const controllers = { home, results, trips, contact };
controllers[page]?.();
if (page !== 'home' && page !== 'results') document.title = get(page).querySelector('h1').textContent + ' | Roamly';
