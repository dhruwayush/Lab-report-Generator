const test = require('node:test'), assert = require('node:assert');
const { read } = require('../lib/gemini'), { keep, drop } = require('../lib/pages');
const body = { prompt: 'hi', images: ['AAAA'] }, env = { GEMINI_API_KEY: 'k' };
const answer = (json, status = 200) => async () => ({ ok: status < 400, status, json: async () => json });
const says = (text, finishReason = 'STOP') => answer({ candidates: [{ finishReason, content: { parts: [{ text: 'thinking', thought: true }, { text }] } }] });
const never = async () => { throw new Error('must not be called'); };

test('returns the parsed answer and keeps the key in a header', async () => {
  let seen; const r = await read({ body, env, fetch: async (u, o) => { seen = { u, o }; return says('[{"type":"cube"}]')(); } });
  assert.deepEqual(r, { status: 200, body: { answer: [{ type: 'cube' }], model: 'gemini-3.6-flash', backup: false } });
  assert.equal(seen.o.headers['x-goog-api-key'], 'k'); assert.ok(!seen.u.includes('key='));
});
test('stray spaces around the API key do not matter', async () => {
  let seen;
  const r = await read({ body, env: { GEMINI_API_KEY: ' k\n' }, fetch: async (u, o) => { seen = o; return says('[]')(); } });
  assert.equal(r.status, 200);
  assert.equal(seen.headers['x-goog-api-key'], 'k');
});
test('a busy model is replaced at once, a bad key is not retried', async () => {
  const run = async plan => { const used = []; const r = await read({ body, env, fetch: async u => { const m = /models\/([^:]+)/.exec(u)[1]; used.push(m); return plan(m)(); } }); return [used, r]; };
  let [used, r] = await run(m => m === 'gemini-3.5-flash-lite' ? says('[]') : answer({}, 503));
  assert.deepEqual(used, ['gemini-3.6-flash', 'gemini-helium', 'gemini-3.5-flash-lite']); assert.equal(r.body.backup, true);
  [used, r] = await run(() => answer({}, 503));
  assert.equal(used.length, 6); assert.equal(used[5], used[0]); assert.equal(r.body.code, 'busy');
  [used, r] = await run(() => answer({}, 403)); assert.equal(used.length, 1); assert.equal(r.body.code, 'bad_key');
});
test('a stalled model does not hold up the next one, and is stopped when another answers', async () => {
  let stopped = 0;
  const stall = o => new Promise((_, no) => o.signal.addEventListener('abort', () => { stopped++; no(new Error('stopped')); }));
  let r = await read({ body, env, stagger: 20, fetch: async (u, o) => /3\.6/.test(u) ? stall(o) : says('[]')() });
  assert.equal(r.body.model, 'gemini-helium'); assert.equal(stopped, 1);
  r = await read({ body, env, stagger: 20, fetch: (u, o) => /3\.6/.test(u) ? new Promise(ok => setTimeout(() => ok(says('[]')()), 50)) : stall(o) });
  assert.equal(r.body.model, 'gemini-3.6-flash'); assert.equal(r.body.backup, false); // slow but first to answer
  r = await read({ body, env, stagger: 5, limit: 60, fetch: (u, o) => stall(o) });
  assert.equal(r.body.code, 'slow');
});
test('failures become plain codes', async () => {
  const code = async (f, e = env) => (await read({ body, env: e, fetch: f })).body.code;
  assert.equal(await code(never, {}), 'no_key');
  assert.equal(await code(answer({}, 429)), 'rate_limited');
  assert.equal(await code(answer({ error: { message: 'API key not valid.' } }, 400)), 'bad_key');
  assert.equal(await code(answer({}, 503)), 'busy');
  assert.equal(await code(answer({}, 404)), 'bad_model');
  assert.equal(await code(says('[{"type":', 'MAX_TOKENS')), 'invalid_json');
  assert.equal(await code(answer({ promptFeedback: { blockReason: 'OTHER' } })), 'refused');
});
test('a long letter: pages go up one by one, are read by name in order, and are deleted', async () => {
  const calls = [], jpeg = Buffer.from([0xff, 0xd8, 1, 2]).toString('base64');
  const google = async (u, o) => { calls.push([o.method, u, o.headers]); return answer(o.method === 'DELETE' ? {} : { file: { name: 'files/abc-1', uri: 'x' } })(); };
  assert.deepEqual(await keep(jpeg, { env, fetch: google }), { status: 200, body: { name: 'files/abc-1' } });
  assert.equal(calls[0][2]['x-goog-api-key'], 'k'); assert.equal(calls[0][2]['x-goog-upload-protocol'], 'raw');
  let sent; const ask = pages => read({ body: { prompt: 'hi', pages }, env, fetch: async (u, o) => { sent = JSON.parse(o.body).contents[0].parts; return says('[]')(); } });
  assert.equal((await ask(['files/b2', 'files/a1'])).status, 200);
  assert.deepEqual(sent.map(p => p.file_data?.file_uri || p.text), ['https://generativelanguage.googleapis.com/v1beta/files/b2', 'https://generativelanguage.googleapis.com/v1beta/files/a1', 'hi']);
  await drop(['files/a1'], { env, fetch: google }); assert.deepEqual(calls[1].slice(0, 2), ['DELETE', 'https://generativelanguage.googleapis.com/v1beta/files/a1']);
  for (const bad of ['https://evil.example/x', 'files/../models', 'files/a/b', 7]) assert.equal((await ask([bad])).status, 400);
  assert.equal((await ask(Array(41).fill('files/a'))).status, 400);
});
test('a page that cannot go up is tried twice, then says so; only JPEG is accepted', async () => {
  const jpeg = Buffer.from([0xff, 0xd8, 1]).toString('base64'); let n = 0;
  assert.equal((await keep(jpeg, { env, fetch: async () => { n++; return answer({}, 500)(); } })).body.code, 'upload'); assert.equal(n, 2);
  assert.equal((await keep(jpeg, { env, fetch: answer({}, 403) })).body.code, 'bad_key');
  for (const bad of [undefined, 'AAAA', {}]) assert.equal((await keep(bad, { env, fetch: never })).status, 400);
  await drop(['files/a1'], { env, fetch: never }); // a failed clean-up is not an error
});
