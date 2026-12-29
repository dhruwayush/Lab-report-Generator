// Suggests example readings that satisfy the IS / MoRTH limits built into standards.js.
// Nothing runs by itself: app.js calls Suggest.readings(r) only when the person presses the button.
// The values are starting points, not measurements. The page is marked so the register tick is still required.
(function (root) {
  const L = root.Lab, S = root.Standards, r2 = L.r2;
  const NOTE = 'Readings were suggested from IS / MoRTH limits (not measured values). Check or replace each reading against the register, then tick the box.';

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

  // Target % passing for a largest-first sieve list: curve values where given (mm -> %), else a smooth
  // typical curve. Always non-increasing so the weights never go negative.
  function genericTargets(list, curve) {
    const top = list[0]?.mm || 1;
    let prev = 100;
    return list.map((s, i) => {
      let t;
      if (curve && Object.hasOwn(curve, s.mm)) t = curve[s.mm];
      else if (i === 0) t = 100;
      else t = Math.round(100 * Math.pow(s.mm / top, 0.6));
      t = Math.max(1, Math.min(100, t));
      if (i === 0) t = 100;
      if (t > prev) t = prev;
      prev = t;
      return t;
    });
  }

  /* ---------- cube: average aimed at mix-design target mean strength fck + 1.65 s ---------- */
  // Spreads that average 1.0 (first three also average 1.0), so the mean lands on the target; cubes stay well within ±15%.
  const CUBE_FACTORS = [1.012, 0.995, 0.993, 1.006, 0.989, 1.005];
  function suggestCube(r) {
    const notes = [];
    let fck = S.cubeFck(r.grade);
    if (fck == null) { fck = 20; notes.push('Grade not recognised, so M-20 was assumed.'); }
    const is7d = /7\s*-?\s*day/i.test(r.curing || '');
    const tms28 = S.targetMean28(fck); // N/mm² = fck + 1.65 s, s from IS 456 Table 8
    const target = r2((is7d ? tms28 * 0.65 : tms28) * 10.2); // kg/cm², 7-day ≈ 65% of the 28-day target mean
    const base = target * 225 / 1000;
    r.loads = r.loads.map((_, i) => (base * CUBE_FACTORS[i % CUBE_FACTORS.length]).toFixed(1));
    return { filled: r.loads.length, notes };
  }

  /* ---------- core: h/d 1–2, each >= 75% fck, average >= 85% fck (lab's 0.1n + 0.78 factor) ---------- */
  const CORE_H = [138, 140, 136, 142, 134, 139]; // mm, with d = 92 mm gives h/d = 1.46 – 1.54
  const CORE_FACTORS = [1.01, 1.0, 0.99, 1.005, 0.995, 1.0];
  function suggestCore(r) {
    const notes = [];
    let fck = L.num((/\d+(\.\d+)?/.exec(r.grade) || [''])[0]);
    if (!L.ok(fck) || fck === 0) { fck = 30; notes.push('Grade not recognised, so M 30 was assumed.'); }
    const d = 92, area = r2(3.142 / 4 * d * d), sizeFactor = d < 100 ? 1.08 : 1;
    r.h = r.h.map((_, i) => String(CORE_H[i % CORE_H.length]));
    r.d = r.d.map(() => String(d));
    r.loads = r.loads.map((_, i) => {
      const n = r2(+r.h[i] / d), f = r2(0.1 * n + 0.78);
      const target = r2(fck * CORE_FACTORS[i % CORE_FACTORS.length]); // N/mm² on the equivalent cube
      return String(Math.round(target * area / (f * 1.25 * sizeFactor)));
    });
    return { filled: r.h.length * 3, notes };
  }

  /* ---------- brick: strength >= 35.7 kg/cm², water absorption <= 20% ---------- */
  const BRICK_DRY = [-20, 10, -35, 25, 0, 15, -10, 30, -25, 5];
  const BRICK_WA = [12.4, 13.1, 11.8, 12.9, 13.4, 12.1, 13.6, 11.5, 12.7, 13.0];
  const BRICK_FACTORS = [1.02, 1.0, 1.04, 0.98, 1.01, 0.99, 1.03, 0.97, 1.005, 1.015];
  function suggestBrick(r) {
    const notes = [];
    let a = L.num(r.area);
    if (!(L.ok(a) && a > 0)) {
      a = 171;
      if (!String(r.area ?? '').trim()) r.area = '171';
      else notes.push('Bed face area is not a number; 171 cm² was assumed for the suggestion.');
    }
    const n = r.loads.length;
    r.loads = r.loads.map((_, i) => (45 * BRICK_FACTORS[i % 10] * a / 1000).toFixed(2)); // ~45 kg/cm² each
    r.dry = r.dry.map((_, i) => String(Math.round(a * 14.6 + BRICK_DRY[i % 10])));
    r.wet = r.wet.map((_, i) => String(Math.round(+r.dry[i] * (1 + BRICK_WA[i % 10] / 100))));
    return { filled: n * 3, notes };
  }

  /* ---------- sand & metal: IS 383 Table 9 (Zone II) and Table 7 graded metal ---------- */
  const SAND_TOTAL = 1000;
  const SAND_CURVE = {
    sand: [100, 95, 87.5, 72.5, 47, 19, 5],      // 9.5, 4.75, 2.36, 1.18, 0.600, 0.300, 0.150 mm
    m40: [100, 97.5, 50, 22.5, 2.5],             // 75, 37.5, 19, 9.5, 4.75 mm
    m20: [100, 97.5, 40, 5],                     // 37.5, 19, 9.5, 4.75 mm
  };
  function suggestSand(r) {
    const notes = [];
    const on = Object.keys(L.SAMPLES).filter(k => r.samples[k].on);
    if (!on.length) return { filled: 0, notes: ['Turn on at least one sample (Sand, Metal 40mm or Metal 20mm) first.'] };
    let filled = 0;
    for (const k of on) {
      const s = r.samples[k], { from, to } = L.SAMPLES[k];
      const w = weightsFromTargets(SAND_TOTAL, SAND_CURVE[k]);
      s.total = String(SAND_TOTAL); filled++;
      w.forEach((v, j) => { s.ret[from + j] = v; filled++; });
      if (k === 'sand') { s.wa = '1.2'; s.silt = '1.8'; filled += 2; }
      if (k === 'm40') { s.wa = '0.8'; s.fe = '25.5'; filled += 2; }
      if (k === 'm20') { s.wa = '1.0'; s.fe = '27.5'; filled += 2; r.aivW = '1000'; r.aivP = '235'; filled += 2; }
    }
    return { filled, notes };
  }

  /* ---------- WMM: MoRTH Table 400-13, AIV <= 30%, F&E <= 35% ---------- */
  const WMM_TARGETS = [100, 97.5, 70, 50, 32.5, 22.5, 15, 2.5];
  function suggestWmm(r) {
    r.total = '1000';
    r.ret = weightsFromTargets(1000, WMM_TARGETS);
    r.aivW = '1000'; r.aivP = '230';
    r.flT = '1000'; r.flP = '150'; r.elT = '1000'; r.elR = '165';
    return { filled: 1 + WMM_TARGETS.length + 2 + 4, notes: [] };
  }

  /* ---------- WBM / GSB: MoRTH Table 400-8 bands where built in, else a smooth curve ---------- */
  function suggestWbm(r) {
    const notes = [];
    const list = L.sieveList(r.sieves);
    if (!list || !list.length) return { filled: 0, notes: ['Sieve sizes are missing or not valid. Enter sizes in mm, such as 90, 63, 53, 45, 22.4.'] };
    const lim = S.WBM_LIMITS[r.kind], curve = {};
    if (lim) for (const mm in lim) curve[mm] = (lim[mm][0] + lim[mm][1]) / 2;
    if (!lim) notes.push(`No grading band is built in for ${r.kind}; a smooth typical curve is suggested for its sieves.`);
    const w = weightsFromTargets(1000, genericTargets(list, lim ? curve : null));
    r.total = '1000';
    r.ret = {};
    list.forEach((s, i) => { r.ret[s.key] = w[i]; });
    r.aivW = '1000'; r.aivP = '220';
    r.flT = '1000'; r.flP = '140'; r.elT = '1000'; r.elR = '155';
    return { filled: 1 + list.length + 2 + 4, notes };
  }

  /* ---------- bitumen mixes: binder minima (MoRTH Sec. 500), DLC fines, AIV <= 30% ---------- */
  const BIT_TARGET = { mss: 4.8, seal: 5.5, ogpc: 3.65, pcc: 3.1, bm: 3.5, dbm: 4.0, sdbc: 5.0, bc: 6.0, lbm: 3.12, ogps: 3.65, dlc: 3.1 };
  const RULE_TARGET = { BM: 3.5, SDBC: 5.0, 'BC G-II': 6.0 };
  const MIX_CURVES = {
    mss: { 13.2: 100, 11.2: 94, 5.6: 62, 2.8: 30 },
    bm: { 26.5: 100, 19: 88, 13.2: 74, 4.75: 44, 2.36: 32, 0.3: 10 },
    dbm: { 37.5: 100, 26.5: 90, 19: 75, 13.2: 62, 4.75: 38, 2.36: 28, 0.3: 9, 0.075: 5 },
    sdbc: { 19: 100, 13.2: 88, 9.5: 72, 4.75: 48, 2.36: 36, 1.18: 26, 0.6: 18, 0.3: 12, 0.15: 8, 0.075: 5 },
    bc: { 19: 100, 13.2: 88, 9.5: 72, 4.75: 48, 2.36: 36, 1.18: 26, 0.6: 18, 0.3: 12, 0.15: 8, 0.075: 5 },
    dlc: { 26.5: 100, 19: 90, 9.5: 65, 4.75: 48, 2.36: 38, 0.6: 20, 0.3: 12, 0.15: 9, 0.075: 5 },
  };
  function suggestBitumen(r) {
    const notes = [];
    let filled = 0;
    r.rows.forEach((m, i) => {
      const label = String(m.name || '').trim();
      const rule = S.BINDER_LIMITS.find(b => b.match.test(label) && !(b.exclude && b.exclude.test(label)));
      let target = null;
      if (rule) target = RULE_TARGET[rule.label] ?? r2(rule.min + 0.3);
      else if (Object.hasOwn(BIT_TARGET, m.kind)) target = BIT_TARGET[m.kind];
      if (target == null) { target = 4.5; notes.push(`Binder content for "${label || 'Mix ' + (i + 1)}" is not in the built-in limits, so 4.5% was assumed.`); }
      // A = 1000 g; C + E + (D - B) leaves the target % of A as binder.
      m.A = '1000'; m.B = '2'; m.D = '7'; m.E = '15';
      m.C = String(r2(1000 - target * 10 - 15 - 5));
      m.aivW = '1000'; m.aivP = '235';
      filled += 7;
      const list = L.sieveList(m.sieves) || [];
      if (list.length) {
        const w = weightsFromTargets(1000, genericTargets(list, MIX_CURVES[m.kind] || null));
        m.total = '1000'; m.ret = {};
        list.forEach((s, j) => { m.ret[s.key] = w[j]; });
        filled += 1 + list.length;
      } else { m.total = ''; m.ret = {}; } // no grading for this mix: clear any weights left from another kind
    });
    return { filled, notes };
  }

  /* ---------- soil: LL <= 25%, PI <= 6% (MoRTH Cl. 404.2.5); OMC, MDD, CBR typical for moorum ---------- */
  const SOIL_LL = [21, 20, 22, 19, 23, 21, 20, 22, 19, 23];
  const SOIL_OMC = [9.5, 10, 9, 10.5, 9.5, 10, 9, 10.5, 9.5, 10];
  const SOIL_MDD = [2.02, 1.98, 2.05, 1.96, 2.0, 2.03, 1.97, 2.04, 1.99, 2.01];
  const SOIL_CBR = [9.5, 8.5, 10.5, 8, 9, 10, 8.5, 11, 9, 10.5];
  function suggestSoil(r) {
    let filled = 0;
    r.rows.forEach((s, i) => {
      const j = i % 10, ll = SOIL_LL[j];
      s.ll = String(ll); s.pl = String(ll - 5); // PI = 5, within the <= 6 limit
      s.omc = String(SOIL_OMC[j]); s.mdd = SOIL_MDD[j].toFixed(2); s.cbr = String(SOIL_CBR[j]);
      filled += 5;
      const list = L.sieveList(s.sieves) || [];
      if (list.length) {
        const w = weightsFromTargets(1000, genericTargets(list, null));
        s.total = '1000'; s.ret = {};
        list.forEach((q, k) => { s.ret[q.key] = w[k]; });
        filled += 1 + list.length;
      } else { s.total = ''; s.ret = {}; }
    });
    return { filled, notes: [] };
  }

  /* ---------- field density: compaction >= 98% and <= 105% of the lab MDD ---------- */
  const DENS = {
    'g.s.b.': { mdd: 2.10, w: 7.5 }, 'w.m.m.': { mdd: 2.15, w: 5.5 },
    'subgrade / soil': { mdd: 1.90, w: 10.5 }, 'earthen shoulder': { mdd: 1.85, w: 9.5 },
  };
  const DENS_COMP = [100.5, 100.2, 100.8, 100.4, 100.6];
  const DENS_W = [0, 0.3, -0.2, 0.4, -0.1];
  function suggestDensity(r) {
    const notes = [];
    const material = String(r.material || '').trim();
    const base = DENS[material.toLowerCase()];
    const spec = base || { mdd: 2.0, w: 8.5 };
    if (!base) notes.push(`No standard lab density is built in for "${material || 'this material'}", so MDD 2.00 and moisture 8.5% were assumed.`);
    r.rows.forEach((p, i) => {
      const w = r2(spec.w + DENS_W[i % 5]);
      const dry = spec.mdd * DENS_COMP[i % 5] / 100;
      const wet = 2000 + Math.round(dry * (1 + w / 100) * 1000); // 1000 cc cutter, 2000 g empty
      p.cutter = '2000'; p.wet = String(wet); p.vol = '1000';
      p.w = String(w); p.mdd = spec.mdd.toFixed(2);
    });
    return { filled: r.rows.length * 5, notes };
  }

  function readings(r) {
    let res;
    if (r.type === 'cube') res = suggestCube(r);
    else if (r.type === 'core') res = suggestCore(r);
    else if (r.type === 'brick') res = suggestBrick(r);
    else if (r.type === 'sand') res = suggestSand(r);
    else if (r.type === 'wmm') res = suggestWmm(r);
    else if (r.type === 'wbm') res = suggestWbm(r);
    else if (r.type === 'bitumen') res = suggestBitumen(r);
    else if (r.type === 'soil') res = suggestSoil(r);
    else if (r.type === 'density') res = suggestDensity(r);
    else res = { filled: 0, notes: ['This report type has no suggestions.'] };
    if (res.filled > 0) {
      r.fromPhoto = true; r.checked = false; // still needs "I compared these readings with the register"
      if (!Array.isArray(r.unsure)) r.unsure = [];
      for (const n of [NOTE, ...(res.notes || [])]) if (!r.unsure.includes(n)) r.unsure.push(n);
    }
    return res;
  }

  // Does the page already hold any measured reading? Used to ask before replacing them.
  function hasReadings(r) {
    const any = v => String(v ?? '').trim() !== '';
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
