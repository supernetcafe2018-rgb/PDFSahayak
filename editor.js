'use strict';
/* PDF Editor: every page gets a list of items drawn on top of it.
   On save the items are painted to a transparent PNG and stamped on the original page,
   so the original text stays sharp and any language (including Hindi) works. */
function editorPage(tool) {
  app.innerHTML = `<h1>${tool.title}</h1><p class="sub">${tool.desc}</p><div id="zone"></div><div class="msg" role="status"></div><div id="ed"></div>`;
  const msg = $('.msg'), ed = $('#ed');
  const say = (t, err) => { msg.textContent = t; msg.className = 'msg' + (err ? ' err' : ''); };
  $('#zone').appendChild(dropzone(tool, async ([f]) => {
    if (!f) return say('PDF file chuniye.', true);
    say('PDF khul rahi hai...');
    try { await open(f); $('#zone').hidden = true; say('Tool chuniye, phir page par click ya drag kijiye. Serial badalne ke liye "Page" wali patti ko drag karein.'); }
    catch (e) { console.error(e); say(e.name === 'PasswordException' || /encrypt/i.test(e.message) ? 'Ye PDF password se protected hai.' : 'Error: ' + e.message, true); }
  }));

  async function open(file) {
    const data = await bytes(file);
    await PDFDocument.load(data); // fail early on protected files
    const pdf = await openPdfJs(file);
    let mode = 'text', picture = null;
    const pages = [], history = [];
    ed.innerHTML = `<div class="toolbar">
      ${[['text', 'Text'], ['draw', 'Draw / Sign'], ['highlight', 'Highlight'], ['white', 'Whiteout'], ['image', 'Photo']].map(([m, t]) => `<button class="btn alt" data-m="${m}">${t}</button>`).join('')}
      <label>Rang <input type="color" id="color" value="#000000"></label>
      <label>Size <input type="number" id="size" value="16" min="6" max="96" style="width:64px"></label>
      <button class="btn alt" id="undo">Undo</button><button class="btn" id="save">Save PDF</button>
      <input type="file" id="pic" accept="image/*" hidden></div>`;
    const setMode = m => { mode = m; ed.querySelectorAll('[data-m]').forEach(b => b.classList.toggle('on', b.dataset.m === m)); };
    setMode('text');
    ed.querySelectorAll('[data-m]').forEach(b => b.onclick = () => { setMode(b.dataset.m); if (b.dataset.m === 'image') $('#pic').click(); });
    $('#pic').onchange = async e => { if (e.target.files[0]) { picture = await loadImage(e.target.files[0]); say('Ab page par jahan photo lagani hai wahan drag kijiye.'); } e.target.value = ''; };

    function paint(ctx, it, k) { // k = canvas pixels per PDF point
      ctx.save();
      ctx.scale(k, k);
      if (it.type === 'text') {
        ctx.fillStyle = it.color; ctx.font = `${it.size}px Arial, sans-serif`; ctx.textBaseline = 'top';
        ctx.fillText(it.text, it.x, it.y);
      } else if (it.type === 'draw') {
        ctx.strokeStyle = it.color; ctx.lineWidth = it.width; ctx.lineCap = ctx.lineJoin = 'round';
        ctx.beginPath(); it.pts.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); ctx.stroke();
      } else if (it.type === 'image') {
        ctx.drawImage(it.img, it.x, it.y, it.w, it.h);
      } else {
        ctx.fillStyle = it.type === 'white' ? '#fff' : 'rgba(255,230,0,.4)';
        ctx.fillRect(it.x, it.y, it.w, it.h);
      }
      ctx.restore();
    }
    function redraw(p) {
      const ctx = p.view.getContext('2d');
      ctx.drawImage(p.back, 0, 0);
      p.items.forEach(it => paint(ctx, it, p.k));
      if (p.temp) paint(ctx, p.temp, p.k);
    }

    for (let n = 1; n <= pdf.numPages; n++) {
      say(`Page ${n}/${pdf.numPages}...`);
      const r = await renderPage(pdf, n, 1.5);
      const wrap = document.createElement('div');
      wrap.className = 'page';
      wrap.innerHTML = `<div class="pagebar"><span>Page ${n}</span><span><button data-a="up" title="Upar">&uarr;</button><button data-a="down" title="Neeche">&darr;</button><button data-a="rot">Ghumayein</button><button data-a="del">Delete</button></span></div>`;
      const view = newCanvas(r.canvas.width, r.canvas.height);
      wrap.appendChild(view); ed.appendChild(wrap);
      const p = { back: r.canvas, view, k: r.canvas.width / r.w, w: r.w, h: r.h, items: [], temp: null, rot: 0, del: false };
      pages.push(p); redraw(p);
      wrap.pageData = p;
      makeDraggable(wrap, $('.pagebar', wrap), () => {});

      $('.pagebar', wrap).onclick = e => {
        if (e.target.dataset.a === 'up' && wrap.previousElementSibling.classList.contains('page')) wrap.parentNode.insertBefore(wrap, wrap.previousElementSibling);
        if (e.target.dataset.a === 'down' && wrap.nextElementSibling) wrap.parentNode.insertBefore(wrap.nextElementSibling, wrap);
        if (e.target.dataset.a === 'del') { p.del = !p.del; wrap.classList.toggle('deleted', p.del); e.target.textContent = p.del ? 'Wapas laayein' : 'Delete'; }
        if (e.target.dataset.a === 'rot') { p.rot = (p.rot + 90) % 360; say(`Page ${n}: save karne par ${p.rot}° ghumega.`); }
      };

      const at = e => { const b = view.getBoundingClientRect(); return [(e.clientX - b.left) / b.width * p.w, (e.clientY - b.top) / b.height * p.h]; };
      let start = null;
      const add = it => { p.items.push(it); history.push(p); redraw(p); };
      view.style.touchAction = 'none';
      view.onpointerdown = e => {
        const [x, y] = at(e), color = $('#color').value, size = +$('#size').value || 16;
        if (mode === 'text') {
          setTimeout(() => { const text = prompt('Kya likhna hai?'); if (text) add({ type: 'text', x, y, text, color, size }); });
          return;
        }
        if (mode === 'image' && !picture) return say('Pehle "Photo" button se image chuniye.', true);
        view.setPointerCapture(e.pointerId);
        start = [x, y];
        if (mode === 'draw') p.temp = { type: 'draw', pts: [[x, y]], color, width: Math.max(1, size / 8) };
      };
      view.onpointermove = e => {
        if (!start) return;
        const [x, y] = at(e);
        if (mode === 'draw') p.temp.pts.push([x, y]);
        else p.temp = { type: mode, img: picture, x: Math.min(x, start[0]), y: Math.min(y, start[1]), w: Math.abs(x - start[0]), h: Math.abs(y - start[1]) };
        if (mode === 'image') p.temp.h = p.temp.w * picture.naturalHeight / picture.naturalWidth;
        redraw(p);
      };
      view.onpointerup = view.onpointercancel = () => {
        if (start && p.temp) { const t = p.temp; p.temp = null; add(t); }
        start = null;
      };
    }

    $('#undo').onclick = () => { const p = history.pop(); if (p) { p.items.pop(); redraw(p); } };
    $('#save').onclick = async () => {
      try {
        say('Save ho raha hai...');
        const doc = await PDFDocument.load(data), list = doc.getPages();
        for (const [i, p] of pages.entries()) {
          const page = list[i], angle = ((page.getRotation().angle % 360) + 360) % 360;
          if (p.items.length && !p.del) {
            const c = document.createElement('canvas'), k = Math.min(2.5, 4096 / Math.max(p.w, p.h));
            c.width = Math.round(p.w * k); c.height = Math.round(p.h * k);
            p.items.forEach(it => paint(c.getContext('2d'), it, k));
            const png = await doc.embedPng(await bytes(await toBlob(c, 'image/png')));
            /* map the upright on-screen view back onto a page that may be rotated or cropped */
            const box = page.getCropBox();
            const [x, y] = { 0: [0, 0], 90: [box.width, 0], 180: [box.width, box.height], 270: [0, box.height] }[angle];
            page.drawImage(png, { x: box.x + x, y: box.y + y, width: p.w, height: p.h, rotate: degrees(angle) });
          }
          page.setRotation(degrees((angle + p.rot) % 360));
        }
        for (let i = pages.length - 1; i >= 0; i--) if (pages[i].del) doc.removePage(i);
        if (!doc.getPageCount()) throw new Error('Saare page delete nahi kar sakte.');
        /* screen wale serial ke hisab se page */
        const order = [...ed.querySelectorAll('.page')].map(w => pages.indexOf(w.pageData)).filter(i => !pages[i].del);
        const keep = pages.map((p, i) => i).filter(i => !pages[i].del);
        let out = doc;
        if (order.join() !== keep.join()) {
          out = await PDFDocument.create();
          (await out.copyPages(doc, order.map(i => keep.indexOf(i)))).forEach(p => out.addPage(p));
        }
        await savePdf(out, base(file) + '-edited.pdf');
        ed.innerHTML = ''; $('#zone').hidden = false;
        say('Ho gaya! Download shuru ho gaya hai.\n' + DELETED);
      } catch (e) { console.error(e); say('Error: ' + e.message, true); }
    };
  }
}
