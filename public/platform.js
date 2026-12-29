// What the page needs from outside itself: login, reading files with Gemini (through our own server), saving files and jobs.
{
  const JOBS = 'lab-jobs', ME = 'lab-browser';
  const base64 = blob => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.split(',')[1]); r.onerror = no; r.readAsDataURL(blob); });
  const local = () => JSON.parse(localStorage.getItem(JOBS) || '{}');
  const keep = m => localStorage.setItem(JOBS, JSON.stringify(m));

  async function api(path, { method = 'GET', body, signal, keepalive } = {}) {
    let res;
    try { res = await fetch(path, { method, signal, keepalive, headers: body ? { 'content-type': 'application/json' } : {}, body: body && JSON.stringify(body) }); }
    catch { throw { code: signal?.aborted ? 'cancelled' : 'offline' }; }
    const out = await res.json().catch(() => null);
    if (signal?.aborted) throw { code: 'cancelled' };
    if (!res.ok || !out) throw { code: out?.code || (res.status === 413 ? 'too_large' : 'failed') };
    return out;
  }

  /* Saved jobs. Online: the server has the finished copy, and this browser keeps only what has not reached it yet.
     Without a password or storage on the server: this browser keeps everything, as in the first version. */
  let online = false, years = [], jobs = new Map(); // id -> {body, rev, dirty}
  let timer, sending = null, failures = 0, tell = () => {};
  const WAIT = 20000; // the free storage plan allows about 2,000 writes a month, so save after a pause and not on every key
  const newId = () => `${new Date().getFullYear()}-${Math.random().toString(36).slice(2, 12)}`;
  function me() { let id = localStorage.getItem(ME); if (!id) localStorage.setItem(ME, id = Math.random().toString(36).slice(2, 12)); return id; }

  function remember(id) { // mirror one job into this browser
    const m = local(), j = jobs.get(id);
    if (j && j.body && (j.dirty || !online)) m[id] = { ...j.body, rev: j.rev }; else if (j && j.dirty) m[id] = { deleted: true, rev: j.rev }; else delete m[id];
    keep(m);
  }
  function fromBrowser() {
    for (const [id, { rev = 0, deleted, ...body }] of Object.entries(local())) jobs.set(id, { body: deleted ? null : body, rev, dirty: true });
  }
  const waiting = () => [...jobs].filter(([, j]) => j.dirty);

  async function load() {
    if (!online) { jobs = new Map(); fromBrowser(); return []; }
    const got = await Promise.all(years.map(y => api('/api/jobs?year=' + y)));
    const mine = new Map(waiting()), changed = []; const next = new Map();
    for (const { jobs: list } of got) for (const [id, { rev, body }] of Object.entries(list)) {
      if (body) next.set(id, { body, rev, dirty: false });
      if (jobs.get(id)?.rev !== rev) changed.push(id);
    }
    jobs = next; for (const [id, j] of mine) jobs.set(id, j);
    return changed.filter(id => !mine.has(id));
  }

  // Send everything not saved yet. Resolves when done; the state is told through onState.
  function sync(last = false) {
    clearTimeout(timer); if (!online) return Promise.resolve();
    const list = waiting().slice(0, 100); if (!list.length) return Promise.resolve();
    if (sending && !last) return sending.then(() => sync());
    tell('saving');
    const sent = new Map(list.map(([id, j]) => [id, j.body]));
    const run = api('/api/jobs', { method: 'POST', keepalive: last && JSON.stringify(list).length < 50000, body: { jobs: list.map(([id, j]) => ({ id, rev: j.rev, body: j.body })) } }).then(({ saved }) => {
      const moved = [];
      for (const s of saved) {
        const j = jobs.get(s.id);
        if (!j) { if (sent.get(s.id) && !s.conflict) jobs.set(s.id, { body: null, rev: s.rev, dirty: true }); continue; } // deleted here while it was being sent
        if (s.conflict) { // changed on another device meanwhile: keep both copies
          if (j.body) { const id = newId(); jobs.set(id, { body: j.body, rev: 0, dirty: true }); remember(id); moved.push([s.id, id]); }
          if (s.body) jobs.set(s.id, { body: s.body, rev: s.rev, dirty: false }); else jobs.delete(s.id);
        } else { j.rev = s.rev; if (j.body === sent.get(s.id)) { j.dirty = false; if (!j.body) jobs.delete(s.id); } }
        remember(s.id);
      }
      failures = 0; tell(waiting().length ? 'waiting' : 'saved', moved);
      if (waiting().length) later();
    }).catch(e => { tell(e.code === 'login' ? 'login' : 'failed'); if (e.code !== 'login') later(Math.min(60000 * 2 ** failures++, 900000)); }) // 1, 2, 4, 8, then 15 minutes: failed tries may count towards the plan's limit
      .finally(() => { if (sending === run) sending = null; });
    return sending = run;
  }
  function later(ms = WAIT) { clearTimeout(timer); timer = setTimeout(() => sync(), ms); }

  window.Platform = {
    // {needed, ok, online}; rejects with {code: 'offline'}
    async session() { const s = await api('/api/login'); online = s.online; years = s.years; return s; },
    login: password => api('/api/login', { method: 'POST', body: { password } }),
    async logout() { await sync(); if (waiting().length) throw { code: 'unsaved' }; await api('/api/login', { method: 'DELETE' }); },

    // Resolves with {answer, model, backup}; rejects with {code}
    // One request can carry about 4.5 MB, so more pages than that go up one by one first. step(n) tells how many have gone.
    async read(prompt, images, signal, step = () => {}) {
      if (images.reduce((n, b) => n + b.size, 0) < 3.1e6) return api('/api/read', { method: 'POST', signal, body: { prompt, images: await Promise.all(images.map(base64)) } });
      const pages = []; let next = 0, gone = 0;
      const send = async () => {
        while (next < images.length) {
          const i = next++, body = { image: await base64(images[i]) };
          const go = () => api('/api/page', { method: 'POST', signal, body });
          pages[i] = (await go().catch(e => { if (!['offline', 'failed', 'upload'].includes(e.code)) throw e; return go(); })).name;
          step(++gone);
        }
      };
      step(0); await Promise.all([send(), send(), send()]).catch(e => { next = images.length; throw e; });
      step(null);
      return api('/api/read', { method: 'POST', signal, body: { prompt, pages } });
    },

    saveFile(blob, filename) {
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename;
      document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    },

    jobs: {
      newId, load, sync, later,
      isOnline: () => online,
      onState(f) { tell = f; }, // f('saving' | 'saved' | 'waiting' | 'failed' | 'login', [[old id, new id], ...])
      start() { if (online) { fromBrowser(); return sync(); } },
      all: () => [...jobs].filter(([, j]) => j.body).map(([id, j]) => ({ ...j.body, id })),
      isDirty: id => !!jobs.get(id)?.dirty,
      put(id, body) { jobs.set(id, { body: { ...body, by: me() }, rev: jobs.get(id)?.rev || 0, dirty: true }); remember(id); if (online) { tell('waiting'); later(); } },
      remove(id) {
        const j = jobs.get(id); if (!j) return;
        if (online && j.rev) { jobs.set(id, { body: null, rev: j.rev, dirty: true }); remember(id); sync(); }
        else { jobs.delete(id); remember(id); }
      },
    },
  };
}
