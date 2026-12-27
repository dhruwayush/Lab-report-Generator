const test = require('node:test'), assert = require('node:assert');
const { read } = require('../lib/gemini');
const body = { prompt: 'hi', images: ['AAAA'] }, env = { GEMINI_API_KEY: 'k' };
const answer = (json, status = 200) => async () => ({ ok: status < 400, status, json: async () => json });
const says = (text, finishReason = 'STOP') => answer({ candidates: [{ finishReason, content: { parts: [{ text: 'thinking', thought: true }, { text }] } }] });
const never = async () => { throw new Error('must not be called'); };

test('returns the parsed answer and keeps the key in a header', async () => {
  let seen; const r = await read({ body, env, fetch: async (u, o) => { seen = { u, o }; return says('[{"type":"cube"}]')(); } });
  assert.deepEqual(r, { status: 200, body: { answer: [{ type: 'cube' }] } });
  assert.equal(seen.o.headers['x-goog-api-key'], 'k'); assert.ok(!seen.u.includes('key='));
});
test('online, a password is compulsory and checked', async () => {
  const go = (e, password) => read({ body, env: { ...env, ...e }, password, hosted: true, fetch: never });
  assert.equal((await go({})).body.code, 'no_password');
  assert.equal((await go({ APP_PASSWORD: 'x' }, 'y')).body.code, 'password');
  assert.equal((await go({ APP_PASSWORD: 'x' })).body.code, 'password');
  assert.equal((await read({ body, env: { ...env, APP_PASSWORD: 'पास' }, password: encodeURIComponent('पास'), hosted: true, fetch: says('[]') })).status, 200);
});
test('stray spaces around the settings do not matter, a blank password still locks', async () => {
  assert.equal((await read({ body, env: { GEMINI_API_KEY: ' k\n', APP_PASSWORD: 'x \n' }, password: 'x', hosted: true, fetch: says('[]') })).status, 200);
  assert.equal((await read({ body, env: { ...env, APP_PASSWORD: '  ' }, password: '', hosted: true, fetch: never })).body.code, 'no_password');
});
test('failures become plain codes', async () => {
  const code = async (f, e = env) => (await read({ body, env: e, fetch: f })).body.code;
  assert.equal(await code(never, {}), 'no_key');
  assert.equal(await code(answer({}, 429)), 'rate_limited');
  assert.equal(await code(answer({ error: { message: 'API key not valid.' } }, 400)), 'bad_key');
  assert.equal(await code(answer({}, 503)), 'busy');
  assert.equal(await code(async () => { throw new DOMException('late', 'TimeoutError'); }), 'slow');
  assert.equal(await code(answer({}, 404)), 'bad_model');
  assert.equal(await code(says('[{"type":', 'MAX_TOKENS')), 'invalid_json');
  assert.equal(await code(answer({ promptFeedback: { blockReason: 'OTHER' } })), 'refused');
});
