{
const $ = id => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const { SAMPLES, SAND_SIEVES, WMM_SIEVES, TYPES, MIXES, WBM } = Lab;
pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js';

const newJob = () => ({ id: Platform.jobs.newId(), created: Date.now(), reports: [] });
let job = newJob(), sel = 0, letterPages = [], busy = null;
const cur = () => job.reports[sel];

/* ---------- messages ---------- */
function say(text, bad = false, stop = false) {
  $('status').hidden = !text; $('status').className = bad ? 'bad' : '';
  $('status-text').textContent = text; $('b-stop').hidden = !stop;
}
const WHY = {
  login: 'This device was logged out. Log in above, then choose the file again.',
  no_key: 'The Gemini API key is not set on the server. Add GEMINI_API_KEY (see the README).',
  bad_key: 'Google did not accept the Gemini API key. Check GEMINI_API_KEY on the server.',
  bad_model: 'Google does not know the Gemini model that is set. Check GEMINI_MODEL on the server.',
  rate_limited: 'The Gemini limit is used up for now. Wait a little and try again, or fill the details in by hand.',
  refused: 'Gemini would not read this file. Fill the details in by hand.',
  invalid_json: 'The reading came back incomplete. Try again, with fewer pages at a time.',
  too_large: 'A page in that file is too large to send. Scan it again at a lower setting, or upload a photo of it.',
  too_many: 'That is more than 40 pages, too many to read at once. Upload a file with only the pages of this job.',
  upload: 'The pages could not be passed on to Gemini. Wait a minute and try again.',
  slow: 'Gemini took too long to answer. Try again, or upload fewer pages at a time.',
  busy: 'Every Gemini model is overloaded just now. Wait a few minutes and try again, or add a page by hand below.',
  offline: 'The server could not be reached. Check the internet connection and try again.',
};

/* ---------- files to pictures ---------- */
const toBlob = (c, q = 0.88) => new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error('picture')), 'image/jpeg', q));
const MAX = 40; // pages in one reading; lib/gemini.js has the same limit
async function canvases(file) {
  const out = [];
  if (/\.pdf$/i.test(file.name) || file.type === 'application/pdf') {
    const pdf = await pdfjsLib.getDocument({ data: await file.arrayBuffer(), isEvalSupported: false }).promise;
    if (pdf.numPages > MAX) { pdf.destroy(); throw { code: 'too_many' }; }
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i), one = page.getViewport({ scale: 1 });
      const vp = page.getViewport({ scale: 2200 / Math.max(one.width, one.height) });
      const c = el('canvas', { width: Math.round(vp.width), height: Math.round(vp.height) });
      await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
      out.push(c);
    }
    pdf.destroy();
  } else {
    const bmp = await createImageBitmap(file), k = Math.min(1, 2200 / Math.max(bmp.width, bmp.height));
    const c = el('canvas', { width: Math.round(bmp.width * k), height: Math.round(bmp.height * k) });
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height); bmp.close();
    out.push(c);
  }
  return out;
}
// A smaller picture quality saves time when there are many pages. Never lower the size in pixels: handwriting needs it.
async function forGemini(pages) {
  const images = await Promise.all(pages.map(p => toBlob(p)));
  return images.reduce((n, b) => n + b.size, 0) < 3.1e6 ? images : Promise.all(pages.map(p => toBlob(p, 0.7)));
}
function loadScript(src) { return new Promise((ok, no) => document.head.append(el('script', { src, onload: ok, onerror: () => no({ say: 'The Excel reader did not load. Check the internet connection and try again.' }) }))); }
async function sheetText(file) {
  if (!window.XLSX) await loadScript('vendor/xlsx.full.min.js');
  const wb = XLSX.read(await file.arrayBuffer());
  return wb.SheetNames.map(n => `# ${file.name} / ${n}\n` + XLSX.utils.sheet_to_csv(wb.Sheets[n], { blankrows: false })).join('\n\n');
}
async function gather(files) {
  const pages = []; let text = '';
  for (const f of files) {
    try {
      if (/\.(xlsx?|csv)$/i.test(f.name)) text += await sheetText(f) + '\n\n'; else pages.push(...await canvases(f));
    } catch (e) {
      throw e.say || e.code === 'too_many' ? e : { say: `"${f.name}" could not be opened. Use a PDF without a password, or a JPG or PNG.` };
    }
  }
  if (pages.length > MAX) throw { code: 'too_many' };
  if (text.length > 60000) throw { say: 'That Excel file is too long to read at once. Upload a copy with only the sheet for this job.' };
  return { pages, text };
}

/* ---------- asking Gemini ---------- */
async function ask(files, doing, work) {
  if (busy || !files.length) return;
  busy = new AbortController(); lock(true);
  try {
    say('Opening the file…', false, true);
    const got = await gather(files);
    if (got.pages.length && !work.seen) { work.seen = true; await work.shown(got.pages); }
    const images = await forGemini(got.pages);
    if (busy.signal.aborted) throw { code: 'cancelled' };
    const order = images.length ? `The ${images.length} image(s) are the pages in order.` : 'The readings are in the sheet contents at the end.';
    let from = Date.now(), sent = null;
    const tick = () => { const s = Math.round((Date.now() - from) / 1000); $('status-text').textContent = sent === null ? `${doing} ${s} seconds so far. It usually takes under a minute.` : `Sending the pages: ${sent} of ${images.length} sent.`; };
    const step = n => { if (n === null) from = Date.now(); sent = n; tick(); };
    say(doing, false, true); tick(); const clock = setInterval(tick, 5000);
    let reply; try { reply = await Platform.read(work.prompt(Lab.fmtDate(new Date()), order, got.text), images, busy.signal, step); } finally { clearInterval(clock); }
    const ans = reply.answer;
    work.done(Array.isArray(ans) ? ans : Array.isArray(ans?.reports) ? ans.reports : [ans]);
    if (reply.backup) say(`${$('status-text').textContent} The usual Gemini model was slow or busy, so ${reply.model} read this. Check it extra carefully.`);
  } catch (e) {
    if (e?.code === 'cancelled') say('Stopped.');
    else {
      if (e?.code === 'login') askLogin('This device was logged out. Your work here is kept. Log in to go on.');
      if (!e?.say && !e?.code) console.error(e); say(e?.say || WHY[e?.code] || 'Something went wrong while reading. Try again, or fill the details in by hand.', true);
    }
  } finally { busy = null; lock(false); }
}
function lock(on) { for (const id of ['f-letter', 'f-read', 'b-new']) $(id).disabled = on; }

const readLetter = files => {
  const target = job;
  return ask(files, 'Reading the letter…', {
    shown: async pages => { for (const p of pages) letterPages.push(URL.createObjectURL(await toBlob(p))); drawLetter(); },
    prompt: (today, order) => Prompts.letter(today, order),
    done: list => {
      const made = list.map(Lab.fromLetter).filter(Boolean);
      if (!made.length) throw { say: 'No cube, core, brick, sand, metal or WMM sample was found in that file. Add a page by hand below if it should be there.' };
      sel = target.reports.length; target.reports.push(...made); toggleJobs(false);
      changed(); render();
      say(`${made.length} report page${made.length > 1 ? 's' : ''} made from the letter. Check the details against it, then fill the yellow cells.`);
    },
  });
};
// What Gemini needs to know to put readings in the right row
const sieveText = o => (Lab.sieveList(o.sieves) || []).map(s => s.mm).join(', ');
function details(r) {
  if (r.marks) return 'marks ' + r.marks.join(', ');
  if (r.type === 'bitumen') return 'mixes in order: ' + r.rows.map(m => `${m.name.replace(/\s+/g, ' ')}${m.sieves ? ` (sieves ${sieveText(m)})` : ''}`).join('; ');
  if (r.type === 'soil') return 'samples in order: ' + r.rows.map(s => [s.name, s.loc, s.admix, s.sieves && `sieves ${sieveText(s)}`].filter(Boolean).join(', ')).join('; ');
  if (r.type === 'density') return 'points in order: ' + r.rows.map(p => p.loc || '?').join('; ');
  if (r.type === 'wbm') return `${r.kind}, sieves ${sieveText(r)}`;
  return r.loads ? r.loads.length + ' specimens' : '';
}
const readReadings = files => {
  if (!job.reports.length) return say('Upload the letter first, or add a page, so the readings have a report to go into.', true);
  const list = job.reports.slice();
  const brief = list.map((r, i) => `${i + 1}. ${r.type}: ${r.title}. ${r.type === 'core' ? r.ulb : r.subject} | ${r.location} | ${details(r)}${r.cast ? ' | cast ' + r.cast : ''}`).join('\n');
  return ask(files, 'Copying the readings…', {
    shown: async pages => { for (const p of pages) letterPages.push(URL.createObjectURL(await toBlob(p))); drawLetter(); },
    prompt: (today, order, text) => Prompts.readings(today, order, brief, text),
    done: ans => {
      let n = 0, first = -1;
      for (const a of ans) {
        const r = list[(parseInt(a?.report, 10) || 0) - 1]; if (!r) continue;
        const k = Lab.applyReadings(r, a); n += k; if (first < 0) first = job.reports.indexOf(r);
      }
      if (first >= 0) sel = first;
      changed(); render();
      say(n ? `${n} reading${n > 1 ? 's' : ''} copied. Compare each yellow cell with the register, then tick the box under them.` : 'No readings could be copied from that file. See the notes on the page, or type them in.', !n);
    },
  });
};

/* ---------- form ---------- */
const get = (o, path) => path.split('.').reduce((a, k) => a[k], o);
const set = (o, path, v) => { const p = path.split('.'), last = p.pop(); p.reduce((a, k) => a[k], o)[last] = v; };
function input(path, reading, label) {
  const e = el('input', { id: 'i-' + path.replaceAll('.', '-'), value: get(cur(), path) ?? '', className: reading ? 'r' : '' });
  if (reading && !/^(memo|date|test)$|\.pl$/.test(path)) e.inputMode = 'decimal';
  if (label) e.setAttribute('aria-label', label);
  e.dataset.p = path; return e;
}
const field = (label, path, reading) => el('label', { className: 'f' }, label, input(path, reading));
function area(label, path) { const t = el('textarea', { id: 'i-' + path, rows: 3, value: get(cur(), path) }); t.dataset.p = path; return el('label', { className: 'f' }, label, t); }
const grid = (n, ...k) => el('div', { className: 'g' + n }, ...k);
const out = key => { const td = el('td', { className: 'o' }); td.dataset.o = key; return td; };
function table(heads, rows) {
  return el('div', { className: 'scroll' }, el('table', {}, el('thead', {}, el('tr', {}, ...heads.map(h => el('th', { textContent: h })))), el('tbody', {}, ...rows.map(r => el('tr', {}, ...r)))));
}
const td = (...k) => el('td', {}, ...k);

function specimens(what, columns, results, extra) {
  const r = cur(), arrays = ['marks', 'loads', 'dry', 'wet', 'h', 'd'].filter(k => Array.isArray(r[k]));
  const rows = r.loads.map((_, i) => {
    const rm = el('button', { type: 'button', textContent: '×', title: 'Remove, if it was not tested' });
    rm.setAttribute('aria-label', `Remove ${what} ${i + 1}`);
    rm.onclick = () => { arrays.forEach(k => r[k].splice(i, 1)); r.checked = false; changed(); drawForm(); };
    return [...columns.map(([key, label, plain]) => td(input(`${key}.${i}`, !plain, `${what} ${i + 1} ${label}`))), ...results.map(([key]) => out(`${key}.${i}`)), td(rm)];
  });
  const add = el('button', { type: 'button', textContent: `Add a ${what}`, disabled: r.loads.length >= (r.type === 'brick' ? 10 : 6) });
  add.onclick = () => { const n = r.loads.length + 1; arrays.forEach(k => r[k].push(k === 'marks' ? (r.type === 'brick' ? 'A-' : 'C') + n : '')); r.checked = false; changed(); drawForm(); };
  const avg = el('b'); avg.dataset.o = 'avg';
  return [table([...columns.map(c => c[1]), ...results.map(c => c[1]), ''], rows), el('div', { className: 'foot' }, add, avg), ...(extra || [])];
}

function readingsPart(r) {
  if (r.type === 'cube') return [el('p', { className: 'hint', textContent: 'Machine load for each cube. Strength = load × 1000 ÷ 225.' }), ...specimens('cube', [['marks', 'Mark', true], ['loads', 'Load (tonnes)']], [['each', 'kg/cm²']])];
  if (r.type === 'brick') return [
    el('p', { className: 'hint', textContent: 'Weights in grams. Leave both blank if water absorption was not tested.' }),
    ...specimens('brick', [['marks', 'Mark', true], ['dry', 'Dry wt'], ['wet', 'Wet wt'], ['loads', 'Load (tonnes)']], [['wa', 'Water %'], ['each', 'kg/cm²']])];
  if (r.type === 'core') return [
    el('p', { className: 'hint', textContent: 'Height and diameter in mm, load in newtons (1 kN = 1000 N).' }),
    ...specimens('core', [['h', 'Height'], ['d', 'Dia'], ['loads', 'Load (N)']], [['final', 'N/mm²']])];
  if (r.type === 'wmm') return [
    field('Total dry sample weight (g)', 'total', true),
    table(['Sieve', 'Weight retained (g)', '% passing'], WMM_SIEVES.map((s, i) => [td(s), td(input(`ret.${i}`, true, `Retained on ${s}`)), out(`pass.${i}`)])),
    ...aivPart(),
    el('h3', { textContent: 'Flakiness and elongation' }),
    grid(2, field('Flakiness: total weight (g)', 'flT', true), field('Weight passing gauge (g)', 'flP', true), field('Elongation: total weight (g)', 'elT', true), field('Weight retained on gauge (g)', 'elR', true)),
    result('fe', 'Combined'),
  ];
  if (r.type === 'wbm') {
    const kind = el('select', { id: 'kind' }, ...Object.keys(WBM).map(k => el('option', { textContent: k, selected: k === r.kind })));
    kind.onchange = () => { if (r.sieves === WBM[r.kind]) r.sieves = WBM[kind.value]; r.kind = kind.value; r.checked = false; changed(); drawForm(); };
    return [el('label', { className: 'f' }, 'Material', kind), ...sievePart('', r, 'pass'), ...aivPart(),
      el('h3', { textContent: 'Flakiness and elongation, if tested' }),
      grid(2, field('Flakiness: total weight (g)', 'flT', true), field('Weight passing gauge (g)', 'flP', true), field('Elongation: total weight (g)', 'elT', true), field('Weight retained on gauge (g)', 'elR', true)), result('fe', 'Combined')];
  }
  if (r.type === 'bitumen') return rowsPart('mix', 6, () => Lab.mixRow('seal'), (m, i, at) => {
    const kind = el('select', { id: `mix-${i}` }, ...Object.entries(MIXES).map(([k, v]) => el('option', { value: k, textContent: v[0], selected: k === m.kind })));
    kind.onchange = () => { const was = MIXES[m.kind], now = MIXES[kind.value]; if (m.sieves === was[1]) m.sieves = now[1]; m.name = now[0]; m.kind = kind.value; r.checked = false; changed(); drawForm(); };
    return [grid(2, el('label', { className: 'f' }, 'Mix', kind), field('Name to print', at + 'name')),
      el('h3', { textContent: 'Bitumen content by extraction' }), el('p', { className: 'hint', textContent: 'Weights in grams. Bitumen % = (A − G) × 100 ÷ A, where G = C + E + (D − B).' }),
      grid(2, field('A: mix before extraction', at + 'A', true), field('B: filter paper before', at + 'B', true), field('C: mix after extraction', at + 'C', true), field('D: filter paper after', at + 'D', true), field('E: filler settled from extract', at + 'E', true)),
      result(`x.rows.${i}.bit`, 'Bitumen content', ' %'),
      el('h3', { textContent: 'Grading, if tested' }), ...sievePart(at, m, `rows.${i}.pass`),
      el('h3', { textContent: 'Impact value, if tested' }), grid(2, field('Sample weight (g)', at + 'aivW', true), field('Weight passing 2.36mm (g)', at + 'aivP', true)), result(`x.rows.${i}.aiv`, 'Impact value', ' %')];
  });
  if (r.type === 'soil') return rowsPart('sample', 10, () => { const last = r.rows.at(-1); return Lab.soilRow(last?.name); }, (s, i, at) => [
    grid(3, field('Type of sample', at + 'name'), field(i ? 'Location (blank = same as above)' : 'Location', at + 'loc'), field('Admix, e.g. 10% Sand Mix', at + 'admix')),
    el('p', { className: 'hint', textContent: 'Fill what was tested; "-" is printed for the rest. Plastic limit can be NP.' }),
    grid(3, field('Liquid limit %', at + 'll', true), field('Plastic limit %', at + 'pl', true), field('Optimum moisture %', at + 'omc', true), field('Max dry density (g/cc)', at + 'mdd', true), field('CBR soaked %', at + 'cbr', true)),
    result(`x.rows.${i}.pi`, 'Plasticity index'),
    el('h3', { textContent: 'Grading, if tested' }), ...sievePart(at, s, `rows.${i}.pass`)]);
  if (r.type === 'density') return [field('Material', 'material'), ...rowsPart('point', 5, () => Lab.point(), (p, i, at) => [
    field('Location, e.g. Km. 1/6', at + 'loc'),
    grid(2, field('Empty cutter (g)', at + 'cutter', true), field('Cutter + wet soil (g)', at + 'wet', true), field('Volume of cutter (cc)', at + 'vol', true), field('Moisture content %', at + 'w', true), field('Lab density, MDD (g/cc)', at + 'mdd', true)),
    grid(2, result(`x.rows.${i}.dry`, 'Dry density'), result(`x.rows.${i}.comp`, 'Compaction', ' %'))])];
  const parts = [];
  for (const k in SAMPLES) {
    const { name, from, to } = SAMPLES[k], s = r.samples[k], box = el('input', { type: 'checkbox', checked: s.on, id: 'on-' + k });
    box.onchange = () => { s.on = box.checked; changed(); drawForm(); };
    parts.push(el('label', { className: 'tick' }, box, name));
    if (!s.on) continue;
    parts.push(field('Total dry weight (g)', `samples.${k}.total`, true),
      table(['Sieve', 'Weight retained (g)', '% passing'], SAND_SIEVES.slice(from, to + 1).map((n, j) => [td(n), td(input(`samples.${k}.ret.${from + j}`, true, `${name} retained on ${n}`)), out(`${k}.${from + j}`)])));
    if (k === 'sand') parts.push(result('fm', 'Fineness modulus'));
    parts.push(el('p', { className: 'hint', textContent: 'If tested (otherwise leave blank and "-" is printed):' }),
      grid(3, field('Flakiness & elong. %', `samples.${k}.fe`, true), field('Water absorption %', `samples.${k}.wa`, true), field('Silt content %', `samples.${k}.silt`, true)));
    if (k === 'm20') parts.push(...aivPart());
  }
  return parts;
}
// Several mixes, samples or points on one report
function rowsPart(what, max, make, draw) {
  const r = cur(), redo = () => { r.checked = false; changed(); drawForm(); };
  const cards = r.rows.map((row, i) => {
    const rm = el('button', { type: 'button', textContent: `Remove this ${what}` }); twice(rm, 'Tap again to remove', () => { r.rows.splice(i, 1); redo(); });
    return el('div', { className: 'card' }, ...draw(row, i, `rows.${i}.`), ...(r.rows.length > 1 ? [el('div', { className: 'foot' }, rm)] : []));
  });
  const add = el('button', { type: 'button', textContent: `Add a ${what}`, disabled: r.rows.length >= max }); add.onclick = () => { r.rows.push(make()); redo(); };
  return [...cards, el('div', { className: 'foot' }, add)];
}
// Weights retained, for anything with its own sieve list
function sievePart(at, o, key) {
  const list = Lab.sieveList(o.sieves) || [], sizes = field('Sieves used, in mm', at + 'sieves');
  sizes.querySelector('input').onchange = () => { cur().checked = false; changed(); drawForm(); };
  return [sizes, ...(list.length ? [field('Total dry sample weight (g)', at + 'total', true),
    table(['Sieve', 'Weight retained (g)', '% passing'], list.map((s, i) => [td(s.mm + ' mm'), td(input(`${at}ret.${s.key}`, true, `Retained on ${s.mm} mm`)), out(`x.${key}.${i}`)]))] : [])];
}
const result = (key, label, unit = '') => { const b = el('b'); b.dataset.o = key; b.dataset.label = label; b.dataset.unit = unit; return el('div', { className: 'foot' }, b); };
const aivPart = () => [el('h3', { textContent: 'Impact value, if tested' }), grid(2, field('Sample weight (g)', 'aivW', true), field('Weight passing 2.36mm (g)', 'aivP', true)), result('aiv', 'Impact value')];

let suggestUndo = null;
const suggestOpts = { cubeTarget: 'mean', sandZone: 'Zone II', soilNP: false };
function drawForm() {
  const r = cur(), f = $('form'); f.replaceChildren(); if (!r) return;
  const at = document.activeElement?.id;
  if (r.unsure.length) {
    const done = el('button', { type: 'button', textContent: 'Checked, hide this' });
    done.onclick = () => { r.unsure = []; r.suggestNotes = []; changed(); drawForm(); };
    f.append(el('div', { className: 'unsure' }, el('b', { textContent: 'Check these against the paper' }), el('ul', {}, ...r.unsure.map(t => el('li', { textContent: t }))), done));
  }
  f.append(el('h2', { textContent: 'Readings' }));
  // Example readings inside the IS / MoRTH limits, only on a click and always left needing verification.
  const runSuggest = mode => {
    const snap = plain(r);
    const res = Suggest.readings(r, { ...suggestOpts, mode });
    if (!res.filled) return say(res.notes.join(' ') || (mode === 'blanks' ? 'No blank reading groups left to fill.' : 'No readings could be suggested for this page.'), true);
    suggestUndo = { id: r.id, snap };
    changed(); drawForm(); if (!$('ref-panel').hidden) drawRefPanel();
    const extra = res.notes.length ? ' ' + res.notes.join(' ') : '';
    say(`${res.filled} reading${res.filled > 1 ? 's' : ''} ${mode === 'blanks' ? 'filled into blank cells' : 'suggested'} from IS / MoRTH limits and marked for checking. Verify or replace them against the register, then tick the box.${extra}`);
  };
  const barItems = [];
  if (r.type === 'cube') {
    const selTarget = el('select', { ariaLabel: 'Cube strength target' },
      el('option', { value: 'mean', textContent: 'Target mean (fck + 1.65s)', selected: suggestOpts.cubeTarget === 'mean' }),
      el('option', { value: 'min', textContent: 'Just above min (fck)', selected: suggestOpts.cubeTarget === 'min' }));
    selTarget.onchange = () => { suggestOpts.cubeTarget = selTarget.value; };
    barItems.push(selTarget);
  } else if (r.type === 'sand') {
    const selZone = el('select', { ariaLabel: 'Sand grading zone' },
      ...['Zone II', 'Zone I', 'Zone III'].map(z => el('option', { value: z, textContent: z === 'Zone II' ? 'Zone II (RCC)' : z, selected: suggestOpts.sandZone === z })));
    selZone.onchange = () => { suggestOpts.sandZone = selZone.value; };
    barItems.push(selZone);
  } else if (r.type === 'soil') {
    const selPl = el('select', { ariaLabel: 'Soil plasticity' },
      el('option', { value: 'plastic', textContent: 'Plastic (LL / PL)', selected: !suggestOpts.soilNP }),
      el('option', { value: 'np', textContent: 'Non-plastic (NP)', selected: suggestOpts.soilNP }));
    selPl.onchange = () => { suggestOpts.soilNP = selPl.value === 'np'; };
    barItems.push(selPl);
  }
  const hasSome = Suggest.hasReadings(r);
  const sb = el('button', { type: 'button', className: 'btn alt', textContent: hasSome ? 'Suggest new readings' : 'Suggest readings (IS / MoRTH)' });
  if (hasSome) twice(sb, 'Tap again to replace all', () => runSuggest('replace'));
  else sb.onclick = () => runSuggest('replace');
  barItems.push(sb);
  if (hasSome) {
    const fb = el('button', { type: 'button', textContent: 'Fill blanks only' });
    fb.onclick = () => runSuggest('blanks');
    barItems.push(fb);
  }
  if (suggestUndo && suggestUndo.id === r.id) {
    const ub = el('button', { type: 'button', textContent: 'Undo last suggest' });
    ub.onclick = () => {
      Object.keys(r).forEach(k => delete r[k]);
      Object.assign(r, suggestUndo.snap);
      suggestUndo = null;
      changed(); drawForm(); if (!$('ref-panel').hidden) drawRefPanel();
      say('Restored the readings from before the last suggestion.');
    };
    barItems.push(ub);
  }
  f.append(el('div', { className: 'suggest-bar' }, ...barItems,
    el('p', { className: 'hint', textContent: 'Fills varied example readings inside IS / MoRTH limits for the selected grade, material or zone. Not measured values: verification is still required.' })));
  if ('test' in r) f.append(grid(2, field('Date of testing', 'test', true), field('Curing period', 'curing')));
  f.append(...readingsPart(r));
  if (r.fromPhoto) {
    const c = el('input', { type: 'checkbox', checked: r.checked, id: 'checked' });
    c.onchange = () => { r.checked = c.checked; changed(); update(); };
    const tickLabel = r.readingSource === 'suggested'
      ? 'I replaced or verified these suggested values against the register'
      : r.readingSource === 'excel'
        ? 'I compared these imported Excel readings with the register'
        : 'I compared these readings with the register';
    const badge = r.readingSource === 'suggested' ? [el('span', { className: 'badge warn', textContent: 'Suggested values' })] : [];
    f.append(el('div', { className: 'tick-wrap' }, el('label', { className: 'tick' }, c, tickLabel), ...badge));
  }
  f.append(el('h2', { textContent: 'Report details', style: 'margin-top:28px' }), grid(2, field('Memo No.', 'memo', true), field('Report date', 'date', true)));
  if (r.type === 'core') f.append(...contractorPart(r), area('Name of ULB, work, contractor and work order', 'ulb'), field('Name of work', 'work'), grid(2, field('Grade', 'grade'), field('Date of casting', 'cast')));
  else {
    f.append(...officePart(r), el('label', { className: 'f' }, 'To', input('to.0'), input('to.1', false, 'Address line 2'), input('to.2', false, 'Address line 3')), ...contractorPart(r), area('Subject', 'subject'), field('Reference', 'reference'));
    if (r.type === 'cube') f.append(grid(3, field('Location', 'location'), field('Grade / mix', 'grade'), field('Date of casting', 'cast')));
    else if (r.type === 'brick') f.append(grid(3, field('Location', 'location'), field('Trade mark', 'trade'), field('Bed face (cm²)', 'area')), el('p', { className: 'hint', textContent: 'Bed face is length × width: 171 for 19×9×9 cm, 253 for 23×11×7 cm.' }));
    else if (r.type !== 'density') f.append(area(r.type === 'soil' ? 'Location, if not given with the sample' : 'Location', 'location'));
  }
  f.append(field('Name of this page (not printed)', 'title'));
  const del = el('button', { type: 'button', textContent: 'Remove this page' });
  twice(del, 'Tap again to remove', () => { job.reports.splice(sel, 1); sel = Math.max(0, sel - 1); changed(); render(); });
  f.append(del);
  if (at) $(at)?.focus();
  update();
}
/* Names used on finished reports: pick one, or be told when a new one looks like a slip */
let saved = { offices: [], contractors: [] };
function picker(label, list, use) {
  if (!list.length) return [];
  const s = el('select', { ariaLabel: label }, el('option', { value: '', textContent: label }), ...list.slice(0, 200).map((t, i) => el('option', { value: i, textContent: t })));
  s.onchange = () => { if (s.value !== '') { use(+s.value); changed(); drawForm(); } };
  return [el('label', { className: 'f' }, s)];
}
function hint(now, meant, use) {
  if (!meant) return [];
  const b = el('button', { type: 'button', textContent: 'Use this' }); b.onclick = () => { use(); changed(); drawForm(); };
  return [el('div', { className: 'note' }, el('span', {}, 'Used before: ', el('mark', { textContent: meant }), `. Now: ${now}`), b)];
}
function officePart(r) {
  const list = saved.offices.map(o => o.filter(Boolean).join(', ')), now = r.to.map(t => t.trim()).filter(Boolean).join(', '), meant = Records.suggest(now, list);
  const use = i => { r.to = saved.offices[i].slice(); };
  return [...picker('Use a saved office…', list, use), ...hint(now, meant, () => use(list.indexOf(meant)))];
}
function contractorPart(r) {
  const now = Records.contractorOf(r), meant = Records.suggest(now, saved.contractors);
  return [...picker('Use a saved contractor…', saved.contractors, i => Records.setContractor(r, saved.contractors[i])), ...hint(now, meant, () => Records.setContractor(r, meant))];
}

/* Doubtful words: the box is outlined and the words are shown under it until ticked off or changed */
let drawnDoubts = '';
function markDoubts(r) {
  const list = Lab.openDoubts(r), now = r.id + JSON.stringify(list) + (letterPages.length > 0), f = $('form');
  if (now === drawnDoubts && f.querySelectorAll('.note.d').length === list.length) return;
  drawnDoubts = now;
  f.querySelectorAll('.note.d').forEach(n => n.remove()); f.querySelectorAll('.doubt').forEach(n => n.classList.remove('doubt'));
  for (const d of list.slice().reverse()) {
    const box = $('i-' + d.field.replaceAll('.', '-')); if (!box) continue;
    const show = el('button', { type: 'button', textContent: 'Show' }), done = el('button', { type: 'button', textContent: 'It is right' });
    show.onclick = () => {
      const i = box.value.indexOf(d.text); box.focus(); if (i >= 0) box.setSelectionRange(i, i + d.text.length);
      const page = $('letter').children[d.page - 1]; if (letterPages.length && page) { view(true); page.scrollIntoView({ block: 'nearest' }); }
    };
    done.onclick = () => { r.doubts = r.doubts.filter(x => x !== d); changed(); update(); };
    box.classList.add('doubt');
    box.closest('label').after(el('div', { className: 'note d' }, el('span', {}, 'Hard to read: ', el('mark', { textContent: d.text }), d.note ? `. ${d.note}` : '', d.page ? ` (page ${d.page})` : ''), show, done));
  }
}

// First press arms the button, second does it. Disarms after 4 seconds.
function twice(b, armed, act) {
  const was = b.textContent; let t;
  b.onclick = e => { e.stopPropagation(); if (t) { clearTimeout(t); t = null; return act(); } b.textContent = armed; t = setTimeout(() => { t = null; b.textContent = was; }, 4000); };
}

$('form').addEventListener('submit', e => e.preventDefault());
$('form').addEventListener('input', e => {
  const p = e.target.dataset.p; if (!p) return;
  set(cur(), p, e.target.value);
  if (e.target.classList.contains('r') && !/^(memo|date)$/.test(p) && cur().checked) { cur().checked = false; if ($('checked')) $('checked').checked = false; }
  changed(); update();
});
$('form').addEventListener('change', e => { // tidy dates to dd/mm/yyyy
  if (!/^(cast|test|date)$/.test(e.target.dataset.p || '')) return;
  const d = Lab.parseDate(e.target.value); if (!d) return;
  e.target.value = Lab.fmtDate(d); set(cur(), e.target.dataset.p, e.target.value); changed(); update();
});

/* ---------- results, checks, preview ---------- */
function short(c) { return c.ready ? 'Ready' : c.held ? 'On hold' : c.errors.length ? 'Needs correcting' : 'Needs ' + c.missing[0] + (c.missing.length > 1 ? ` +${c.missing.length - 1}` : ''); }
function drawTabs() {
  const box = $('tabs'), keep = box.contains(document.activeElement);
  box.replaceChildren(...job.reports.map((r, i) => {
    const c = Lab.check(r), b = el('button', { type: 'button' }, el('span', { textContent: r.title || TYPES[r.type] }), el('small', { textContent: `${TYPES[r.type]}: ${short(c)}`, className: c.ready ? 'good' : '' }));
    b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', i === sel);
    b.onclick = () => { sel = i; render(); };
    return b;
  }));
  if (keep) box.children[sel]?.focus();
}
function update() {
  const r = cur(); if (!r) return;
  const v = Lab.compute(r), c = Lab.check(r), f = x => x == null ? '' : x.toFixed(2);
  document.querySelectorAll('#form [data-o]').forEach(e => {
    const [k, i] = e.dataset.o.split('.');
    let t;
    if (k === 'x') { // any path into the results
      const x = e.dataset.o.slice(2).split('.').reduce((a, p) => a == null ? a : a[p], v);
      t = x == null ? '' : `${e.dataset.label ? e.dataset.label + ' ' : ''}${typeof x === 'number' ? f(x) : x}${e.dataset.unit || ''}`;
    } else if (k === 'avg') t = v.avg == null ? '' : `Average ${f(v.avg)}${v.remark ? ', ' + v.remark : ''}`;
    else if (k === 'final') t = f(v.rows[i].final);
    else if (k === 'fm') t = v.sand.fm == null ? '' : `${e.dataset.label} ${f(v.sand.fm)}`;
    else if (k === 'aiv' || k === 'fe') t = v[k] == null ? '' : `${e.dataset.label} ${f(v[k])} %`;
    else if (SAMPLES[k]) t = f(v[k].pass[i]);
    else t = f(v[k]?.[i]);
    e.textContent = t;
  });
  const list = (label, a, cls = '') => a.length ? [el('p', { className: cls }, el('b', { textContent: label + ' ' }), a.join('; ') + '.')] : [];
  $('checks').replaceChildren(...(c.ready ? [el('p', { className: 'good', textContent: 'Ready to download.' })] : []),
    ...list('On hold:', c.held ? [c.held + ', so this page cannot be issued'] : [], 'bad'), ...list('Correct:', c.errors, 'bad'), ...list('Still needed:', c.missing), ...list('Please check:', c.warn));
  const ready = job.reports.filter(x => Lab.check(x).ready).length;
  $('b-one').disabled = !c.ready; $('b-any').hidden = !c.canBlank; $('blanks').hidden = true;
  markDoubts(r);
  $('b-all').hidden = job.reports.length < 2; $('b-all').disabled = !ready; $('b-all').textContent = `Download all ready (${ready} of ${job.reports.length})`;
  drawCompliance(r, v);
  drawTabs(); preview();
}
function drawCompliance(r, v) {
  const box = $('compliance'), ev = Standards.evaluate(r, v);
  box.hidden = !ev.items.length;
  if (!ev.items.length) return box.replaceChildren();
  const label = { pass: 'Within limits', fail: 'Outside limit', warn: 'Check', info: 'Note' }[ev.status] || 'Reference';
  box.replaceChildren(
    el('div', { className: 'comp-head' }, el('span', { textContent: ev.zone ? `IS / MoRTH Check — ${ev.zone}` : 'IS / MoRTH Check (read-only)' }), el('span', { className: `badge ${ev.status}`, textContent: label })),
    el('ul', {}, ...ev.items.map(it => el('li', {},
      el('span', { className: `badge ${it.status}`, textContent: it.status }),
      el('b', { textContent: it.label }),
      el('span', { textContent: `${it.value} (limit: ${it.limit})` }),
      ...(it.note ? [el('small', { textContent: it.note })] : []),
    ))),
  );
}
function toggleRef(on) {
  $('ref-panel').hidden = !on; $('b-ref').setAttribute('aria-expanded', on);
  if (on) drawRefPanel();
}
function drawRefPanel() {
  const r = cur(), panel = $('ref-panel');
  if (!r || panel.hidden) return;
  const presets = Standards.presetsFor(r.type), ref = Standards.referenceFor(r.type);
  const close = el('button', { type: 'button', textContent: 'Close' });
  close.onclick = () => toggleRef(false);
  const presetBtns = presets.map(p => {
    const b = el('button', { type: 'button', textContent: p.label, title: p.note });
    b.onclick = () => {
      p.apply(r); r.checked = false; changed(); drawForm(); drawRefPanel();
      say(`Applied preset "${p.label}" (template fields only; readings untouched).`);
    };
    return b;
  });
  const tplOut = el('button', { type: 'button', textContent: 'Download blank Excel template' });
  tplOut.onclick = async () => {
    try { if (!window.XLSX) await loadScript('vendor/xlsx.full.min.js'); } catch (e) { return say(e.say, true); }
    const rows = Standards.templateRows(r), sheet = XLSX.utils.aoa_to_sheet(rows), book = XLSX.utils.book_new();
    const widths = rows.reduce((w, row) => { row.forEach((c, i) => { w[i] = Math.max(w[i] || 14, Math.min(48, String(c ?? '').length + 3)); }); return w; }, []);
    sheet['!cols'] = widths.map(wch => ({ wch }));
    XLSX.utils.book_append_sheet(book, sheet, 'Lab Readings');
    const name = `${slug(r.title || TYPES[r.type])}_template.xlsx`;
    Platform.saveFile(new Blob([XLSX.write(book, { type: 'array', bookType: 'xlsx' })]), name);
    say(`${name} downloaded. Fill real register numbers only, then import it back here.`);
  };
  const tplFile = el('input', { type: 'file', accept: '.xlsx,.xls,.csv' });
  tplFile.onchange = async e => {
    const f = e.target.files?.[0]; e.target.value = ''; if (!f) return;
    try {
      if (!window.XLSX) await loadScript('vendor/xlsx.full.min.js');
      const wb = XLSX.read(await f.arrayBuffer(), { cellDates: true });
      const first = wb.Sheets[wb.SheetNames[0]];
      const rows = first ? XLSX.utils.sheet_to_json(first, { header: 1, defval: '' }) : [];
      const res = Standards.importRows(r, rows, wb.SheetNames);
      if (res.error) return say(res.error, true);
      if (res.filled || res.notes.length) { changed(); drawForm(); }
      const parts = [res.filled ? `${res.filled} reading${res.filled > 1 ? 's' : ''} imported from "${f.name}" (no AI used). Tick the box under the yellow cells after checking against the register.` : 'No readings found in that template.'];
      if (res.notes.length) parts.push(res.notes.join('; '));
      if (res.skipped.length) parts.push(`Skipped ${res.skipped.length}: ${res.skipped.slice(0, 4).join('; ')}${res.skipped.length > 4 ? '…' : ''}`);
      say(parts.join(' '), !res.filled);
    } catch (err) {
      console.error(err); say(`"${f.name}" could not be read as an Excel spreadsheet.`, true);
    }
  };
  const tplIn = el('label', { className: 'btn alt' }, 'Import Excel template', tplFile);

  const tables = ref.tables.map(t => el('div', { className: 'scroll' }, el('table', { className: 'ref-table' },
    el('thead', {}, el('tr', {}, ...t.heads.map(h => el('th', { textContent: h })))),
    el('tbody', {}, ...t.rows.map(row => el('tr', {}, ...row.map(c => el('td', { textContent: c }))))),
  )));
  panel.replaceChildren(
    el('div', { className: 'ref-head' }, el('h2', { textContent: `${TYPES[r.type]} — Reference & Presets` }), close),
    el('h3', { textContent: 'Standard presets (template fields only)' }),
    el('p', { className: 'hint', textContent: 'Sets standard grades, curing periods, brick areas, sample toggles, mix names or sieve lists. Never fills measured readings.' }),
    el('div', { className: 'preset-grid' }, ...presetBtns),
    el('h3', { textContent: 'Direct Excel template (real register data, no AI)' }),
    el('div', { className: 'tpl-bar' }, tplOut, tplIn, el('p', { className: 'hint', textContent: 'Imported readings require checking against the register before download.' })),
    el('h3', { textContent: ref.title }),
    el('p', { className: 'hint', textContent: 'Read-only IS / MoRTH / IRC limits and historical observed ranges from PWD_Lab_Tests_Master_Reference.xlsx.' }),
    ...tables,
    ...(ref.notes.length ? [el('ul', { className: 'ref-notes' }, ...ref.notes.map(n => el('li', { textContent: n })))] : []),
  );
}
let pTimer, pRun = 0;
function preview() {
  clearTimeout(pTimer);
  pTimer = setTimeout(async () => {
    const run = ++pRun, r = cur(); if (!r) return;
    try {
      const pdf = await pdfjsLib.getDocument({ data: ReportPdf.build(jspdf.jsPDF, [r]).output('arraybuffer'), isEvalSupported: false }).promise;
      const page = await pdf.getPage(1), vp = page.getViewport({ scale: 2 });
      const c = el('canvas', { width: vp.width, height: vp.height });
      await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
      if (run === pRun) { const t = $('canvas'); t.width = c.width; t.height = c.height; t.getContext('2d').drawImage(c, 0, 0); }
      pdf.destroy();
    } catch (e) { console.error(e); if (run === pRun) $('checks').append(el('p', { className: 'bad', textContent: 'The preview could not be drawn. Reload the page; your saved job will still be there.' })); }
  }, 200);
}
function drawLetter() {
  $('letter').replaceChildren(...(letterPages.length ? letterPages.map((src, i) => el('img', { src, alt: `Uploaded page ${i + 1}` })) : [el('p', { textContent: 'The uploaded pages show here while this tab is open. They are not stored with the job.' })]));
}
function view(letter) {
  $('letter').hidden = !letter; $('sheet').hidden = letter;
  $('v-letter').setAttribute('aria-pressed', letter); $('v-report').setAttribute('aria-pressed', !letter);
}
$('v-letter').onclick = () => view(true); $('v-report').onclick = () => view(false);
function render() { $('work').hidden = !job.reports.length; if (job.reports.length) { sel = Math.min(sel, job.reports.length - 1); drawForm(); if (!$('ref-panel').hidden) drawRefPanel(); } }

/* ---------- download ---------- */
const slug = s => s.normalize('NFKD').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 70) || 'Lab';
function save(reports, name, withBlanks = false) {
  const may = r => { const c = Lab.check(r); return c.ready || (withBlanks && c.canBlank); };
  reports = reports.filter(may); if (!reports.length) return;
  Platform.saveFile(ReportPdf.build(jspdf.jsPDF, reports).output('blob'), name + '.pdf');
  say(`${name}.pdf downloaded, ${reports.length} page${reports.length > 1 ? 's' : ''}.`);
}
$('b-one').onclick = () => save([cur()], slug(cur().title));
$('b-all').onclick = () => save(job.reports, slug(job.reports[0].title) + '_reports');
// Download with empty places: show what is empty first, then print those places blank
$('b-any').onclick = () => {
  const r = cur(), box = $('blanks'), c = Lab.check(r); if (!c.canBlank) return;
  const whole = job.reports.filter(x => { const k = Lab.check(x); return k.ready || k.canBlank; });
  const go = (label, list, name) => {
    const b = el('button', { type: 'button', className: 'btn', textContent: label });
    b.onclick = () => { for (const x of list) if (!Lab.check(x).ready) x.blankOk = true; save(list, name, true); changed(); box.hidden = true; };
    return b;
  };
  const no = el('button', { type: 'button', textContent: 'Cancel' }); no.onclick = () => { box.hidden = true; $('b-any').focus(); };
  const show = x => el('li', {}, ...(whole.length > 1 ? [el('b', { textContent: `${x.title || TYPES[x.type]}: ` })] : []), Lab.check(x).blanks.join('; '));
  const others = whole.filter(x => x !== r && !Lab.check(x).ready);
  box.replaceChildren(el('p', {}, el('b', { textContent: 'These will be empty on the PDF:' })), el('ul', {}, show(r), ...others.map(show)),
    el('p', { textContent: 'Results that need a missing reading stay empty too.' }),
    el('div', { className: 'bar' }, go('Download this page', [r], slug(r.title)), ...(whole.length > 1 ? [go(`Download all ${whole.length} pages`, whole, slug(job.reports[0].title) + '_reports')] : []), no));
  box.hidden = false; box.querySelector('button').focus();
};

/* ---------- saved jobs ---------- */
let timer, jobs = [];
const plain = o => JSON.parse(JSON.stringify(o));
function changed() { clearTimeout(timer); const target = job; timer = setTimeout(() => store(target), 500); }
function store(target) {
  if (!target.reports.length && !jobs.some(j => j.id === target.id)) return;
  const { id, ...body } = plain(target), old = jobs.find(j => j.id === id);
  if (old && JSON.stringify(old.reports) === JSON.stringify(body.reports)) return; // nothing new, so do not spend a write
  body.updated = Date.now();
  try { Platform.jobs.put(id, body); } catch (e) { console.error(e); say('This job could not be kept in the browser. Download the PDF before closing the page.', true); }
  listJobs();
}
function listJobs() {
  try { jobs = Platform.jobs.all().sort((a, b) => (b.updated || 0) - (a.updated || 0)); } catch (e) { console.error(e); jobs = []; }
  saved = Records.names(jobs); drawJobs();
}
const flush = () => { clearTimeout(timer); store(job); };
function open(j) {
  if (busy) return say('Wait for the reading to finish, or press Stop.', false, true);
  flush(); Platform.jobs.sync(); job = j; sel = 0; letterPages.forEach(URL.revokeObjectURL); letterPages = []; drawLetter(); view(false); say(''); render(); toggleJobs(false);
}
function found() { // jobs with a matching page, and those pages
  const q = $('q').value, type = $('q-type').value;
  return jobs.map(j => ({ j, hits: (j.reports || []).filter(r => Records.matches(r, q, type)) })).filter(x => x.hits.length || (!q.trim() && !type));
}
const SHOW = 100;
function drawJobs() {
  const list = found(), all = list.length === jobs.length;
  $('jobs-note').textContent = !jobs.length ? 'No saved jobs yet. A job is saved by itself as soon as it has a page.'
    : !list.length ? 'Nothing found. Try fewer words, or part of the name.'
    : `${all ? jobs.length : `${list.length} of ${jobs.length}`} job${jobs.length > 1 ? 's' : ''}${list.length > SHOW ? `, the latest ${SHOW} shown. Search to narrow them down` : ''}.${Platform.jobs.isOnline() ? '' : ' Kept in this browser on this computer only.'}`;
  $('b-register').disabled = !list.some(x => x.hits.length);
  $('job-list').replaceChildren(...list.slice(0, SHOW).map(({ j, hits }) => {
    const rs = j.reports || [], ready = rs.filter(r => Lab.check(r).ready).length, first = hits[0] || rs[0];
    const b = el('button', { type: 'button', className: 'open' }, rs.map(r => r.title).join(', ').slice(0, 120) || 'Empty job',
      el('small', { textContent: first ? [first.type === 'core' ? first.ulb : first.to.filter(Boolean).join(', '), Records.contractorOf(first), first.reference].filter(Boolean).join(' | ').slice(0, 200) : '' }),
      el('small', { textContent: `${ready} of ${rs.length} ready, last changed ${Lab.fmtDate(new Date(j.updated || 0))}` }));
    b.onclick = () => { const at = Math.max(0, rs.indexOf(hits[0])); open(plain(j)); if (at && job.id === j.id) { sel = at; render(); } };
    const d = el('button', { type: 'button', textContent: 'Delete' });
    twice(d, 'Tap again to delete', () => {
      if (j.id === job.id) { clearTimeout(timer); job = newJob(); sel = 0; render(); }
      Platform.jobs.remove(j.id); listJobs();
    });
    return el('li', {}, b, d);
  }));
}
function toggleJobs(on) { $('jobs').hidden = !on; $('b-jobs').setAttribute('aria-expanded', on); }
$('b-jobs').onclick = () => toggleJobs($('jobs').hidden);
$('b-new').onclick = () => open(newJob());
$('q').oninput = $('q-type').onchange = drawJobs;
for (const t in TYPES) $('q-type').append(el('option', { value: t, textContent: TYPES[t] }));
$('b-register').onclick = async () => {
  flush();
  try { if (!window.XLSX) await loadScript('vendor/xlsx.full.min.js'); } catch (e) { return say(e.say, true); }
  const rows = Records.register(found().flatMap(x => x.hits)), sheet = XLSX.utils.aoa_to_sheet(rows), book = XLSX.utils.book_new();
  sheet['!cols'] = Records.WIDTHS.map(wch => ({ wch })); sheet['!autofilter'] = { ref: sheet['!ref'] };
  XLSX.utils.book_append_sheet(book, sheet, 'Register');
  const name = `Lab_register_${Lab.fmtDate(new Date()).replaceAll('/', '-')}.xlsx`;
  Platform.saveFile(new Blob([XLSX.write(book, { type: 'array', bookType: 'xlsx' })]), name);
  say(`${name} downloaded, ${rows.length - 1} report${rows.length > 2 ? 's' : ''}.`);
};

/* ---------- login and online saving ---------- */
Platform.jobs.onState((state, moved = []) => {
  $('saved').textContent = { saving: 'Saving…', saved: 'Saved online', waiting: 'Not saved online yet', failed: 'Not saved online yet, will try again', login: 'Not saved online: log in' }[state];
  if (state === 'login') askLogin('This device was logged out. Your work here is kept. Log in to save it online.');
  for (const [from, to] of moved) {
    if (job.id === from) job.id = to;
    say('This job was also changed on another device, so both copies are kept. Compare them in Saved jobs and delete the wrong one.', true);
  }
  if (state === 'saved' || moved.length) listJobs();
});
function askLogin(why = '') { $('login').hidden = false; $('login-say').textContent = why; $('login-in').focus(); }
$('login-form').onsubmit = async e => {
  e.preventDefault(); const b = e.target.querySelector('button'); b.disabled = true; $('login-say').textContent = '';
  try { await Platform.login($('login-in').value); $('login-in').value = ''; $('login').hidden = true; await begin(); }
  catch (x) { $('login-say').textContent = { wrong_password: 'That is not the password. It is the APP_PASSWORD set in Vercel.', too_many: 'Too many wrong tries. Wait 15 minutes.', offline: WHY.offline }[x?.code] || 'Login did not work. Try again.'; }
  b.disabled = false;
};
twice($('b-out'), 'Tap again to log out', async () => {
  flush();
  try { await Platform.logout(); location.reload(); }
  catch (e) { say(e.code === 'unsaved' ? 'Some work is not saved online yet, so you are still logged in. Check the internet and try again.' : WHY.offline, true); }
});
// Take in what other devices saved. The open job is swapped only if nothing here is waiting to be saved.
let fetched = 0;
async function refresh() {
  const changedIds = await Platform.jobs.load(); fetched = Date.now(); listJobs();
  const j = jobs.find(x => x.id === job.id);
  if (j && changedIds.includes(job.id) && job.reports.length) { job = plain(j); render(); }
}
let begun = false;
async function begin() {
  const s = await Platform.session();
  if (s.needed && !s.ok) return askLogin();
  document.querySelector('nav').hidden = document.querySelector('main').hidden = false; $('b-out').hidden = !s.needed;
  $('jobs-note').textContent = 'Loading saved jobs…';
  if (!begun) { begun = true; await Platform.jobs.start(); } else await Platform.jobs.sync();
  try { await refresh(); if (Platform.jobs.isOnline() && !$('saved').textContent) $('saved').textContent = 'Saved online'; }
  catch (e) { console.error(e); listJobs(); if (e?.code !== 'login') say('Saved jobs could not be loaded. You can still work; reload the page to try again.', true); }
  if (jobs.length && !job.reports.length) toggleJobs(true);
}

/* ---------- start ---------- */
for (const t in TYPES) {
  const b = el('button', { type: 'button', textContent: TYPES[t] });
  b.onclick = () => { job.reports.push(Lab.blank(t)); sel = job.reports.length - 1; toggleJobs(false); changed(); render(); };
  $('blank-btns').append(b);
}
for (const [drop, inp, go] of [['d-letter', 'f-letter', readLetter], ['d-read', 'f-read', readReadings]]) {
  $(inp).onchange = e => { const f = [...e.target.files]; e.target.value = ''; go(f); };
  const d = $(drop); let depth = 0;
  d.ondragenter = () => { depth++; d.classList.add('over'); }; d.ondragleave = () => { if (--depth <= 0) { depth = 0; d.classList.remove('over'); } };
  d.ondragover = e => e.preventDefault();
  d.ondrop = e => { e.preventDefault(); depth = 0; d.classList.remove('over'); go([...e.dataTransfer.files]); };
}
addEventListener('dragover', e => e.preventDefault()); addEventListener('drop', e => e.preventDefault());
$('b-stop').onclick = () => busy?.abort();
$('b-ref').onclick = () => toggleRef($('ref-panel').hidden);
drawLetter();

const leave = () => { flush(); Platform.jobs.sync(true); };
addEventListener('pagehide', leave);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) leave();
  else if (begun && Platform.jobs.isOnline() && !busy && Date.now() - fetched > 300000) Platform.jobs.sync().then(refresh).catch(() => {});
});
addEventListener('storage', () => { if (begun && !Platform.jobs.isOnline()) Platform.jobs.load().then(listJobs); }); // another tab saved a job

begin().catch(() => { askLogin(WHY.offline); });
}
