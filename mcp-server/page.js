  /* 一時リンクのページの動き。page.php が manual.js の関数と一緒に、ひとつの関数で包んで出力する。 */
  const form = document.getElementById('act'), msg = document.getElementById('msg'), prev = document.getElementById('prev');
  if (!form) return;
  const kind = form.dataset.kind, btn = form.querySelector('button'), file = form.querySelector('input[type=file]');
  const say = (t, c) => { msg.textContent = t; msg.className = c || ''; };
  const needX = ['import_manual', 'export_manual', 'download_import_template', 'export_transport'].includes(kind);
  let rows = null;
  if (MISSING.length && (needX || kind === 'initialize_data')) { btn.disabled = true; say('画面のプログラム（manual.js）と版が合っていないため、使えません。担当者に連絡してください。', 'e'); return; }
  if (needX && !xlsxOk()) { btn.disabled = true; say('Excelの部品を読み込めませんでした。', 'e'); return; }
  if (kind === 'initialize_data') rows = treeToRowsMeta(seedData());

  // Excelを選んだら、件数と大項目を見せてから実行できるようにする
  if (kind === 'import_manual') {
    btn.disabled = true;
    file.addEventListener('change', async () => {
      rows = null; btn.disabled = true; prev.textContent = ''; say('');
      if (!file.files[0]) return;
      try {
        const wb = XLSX.read(new Uint8Array(await file.files[0].arrayBuffer()), { type: 'array' });
        const sheet = wb.SheetNames.includes('登録') ? '登録' : wb.SheetNames[0];
        const roots = outlineToTree(XLSX.utils.sheet_to_json(wb.Sheets[sheet], { header: 1, defval: '' }));
        fillAuthor(roots, form.dataset.user);
        const n = countAll(roots);
        if (!n) { say('取り込める項目がありませんでした', 'e'); return; }
        rows = treeToRowsMeta(roots); btn.disabled = false;
        prev.textContent = `読み取った項目：${n}件（大項目：${roots.slice(0, 10).map((r) => r.title).join('、')}${roots.length > 10 ? ' ほか' : ''}）`;
      } catch (e) { say('Excelを読み込めませんでした：' + e.message, 'e'); }
    });
  }

  function save(name, text) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'application/json;charset=utf-8' }));
    a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }
  function deliver(d) {
    if (d.links) {
      const ul = document.getElementById('links');
      d.links.forEach((l) => { if (!/^(https?:|mailto:)/i.test(l.url)) return; const li = document.createElement('li'), a = document.createElement('a'); a.href = l.url; a.textContent = l.name; a.target = '_blank'; a.rel = 'noopener noreferrer'; li.append(a); ul.append(li); });
    }
    if (d.json) save(d.name, JSON.stringify(d.json, null, 2));
    if (d.xlsx === 'template') XLSX.writeFile(buildTemplateWorkbook(), '登録用ひな型.xlsx');
    if (d.xlsx === 'trip') { tripListData = d.items; session = { isAdmin: d.admin }; tripMonth = d.month; tripExcel(); }
    if (d.xlsx === 'manual') {
      const by = {}; d.nodes.forEach((n) => { by[n.id] = Object.assign(n, { children: [] }); });
      tree = []; d.nodes.forEach((n) => { (n.parent_id && by[n.parent_id] ? by[n.parent_id].children : tree).push(n); });
      const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(treeToOutlineAoa()), 'マニュアル');
      XLSX.writeFile(wb, `manual-${new Date().toISOString().slice(0, 10)}.xlsx`);
    }
  }
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault(); if (btn.disabled) return;
    const fd = new FormData(form); fd.append('csrf', form.dataset.csrf);
    if (rows) { fd.delete('file'); fd.append('rows', JSON.stringify(rows)); }
    btn.disabled = true; say('実行しています…');
    let r;
    try { r = await (await fetch(form.dataset.url, { method: 'POST', body: fd, headers: { 'X-Cbc-Action': '1' }, credentials: 'same-origin' })).json(); }
    catch (e) { say('結果を受け取れませんでした。実行されたかどうかを、画面で確認してください。', 'e'); return; }
    if (r.ok) {
      form.remove(); say(r.message, 'ok');
      if (r.data) { try { deliver(r.data); } catch (e) { say('ファイルを作れませんでした：' + e.message, 'e'); } }
      const p = document.createElement('p'); p.textContent = 'このページは閉じてかまいません。Claudeには「終わった」と伝えてください。'; msg.after(p);
      return;
    }
    say(r.error, 'e'); if (!r.over) btn.disabled = false;
    form.querySelectorAll('input[type=password]').forEach((i) => { i.value = ''; });
  });
