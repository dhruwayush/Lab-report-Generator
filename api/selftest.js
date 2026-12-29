// Temporary, on a test branch only: which version tags does the store give for small and larger files?
const { get, put, head, del, list } = require('@vercel/blob');
module.exports = async (req, res) => {
  const log = [], pre = 'selftest/' + Date.now() + '/', o = { access: 'private', contentType: 'application/json' };
  const seen = async (n, headers) => { const r = await get(n, { access: 'private', useCache: false, headers }); const t = r && await new Response(r.stream).text(); return r && { etag: r.blob.etag, enc: r.headers.get('content-encoding'), cache: r.headers.get('x-vercel-cache'), len: t.length }; };
  const tryPut = async (n, t, tag) => { try { const p = await put(n, t, { ...o, allowOverwrite: true, ifMatch: tag }); return ['ok', p.etag]; } catch (e) { return [e.name, e.message]; } };
  try {
    for (const b of (await list({ prefix: 'jobs/' })).blobs) log.push([b.pathname, b.size, { list: b.etag, head: (await head(b.pathname)).etag, get: await seen(b.pathname), plain: await seen(b.pathname, { 'accept-encoding': 'identity' }) }]);
    for (const size of [200, 5000]) {
      const n = pre + size + '.json', text = JSON.stringify({ a: 'word '.repeat(size / 5) });
      const p = await put(n, text, o), g = await seen(n), i = await seen(n, { 'accept-encoding': 'identity' });
      log.push([size, { put: p.etag, head: (await head(n)).etag, get: g, plain: i }]);
      log.push([size, 'write with get tag', await tryPut(n, text + ' ', g.etag)]);
      log.push([size, 'write with head tag', await tryPut(n, text + '  ', (await head(n)).etag)]);
      await del(n);
    }
  } catch (e) { log.push(['ERROR', e.name, e.message]); }
  res.status(200).json(log);
};
