{
const $ = id => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const { SAMPLES, SAND_SIEVES, WMM_SIEVES, TYPES } = Lab;
pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js';

const newJob = () => ({ id: 'j' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), created: Date.now(), reports: [] });
let job = newJob(), sel = 0, letterPages = [], busy = null;
const cur = () => job.reports[sel];

/* ---------- messages ---------- */
function say(text, bad = false, stop = false) {
  $('status').hidden = !text; $('status').className = bad ? 'bad' : '';
  $('status-text').textContent = text; $('b-stop').hidden = !stop;
}
const WHY = {
  password: 'Type the app password below to read this file. It is the APP_PASSWORD set in Vercel.',
  wrong_password: 'That password does not match. Type the APP_PASSWORD set in Vercel. If you changed it there, redeploy first.',
  no_password: 'This site has no APP_PASSWORD set, so reading is switched off. Add it in the hosting settings (see the README).',
  no_key: 'The Gemini API key is not set on the server. Add GEMINI_API_KEY (see the README).',
  bad_key: 'Google did not accept the Gemini API key. Check GEMINI_API_KEY on the server.',
  bad_model: 'Google does not know the Gemini model that is set. Check GEMINI_MODEL on the server.',
  rate_limited: 'The Gemini limit is used up for now. Wait a little and try again, or fill the details in by hand.',
  refused: 'Gemini would not read this file. Fill the details in by hand.',
  invalid_json: 'The reading came back incomplete. Try again, with fewer pages at a time.',
  too_large: 'Those pages are too large to send together. Upload fewer at a time.',
  slow: 'Gemini took too long to answer. Try again, or upload fewer pages at a time.',
  busy: 'Every Gemini model is overloaded just now. Wait a few minutes and try again, or add a page by hand below.',
  offline: 'The server could not be reached. Check the internet connection and try again.',
};

/* ---------- files to pictures ---------- */
const toBlob = (c, q = 0.88) => new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error('picture')), 'image/jpeg', q));
async function canvases(file) {
  const out = [];
  if (/\.pdf$/i.test(file.name) || file.type === 'application/pdf') {
    const pdf = await pdfjsLib.getDocument({ data: await file.arrayBuffer(), isEvalSupported: false }).promise;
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
// Hosting limits one request to about 4.5 MB, so lower the picture quality before giving up. Never lower the size: handwriting needs it.
async function forGemini(pages) {
  for (const q of [0.88, 0.7, 0.5]) {
    const images = await Promise.all(pages.map(p => toBlob(p, q)));
    if (images.reduce((n, b) => n + b.size, 0) < 3.1e6) return images;
  }
  throw { code: 'too_large' };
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
      throw e.say ? e : { say: `"${f.name}" could not be opened. Use a PDF without a password, or a JPG or PNG.` };
    }
  }
  if (text.length > 60000) throw { say: 'That Excel file is too long to read at once. Upload a copy with only the sheet for this job.' };
  return { pages, text };
}

/* ---------- asking Gemini ---------- */
let retry = null; // the upload waiting for a password
async function ask(files, doing, work) {
  if (busy || !files.length) return;
  busy = new AbortController(); lock(true); retry = null; $('pass').hidden = true;
  try {
    say('Opening the file…', false, true);
    const got = await gather(files);
    if (got.pages.length && !work.seen) { work.seen = true; await work.shown(got.pages); }
    const images = await forGemini(got.pages);
    if (busy.signal.aborted) throw { code: 'cancelled' };
    const order = images.length ? `The ${images.length} image(s) are the pages in order.` : 'The readings are in the sheet contents at the end.';
    const from = Date.now(), tick = () => { const s = Math.round((Date.now() - from) / 1000); $('status-text').textContent = `${doing} ${s} seconds so far. It can take a minute or two.`; };
    say(doing, false, true); tick(); const clock = setInterval(tick, 5000);
    let reply; try { reply = await Platform.read(work.prompt(Lab.fmtDate(new Date()), order, got.text), images, busy.signal); } finally { clearInterval(clock); }
    const ans = reply.answer;
    work.done(Array.isArray(ans) ? ans : Array.isArray(ans?.reports) ? ans.reports : [ans]);
    if (reply.backup) say(`${$('status-text').textContent} Gemini was busy, so a backup model (${reply.model}) read this. Check it extra carefully.`);
  } catch (e) {
    if (e?.code === 'cancelled') say('Stopped.');
    else {
      if (/password$/.test(e?.code) && e.code !== 'no_password') { retry = () => ask(files, doing, work); $('pass').hidden = false; $('pass-in').focus(); }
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
      sel = target.reports.length; target.reports.push(...made);
      changed(); render();
      say(`${made.length} report page${made.length > 1 ? 's' : ''} made from the letter. Check the details against it, then fill the yellow cells.`);
    },
  });
};
const readReadings = files => {
  if (!job.reports.length) return say('Upload the letter first, or add a page, so the readings have a report to go into.', true);
  const list = job.reports.slice();
  const brief = list.map((r, i) => `${i + 1}. ${r.type}: ${r.title}. ${r.type === 'core' ? r.ulb : r.subject} | ${r.location} | ${r.marks ? 'marks ' + r.marks.join(', ') : r.loads ? r.loads.length + ' specimens' : ''}${r.cast ? ' | cast ' + r.cast : ''}`).join('\n');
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
  const e = el('input', { id: 'i-' + path.replaceAll('.', '-'), value: get(cur(), path), className: reading ? 'r' : '' });
  if (reading && !/^(memo|date|test)$/.test(path)) e.inputMode = 'decimal';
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
const result = (key, label) => { const b = el('b'); b.dataset.o = key; b.dataset.label = label; return el('div', { className: 'foot' }, b); };
const aivPart = () => [el('h3', { textContent: 'Impact value, if tested' }), grid(2, field('Sample weight (g)', 'aivW', true), field('Weight passing 2.36mm (g)', 'aivP', true)), result('aiv', 'Impact value')];

function drawForm() {
  const r = cur(), f = $('form'); f.replaceChildren(); if (!r) return;
  const at = document.activeElement?.id;
  if (r.unsure.length) {
    const done = el('button', { type: 'button', textContent: 'Checked, hide this' });
    done.onclick = () => { r.unsure = []; changed(); drawForm(); };
    f.append(el('div', { className: 'unsure' }, el('b', { textContent: 'Check these against the paper' }), el('ul', {}, ...r.unsure.map(t => el('li', { textContent: t }))), done));
  }
  f.append(el('h2', { textContent: 'Readings' }));
  if ('test' in r) f.append(grid(2, field('Date of testing', 'test', true), field('Curing period', 'curing')));
  f.append(...readingsPart(r));
  if (r.fromPhoto) {
    const c = el('input', { type: 'checkbox', checked: r.checked, id: 'checked' });
    c.onchange = () => { r.checked = c.checked; changed(); update(); };
    f.append(el('label', { className: 'tick' }, c, 'I compared these readings with the register'));
  }
  f.append(el('h2', { textContent: 'Report details', style: 'margin-top:28px' }), grid(2, field('Memo No.', 'memo', true), field('Report date', 'date', true)));
  if (r.type === 'core') f.append(area('Name of ULB, work, contractor and work order', 'ulb'), field('Name of work', 'work'), grid(2, field('Grade', 'grade'), field('Date of casting', 'cast')));
  else {
    f.append(el('label', { className: 'f' }, 'To', input('to.0'), input('to.1', false, 'Address line 2'), input('to.2', false, 'Address line 3')), area('Subject', 'subject'), field('Reference', 'reference'));
    if (r.type === 'cube') f.append(grid(3, field('Location', 'location'), field('Grade / mix', 'grade'), field('Date of casting', 'cast')));
    else if (r.type === 'brick') f.append(grid(3, field('Location', 'location'), field('Trade mark', 'trade'), field('Bed face (cm²)', 'area')), el('p', { className: 'hint', textContent: 'Bed face is length × width: 171 for 19×9×9 cm, 253 for 23×11×7 cm.' }));
    else f.append(area('Location', 'location'));
  }
  f.append(field('Name of this page (not printed)', 'title'));
  const del = el('button', { type: 'button', textContent: 'Remove this page' });
  twice(del, 'Tap again to remove', () => { job.reports.splice(sel, 1); sel = Math.max(0, sel - 1); changed(); render(); });
  f.append(del);
  if (at) $(at)?.focus();
  update();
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
    if (k === 'avg') t = v.avg == null ? '' : `Average ${f(v.avg)}${v.remark ? ', ' + v.remark : ''}`;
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
  $('b-one').disabled = !c.ready;
  $('b-all').hidden = job.reports.length < 2; $('b-all').disabled = !ready; $('b-all').textContent = `Download all ready (${ready} of ${job.reports.length})`;
  drawTabs(); preview();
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
function render() { $('work').hidden = !job.reports.length; if (job.reports.length) { sel = Math.min(sel, job.reports.length - 1); drawForm(); } }

/* ---------- download ---------- */
const slug = s => s.normalize('NFKD').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 70) || 'Lab';
function save(reports, name) {
  reports = reports.filter(r => Lab.check(r).ready); if (!reports.length) return;
  Platform.savePdf(ReportPdf.build(jspdf.jsPDF, reports).output('blob'), name + '.pdf');
  say(`${name}.pdf downloaded, ${reports.length} page${reports.length > 1 ? 's' : ''}.`);
}
$('b-one').onclick = () => save([cur()], slug(cur().title));
$('b-all').onclick = () => save(job.reports, slug(job.reports[0].title) + '_reports');

/* ---------- saved jobs ---------- */
let timer, jobs = [];
const plain = o => JSON.parse(JSON.stringify(o));
function changed() { clearTimeout(timer); const target = job; timer = setTimeout(() => store(target), 500); }
function store(target) {
  if (!target.reports.length && !jobs.some(j => j.id === target.id)) return;
  const { id, ...body } = plain(target); body.updated = Date.now();
  try { Platform.jobs.put(id, body); loadJobs(); } catch (e) { console.error(e); say('This job is not being saved in the browser. Download the PDF before closing the page.', true); }
}
function loadJobs() {
  try { jobs = Platform.jobs.all().sort((a, b) => (b.updated || 0) - (a.updated || 0)); } catch (e) { console.error(e); jobs = []; }
  drawJobs();
}
const flush = () => { clearTimeout(timer); store(job); };
function open(j) {
  if (busy) return say('Wait for the reading to finish, or press Stop.', false, true);
  flush(); job = j; sel = 0; letterPages.forEach(URL.revokeObjectURL); letterPages = []; drawLetter(); view(false); say(''); render(); toggleJobs(false);
}
function drawJobs() {
  $('jobs-note').textContent = jobs.length ? 'Kept in this browser on this computer only.' : 'No saved jobs yet. A job is saved by itself as soon as it has a page.';
  $('job-list').replaceChildren(...jobs.map(j => {
    const rs = j.reports || [], ready = rs.filter(r => Lab.check(r).ready).length;
    const b = el('button', { type: 'button', className: 'open' }, rs.map(r => r.title).join(', ').slice(0, 120) || 'Empty job', el('small', { textContent: `${ready} of ${rs.length} ready, last changed ${Lab.fmtDate(new Date(j.updated || 0))}` }));
    b.onclick = () => open(plain(j));
    const d = el('button', { type: 'button', textContent: 'Delete' });
    twice(d, 'Tap again to delete', () => {
      if (j.id === job.id) { clearTimeout(timer); job = newJob(); sel = 0; render(); }
      Platform.jobs.remove(j.id); loadJobs();
    });
    return el('li', {}, b, d);
  }));
}
function toggleJobs(on) { $('jobs').hidden = !on; $('b-jobs').setAttribute('aria-expanded', on); }
$('b-jobs').onclick = () => toggleJobs($('jobs').hidden);
$('b-new').onclick = () => open(newJob());

/* ---------- start ---------- */
for (const t in TYPES) {
  const b = el('button', { type: 'button', textContent: TYPES[t] });
  b.onclick = () => { job.reports.push(Lab.blank(t)); sel = job.reports.length - 1; changed(); render(); };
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
drawLetter();

$('pass').onsubmit = e => {
  e.preventDefault(); Platform.setPassword($('pass-in').value); $('pass-in').value = ''; $('pass').hidden = true;
  retry?.();
};
addEventListener('pagehide', flush);
addEventListener('storage', loadJobs); // another tab saved a job

loadJobs(); if (jobs.length) toggleJobs(true);
}
