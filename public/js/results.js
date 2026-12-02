import { api, button, el, get, icon, icons, media, money, reduced, status, store, toast } from './ui.js';

const slots = ['morning', 'afternoon', 'evening'];
const times = ['09:00', '13:00', '17:30'];
const keyOf = item => JSON.stringify([item.name, item.lat, item.lon]);

export default async function results() {
  let id = new URLSearchParams(location.search).get('id');
  let draft;
  let trip;
  let map;
  let markers;
  let chart;
  let saving;
  let editing = false;
  let activeKey;
  const save = get('save');
  const share = get('share');
  const timeline = get('itinerary');
  const focusMap = item => {
    const key = keyOf(item);
    activeKey = key;
    const marker = markers?.get(key);
    const destination = get('workspace').classList.contains('split') && innerWidth >= 760 ? null : get('map-panel');
    destination?.scrollIntoView({ behavior: reduced.matches ? 'instant' : 'smooth' });
    if (!marker) { toast('The interactive map is unavailable.', true); return; }
    map.setView(marker.getLatLng(), Math.max(map.getZoom(), 13), { animate: !reduced.matches });
    marker.openPopup();
    paintSelection(key);
  };

  function paintSelection(key) {
    document.querySelectorAll('.activity').forEach(row => row.classList.toggle('selected', row.dataset.venue === key));
  }

  function itemFor(index, slot) {
    const known = trip.activities?.[index]?.[slot];
    if (trip.activities && Object.hasOwn(trip.activities[index] || {}, slot)) return known;
    const text = trip.itinerary[index][slot];
    return [...trip.places, ...trip.restaurants].find(item =>
      text === 'Visit ' + item.name || text.startsWith('Visit ' + item.name + ' ·') ||
      text.startsWith('Lunch at ' + item.name + ' ·'));
  }

  function drawMap() {
    if (!window.L) { get('map').textContent = 'The map is unavailable. Try reopening this page.'; return; }
    if (map) map.remove();
    get('map').replaceChildren();
    map = window.L.map('map', { scrollWheelZoom: false }).setView([trip.lat, trip.lon], 12);
    window.L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19, attribution: '&copy; OpenStreetMap contributors'
    }).on('tileerror', () => {
      if (!get('map-status').dataset.tileError) {
        get('map-status').dataset.tileError = 'true';
        get('map-status').append(document.createTextNode(' Map tiles are unavailable. Pins still work.'));
      }
    }).addTo(map);
    const days = new Map();
    trip.itinerary.forEach((day, index) => slots.forEach(slot => {
      const item = itemFor(index, slot);
      if (item && !days.has(keyOf(item))) days.set(keyOf(item), index + 1);
    }));
    markers = new Map();
    for (const [entries, food] of [[trip.places, false], [trip.restaurants, true]]) {
      for (const item of entries) {
        const key = keyOf(item);
        if (markers.has(key)) continue;
        const label = days.get(key) || (food ? 'F' : 'P');
        const markerIcon = window.L.divIcon({ className: 'map-pin' + (food ? ' food' : ''),
          html: String(label), iconSize: [29, 29] });
        const marker = window.L.marker([item.lat, item.lon], { icon: markerIcon, title: item.name, alt: item.name });
        const popup = el('div');
        popup.append(el('strong', item.name));
        popup.append(button(days.has(key) ? 'Show in itinerary' : 'View card', () => {
          const row = [...document.querySelectorAll('[data-venue]')].find(node => node.dataset.venue === key);
          row?.scrollIntoView({ block: 'center', behavior: reduced.matches ? 'instant' : 'smooth' });
          row?.querySelector('button')?.focus({ preventScroll: true });
        }));
        marker.bindPopup(popup).on('popupopen', () => { activeKey = key; paintSelection(key); }).addTo(map);
        markers.set(key, marker);
      }
    }
    if (markers.size > 1) map.fitBounds([...markers.values()].map(marker => marker.getLatLng()), { padding: [24, 24], maxZoom: 15 });
    if (markers.size === 1) map.setView([...markers.values()][0].getLatLng(), 14);
    paintSelection(activeKey);
  }

  async function edit(day, order, control) {
    if (editing || saving) return;
    editing = true;
    if (control) control.disabled = true;
    try {
      const updated = await api('/api/day', 'POST', { ...(id === null ? { draft } : { id: Number(id) }), day, order });
      const savedDraft = JSON.stringify(updated);
      sessionStorage.setItem('roamly-draft', savedDraft);
      draft = updated;
      trip = updated.trip;
      id = null;
      history.replaceState({}, '', '/results');
      save.hidden = false;
      renderItinerary();
      renderVenues();
      drawMap();
      icons();
      timeline.children[day]?.querySelector('button')?.focus({ preventScroll: true });
      toast(order ? 'Activity order updated. Save to keep this version.' : 'New stops added. Save to keep this version.');
    } catch (error) { toast(error.message, true); }
    finally { editing = false; if (control) control.disabled = false; }
  }

  function renderItinerary() {
    timeline.replaceChildren();
    trip.itinerary.forEach((day, index) => {
      const card = el('article', undefined, 'card day');
      const header = el('div', undefined, 'day-heading');
      const regenerate = button('Regenerate day', () => edit(index, undefined, regenerate), 'secondary', 'refresh-cw');
      header.append(el('h3', 'Day ' + (index + 1)), regenerate);
      const list = el('ol', undefined, 'timeline');
      let grabbed = -1;
      slots.forEach((slot, position) => {
        const item = itemFor(index, slot);
        const food = item && trip.restaurants.some(venue => keyOf(venue) === keyOf(item));
        const row = el('li', undefined, 'activity');
        row.draggable = true;
        if (item) row.dataset.venue = keyOf(item);
        const content = el('div');
        content.append(el('time', times[position], 'tag'), el('h3', item?.name || (slot[0].toUpperCase() + slot.slice(1) + ' plan')),
          el('p', day[slot], 'muted small'));
        const actions = el('div', undefined, 'actions');
        if (item) actions.append(button('Map', () => focusMap(item), 'secondary', 'map-pin'));
        if (position > 0) actions.append(button('Move up', () => move(position, position - 1), 'secondary', 'arrow-up'));
        if (position < 2) actions.append(button('Move down', () => move(position, position + 1), 'secondary', 'arrow-down'));
        content.append(actions);
        row.append(media(item?.name, trip.destination, food ? 'food' : 'place'), content);
        function move(from, to) {
          if (from === to || from < 0) return;
          const order = [...slots];
          order.splice(to, 0, order.splice(from, 1)[0]);
          edit(index, order);
        }
        row.addEventListener('dragstart', event => {
          if (event.target !== row) { event.preventDefault(); return; }
          grabbed = position;
          event.dataTransfer.setData('text/plain', slot);
          event.dataTransfer.effectAllowed = 'move';
        });
        row.addEventListener('dragend', () => { grabbed = -1; });
        row.addEventListener('dragover', event => { if (grabbed >= 0) event.preventDefault(); });
        row.addEventListener('drop', event => { event.preventDefault(); move(grabbed, position); grabbed = -1; });
        list.append(row);
      });
      card.append(header, list);
      timeline.append(card);
    });
  }

  function renderVenues() {
    for (const [container, entries, food] of [
      [get('places'), trip.places, false], [get('restaurants'), trip.restaurants, true]
    ]) {
      container.replaceChildren();
      if (!entries.length) container.append(el('p', food ? 'Try a local market or café near your accommodation.' : 'Start with a self-guided walk around your accommodation.', 'notice'));
      for (const item of entries) {
        const key = keyOf(item);
        const card = el('article', undefined, 'card photo-card');
        card.dataset.venue = key;
        const copy = el('div', undefined, 'card-copy');
        const actions = el('div', undefined, 'actions');
        const level = item.cost === 0 ? 'Free' : item.cost < 300 ? '₹' : item.cost < 1000 ? '₹₹' : '₹₹₹';
        const cost = item.cost ? money(item.cost) + ' / person' : 'Free stop';
        const heart = button('', () => {
          const saved = new Set(store('roamly-favourites') || []);
          if (saved.has(key)) { saved.delete(key); toast('Removed from favourites.'); }
          else { saved.add(key); toast('Added to favourites.'); }
          store('roamly-favourites', [...saved]);
          paintHeart(saved.has(key));
        }, 'secondary icon-button', 'heart');
        function paintHeart(selected) {
          heart.classList.toggle('favourite', selected);
          heart.setAttribute('aria-pressed', String(selected));
          heart.setAttribute('aria-label', (selected ? 'Remove favourite: ' : 'Favourite: ') + item.name);
        }
        paintHeart((store('roamly-favourites') || []).includes(key));
        actions.append(button('Open in map', () => focusMap(item), 'secondary', 'map-pin'), heart);
        copy.append(el('p', (food ? 'Restaurant' : 'Sightseeing') + ' · ' + level, 'tag'), el('h3', item.name),
          el('p', cost, 'muted small'), el('p', trip.itinerary.some((day, index) => slots.some(slot => {
            const venue = itemFor(index, slot);
            return venue && keyOf(venue) === key;
          })) ? 'On your itinerary' : 'Optional stop', 'tag'), actions);
        card.append(media(item.name, trip.destination, food ? 'food' : 'place'), copy);
        container.append(card);
      }
    }
  }

  function budget() {
    const labels = ['Stay', 'Food', 'Local transport', 'Activities'];
    const amounts = ['stay', 'food', 'transport', 'activities'].map(key => trip.costs[key]);
    const costs = get('costs');
    costs.replaceChildren();
    for (const [label, amount] of [...labels.map((label, index) => [label, amounts[index]]),
      [trip.tight ? 'Allocated total' : 'Estimated total', trip.total], ['Budget remaining', trip.budget - trip.total]]) {
      const row = el('div', undefined, 'cost-row');
      row.append(el('dt', label), el('dd', money(amount)));
      costs.append(row);
    }
    chart?.destroy();
    get('budget-chart').parentElement.hidden = !window.Chart || !amounts.some(Boolean);
    if (window.Chart && amounts.some(Boolean)) {
      chart = new window.Chart(get('budget-chart'), { type: 'doughnut',
        data: { labels, datasets: [{ data: amounts, backgroundColor: ['#23876a', '#85b83e', '#5585aa', '#d68d49'], borderWidth: 0 }] },
        options: { responsive: true, maintainAspectRatio: false, cutout: '72%', animation: reduced.matches ? false : { duration: 650 },
          plugins: { legend: { display: false }, tooltip: { callbacks: { label: context => context.label + ' ' + money(context.raw) } } } } });
    }
  }

  async function persist() {
    if (editing) throw new Error('Wait for the itinerary update to finish.');
    if (id !== null) return id;
    if (!saving) {
      save.disabled = true;
      saving = api('/api/trips', 'POST', draft).then(data => {
        id = String(data.id);
        history.replaceState({}, '', '/results?id=' + id);
        save.hidden = true;
        return id;
      }).finally(() => { saving = undefined; save.disabled = false; });
    }
    return saving;
  }

  try {
    status('result-status', 'Loading your itinerary…');
    draft = id === null ? JSON.parse(sessionStorage.getItem('roamly-draft') || 'null') : null;
    if (id === null && !draft) {
      status('result-status', 'There’s no itinerary here yet. Open Explore to plan a trip.');
      return;
    }
    trip = id === null ? draft.trip : await api('/api/trips/' + encodeURIComponent(id));
    status('result-status');
    get('result-content').hidden = false;
    document.title = trip.destination + ' itinerary | Roamly';
    get('trip-region').textContent = trip.region;
    get('trip-title').textContent = trip.destination;
    get('trip-summary').textContent = trip.style[0].toUpperCase() + trip.style.slice(1) + ' trip · ' + trip.source;
    const cover = media(trip.destination, trip.destination, 'destination', true);
    cover.classList.add('active');
    get('trip-cover').append(cover);
    for (const [label, value] of [['Budget', money(trip.budget)], ['Days', trip.days], ['Travellers', trip.travellers], ['Total', money(trip.total)]]) {
      const metric = el('div', label, 'metric');
      metric.append(el('strong', value));
      get('trip-metrics').append(metric);
    }
    if (trip.tight) status('budget-note', 'Typical essentials are about ' + money(trip.baseline) + '. These allocations are spending caps. Check that you can find lodging and meals within them.');
    else if (trip.source === 'Basic local plan') status('budget-note', 'This basic local plan uses estimated costs. Specific venue listings may be unavailable.');
    save.hidden = id !== null;
    save.onclick = async () => {
      try { await persist(); toast('Trip saved to My Trips.'); }
      catch (error) { toast(error.message, true); }
    };
    share.onclick = async () => {
      share.disabled = true;
      try {
        const saved = await persist();
        const url = new URL('/results?id=' + saved, location.origin).href;
        try {
          await navigator.clipboard.writeText(url);
          toast('Trip link copied. It works for people who can reach this server.');
        } catch { window.prompt('Copy this trip link', url); }
      } catch (error) { toast(error.message, true); }
      finally { share.disabled = false; }
    };
    get('print').onclick = () => window.print();
    get('split').onclick = () => {
      const split = get('workspace').classList.toggle('split');
      get('split').setAttribute('aria-pressed', String(split));
      requestAnimationFrame(() => map?.invalidateSize());
    };
    renderItinerary();
    renderVenues();
    drawMap();
    budget();
    icons();
  } catch (error) {
    status('result-status', error.message, true);
  }
}
