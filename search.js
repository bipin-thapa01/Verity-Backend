import { Router } from 'express';
import { createClient } from '@supabase/supabase-js';
import supabase from './config/supabase.js';
import scrapeDaraz from './scrapers/daraz.js';
import scrapeHamroBazar from './scrapers/hamroBazar.js';
import scrapeDarazReviews from './scrapers/darazReviews.js';
import analyzeDarazReviews from './analysis/geminiReviewAnalysis.js';
import { trustScore as calculateProductSignalsScore } from './scoreCalc/score.js';
import saveAIReviewRun from './training/saveAIReviewRun.js';

const search = Router();

const incrementSearchCount = async (key) => {
  try {
    const { error } = await supabase.rpc('increment_search_count', { search_key: key });
    if (error) {
      console.error('Unable to increment search count:', error.message);
    }
  } catch (error) {
    console.error('Unable to increment search count:', error.message);
  }
};

search.get('/popular', async (req, res) => {
  try {
    const { data, error } = await supabase.rpc('get_popular_searches');

    if (error) {
      console.error('Unable to load popular searches:', {
        code: error.code,
        message: error.message,
        details: error.details,
        hint: error.hint,
      });
      return res.status(500).json({ error: 'Could not load popular searches.' });
    }

    return res.json({ popularSearches: data ?? [] });
  } catch (error) {
    console.error('Unable to load popular searches:', error.message);
    return res.status(500).json({ error: 'Could not load popular searches.' });
  }
});

search.post('/detailed-analysis', async (req, res) => {
  const itemUrl = req.body?.itemUrl;

  if (typeof itemUrl !== 'string' || !itemUrl.trim()) {
    return res.status(400).json({
      error: 'Provide a Daraz product URL in the itemUrl field.',
      code: 'INVALID_ITEM_URL',
    });
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(itemUrl.trim(), 'https://www.daraz.com.np');
  } catch {
    return res.status(400).json({
      error: 'itemUrl must be a valid Daraz Nepal product URL.',
      code: 'INVALID_ITEM_URL',
    });
  }

  const allowedHosts = new Set(['www.daraz.com.np', 'daraz.com.np']);
  const itemIdMatch = parsedUrl.pathname.match(/\/products\/.*-i(\d+)(?:-s\d+)?\.html$/i);
  if (
    parsedUrl.protocol !== 'https:' ||
    !allowedHosts.has(parsedUrl.hostname.toLowerCase()) ||
    !itemIdMatch
  ) {
    return res.status(400).json({
      error: 'itemUrl must be a Daraz Nepal product URL containing a product item ID.',
      code: 'INVALID_ITEM_URL',
    });
  }

  try {
    const result = await scrapeDarazReviews(itemIdMatch[1]);

    const suppliedSignals = req.body?.productSignals && typeof req.body.productSignals === 'object'
      && !Array.isArray(req.body.productSignals)
      ? req.body.productSignals
      : {};
    const scoringSignals = {
      priceShow: suppliedSignals.priceShow,
      originalPrice: suppliedSignals.originalPrice,
      ratingScore: suppliedSignals.ratingScore ?? result.averageRating,
      review: suppliedSignals.review ?? result.reviewCount,
      itemSoldCntShow: suppliedSignals.itemSoldCntShow,
    };
    const initialScore = calculateProductSignalsScore(scoringSignals);

    if (result.commentCount === 0) {
      return res.json({
        ...result,
        trustScore: initialScore,
        scoreBreakdown: { productSignals: initialScore, reviewSentiment: null },
        analysis: null,
        trainingDataSaved: false,
      });
    }

    try {
      const analysis = await analyzeDarazReviews(result);
      const reviewSentimentScore = analysis.score;
      const finalTrustScore = Number(((initialScore + reviewSentimentScore) / 2).toFixed(3));
      const { trainingData, ...analysisOutput } = analysis;
      const analysisDetails = { ...analysisOutput };
      delete analysisDetails.score;

      const trainingDataSaved = await saveAIReviewRun({
        productItemId: result.itemId,
        productName: result.productName,
        provider: trainingData.provider,
        modelName: trainingData.modelName,
        promptVersion: trainingData.promptVersion,
        productSignals: scoringSignals,
        productSignalsScore: initialScore,
        reviewSentimentScore,
        combinedTrustScore: finalTrustScore,
        reviewCount: result.reviewCount,
        commentCount: result.commentCount,
        modelInput: trainingData.modelInput,
        promptText: trainingData.promptText,
        generationConfig: trainingData.generationConfig,
        modelOutput: trainingData.modelOutput,
        normalizedAnalysis: analysisDetails,
      });

      return res.json({
        ...result,
        trustScore: finalTrustScore,
        scoreBreakdown: {
          productSignals: initialScore,
          reviewSentiment: reviewSentimentScore,
        },
        analysis: analysisDetails,
        trainingDataSaved,
      });
    } catch (error) {
      console.error('Gemini review analysis failed:', {
        code: error.code,
        status: error.status,
        message: error.message,
      });

      if (error.code === 'AI_NOT_CONFIGURED') {
        return res.status(503).json({
          error: 'Review analysis is not configured on the backend.',
          code: error.code,
        });
      }
      if (error.code === 'GEMINI_RATE_LIMIT') {
        return res.status(429).json({
          error: 'The AI analysis quota is temporarily exhausted. Please try again later.',
          code: error.code,
        });
      }
      if (error.code === 'GEMINI_TIMEOUT') {
        return res.status(504).json({
          error: 'The AI analysis took too long. Please try again.',
          code: error.code,
        });
      }

      return res.status(502).json({
        error: 'Could not analyze the Daraz reviews right now.',
        code: error.code || 'GEMINI_ANALYSIS_FAILED',
      });
    }
  } catch (error) {
    if (error.code === 'REVIEWS_PAGE_LIMIT') {
      return res.status(422).json({ error: error.message, code: error.code });
    }

    console.error('Daraz detailed analysis review fetch failed:', {
      code: error.code,
      upstreamCode: error.upstreamCode,
      message: error.message,
    });
    if (error.code === 'DARAZ_REVIEWS_BLOCKED') {
      return res.status(503).json({
        error: 'Daraz is temporarily blocking review requests. Try again later.',
        code: error.code,
      });
    }
    if (error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT') {
      return res.status(504).json({
        error: 'Daraz took too long to return product reviews. Please try again.',
        code: 'DARAZ_TIMEOUT',
      });
    }

    return res.status(502).json({
      error: 'Could not fetch reviews from Daraz. Please try again later.',
      code: error.code || 'DARAZ_REVIEWS_FAILED',
    });
  }
});

search.get('/', async (req, res) => {
  const searchKey = req.query.key;

  if (typeof searchKey !== 'string' || !searchKey.trim()) {
    return res.status(400).json({ error: 'Provide a search key in the key query parameter.' });
  }

  const normalizedSearchKey = searchKey.trim();
  let historyInsertSucceeded = false;

  if (req.user?.email && req.accessToken) {
    try {
      const userSupabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_PUBLISHABLE_KEY, {
        global: { headers: { Authorization: `Bearer ${req.accessToken}` } },
      });
      const { error } = await userSupabase.from('search_history').insert({
        email: req.user.email,
        key: normalizedSearchKey,
      });

      if (error) {
        console.error('Unable to save search history:', error.message);
      } else {
        historyInsertSucceeded = true;
      }
    } catch (error) {
      console.error('Unable to save search history:', error.message);
    }
  }

  // Successful authenticated inserts are counted by the database trigger.
  // Anonymous searches, and failed history inserts, use the aggregate RPC.
  if (!historyInsertSucceeded) {
    await incrementSearchCount(normalizedSearchKey);
  }

  const [darazResult, hamroResult] = await Promise.allSettled([
    scrapeDaraz(normalizedSearchKey),
    scrapeHamroBazar(normalizedSearchKey),
  ]);

  const darazJson = darazResult.status === 'fulfilled' ? darazResult.value : null;
  const hamroJson = hamroResult.status === 'fulfilled' ? hamroResult.value : null;

  if (darazResult.status === 'rejected') {
    console.error('Daraz search failed:', darazResult.reason.message);
  }
  if (hamroResult.status === 'rejected') {
    console.error('Hamrobazaar search failed:', hamroResult.reason.message);
  }

  if (!darazJson && !hamroJson) {
    return res.status(502).json({ error: 'Could not fetch search results from any site.' });
  }

  return res.json({
    daraz: darazJson ?? [],
    hamrobazaar: hamroJson ?? [],
  });
});

export default search;
