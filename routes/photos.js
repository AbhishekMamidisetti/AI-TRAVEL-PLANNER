'use strict';

const express = require('express');
const { cleanText } = require('../services/input');
const photo = require('../services/images');
const router = express.Router();

router.get('/', async (req, res) => {
  const q = cleanText(req.query.q);
  const destination = cleanText(req.query.destination);
  if (!q || !destination || q.length > 120 || destination.length > 120) {
    return res.status(400).json({ error: 'Choose a valid photo subject.' });
  }
  const image = await photo(q, destination);
  res.set('Cache-Control', image ? 'public, max-age=3600' : 'public, max-age=180');
  res.json({ image });
});

module.exports = router;
