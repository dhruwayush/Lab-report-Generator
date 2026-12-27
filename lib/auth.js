// One password for the lab (APP_PASSWORD). After it is typed once, a signed cookie keeps that device logged in.
const { createHash, createHmac, scryptSync, timingSafeEqual } = require('node:crypto');

const DAYS = 90, COOKIE = 'lab_login';
const wanted = (env = process.env) => (env.APP_PASSWORD || '').trim(); // a pasted space or line break must not lock the owner out
const same = (a, b) => timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest());

// The signing key comes from the password, so changing the password logs every device out.
const keys = new Map();
function sign(expires, env) {
  const p = wanted(env);
  if (!keys.has(p)) keys.set(p, scryptSync(p, 'lab-report-login', 32));
  return createHmac('sha256', keys.get(p)).update(String(expires)).digest('hex');
}

function loggedIn(req, env = process.env, now = Date.now()) {
  if (!wanted(env)) return true; // no password set: the app stays open and saves in the browser only
  const m = new RegExp(`(?:^|;\\s*)${COOKIE}=(\\d+)\\.([0-9a-f]{64})(?:;|$)`).exec(req.headers.cookie || '');
  return !!m && +m[1] > now && same(m[2], sign(m[1], env));
}

function cookie(req, value, seconds) {
  const local = /^(localhost|127\.0\.0\.1)(:|$)/.test(req.headers.host || '');
  return `${COOKIE}=${value}; Path=/api; HttpOnly; SameSite=Strict; Max-Age=${seconds}${local ? '' : '; Secure'}`;
}

// Ten wrong tries from one address, then a 15 minute wait. Kept in memory, so it slows guessing rather than stopping it.
const tries = new Map(), WINDOW = 15 * 60e3;
async function login(req, password, { env = process.env, now = Date.now(), wait = 700 } = {}) {
  const from = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'local';
  let t = tries.get(from); if (!t || now - t.start > WINDOW) t = { start: now, n: 0 };
  if (t.n >= 10) return { status: 429, body: { code: 'too_many' } };
  if (!wanted(env) || typeof password !== 'string' || !same(password.trim(), wanted(env))) {
    t.n++; tries.set(from, t); if (tries.size > 5000) tries.clear();
    await new Promise(ok => setTimeout(ok, wait));
    return { status: 401, body: { code: 'wrong_password' } };
  }
  tries.delete(from);
  const expires = now + DAYS * 864e5;
  return { status: 200, body: { ok: true }, cookie: cookie(req, `${expires}.${sign(expires, env)}`, DAYS * 86400) };
}

module.exports = { wanted, loggedIn, login, logout: req => cookie(req, '', 0) };
