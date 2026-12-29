// Sends the uploaded pages to Gemini. The API key stays on the server and never reaches the browser.

const { isName, uri } = require('./pages');

// Tried in order. gemini-3.6-flash leads because it answered in 14 to 23 seconds on 27 Dec 2026, while the newer models
// answered 503 or stalled. When a model fails, the next starts at once. When it is only slow, the next starts alongside it
// after STAGGER and the first good answer wins, so a stalled model costs seconds, not a full time limit.
const MODELS = ['gemini-3.6-flash', 'gemini-helium', 'gemini-3.5-flash-lite', 'gemini-4-hydrogen', 'gemini-3.8-flash'];
const STAGGER = 25000, LIMIT = 200000; // LIMIT covers the whole read and stays under maxDuration in vercel.json
const fail = (status, code) => ({ status, body: { code } });

// Pages come either inside the request (images, base64) or, for a long letter, as names from /api/page (pages).
// env and fetch are passed in so this can be tested without a key.
async function read({ body, env = process.env, fetch = globalThis.fetch, stagger = STAGGER, limit = LIMIT }) {
  const key = (env.GEMINI_API_KEY || '').trim(); // a pasted space or line break must not break the key
  if (!key) return fail(503, 'no_key');

  const { prompt, images = [], pages = [] } = body || {};
  if (typeof prompt !== 'string' || !prompt || prompt.length > 200000 || !Array.isArray(images) || !Array.isArray(pages) || images.length + pages.length > 40 ||
    !images.every(i => typeof i === 'string') || !pages.every(isName)) return fail(400, 'failed');

  // Copying from a page needs little reasoning. At the default level a scanned letter ran past 110 seconds.
  const parts = [...images.map(data => ({ inline_data: { mime_type: 'image/jpeg', data } })), ...pages.map(n => ({ file_data: { mime_type: 'image/jpeg', file_uri: uri(n) } })), { text: prompt }];
  const chosen = (env.GEMINI_MODEL || '').trim();
  const models = chosen ? [chosen, ...MODELS.filter(m => m !== chosen)] : MODELS;
  const payload = JSON.stringify({ contents: [{ role: 'user', parts }], generationConfig: { responseMimeType: 'application/json', thinkingConfig: { thinkingLevel: 'low' } } });

  const queue = [...models, models[0]]; // the first gets a second chance if all are busy
  const stop = new AbortController();
  return new Promise(done => {
    let next = 0, running = 0, last, wait;
    const end = r => { clearTimeout(wait); clearTimeout(over); done(r); stop.abort(); };
    const over = setTimeout(() => end(fail(504, 'slow')), limit);
    const start = async () => {
      clearTimeout(wait);
      if (next >= queue.length) { if (!running) end(last); return; }
      const model = queue[next++]; running++;
      wait = setTimeout(start, stagger);
      const r = await call(fetch, key, model, payload, stop.signal);
      running--;
      if (stop.signal.aborted) return;
      const result = r.out ? finish(r.out, model, model !== models[0]) : fail(r.status, r.code);
      // No other model will accept a bad key, and a refusal is not shopped around.
      if (result.status === 200 || ['bad_key', 'refused'].includes(result.body.code)) return end(result);
      last = result; start();
    };
    start();
  });
}

// One request. Resolves with {out} or {status, code}.
async function call(fetch, key, model, body, signal) {
  const started = Date.now(), took = () => `${Math.round((Date.now() - started) / 1000)} s`;
  let res, out;
  try {
    res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': key }, body, signal,
    });
    out = await res.json();
  } catch (e) { console.log(`Gemini ${model}: no answer after ${took()}:`, e.message); return { status: 502, code: 'failed' }; }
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
