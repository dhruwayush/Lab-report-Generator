// GET ?year=2026: that year's saved jobs.  POST {jobs: [...]}: save changes (see lib/jobs.js).
const auth = require('../lib/auth'), jobs = require('../lib/jobs');

module.exports = async (req, res) => {
  res.setHeader('cache-control', 'no-store');
  // Without a password there is no online saving at all, so client details are never open to the public.
  if (!auth.wanted() || !jobs.configured()) return res.status(503).json({ code: 'no_storage' });
  if (!auth.loggedIn(req)) return res.status(401).json({ code: 'login' });
  try {
    if (req.method === 'GET') {
      const { year } = req.query;
      if (!jobs.years().includes(year)) return res.status(400).json({ code: 'failed' });
      return res.status(200).json({ jobs: await jobs.list(jobs.blobDisk(), year) });
    }
    if (req.method !== 'POST') return res.status(405).json({ code: 'failed' });
    let body; try { body = req.body; } catch { return res.status(400).json({ code: 'failed' }); }
    const saved = await jobs.save(jobs.blobDisk(), body?.jobs);
    return saved ? res.status(200).json({ saved }) : res.status(400).json({ code: 'failed' });
  } catch (e) {
    console.error('Saved jobs:', e.name, e.message);
    return res.status(502).json({ code: 'storage' });
  }
};
