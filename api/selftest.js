// Temporary, on a test branch only: does lib/jobs.js work against the real store? Uses its own test file.
const jobs = require('../lib/jobs');
module.exports = async (req, res) => {
  const real = jobs.blobDisk(), log = [], pre = 'selftest/' + Date.now() + '/', disk = { read: f => real.read(pre + f), write: (f, t, g) => real.write(pre + f, t, g) };
  const b = (t, by, u) => ({ reports: [{ title: t }], by, updated: u }), id = '2026-self';
  try {
    log.push(['configured', jobs.configured()], ['empty', await jobs.list(disk, '2026')]);
    log.push(['create', await jobs.save(disk, [{ id, rev: 0, body: b('one', 'A', 1) }])]);
    log.push(['update', await jobs.save(disk, [{ id, rev: 1, body: b('दो', 'B', 2) }])]);
    log.push(['read back at once', await jobs.list(disk, '2026')]);
    log.push(['conflict', await jobs.save(disk, [{ id, rev: 1, body: b('three', 'A', 3) }])]);
    log.push(['stale write refused', await disk.write('jobs/2026.json', '{}', '"nonsense"')], ['second create refused', await disk.write('jobs/2026.json', '{}', null)]);
    await Promise.all([1, 2, 3].map(i => jobs.save(disk, [{ id: '2026-par' + i, rev: 0, body: b('p' + i, 'A', 1) }])));
    log.push(['parallel', Object.keys(await jobs.list(disk, '2026'))]);
  } catch (e) { log.push(['ERROR', e.name, e.message]); }
  try { const { del } = require('@vercel/blob'); await del(pre + 'jobs/2026.json'); log.push(['cleaned', await disk.read('jobs/2026.json')]); } catch (e) { log.push(['clean error', e.message]); }
  res.status(200).json(log);
};
