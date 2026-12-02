export const get = id => document.getElementById(id);
export const reduced = matchMedia('(prefers-reduced-motion: reduce)');
export const money = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format;
export const store = (key, value) => {
  try {
    if (value !== undefined) localStorage.setItem(key, JSON.stringify(value));
    else return JSON.parse(localStorage.getItem(key));
  } catch {}
  return null;
};

export function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

export function icon(name) {
  const node = el('i');
  node.dataset.lucide = name;
  node.setAttribute('aria-hidden', 'true');
  return node;
}

export function icons() {
  window.lucide?.createIcons({ attrs: { 'aria-hidden': 'true', 'stroke-width': 1.8 } });
}

export function button(label, callback, className = 'secondary', symbol) {
  const control = el('button', undefined, className);
  control.type = 'button';
  if (symbol) control.append(icon(symbol));
  control.append(document.createTextNode(label));
  control.addEventListener('click', callback);
  return control;
}

export function status(id, message = '', error = false) {
  const node = get(id);
  node.textContent = message;
  node.hidden = !message;
  node.classList.toggle('error', error);
}

export function toast(message, error = false) {
  const node = el('p', message, error ? 'notice error' : 'notice');
  get('toasts').append(node);
  setTimeout(() => node.remove(), 4500);
}

export async function api(url, method = 'GET', body) {
  let response;
  let data;
  try {
    response = await fetch(url, { method, signal: AbortSignal.timeout(22000), ...(body === undefined ? {} : {
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    }) });
    if (response.status === 204) return;
    data = await response.json();
  } catch {
    throw new Error('Could not reach the planner. Check your connection and try again.');
  }
  if (!response.ok) throw new Error(data.error || 'The request failed. Try again.');
  return data;
}

const photos = new Map();
const photoObserver = typeof IntersectionObserver === 'function' ? new IntersectionObserver(entries => {
  for (const entry of entries) {
    if (!entry.isIntersecting) continue;
    photoObserver.unobserve(entry.target);
    entry.target.loadPhoto();
  }
}, { rootMargin: '280px' }) : null;

export function media(name, destination, kind = 'place', immediate = false) {
  const figure = el('figure', undefined, 'media');
  figure.dataset.kind = kind;
  const fallback = el('span');
  fallback.append(icon(kind === 'food' ? 'utensils' : kind === 'destination' ? 'compass' : 'map-pin'));
  figure.append(fallback);
  if (!name) return figure;
  figure.loadPhoto = async () => {
    const key = JSON.stringify([name, destination]);
    figure.classList.add('pending');
    if (!photos.has(key)) {
      const query = new URLSearchParams({ q: name, destination });
      photos.set(key, api('/api/photos?' + query).then(data => data.image).catch(() => null));
    }
    const data = await photos.get(key);
    if (!figure.isConnected || !data) {
      figure.classList.remove('pending');
      return;
    }
    const img = el('img');
    img.alt = data.context ? destination + ' scenery' : name;
    img.loading = immediate ? 'eager' : 'lazy';
    img.decoding = 'async';
    const fallback = () => {
      clearTimeout(timer);
      img.remove();
      figure.classList.remove('pending', 'loaded');
    };
    const timer = setTimeout(fallback, 10000);
    img.addEventListener('load', () => {
      clearTimeout(timer);
      if (!img.isConnected) return;
      figure.classList.remove('pending');
      figure.classList.add('loaded');
      const credit = el('a', (data.context ? destination + ' scenery · ' : '') + data.credit, 'media-credit');
      credit.href = data.link;
      credit.target = '_blank';
      credit.rel = 'noopener noreferrer';
      credit.title = data.title || data.credit;
      figure.append(credit);
    }, { once: true });
    img.addEventListener('error', fallback, { once: true });
    img.src = data.url;
    figure.append(img);
  };
  if (immediate || !photoObserver) queueMicrotask(figure.loadPhoto);
  else photoObserver.observe(figure);
  return figure;
}

export function skeleton(target, count = 4) {
  target.replaceChildren(...Array.from({ length: count }, () => el('div', undefined, 'skeleton')));
  target.setAttribute('aria-busy', 'true');
}

export function reveal() {
  if (reduced.matches || typeof IntersectionObserver !== 'function') return;
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) if (entry.isIntersecting) {
      entry.target.classList.add('visible');
      observer.unobserve(entry.target);
    }
  }, { threshold: .08 });
  document.querySelectorAll('.reveal').forEach(node => {
    node.classList.add('enhanced-reveal');
    observer.observe(node);
  });
}
