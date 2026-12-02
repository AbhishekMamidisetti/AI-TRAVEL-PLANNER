import { api, button, el, get, icons, media, money, reduced, reveal, skeleton, status } from './ui.js';

export default function home() {
  const field = get('destination');
  const list = get('matches');
  const searchButton = get('search');
  const form = get('plan-form');
  let catalog = [];
  let choices = [];
  let active = -1;
  let selected = null;
  let debounce;
  let version = 0;
  function close() {
    list.hidden = true;
    field.setAttribute('aria-expanded', 'false');
    field.removeAttribute('aria-activedescendant');
    active = -1;
  }
  function select(item) {
    selected = item;
    field.value = item.name;
    close();
    status('search-status', 'Selected ' + item.name);
  }
  function show(items) {
    choices = items;
    active = -1;
    field.removeAttribute('aria-activedescendant');
    list.replaceChildren();
    items.forEach((item, index) => {
      const row = el('li', item.name + ' · ' + item.region);
      row.id = 'option-' + index;
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', 'false');
      row.addEventListener('click', () => { select(item); field.focus(); });
      list.append(row);
    });
    list.hidden = !items.length;
    field.setAttribute('aria-expanded', String(items.length > 0));
  }
  field.addEventListener('input', () => {
    selected = null;
    version++;
    clearTimeout(debounce);
    close();
    status('search-status');
    const query = field.value.trim().toLowerCase();
    debounce = setTimeout(() => {
      if (query && document.activeElement === field) show(catalog.filter(item => item.name.toLowerCase().includes(query)));
    }, 160);
  });
  field.addEventListener('keydown', event => {
    if (event.key === 'Escape') { close(); return; }
    if (list.hidden) return;
    if (event.key === 'Enter' && active >= 0) {
      event.preventDefault();
      select(choices[active]);
    }
    if (['ArrowDown', 'ArrowUp'].includes(event.key)) {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      active = active < 0 && step < 0 ? choices.length - 1 : (active + step + choices.length) % choices.length;
      [...list.children].forEach((row, index) => row.setAttribute('aria-selected', String(index === active)));
      field.setAttribute('aria-activedescendant', 'option-' + active);
      list.children[active].scrollIntoView({ block: 'nearest' });
    }
  });
  document.addEventListener('pointerdown', event => {
    if (!event.target.closest('.search-row')) { close(); clearTimeout(debounce); }
  });
  form.addEventListener('focusout', event => {
    if (event.target.closest('.search-row') && !event.relatedTarget?.closest('.search-row')) close();
  });
  searchButton.addEventListener('click', async () => {
    const query = field.value.trim();
    if (query.length < 2) { status('search-status', 'Enter at least two characters to search.', true); return; }
    const request = ++version;
    clearTimeout(debounce);
    searchButton.disabled = true;
    status('search-status', 'Searching OpenStreetMap…');
    try {
      const results = await api('/api/search?q=' + encodeURIComponent(query));
      if (request !== version) return;
      searchButton.disabled = false;
      field.focus();
      show(results.map(item => ({ ...item, query })));
      status('search-status', results.length ? 'Use the arrow keys or select a match.' : 'No matches. Try a city and country.');
    } catch (error) {
      if (request === version) status('search-status', error.message, true);
    } finally { searchButton.disabled = false; }
  });
  const range = get('budget-range');
  const budget = get('budget');
  range.addEventListener('input', () => { budget.value = range.value; budget.dispatchEvent(new Event('input')); });
  budget.addEventListener('input', () => {
    if (!budget.value) return;
    range.value = budget.value;
    get('budget-value').value = money(Number(budget.value));
  });
  form.addEventListener('invalid', event => {
    status('plan-status', event.target.validationMessage, true);
  }, true);
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const submit = event.submitter || form.querySelector('[type=submit]');
    const dialog = get('loading');
    const steps = ['Finding the best places…', 'Planning your days…', 'Picking restaurants…', 'Checking your group budget…'];
    let step = 0;
    const advance = () => { get('loading-step').textContent = steps[step++ % steps.length]; };
    status('plan-status');
    submit.disabled = true;
    advance();
    dialog.showModal();
    const stop = setInterval(advance, 1900);
    try {
      const data = new FormData(form);
      const draft = await api('/api/plan', 'POST', {
        destination: selected?.query || field.value, lat: selected?.lat, lon: selected?.lon,
        budget: Number(data.get('budget')), days: Number(data.get('days')),
        travellers: Number(data.get('travellers')), style: data.get('style')
      });
      sessionStorage.setItem('roamly-draft', JSON.stringify(draft));
      location.assign('/results');
    } catch (error) {
      status('plan-status', error.message, true);
    } finally { clearInterval(stop); dialog.close(); submit.disabled = false; }
  });
  get('loading').addEventListener('cancel', event => event.preventDefault());
  const target = get('destinations');
  skeleton(target);
  api('/api/destinations').then(items => {
    catalog = items;
    target.replaceChildren();
    for (const item of items) {
      const card = el('article', undefined, 'card photo-card');
      const copy = el('div', undefined, 'card-copy');
      copy.append(el('h3', item.name), el('p', item.region, 'muted small'),
        button('Plan trip', () => { select(item); field.focus(); }, 'secondary', 'arrow-up-right'));
      card.append(media(item.name, item.name, 'destination'), copy);
      target.append(card);
    }
    const slides = [items[0], items[6], items[2]].filter(Boolean).map(item => media(item.name, item.name, 'destination', true));
    get('hero-slides').append(...slides);
    slides[0]?.classList.add('active');
    let position = 0;
    if (slides.length > 1) setInterval(() => {
      if (document.hidden || reduced.matches) return;
      const ready = slides.filter(slide => slide.classList.contains('loaded'));
      if (!ready.length) return;
      slides.forEach(slide => slide.classList.remove('active'));
      ready[position++ % ready.length].classList.add('active');
    }, 6200);
    target.setAttribute('aria-busy', 'false');
    icons();
  }).catch(error => {
    target.setAttribute('aria-busy', 'false');
    target.replaceChildren(el('p', error.message, 'notice error'));
  });
  const examples = [
    ['A weekend in Jaipur', 'Two travellers, three days, and a route through the old city, markets, and Amber Fort.'],
    ['A first trip to Goa', 'A group trip built around beaches, Panaji’s neighbourhoods, and places to eat nearby.'],
    ['Paris on a tighter budget', 'Start with parks, neighbourhood walks, and free viewpoints before adding paid stops.']
  ];
  let example = 0;
  function scenario() { get('scenario').replaceChildren(el('h3', examples[example][0]), el('p', examples[example][1], 'muted')); }
  get('prev-scenario').onclick = () => { example = (example + examples.length - 1) % examples.length; scenario(); };
  get('next-scenario').onclick = () => { example = (example + 1) % examples.length; scenario(); };
  scenario();
  reveal();
}
