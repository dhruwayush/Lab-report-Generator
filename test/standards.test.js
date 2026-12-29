const test = require('node:test'), assert = require('node:assert');
require('../public/calc.js');
require('../public/standards.js');
const L = globalThis.Lab, S = globalThis.Standards;

test('presets never fill measured readings for any report type', () => {
  for (const type of Object.keys(L.TYPES)) {
    const presets = S.presetsFor(type);
    assert.ok(presets.length > 0, `expected presets for ${type}`);
    for (const p of presets) {
      const r = L.blank(type);
      p.apply(r);
      if (r.loads) assert.ok(r.loads.every(v => v === ''), `${type}:${p.id} must not fill loads`);
      if (r.dry) assert.ok(r.dry.every(v => v === ''), `${type}:${p.id} must not fill dry wt`);
      if (r.wet) assert.ok(r.wet.every(v => v === ''), `${type}:${p.id} must not fill wet wt`);
      if (r.h) assert.ok(r.h.every(v => v === ''), `${type}:${p.id} must not fill core h`);
      if (r.d) assert.ok(r.d.every(v => v === ''), `${type}:${p.id} must not fill core d`);
      if ('total' in r) assert.equal(r.total, '', `${type}:${p.id} must not fill total`);
      if (type === 'bitumen') assert.ok(r.rows.every(m => ['A', 'B', 'C', 'D', 'E', 'total'].every(k => m[k] === '')), `${type}:${p.id} must not fill extraction weights`);
      if (type === 'soil') assert.ok(r.rows.every(s => ['ll', 'pl', 'omc', 'mdd', 'cbr', 'total'].every(k => s[k] === '')), `${type}:${p.id} must not fill soil readings`);
      if (type === 'density') assert.ok(r.rows.every(pt => ['cutter', 'wet', 'vol', 'w', 'mdd'].every(k => pt[k] === '')), `${type}:${p.id} must not fill density readings`);
      if (type === 'sand') assert.ok(Object.values(r.samples).every(s => s.total === '' && s.ret.every(v => v === '')), `${type}:${p.id} must not fill sand readings`);
    }
  }
});

test('bitumen presets include LBM, OGPS and M.S.S. Type-B Pot-Holes from master reference', () => {
  const r = L.blank('bitumen');
  assert.ok(L.MIXES.lbm && L.MIXES.ogps);
  const ph = S.presetsFor('bitumen').find(p => p.id === 'mix-mss-ph');
  assert.ok(ph);
  ph.apply(r);
  assert.equal(r.rows[0].name, 'M.S.S. Type-B Pot-Holes');
  assert.equal(r.rows[0].A, '');
});

test('brick compliance checks WA <= 20% and strength >= 35.7 kg/cm2', () => {
  const pass = Object.assign(L.blank('brick'), { dry: ['2800', '2800', '2800', '2800', '2800'], wet: ['3160', '3160', '3160', '3160', '3160'], loads: ['7.0', '7.1', '7.2', '7.0', '7.1'] });
  assert.equal(S.evaluate(pass).status, 'pass');
  const fail = Object.assign(L.blank('brick'), { dry: ['2800', '2800', '2800', '2800', '2800'], wet: ['3500', '3500', '3500', '3500', '3500'], loads: ['5.0', '5.0', '5.0', '5.0', '5.0'] });
  assert.equal(S.evaluate(fail).status, 'fail');
});

test('cube compliance checks grade strength and flags M-10 on CC Road', () => {
  const m20 = Object.assign(L.blank('cube'), { grade: 'M-20', curing: 'After 28 Days', loads: ['58', '59', '60'] });
  assert.equal(S.evaluate(m20).status, 'pass');
  const m10Road = Object.assign(L.blank('cube'), { grade: 'M-10', subject: 'Test Result of CC Road', curing: 'After 28 Days', loads: ['30', '31', '30'] });
  assert.equal(S.evaluate(m10Road).status, 'warn');
  const m20Low = Object.assign(L.blank('cube'), { grade: 'M-20', curing: 'After 28 Days', loads: ['40', '40', '40'] });
  assert.equal(S.evaluate(m20Low).status, 'fail');
});

test('core compliance flags invalid h/d < 1.0 and checks M-30 thresholds', () => {
  const badHd = Object.assign(L.blank('core'), { grade: 'M 30', h: ['120', '145', '150'], d: ['170', '92', '92'], loads: ['150000', '160000', '160000'] });
  const ev = S.evaluate(badHd);
  assert.equal(ev.status, 'fail');
  assert.ok(ev.items.some(it => /h\/d ratio/i.test(it.label) && it.status === 'fail'));
  const good = Object.assign(L.blank('core'), { grade: 'M 30', h: ['145', '148', '150'], d: ['92', '92', '92'], loads: ['155000', '160000', '162000'] });
  assert.equal(S.evaluate(good).status, 'pass');
});

test('sand grading classifies Zone II and warns on Zone IV', () => {
  const r = L.blank('sand');
  r.samples.m40.on = false; r.samples.m20.on = false;
  r.samples.sand.total = '1000';
  // % passing: 100, 96, 88, 70, 48 (Zone II: 35-59), 16, 3
  r.samples.sand.ret = ['', '', '', '0', '40', '80', '180', '220', '320', '130'];
  const ev2 = S.evaluate(r);
  assert.equal(ev2.zone, 'Zone II');
  assert.equal(ev2.status, 'pass');
  // 600um passing = 88% -> Zone IV (80-100)
  r.samples.sand.ret = ['', '', '', '0', '10', '20', '30', '60', '530', '250'];
  const ev4 = S.evaluate(r);
  assert.equal(ev4.zone, 'Zone IV');
  assert.equal(ev4.status, 'warn');
});

test('WMM, WBM, Bitumen, Soil and Field Density limits match master reference', () => {
  const wmm = Object.assign(L.blank('wmm'), { total: '1000', ret: ['0', '30', '270', '200', '180', '100', '100', '90'] });
  assert.equal(S.evaluate(wmm).status, 'pass');
  wmm.ret[6] = '200'; // 600um drops to 2% (< 8%)
  assert.equal(S.evaluate(wmm).status, 'fail');

  const bmFail = Object.assign(L.blank('bitumen'), { rows: [Object.assign(L.mixRow('bm'), { A: '500', B: '4', C: '475', D: '8.6', E: '4' })] });
  assert.equal(S.evaluate(bmFail).status, 'fail'); // 3.28% < 3.3%

  const soilFail = Object.assign(L.blank('soil'), { rows: [Object.assign(L.soilRow('Moorum'), { ll: '25', pl: '15' })] });
  assert.equal(S.evaluate(soilFail).status, 'fail'); // PI = 10 > 6
  const soilPass = Object.assign(L.blank('soil'), { rows: [Object.assign(L.soilRow('Moorum'), { ll: '19', pl: '14' })] });
  assert.equal(S.evaluate(soilPass).status, 'pass'); // PI = 5 <= 6

  const densFail = Object.assign(L.blank('density'), { rows: [{ loc: 'Km 1/2', cutter: '899.2', wet: '2798.7', vol: '991', w: '9', mdd: '1.83' }] });
  assert.equal(S.evaluate(densFail).status, 'fail'); // 96.17% < 98%
});

test('reference workbook is rejected by template importer', () => {
  const r = L.blank('cube');
  const res = S.importRows(r, [['P.W.D. DIVISIONAL RESEARCH LABORATORY — MASTER TEST RESULTS & LIMITS REFERENCE']], ['Master Summary', 'Sieve Grading Limits']);
  assert.equal(res.isReference, true);
  assert.equal(res.filled, 0);
  assert.ok(res.error.length > 0);
  assert.deepEqual(r.loads, ['', '', '']);
});

test('Excel template round-trip imports real readings and requires verification tick', () => {
  const cube = L.blank('cube');
  const rows = S.templateRows(cube);
  rows[2][1] = '15/12/2026';
  rows[5][1] = '58.5';
  rows[6][1] = 'bad-text';
  rows[7][1] = '60.2';
  rows.push(['C4', '61.0']);
  const res = S.importRows(cube, rows, ['Lab Readings']);
  assert.equal(res.filled, 2);
  assert.equal(res.skipped.length, 1);
  assert.ok(res.notes.some(n => /1 extra cube row/i.test(n)));
  assert.deepEqual(cube.loads, ['58.5', '', '60.2']);
  assert.equal(cube.test, '15/12/2026');
  assert.equal(cube.fromPhoto, true);
  assert.equal(cube.readingSource, 'excel');
  assert.equal(cube.checked, false);

  const soil = L.blank('soil');
  const srows = S.templateRows(soil);
  const sh = srows.findIndex(x => x[0] === 'Sample');
  srows[sh + 1][3] = '21';
  srows[sh + 1][4] = 'NP';
  const sres = S.importRows(soil, srows, ['Lab Readings']);
  assert.equal(sres.filled, 2);
  assert.equal(soil.rows[0].ll, '21');
  assert.equal(soil.rows[0].pl, 'NP');
  assert.equal(soil.fromPhoto, true);
  assert.equal(soil.checked, false);

  const dens = L.blank('density');
  const drows = S.templateRows(dens);
  const dh = drows.findIndex(x => x[0] === 'Point');
  drows[dh + 1][1] = '900'; drows[dh + 1][2] = '2800'; drows[dh + 1][3] = '990'; drows[dh + 1][4] = '9'; drows[dh + 1][5] = '1.78';
  const dres = S.importRows(dens, drows, ['Lab Readings']);
  assert.equal(dres.filled, 5);
  assert.equal(dens.rows[0].cutter, '900');
  assert.equal(dens.rows[0].mdd, '1.78');

  const wmm = L.blank('wmm');
  const wrows = S.templateRows(wmm);
  const wt = wrows.findIndex(x => x[0] === 'Total dry sample weight (g)');
  wrows[wt][1] = '2000';
  wrows[wt + 1][1] = '0';
  const wres = S.importRows(wmm, wrows, ['Lab Readings']);
  assert.equal(wres.filled, 2);
  assert.equal(wmm.total, '2000');
  assert.equal(wmm.ret[0], '0');
});

test('reference tables exist for every report type', () => {
  for (const type of Object.keys(L.TYPES)) {
    const ref = S.referenceFor(type);
    assert.ok(ref.title && ref.tables.length > 0, `expected reference table for ${type}`);
  }
});
