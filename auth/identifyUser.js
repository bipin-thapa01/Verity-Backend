import supabase from '../config/supabase.js';

const identifyUser = async (req, res, next) => {
  const authorization = req.get('authorization');

  if (!authorization) {
    return next();
  }

  const [scheme, accessToken, ...extra] = authorization.trim().split(/\s+/);
  if (scheme?.toLowerCase() !== 'bearer' || !accessToken || extra.length) {
    return res.status(401).json({ error: 'Use Authorization: Bearer <access-token>.' });
  }

  try {
    const { data, error } = await supabase.auth.getUser(accessToken);
    if (error || !data.user) {
      return res.status(401).json({ error: 'Invalid or expired access token.' });
    }

    req.user = data.user;
    req.accessToken = accessToken;
    return next();
  } catch (error) {
    console.error('Unable to verify access token:', error.message);
    return res.status(503).json({ error: 'Unable to verify access token right now.' });
  }
};

export default identifyUser;
