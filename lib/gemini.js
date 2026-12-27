// Sends the uploaded pages to Gemini. The API key stays on the server and never reaches the browser.
const { createHash, timingSafeEqual } = require('node:crypto');

// Tried in order. Google often answers 503 or stalls when the newest model is busy, so move on instead of failing.
// The waits (seconds) add up to less than maxDuration in vercel.json.
const MODELS = [['gemini-3.8-flash', 60], ['gemini-3.6-flash', 80], ['gemini-3.5-flash-lite', 80]];
const fail = (status, code) => ({ status, body: { code } });
const same = (a, b) => timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest());

// env and fetch are passed in so this can be tested without a key.
async function read({ body, password = '', env = process.env, hosted, fetch = globalThis.fetch, pause = 2000 }) {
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
  const chosen = (env.GEMINI_MODEL || '').trim();
  const models = chosen ? [[chosen, 60], ...MODELS.filter(([m]) => m !== chosen).slice(-2)] : MODELS;
  const payload = JSON.stringify({ contents: [{ role: 'user', parts }], generationConfig: { responseMimeType: 'application/json', thinkingConfig: { thinkingLevel: 'low' } } });

  let last;
  for (const [n, [model, seconds]] of models.entries()) {
    let r = await call(fetch, key, model, payload, seconds);
    if (n === 0 && r.code === 'busy') { await new Promise(ok => setTimeout(ok, pause)); r = await call(fetch, key, model, payload, seconds); }
    if (r.out) return finish(r.out, model, n > 0);
    if (r.code === 'bad_key') return fail(502, 'bad_key'); // no other model will accept it either
    last = r;
  }
  return fail(last.status, last.code);
}

// One request. Resolves with {out} or {status, code}.
async function call(fetch, key, model, body, seconds) {
  const started = Date.now(), took = () => `${Math.round((Date.now() - started) / 1000)} s`;
  let res, out;
  try {
    res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': key }, body, signal: AbortSignal.timeout(seconds * 1000),
    });
    out = await res.json();
  } catch (e) { console.error(`Gemini ${model}: no answer after ${took()}:`, e.message); return { status: 504, code: e.name === 'TimeoutError' ? 'slow' : 'failed' }; }
  const why = out?.error?.message || '';
  console.log(`Gemini ${model}: ${res.status} in ${took()}`, why);
  if (res.ok) return { out };
  if (res.status === 429) return { status: 429, code: 'rate_limited' };
  if (res.status === 503) return { status: 503, code: 'busy' };
  if (res.status === 401 || res.status === 403 || /api key/i.test(why)) return { status: 502, code: 'bad_key' };
  if (res.status === 404) return { status: 502, code: 'bad_model' };
  return { status: 502, code: 'failed' };
}

function finish(out, model, backup) {
  const got = out.candidates?.[0];
  if (!got || out.promptFeedback?.blockReason || /SAFETY|PROHIBITED|BLOCKLIST|RECITATION|SPII/.test(got.finishReason || '')) return fail(422, 'refused');
  const text = (got.content?.parts || []).filter(p => !p.thought).map(p => p.text || '').join('').trim().replace(/^```(?:json)?\s*|\s*```$/g, '');
  try { return { status: 200, body: { answer: JSON.parse(text), model, backup } }; }
  catch { console.error('Gemini answer was not complete JSON, finish reason', got.finishReason); return fail(502, 'invalid_json'); }
}

module.exports = { read };
