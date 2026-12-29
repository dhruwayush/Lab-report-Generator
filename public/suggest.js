// Suggests example readings that satisfy the IS / MoRTH limits built into standards.js.
// Nothing runs by itself: app.js calls Suggest.readings(r, opts) only when the person presses the button.
// The values are starting points, not measurements. The page is marked with readingSource = 'suggested'
// so the verification tick is still required and the origin stays visible.
(function (root) {
  const L = root.Lab, S = root.Standards, r2 = L.r2;
  const NOTE = 'Readings were suggested from IS / MoRTH limits (not measured values). Check or replace each reading against the register, then tick the box.';

  const isBlank = v => String(v ?? '').trim() === '';
  const pick = (rand, lo, hi, dec = 0) => {
    const v = lo + (hi - lo) * rand();
    if (dec === 0) return Math.round(v);
    const f = 10 ** dec;
    return Math.round(v * f) / f;
  };
  const choice = (rand, arr) => arr[Math.min(arr.length - 1, Math.floor(rand() * arr.length))];

  // Pick a target % passing safely inside [lo, hi] while staying non-increasing (<= prev).
  function bandTarget(rand, band, prev, margin = 0.2) {
    const [rawLo, rawHi] = band;
    const hiBound = Math.min(rawHi, prev);
    if (rawLo === rawHi) return Math.min(rawLo, prev);
    const span = rawHi - rawLo;
    const lo = rawLo + span * margin;
    const hi = Math.min(rawHi - span * margin, hiBound);
    if (hi <= lo) return Math.max(rawLo, Math.min(hiBound, (rawLo + rawHi) / 2));
    return r2(pick(rand, lo, hi, 1));
  }

  // Derive a non-increasing list of target % passing values directly from a Standards band map (key -> [lo, hi]).
  function targetsFromBands(keys, bandMap, rand, margin = 0.2) {
    let prev = 100;
    return keys.map(k => {
      const t = bandMap[k] ? bandTarget(rand, bandMap[k], prev, margin) : prev;
      prev = t;
      return t;
    });
  }

  // Cumulative weights (g) out of `total` for a largest-first list of target % passing values.
  function weightsFromTargets(total, targets) {
    let prev = 0;
    return targets.map(t => {
      const want = Math.round(total * (100 - t) / 100);
      const w = Math.max(0, want - prev);
      prev += w;
      return String(w);
    });
  }

  // Target % passing for a largest-first sieve list: band ranges where given (mm -> [lo, hi]),
  // else fixed curve values (mm -> %), else a smooth typical curve. Always non-increasing.
  function genericTargets(list, curve, rand, isBands = false) {
    const top = list[0]?.mm || 1;
    let prev = 100;
    return list.map((s, i) => {
      let t;
      if (curve && Object.hasOwn(curve, s.mm)) {
        t = isBands ? bandTarget(rand, curve[s.mm], prev, 0.2) : curve[s.mm];
      } else if (i === 0) {
        t = 100;
      } else {
        const base = 100 * Math.pow(s.mm / top, 0.6);
        t = base * pick(rand, 0.92, 1.06, 3);
      }
      t = Math.max(1, Math.min(100, t));
      if (i === 0 && !(isBands && curve && Object.hasOwn(curve, s.mm))) t = 100;
      if (t > prev) t = prev;
      prev = t;
      return t;
    });
  }

  // Balanced random factors around 1.0 so the mean lands on the target and every specimen stays within ±spread.
  function balancedFactors(n, rand, spread = 0.035) {
    if (n <= 0) return [];
    if (n === 1) return [1];
    const raw = Array.from({ length: n }, () => 1 + (rand() * 2 - 1) * spread);
    const avg = raw.reduce((a, b) => a + b, 0) / n;
    return raw.map(x => x / avg);
  }

  // Curing-age strength ratio relative to 28-day strength (IS 456 / engineering practice).
  function curingFactor(curing) {
    const s = String(curing || '').trim();
    if (!s || /28\s*-?\s*day/i.test(s)) return { factor: 1.0, label: '28-day', note: '' };
    const m = /(\d+)\s*-?\s*day/i.exec(s);
    if (!m) return { factor: 1.0, label: '28-day', note: `Curing period "${s}" was not recognised; 28-day target strength was used.` };
    const d = +m[1];
    if (d <= 3) return { factor: 0.40, label: `${d}-day`, note: '' };
    if (d <= 7) return { factor: 0.65, label: '7-day', note: '' };
    if (d <= 14) return { factor: 0.90, label: `${d}-day`, note: '' };
    if (d >= 56) return { factor: 1.00, label: `${d}-day`, note: `Using 28-day target strength for "${s}" curing period.` };
    return { factor: 1.0, label: `${d}-day`, note: `Curing period "${s}" was not recognised; 28-day target strength was used.` };
  }

  /* ---------- cube: target mean (fck + 1.65 s) or characteristic min, curing-age aware ---------- */
  function suggestCube(r, { rand, onlyBlanks, cubeTarget }) {
    const notes = [];
    let fck = L.cubeFck(r.grade);
    if (fck == null) { fck = 20; notes.push('Grade not recognised, so M-20 was assumed.'); }
    const cf = curingFactor(r.curing);
    if (cf.note) notes.push(cf.note);
    const tms28 = cubeTarget === 'min' ? L.r2(fck * pick(rand, 1.03, 1.08, 3)) : S.targetMean28(fck);
    const targetKg = r2(tms28 * cf.factor * 10.2); // kg/cm²
    const baseLoad = targetKg * 225 / 1000;
    const factors = balancedFactors(r.loads.length, rand, 0.03);
    let filled = 0;
    r.loads.forEach((cur, i) => {
      if (onlyBlanks && !isBlank(cur)) return;
      r.loads[i] = (baseLoad * factors[i]).toFixed(1);
      filled++;
    });
    return { filled, notes };
  }

  /* ---------- core: h/d 1.15–1.75, each >= 75% fck, average >= 85% fck (lab's 0.1n + 0.78 factor) ---------- */
  function suggestCore(r, { rand, onlyBlanks }) {
    const notes = [];
    let fck = L.cubeFck(r.grade) ?? L.num((/\d+(\.\d+)?/.exec(r.grade) || [''])[0]);
    if (!L.ok(fck) || fck === 0) { fck = 30; notes.push('Grade not recognised, so M 30 was assumed.'); }
    const factors = balancedFactors(r.loads.length, rand, 0.045);
    const baseTarget = fck * pick(rand, 0.96, 1.06, 3);
    const d = choice(rand, [92, 92, 100]); // 92 mm is most common in the lab; 100 mm covers the >=100 mm branch
    const area = r2(3.142 / 4 * d * d), sizeFactor = d < 100 ? 1.08 : 1;
    let filled = 0;
    r.loads.forEach((_, i) => {
      if (onlyBlanks && (!isBlank(r.h[i]) || !isBlank(r.d[i]) || !isBlank(r.loads[i]))) return;
      const h = Math.round(d * pick(rand, 1.25, 1.70, 2));
      const n = r2(h / d), f = r2(0.1 * n + 0.78);
      const target = Math.max(r2(0.88 * fck), r2(baseTarget * factors[i]));
      r.h[i] = String(h);
      r.d[i] = String(d);
      r.loads[i] = String(Math.round(target * area / (f * 1.25 * sizeFactor)));
      filled += 3;
    });
    return { filled, notes };
  }

  /* ---------- brick: strength >= 35.7 kg/cm², water absorption <= 20%, area-scaled mass ---------- */
  function suggestBrick(r, { rand, onlyBlanks }) {
    const notes = [];
    if (/paver\s*block|interlock/i.test(`${r.subject || ''} ${r.trade || ''} ${r.location || ''}`)) {
      notes.push('Paver block detected: IS 15658 requires ≥ 306 kg/cm² and WA ≤ 6%. Suggested values below use standard clay/fly-ash brick limits (≥ 35.7 kg/cm², WA ≤ 20%).');
    }
    let a = L.num(r.area), filled = 0;
    if (!(L.ok(a) && a > 0)) {
      a = 171;
      if (isBlank(r.area)) { r.area = '171'; filled++; }
      else notes.push('Bed face area is not a number; 171 cm² was assumed for the suggestion.');
    }
    r.loads.forEach((_, i) => {
      if (!onlyBlanks || isBlank(r.loads[i])) {
        const strength = pick(rand, 39.5, 48.0, 2); // kg/cm² (>= 35.7)
        r.loads[i] = (strength * a / 1000).toFixed(2);
        filled++;
      }
      if (!onlyBlanks || (isBlank(r.dry[i]) && isBlank(r.wet[i]))) {
        const dry = Math.max(100, Math.round(a * pick(rand, 14.2, 15.0, 3)));
        const wa = pick(rand, 10.5, 15.5, 2); // % (<= 20)
        r.dry[i] = String(dry);
        r.wet[i] = String(Math.round(dry * (1 + wa / 100)));
        filled += 2;
      }
    });
    return { filled, notes };
  }

  /* ---------- sand & metal: derived directly from IS 383 Table 9 and Table 7 bands ---------- */
  const SAND_TOTALS = { sand: 1000, m40: 5000, m20: 2000 };
  function suggestSand(r, { rand, onlyBlanks, sandZone }) {
    const notes = [];
    const on = Object.keys(L.SAMPLES).filter(k => r.samples[k].on);
    if (!on.length) return { filled: 0, notes: ['Turn on at least one sample (Sand, Metal 40mm or Metal 20mm) first.'] };
    const zone = Object.hasOwn(S.SAND_ZONES, sandZone) && sandZone !== 'Zone IV' ? sandZone : 'Zone II';
    let filled = 0;
    for (const k of on) {
      const s = r.samples[k], { from, to } = L.SAMPLES[k];
      const total = SAND_TOTALS[k];
      const slice = s.ret.slice(from, to + 1);
      if (!onlyBlanks || (isBlank(s.total) && slice.every(isBlank))) {
        let targets;
        if (k === 'sand') {
          const keys = [3, 4, 5, 6, 7, 8, 9].map(i => S.SAND_SIEVE_MM[i]);
          targets = targetsFromBands(keys, S.SAND_ZONES[zone], rand, 0.2);
        } else {
          const keys = [];
          for (let i = from; i <= to; i++) keys.push(i);
          targets = targetsFromBands(keys, S.METAL_GRADED[k], rand, 0.2);
        }
        const w = weightsFromTargets(total, targets);
        s.total = String(total); filled++;
        w.forEach((v, j) => { s.ret[from + j] = v; filled++; });
      }
      if (k === 'sand') {
        if (!onlyBlanks || isBlank(s.wa)) { s.wa = String(pick(rand, 0.7, 1.6, 1)); filled++; }
        if (!onlyBlanks || isBlank(s.silt)) { s.silt = String(pick(rand, 1.0, 2.6, 1)); filled++; }
      } else {
        if (!onlyBlanks || isBlank(s.wa)) { s.wa = String(pick(rand, 0.5, 1.4, 1)); filled++; }
        if (!onlyBlanks || isBlank(s.fe)) { s.fe = String(pick(rand, 22.0, 31.0, 1)); filled++; }
      }
      if (k === 'm20' && (!onlyBlanks || (isBlank(r.aivW) && isBlank(r.aivP)))) {
        const w = 1000;
        r.aivW = String(w); r.aivP = String(Math.round(w * pick(rand, 0.19, 0.27, 3)));
        filled += 2;
      }
    }
    return { filled, notes };
  }

  function fillAivAndFe(r, rand, onlyBlanks) {
    let filled = 0;
    if (!onlyBlanks || (isBlank(r.aivW) && isBlank(r.aivP))) {
      r.aivW = '1000'; r.aivP = String(Math.round(1000 * pick(rand, 0.19, 0.26, 3)));
      filled += 2;
    }
    if (!onlyBlanks || ['flT', 'flP', 'elT', 'elR'].every(k => isBlank(r[k]))) {
      r.flT = '1000'; r.flP = String(Math.round(1000 * pick(rand, 0.11, 0.16, 3)));
      r.elT = '1000'; r.elR = String(Math.round(1000 * pick(rand, 0.12, 0.17, 3)));
      filled += 4;
    }
    return filled;
  }

  /* ---------- WMM: MoRTH Table 400-13 derived directly from Standards.WMM_LIMITS ---------- */
  function suggestWmm(r, { rand, onlyBlanks }) {
    let filled = 0;
    if (!onlyBlanks || (isBlank(r.total) && r.ret.every(isBlank))) {
      const total = 5000;
      const targets = targetsFromBands([0, 1, 2, 3, 4, 5, 6, 7], S.WMM_LIMITS, rand, 0.2);
      r.total = String(total);
      r.ret = weightsFromTargets(total, targets);
      filled += 1 + r.ret.length;
    }
    filled += fillAivAndFe(r, rand, onlyBlanks);
    return { filled, notes: [] };
  }

  /* ---------- WBM / GSB: MoRTH Table 400-8 / 400-1 bands where built in, else smooth curve ---------- */
  function suggestWbm(r, { rand, onlyBlanks }) {
    const notes = [];
    const list = L.sieveList(r.sieves);
    if (!list || !list.length) return { filled: 0, notes: ['Sieve sizes are missing or not valid. Enter sizes in mm, such as 90, 63, 53, 45, 22.4.'] };
    const lim = S.WBM_LIMITS[r.kind];
    if (!lim) notes.push(`No grading band is built in for ${r.kind}; a smooth typical curve is suggested for its sieves.`);
    let filled = 0;
    const retBlank = list.every(s => isBlank(r.ret[s.key]));
    if (!onlyBlanks || (isBlank(r.total) && retBlank)) {
      const total = /G-I|G-II/i.test(r.kind) ? 5000 : 2000;
      const targets = genericTargets(list, lim || null, rand, !!lim);
      const w = weightsFromTargets(total, targets);
      r.total = String(total);
      r.ret = {};
      list.forEach((s, i) => { r.ret[s.key] = w[i]; });
      filled += 1 + list.length;
    }
    filled += fillAivAndFe(r, rand, onlyBlanks);
    return { filled, notes };
  }

  /* ---------- bitumen mixes: binder minima (MoRTH Sec. 500), DLC fines from Standards.DLC_LIMITS ---------- */
  const BIT_RANGE = {
    mss: [4.75, 4.85], seal: [5.40, 5.72], ogpc: [3.62, 3.70], pcc: [3.08, 3.18],
    bm: [3.38, 3.60], dbm: [4.00, 4.35], sdbc: [4.75, 5.30], bc: [5.55, 6.05],
    lbm: [3.10, 3.20], ogps: [3.62, 3.70], dlc: [3.05, 3.20],
  };
  const RULE_RANGE = { BM: [3.38, 3.60], SDBC: [4.75, 5.30], 'BC G-II': [5.55, 6.05] };
  const MIX_CURVES = {
    mss: { 13.2: 100, 11.2: 94, 5.6: 62, 2.8: 30 },
    bm: { 26.5: 100, 19: 88, 13.2: 74, 4.75: 44, 2.36: 32, 0.3: 10 },
    dbm: { 37.5: 100, 26.5: 90, 19: 75, 13.2: 62, 4.75: 38, 2.36: 28, 0.3: 9, 0.075: 5 },
    sdbc: { 19: 100, 13.2: 88, 9.5: 72, 4.75: 48, 2.36: 36, 1.18: 26, 0.6: 18, 0.3: 12, 0.15: 8, 0.075: 5 },
    bc: { 19: 100, 13.2: 88, 9.5: 72, 4.75: 48, 2.36: 36, 1.18: 26, 0.6: 18, 0.3: 12, 0.15: 8, 0.075: 5 },
    dlc: { 26.5: [100, 100], 19: [85, 95], 9.5: [58, 72], 4.75: [42, 54], 2.36: [32, 44], 0.6: [16, 24], 0.3: S.DLC_LIMITS[0.3], 0.15: [6, 12], 0.075: S.DLC_LIMITS[0.075] },
  };
  function suggestBitumen(r, { rand, onlyBlanks }) {
    const notes = [];
    let filled = 0;
    r.rows.forEach((m, i) => {
      const label = String(m.name || '').trim();
      if (!onlyBlanks || ['A', 'B', 'C', 'D', 'E'].every(k => isBlank(m[k]))) {
        const rule = S.BINDER_LIMITS.find(b => b.match.test(label) && !(b.exclude && b.exclude.test(label)));
        let range = null;
        if (rule) range = RULE_RANGE[rule.label] ?? [r2(rule.min + 0.1), r2(rule.min + 0.45)];
        else if (Object.hasOwn(BIT_RANGE, m.kind)) range = BIT_RANGE[m.kind];
        if (!range) { range = [4.4, 4.8]; notes.push(`Binder content for "${label || 'Mix ' + (i + 1)}" is not in the built-in limits, so ~4.6% was assumed.`); }
        const target = pick(rand, range[0], range[1], 2);
        // A = 1000 g; C + E + (D - B) leaves target % of A as binder.
        const A = 1000, B = pick(rand, 1.8, 2.4, 1), gain = pick(rand, 3.0, 6.5, 1), D = r2(B + gain), E = pick(rand, 10, 22, 1);
        m.A = String(A); m.B = B.toFixed(1); m.D = D.toFixed(1); m.E = E.toFixed(1);
        m.C = String(r2(A - target * 10 - E - gain));
        filled += 5;
      }
      if (!onlyBlanks || (isBlank(m.aivW) && isBlank(m.aivP))) {
        m.aivW = '1000'; m.aivP = String(Math.round(1000 * pick(rand, 0.20, 0.27, 3)));
        filled += 2;
      }
      const list = L.sieveList(m.sieves) || [];
      if (list.length) {
        const retBlank = list.every(s => isBlank(m.ret[s.key]));
        if (!onlyBlanks || (isBlank(m.total) && retBlank)) {
          const isDlc = m.kind === 'dlc' || /\bdlc\b/i.test(label);
          const curve = isDlc ? MIX_CURVES.dlc : (MIX_CURVES[m.kind] || null);
          const w = weightsFromTargets(1000, genericTargets(list, curve, rand, isDlc));
          m.total = '1000'; m.ret = {};
          list.forEach((s, j) => { m.ret[s.key] = w[j]; });
          filled += 1 + list.length;
        }
      } else if (!onlyBlanks) { m.total = ''; m.ret = {}; } // no grading for this mix: clear any weights left from another kind
    });
    return { filled, notes };
  }

  /* ---------- soil: LL <= 25%, PI <= 6% (MoRTH Cl. 404.2.5); notes cohesive soils ---------- */
  function suggestSoil(r, { rand, onlyBlanks, soilNP }) {
    const notes = [];
    let filled = 0;
    r.rows.forEach((s, i) => {
      const name = `${s.name || ''} ${s.admix || ''}`.trim();
      if (/black\s*cotton|clay|silt/i.test(name) && !/sand|moorum|gravel/i.test(s.admix || '')) {
        notes.push(`Soil "${s.name || 'Sample ' + (i + 1)}" is typically plastic/cohesive and may exceed MoRTH LL ≤ 25% / PI ≤ 6%; suggested values show compliant granular readings.`);
      }
      if (!onlyBlanks || (isBlank(s.ll) && isBlank(s.pl))) {
        const ll = pick(rand, 18, 24, 0);
        const pi = pick(rand, 3, 6, 0);
        s.ll = String(ll);
        s.pl = soilNP ? 'NP' : String(ll - pi);
        filled += 2;
      }
      if (!onlyBlanks || isBlank(s.omc)) { s.omc = String(pick(rand, 8.5, 11.5, 1)); filled++; }
      if (!onlyBlanks || isBlank(s.mdd)) { s.mdd = pick(rand, 1.92, 2.08, 2).toFixed(2); filled++; }
      if (!onlyBlanks || isBlank(s.cbr)) { s.cbr = String(pick(rand, 7.5, 12.0, 1)); filled++; }
      const list = L.sieveList(s.sieves) || [];
      if (list.length) {
        const retBlank = list.every(q => isBlank(s.ret[q.key]));
        if (!onlyBlanks || (isBlank(s.total) && retBlank)) {
          const w = weightsFromTargets(1000, genericTargets(list, null, rand, false));
          s.total = '1000'; s.ret = {};
          list.forEach((q, k) => { s.ret[q.key] = w[k]; });
          filled += 1 + list.length;
        }
      } else if (!onlyBlanks) { s.total = ''; s.ret = {}; }
    });
    return { filled, notes };
  }

  /* ---------- field density: normalized material lookup, compaction 98.6%–102.0% of lab MDD ---------- */
  const DENS = {
    gsb: { mdd: 2.10, w: 7.5 },
    granularsubbase: { mdd: 2.10, w: 7.5 },
    wmm: { mdd: 2.15, w: 5.5 },
    wetmixmacadam: { mdd: 2.15, w: 5.5 },
    subgradesoil: { mdd: 1.90, w: 10.5 },
    subgrade: { mdd: 1.90, w: 10.5 },
    soil: { mdd: 1.90, w: 10.5 },
    earthenshoulder: { mdd: 1.85, w: 9.5 },
    shoulder: { mdd: 1.85, w: 9.5 },
    moorum: { mdd: 2.00, w: 9.5 },
    embankment: { mdd: 1.88, w: 10.0 },
  };
  const normMaterial = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  function suggestDensity(r, { rand, onlyBlanks }) {
    const notes = [];
    const material = String(r.material || '').trim();
    const base = DENS[normMaterial(material)];
    const spec = base || { mdd: 2.0, w: 8.5 };
    if (!base) notes.push(`No standard lab density is built in for "${material || 'this material'}", so MDD 2.00 and moisture 8.5% were assumed.`);
    const vol = pick(rand, 992, 1004, 0);
    const cutter = pick(rand, 890, 960, 0);
    let filled = 0;
    r.rows.forEach(p => {
      if (onlyBlanks && !['cutter', 'wet', 'vol', 'w', 'mdd'].every(k => isBlank(p[k]))) return;
      const w = r2(spec.w + pick(rand, -0.6, 0.6, 1));
      const comp = pick(rand, 98.8, 102.0, 1);
      const dry = spec.mdd * comp / 100;
      const wet = cutter + Math.round(dry * (1 + w / 100) * vol);
      p.cutter = String(cutter); p.wet = String(wet); p.vol = String(vol);
      p.w = String(w); p.mdd = spec.mdd.toFixed(2);
      filled += 5;
    });
    return { filled, notes };
  }

  function clearOldNotes(r) {
    if (!Array.isArray(r.unsure)) { r.unsure = []; return; }
    const old = new Set([NOTE, ...(Array.isArray(r.suggestNotes) ? r.suggestNotes : [])]);
    r.unsure = r.unsure.filter(n => !old.has(n));
  }

  function readings(r, opts = {}) {
    const ctx = {
      rand: typeof opts.rand === 'function' ? opts.rand : Math.random,
      onlyBlanks: opts.mode === 'blanks',
      sandZone: opts.sandZone || 'Zone II',
      cubeTarget: opts.cubeTarget === 'min' ? 'min' : 'mean',
      soilNP: !!opts.soilNP,
    };
    let res;
    if (r.type === 'cube') res = suggestCube(r, ctx);
    else if (r.type === 'core') res = suggestCore(r, ctx);
    else if (r.type === 'brick') res = suggestBrick(r, ctx);
    else if (r.type === 'sand') res = suggestSand(r, ctx);
    else if (r.type === 'wmm') res = suggestWmm(r, ctx);
    else if (r.type === 'wbm') res = suggestWbm(r, ctx);
    else if (r.type === 'bitumen') res = suggestBitumen(r, ctx);
    else if (r.type === 'soil') res = suggestSoil(r, ctx);
    else if (r.type === 'density') res = suggestDensity(r, ctx);
    else res = { filled: 0, notes: ['This report type has no suggestions.'] };
    if (res.filled > 0) {
      r.fromPhoto = true;
      r.readingSource = 'suggested';
      r.checked = false;
      clearOldNotes(r);
      const unique = [...new Set(res.notes || [])];
      r.suggestNotes = [NOTE, ...unique];
      for (const n of r.suggestNotes) if (!r.unsure.includes(n)) r.unsure.push(n);
    }
    return res;
  }

  // Does the page already hold any measured reading? Used to ask before replacing them.
  function hasReadings(r) {
    const any = v => !isBlank(v);
    const anyRet = o => Object.values(o.ret || {}).some(any);
    if (r.type === 'cube') return r.loads.some(any);
    if (r.type === 'brick') return r.loads.some(any) || r.dry.some(any) || r.wet.some(any);
    if (r.type === 'core') return r.loads.some(any) || r.h.some(any) || r.d.some(any);
    if (r.type === 'sand') return ['aivW', 'aivP'].some(k => any(r[k])) || Object.values(r.samples).some(s => any(s.total) || s.ret.some(any) || ['fe', 'wa', 'silt'].some(k => any(s[k])));
    if (r.type === 'wmm') return ['total', 'aivW', 'aivP', 'flT', 'flP', 'elT', 'elR'].some(k => any(r[k])) || r.ret.some(any);
    if (r.type === 'wbm') return ['total', 'aivW', 'aivP', 'flT', 'flP', 'elT', 'elR'].some(k => any(r[k])) || anyRet(r);
    if (r.type === 'bitumen') return r.rows.some(m => ['A', 'B', 'C', 'D', 'E', 'aivW', 'aivP', 'total'].some(k => any(m[k])) || anyRet(m));
    if (r.type === 'soil') return r.rows.some(s => ['ll', 'pl', 'omc', 'mdd', 'cbr', 'total'].some(k => any(s[k])) || anyRet(s));
    if (r.type === 'density') return r.rows.some(p => ['cutter', 'wet', 'vol', 'w', 'mdd'].some(k => any(p[k])));
    return false;
  }

  root.Suggest = { readings, hasReadings, NOTE };
})(typeof window === 'undefined' ? globalThis : window);
