const test = require('node:test'), assert = require('node:assert');
const auth = require('../lib/auth'), jobs = require('../lib/jobs');
const env = { APP_PASSWORD: ' पास word \n' };
const req = (cookie, from = '1.1.1.1') => ({ headers: { host: 'x.vercel.app', cookie, 'x-forwarded-for': from } });

test('login: right password gives a cookie that works, expires, and dies when the password changes', async () => {
  const r = await auth.login(req(), 'पास word', { env });
  assert.equal(r.status, 200); assert.match(r.cookie, /HttpOnly; SameSite=Strict/); assert.match(r.cookie, /; Secure/);
  const c = r.cookie.split(';')[0];
  assert.equal(auth.loggedIn(req('a=b; ' + c), env), true);
  assert.equal(auth.loggedIn(req(c), env, Date.now() + 91 * 864e5), false);
  assert.equal(auth.loggedIn(req(c), { APP_PASSWORD: 'other' }), false);
  assert.equal(auth.loggedIn(req(c.replace(/=\d/, '=9')), env), false); // a changed expiry breaks the signature
  assert.equal(auth.loggedIn(req(), env), false);
  assert.equal(auth.loggedIn(req(), {}), true); // no password set
});
test('login: wrong tries are refused and then blocked for that address only', async () => {
  for (let i = 0; i < 10; i++) assert.equal((await auth.login(req('', '2.2.2.2'), 'no', { env, wait: 0 })).status, 401);
  assert.equal((await auth.login(req('', '2.2.2.2'), 'पास word', { env, wait: 0 })).status, 429);
  assert.equal((await auth.login(req('', '3.3.3.3'), 'पास word', { env, wait: 0 })).status, 200);
  assert.equal((await auth.login(req('', '4.4.4.4'), '', { env: {}, wait: 0 })).status, 401);
});

function memory() {
  const files = new Map(); let n = 0;
  return { files, writes: () => n, async read(f) { await null; return files.get(f) || null; },
    async write(f, text, tag) { await null; if ((files.get(f)?.tag || null) !== tag) return false; files.set(f, { text, tag: 't' + ++n }); return true; } };
}
const body = (t, by = 'A', updated = 1) => ({ reports: [{ title: t }], by, updated });

test('jobs: saved by year in one write, listed back, deleted', async () => {
  const d = memory();
  const out = await jobs.save(d, [{ id: '2026-aaaa', rev: 0, body: body('one') }, { id: '2026-bbbb', rev: 0, body: body('two') }, { id: 'jold1', rev: 0, body: body('three') }]);
  assert.deepEqual(out.map(o => o.rev), [1, 1, 1]); assert.equal(d.writes(), 2); assert.deepEqual([...d.files.keys()], ['jobs/2026.json', 'jobs/old.json']);
  await jobs.save(d, [{ id: '2026-aaaa', rev: 1, body: null }]);
  const l = await jobs.list(d, '2026'); assert.equal(l['2026-aaaa'].body, null); assert.equal(l['2026-bbbb'].body.reports[0].title, 'two');
});
test('jobs: a change from another device is never overwritten', async () => {
  const d = memory(), save = c => jobs.save(d, [c]).then(o => o[0]), id = '2026-aaaa';
  await save({ id, rev: 0, body: body('first', 'A', 1) });
  await save({ id, rev: 1, body: body('phone', 'B', 2) });
  const r = await save({ id, rev: 1, body: body('office', 'A', 3) });
  assert.equal(r.conflict, true); assert.equal(r.body.reports[0].title, 'phone');
  assert.equal((await save({ id, rev: 1, body: null })).conflict, true); // nor deleted
  assert.deepEqual(await save({ id, rev: 1, body: body('phone', 'B', 2) }), { id, rev: 2 }); // sent twice, answer lost
  assert.equal((await save({ id, rev: 1, body: body('phone again', 'B', 5) })).rev, 3); // own later draft
});
test('jobs: two devices saving at once both get through', async () => {
  const d = memory();
  await Promise.all(Array.from({ length: 4 }, (_, i) => jobs.save(d, [{ id: '2026-job' + i, rev: 0, body: body('n' + i) }])));
  assert.equal(Object.keys(await jobs.list(d, '2026')).length, 4);
});
test('jobs: odd input is refused', async () => {
  for (const c of [null, [], [{}], [{ id: '__proto__', rev: 0, body: body('x') }], [{ id: '../x/y', rev: 0, body: body('x') }], [{ id: '2026-aaaa', rev: 0, body: { a: 1 } }], [{ id: '2026-aaaa', rev: 0, body: body('x'.repeat(400000)) }]]) assert.equal(await jobs.save(memory(), c), null);
  assert.equal(jobs.yearOf('2099-aaaa'), 'old');
});
test('jobs: a file big enough to come back compressed can still be saved again', async () => {
  // Stands in for the real store: a compressed answer has a weak tag, and a write refuses that tag
  class BlobPreconditionFailedError extends Error {}
  const files = new Map(); let n = 0;
  const store = {
    BlobPreconditionFailedError,
    async get(f) { const b = files.get(f); return b ? { statusCode: 200, stream: b.text, blob: { etag: (b.text.length > 1000 ? 'W/' : '') + b.tag } } : null; },
    async put(f, text, { ifMatch, allowOverwrite }) {
      const b = files.get(f); if (b && !allowOverwrite) throw new Error('This blob already exists');
      if (ifMatch && ifMatch !== b?.tag) throw new BlobPreconditionFailedError('ETag mismatch');
      files.set(f, { text, tag: `"t${++n}"` });
    },
  };
  const at = require.resolve('@vercel/blob'), was = require.cache[at];
  require.cache[at] = { id: at, filename: at, loaded: true, exports: store };
  try {
    const d = jobs.blobDisk(), id = '2026-aaaa';
    await jobs.save(d, [{ id, rev: 0, body: body('x'.repeat(3000)) }]);
    assert.deepEqual(await jobs.save(d, [{ id, rev: 1, body: body('y'.repeat(3000), 'A', 2) }]), [{ id, rev: 2 }]);
    assert.equal(await d.write('jobs/2026.json', '{}', '"t1"'), false); // an old tag is still refused
  } finally { if (was) require.cache[at] = was; else delete require.cache[at]; }
});
