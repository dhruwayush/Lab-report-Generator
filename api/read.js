// Vercel function: POST /api/read
const { read } = require('../lib/gemini');

module.exports = async (req, res) => {
  res.setHeader('cache-control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ code: 'failed' });
  let body; try { body = req.body; } catch { return res.status(400).json({ code: 'failed' }); }
  const r = await read({ body, password: req.headers['x-app-password'], hosted: true });
  res.status(r.status).json(r.body);
};
