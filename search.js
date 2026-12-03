import { Router } from 'express';
import scrapeDaraz from './scrapers/daraz.js';
import scrapeHamroBazar from './scrapers/hamroBazar.js';

const search = Router();

search.get('/', async (req, res) => {
  const searchKey = req.query.key;

  if (typeof searchKey !== 'string' || !searchKey.trim()) {
    return res.status(400).json({ error: 'Provide a search key in the key query parameter.' });
  }

  let darazJson, hamroBazarJson;

  try {
    darazJson = await scrapeDaraz(searchKey.trim());
  } catch (error) {
    console.error('Daraz search failed:', error.message);
  }

  // try {
  //   hamroBazarJson = await scrapeHamroBazar(searchKey.trim());
  // } catch (error) {
  //   console.error('HamroBazaar search failed:', error.message);
  // }

  if(!darazJson){
    return res.status(502).json({ error: 'Could not fetch search results from any site.' });
  }

  return res.json({
    'daraz': darazJson,
  });
});

export default search;
