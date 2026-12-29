const test = require('node:test'), assert = require('node:assert');
require('../public/calc.js');
require('../public/standards.js');
require('../public/suggest.js');
const L = globalThis.Lab, S = globalThis.Standards, G = globalThis.Suggest;
const today = new Date(2026, 11, 27);

// A page with every non-reading detail filled, so only the register tick should be left after suggesting.
function complete(type) {
  const r = Object.assign(L.blank(type), { to: ['CMO', 'Office', 'District'], subject: 'S', reference: 'R', memo: '1', date: '12/12/2026' });
  if (type === 'cube') Object.assign(r, { cast: '13/11/2026', test: '11/12/2026' });
  if (type === 'core') Object.assign(r, { ulb: 'ULB, work', cast: '13/11/2026', test: '11/12/2026' });
  if (type === 'density') r.rows[0].loc = 'Km 1/2';
  return r;
}
function assertClean(r, label) {
  let c = L.check(r, today);
  assert.deepEqual(c.errors, [], `${label}: ${c.errors}`);
  assert.deepEqual(c.missing.filter(x => !/tick/i.test(x)), [], `${label}: ${c.missing}`);
  assert.ok(c.missing.some(x => /tick/i.test(x)), `${label}: register tick must still be needed`);
  r.checked = true;
  c = L.check(r, today);
  assert.equal(c.ready, true, `${label}: ${c.missing} ${c.errors}`);
  const ev = S.evaluate(r);
  const bad = ev.items.filter(x => x.status === 'fail' || x.status === 'warn');
  assert.equal(bad.length, 0, `${label}: ${JSON.stringify(bad)}`);
  assert.ok(ev.items.some(x => x.status === 'pass'), `${label}: expected at least one passing compliance item`);
}

test('suggested readings satisfy the built-in checks and IS / MoRTH limits for every report type', () => {
  for (const type of Object.keys(L.TYPES)) {
    const r = complete(type);
    const res = G.readings(r);
    assert.ok(res.filled > 0, `${type}: expected some readings to be suggested`);
    assert.equal(r.fromPhoto, true, type);
    assert.equal(r.checked, false, type);
    assert.ok(r.unsure.includes(G.NOTE), type);
    assert.equal(L.check(r, today).ready, false, `${type}: not ready before the tick`);
    assertClean(r, type);
  }
});

test('cube target mean strength follows IS 456 Table 8 (fck + 1.65 s)', () => {
  const cases = [
    ['M-10', 3.5, 15.78], ['M-15', 3.5, 20.78], ['M-20', 4, 26.6], ['M-25', 4, 31.6],
    ['M-30', 5, 38.25], ['M-40', 5, 48.25], ['M-55', 5, 63.25], ['M-60', 5, 68.25], ['M-65', 6, 74.9],
    ['1:1.5:3', 4, 26.6], ['1:2:4', 3.5, 20.78], ['1:3:6', 3.5, 15.78],
  ];
  for (const [grade, s, mean] of cases) {
    const fck = S.cubeFck(grade);
    assert.equal(S.assumedStdDev(fck), s, grade);
    assert.equal(S.targetMean28(fck), mean, grade);
  }
  assert.equal(S.assumedStdDev(null), null);
  // The compliance panel shows the target mean for the grade, even before readings are entered.
  const r = complete('cube');
  const item = S.evaluate(r).items.find(x => /Target mean strength/.test(x.label));
  assert.ok(item, 'expected a target mean strength note');
  assert.equal(item.status, 'info');
  assert.equal(item.value, '271.32 kg/cm²');
  assert.match(item.limit, /26\.60 N\/mm²/);
});

test('cube suggestions average the mix-design target mean strength and follow the grade', () => {
  for (const grade of ['M-10', 'M-15', 'M-20', 'M-25', 'M-30', 'M-40', 'M-60', '1:1.5:3', '1:2:4']) {
    const r = complete('cube');
    r.grade = grade;
    G.readings(r);
    const fck = S.cubeFck(grade);
    const expected = L.r2(S.targetMean28(fck) * 10.2);
    const v = L.compute(r);
    assert.ok(Math.abs(v.avg - expected) <= 1, `${grade}: avg ${v.avg} vs target mean ${expected}`);
    assert.ok(v.avg >= L.r2(fck * 10.2), `${grade}: avg ${v.avg} below characteristic minimum ${L.r2(fck * 10.2)}`);
    assertClean(r, `cube ${grade}`);
  }
  // Six cubes on one page still average the target mean and stay within ±15%.
  const six = complete('cube');
  for (const k of ['loads', 'marks']) { six[k].push('', '', ''); }
  G.readings(six);
  const v6 = L.compute(six);
  assert.ok(Math.abs(v6.avg - 271.32) <= 1, `6-cube avg ${v6.avg}`);
  assert.ok(v6.each.every(x => Math.abs(x - v6.avg) <= 0.15 * v6.avg));
  six.checked = true;
  assert.equal(L.check(six, today).ready, true, `${L.check(six, today).missing} ${L.check(six, today).errors}`);

  const d28 = complete('cube'); G.readings(d28);
  const d7 = complete('cube'); d7.curing = 'After 7 Days'; G.readings(d7);
  const v28 = L.compute(d28).avg, v7 = L.compute(d7).avg;
  assert.ok(Math.abs(v7 - L.r2(v28 * 0.65)) <= 1.5, `7-day ${v7} should be about 65% of 28-day target mean ${v28}`);
  d7.checked = true;
  assert.equal(L.check(d7, today).ready, true, `${L.check(d7, today).missing}`);
  const ev7 = S.evaluate(d7);
  assert.equal(ev7.items.filter(x => x.status === 'fail' || x.status === 'warn').length, 0);
  assert.ok(ev7.items.some(x => /7-day average/.test(x.label) && x.status === 'info'));

  // A grade that is not recognised falls back to M-20 and says so; it aims at the M-20 target mean.
  const odd = complete('cube'); odd.grade = 'design mix'; const res = G.readings(odd);
  assert.ok(res.notes.some(n => /M-20/.test(n)));
  const vOdd = L.compute(odd);
  assert.ok(Math.abs(vOdd.avg - 271.32) <= 1, `fallback avg ${vOdd.avg}`);
  assert.ok(vOdd.each.every(x => Math.abs(x - vOdd.avg) <= 0.15 * vOdd.avg));
  odd.checked = true;
  assert.equal(L.check(odd, today).ready, true, `${L.check(odd, today).missing}`);
});

test('core suggestions use valid h/d and pass for each grade', () => {
  for (const grade of ['M 20', 'M 25', 'M 30', 'M 40']) {
    const r = complete('core');
    r.grade = grade;
    G.readings(r);
    const v = L.compute(r);
    assert.ok(v.rows.every(o => o.n >= 1 && o.n <= 2), grade);
    assertClean(r, `core ${grade}`);
  }
});

test('brick suggestions follow the bed face area', () => {
  for (const area of ['171', '253']) {
    const r = complete('brick');
    r.area = area;
    G.readings(r);
    const v = L.compute(r);
    assert.ok(v.each.every(x => x >= 35.7), area);
    assert.ok(v.wa.every(x => x <= 20), area);
    assertClean(r, `brick ${area}`);
    // 6 bricks, as a letter may ask for
    r.loads.push('', ''); r.dry.push('', ''); r.wet.push('', ''); r.marks.push('A-6', 'A-7');
    G.readings(r);
    assert.ok(r.loads.every(x => x !== ''), 'all 7 bricks suggested');
    r.checked = false;
    assertClean(r, `brick ${area} x7`);
  }
});

test('sand and metal are suggested only for the samples switched on', () => {
  // Sand + metal only where the samples are switched on.
  const r = complete('sand');
  r.samples.m40.on = false; r.samples.m20.on = false;
  G.readings(r);
  assert.equal(r.samples.sand.total, '1000');
  assert.deepEqual(r.samples.sand.ret, ['', '', '', '0', '50', '75', '150', '255', '280', '140']);
  assert.deepEqual(r.samples.m40.ret, L.blank('sand').samples.m40.ret);
  assert.equal(r.samples.m20.ret.every(x => x === ''), true);
  assertClean(r, 'sand only');

  // No sample on: nothing to suggest, and the page is left untouched.
  const none = complete('sand');
  for (const k in none.samples) none.samples[k].on = false;
  const res = G.readings(none);
  assert.equal(res.filled, 0);
  assert.equal(none.fromPhoto, false);
  assert.ok(res.notes.length > 0);
});

test('WMM, WBM grades and GSB suggestions meet the built-in sieving bands', () => {
  const wmm = complete('wmm'); G.readings(wmm);
  assertClean(wmm, 'wmm');
  for (const kind of ['WBM G-I', 'WBM G-II', 'WBM G-III', 'GSB']) {
    const r = complete('wbm');
    r.kind = kind; r.sieves = L.WBM[kind];
    G.readings(r);
    assert.equal(r.total, '1000');
    assert.equal(L.check(r, today).errors.length, 0, `${kind} errors`);
    assertClean(r, kind);
  }
  // Custom sieve sizes still produce non-negative weights adding up to 1000 or less.
  const custom = complete('wbm');
  custom.kind = 'Custom'; custom.sieves = '63, 45, 22.4, 11.2, 4.75, 0.6, 0.075';
  G.readings(custom);
  const sum = Object.values(custom.ret).map(Number).reduce((a, b) => a + b, 0);
  assert.ok(Object.values(custom.ret).every(v => Number(v) >= 0) && sum <= 1000 && sum > 0, `custom sum ${sum}`);
  assert.ok(custom.unsure.some(x => /no grading band/i.test(x)));
});

test('bitumen suggestions meet each binder minimum and the DLC fines band', () => {
  for (const kind of Object.keys(L.MIXES)) {
    const r = complete('bitumen');
    r.rows = [L.mixRow(kind)];
    G.readings(r);
    const m = r.rows[0], b = L.compute(r).rows[0].bit;
    assert.ok(b > 0 && b <= 12, `${kind}: binder ${b}`);
    const rule = S.BINDER_LIMITS.find(x => x.match.test(m.name) && !(x.exclude && x.exclude.test(m.name)));
    if (rule) assert.ok(b >= rule.min, `${kind}: binder ${b} below ${rule.min}`);
    r.checked = false;
    assertClean(r, `bitumen ${kind}`);
  }
  // Several mixes on one page, including the labelled rules (BM, SDBC, BC) and DLC.
  const multi = complete('bitumen');
  multi.rows = ['bm', 'sdbc', 'bc', 'dlc', 'ogpc'].map(k => L.mixRow(k));
  G.readings(multi);
  const v = L.compute(multi).rows;
  assert.equal(v[0].bit, 3.5);  // BM >= 3.3
  assert.equal(v[1].bit, 5);    // SDBC >= 4.5
  assert.equal(v[2].bit, 6);    // BC G-II >= 5.4
  assert.equal(v[3].bit, 3.1);  // DLC
  const dlc = v[3], at = mm => dlc.pass[dlc.sieves.findIndex(s => s.mm === mm)];
  assert.ok(at(0.3) >= 7 && at(0.3) <= 17, `DLC 300um ${at(0.3)}`);
  assert.ok(at(0.075) >= 0 && at(0.075) <= 10, `DLC 75um ${at(0.075)}`);
  multi.checked = true;
  const c = L.check(multi, today);
  assert.equal(c.ready, true, `${c.missing} ${c.errors}`);
  const ev = S.evaluate(multi);
  assert.equal(ev.items.filter(x => x.status === 'fail' || x.status === 'warn').length, 0, JSON.stringify(ev.items.filter(x => x.status !== 'pass')));
  // A mix with no sieves keeps its grading blank even if it had weights left from another kind.
  multi.rows.push({ ...L.mixRow('seal'), total: '1000', ret: { '13_2': '50' } });
  G.readings(multi);
  assert.equal(multi.rows.at(-1).total, '');
  assert.deepEqual(multi.rows.at(-1).ret, {});
});

test('soil and field density suggestions meet MoRTH limits for each material', () => {
  const soil = complete('soil');
  soil.rows = [
    { ...L.soilRow('Moorum') },
    { ...L.soilRow('Moorum'), admix: '15% Sand Mix', sieves: '4.75, 2.36, 1.18, 0.6, 0.3, 0.15, 0.075' },
  ];
  G.readings(soil);
  for (const s of soil.rows) {
    assert.ok(L.num(s.ll) <= 25 && L.num(s.ll) - L.num(s.pl) <= 6, JSON.stringify(s));
  }
  assert.equal(soil.rows[1].total, '1000');
  assert.ok(Object.keys(soil.rows[1].ret).length === 7);
  soil.checked = true;
  assert.equal(L.check(soil, today).ready, true, `${L.check(soil, today).missing} ${L.check(soil, today).errors}`);

  for (const material of ['G.S.B.', 'W.M.M.', 'Subgrade / Soil', 'Earthen Shoulder', 'Granular sub-base']) {
    const r = complete('density');
    r.material = material;
    r.rows.push(L.point('Km 2/3'));
    G.readings(r);
    for (const p of r.rows) {
      assert.equal(p.cutter, '2000');
      assert.ok(L.num(p.wet) > 2000);
    }
    r.checked = false;
    assertClean(r, `density ${material}`);
  }
  const odd = complete('density');
  odd.material = 'Quarry dust';
  const res = G.readings(odd);
  assert.ok(res.notes.some(n => /Quarry dust/.test(n)));
  odd.checked = false;
  assertClean(odd, 'density fallback');
});

test('replacing readings needs a second tap: hasReadings detects existing values', () => {
  for (const type of Object.keys(L.TYPES)) {
    const r = complete(type);
    assert.equal(G.hasReadings(r), false, `${type}: blank page has no readings`);
    G.readings(r);
    assert.equal(G.hasReadings(r), true, `${type}: after suggesting`);
  }
  const cube = complete('cube');
  cube.loads[0] = '50';
  assert.equal(G.hasReadings(cube), true);
  cube.loads[0] = '';
  assert.equal(G.hasReadings(cube), false);
  // Unknown type gets a clear note, not a crash.
  assert.deepEqual(G.readings({ type: 'unknown' }).filled, 0);
});
