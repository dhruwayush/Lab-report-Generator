// Pages of a long letter, held by Google's own Files service until Gemini has read them. One request to our server can carry only
// about 4.5 MB, so a long letter comes in page by page. The files are deleted after the reading; Google drops any leftovers after 48 hours.
const HOST = 'https://generativelanguage.googleapis.com';
const headers = env => ({ 'x-goog-api-key': (env.GEMINI_API_KEY || '').trim() });
const NAME = /^files\/[a-z0-9-]{1,60}$/;
const isName = n => typeof n === 'string' && NAME.test(n);
const uri = n => `${HOST}/v1beta/${n}`;

// Resolves with {status, body: {name}} or {status, body: {code}}
async function keep(image, { env = process.env, fetch = globalThis.fetch } = {}) {
  if (!headers(env)['x-goog-api-key']) return { status: 503, body: { code: 'no_key' } };
  const data = typeof image === 'string' ? Buffer.from(image, 'base64') : Buffer.alloc(0);
  if (data[0] !== 0xff || data[1] !== 0xd8) return { status: 400, body: { code: 'failed' } }; // JPEG only
  let why = '';
  for (let turn = 0; turn < 2; turn++) {
    try {
      const res = await fetch(`${HOST}/upload/v1beta/files`, {
        method: 'POST', headers: { ...headers(env), 'content-type': 'image/jpeg', 'x-goog-upload-protocol': 'raw' }, body: data, signal: AbortSignal.timeout(60000),
      });
      const out = await res.json().catch(() => null);
      if (res.ok && isName(out?.file?.name)) return { status: 200, body: { name: out.file.name } };
      why = `${res.status} ${out?.error?.message || ''}`;
      if (res.status === 401 || res.status === 403 || /api key/i.test(why)) { console.error('Keeping a page:', why); return { status: 502, body: { code: 'bad_key' } }; }
    } catch (e) { why = e.message; }
  }
  console.error('Keeping a page:', why);
  return { status: 502, body: { code: 'upload' } };
}

// Never fails and never holds up an answer for long
async function drop(names, { env = process.env, fetch = globalThis.fetch } = {}) {
  await Promise.allSettled(names.map(n => fetch(uri(n), { method: 'DELETE', headers: headers(env), signal: AbortSignal.timeout(4000) })));
}

module.exports = { keep, drop, isName, uri };
