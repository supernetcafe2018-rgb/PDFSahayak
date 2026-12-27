'use strict';
pdfjsLib.GlobalWorkerOptions.workerSrc = 'lib/pdf.worker.min.js';
const { PDFDocument, degrees } = PDFLib;
const $ = (s, el = document) => el.querySelector(s);
const app = $('#app');
const A4 = [595.28, 841.89];

/* ---------- helpers ---------- */
const base = f => f.name.replace(/\.[^.]+$/, '');
const kb = n => n < 1048576 ? (n / 1024).toFixed(1) + ' KB' : (n / 1048576).toFixed(2) + ' MB';
function download(data, name, type) {
  const url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
const savePdf = async (doc, name) => download(await doc.save(), name, 'application/pdf');
const toBlob = (c, type, q) => new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error('Image bahut badi hai.')), type, q));
const bytes = async blob => new Uint8Array(await blob.arrayBuffer());
function newCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h));
  const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
  return c;
}
function loadImage(file) {
  return new Promise((ok, no) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); ok(img); };
    img.onerror = () => { URL.revokeObjectURL(url); no(new Error(file.name + ' image open nahi hui.')); };
    img.src = url;
  });
}
function imageCanvas(img, scale = 1) {
  const c = newCanvas(img.naturalWidth * scale, img.naturalHeight * scale);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return c;
}
const openPdfJs = async file => pdfjsLib.getDocument({ data: await bytes(file), standardFontDataUrl: 'lib/standard_fonts/' }).promise;
async function renderPage(pdf, n, scale) {
  const page = await pdf.getPage(n);
  let vp = page.getViewport({ scale });
  const max = 4096 / Math.max(vp.width, vp.height);
  if (max < 1) vp = page.getViewport({ scale: scale * max });
  const c = newCanvas(vp.width, vp.height);
  await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
  const size = page.getViewport({ scale: 1 });
  return { canvas: c, w: size.width, h: size.height };
}
async function addImagePage(doc, canvas, w, h, quality = 0.92) {
  const img = await doc.embedJpg(await bytes(await toBlob(canvas, 'image/jpeg', quality)));
  doc.addPage([w, h]).drawImage(img, { x: 0, y: 0, width: w, height: h });
}
/* "1-3,5" -> [[0,1,2],[4]] */
function parseRanges(text, total) {
  return text.split(',').map(part => {
    const m = part.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/);
    const a = m && +m[1], b = m && +(m[2] || m[1]);
    if (!m || a < 1 || b > total || a > b) throw new Error(`Page range galat hai. PDF mein ${total} page hain. Example: 1-3,5`);
    return Array.from({ length: b - a + 1 }, (_, i) => a - 1 + i);
  });
}

/* ---------- tools ---------- */
async function jpgToPdf(files, o) {
  const doc = await PDFDocument.create();
  for (const f of files) {
    const c = imageCanvas(await loadImage(f)), m = +o.margin;
    let w = c.width * 0.75, h = c.height * 0.75;
    if (o.size === 'a4') {
      const [pw, ph] = c.width > c.height ? [A4[1], A4[0]] : A4;
      const s = Math.min((pw - 2 * m) / c.width, (ph - 2 * m) / c.height);
      w = c.width * s; h = c.height * s;
      const img = await doc.embedJpg(await bytes(await toBlob(c, 'image/jpeg', 0.92)));
      doc.addPage([pw, ph]).drawImage(img, { x: (pw - w) / 2, y: (ph - h) / 2, width: w, height: h });
    } else {
      const img = await doc.embedJpg(await bytes(await toBlob(c, 'image/jpeg', 0.92)));
      doc.addPage([w + 2 * m, h + 2 * m]).drawImage(img, { x: m, y: m, width: w, height: h });
    }
  }
  await savePdf(doc, files.length === 1 ? base(files[0]) + '.pdf' : 'images.pdf');
}

async function pdfToJpg([f], o, say) {
  const pdf = await openPdfJs(f), zip = new JSZip();
  for (let n = 1; n <= pdf.numPages; n++) {
    say(`Page ${n}/${pdf.numPages}...`);
    const blob = await toBlob((await renderPage(pdf, n, +o.dpi / 72)).canvas, 'image/jpeg', 0.92);
    if (pdf.numPages === 1) return download(blob, base(f) + '.jpg');
    zip.file(`${base(f)}-page-${n}.jpg`, blob);
  }
  download(await zip.generateAsync({ type: 'blob' }), base(f) + '-jpg.zip');
}

/* Re-creates the file as a JPEG-page PDF under the target size */
async function resizePdf(files, o, say) {
  const target = +o.kb * 1024;
  if (!(target >= 20480)) throw new Error('Target size kam se kam 20 KB rakhiye.');
  const isPdf = f => /\.pdf$/i.test(f.name);
  if (!o.order && files.length === 1 && isPdf(files[0]) && files[0].size <= target) {
    download(files[0], files[0].name);
    return 'Ye file pehle se hi ' + kb(files[0].size) + ' ki hai, isliye bina badle di gayi hai.';
  }
  let sources = [];
  const byKey = {};
  for (const [fi, f] of files.entries()) {
    if (isPdf(f)) {
      const pdf = await openPdfJs(f);
      for (let n = 1; n <= pdf.numPages; n++) sources.push(byKey[fi + ':' + n] = async s => renderPage(pdf, n, 2 * s));
    } else {
      const img = await loadImage(f);
      const fit = Math.min(1, 2000 / Math.max(img.naturalWidth, img.naturalHeight));
      sources.push(byKey[fi + ':1'] = async s => ({ canvas: imageCanvas(img, fit * s), w: img.naturalWidth * fit * 0.75, h: img.naturalHeight * fit * 0.75 }));
    }
  }
  if (o.order) sources = o.order.map(k => byKey[k]);
  const steps = [[1, .85], [1, .7], [.85, .65], [.75, .55], [.6, .5], [.5, .45], [.4, .4], [.3, .35], [.22, .3], [.16, .25]];
  for (let i = 0; i < steps.length; i++) {
    const [scale, q] = steps[i];
    say(`Size kam ho raha hai... (try ${i + 1}/${steps.length})`);
    const doc = await PDFDocument.create();
    for (const src of sources) { const p = await src(scale); await addImagePage(doc, p.canvas, p.w, p.h, q); }
    const out = await doc.save();
    if (out.length <= target) {
      download(out, base(files[0]) + '-resized.pdf', 'application/pdf');
      return 'Nayi file: ' + kb(out.length);
    }
  }
  throw new Error('Itne pages is size mein nahi aa sakte. Target size badhaiye.');
}

async function mergePdf(files) {
  if (files.length < 2) throw new Error('Kam se kam 2 PDF chuniye.');
  const out = await PDFDocument.create();
  for (const f of files) {
    const src = await PDFDocument.load(await bytes(f));
    (await out.copyPages(src, src.getPageIndices())).forEach(p => out.addPage(p));
  }
  await savePdf(out, 'merged.pdf');
}

async function splitPdf([f], o) {
  const src = await PDFDocument.load(await bytes(f)), total = src.getPageCount();
  const groups = o.range.trim() ? parseRanges(o.range, total) : src.getPageIndices().map(i => [i]);
  const zip = new JSZip();
  for (const [i, g] of groups.entries()) {
    const doc = await PDFDocument.create();
    (await doc.copyPages(src, g)).forEach(p => doc.addPage(p));
    const data = await doc.save();
    if (groups.length === 1) return download(data, base(f) + '-split.pdf', 'application/pdf');
    zip.file(`${base(f)}-part-${i + 1}.pdf`, data);
  }
  download(await zip.generateAsync({ type: 'blob' }), base(f) + '-split.zip');
}

/* Renders an off-screen element and cuts it into pages without slicing rows of text where possible */
async function elementToPages(doc, el, pageW, pageH) {
  const S = 2, css = getComputedStyle(el);
  const top = Math.round((parseFloat(css.paddingTop) || 0) * S), bottom = Math.round((parseFloat(css.paddingBottom) || 0) * S);
  const canvas = await html2canvas(el, { scale: S, backgroundColor: '#fff', logging: false });
  const full = Math.floor(canvas.width * pageH / pageW);
  const slice = full - top - bottom; // room left for content once the margins are kept on every page
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const blank = y => { const d = ctx.getImageData(0, y, canvas.width, 1).data; for (let i = 4; i < d.length; i += 4) if (Math.abs(d[i] - d[0]) > 12) return false; return true; };
  const last = canvas.height - bottom;
  for (let y = top; y < last - 2;) {
    let end = Math.min(y + slice, last);
    if (end < last) for (let k = end; k > end - slice * 0.15; k--) if (blank(k)) { end = k; break; }
    const part = newCanvas(canvas.width, full);
    part.getContext('2d').drawImage(canvas, 0, y, canvas.width, end - y, 0, top, canvas.width, end - y);
    await addImagePage(doc, part, pageW, pageH);
    y = end;
  }
}
function offscreen() {
  const d = document.createElement('div');
  d.style.cssText = 'position:absolute;left:-100000px;top:0;background:#fff;color:#000;text-align:left';
  document.body.appendChild(d);
  return d;
}

async function wordToPdf([f], o, say) {
  if (!/\.docx$/i.test(f.name)) throw new Error('Sirf .docx file chalegi. Purani .doc file ko Word mein "Save As .docx" karein.');
  const box = offscreen();
  try {
    await docx.renderAsync(f, box, null, { inWrapper: false, breakPages: true });
    await document.fonts.ready;
    let sections = [...box.querySelectorAll('section.docx')];
    if (o.order) sections = o.order.map(i => sections[i]);
    const doc = await PDFDocument.create();
    for (const [i, s] of sections.entries()) {
      say(`Section ${i + 1}/${sections.length}...`);
      const w = s.offsetWidth, h = parseFloat(getComputedStyle(s).minHeight) || w * A4[1] / A4[0];
      await elementToPages(doc, s, w * 0.75, h * 0.75);
    }
    await savePdf(doc, base(f) + '.pdf');
  } finally { box.remove(); }
}

async function excelToPdf([f], o, say) {
  const wb = XLSX.read(await bytes(f), { type: 'array', cellDates: true });
  const [pw, ph] = o.orient === 'landscape' ? [A4[1], A4[0]] : A4;
  const doc = await PDFDocument.create();
  for (const name of o.order || wb.SheetNames) {
    if (!wb.Sheets[name]['!ref']) continue;
    say(`Sheet: ${name}`);
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: false, defval: '' });
    const cols = Math.max(...rows.map(r => r.length));
    /* small batches keep each page's canvas light and rows uncut */
    let i = 0;
    while (i < rows.length) {
      const box = offscreen();
      box.style.padding = '30px';
      box.style.width = Math.max(pw / 0.75, cols * 90 + 60) + 'px';
      const h = document.createElement('h3'); h.textContent = name; box.appendChild(h);
      const table = document.createElement('table');
      table.style.cssText = 'border-collapse:collapse;width:100%;font:13px Arial,sans-serif';
      box.appendChild(table);
      const limit = box.offsetWidth * ph / pw - 30;
      let added = 0;
      while (i < rows.length) {
        const tr = table.insertRow();
        for (let c = 0; c < cols; c++) {
          const td = tr.insertCell();
          td.textContent = rows[i][c] ?? '';
          td.style.cssText = 'border:1px solid #999;padding:4px 6px;vertical-align:top;word-break:break-word';
        }
        if (added && box.offsetHeight > limit) { tr.remove(); break; }
        i++; added++;
      }
      try { await elementToPages(doc, box, pw, ph); } finally { box.remove(); }
    }
  }
  if (!doc.getPageCount()) throw new Error('Is file mein koi data nahi mila.');
  await savePdf(doc, base(f) + '.pdf');
}

async function mergeJpg(files, o) {
  if (files.length < 2) throw new Error('Kam se kam 2 image chuniye.');
  const imgs = await Promise.all(files.map(loadImage)), v = o.dir === 'v', gap = +o.gap || 0;
  /* scale every image to the same width (vertical) or height (horizontal) */
  const side = Math.min(...imgs.map(i => v ? i.naturalWidth : i.naturalHeight));
  const sizes = imgs.map(i => v ? [side, i.naturalHeight * side / i.naturalWidth] : [i.naturalWidth * side / i.naturalHeight, side]);
  const long = sizes.reduce((s, z) => s + z[v ? 1 : 0], 0) + gap * (imgs.length - 1);
  const shrink = Math.min(1, 16000 / long);
  const c = newCanvas((v ? side : long) * shrink, (v ? long : side) * shrink), x = c.getContext('2d');
  x.scale(shrink, shrink);
  let at = 0;
  imgs.forEach((img, i) => { const [w, h] = sizes[i]; x.drawImage(img, v ? 0 : at, v ? at : 0, w, h); at += (v ? h : w) + gap; });
  download(await toBlob(c, 'image/jpeg', 0.92), 'merged.jpg');
}

/* Har image ko alag JPG banata hai jo di gayi size ke andar ho: pehle quality ghatata hai, zaroorat ho tabhi pixel */
async function fitJpg(img, target) {
  let scale = Math.min(1, 8000 / Math.max(img.naturalWidth, img.naturalHeight));
  for (;;) {
    const c = imageCanvas(img, scale);
    let lo = 0.5, hi = 0.95, best = null;
    let blob = await toBlob(c, 'image/jpeg', hi);
    if (blob.size <= target) return { blob, c };
    blob = await toBlob(c, 'image/jpeg', lo);
    if (blob.size <= target) {
      best = blob;
      for (let i = 0; i < 7; i++) {
        const q = (lo + hi) / 2;
        blob = await toBlob(c, 'image/jpeg', q);
        if (blob.size <= target) { best = blob; lo = q; } else hi = q;
      }
      return { blob: best, c };
    }
    if (Math.max(c.width, c.height) <= 50) throw new Error('Is size mein image nahi aa sakti. Size badhaiye.');
    scale *= Math.max(0.5, Math.min(0.9, Math.sqrt(target / blob.size)));
  }
}
async function resizeJpg(files, o, say) {
  const target = +o.kb * 1000; // 1 KB = 1000 bytes, taaki har form ki limit ke andar rahe
  if (!(target >= 5000)) throw new Error('Target size kam se kam 5 KB rakhiye.');
  const zip = new JSZip(), used = new Set(), notes = [];
  let single;
  for (const [i, f] of files.entries()) {
    say(`Image ${i + 1}/${files.length}...`);
    let blob = f, dims = '';
    if (!(f.type === 'image/jpeg' && f.size <= target)) {
      const r = await fitJpg(await loadImage(f), target);
      blob = r.blob; dims = `, ${r.c.width}x${r.c.height} px`;
    }
    let name = base(f) + '-resized.jpg';
    for (let n = 2; used.has(name); n++) name = `${base(f)}-resized-${n}.jpg`;
    used.add(name);
    zip.file(name, blob);
    single = { blob, name };
    notes.push(`${f.name}: ${kb(f.size)} → ${kb(blob.size)}${dims}`);
  }
  if (files.length === 1) download(single.blob, single.name);
  else download(await zip.generateAsync({ type: 'blob' }), 'resized-jpg.zip');
  return notes.join('\n');
}

/* ---------- UI ---------- */
const IMG = 'image/jpeg,image/png,image/webp';
const select = (name, label, opts) => `<label>${label} <select name="${name}">${opts.map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select></label>`;
const TOOLS = {
  'jpg-to-pdf': { title: 'JPG to PDF', desc: 'Photos ko PDF banaiye', color: '#e5a100', accept: IMG, multi: true, run: jpgToPdf,
    opts: select('size', 'Page', [['a4', 'A4'], ['fit', 'Image ke size ka']]) + select('margin', 'Margin', [['0', 'Nahi'], ['20', 'Chhota'], ['40', 'Bada']]) },
  'pdf-to-jpg': { title: 'PDF to JPG', desc: 'Har page ki JPG image', color: '#e5483f', accept: '.pdf', run: pdfToJpg,
    opts: select('dpi', 'Quality', [['150', 'Normal (150 DPI)'], ['96', 'Chhoti (96 DPI)'], ['300', 'High (300 DPI)']]) },
  'pdf-resize': { title: 'PDF Resize with Size', desc: 'PDF/JPG ko 100KB, 200KB ke andar laiye', color: '#7a4fd6', accept: '.pdf,' + IMG, multi: true, run: resizePdf,
    opts: '<label>Maximum size (KB) <input name="kb" type="number" value="200" min="20"></label>' },
  'jpg-resize': { title: 'JPG File Resizer', desc: 'Photo ko 20KB, 50KB, 89KB ke andar laiye', color: '#c2410c', accept: IMG, multi: true, run: resizeJpg,
    opts: '<label>Maximum size (KB) <input name="kb" type="number" value="89" min="5" list="kbs"></label><datalist id="kbs"><option value="20"><option value="50"><option value="89"><option value="100"><option value="200"><option value="500"></datalist>' },
  'merge-pdf': { title: 'Merge PDF', desc: 'Kai PDF ko ek banaiye', color: '#d9366b', accept: '.pdf', multi: true, run: mergePdf },
  'split-pdf': { title: 'Split PDF', desc: 'PDF ke page alag kijiye', color: '#e8692c', accept: '.pdf', run: splitPdf,
    opts: '<label>Page range <input name="range" placeholder="1-3,5 (khali = har page)"></label>' },
  'word-to-pdf': { title: 'Word to PDF', desc: 'DOCX ko PDF banaiye', color: '#2b66c4', accept: '.docx', run: wordToPdf },
  'excel-to-pdf': { title: 'Excel to PDF', desc: 'XLSX, XLS, CSV se PDF', color: '#1e8a53', accept: '.xlsx,.xls,.csv', run: excelToPdf,
    opts: select('orient', 'Page', [['portrait', 'Portrait'], ['landscape', 'Landscape']]) },
  'merge-jpg': { title: 'JPG Merge', desc: 'Images ko jodkar ek image', color: '#0e8f9c', accept: IMG, multi: true, run: mergeJpg,
    opts: select('dir', 'Jodne ka tarika', [['v', 'Upar-neeche'], ['h', 'Side by side']]) + '<label>Gap (px) <input name="gap" type="number" value="0" min="0"></label>' },
  'pdf-editor': { title: 'PDF Editor', desc: 'Text, photo, sign, highlight jodiye', color: '#3b4260' },
};

function dropzone(tool, onFiles) {
  const d = document.createElement('div');
  d.className = 'drop';
  d.innerHTML = `<button class="btn" type="button">File chuniye</button><p>ya yahan drag karke chhodiye</p><input type="file" hidden accept="${tool.accept || '.pdf'}" ${tool.multi ? 'multiple' : ''}>`;
  const input = $('input', d);
  const ok = f => (tool.accept || '.pdf').split(',').some(a => a[0] === '.' ? f.name.toLowerCase().endsWith(a) : f.type === a);
  const take = list => onFiles([...list].filter(ok), list.length);
  d.onclick = e => { if (e.target !== input) input.click(); };
  input.onchange = () => { take(input.files); input.value = ''; };
  d.ondragover = e => { e.preventDefault(); d.classList.add('over'); };
  d.ondragleave = () => d.classList.remove('over');
  d.ondrop = e => { e.preventDefault(); d.classList.remove('over'); take(e.dataTransfer.files); };
  return d;
}

const DELETED = 'File Deleted from Website';

/* mouse se pakad kar serial badalna */
let dragged = null;
function makeDraggable(el, handle, done) {
  handle.draggable = true;
  handle.addEventListener('dragstart', e => { dragged = el; e.dataTransfer.setData('text/plain', ''); e.dataTransfer.setDragImage(el, 20, 20); el.classList.add('moving'); });
  handle.addEventListener('dragend', () => { dragged = null; el.classList.remove('moving'); done(); });
  el.addEventListener('dragover', e => {
    if (!dragged || dragged.parentNode !== el.parentNode) return;
    e.preventDefault();
    if (dragged === el) return;
    const all = [...el.parentNode.children];
    el.parentNode.insertBefore(dragged, all.indexOf(dragged) < all.indexOf(el) ? el.nextSibling : el);
  });
  el.addEventListener('drop', e => { if (dragged) e.preventDefault(); });
}

const small = (img, w, h) => imageCanvas(img, Math.min(1, 240 / Math.max(w, h)));

/* har file ke preview: image = 1, PDF = har page, Word = har section, Excel = har sheet */
async function previews(tool, f, add) {
  if (/^image\//.test(f.type)) {
    const img = await loadImage(f);
    add(1, f.name, small(img, img.naturalWidth, img.naturalHeight));
  } else if (/\.pdf$/i.test(f.name)) {
    const pdf = await openPdfJs(f);
    for (let n = 1; n <= pdf.numPages; n++) if (!add(n, 'Page ' + n, (await renderPage(pdf, n, 0.35)).canvas)) return;
  } else if (tool === TOOLS['word-to-pdf']) {
    const box = offscreen();
    try {
      await docx.renderAsync(f, box, null, { inWrapper: false, breakPages: true });
      for (const [i, s] of [...box.querySelectorAll('section.docx')].entries())
        add(i, 'Section ' + (i + 1), await html2canvas(s, { scale: 200 / s.offsetWidth, height: Math.min(s.offsetHeight, s.offsetWidth * 1.42), backgroundColor: '#fff', logging: false }));
    } finally { box.remove(); }
  } else {
    const wb = XLSX.read(await bytes(f), { type: 'array', cellDates: true });
    for (const name of wb.SheetNames) {
      if (!wb.Sheets[name]['!ref']) continue;
      const rows = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: false, defval: '' });
      const t = document.createElement('table');
      rows.slice(0, 8).forEach(r => { const tr = t.insertRow(); r.slice(0, 4).forEach(v => tr.insertCell().textContent = v); });
      add(name, name, t);
    }
  }
}

/* badle hue page-kram se nayi PDF */
async function buildPdf(files, items) {
  const out = await PDFDocument.create(), src = new Map();
  for (const it of items) {
    if (!src.has(it.f)) src.set(it.f, await PDFDocument.load(await bytes(it.f)));
    const [page] = await out.copyPages(src.get(it.f), [it.n - 1]);
    out.addPage(page);
  }
  return new File([await out.save()], files[0].name, { type: 'application/pdf' });
}

function toolPage(tool) {
  const id = Object.keys(TOOLS).find(k => TOOLS[k] === tool);
  let files = [], items = [], all = [], busy = false, loading = 0, queue = Promise.resolve();
  app.innerHTML = `<h1>${tool.title}</h1><p class="sub">${tool.desc}</p><div id="zone"></div><ul class="files"></ul><p class="hint" hidden>Serial badalne ke liye preview ko mouse se drag karein (mobile par &lsaquo; &rsaquo; dabayein)</p><div class="thumbs"></div><form class="opts">${tool.opts || ''}</form><button class="btn" id="go" disabled>${tool.title} &darr;</button><div class="msg" role="status"></div>`;
  const list = $('.files'), grid = $('.thumbs'), hint = $('.hint'), go = $('#go'), msg = $('.msg'), form = $('.opts');
  const say = (t, err) => { msg.textContent = t; msg.className = 'msg' + (err ? ' err' : ''); };
  const ready = () => { go.disabled = busy || loading > 0 || !items.length; hint.hidden = items.length < 2; };
  const number = () => [...grid.children].forEach((el, i) => $('b', el).textContent = i + 1);
  const reorder = () => { items = [...grid.children].map(el => el.item); number(); ready(); };
  const drawFiles = () => {
    list.innerHTML = '';
    files.forEach(f => {
      const li = document.createElement('li');
      li.innerHTML = `<span></span><small>${kb(f.size)}</small><button type="button" title="Hatayein">&times;</button>`;
      $('span', li).textContent = f.name;
      $('button', li).onclick = () => {
        if (busy) return;
        files = files.filter(x => x !== f); all = all.filter(x => x.f !== f);
        [...grid.children].forEach(el => el.item.f === f && el.remove());
        drawFiles(); reorder();
      };
      list.appendChild(li);
    });
  };
  const addItem = (f, n, label, pic) => {
    if (!files.includes(f)) return false;
    const item = { f, n }, el = document.createElement('div');
    el.className = 'thumb'; el.item = item;
    el.innerHTML = '<b></b><button type="button" class="del" title="Hatayein">&times;</button><div class="pic"></div><small></small><span><button type="button" data-d="-1">&lsaquo;</button><button type="button" data-d="1">&rsaquo;</button></span>';
    if (pic) $('.pic', el).appendChild(pic); else $('.pic', el).textContent = 'Preview nahi bana';
    $('small', el).textContent = label;
    el.onclick = e => {
      if (busy) return;
      if (e.target.className === 'del') { el.remove(); return reorder(); }
      const d = e.target.dataset.d, other = d === '-1' ? el.previousSibling : el.nextSibling;
      if (d && other) { grid.insertBefore(el, d === '-1' ? other : other.nextSibling); reorder(); }
    };
    makeDraggable(el, el, reorder);
    grid.appendChild(el); items.push(item); all.push(item); number(); ready();
    return true;
  };
  const load = f => {
    loading++; ready();
    queue = queue.then(async () => {
      try { await previews(tool, f, (n, label, pic) => addItem(f, n, label, pic)); }
      catch (e) { console.error(e); }
      if (files.includes(f) && !all.some(x => x.f === f)) addItem(f, null, f.name);
      loading--; ready();
    });
  };
  const clear = () => { files = []; items = []; all = []; grid.innerHTML = ''; drawFiles(); ready(); };
  $('#zone').appendChild(dropzone(tool, (got, total) => {
    if (busy || !total) return;
    say(got.length < total ? 'Kuch files is tool mein nahi chalti, unhe chhod diya gaya.' : '', got.length < total);
    if (!got.length) return;
    if (!tool.multi) { clear(); got = [got[0]]; }
    files = files.concat(got); drawFiles(); got.forEach(load);
  }));
  form.onsubmit = e => e.preventDefault();
  go.onclick = async () => {
    busy = true; ready(); say('Kaam ho raha hai...');
    try {
      const o = Object.fromEntries(new FormData(form));
      const key = x => files.indexOf(x.f) + ':' + x.n;
      /* file ke order me sab page = koi badlav nahi */
      const natural = files.flatMap(f => all.filter(x => x.f === f)).map(key).join();
      const changed = items.map(key).join() !== natural;
      let input = files, note;
      if (IMG === tool.accept) input = items.map(x => x.f);
      else if (changed && id === 'pdf-resize') o.order = items.map(key);
      else if (changed && (id === 'word-to-pdf' || id === 'excel-to-pdf')) o.order = items.map(x => x.n);
      else if (changed) input = [await buildPdf(files, items)];
      if (changed && id === 'merge-pdf') download(input[0], 'merged.pdf');
      else note = await tool.run(input, o, say);
      clear();
      say('Ho gaya! Download shuru ho gaya hai.\n' + DELETED + (typeof note === 'string' ? '\n' + note : ''));
    } catch (e) {
      console.error(e);
      say(/encrypt|password/i.test(e.message + e.name) ? 'Ye PDF password se protected hai.' : 'Error: ' + e.message, true);
    }
    busy = false; ready();
  };
}

/* Kaunsa tool kitni baar khula: isi device par yaad rehta hai */
function getUses() {
  try { return JSON.parse(localStorage.getItem('toolUses')) || {}; } catch (e) { return {}; }
}
function addUse(id) {
  try { const u = getUses(); u[id] = (u[id] || 0) + 1; localStorage.setItem('toolUses', JSON.stringify(u)); } catch (e) {}
}

function route() {
  const id = location.hash.slice(1), tool = TOOLS[id];
  window.scrollTo(0, 0);
  if (tool) addUse(id);
  if (id === 'pdf-editor') return editorPage(tool);
  if (tool) return toolPage(tool);
  const uses = getUses();
  app.innerHTML = '<h1>Free PDF aur Image Tools</h1><p class="sub">Bina signup, sab kuch aapke browser mein</p><div class="grid">' +
    Object.entries(TOOLS).sort(([a], [b]) => (uses[b] || 0) - (uses[a] || 0)).map(([k, t]) => `<a class="card" href="#${k}"><img src="icons/${k}.webp" width="600" height="600" alt="${t.title}"><p>${t.desc}</p></a>`).join('') + '</div>';
}
window.addEventListener('hashchange', route);
window.addEventListener('DOMContentLoaded', route);
