// Report data, lab arithmetic and checks. No page code here, so it can be tested on its own.
// Readings are only ever typed or transcribed. Nothing in this file fills in or suggests one.
(function (root) {
  const SAND_SIEVES = ['75mm', '37.5mm', '19mm', '9.5mm', '4.75mm', '2.36mm', '1.18mm', '600 micron', '300 micron', '150 micron'];
  const WMM_SIEVES = ['53mm', '45mm', '22.4mm', '11.2mm', '4.75mm', '2.36mm', '0.600mm', '0.075mm'];
  // Which sieves are weighed for each sample (index range into SAND_SIEVES)
  const SAMPLES = {
    sand: { name: 'Sand', from: 3, to: 9 },
    m40: { name: 'Metal 40mm', from: 0, to: 4 },
    m20: { name: 'Metal 20mm', from: 1, to: 4 },
  };
  const TYPES = { cube: 'Cube', core: 'Core', brick: 'Brick', sand: 'Sand & metal', wmm: 'WMM' };

  const blanks = n => Array(n).fill('');
  function blank(type) {
    const r = {
      id: Math.random().toString(36).slice(2, 10), type, title: TYPES[type] + ' report',
      memo: '', date: '', to: ['', '', ''], subject: '', reference: '', location: 'At Site',
      unsure: [], fromPhoto: false, checked: false,
    };
    if (type === 'cube') Object.assign(r, { grade: 'M-20', cast: '', test: '', curing: 'After 28 Days', marks: ['C1', 'C2', 'C3'], loads: blanks(3) });
    if (type === 'brick') Object.assign(r, { trade: 'No. Mark', area: '171', marks: ['A-1', 'A-2', 'A-3', 'A-4', 'A-5'], dry: blanks(5), wet: blanks(5), loads: blanks(5) });
    if (type === 'core') Object.assign(r, { ulb: '', work: 'C.C. Road Core Cutting Sample Test', grade: 'M 30', cast: '', test: '', curing: 'After 28 Days', h: blanks(3), d: blanks(3), loads: blanks(3) });
    if (type === 'sand') {
      r.samples = {};
      for (const k in SAMPLES) r.samples[k] = { on: true, total: '', ret: blanks(10), fe: '', wa: '', silt: '' };
      Object.assign(r, { aivW: '', aivP: '' });
    }
    if (type === 'wmm') Object.assign(r, { total: '', ret: blanks(8), aivW: '', aivP: '', flT: '', flP: '', elT: '', elR: '' });
    return r;
  }

  // '' -> null (not entered), anything that is not a plain number >= 0 -> NaN
  function num(v) {
    const s = String(v ?? '').trim();
    if (!s) return null;
    return /^\d*\.?\d+$|^\d+\.$/.test(s) ? parseFloat(s) : NaN;
  }
  const ok = v => v !== null && !Number.isNaN(v);
  const r2 = x => Math.round(parseFloat((x * 100).toPrecision(12))) / 100; // half up on the decimal value, as Excel does
  const mean = a => a.reduce((x, y) => x + y, 0) / a.length;

  function parseDate(s) {
    const m = /^\s*(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2}|\d{4})\s*$/.exec(s || '');
    if (!m) return null;
    const y = +m[3] < 100 ? 2000 + +m[3] : +m[3], d = new Date(y, m[2] - 1, +m[1]);
    return d.getDate() === +m[1] && d.getMonth() === m[2] - 1 ? d : null;
  }
  const fmtDate = d => [d.getDate(), d.getMonth() + 1].map(n => String(n).padStart(2, '0')).join('/') + '/' + d.getFullYear();
  const days = (a, b) => Math.round((Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) - Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) / 864e5);

  // % passing from weights retained; null until every sieve is entered
  function passing(total, ret) {
    const t = num(total), w = ret.map(num);
    if (!ok(t) || t <= 0 || !w.every(ok)) return null;
    let cum = 0;
    return w.map(x => r2(100 - (cum += x) / t * 100));
  }
  const pct = (part, whole) => { const p = num(part), w = num(whole); return ok(p) && ok(w) && w > 0 ? r2(p / w * 100) : null; };

  function compute(r) {
    if (r.type === 'cube') {
      const each = r.loads.map(num).map(l => ok(l) ? r2(l * 1000 / 225) : null);
      return { each, avg: each.length && each.every(ok) ? r2(mean(each)) : null };
    }
    if (r.type === 'brick') {
      const a = num(r.area);
      const each = r.loads.map(num).map(l => ok(l) && ok(a) && a > 0 ? r2(l * 1000 / a) : null);
      const wa = r.dry.map((d, i) => { const x = num(d), y = num(r.wet[i]); return ok(x) && ok(y) && x > 0 ? r2((y - x) / x * 100) : null; });
      return { each, wa, avg: each.length && each.every(ok) ? r2(mean(each)) : null };
    }
    if (r.type === 'core') {
      // Same rounding at each column as the lab's own core sheet
      const rows = r.h.map((_, i) => {
        const h = num(r.h[i]), d = num(r.d[i]), P = num(r.loads[i]), o = {};
        if (ok(d) && d > 0) o.area = r2(3.142 / 4 * d * d);
        if (ok(h) && o.area) { o.n = r2(h / d); o.f = r2(0.1 * o.n + 0.78); }
        if (ok(P) && o.f) {
          o.cyl = r2(P / o.area); o.corr = r2(o.cyl * o.f); o.cubeEq = r2(o.corr * 1.25);
          o.final = d < 100 ? r2(o.cubeEq * 1.08) : o.cubeEq;
        }
        return o;
      });
      const all = rows.length && rows.every(o => o.final != null), avg = all ? r2(mean(rows.map(o => o.final))) : null;
      const fck = num((/\d+(\.\d+)?/.exec(r.grade) || [''])[0]);
      const remark = avg != null && ok(fck) ? (avg >= 0.85 * fck && rows.every(o => o.final >= 0.75 * fck) ? 'Pass' : 'Fail') : '';
      return { rows, avg, remark };
    }
    if (r.type === 'sand') {
      const out = {};
      for (const k in SAMPLES) {
        const s = r.samples[k], { from, to } = SAMPLES[k];
        const p = passing(s.total, s.ret.slice(from, to + 1)), full = Array(10).fill(null);
        if (p) p.forEach((v, i) => { full[from + i] = v; });
        out[k] = { pass: full, done: !!p };
      }
      const s = out.sand;
      s.fm = s.done ? r2(s.pass.slice(4).reduce((a, v) => a + (100 - v), 0) / 100) : null;
      out.aiv = pct(r.aivP, r.aivW);
      return out;
    }
    const fl = pct(r.flP, r.flT), el = pct(r.elR, r.elT);
    return { pass: passing(r.total, r.ret), aiv: pct(r.aivP, r.aivW), fl, el, fe: fl != null && el != null ? r2(fl + el) : null };
  }

  const NON_LATIN = /[^\x09\x0a\x0d\x20-\x7e\xa0-\xff\u2013\u2014\u2018\u2019\u201c\u201d\u2026]/;

  // missing: must be filled. errors: cannot be right. held: test not done yet. warn: look again, does not block.
  function check(r, today = new Date()) {
    const missing = [], errors = [], warn = []; let held = '';
    const need = (v, label) => { const n = num(v); if (n === null) missing.push(label); else if (Number.isNaN(n)) errors.push(`${label} is not a number`); };
    const pair = (a, b, la, lb) => { // both or neither; part cannot exceed whole
      if (num(a) === null && num(b) === null) return;
      need(a, la); need(b, lb);
      if (ok(num(a)) && ok(num(b)) && num(a) > num(b)) errors.push(`${la} is more than ${lb.toLowerCase()}`);
      if (num(b) === 0) errors.push(`${lb} is zero`);
    };
    const sieves = (total, ret, names, label) => {
      need(total, `${label}total weight`);
      const empty = ret.filter(v => num(v) === null).length;
      if (empty) missing.push(`${label}${empty} sieve weight${empty > 1 ? 's' : ''}`);
      ret.forEach((v, i) => { if (Number.isNaN(num(v))) errors.push(`${label}${names[i]} is not a number`); });
      const t = num(total), sum = ret.map(num).filter(ok).reduce((a, b) => a + b, 0);
      if (t === 0) errors.push(`${label}total weight is zero`);
      if (ok(t) && sum > t + 1e-6) errors.push(`${label}sieve weights add up to ${r2(sum)} g, more than the total ${t} g`);
    };

    if (r.type === 'cube' || r.type === 'core') {
      const what = r.type === 'cube' ? 'Cube' : 'Core';
      if (!r.loads.length) missing.push(`a ${what.toLowerCase()}`);
      r.loads.forEach((v, i) => {
        if (r.type === 'core') { need(r.h[i], `Core ${i + 1} height`); need(r.d[i], `Core ${i + 1} diameter`); }
        need(v, `${what} ${i + 1} load`);
        if (num(v) === 0) errors.push(`${what} ${i + 1} load is zero`);
      });
      const c = parseDate(r.cast), t = parseDate(r.test);
      if (!r.cast.trim()) missing.push('casting date'); else if (!c) errors.push('Casting date should be dd/mm/yyyy');
      if (!r.test.trim()) missing.push('testing date'); else if (!t) errors.push('Testing date should be dd/mm/yyyy');
      if (t && days(today, t) > 0) held = `Testing date ${fmtDate(t)} has not come yet`;
      if (c && t) {
        const age = days(c, t), m = /(\d+)\s*-?\s*day/i.exec(r.curing);
        if (age < 0) errors.push('Testing date is before the casting date');
        else if (m && +m[1] !== age) warn.push(`The dates are ${age} days apart, but the report says "${r.curing}"`);
      }
      const v = compute(r), each = r.type === 'cube' ? v.each : v.rows.map(o => o.final);
      if (v.avg) each.forEach((x, i) => { if (Math.abs(x - v.avg) > 0.15 * v.avg) warn.push(`${what} ${i + 1} is more than 15% away from the average. Check it was entered as on the register`); });
      if (r.type === 'core' && !/\d/.test(r.grade)) errors.push('Grade needs a number, such as M 30');
    }
    if (r.type === 'brick') {
      need(r.area, 'bed face area');
      if (num(r.area) === 0) errors.push('Bed face area is zero');
      if (!r.loads.length) missing.push('a brick');
      r.loads.forEach((v, i) => {
        const b = `Brick ${r.marks[i] || i + 1}`;
        need(v, `${b} load`);
        if (num(r.dry[i]) !== null || num(r.wet[i]) !== null) {
          need(r.dry[i], `${b} dry weight`); need(r.wet[i], `${b} wet weight`);
          if (ok(num(r.dry[i])) && ok(num(r.wet[i])) && num(r.wet[i]) < num(r.dry[i])) errors.push(`${b} wet weight is less than its dry weight`);
        }
      });
    }
    if (r.type === 'sand') {
      const on = Object.keys(SAMPLES).filter(k => r.samples[k].on);
      if (!on.length) missing.push('a sample');
      for (const k of on) {
        const s = r.samples[k], { name, from, to } = SAMPLES[k];
        sieves(s.total, s.ret.slice(from, to + 1), SAND_SIEVES.slice(from, to + 1), `${name}: `);
        for (const [f, l] of [['fe', 'flakiness & elongation'], ['wa', 'water absorption'], ['silt', 'silt content']])
          if (Number.isNaN(num(s[f]))) errors.push(`${name}: ${l} is not a number`);
      }
      if (r.samples.m20.on) pair(r.aivP, r.aivW, 'Impact value: weight passing 2.36mm', 'Impact value: sample weight');
    }
    if (r.type === 'wmm') {
      sieves(r.total, r.ret, WMM_SIEVES, '');
      pair(r.aivP, r.aivW, 'Impact value: weight passing 2.36mm', 'Impact value: sample weight');
      pair(r.flP, r.flT, 'Flakiness: weight passing gauge', 'Flakiness: total weight');
      pair(r.elR, r.elT, 'Elongation: weight retained', 'Elongation: total weight');
      if ((pct(r.flP, r.flT) === null) !== (pct(r.elR, r.elT) === null)) warn.push('Flakiness and elongation are printed as one sum, so both are needed. It prints "-" until then');
    }

    const texts = r.type === 'core' ? [['name of ULB and work', r.ulb]] : [['address', r.to.join('')], ['subject', r.subject], ['reference', r.reference]];
    for (const [l, v] of texts) if (!v.trim()) missing.push(l);
    const all = JSON.stringify(r.type === 'core' ? [r.ulb, r.work, r.grade, r.curing, r.memo] : [r.to, r.subject, r.reference, r.location, r.memo, r.trade || '', r.marks || '', r.grade || '', r.curing || '']);
    if (NON_LATIN.test(all)) errors.push('Hindi letters cannot be printed in this format. Write that part in English letters');
    if (r.date.trim() && !parseDate(r.date)) errors.push('Report date should be dd/mm/yyyy');
    if (!r.memo.trim()) warn.push('Memo No. is blank');
    if (!r.date.trim()) warn.push('Report date is blank');
    const rd = parseDate(r.date), td = parseDate(r.test);
    if (rd && td && days(td, rd) < 0) warn.push('Report date is before the testing date');
    if (r.fromPhoto && !r.checked) missing.push('your tick that the readings match the register');
    return { missing, errors, warn, held, ready: !missing.length && !errors.length && !held };
  }

  // Shape whatever Gemini returned into a full report. Unknown keys are dropped, everything becomes text.
  const text = v => v == null || typeof v === 'object' ? '' : String(v).trim();
  function fromLetter(raw) {
    const type = TYPES[raw && raw.type] ? raw.type : null;
    if (!type) return null;
    const r = blank(type);
    for (const k of ['title', 'subject', 'reference', 'location', 'grade', 'cast', 'curing', 'trade', 'ulb', 'work', 'area'])
      if (k in r && text(raw[k])) r[k] = text(raw[k]);
    if (Array.isArray(raw.to)) r.to = [0, 1, 2].map(i => text(raw.to[i]));
    if (Array.isArray(raw.unsure)) r.unsure = raw.unsure.map(text).filter(Boolean).slice(0, 12);
    const size = (n, max) => {
      for (const k of ['marks', 'loads', 'dry', 'wet', 'h', 'd']) if (Array.isArray(r[k])) r[k] = Array.from({ length: Math.min(n, max) }, (_, i) => r[k][i] ?? (k === 'marks' ? (type === 'brick' ? `A-${i + 1}` : `C${i + 1}`) : ''));
    };
    const count = Array.isArray(raw.marks) && raw.marks.length ? raw.marks.length : parseInt(raw.count, 10);
    if (count > 0 && r.loads) size(count, type === 'brick' ? 10 : 6);
    if (Array.isArray(raw.marks) && r.marks) r.marks = r.marks.map((m, i) => text(raw.marks[i]) || m);
    if (type === 'sand' && Array.isArray(raw.samples) && raw.samples.length) for (const k in SAMPLES) r.samples[k].on = raw.samples.includes(k);
    for (const k of ['cast']) { const d = parseDate(r[k]); if (d) r[k] = fmtDate(d); }
    return r;
  }

  // Copy transcribed readings into a report. Only listed reading fields, only plain numbers; returns how many were filled.
  function applyReadings(r, raw) {
    let n = 0;
    const put = (obj, key, v, scale = 1) => {
      const x = num(text(v)); if (!ok(x)) return;
      obj[key] = scale === 1 ? text(v) : String(+(x * scale).toFixed(4)); n++;
    };
    const unit = text(raw.loadUnit).toLowerCase();
    const scale = r.type === 'core' ? ({ kn: 1000, t: 9806.65, kg: 9.80665 }[unit] || 1) : ({ kn: 1 / 9.80665, kg: 0.001, n: 1 / 9806.65 }[unit] || 1);
    for (const k of ['loads', 'dry', 'wet', 'h', 'd']) if (Array.isArray(r[k]) && Array.isArray(raw[k])) raw[k].slice(0, r[k].length).forEach((v, i) => put(r[k], i, v, k === 'loads' ? scale : 1));
    for (const k of ['aivW', 'aivP', 'flT', 'flP', 'elT', 'elR', 'total']) if (k in r) put(r, k, raw[k]);
    if (r.type === 'wmm' && raw.ret) WMM_SIEVES.forEach((s, i) => put(r.ret, i, raw.ret[s]));
    if (r.type === 'sand' && raw.samples) for (const k in SAMPLES) {
      const s = raw.samples[k]; if (!s || typeof s !== 'object') continue;
      const before = n;
      put(r.samples[k], 'total', s.total);
      SAND_SIEVES.forEach((name, i) => { if (s.ret && i >= SAMPLES[k].from && i <= SAMPLES[k].to) put(r.samples[k].ret, i, s.ret[name]); });
      for (const f of ['fe', 'wa', 'silt']) put(r.samples[k], f, s[f]);
      if (n > before) r.samples[k].on = true;
    }
    if (n) {
      r.fromPhoto = true; r.checked = false;
      if (r.loads && scale !== 1) r.unsure.push(`Loads on the sheet were in ${unit}; converted to ${r.type === 'core' ? 'N' : 'tonnes'}`);
    }
    const t = parseDate(text(raw.test)); if (t && 'test' in r) r.test = fmtDate(t);
    if (Array.isArray(raw.unsure)) r.unsure.push(...raw.unsure.map(text).filter(Boolean).slice(0, 8));
    return n;
  }

  root.Lab = { SAND_SIEVES, WMM_SIEVES, SAMPLES, TYPES, blank, num, ok, r2, parseDate, fmtDate, days, compute, check, fromLetter, applyReadings, NON_LATIN };
})(typeof window === 'undefined' ? globalThis : window);
