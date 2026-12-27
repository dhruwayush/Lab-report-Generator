// GET: is a login needed, and is online saving on?  POST {password}: log in.  DELETE: log out.
const auth = require('../lib/auth'), jobs = require('../lib/jobs');

module.exports = async (req, res) => {
  res.setHeader('cache-control', 'no-store');
  if (req.method === 'GET') return res.status(200).json({ needed: !!auth.wanted(), ok: auth.loggedIn(req), online: !!auth.wanted() && jobs.configured(), years: jobs.years() });
  if (req.method === 'DELETE') { res.setHeader('set-cookie', auth.logout(req)); return res.status(200).json({ ok: true }); }
  if (req.method !== 'POST') return res.status(405).json({ code: 'failed' });
  let body; try { body = req.body; } catch { return res.status(400).json({ code: 'failed' }); }
  const r = await auth.login(req, body?.password);
  if (r.cookie) res.setHeader('set-cookie', r.cookie);
  res.status(r.status).json(r.body);
};
