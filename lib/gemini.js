// Sends the uploaded pages to Gemini. The API key stays on the server and never reaches the browser.
const { createHash, timingSafeEqual } = require('node:crypto');

const DEFAULT_MODEL = 'gemini-3.8-flash';
const TIMEOUT = 270000; // stays under maxDuration in vercel.json
const fail = (status, code) => ({ status, body: { code } });
const same = (a, b) => timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest());

// env and fetch are passed in so this can be tested without a key.
async function read({ body, password = '', env = process.env, hosted, fetch = globalThis.fetch }) {
  // On a public address anyone could spend the key, so a password is compulsory there.
  const wanted = (env.APP_PASSWORD || '').trim(); // a pasted space or line break must not lock the owner out
  if (wanted) {
    let given = ''; try { given = decodeURIComponent(password); } catch {}
    if (!same(given.trim(), wanted)) return fail(401, 'password');
  } else if (hosted) return fail(503, 'no_password');
  const key = (env.GEMINI_API_KEY || '').trim();
  if (!key) return fail(503, 'no_key');

  const { prompt, images } = body || {};
  if (typeof prompt !== 'string' || !prompt || prompt.length > 200000 || !Array.isArray(images) || images.length > 40 || !images.every(i => typeof i === 'string')) return fail(400, 'failed');

  // Copying from a page needs little reasoning. At the default level a scanned letter ran past 110 seconds.
  const parts = [...images.map(data => ({ inline_data: { mime_type: 'image/jpeg', data } })), { text: prompt }];
  const model = (env.GEMINI_MODEL || '').trim() || DEFAULT_MODEL;
  let res, out; const started = Date.now();
  try {
    res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({ contents: [{ role: 'user', parts }], generationConfig: { responseMimeType: 'application/json', thinkingConfig: { thinkingLevel: 'low' } } }),
      signal: AbortSignal.timeout(TIMEOUT),
    });
    out = await res.json();
  } catch (e) { console.error('Gemini request failed:', e.message); return fail(504, e.name === 'TimeoutError' ? 'slow' : 'failed'); }
  console.log(`Gemini ${model}: ${res.status} in ${Math.round((Date.now() - started) / 1000)} s, ${images.length} images`);

  if (!res.ok) {
    const why = out?.error?.message || '';
    console.error('Gemini answered', res.status, why);
    if (res.status === 429) return fail(429, 'rate_limited');
    if (res.status === 503) return fail(503, 'busy');
    if (res.status === 401 || res.status === 403 || /api key/i.test(why)) return fail(502, 'bad_key');
    if (res.status === 404) return fail(502, 'bad_model');
    return fail(502, 'failed');
  }
  const got = out.candidates?.[0];
  if (!got || out.promptFeedback?.blockReason || /SAFETY|PROHIBITED|BLOCKLIST|RECITATION|SPII/.test(got.finishReason || '')) return fail(422, 'refused');
  const text = (got.content?.parts || []).filter(p => !p.thought).map(p => p.text || '').join('').trim().replace(/^```(?:json)?\s*|\s*```$/g, '');
  try { return { status: 200, body: { answer: JSON.parse(text) } }; }
  catch { console.error('Gemini answer was not complete JSON, finish reason', got.finishReason); return fail(502, 'invalid_json'); }
}

module.exports = { read, DEFAULT_MODEL };
