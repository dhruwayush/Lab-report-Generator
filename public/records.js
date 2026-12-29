// Finding old reports, the register, and names already used. No page code here, so it can be tested on its own.
(function (root) {
  const L = root.Lab;
  const has = v => String(v ?? '').trim();

  /* ---------- contractor inside the subject line ---------- */
  const AGENCY = /\b(?:Agency|Contractor)\s*(?::-|:|-)?\s*(.+?)\s*[,.]?\s*(?=\bvide\b|\bA[gj]+r+[ei]+ment\b|\bWork Order\b|\bW\.?\s*O\.?\s|\bNIT\b|\bDate\b|$)/i;
  const lineOf = r => r.type === 'core' ? 'ulb' : 'subject';
  const contractorOf = r => has(AGENCY.exec(has(r[lineOf(r)]).replace(/\s+/g, ' '))?.[1]);
  function setContractor(r, name) {
    const key = lineOf(r), was = has(r[key]).replace(/\s+/g, ' '), old = contractorOf(r);
    if (old) { const at = AGENCY.exec(was), i = at.index + at[0].indexOf(old); r[key] = was.slice(0, i) + name + was.slice(i + old.length); }
    else r[key] = `${was} vide ${key === 'ulb' ? 'contractor' : 'Agency'} ${name}`.trim();
  }

  /* ---------- names used before, most used first. Only from finished pages, so a half-read letter teaches nothing ---------- */
  function names(jobs, today = new Date()) {
    const offices = new Map(), contractors = new Map();
    const add = (m, key, value) => { if (key) m.set(key, { value, n: (m.get(key)?.n || 0) + 1 }); };
    for (const j of jobs) for (const r of j.reports || []) {
      if (!L.check(r, today).ready) continue;
      if (r.type !== 'core') add(offices, r.to.map(has).join('\n'), r.to.map(has));
      add(contractors, contractorOf(r), contractorOf(r));
    }
    const top = m => [...m.values()].sort((a, b) => b.n - a.n).map(x => x.value);
    return { offices: top(offices), contractors: top(contractors) };
  }

  function near(a, b) { // 1 = same, 0 = nothing alike (edit distance)
    let row = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const next = [i];
      for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      row = next;
    }
    return 1 - row[b.length] / Math.max(a.length, b.length, 1);
  }
  const words = s => s.toLowerCase().replace(/\bm\/s\b\.?|\b(shri|smt|mr|messrs)\b\.?/g, ' ').replace(/\./g, '').split(/[^a-z0-9]+/).filter(Boolean);
  // Every word must have a close partner. Comparing whole strings would call "Sub Division Kasdol" and "Sub Division Palari" alike.
  function alike(a, b) {
    const x = words(a), y = words(b), [few, many] = x.length <= y.length ? [x, y] : [y, x];
    if (!few.length || many.length - few.length > 1 || (many.length !== few.length && few.length < 2)) return false;
    const left = many.slice();
    return few.every(w => {
      const i = left.findIndex(v => v === w || (Math.min(v.length, w.length) > 3 && !/\d/.test(v + w) && near(v, w) >= 0.7));
      if (i < 0) return false; left.splice(i, 1); return true;
    });
  }
  // A saved spelling that is probably what was meant, or null. Never offered when this exact name was used before.
  function suggest(value, saved) {
    if (!has(value) || saved.includes(value)) return null;
    return saved.find(s => alike(value, s)) || null;
  }

  /* ---------- search ---------- */
  const fold = s => String(s).toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
  const textOf = r => fold([L.TYPES[r.type], r.title, r.memo, r.date, ...(r.to || []), r.subject, r.reference, r.location, r.ulb, r.work, r.grade, r.cast, r.test, r.material, r.kind, ...(r.marks || []), ...(r.rows || []).flatMap(x => [x.name, x.loc, x.admix])].filter(Boolean).join(' '));
  // Every word typed must be found somewhere in the report
  const matches = (r, query, type) => (!type || r.type === type) && fold(query).split(/\s+/).filter(Boolean).every(w => textOf(r).includes(w));

  /* ---------- register ---------- */
  const f2 = v => v.toFixed(2);
  function resultOf(r) {
    const v = L.compute(r), part = (label, x, unit = '') => x == null ? [] : [`${label} ${typeof x === 'number' ? f2(x) : x}${unit}`];
    if ('avg' in v && v.avg == null) return ''; // some readings were left blank
    if (r.type === 'cube' || r.type === 'brick') return `${f2(v.avg)} kg/cm2`;
    if (r.type === 'core') return `${f2(v.avg)} N/mm2, ${v.remark}`;
    if ((r.type === 'wmm' || r.type === 'wbm') && !v.pass && v.aiv == null && v.fe == null) return '';
    if (r.type === 'sand' && !Object.keys(L.SAMPLES).some(k => v[k].done)) return '';
    if (r.type === 'sand') return [...(r.samples.sand.on ? part('FM', v.sand.fm) : []), ...(r.samples.m20.on ? part('AIV', v.aiv, ' %') : [])].join(', ') || 'Grading done';
    if (r.type === 'wmm' || r.type === 'wbm') return [...part('AIV', v.aiv, ' %'), ...part('FI + EI', v.fe, ' %')].join(', ') || 'Grading done';
    if (r.type === 'bitumen') return r.rows.map((m, i) => `${m.name.replace(/\s+/g, ' ')}${v.rows[i].bit == null ? (v.rows[i].pass ? ' grading done' : '') : ' ' + f2(v.rows[i].bit) + ' %'}`).join(', ');
    if (r.type === 'soil') return r.rows.map((s, i) => [s.name, ...(has(s.ll) ? ['LL ' + s.ll] : []), ...(has(s.pl) ? ['PL ' + s.pl] : []), ...part('PI', v.rows[i].pi), ...(has(s.omc) ? ['OMC ' + s.omc] : []), ...(has(s.mdd) ? ['MDD ' + s.mdd] : []), ...(has(s.cbr) ? ['CBR ' + s.cbr] : [])].join(' ')).join('; ');
    return r.rows.map((p, i) => `${p.loc}: ${v.rows[i].comp == null ? '-' : f2(v.rows[i].comp) + ' %'}`).join(', ');
  }
  const HEADS = ['S. No.', 'Memo No.', 'Report date', 'Test', 'Office', 'Subject / work', 'Contractor', "Client's letter", 'Location', 'Grade', 'Date of casting', 'Date of testing', 'Result', 'Status'];
  const WIDTHS = [6, 10, 12, 13, 34, 70, 28, 36, 18, 10, 13, 13, 30, 22];
  // One row per report page. A result is given only for a page that may be issued, or was downloaded with blanks on purpose.
  function register(reports, today = new Date()) {
    const when = r => (L.parseDate(r.date) || L.parseDate(r.test) || new Date(9999, 0)).getTime();
    return [HEADS, ...reports.slice().sort((a, b) => when(a) - when(b)).map((r, i) => {
      const c = L.check(r, today), withBlanks = !c.ready && r.blankOk && c.canBlank;
      const baseStatus = c.ready ? 'Ready' : withBlanks ? 'Issued with blanks' : c.held ? 'On hold' : 'Not finished';
      const status = r.readingSource === 'suggested' ? `${baseStatus} (suggested)` : baseStatus;
      return [i + 1, r.memo, r.date, L.TYPES[r.type], r.type === 'core' ? '' : r.to.map(has).filter(Boolean).join(', '), r.type === 'core' ? r.ulb : r.subject, contractorOf(r), r.type === 'core' ? '' : r.reference,
        r.type === 'core' ? '' : r.location, r.grade || r.kind || '', r.cast || '', r.test || '', c.ready || withBlanks ? resultOf(r) : '', status];
    })];
  }

  root.Records = { contractorOf, setContractor, names, suggest, matches, register, resultOf, WIDTHS };
})(typeof window === 'undefined' ? globalThis : window);
