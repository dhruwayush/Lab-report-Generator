// POST {image}: hand one page of a long letter to Google, ready for /api/read
const { keep } = require('../lib/pages'), auth = require('../lib/auth');

module.exports = async (req, res) => {
  res.setHeader('cache-control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ code: 'failed' });
  if (!auth.loggedIn(req)) return res.status(401).json({ code: 'login' });
  let body; try { body = req.body; } catch { return res.status(400).json({ code: 'failed' }); }
  const r = await keep(body?.image);
  res.status(r.status).json(r.body);
};
