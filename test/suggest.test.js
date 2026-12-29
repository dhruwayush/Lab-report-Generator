const test = require('node:test'), assert = require('node:assert');
require('../public/calc.js');
require('../public/standards.js');
require('../public/suggest.js');
require('../public/records.js');
const L = globalThis.Lab, S = globalThis.Standards, G = globalThis.Suggest, R = globalThis.Records;
const today = new Date(2026, 11, 27);

// Simple deterministic PRNG (mulberry32) so tests stay repeatable across many seeds.
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// A page with every non-reading detail filled, so only the verification tick should be left after suggesting.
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
  assert.ok(c.missing.some(x => /tick/i.test(x)), `${label}: verification tick must still be needed`);
  r.checked = true;
  c = L.check(r, today);
  assert.equal(c.ready, true, `${label}: ${c.missing} ${c.errors}`);
  const ev = S.evaluate(r);
  const bad = ev.items.filter(x => x.status === 'fail' || x.status === 'warn');
  assert.equal(bad.length, 0, `${label}: ${JSON.stringify(bad)}`);
  assert.ok(ev.items.some(x => x.status === 'pass'), `${label}: expected at least one passing compliance item`);
}

test('suggested readings satisfy built-in checks and IS / MoRTH limits across 50 seeds for every report type', () => {
  for (let seed = 1; seed <= 50; seed++) {
    const rand = rng(seed);
    for (const type of Object.keys(L.TYPES)) {
      const r = complete(type);
      const res = G.readings(r, { rand });
      assert.ok(res.filled > 0, `${type} seed=${seed}: expected readings`);
      assert.equal(r.fromPhoto, true, type);
      assert.equal(r.readingSource, 'suggested', type);
      assert.equal(r.checked, false, type);
      assert.ok(r.unsure.includes(G.NOTE), type);
      assert.equal(L.check(r, today).ready, false, `${type}: not ready before the tick`);
      assertClean(r, `${type} seed=${seed}`);
    }
  }
});

test('repeated suggestions produce varied values rather than identical constants', () => {
  const seen = new Set();
  for (let seed = 1; seed <= 10; seed++) {
    const r = complete('wmm');
    G.readings(r, { rand: rng(seed) });
    seen.add(r.ret.join(',') + '|' + r.aivP + '|' + r.flP);
  }
  assert.ok(seen.size >= 8, `expected varied WMM sets, got ${seen.size} unique`);
});

test('cube target mean strength follows IS 456 Table 8 and displays consistent rounding', () => {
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
  const m15 = complete('cube'); m15.grade = 'M-15';
  const item15 = S.evaluate(m15).items.find(x => /Target mean strength/.test(x.label));
  assert.equal(item15.value, '211.96 kg/cm²');
  assert.match(item15.limit, /20\.78 N\/mm²/);
});

test('cube suggestions honor grades, curing ages (3/7/14/28d), and target mode', () => {
  const rand = rng(42);
  for (const grade of ['M-10', 'M-15', 'M-20', 'M-25', 'M-30', 'M-40', 'M-60', '1:1.5:3', '1:2:4']) {
    const r = complete('cube');
    r.grade = grade;
    G.readings(r, { rand });
    const fck = S.cubeFck(grade);
    const expected = L.r2(S.targetMean28(fck) * 10.2);
    const v = L.compute(r);
    assert.ok(Math.abs(v.avg - expected) <= 1.5, `${grade}: avg ${v.avg} vs target mean ${expected}`);
    assertClean(r, `cube ${grade}`);
  }
  const d28 = complete('cube'); G.readings(d28, { rand: rng(7) });
  const d14 = complete('cube'); d14.curing = 'After 14 Days'; G.readings(d14, { rand: rng(7) });
  const d7 = complete('cube'); d7.curing = 'After 7 Days'; G.readings(d7, { rand: rng(7) });
  const d3 = complete('cube'); d3.curing = 'After 3 Days'; G.readings(d3, { rand: rng(7) });
  const v28 = L.compute(d28).avg;
  assert.ok(Math.abs(L.compute(d14).avg - L.r2(v28 * 0.90)) <= 2, '14-day ≈ 90%');
  assert.ok(Math.abs(L.compute(d7).avg - L.r2(v28 * 0.65)) <= 2, '7-day ≈ 65%');
  assert.ok(Math.abs(L.compute(d3).avg - L.r2(v28 * 0.40)) <= 2, '3-day ≈ 40%');

  const minCube = complete('cube');
  G.readings(minCube, { rand: rng(12), cubeTarget: 'min' });
  const vmin = L.compute(minCube).avg;
  assert.ok(vmin >= 204 && vmin < 230, `min target avg ${vmin}`);
  assertClean(minCube, 'cube min target');
});

test('stale suggestion notes are cleared when re-running after fixing an unrecognised grade', () => {
  const odd = complete('cube'); odd.grade = 'design mix';
  G.readings(odd, { rand: rng(1) });
  assert.ok(odd.unsure.some(n => /M-20/.test(n)));
  odd.grade = 'M-30';
  G.readings(odd, { rand: rng(2) });
  assert.ok(!odd.unsure.some(n => /M-20/.test(n)), `stale note remained: ${odd.unsure}`);
});

test('core suggestions support nominal mix ratios like 1:1.5:3 and varied diameters', () => {
  for (const grade of ['M 20', 'M 25', 'M 30', 'M 40', '1:1.5:3']) {
    const r = complete('core');
    r.grade = grade;
    G.readings(r, { rand: rng(99) });
    const v = L.compute(r);
    assert.ok(v.rows.every(o => o.n >= 1 && o.n <= 2), grade);
    assertClean(r, `core ${grade}`);
  }
  const diams = new Set();
  for (let s = 1; s <= 15; s++) {
    const r = complete('core'); G.readings(r, { rand: rng(s) }); diams.add(r.d[0]);
    assertClean(r, `core diam seed=${s}`);
  }
  assert.ok(diams.has('92') && diams.has('100'), `expected both 92 and 100 mm cores, got ${[...diams]}`);
});

test('brick suggestions scale mass with area and warn on paver blocks', () => {
  const small = complete('brick'); small.area = '5';
  G.readings(small, { rand: rng(3) });
  assert.ok(small.dry.every(d => +d >= 100), 'small area dry mass guarded');

  const paver = complete('brick'); paver.subject = 'Interlocking Paver Block Test';
  const res = G.readings(paver, { rand: rng(3) });
  assert.ok(res.notes.some(n => /IS 15658/.test(n)));

  for (const area of ['171', '253']) {
    const r = complete('brick'); r.area = area;
    G.readings(r, { rand: rng(5) });
    assertClean(r, `brick ${area}`);
  }
});

test('sand supports Zone I, II, III and uses realistic sample weights only for active samples', () => {
  for (const zone of ['Zone I', 'Zone II', 'Zone III']) {
    for (let s = 1; s <= 10; s++) {
      const r = complete('sand');
      r.samples.m40.on = false; r.samples.m20.on = false;
      G.readings(r, { rand: rng(s), sandZone: zone });
      assert.equal(r.samples.sand.total, '1000');
      assert.deepEqual(r.samples.m40.ret, L.blank('sand').samples.m40.ret);
      const ev = S.evaluate(r);
      assert.equal(ev.zone, zone, `${zone} seed=${s}`);
      assert.equal(ev.items.filter(x => x.status === 'fail' || x.status === 'warn').length, 0, JSON.stringify(ev.items));
    }
  }
  const all = complete('sand'); G.readings(all, { rand: rng(4) });
  assert.equal(all.samples.m40.total, '5000');
  assert.equal(all.samples.m20.total, '2000');
  assertClean(all, 'sand + m40 + m20');
});

test('WMM, WBM G-I/II/III and GSB suggestions meet real MoRTH bands', () => {
  const wmm = complete('wmm'); G.readings(wmm, { rand: rng(11) });
  assert.equal(wmm.total, '5000');
  assertClean(wmm, 'wmm');
  for (const kind of ['WBM G-I', 'WBM G-II', 'WBM G-III', 'GSB']) {
    const r = complete('wbm'); r.kind = kind; r.sieves = L.WBM[kind];
    const res = G.readings(r, { rand: rng(11) });
    assert.ok(!res.notes.some(n => /no grading band/i.test(n)), `${kind} should now have a built-in band`);
    assertClean(r, kind);
  }
  const custom = complete('wbm'); custom.kind = 'Custom'; custom.sieves = '63, 45, 22.4, 11.2, 4.75, 0.6, 0.075';
  G.readings(custom, { rand: rng(11) });
  assert.ok(custom.unsure.some(x => /no grading band/i.test(x)));
});

test('bitumen suggestions vary tare weights and keep binder & DLC fines inside limits', () => {
  for (const kind of Object.keys(L.MIXES)) {
    const r = complete('bitumen'); r.rows = [L.mixRow(kind)];
    G.readings(r, { rand: rng(21) });
    const b = L.compute(r).rows[0].bit;
    assert.ok(b > 0 && b <= 12, `${kind}: binder ${b}`);
    assertClean(r, `bitumen ${kind}`);
  }
  const dlc = complete('bitumen'); dlc.rows = [L.mixRow('dlc')];
  G.readings(dlc, { rand: rng(21) });
  const v = L.compute(dlc).rows[0], at = mm => v.pass[v.sieves.findIndex(s => s.mm === mm)];
  assert.ok(at(0.3) >= 7 && at(0.3) <= 17);
  assert.ok(at(0.075) >= 0 && at(0.075) <= 10);
});

test('soil warns on cohesive names, supports NP mode, and density normalizes GSB/WMM', () => {
  const clay = complete('soil'); clay.rows = [L.soilRow('Black Cotton Soil')];
  const cres = G.readings(clay, { rand: rng(5) });
  assert.ok(cres.notes.some(n => /plastic|cohesive/i.test(n)));
  assertClean(clay, 'soil clay');

  const np = complete('soil');
  G.readings(np, { rand: rng(5), soilNP: true });
  assert.equal(np.rows[0].pl, 'NP');
  assertClean(np, 'soil NP');

  for (const material of ['GSB', 'G.S.B.', 'WMM', 'W.M.M.', 'Subgrade', 'Earthen Shoulder', 'Moorum']) {
    const r = complete('density'); r.material = material;
    const res = G.readings(r, { rand: rng(8) });
    assert.ok(!res.notes.some(n => /assumed/i.test(n)), `${material} should match normalized DENS lookup`);
    assertClean(r, `density ${material}`);
  }
});

test('onlyBlanks mode preserves existing readings and register marks suggested status', () => {
  const cube = complete('cube');
  cube.loads = ['58.5', '', ''];
  const res = G.readings(cube, { rand: rng(1), mode: 'blanks' });
  assert.equal(res.filled, 2);
  assert.equal(cube.loads[0], '58.5');
  assert.ok(cube.loads[1] !== '' && cube.loads[2] !== '');

  // Register status explicitly notes when readings came from suggestions
  cube.checked = true;
  const reg = R.register([cube], today);
  assert.equal(reg[1][13], 'Ready (suggested)');
  // Search finds specimen marks and soil admix
  assert.equal(R.matches(cube, 'C2', 'cube'), true);
});
