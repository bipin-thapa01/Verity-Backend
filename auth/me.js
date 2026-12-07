import { Router } from 'express';
import { createClient } from '@supabase/supabase-js';

const me = Router();

const requireAuthenticatedUser = (req, res, next) => {
  if (!req.user || !req.accessToken) {
    return res.status(401).json({ error: 'You must be logged in.' });
  }

  return next();
};

const createRequestClient = (accessToken) => createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_PUBLISHABLE_KEY,
  {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  },
);

me.get('/', requireAuthenticatedUser, (req, res) => (
  res.json({ user: req.user })
));

me.get('/search-history', requireAuthenticatedUser, async (req, res) => {
  if (!req.user.email) {
    return res.status(400).json({
      error: 'This account does not have an email address for search history.',
      code: 'SEARCH_HISTORY_EMAIL_REQUIRED',
    });
  }

  const requestedLimit = req.query.limit === undefined ? 20 : Number(req.query.limit);
  const requestedOffset = req.query.offset === undefined ? 0 : Number(req.query.offset);
  if (
    !Number.isInteger(requestedLimit) || requestedLimit < 1
    || !Number.isInteger(requestedOffset) || requestedOffset < 0
  ) {
    return res.status(400).json({
      error: 'limit must be a positive integer and offset must be a non-negative integer.',
      code: 'INVALID_PAGINATION',
    });
  }

  const limit = Math.min(requestedLimit, 100);

  try {
    const userSupabase = createRequestClient(req.accessToken);
    const { data, error, count } = await userSupabase
      .from('search_history')
      .select('id, key, created_at', { count: 'exact' })
      .eq('email', req.user.email)
      .order('created_at', { ascending: false })
      .range(requestedOffset, requestedOffset + limit - 1);

    if (error) {
      console.error('Unable to load user search history:', {
        code: error.code,
        message: error.message,
        details: error.details,
      });
      return res.status(500).json({ error: 'Could not load search history.' });
    }

    const total = count ?? 0;
    return res.json({
      history: data ?? [],
      pagination: {
        limit,
        offset: requestedOffset,
        total,
        hasMore: requestedOffset + (data?.length ?? 0) < total,
      },
    });
  } catch (error) {
    console.error('Unable to load user search history:', error.message);
    return res.status(500).json({ error: 'Could not load search history.' });
  }
});

me.patch('/', requireAuthenticatedUser, async (req, res) => {
  const body = req.body;
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return res.status(400).json({ error: 'Provide a JSON object with name and/or password.' });
  }

  if (Object.hasOwn(body, 'email') || Object.hasOwn(body, 'mail')) {
    return res.status(400).json({
      error: 'Email address changes are not supported.',
      code: 'EMAIL_UPDATE_NOT_ALLOWED',
    });
  }

  const unsupportedFields = Object.keys(body).filter((key) => !['name', 'password'].includes(key));
  if (unsupportedFields.length > 0) {
    return res.status(400).json({
      error: 'Only name and password can be updated.',
      code: 'UNSUPPORTED_PROFILE_FIELD',
    });
  }

  const updates = {};
  if (Object.hasOwn(body, 'name')) {
    if (typeof body.name !== 'string' || !body.name.trim()) {
      return res.status(400).json({ error: 'name must be a non-empty string.' });
    }
    updates.data = { ...req.user.user_metadata, name: body.name.trim() };
  }

  if (Object.hasOwn(body, 'password')) {
    if (typeof body.password !== 'string' || !body.password) {
      return res.status(400).json({ error: 'password must be a non-empty string.' });
    }
    updates.password = body.password;
  }

  if (Object.keys(updates).length === 0) {
    return res.status(400).json({ error: 'Provide name and/or password to update.' });
  }

  try {
    const response = await fetch(`${process.env.SUPABASE_URL}/auth/v1/user`, {
      method: 'PUT',
      headers: {
        apikey: process.env.SUPABASE_PUBLISHABLE_KEY,
        Authorization: `Bearer ${req.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(updates),
      signal: AbortSignal.timeout(15000),
    });
    const result = await response.json().catch(() => null);

    if (!response.ok) {
      if (response.status === 401) {
        return res.status(401).json({ error: 'Invalid or expired access token.' });
      }
      if (response.status >= 400 && response.status < 500) {
        return res.status(400).json({
          error: result?.msg ?? result?.message ?? 'Supabase rejected the profile update.',
        });
      }

      console.error('Supabase profile update failed:', {
        status: response.status,
        message: result?.message ?? result?.msg,
      });
      return res.status(502).json({ error: 'Could not update profile right now.' });
    }

    return res.json({ message: 'Profile updated successfully.', user: result });
  } catch (error) {
    console.error('Supabase profile update request failed:', error.message);
    return res.status(502).json({ error: 'Could not update profile right now.' });
  }
});

export default me;
