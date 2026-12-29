// IS / MoRTH / IRC / ASTM reference limits, non-reading presets, compliance evaluation,
// and deterministic Excel template export/import for real lab register readings.
// Data compiled from PWD_Lab_Tests_Master_Reference.xlsx.
// Nothing in this file ever invents, suggests, or fills a measured lab reading.
(function (root) {
  const L = root.Lab;

  /* ---------- Prescribed Sieve Grading Limits (% Passing by Weight) ---------- */
  const SAND_ZONES = {
    'Zone I':   { 9.5: [100, 100], 4.75: [90, 100], 2.36: [60, 95],  1.18: [30, 70],  0.6: [15, 34],  0.3: [5, 20],  0.15: [0, 10] },
    'Zone II':  { 9.5: [100, 100], 4.75: [90, 100], 2.36: [75, 100], 1.18: [55, 90],  0.6: [35, 59],  0.3: [8, 30],  0.15: [0, 10] },
    'Zone III': { 9.5: [100, 100], 4.75: [90, 100], 2.36: [85, 100], 1.18: [75, 100], 0.6: [60, 79],  0.3: [12, 40], 0.15: [0, 10] },
    'Zone IV':  { 9.5: [100, 100], 4.75: [95, 100], 2.36: [95, 100], 1.18: [90, 100], 0.6: [80, 100], 0.3: [15, 50], 0.15: [0, 15] },
  };
  const SAND_SIEVE_MM = { 3: 9.5, 4: 4.75, 5: 2.36, 6: 1.18, 7: 0.6, 8: 0.3, 9: 0.15 };

  // IS 383:2016 Table 7 — Graded coarse aggregate (indices into Lab.SAND_SIEVES)
  const METAL_GRADED = {
    m40: { 0: [100, 100], 1: [95, 100], 2: [30, 70], 3: [10, 35], 4: [0, 5] },
    m20: { 1: [100, 100], 2: [95, 100], 3: [25, 55], 4: [0, 10] },
  };
  const METAL_SINGLE_REF = [
    ['63 mm', '100', '—', '—', '—'],
    ['40 mm', '85 – 100', '100', '—', '—'],
    ['20 mm', '0 – 20', '85 – 100', '—', '—'],
    ['16 mm', '—', '—', '100', '—'],
    ['12.5 mm', '—', '—', '85 – 100', '100'],
    ['10 mm', '0 – 5', '0 – 20', '0 – 45', '85 – 100'],
    ['4.75 mm', '—', '0 – 5', '0 – 10', '0 – 20'],
    ['2.36 mm', '—', '—', '—', '0 – 5'],
  ];

  // MoRTH Table 400-13 — Wet Mix Macadam (indices into Lab.WMM_SIEVES)
  const WMM_LIMITS = {
    0: [100, 100], // 53mm
    1: [95, 100],  // 45mm
    2: [60, 80],   // 22.4mm
    3: [40, 60],   // 11.2mm
    4: [25, 40],   // 4.75mm
    5: [15, 30],   // 2.36mm
    6: [8, 22],    // 0.600mm
    7: [0, 5],     // 0.075mm
  };

  // MoRTH Table 400-8 / 400-9 (WBM) and Table 400-1 Grading III (GSB) — keyed by mm
  const WBM_LIMITS = {
    'WBM G-I':   { 125: [100, 100], 90: [90, 100], 63: [25, 60], 45: [0, 15], 22.4: [0, 5] },
    'WBM G-II':  { 90: [100, 100], 63: [90, 100], 53: [25, 75], 45: [0, 15], 22.4: [0, 5] },
    'WBM G-III': { 63: [100, 100], 53: [95, 100], 45: [65, 90], 22.4: [0, 10], 11.2: [0, 5] },
    'GSB':       { 53: [100, 100], 26.5: [55, 75], 4.75: [10, 30] },
  };

  // IRC:SP:49 / MoRTH Table 600-1 — DLC fines limits (keyed by mm)
  const DLC_LIMITS = { 0.3: [7, 17], 0.075: [0, 10] };

  // MoRTH Sec. 500 — Bitumen minimum binder %
  const BINDER_LIMITS = [
    { match: /\bb\.?\s*m\.?\b/i, exclude: /dbm|lbm/i, label: 'BM', min: 3.3, max: null, spec: '≥ 3.3% – 3.4% (MoRTH Table 500-7)' },
    { match: /\bs\.?\s*d\.?\s*b\.?\s*c\.?\b/i, label: 'SDBC', min: 4.5, max: null, spec: '≥ 4.5% – 5.0% (MoRTH Table 500-10)' },
    { match: /\bb\.?\s*c\.?\b/i, label: 'BC G-II', min: 5.4, max: null, spec: '≥ 5.4% (MoRTH Table 500-17)' },
  ];

  // Historical bitumen reference table (read-only)
  const BITUMEN_REF = [
    ['SEAL COAT', '41', '5.39% – 5.75% (med 5.50%)', 'As per MoRTH Surface Dressing'],
    ['M.S.S. Type-B', '41', '4.75% – 4.82% (med 4.80%)', 'As per MoRTH MSS Type-B'],
    ['OGPC', '34', '3.64% – 3.67% (med 3.65%)', 'As per MoRTH OGPC'],
    ['BM / B.M', '29', '3.28% – 3.41%', '≥ 3.3% – 3.4% (Table 500-7)'],
    ['M.S.S.', '8', '4.70% – 4.81% (med 4.80%)', 'As per MoRTH MSS'],
    ['LBM', '7', '3.10% – 3.15% (med 3.12%)', 'As per LBM specification'],
    ['S.D.B.C.', '6', '3.65% – 5.70% (med 5.70%)', '≥ 4.5% – 5.0% (Table 500-10)'],
    ['OGPS', '6', '3.65% – 3.67%', 'As per MoRTH OGPC/S'],
    ['BC G-II', '6', '6.00%', '≥ 5.4% (Table 500-17)'],
    ['PCC', '5', '3.10%', 'Verify mix designation'],
    ['M.S.S. Type-B Pot-Holes', '4', '3.10% – 4.81%', 'As per MoRTH MSS Type-B'],
  ];

  /* ---------- Non-Reading Standard Presets ---------- */
  // Each apply() strictly modifies template/metadata fields only — NEVER any reading field.
  function presetsFor(type) {
    if (type === 'cube') return [
      { id: 'm20-28', label: 'M-20 (28 Days)', note: 'Grade M-20, curing 28 days (IS 456)', apply: r => { r.grade = 'M-20'; r.curing = 'After 28 Days'; } },
      { id: 'm20-ratio', label: '1:1.5:3 (28 Days)', note: 'Nominal M-20 mix ratio, 28 days', apply: r => { r.grade = '1:1.5:3'; r.curing = 'After 28 Days'; } },
      { id: 'm25-28', label: 'M-25 (28 Days)', note: 'Grade M-25, curing 28 days', apply: r => { r.grade = 'M-25'; r.curing = 'After 28 Days'; } },
      { id: 'm30-28', label: 'M-30 (28 Days)', note: 'Grade M-30 (CC Road min, IRC:SP:62)', apply: r => { r.grade = 'M-30'; r.curing = 'After 28 Days'; } },
      { id: 'm15-28', label: 'M-15 (28 Days)', note: 'Grade M-15, curing 28 days', apply: r => { r.grade = 'M-15'; r.curing = 'After 28 Days'; } },
      { id: 'm10-28', label: 'M-10 (28 Days)', note: 'Culvert / PCC only (not CC Road)', apply: r => { r.grade = 'M-10'; r.curing = 'After 28 Days'; } },
      { id: 'm20-7', label: 'M-20 (7 Days)', note: '7-day interim check', apply: r => { r.grade = 'M-20'; r.curing = 'After 7 Days'; } },
    ];
    if (type === 'core') return [
      { id: 'm30-cc', label: 'M 30 CC Road (28d)', note: 'IS 516 / MoRTH Cl. 602.11.5.4', apply: r => { r.grade = 'M 30'; r.curing = 'After 28 Days'; r.work = 'C.C. Road Core Cutting Sample Test'; } },
      { id: 'm25-cc', label: 'M 25 Core (28d)', note: 'IS 516 / MoRTH Cl. 602.11.5.4', apply: r => { r.grade = 'M 25'; r.curing = 'After 28 Days'; } },
      { id: 'm20-core', label: 'M 20 Core (28d)', note: 'IS 516', apply: r => { r.grade = 'M 20'; r.curing = 'After 28 Days'; } },
    ];
    if (type === 'brick') return [
      { id: 'b-190', label: '19×9×9 cm (171 cm²)', note: 'Standard Clay / Fly Ash Brick (IS 1077 / IS 12894)', apply: r => { r.area = '171'; if (!r.trade.trim()) r.trade = 'No. Mark'; } },
      { id: 'b-230', label: '23×11×7 cm (253 cm²)', note: 'Traditional Brick bed face area', apply: r => { r.area = '253'; if (!r.trade.trim()) r.trade = 'No. Mark'; } },
    ];
    if (type === 'sand') return [
      { id: 's-only', label: 'Sand only', note: 'IS 383 Table 9 sieves (9.5 mm – 150 µm)', apply: r => { r.samples.sand.on = true; r.samples.m40.on = false; r.samples.m20.on = false; } },
      { id: 's-m20', label: 'Sand + Metal 20mm', note: 'Common RCC combination', apply: r => { r.samples.sand.on = true; r.samples.m40.on = false; r.samples.m20.on = true; } },
      { id: 's-all', label: 'Sand + 40mm + 20mm', note: 'All three aggregate sets', apply: r => { r.samples.sand.on = true; r.samples.m40.on = true; r.samples.m20.on = true; } },
      { id: 'm20-only', label: 'Metal 20mm only', note: 'IS 383 Table 7 (20 mm graded)', apply: r => { r.samples.sand.on = false; r.samples.m40.on = false; r.samples.m20.on = true; } },
    ];
    if (type === 'wmm') return [
      { id: 'wmm-std', label: 'WMM MoRTH Table 400-13', note: 'Uses built-in 8 WMM sieves (53 mm – 0.075 mm)', apply: r => { if (!r.location.trim()) r.location = 'At Site'; } },
    ];
    if (type === 'wbm') return Object.entries(L.WBM).map(([k, sieves]) => ({
      id: 'wbm-' + k, label: k, note: `Standard sieves: ${sieves} mm`,
      apply: r => { r.kind = k; r.sieves = sieves; },
    }));
    if (type === 'bitumen') return [
      ...Object.entries(L.MIXES).map(([k, [name, sieves]]) => ({
        id: 'mix-' + k, label: `Add ${name}`, note: sieves ? `Sieves: ${sieves} mm` : 'Extraction only (no default sieves)',
        apply: r => {
          const empty = r.rows.length === 1 && !['A', 'B', 'C', 'D', 'E', 'total'].some(f => String(r.rows[0][f] ?? '').trim()) && !Object.keys(r.rows[0].ret || {}).length;
          if (empty) { r.rows[0].kind = k; r.rows[0].name = name; r.rows[0].sieves = sieves; }
          else if (r.rows.length < 6) r.rows.push(L.mixRow(k));
        },
      })),
      {
        id: 'mix-mss-ph', label: 'Add M.S.S. Type-B Pot-Holes', note: 'From PWD register designations',
        apply: r => {
          const empty = r.rows.length === 1 && !['A', 'B', 'C', 'D', 'E', 'total'].some(f => String(r.rows[0][f] ?? '').trim()) && !Object.keys(r.rows[0].ret || {}).length;
          if (empty) { r.rows[0].kind = 'mss'; r.rows[0].name = 'M.S.S. Type-B Pot-Holes'; r.rows[0].sieves = L.MIXES.mss[1]; }
          else if (r.rows.length < 6) r.rows.push({ ...L.mixRow('mss'), name: 'M.S.S. Type-B Pot-Holes' });
        },
      },
    ];
    if (type === 'soil') return [
      { id: 'moorum-raw', label: 'Add Raw Moorum', note: 'LL ≤ 25%, PI ≤ 6% (MoRTH Cl. 404.2.5)', apply: r => addSoilPreset(r, 'Moorum', '') },
      { id: 'moorum-10', label: 'Add Moorum + 10% Sand', note: 'Admixture trial row', apply: r => addSoilPreset(r, 'Moorum', '10% Sand Mix') },
      { id: 'moorum-15', label: 'Add Moorum + 15% Sand', note: 'Admixture trial row', apply: r => addSoilPreset(r, 'Moorum', '15% Sand Mix') },
      { id: 'soil-std', label: 'Add Soil Sample', note: 'IS 2720 Pt 5, 7, 8, 16', apply: r => addSoilPreset(r, 'Soil', '') },
    ];
    if (type === 'density') return [
      { id: 'd-gsb', label: 'G.S.B.', note: '≥ 98% of Lab MDD (MoRTH Cl. 401.4.2)', apply: r => { r.material = 'G.S.B.'; } },
      { id: 'd-wmm', label: 'W.M.M.', note: 'Core cutter / field density header', apply: r => { r.material = 'W.M.M.'; } },
      { id: 'd-sub', label: 'Subgrade / Soil', note: 'IS 2720 Pt 29', apply: r => { r.material = 'Subgrade / Soil'; } },
      { id: 'd-sh', label: 'Earthen Shoulder', note: 'Road shoulder compaction', apply: r => { r.material = 'Earthen Shoulder'; } },
    ];
    return [];
  }

  function addSoilPreset(r, name, admix) {
    const empty = r.rows.length === 1 && !['ll', 'pl', 'omc', 'mdd', 'cbr', 'total'].some(f => String(r.rows[0][f] ?? '').trim()) && !Object.keys(r.rows[0].ret || {}).length;
    if (empty) { r.rows[0].name = name; r.rows[0].admix = admix; }
    else if (r.rows.length < 10) r.rows.push({ ...L.soilRow(name), admix });
  }

  /* ---------- Compliance Evaluation (Read-Only, Never Alters Data) ---------- */
  const inBand = (v, [lo, hi]) => v >= lo - 1e-6 && v <= hi + 1e-6;
  const fmtBand = ([lo, hi]) => lo === hi ? `${lo}%` : `${lo}% – ${hi}%`;
  const f2 = x => x.toFixed(2);

  function classifySandZone(pass) {
    const p600 = pass[7];
    if (p600 == null) return null;
    // 600 um strictly defines the grading zone in IS 383:2016 Table 9
    for (const [zone, table] of Object.entries(SAND_ZONES)) {
      if (inBand(p600, table[0.6])) {
        const outside = Object.entries(SAND_SIEVE_MM)
          .filter(([i, mm]) => pass[+i] != null && !inBand(pass[+i], table[mm]))
          .map(([i, mm]) => `${mm >= 1 ? mm + ' mm' : Math.round(mm * 1000) + ' µm'} (${f2(pass[+i])}% vs ${fmtBand(table[mm])})`);
        return { zone, table, outside };
      }
    }
    return { zone: 'Outside Zones I–IV', table: null, outside: [`600 µm (${f2(p600)}%)`] };
  }

  const cubeFck = L.cubeFck;

  // IS 456:2000 Table 8 / IS 10262: assumed standard deviation (N/mm²) when 30 test results are not available.
  function assumedStdDev(fck) {
    if (typeof fck !== 'number' || !Number.isFinite(fck)) return null;
    if (fck <= 15) return 3.5;
    if (fck <= 25) return 4.0;
    if (fck <= 60) return 5.0;
    return 6.0; // above M-60 (IS 10262 / draft revision)
  }

  // IS 456 Cl. 9.2.2 / IS 10262: mix-design target mean strength at 28 days = fck + 1.65 s (N/mm²)
  function targetMean28(fck) {
    const s = assumedStdDev(fck);
    return s == null ? null : L.r2(fck + 1.65 * s);
  }

  function evaluate(r, v = L.compute(r)) {
    const items = [];
    let zone = null;
    const add = (label, value, limit, status, note = '') => items.push({ label, value, limit, status, note });

    if (r.type === 'brick') {
      v.wa.forEach((w, i) => {
        if (w == null) return;
        add(`Brick ${r.marks[i] || i + 1} water absorption`, `${f2(w)}%`, '≤ 20% (IS 1077 / 12894)', w <= 20 ? 'pass' : 'fail');
      });
      v.each.forEach((s, i) => {
        if (s == null) return;
        add(`Brick ${r.marks[i] || i + 1} crushing strength`, `${f2(s)} kg/cm²`, '≥ 35.7 kg/cm² (3.5 MPa)', s >= 35.7 ? 'pass' : 'fail');
      });
      if (v.avg != null) {
        add('Average crushing strength', `${f2(v.avg)} kg/cm²`, '≥ 35.7 kg/cm²', v.avg >= 35.7 ? 'pass' : 'fail', 'For interlocking paver blocks (IS 15658), limit is ≥ 306 kg/cm² and WA ≤ 6% avg.');
      }
    }

    if (r.type === 'cube') {
      const fck = cubeFck(r.grade);
      const is7d = /7\s*-?\s*day/i.test(r.curing || '');
      const isCCRoad = /cc\s*road|c\.c\.\s*road/i.test(`${r.subject || ''} ${r.location || ''}`);
      const s = assumedStdDev(fck), tms28 = targetMean28(fck);
      if (tms28 != null) {
        add(`Target mean strength (M-${fck})`, `${f2(L.r2(tms28 * 10.2))} kg/cm²`,
          `fck + 1.65 × ${s} = ${f2(tms28)} N/mm² (IS 456 Cl. 9.2.2 / IS 10262)`, 'info',
          is7d ? '7-day suggestion is about 65% of this 28-day target mean; the 7-day result below is indicative only.'
            : 'Mix-design target mean strength at 28 days (assumed standard deviation, IS 456 Table 8). Suggested cube loads aim at this average.');
      }
      if (isCCRoad && fck != null && fck < 30) {
        add('Grade for CC Road', r.grade, '≥ M-30 (IRC:SP:62)', 'warn', 'M-10 / grades below M-30 are non-compliant for CC Roads.');
      }
      if (fck != null && v.avg != null) {
        const min28 = L.r2(fck * 10.2);
        if (is7d) {
          add('7-day average strength', `${f2(v.avg)} kg/cm²`, `~${f2(min28 * 0.65)} kg/cm² indicative`, 'info', `28-day requirement for M-${fck} is ≥ ${f2(min28)} kg/cm² (IS 456).`);
        } else {
          add(`Average strength (M-${fck})`, `${f2(v.avg)} kg/cm²`, `≥ ${f2(min28)} kg/cm² (${fck} MPa)`, v.avg >= min28 ? 'pass' : 'fail');
          const off = v.each.filter(x => x != null && Math.abs(x - v.avg) > 0.15 * v.avg).length;
          add('Individual cube variation', off ? `${off} outside ±15%` : 'All within ±15%', 'Within ±15% of mean (IS 456 Cl. 15.4)', off ? 'fail' : 'pass');
        }
      }
    }

    if (r.type === 'core') {
      const fck = cubeFck(r.grade) ?? L.num((/\d+(\.\d+)?/.exec(r.grade) || [''])[0]);
      v.rows.forEach((o, i) => {
        if (o.n != null) {
          const valid = o.n >= 1.0 && o.n <= 2.0;
          add(`Core ${i + 1} h/d ratio`, f2(o.n), '1.00 – 2.00 (IS 516)', valid ? 'pass' : 'fail', valid ? '' : 'Cores with h/d < 1.0 are invalid per IS 516.');
        }
        if (o.final != null && L.ok(fck)) {
          const minInd = L.r2(0.75 * fck);
          add(`Core ${i + 1} strength`, `${f2(o.final)} N/mm²`, `≥ ${f2(minInd)} N/mm² (75% fck)`, o.final >= minInd ? 'pass' : 'fail');
        }
      });
      if (v.avg != null && L.ok(fck)) {
        const minAvg = L.r2(0.85 * fck);
        const allOk = v.rows.every(o => o.final >= 0.75 * fck);
        add('3-core average strength', `${f2(v.avg)} N/mm²`, `≥ ${f2(minAvg)} N/mm² (85% fck)`, v.avg >= minAvg && allOk ? 'pass' : 'fail', 'Audit note: lab sheet uses 0.10n + 0.78 (IS 516 uses 0.11n + 0.78).');
      }
    }

    if (r.type === 'sand') {
      if (r.samples.sand.on && v.sand.done) {
        const z = classifySandZone(v.sand.pass);
        if (z) {
          zone = z.zone;
          const status = z.zone === 'Zone IV' ? 'warn' : z.zone.startsWith('Outside') ? 'fail' : z.outside.length ? 'warn' : 'pass';
          add('Sand grading zone (IS 383 Table 9)', z.zone, 'Zone II ideal for RCC', status,
            z.zone === 'Zone IV' ? 'Fine sand — avoid in RCC unless verified by trial mixes.'
              : z.outside.length ? `Outside ${z.zone} at: ${z.outside.join(', ')} (M-sand allows 0–20% on 150 µm).` : '600 µm strictly defines the zone.');
        }
        if (v.sand.fm != null) {
          const fmStatus = v.sand.fm >= 2.0 && v.sand.fm <= 3.5 ? (v.sand.fm >= 2.6 && v.sand.fm <= 2.9 ? 'pass' : 'info') : 'warn';
          add('Sand Fineness Modulus (FM)', f2(v.sand.fm), '2.6 – 2.9 Zone II (2.0 – 3.5 general)', fmStatus, 'Not a hard pass/fail limit in IS 383; Grading Zones govern.');
        }
      }
      for (const k of ['m40', 'm20']) {
        if (!r.samples[k].on || !v[k].done) continue;
        const lim = METAL_GRADED[k];
        const fails = Object.entries(lim).filter(([i, band]) => v[k].pass[+i] != null && !inBand(v[k].pass[+i], band))
          .map(([i, band]) => `${L.SAND_SIEVES[+i]}: ${f2(v[k].pass[+i])}% vs ${fmtBand(band)}`);
        add(`${L.SAMPLES[k].name} grading (IS 383 Table 7)`, fails.length ? `${fails.length} sieve(s) out` : 'Within limits', k === 'm40' ? '40 mm graded' : '20 mm graded', fails.length ? 'fail' : 'pass', fails.join('; '));
      }
      for (const k of Object.keys(L.SAMPLES)) {
        if (!r.samples[k].on) continue;
        const s = r.samples[k], name = L.SAMPLES[k].name;
        const silt = L.num(s.silt), wa = L.num(s.wa), fe = L.num(s.fe);
        if (L.ok(silt) && k === 'sand') add('Sand silt / < 75 µm', `${f2(silt)}%`, '≤ 3% river (≤ 15% M-sand)', silt <= 3 ? 'pass' : silt <= 15 ? 'warn' : 'fail');
        if (L.ok(wa)) add(`${name} water absorption`, `${f2(wa)}%`, '≤ 2% typical', wa <= 2 ? 'pass' : 'warn', wa > 2 ? 'If > 2%, soundness test is mandatory.' : '');
        if (L.ok(fe) && k !== 'sand') add(`${name} F&E combined`, `${f2(fe)}%`, '≤ 35% MoRTH / ≤ 40% IS 383', fe <= 35 ? 'pass' : fe <= 40 ? 'warn' : 'fail');
      }
      if (r.samples.m20.on && v.aiv != null) {
        add('Aggregate Impact Value (AIV)', `${f2(v.aiv)}%`, '≤ 30% wearing / ≤ 45% other', v.aiv <= 30 ? 'pass' : v.aiv <= 45 ? 'warn' : 'fail');
      }
    }

    if (r.type === 'wmm') {
      if (v.pass) {
        const fails = Object.entries(WMM_LIMITS).filter(([i, band]) => v.pass[+i] != null && !inBand(v.pass[+i], band))
          .map(([i, band]) => `${L.WMM_SIEVES[+i]}: ${f2(v.pass[+i])}% vs ${fmtBand(band)}`);
        add('WMM sieve grading (MoRTH Table 400-13)', fails.length ? `${fails.length} sieve(s) out` : 'Within limits', 'Table 400-13', fails.length ? 'fail' : 'pass', fails.join('; '));
      }
      if (v.aiv != null) add('AIV', `${f2(v.aiv)}%`, '≤ 30% (MoRTH)', v.aiv <= 30 ? 'pass' : 'fail');
      if (v.fe != null) add('F&E combined', `${f2(v.fe)}%`, '≤ 35% (MoRTH)', v.fe <= 35 ? 'pass' : 'fail');
    }

    if (r.type === 'wbm') {
      const lim = WBM_LIMITS[r.kind];
      if (lim && v.pass) {
        const fails = v.sieves.map((s, i) => ({ mm: s.mm, p: v.pass[i], band: lim[s.mm] }))
          .filter(x => x.band && x.p != null && !inBand(x.p, x.band))
          .map(x => `${x.mm} mm: ${f2(x.p)}% vs ${fmtBand(x.band)}`);
        add(`${r.kind} grading (MoRTH Table 400-8)`, fails.length ? `${fails.length} sieve(s) out` : 'Within limits', 'Table 400-8', fails.length ? 'fail' : 'pass', fails.join('; '));
      }
      if (v.aiv != null) add('AIV', `${f2(v.aiv)}%`, '≤ 30% (MoRTH)', v.aiv <= 30 ? 'pass' : 'fail');
      if (v.fe != null) add('F&E combined', `${f2(v.fe)}%`, '≤ 35% (MoRTH)', v.fe <= 35 ? 'pass' : 'fail');
    }

    if (r.type === 'bitumen') {
      r.rows.forEach((m, i) => {
        const o = v.rows[i], label = m.name.trim() || `Mix ${i + 1}`;
        if (o.bit != null) {
          const rule = BINDER_LIMITS.find(b => b.match.test(label) && !(b.exclude && b.exclude.test(label)));
          if (rule) add(`${label} binder content`, `${f2(o.bit)}%`, rule.spec, o.bit >= rule.min ? 'pass' : 'fail');
          else add(`${label} binder content`, `${f2(o.bit)}%`, 'As per job mix / MoRTH', 'info');
        }
        if (o.aiv != null) add(`${label} AIV`, `${f2(o.aiv)}%`, '≤ 30% (MoRTH)', o.aiv <= 30 ? 'pass' : 'fail');
        if (/\bdlc\b/i.test(label) && o.pass) {
          o.sieves.forEach((s, j) => {
            const band = DLC_LIMITS[s.mm];
            if (band && o.pass[j] != null) add(`${label} passing ${s.mm} mm`, `${f2(o.pass[j])}%`, `${fmtBand(band)} (IRC:SP:49 / Table 600-1)`, inBand(o.pass[j], band) ? 'pass' : 'fail');
          });
        }
      });
    }

    if (r.type === 'soil') {
      r.rows.forEach((s, i) => {
        const o = v.rows[i], lbl = `${s.name.trim() || 'Sample'}${r.rows.length > 1 ? ' ' + (i + 1) : ''}`;
        const ll = L.num(s.ll);
        if (L.ok(ll)) add(`${lbl} Liquid Limit (LL)`, `${f2(ll)}%`, '≤ 25% (MoRTH Cl. 404.2.5)', ll <= 25 ? 'pass' : 'fail');
        if (o.pi === 'NP') add(`${lbl} Plasticity Index (PI)`, 'NP', '≤ 6% (MoRTH Cl. 404.2.5)', 'pass');
        else if (o.pi != null) add(`${lbl} Plasticity Index (PI)`, `${f2(o.pi)}%`, '≤ 6% (MoRTH Cl. 404.2.5)', o.pi <= 6 ? 'pass' : 'fail');
      });
    }

    if (r.type === 'density') {
      v.rows.forEach((o, i) => {
        if (o.comp == null) return;
        const loc = r.rows[i].loc.trim() || `Point ${i + 1}`;
        add(`${loc} compaction`, `${f2(o.comp)}%`, '≥ 98% of Lab MDD (MoRTH Cl. 401.4.2)', o.comp >= 98 ? 'pass' : 'fail');
      });
    }

    const fails = items.filter(x => x.status === 'fail').length;
    const warns = items.filter(x => x.status === 'warn').length;
    const passes = items.filter(x => x.status === 'pass').length;
    const status = !items.length ? 'none' : fails ? 'fail' : warns ? 'warn' : passes ? 'pass' : 'info';
    return { status, zone, items };
  }

  /* ---------- Read-Only Reference Tables for UI Panel ---------- */
  function referenceFor(type) {
    if (type === 'brick') return {
      title: 'Bricks & Paver Blocks — IS 1077 / IS 12894 / IS 3495 / IS 15658',
      tables: [{
        heads: ['Material', 'Water Abs. Limit', 'Observed WA', 'Strength Limit', 'Observed Strength'],
        rows: [
          ['Clay & Fly Ash Bricks', '≤ 20%', '8.1% – 19.9% (recent 12.4% – 14.3%)', '≥ 35.7 kg/cm² (3.5 MPa)', '23.39 – 43.86 kg/cm² (recent 39.8 – 43.9)'],
          ['Interlocking Paver Blocks', '≤ 6% avg (≤ 7% ind.)', '10.0% – 13.0% (hist.)', '≥ 306 kg/cm² (M30)', '250.2 kg/cm² (hist. FAIL)'],
        ],
      }],
      notes: ['Bed face area: 171 cm² for 19×9×9 cm, 253 cm² for 23×11×7 cm.'],
    };
    if (type === 'cube') return {
      title: 'Concrete Cubes (150×150×150 mm) — IS 456:2000 / IS 516 / IRC:SP:62',
      tables: [{
        heads: ['Grade', 'Age', 'Min Limit (kg/cm²)', 'Recent Passing Range', 'Note'],
        rows: [
          ['M-10', '28 Days', '≥ 102 (10 MPa)', '134.97 – 135.93 (Culvert)', 'Not permitted for CC Roads (min M-30)'],
          ['M-20 (1:1.5:3)', '28 Days', '≥ 204 (20 MPa)', '240.00 – 273.33 (avg 246.7 – 268.3)', 'Individual cubes within ±15% of mean'],
          ['M-30', '28 Days', '≥ 306 (30 MPa)', '—', 'Required minimum for CC Roads'],
        ],
      }],
      notes: [
        'Formula in app: Load (t) × 1000 ÷ 225 = Strength (kg/cm²).',
        'Mix-design target mean strength = fck + 1.65 s (IS 456 Cl. 9.2.2 / IS 10262). Assumed s from IS 456 Table 8: 3.5 (M-10, M-15), 4.0 (M-20, M-25), 5.0 (M-30 to M-60), 6.0 (above M-60) N/mm². Suggested cube loads aim at this average.',
      ],
    };
    if (type === 'core') return {
      title: 'Concrete Cores (M-30) — IS 456 Cl. 17.4.3 / IS 516 / MoRTH Cl. 602.11.5.4',
      tables: [{
        heads: ['Parameter', 'Prescribed Limit', 'Observed Range', 'Audit Note'],
        rows: [
          ['h/d Ratio', '1.0 – 2.0', '1.09 – 1.74 (Report 1 had 0.74, invalid)', 'Cores with h/d < 1.0 are invalid'],
          ['Individual Strength', '≥ 22.50 N/mm² (75% fck)', '24.76 – 32.98 (valid sets)', 'For any grade: ≥ 0.75 × fck'],
          ['3-Core Avg Strength', '≥ 25.50 N/mm² (85% fck)', '26.99 – 29.69 (92 mm sets)', 'For any grade: ≥ 0.85 × fck'],
        ],
      }],
      notes: ['Lab sheet uses 0.10(h/d) + 0.78 (IS 516 specifies 0.11(h/d) + 0.78). The 1.08× factor applies only if d < 100 mm.'],
    };
    if (type === 'sand') return {
      title: 'Sand & Coarse Aggregate — IS 383:2016 (Tables 7 & 9) / IS 2386',
      tables: [
        {
          heads: ['IS Sieve', 'Zone I', 'Zone II (RCC)', 'Zone III', 'Zone IV'],
          rows: [
            ['9.5 mm', '100', '100', '100', '100'],
            ['4.75 mm', '90 – 100', '90 – 100', '90 – 100', '95 – 100'],
            ['2.36 mm', '60 – 95', '75 – 100', '85 – 100', '95 – 100'],
            ['1.18 mm', '30 – 70', '55 – 90', '75 – 100', '90 – 100'],
            ['600 µm*', '15 – 34', '35 – 59', '60 – 79', '80 – 100'],
            ['300 µm', '5 – 20', '8 – 30', '12 – 40', '15 – 50'],
            ['150 µm**', '0 – 10', '0 – 10', '0 – 10', '0 – 15'],
          ],
        },
        {
          heads: ['Metal Sieve (Graded)', '40 mm', '20 mm', '16 mm', '12.5 mm'],
          rows: [
            ['75 mm', '100', '—', '—', '—'],
            ['37.5 mm', '95 – 100', '100', '—', '—'],
            ['19 mm', '30 – 70', '95 – 100', '100', '100'],
            ['16 mm', '—', '—', '90 – 100', '—'],
            ['12.5 mm', '—', '—', '—', '90 – 100'],
            ['9.5 mm', '10 – 35', '25 – 55', '30 – 70', '40 – 85'],
            ['4.75 mm', '0 – 5', '0 – 10', '0 – 10', '0 – 10'],
          ],
        },
        {
          heads: ['Single-Sized Sieve', '40 mm', '20 mm', '12.5 mm', '10 mm'],
          rows: METAL_SINGLE_REF,
        },
      ],
      notes: [
        '*600 µm strictly defines the sand grading zone. **M-sand relaxes 150 µm to 0–20% across all zones.',
        'Physical limits: AIV ≤ 30% (wearing/road) / ≤ 45% (other concrete); F&E ≤ 35% (MoRTH) / ≤ 40% (IS 383); Sand FM 2.6–2.9 typical Zone II (2.0–3.5 general); Silt ≤ 3% river / ≤ 15% M-sand; WA ≤ 2%.',
      ],
    };
    if (type === 'wmm') return {
      title: 'Wet Mix Macadam (WMM) — MoRTH Table 400-13',
      tables: [{
        heads: ['Sieve', 'Passing Limit', 'Historical Note'],
        rows: [
          ['53 mm', '100%', '100%'],
          ['45 mm', '95 – 100%', '—'],
          ['22.4 mm', '60 – 80%', '—'],
          ['11.2 mm', '40 – 60%', '—'],
          ['4.75 mm', '25 – 40%', 'Hist. 19.37% – 24.32% (FAIL)'],
          ['2.36 mm', '15 – 30%', '—'],
          ['0.600 mm (600 µm)', '8 – 22%', 'Hist. 0.44% – 2.38% (FAIL)'],
          ['0.075 mm (75 µm)', '0 – 5%', '—'],
        ],
      }],
      notes: ['AIV ≤ 30%, Combined Flakiness & Elongation ≤ 35%, LA Abrasion ≤ 40%.'],
    };
    if (type === 'wbm') return {
      title: 'WBM (MoRTH Table 400-8 / 400-9) & GSB (Table 400-1 Grading III)',
      tables: [{
        heads: ['Sieve', 'WBM Grade-I', 'WBM Grade-II', 'WBM Grade-III', 'GSB (Gr-III)'],
        rows: [
          ['125 mm', '100%', '—', '—', '—'],
          ['90 mm', '90 – 100%', '100%', '—', '—'],
          ['63 mm', '25 – 60%', '90 – 100%', '100%', '—'],
          ['53 mm', '—', '25 – 75%', '95 – 100%', '100%'],
          ['45 mm', '0 – 15%', '0 – 15%', '65 – 90%', '—'],
          ['26.5 mm', '—', '—', '—', '55 – 75%'],
          ['22.4 mm', '0 – 5%', '0 – 5%', '0 – 10%', '—'],
          ['11.2 mm', '—', '—', '0 – 5%', '—'],
          ['4.75 mm', '—', '—', '—', '10 – 30%'],
        ],
      }],
      notes: ['AIV ≤ 30%, Combined F&E ≤ 35%, LA Abrasion ≤ 40%. Historical sheets flagged copy-pasted sieve weights across Grade I/II/III.'],
    };
    if (type === 'bitumen') return {
      title: 'Bitumen Extraction (MoRTH Sec. 500 / ASTM D2172) & DLC',
      tables: [{
        heads: ['Mix Type', 'n (Hist.)', 'Historical Range', 'Prescribed Limit'],
        rows: BITUMEN_REF,
      }],
      notes: ['DLC (IRC:SP:49 / Table 600-1): 300 µm passing 7% – 17%, 75 µm passing 0% – 10%.', 'Always verify mix designation on the report before issuing.'],
    };
    if (type === 'soil') return {
      title: 'Moorum & Soil Atterberg Limits — IS 2720 Pt 5 / MoRTH Cl. 404.2.5',
      tables: [{
        heads: ['Condition (Ref.)', 'LL', 'PL', 'PI', 'Limit'],
        rows: [
          ['Raw Moorum (WBM)', '24% – 25%', '14% – 16%', '9% – 10% (FAIL)', 'LL ≤ 25%, PI ≤ 6%'],
          ['Moorum + 10% Sand', '21% – 22%', '14% – 15%', '6% – 7% (Partial)', 'LL ≤ 25%, PI ≤ 6%'],
          ['Moorum + 15% Sand', '19%', '14% – 15%', '4% – 5% (PASS)', 'LL ≤ 25%, PI ≤ 6%'],
          ['Soil Samples (2 roads)', '20% – 21%', '—', '5% – 6% (PASS)', 'LL ≤ 25%, PI ≤ 6%'],
        ],
      }],
      notes: ['For Non-Plastic samples, enter NP in the Plastic limit box.'],
    };
    if (type === 'density') return {
      title: 'Field Compaction (Core Cutter) — IS 2720 Pt 29 / MoRTH Cl. 401.4.2',
      tables: [{
        heads: ['Parameter', 'Prescribed Limit', 'Audit Warning'],
        rows: [
          ['Field Compaction (% of Lab MDD)', '≥ 98.0%', 'Enter moisture as % (e.g., 9 for 9%, not 0.09).'],
        ],
      }],
      notes: ['All 4 historical Soil 1 GSB tests failed ≥ 98% after recalculating wet soil weight and moisture %.'],
    };
    return { title: 'Reference', tables: [], notes: [] };
  }

  /* ---------- Deterministic Blank Excel Template & Real-Data Importer ---------- */
  const TEMPLATE_TAG = 'PWD LAB READINGS TEMPLATE';
  const REF_SHEET_NAMES = ['Master Summary', 'Sieve Grading Limits', 'Bricks & Concrete', 'Aggregates (Metal & Sand)', 'Bitumen, Soil & GSB'];

  function templateRows(r) {
    const out = [
      [TEMPLATE_TAG, r.type, r.title || L.TYPES[r.type]],
      ['Instructions', 'Type real register numbers only. Leave cells blank if untested. Do not edit section labels.'],
    ];
    if ('test' in r) out.push(['Date of testing (dd/mm/yyyy)', '']);
    out.push([]);

    if (r.type === 'cube') {
      out.push(['Specimen', 'Load (tonnes)']);
      r.marks.forEach(m => out.push([m, '']));
    } else if (r.type === 'brick') {
      out.push(['Specimen', 'Dry wt (g)', 'Wet wt (g)', 'Load (tonnes)']);
      r.marks.forEach(m => out.push([m, '', '', '']));
    } else if (r.type === 'core') {
      out.push(['Specimen', 'Height (mm)', 'Dia (mm)', 'Load (N)']);
      r.loads.forEach((_, i) => out.push([`Core ${i + 1}`, '', '', '']));
    } else if (r.type === 'sand') {
      for (const k of Object.keys(L.SAMPLES)) {
        const { name, from, to } = L.SAMPLES[k];
        out.push([`SECTION: ${name}`, 'Value']);
        out.push(['Total dry weight (g)', '']);
        for (let i = from; i <= to; i++) out.push([L.SAND_SIEVES[i], '']);
        out.push(['Flakiness & elong. %', ''], ['Water absorption %', ''], ['Silt content %', '']);
        if (k === 'm20') out.push(['AIV sample weight (g)', ''], ['AIV weight passing 2.36mm (g)', '']);
        out.push([]);
      }
    } else if (r.type === 'wmm' || r.type === 'wbm') {
      const sieves = r.type === 'wmm' ? L.WMM_SIEVES : (L.sieveList(r.sieves) || []).map(s => s.mm + ' mm');
      out.push(['Field', 'Value']);
      out.push(['Total dry sample weight (g)', '']);
      sieves.forEach(s => out.push([s, '']));
      out.push(['AIV sample weight (g)', ''], ['AIV weight passing 2.36mm (g)', '']);
      out.push(['Flakiness total weight (g)', ''], ['Flakiness weight passing gauge (g)', '']);
      out.push(['Elongation total weight (g)', ''], ['Elongation weight retained on gauge (g)', '']);
    } else if (r.type === 'bitumen') {
      const sieves = [...new Map(r.rows.flatMap(m => L.sieveList(m.sieves) || []).map(s => [s.key, s.mm]))].sort((a, b) => b[1] - a[1]);
      out.push(['Mix', 'A: mix before (g)', 'B: filter before (g)', 'C: mix after (g)', 'D: filter after (g)', 'E: filler (g)', 'AIV sample (g)', 'AIV passing (g)', 'Sieve total (g)', ...sieves.map(s => `${s[1]} mm`)]);
      r.rows.forEach(m => out.push([m.name, ...Array(8 + sieves.length).fill('')]));
    } else if (r.type === 'soil') {
      const sieves = [...new Map(r.rows.flatMap(s => L.sieveList(s.sieves) || []).map(s => [s.key, s.mm]))].sort((a, b) => b[1] - a[1]);
      out.push(['Sample', 'Location', 'Admix', 'LL %', 'PL % (or NP)', 'OMC %', 'MDD (g/cc)', 'CBR %', 'Sieve total (g)', ...sieves.map(s => `${s[1]} mm`)]);
      r.rows.forEach(s => out.push([s.name, s.loc, s.admix, ...Array(6 + sieves.length).fill('')]));
    } else if (r.type === 'density') {
      out.push(['Point', 'Empty cutter (g)', 'Cutter + wet soil (g)', 'Volume (cc)', 'Moisture %', 'Lab density MDD (g/cc)']);
      r.rows.forEach((p, i) => out.push([p.loc || `Point ${i + 1}`, '', '', '', '', '']));
    }
    return out;
  }

  function isReferenceWorkbook(sheetNames, firstSheetRows) {
    if (sheetNames.some(n => REF_SHEET_NAMES.includes(n))) return true;
    const flat = firstSheetRows.slice(0, 4).flat().map(x => String(x || '')).join(' ');
    return /MASTER TEST RESULTS & LIMITS REFERENCE/i.test(flat);
  }

  // Deterministic parse of a 2D array from SheetJS (never uses AI, never invents values).
  function importRows(r, rows, sheetNames = []) {
    const clean = v => String(v ?? '').trim();
    const result = { filled: 0, skipped: [], notes: [], isReference: false, error: '' };
    if (isReferenceWorkbook(sheetNames, rows)) {
      result.isReference = true;
      result.error = 'That file is a standards/reference workbook, not a raw readings sheet. Use "Reference & Presets" to view limits or apply standard templates.';
      return result;
    }
    if (!rows.length) { result.error = 'That spreadsheet is empty.'; return result; }
    const tag = clean(rows[0][0]);
    const fileType = clean(rows[0][1]);
    if (tag !== TEMPLATE_TAG) {
      result.error = 'This Excel file does not match the template format. Download a blank template from this panel, or use "2. Readings" above to read an arbitrary Excel sheet with Gemini.';
      return result;
    }
    if (fileType && fileType !== r.type) {
      result.error = `This template is for "${L.TYPES[fileType] || fileType}", but the open report is "${L.TYPES[r.type]}". Switch to the matching report page first.`;
      return result;
    }

    const put = (obj, key, raw, label) => {
      const s = clean(raw);
      if (!s) return;
      const n = L.num(s);
      if (!L.ok(n)) { result.skipped.push(`${label}: "${s}" is not a valid number`); return; }
      obj[key] = s; result.filled++;
    };

    // Optional testing date
    const testRow = rows.find(x => /^date of testing/i.test(clean(x[0])));
    if (testRow && 'test' in r) {
      const rawDate = testRow[1];
      if (rawDate instanceof Date && !Number.isNaN(rawDate.getTime())) { r.test = L.fmtDate(rawDate); result.notes.push(`Testing date set to ${r.test}`); }
      else if (clean(rawDate)) {
        const d = L.parseDate(clean(rawDate));
        if (d) { r.test = L.fmtDate(d); result.notes.push(`Testing date set to ${r.test}`); }
        else result.skipped.push(`Date of testing: "${clean(rawDate)}" should be dd/mm/yyyy`);
      }
    }

    const findRow = pred => rows.findIndex(pred);
    const noteExtra = (headerIdx, count, label, cols) => {
      if (headerIdx < 0) return;
      const extra = rows.slice(headerIdx + 1 + count).filter(row => row && cols.some(c => clean(row[c]) !== '')).length;
      if (extra) result.notes.push(`${extra} extra ${label} row${extra > 1 ? 's were' : ' was'} not imported because this page only has ${count} slot${count > 1 ? 's' : ''}. Add more rows first, then import again.`);
    };
    if (r.type === 'cube') {
      const h = findRow(x => /^specimen$/i.test(clean(x[0])));
      if (h >= 0) r.loads.forEach((_, i) => {
        const row = rows[h + 1 + i]; if (!row) return;
        put(r.loads, i, row[1], `Cube ${i + 1} load`);
      });
      noteExtra(h, r.loads.length, 'cube', [1]);
    } else if (r.type === 'brick') {
      const h = findRow(x => /^specimen$/i.test(clean(x[0])));
      if (h >= 0) r.loads.forEach((_, i) => {
        const row = rows[h + 1 + i]; if (!row) return;
        put(r.dry, i, row[1], `Brick ${i + 1} dry wt`);
        put(r.wet, i, row[2], `Brick ${i + 1} wet wt`);
        put(r.loads, i, row[3], `Brick ${i + 1} load`);
      });
      noteExtra(h, r.loads.length, 'brick', [1, 2, 3]);
    } else if (r.type === 'core') {
      const h = findRow(x => /^specimen$/i.test(clean(x[0])));
      if (h >= 0) r.loads.forEach((_, i) => {
        const row = rows[h + 1 + i]; if (!row) return;
        put(r.h, i, row[1], `Core ${i + 1} height`);
        put(r.d, i, row[2], `Core ${i + 1} dia`);
        put(r.loads, i, row[3], `Core ${i + 1} load`);
      });
      noteExtra(h, r.loads.length, 'core', [1, 2, 3]);
    } else if (r.type === 'sand') {
      let curKey = null;
      for (const row of rows) {
        const k = clean(row[0]), v = row[1];
        const sec = /^SECTION:\s*(.+)$/i.exec(k);
        if (sec) {
          curKey = Object.keys(L.SAMPLES).find(sk => L.SAMPLES[sk].name.toLowerCase() === sec[1].trim().toLowerCase()) || null;
          continue;
        }
        if (!curKey) continue;
        const s = r.samples[curKey], before = result.filled;
        if (/^total dry weight/i.test(k)) put(s, 'total', v, `${L.SAMPLES[curKey].name} total`);
        else if (/^flakiness/i.test(k)) put(s, 'fe', v, `${L.SAMPLES[curKey].name} F&E`);
        else if (/^water absorption/i.test(k)) put(s, 'wa', v, `${L.SAMPLES[curKey].name} WA`);
        else if (/^silt content/i.test(k)) put(s, 'silt', v, `${L.SAMPLES[curKey].name} silt`);
        else if (curKey === 'm20' && /^aiv sample/i.test(k)) put(r, 'aivW', v, 'AIV sample');
        else if (curKey === 'm20' && /^aiv weight passing/i.test(k)) put(r, 'aivP', v, 'AIV passing');
        else {
          const idx = L.SAND_SIEVES.findIndex(sn => sn.toLowerCase() === k.toLowerCase());
          if (idx >= L.SAMPLES[curKey].from && idx <= L.SAMPLES[curKey].to) put(s.ret, idx, v, `${L.SAMPLES[curKey].name} ${L.SAND_SIEVES[idx]}`);
        }
        if (result.filled > before) s.on = true;
      }
    } else if (r.type === 'wmm' || r.type === 'wbm') {
      const list = r.type === 'wbm' ? (L.sieveList(r.sieves) || []) : null;
      for (const row of rows) {
        const k = clean(row[0]), v = row[1];
        if (!k) continue;
        if (/^total dry sample weight/i.test(k)) put(r, 'total', v, 'Total weight');
        else if (/^aiv sample/i.test(k)) put(r, 'aivW', v, 'AIV sample');
        else if (/^aiv weight passing/i.test(k)) put(r, 'aivP', v, 'AIV passing');
        else if (/^flakiness total/i.test(k)) put(r, 'flT', v, 'Flakiness total');
        else if (/^flakiness weight passing/i.test(k)) put(r, 'flP', v, 'Flakiness passing');
        else if (/^elongation total/i.test(k)) put(r, 'elT', v, 'Elongation total');
        else if (/^elongation weight retained/i.test(k)) put(r, 'elR', v, 'Elongation retained');
        else if (r.type === 'wmm') {
          const idx = L.WMM_SIEVES.findIndex(sn => sn.toLowerCase() === k.toLowerCase());
          if (idx >= 0) put(r.ret, idx, v, L.WMM_SIEVES[idx]);
        } else if (list) {
          const s = L.sieveList(k)?.[0];
          if (s && list.some(x => x.key === s.key)) put(r.ret, s.key, v, `${s.mm} mm`);
        }
      }
    } else if (r.type === 'bitumen') {
      const h = findRow(x => /^mix$/i.test(clean(x[0])));
      if (h >= 0) {
        const heads = rows[h].map(clean);
        r.rows.forEach((m, i) => {
          const row = rows[h + 1 + i]; if (!row) return;
          const lbl = m.name || `Mix ${i + 1}`;
          put(m, 'A', row[1], `${lbl} A`); put(m, 'B', row[2], `${lbl} B`); put(m, 'C', row[3], `${lbl} C`);
          put(m, 'D', row[4], `${lbl} D`); put(m, 'E', row[5], `${lbl} E`);
          put(m, 'aivW', row[6], `${lbl} AIV sample`); put(m, 'aivP', row[7], `${lbl} AIV passing`);
          put(m, 'total', row[8], `${lbl} sieve total`);
          const list = L.sieveList(m.sieves) || [];
          for (let c = 9; c < heads.length; c++) {
            const s = L.sieveList(heads[c])?.[0];
            if (s && list.some(x => x.key === s.key)) put(m.ret, s.key, row[c], `${lbl} ${s.mm} mm`);
          }
        });
        noteExtra(h, r.rows.length, 'mix', Array.from({ length: Math.max(0, heads.length - 1) }, (_, idx) => idx + 1));
      }
    } else if (r.type === 'soil') {
      const h = findRow(x => /^sample$/i.test(clean(x[0])));
      if (h >= 0) {
        const heads = rows[h].map(clean);
        r.rows.forEach((s, i) => {
          const row = rows[h + 1 + i]; if (!row) return;
          const lbl = s.name || `Sample ${i + 1}`;
          put(s, 'll', row[3], `${lbl} LL`);
          if (/^\s*n\.?\s*p\.?\s*$/i.test(clean(row[4]))) { s.pl = 'NP'; result.filled++; } else put(s, 'pl', row[4], `${lbl} PL`);
          put(s, 'omc', row[5], `${lbl} OMC`); put(s, 'mdd', row[6], `${lbl} MDD`); put(s, 'cbr', row[7], `${lbl} CBR`);
          put(s, 'total', row[8], `${lbl} sieve total`);
          const list = L.sieveList(s.sieves) || [];
          for (let c = 9; c < heads.length; c++) {
            const sv = L.sieveList(heads[c])?.[0];
            if (sv && list.some(x => x.key === sv.key)) put(s.ret, sv.key, row[c], `${lbl} ${sv.mm} mm`);
          }
        });
        noteExtra(h, r.rows.length, 'sample', Array.from({ length: Math.max(0, heads.length - 3) }, (_, idx) => idx + 3));
      }
    } else if (r.type === 'density') {
      const h = findRow(x => /^point$/i.test(clean(x[0])));
      if (h >= 0) r.rows.forEach((p, i) => {
        const row = rows[h + 1 + i]; if (!row) return;
        const lbl = p.loc || `Point ${i + 1}`;
        put(p, 'cutter', row[1], `${lbl} empty cutter`);
        put(p, 'wet', row[2], `${lbl} cutter + wet soil`);
        put(p, 'vol', row[3], `${lbl} volume`);
        put(p, 'w', row[4], `${lbl} moisture`);
        put(p, 'mdd', row[5], `${lbl} MDD`);
      });
      noteExtra(h, r.rows.length, 'point', [1, 2, 3, 4, 5]);
    }

    if (result.filled > 0) {
      r.fromPhoto = true;
      r.readingSource = 'excel';
      r.checked = false;
    }
    return result;
  }

  root.Standards = {
    SAND_ZONES, SAND_SIEVE_MM, METAL_GRADED, WMM_LIMITS, WBM_LIMITS, DLC_LIMITS, BINDER_LIMITS, cubeFck, assumedStdDev, targetMean28,
    presetsFor, evaluate, referenceFor, templateRows, importRows, isReferenceWorkbook,
  };
})(typeof window === 'undefined' ? globalThis : window);
