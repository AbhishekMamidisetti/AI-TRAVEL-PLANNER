'use strict';

try {
  const theme = localStorage.getItem('roamly-theme');
  if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;
} catch {}
