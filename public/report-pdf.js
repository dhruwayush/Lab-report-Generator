// Draws the lab's report pages with jsPDF. One page per report, A4, in the layouts the lab already issues.
(function (root) {
  const L = root.Lab, LINE = 1.15;
  const f2 = v => v == null ? '' : v.toFixed(2);

  function build(jsPDF, reports) {
    let doc;
    for (const r of reports) {
      const o = r.type === 'cube' || r.type === 'brick' ? 'portrait' : 'landscape';
      if (!doc) doc = new jsPDF({ unit: 'pt', format: 'a4', orientation: o, compress: true });
      else doc.addPage('a4', o);
      doc.setLineWidth(0.8);
      PAGES[r.type](kit(doc), r, L.compute(r));
    }
    return doc;
  }

  function kit(doc) {
    const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight();
    const font = (size, bold) => { doc.setFont('times', bold ? 'bold' : 'normal'); doc.setFontSize(size); };
    // Preview of a page with a stray Hindi letter must still draw; check() blocks its download.
    const clean = t => String(t ?? '').split('').map(c => L.NON_LATIN.test(c) ? '?' : c).join('');
    // Wraps at spaces only. Shrinks until the longest word and all lines fit, so no word is ever split.
    function fit(t, w, h, size, bold) {
      const paras = clean(t).split('\n');
      for (let s = size; ; s -= 0.5) {
        font(s, bold);
        const wide = paras.some(p => p.split(/\s+/).some(x => doc.getTextWidth(x) > w));
        const lines = wide ? null : paras.flatMap(p => doc.splitTextToSize(p, w));
        if (s <= 5 || (lines && lines.length * s * LINE <= h)) return { size: s, lines: lines || paras.flatMap(p => doc.splitTextToSize(p, w)) };
      }
    }
    function box(t, x, y, w, h, { size = 12, bold = false, align = 'center', border = true, pad = 3 } = {}) {
      if (border) doc.rect(x, y, w, h);
      if (t === '' || t == null) return;
      const a = fit(t, w - pad * 2, h - 2, size, bold); font(a.size, bold);
      let ty = y + (h - a.lines.length * a.size * LINE) / 2 + a.size * 0.86;
      const tx = align === 'center' ? x + w / 2 : x + pad;
      for (const l of a.lines) { doc.text(l, tx, ty, { align }); ty += a.size * LINE; }
    }
    const line = (t, x, y, size = 12, bold = false, align = 'left') => { font(size, bold); doc.text(clean(t), x, y, { align }); };
    // "Subject :-" with wrapped text; returns the y below it
    function para(label, t, x, y, w, size) {
      const a = fit(label + '  ' + t, w, size * LINE * 5, size); font(a.size);
      a.lines.forEach((l, i) => doc.text(l, x, y + i * a.size * LINE));
      return y + a.lines.length * a.size * LINE;
    }
    const cols = (rel, x, w) => { const s = rel.reduce((a, b) => a + b, 0); let p = x; return rel.map(c => { const o = { x: p, w: c / s * w }; p += o.w; return o; }); };
    function title(y, size, gap = 1.12) {
      line('DIVISIONAL RESEARCH LABORATORY', W / 2, y, size, true, 'center');
      line('P.W.D. BALODA BAZAR (C.G.)', W / 2, y + size * gap, size, true, 'center');
    }
    function heading(y, size) {
      font(size, true); const w = doc.getTextWidth('TEST RESULT');
      doc.text('TEST RESULT', W / 2, y, { align: 'center' }); doc.line(W / 2 - w / 2, y + 2, W / 2 + w / 2, y + 2);
    }
    const signs = (lines, cx, y, size) => lines.forEach((t, i) => line(t, cx, y + i * size * 1.2, size, false, 'center'));
    return { doc, W, H, box, line, para, cols, title, heading, signs };
  }

  const RA = ['Research Assistant', 'Divisional Research Laboratory', 'P.W.D. Baloda Bazar (C.G.)'];
  const OIC = ['Officer-in-Charge', '( SDO)', 'Divisional Research Laboratory', 'P.W.D. Baloda Bazar (C.G.)'];

  function portraitHead(k, r, dated) {
    k.title(56, 18);
    k.line('Memo No. :-  ' + r.memo, 38, 104); k.line(dated + r.date, dated === 'Date- ' ? 444 : 372, 104);
    k.line(r.type === 'cube' ? 'To' : 'To,', 38, 119);
    r.to.forEach((t, i) => k.line(t, 60, 137 + i * 17, 14, true));
    let y = k.para('Subject :-', r.subject, 38, 202, 520, 12);
    y = k.para('Reference :-', r.reference, 38, y + 14, 520, 12);
    k.heading(y + 24, 14);
    return y + 32;
  }

  const PAGES = {
    cube(k, r, v) {
      let y = portraitHead(k, r, 'Date- ');
      const c = k.cols([3.9, 17, 13, 12.6, 12.6, 12.6, 12.2, 13, 13.6], 37, 521);
      const head = ['S.\nNo.', 'Name of Work /Location from which the sample is collected', 'Identification mark', 'Date of\nCasting', 'Curing period\n(As Reported)', 'Date of\nTesting', 'Min. Ratio\n(As Reported)', 'Compressive\nStrength\nKg/Cm2', 'Avr\nCompressive\nStrength\nKg/Cm2'];
      head.forEach((t, i) => k.box(t, c[i].x, y, c[i].w, 67, { size: 11, pad: 2 })); y += 67;
      c.forEach((o, i) => k.box(i + 1, o.x, y, o.w, 24)); y += 24;
      const n = r.loads.length, h = Math.min(58, 240 / Math.max(n, 1));
      r.loads.forEach((_, i) => {
        [i + 1, r.location, r.marks[i], r.cast, r.curing, r.test, r.grade, f2(v.each[i])].forEach((t, j) => k.box(t, c[j].x, y + i * h, c[j].w, h, { pad: 2 }));
      });
      if (n) k.box(f2(v.avg), c[8].x, y, c[8].w, h * n);
      y = Math.max(y + h * n + 44, 706);
      k.box('Test Conducted by me as per sample given by contractor', 45, y - 14, 190, 30, { border: false });
      k.box('Test Conducted in presence of me', 310, y - 14, 200, 30, { border: false });
      const s = RA.map(t => t.replace('C.G.', 'CG'));
      k.signs(s, 140, 770, 12); k.signs(['Office-In-charge', ...s.slice(1)], 446, 770, 12);
    },
    brick(k, r, v) {
      let y = portraitHead(k, r, 'Baloda Bazar, Dated :-  ');
      const c = k.cols([5, 36, 11, 10, 11, 12.6, 14.8], 37, 521);
      ['S.\nNo.', 'Name of Work / Location from which the sample is collected', 'Trade mark', 'Brick No.', 'Water\nAbsorption\nvalue\n%', 'Crushing\nStrength\nKg/Cm2', 'AVR.Crushing\nStrength\nKg/Cm2'].forEach((t, i) => k.box(t, c[i].x, y, c[i].w, 52, { size: 11, pad: 2 })); y += 52;
      c.forEach((o, i) => k.box(i + 1, o.x, y, o.w, 15)); y += 15;
      const n = r.loads.length, h = Math.min(42, 215 / Math.max(n, 1));
      r.loads.forEach((_, i) => {
        const wa = v.wa[i] == null ? (L.num(r.loads[i]) === null ? '' : '-') : f2(v.wa[i]);
        [i + 1, r.location, r.trade, r.marks[i], wa, f2(v.each[i])].forEach((t, j) => k.box(t, c[j].x, y + i * h, c[j].w, h));
      });
      if (n) k.box(f2(v.avg), c[6].x, y, c[6].w, h * n, { bold: true });
      y = Math.max(y + h * n + 40, 640);
      k.box('Test Conducted by me as per sample given by contractor', 65, y - 14, 200, 30, { border: false });
      k.box('Test Conducted in presence of me', 360, y - 14, 190, 30, { border: false });
      k.signs(RA, 160, 728, 12); k.signs(OIC, 455, 728, 12);
    },
    sand(k, r, v) {
      const keys = Object.keys(L.SAMPLES).filter(s => r.samples[s].on);
      const rows = keys.map(s => {
        const x = r.samples[s], { from, to, name } = L.SAMPLES[s], dash = t => String(t).trim() || '-';
        const aiv = s === 'm20' ? (L.num(r.aivW) === null && L.num(r.aivP) === null ? '-' : f2(v.aiv)) : '-';
        const p = t => { const n = L.num(t); return L.ok(n) ? f2(n) : dash(t); };
        return [name, aiv, p(x.fe), p(x.wa), s === 'sand' ? f2(v.sand.fm) : '-', '-', p(x.silt), ...L.SAND_SIEVES.map((_, i) => i < from || i > to ? '-' : f2(v[s].pass[i]))];
      });
      gradingPage(k, r, L.SAND_SIEVES, rows);
    },
    wmm(k, r, v) {
      const opt = (val, ...src) => src.every(s => L.num(s) === null) ? '-' : f2(val);
      const p = v.pass || Array(8).fill(null);
      gradingPage(k, r, L.WMM_SIEVES, [['W.M.M.', opt(v.aiv, r.aivW, r.aivP), opt(v.fe, r.flT, r.flP, r.elT, r.elR) || '-', '-', '-', '-', '-', ...p.map(f2)]]);
    },
    core(k, r, v) {
      const x = 26, w = k.W - 52;
      k.title(44, 18); k.line('Test Report for Compressive Strength of Cylindrical Core', k.W / 2, 84, 14, true, 'center');
      k.line('Memo No. :-  ' + r.memo, x + 4, 104, 12.5); k.line('Date :  ' + r.date, x + w - 150, 104, 12.5);
      const a = k.cols([15, 25, 14, 12, 16, 18], x, w), wide = (i, j) => a.slice(i, j + 1).reduce((s, c) => s + c.w, 0);
      let y = 112;
      k.box('Name of ULB', a[0].x, y, a[0].w, 36, { size: 12.5 }); k.box(r.ulb, a[1].x, y, wide(1, 5), 36, { size: 12.5 }); y += 36;
      k.box('Name of Work', a[0].x, y, a[0].w, 22, { size: 12.5 }); k.box(r.work, a[1].x, y, wide(1, 3), 22, { size: 12.5 });
      k.box('Grade of Concrete :-', a[4].x, y, a[4].w, 22, { size: 12.5 }); k.box(r.grade, a[5].x, y, a[5].w, 22, { size: 12.5 }); y += 22;
      ['Date of Casting', r.cast, 'Date of testing', r.test, 'Age of Concrete :-', r.curing].forEach((t, i) => k.box(t, a[i].x, y, a[i].w, 22, { size: 12.5 })); y += 22;
      const c = k.cols([4, 8, 6.6, 8, 6.4, 8, 8.6, 9.2, 9.2, 8.8, 8.6, 10.6, 10.6], x, w);
      ['S.No.', 'Height of Finished Cylindrical Core "h" (in mm)', 'Dia of Core "d" (in mm)', 'Area of Cylinder (in sq.mm)', 'Ht/Dia Ratio, n = h/d', 'Correction Factor f = 0.1n + 0.78', 'Maximum Applied Load just before Failure (in N)', 'Compressive Strength of Cylinder Core = col.7/col.4 (in N/sq.mm)', 'Corrected Compressive Strength of Cylinder Core = col.6 x col.8 (in N/sq.mm)', 'Equivalent Cube Strength = 5/4 x col.9 (in N/sq.mm)', 'Multiply Correction Factor 1.08 due to Core Dia. less than 100 mm', 'Average Compressive Strength (should not be less than 85% of design strength) (in N/sq.mm)', 'Remark about acceptance as per result obtained in col.10 and col.11 according to IS 516 clause 602.11.5.4 (Pass/Fail)']
        .forEach((t, i) => k.box(t, c[i].x, y, c[i].w, 128, { size: 10.5, pad: 2 })); y += 128;
      c.forEach((o, i) => k.box(i + 1, o.x, y, o.w, 18)); y += 18;
      const n = r.loads.length, h = Math.min(30, 100 / Math.max(n, 1));
      v.rows.forEach((o, i) => {
        [i + 1, r.h[i], r.d[i], f2(o.area), f2(o.n), f2(o.f), r.loads[i], f2(o.cyl), f2(o.corr), f2(o.cubeEq), f2(o.final)].forEach((t, j) => k.box(t, c[j].x, y + i * h, c[j].w, h, { size: 12.5 }));
      });
      if (n) { k.box(f2(v.avg), c[11].x, y, c[11].w, h * n, { size: 12.5 }); k.box(v.remark, c[12].x, y, c[12].w, h * n, { size: 12.5 }); }
      y += h * n + 12;
      k.box('Test Conducted by me as per sample given by contractor', 60, y, 220, 32, { border: false, size: 12.5 });
      k.box('Test Conducted in presence of me', k.W - 290, y, 220, 32, { border: false, size: 12.5 });
      k.signs(RA, 170, 540, 12.5); k.signs(['Office-In-charge', ...RA.slice(1)], k.W - 180, 540, 12.5);
    },
  };

  function gradingPage(k, r, sieves, rows) {
    const x = 26, w = k.W - 52, n = sieves.length;
    k.title(44, 19);
    k.line('Memo No. :-  ' + r.memo, 34, 88, 13); k.line('Baloda Bazar, Dated :-  ' + r.date, k.W - 240, 88, 13);
    k.line('To,', 34, 104, 13); r.to.forEach((t, i) => k.line(t, 76, 120 + i * 16.5, 14.5, true));
    let y = k.para('Subject :-', r.subject, 34, 176, w - 16, 13);
    y = k.para('Reference :-', r.reference, 34, y + 7, w - 16, 13);
    k.heading(y + 12, 15); y += 19;
    const c = k.cols([3.4, 11.5, 7.2, 8, 9, 8.8, 7.6, 7.4, 6.6, ...Array(n).fill(63 / n)], x, w);
    ['S.\nNo.', 'Location from which the sample is collected', 'Type of\nSample', 'Aggregate\nImpact\nvalue\n%', 'Flakiness &\nElongation\nIndices\ncombined\n%', 'Water\nAbsorption\nvalue\n%', 'Fineness\nModulus', 'Bitumen\ncontent', 'Silt\ncontent'].forEach((t, i) => k.box(t, c[i].x, y, c[i].w, 68, { size: 11, pad: 1.5 }));
    k.box('Grading (Sieve analysis)\n% age by weight Passing the Sieves', c[9].x, y, x + w - c[9].x, 36, { size: 12 });
    sieves.forEach((s, i) => k.box(s, c[9 + i].x, y + 36, c[9 + i].w, 32, { size: 11.5, pad: 1.5 })); y += 68;
    c.forEach((o, i) => k.box(i + 1, o.x, y, o.w, 18, { size: 11.5 })); y += 18;
    const h = rows.length > 1 ? 36 : 62;
    if (rows.length) k.box(r.location, c[1].x, y, c[1].w, h * rows.length, { size: 12 });
    rows.forEach((row, i) => { k.box(i + 1, c[0].x, y + i * h, c[0].w, h); row.forEach((t, j) => k.box(t, c[j + 2].x, y + i * h, c[j + 2].w, h, { size: 12, pad: 1.5 })); });
    y += h * rows.length + 18;
    k.line('Test Conducted by me as per sample supplied', 34, y, 13); k.line('Test Conducted in presence of me', k.W - 228, y, 13);
    k.signs(RA, 130, 526, 13); k.signs(OIC, k.W - 135, 526, 13);
  }

  root.ReportPdf = { build };
})(typeof window === 'undefined' ? globalThis : window);
