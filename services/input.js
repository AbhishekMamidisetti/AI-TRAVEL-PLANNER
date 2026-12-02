'use strict';

function cleanText(value, multiline = false) {
  if (typeof value !== 'string') return '';
  const forbidden = multiline ? /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u : /[\u0000-\u001f\u007f]/u;
  return forbidden.test(value) ? '' : value.normalize('NFC').trim();
}

module.exports = { cleanText };
