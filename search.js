import { Router } from 'express';
import scrapeDaraz from './scrapers/daraz.js';
import scrapeHamroBazar from './scrapers/hamroBazar.js';

const search = Router();

search.get('/', async (req, res) => {
  const searchKey = req.query.key;

  if (typeof searchKey !== 'string' || !searchKey.trim()) {
    return res.status(400).json({ error: 'Provide a search key in the key query parameter.' });
  }

  try {
    const darazJson = await scrapeDaraz(searchKey.trim());
    const hamroBazar = await scrapeHamroBazar(searchKey.trim());
    return res.json({
      'daraz': darazJson,
      'hamroBazar': hamroBazar,
    });
  } catch (error) {
    console.error('Daraz search failed:', error.message);
    return res.status(502).json({ error: 'Could not fetch search results from Daraz.' });
  }
});

export default search;