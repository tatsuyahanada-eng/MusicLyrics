/* ============================================================
   Case By Case — manual.js  v2
   ツリー型 作業マニュアル（チャットボット風ナビゲーション）
   サーバー(PHP+DB)接続時は「サーバーが唯一の正データ」で複数人共有。
   未接続時は localStorage で単体動作。Excel入出力・画像添付に対応。
   ============================================================ */
(() => {
  'use strict';

  const STORAGE_KEY = 'treeManual.data.v1';
  const OPEN_KEY = 'treeManual.openNodes.v1';
  // 各項目の「✨ AI要約」ボタンは無料枠のクォータ消費が大きいためオフ。
  // 「AIで探す」（検索）は影響しない。復活させたい場合は true に戻す。
  const AI_NODE_SUMMARY_ENABLED = false;

  /* ---------- utils ---------- */
  const $ = (sel, root = document) => root.querySelector(sel);
  const uid = () =>
    'n' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const esc = (s) =>
    String(s).replace(/[&<>"']/g, (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const AUTHOR_KEY = 'treeManual.author.v1';
  // 登録者名：ログイン中はアカウントの名前を自動採用（サーバー側も同じ値で確定する）。
  // 未ログイン（端末のみ表示）のときだけ、以前入力した名前にフォールバック。
  function authorName() {
    if (typeof session !== 'undefined' && session && session.name) return session.name;
    return (localStorage.getItem(AUTHOR_KEY) || '').trim();
  }

  function fmtTime(ms) {
    ms = Number(ms);
    if (!ms) return '';
    const d = new Date(ms);
    if (isNaN(d.getTime())) return '';
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}/${p(d.getMonth() + 1)}/${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  }
  // body 内のメディア種別（🖼 画像 / 📎 ファイル）
  function mediaFlag(body) {
    if (!body) return '';
    if (/<img\b/i.test(body) || /!\[[^\]]*\]\([^)]+\)/.test(body) || /\]\(\/?uploads\/[^)]+\.(png|jpe?g|gif|webp)\)/i.test(body)) return '🖼';
    if (/<a\b/i.test(body) || /\]\(\/?uploads\/[^)]+\)/.test(body) || /\]\(https?:\/\/[^)]+\)/.test(body)) return '📎';
    return '';
  }
  function nodeMetaText(node) {
    const parts = [];
    const by = node.updated_by || node.created_by;
    if (by) parts.push('✎ ' + by);
    const t = fmtTime(node.updated_at || node.created_at);
    if (t) parts.push(t);
    return parts.join(' · ');
  }
  // 階層の呼び名
  function depthLabel(level) {
    return level === 0 ? '大項目' : level === 1 ? '中項目' : '小項目';
  }
  // 本文末尾の「最終更新」「最終追記」薄枠スタンプ。更新（全文書き換え）と追記（先頭に足す）は
  // 別々の日時を持つので、両方あれば2つとも表示する。
  function editStampHtml(node) {
    const stamps = [];
    const t = fmtTime(node.updated_at || node.created_at);
    const by = node.updated_by || node.created_by;
    if (t || by) {
      const info = [t, by].filter(Boolean).join(' ・ ');
      stamps.push(`<span class="tm-editstamp"><span class="tm-editstamp-label">最終更新</span>${esc(info)}</span>`);
    }
    const at = fmtTime(node.appended_at);
    if (at) {
      const info = [at, node.appended_by].filter(Boolean).join(' ・ ');
      stamps.push(`<span class="tm-editstamp tm-editstamp-append"><span class="tm-editstamp-label">最終追記</span>${esc(info)}</span>`);
    }
    return stamps.join('');
  }

  /* ============================================================
     DATA
     node: { id, title, body, children: [] }
     ============================================================ */
  function seedData() {
    const n = (title, body, children = []) => ({ id: uid(), title, body, children });
    return [
      n('パソコンのトラブル', '', [
        n('起動しない', '', [
          n('電源が入らない',
            '# 対処手順\n- 電源ケーブルが正しく接続されているか確認します。\n- 電源ボタンを10秒ほど長押しして放電します。\n- 別のコンセントで試します。\n\n改善しない場合は情報システム担当へ連絡してください。'),
          n('画面が真っ暗のまま',
            '# 対処手順\n- モニターの電源と接続ケーブルを確認します。\n- 画面の明るさ設定を上げます。\n- 本体の電源ランプが点灯しているか確認します。'),
        ]),
        n('インターネットにつながらない',
          '# 対処手順\n- 無線／有線の接続状態を確認します。\n- ルーターを再起動します。\n- 他の端末でもつながらない場合は回線側の問題の可能性があります。'),
      ]),
      n('来客対応', '', [
        n('受付の基本の流れ',
          '# 受付手順\n1. 笑顔で挨拶し、会社名・お名前・ご用件を伺います。\n2. 担当者へ内線で連絡します。\n3. 応接室へご案内します。'),
        n('会議室の準備',
          '# 準備リスト\n- 人数分の椅子と資料を用意\n- プロジェクター／モニターの動作確認\n- お茶・お水の準備'),
      ]),
      n('備品・消耗品', '', [
        n('発注のしかた',
          '# 発注手順\n- 在庫が残りわずかになったら発注します。\n- 所定の発注フォームに記入します。\n- 上長の承認を得てから発注します。'),
      ]),
    ];
  }

  let tree = load();
  let openNodes = loadOpen();

  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const data = JSON.parse(raw);
        if (Array.isArray(data)) return data;
      }
    } catch (e) { /* fall through */ }
    const seeded = seedData();
    persist(seeded);
    return seeded;
  }
  function persist(data = tree) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(data)); return true; }
    catch (e) { return false; }
  }
  function loadOpen() {
    try { return new Set(JSON.parse(localStorage.getItem(OPEN_KEY) || '[]')); }
    catch (e) { return new Set(); }
  }
  function persistOpen() {
    try { localStorage.setItem(OPEN_KEY, JSON.stringify([...openNodes])); } catch (e) {}
  }

  /* ---------- tree helpers ---------- */
  function findPath(id, nodes = tree, acc = []) {
    for (const node of nodes) {
      const next = [...acc, node];
      if (node.id === id) return next;
      const deeper = findPath(id, node.children, next);
      if (deeper) return deeper;
    }
    return null;
  }
  function findNode(id) {
    const p = findPath(id);
    return p ? p[p.length - 1] : null;
  }
  // returns { parentArray, index }
  function locate(id, nodes = tree, parent = tree) {
    for (let i = 0; i < nodes.length; i++) {
      if (nodes[i].id === id) return { arr: nodes, index: i };
      const deeper = locate(id, nodes[i].children, nodes[i].children);
      if (deeper) return deeper;
    }
    return null;
  }

  /* ============================================================
     SERVER DATA LAYER
     サーバー(DB)接続時は「サーバーを唯一の正データ」とし、項目ごとに
     追加/更新/削除/並び替えする（丸ごと上書きしないので同時編集に強い）。
     未接続時は従来どおり localStorage で動作。
     ============================================================ */
  function buildTreeFromRows(rows) {
    const map = new Map();
    rows.forEach((r) => map.set(r.id, {
      id: r.id, title: r.title, body: r.body || '', children: [],
      created_by: r.created_by || '', updated_by: r.updated_by || '',
      updated_at: Number(r.updated_at) || 0, created_at: Number(r.created_at) || 0,
      appended_by: r.appended_by || '', appended_at: Number(r.appended_at) || 0,
      locked: !!r.locked, lock: r.lock || '',
      _p: r.parent_id || '', _o: Number(r.sort_order) || 0,
    }));
    const roots = [];
    map.forEach((n) => {
      const p = n._p && map.get(n._p);
      if (p && p !== n) p.children.push(n); else roots.push(n);
    });
    const clean = (arr) => {
      arr.sort((a, b) => a._o - b._o);
      arr.forEach((n) => { clean(n.children); delete n._o; delete n._p; });
    };
    clean(roots);
    return roots;
  }
  function rowsHash(rows) {
    return JSON.stringify(rows.map((r) => [r.id, r.parent_id, r.sort_order, r.title, r.body, r.locked ? 1 : 0]));
  }
  let lastTreeHash = '';
  function applyRows(rows) {
    tree = buildTreeFromRows(rows);
    persist();
    lastTreeHash = rowsHash(rows);
  }
  async function reloadFromServer() {
    const data = await apiCall('tree');
    applyRows(data.nodes || []);
    await reapplyUnlocks();
    await fetchPins(); // 共有ピンも取得（全端末で同じピンを表示）
  }

  const serverMode = () => serverAvailable && dbConnected;

  /* ---------- 閲覧ロック（項目パスワード） ---------- */
  const unlockPw = new Map();     // id -> 入力済みパスワード（この端末のセッション中のみ保持）
  const unlockedIds = new Set();  // この端末で解錠済みの項目ID（保存はしない）

  // 実際に「今ロックされて見えない」状態か（解錠済みなら false）
  function isLocked(node) { return !!(node && node.locked) && !unlockedIds.has(node.id); }

  function mergeUnlockRows(id, rows) {
    // サーバーから返ってきた解錠済みサブツリーを、現在のツリーに反映する
    const sub = buildTreeFromRows(rows || []);
    const target = findNode(id);
    if (!target) return;
    const fresh = sub.find((n) => n.id === id) || (sub.length ? sub[0] : null);
    if (fresh) { target.body = fresh.body; target.children = fresh.children; }
    unlockedIds.add(id);
  }

  async function reapplyUnlocks() {
    // ツリー再取得後、記憶しているパスワードで自動的に解錠し直す
    if (!unlockPw.size) return;
    unlockedIds.clear();
    for (let pass = 0; pass < 6; pass++) {
      let did = false;
      for (const [id, pw] of unlockPw) {
        const node = findNode(id);
        if (!node || isLocked(node) === false) continue;
        try {
          if (serverMode()) {
            const res = await apiCall('unlock', { method: 'POST', body: { id, password: pw } });
            if (res && res.nodes) { mergeUnlockRows(id, res.nodes); did = true; }
          } else {
            if (pw === node.lock) { unlockedIds.add(id); did = true; }
          }
        } catch (e) { if (/違います/.test(e.message)) unlockPw.delete(id); /* 変更された古いパスワードは試し続けない。他の失敗は次回に委ねる */ }
      }
      if (!did) break;
    }
  }

  async function ensureUnlocked(node) {
    if (!isLocked(node)) return true;
    // 既知パスワードで自動解錠を試す
    if (unlockPw.has(node.id)) {
      const pw = unlockPw.get(node.id);
      if (serverMode()) {
        try { const res = await apiCall('unlock', { method: 'POST', body: { id: node.id, password: pw } }); if (res && res.nodes) { mergeUnlockRows(node.id, res.nodes); return true; } } catch (_) { unlockPw.delete(node.id); }
      } else if (pw === node.lock) { unlockedIds.add(node.id); return true; }
    }
    let err = '';
    for (;;) {
      const pw = await askUnlock(node.title, err);
      if (pw == null) return false;
      if (serverMode()) {
        try {
          const res = await apiCall('unlock', { method: 'POST', body: { id: node.id, password: pw } });
          if (res && res.nodes) { mergeUnlockRows(node.id, res.nodes); unlockPw.set(node.id, pw); return true; }
          err = 'パスワードが違います。';
        } catch (e) { if (e.needLogin) return false; err = /違います/.test(e.message) ? 'パスワードが違います。' : e.message; }
      } else {
        if (pw === node.lock) { unlockedIds.add(node.id); unlockPw.set(node.id, pw); return true; }
        err = 'パスワードが違います。';
      }
    }
  }

  function lockFields(lockOpt) {
    // サーバー送信用の閲覧ロック指定。lockOpt 未指定なら変更なし。
    if (!lockOpt) return {};
    return { lock_enabled: lockOpt.enabled ? 1 : 0, lock: lockOpt.pw || '' };
  }
  async function opCreate(parentId, title, body, author, lockOpt) {
    const who = author != null ? author : authorName();
    if (serverMode()) {
      await apiCall('node_create', { method: 'POST', body: Object.assign({ parent_id: parentId || '', title, body, author: who }, lockFields(lockOpt)) });
      await reloadFromServer();
    } else {
      const now = Date.now();
      const newNode = { id: uid(), title, body, children: [], created_by: who, updated_by: who, created_at: now, updated_at: now, locked: false, lock: '' };
      if (lockOpt && lockOpt.enabled && lockOpt.pw) { newNode.lock = lockOpt.pw; newNode.locked = true; unlockPw.set(newNode.id, lockOpt.pw); unlockedIds.add(newNode.id); }
      if (parentId) { const p = findNode(parentId); if (p) p.children.push(newNode); }
      else tree.push(newNode);
      persist();
    }
  }
  async function opUpdate(id, title, body, author, lockOpt, updatedAt) {
    const who = author != null ? author : authorName();
    const ua = (typeof updatedAt === 'number' && updatedAt > 0) ? updatedAt : null;
    if (serverMode()) {
      const body2 = Object.assign({ id, title, body, author: who }, lockFields(lockOpt));
      if (ua) body2.updated_at = ua;
      // サーバーは、見出し・本文・閲覧ロックのどれも変わっていなければ
      // unchanged:true を返し、更新日時を動かさない（履歴に残さない）
      const res = await apiCall('node_update', { method: 'POST', body: body2 });
      await reloadFromServer();
      return { unchanged: !!(res && res.unchanged) };
    } else {
      const n = findNode(id);
      if (n) {
        // 見出しも本文も変わっていなければ、更新日時は動かさない
        // （開いて「保存」を押しただけで履歴の「更新」に出ないようにする）。
        // 更新日時を手で指定したときは、本人の意思なのでそのまま反映する。
        const lockChanging = !!(lockOpt && (!lockOpt.enabled !== !n.locked || (lockOpt.enabled && lockOpt.pw)));
        const bodyChanged = (n.title !== title) || ((n.body || '') !== (body || '')) || lockChanging;
        if (bodyChanged || ua) {
          n.updated_by = who || n.updated_by;
          n.updated_at = ua || Date.now();
        }
        n.title = title; n.body = body;
        if (lockOpt) {
          if (!lockOpt.enabled) { n.lock = ''; n.locked = false; unlockPw.delete(id); unlockedIds.delete(id); }
          else if (lockOpt.pw) { n.lock = lockOpt.pw; n.locked = true; unlockPw.set(id, lockOpt.pw); unlockedIds.add(id); }
          // enabled かつ pw 空 → 既存のロック状態・パスワードを維持（変更なし）
        }
        persist();
        return { unchanged: !bodyChanged && !ua };
      }
      persist();
    }
    return { unchanged: false };
  }
  // 「更新」（全文書き換え）とは別の「追記」：今の内容は書き換えず、新しい内容を先頭に足す。
  // updated_at は変えず、appended_at だけを進める（最終更新日と最終追記日を別々に表示するため）。
  async function opAppend(id, addBodyHtml, author) {
    const who = author != null ? author : authorName();
    if (serverMode()) {
      await apiCall('node_append', { method: 'POST', body: { id, body: addBodyHtml, author: who } });
      await reloadFromServer();
    } else {
      const n = findNode(id);
      if (n) {
        const at = Date.now();
        const stampWho = who ? ' ・ ' + esc(who) : '';
        const block = `<div class="tm-append-block"><div class="tm-append-stamp">&#128221; 追記：${fmtTime(at)}${stampWho}</div>${addBodyHtml}</div>`;
        n.body = block + (n.body || '');
        n.appended_by = who || n.appended_by;
        n.appended_at = at;
      }
      persist();
    }
  }
  async function opDelete(id) {
    if (serverMode()) {
      await apiCall('node_delete', { method: 'POST', body: { id } });
      await reloadFromServer();
    } else {
      const loc = locate(id); if (loc) loc.arr.splice(loc.index, 1); persist();
    }
  }
  async function opMove(id, dir) {
    if (serverMode()) {
      await apiCall('node_move', { method: 'POST', body: { id, dir } });
      await reloadFromServer();
    } else {
      const loc = locate(id);
      if (loc) { const j = loc.index + dir; if (j >= 0 && j < loc.arr.length) [loc.arr[loc.index], loc.arr[j]] = [loc.arr[j], loc.arr[loc.index]]; }
      persist();
    }
  }
  async function opReparent(id, parentId, beforeId) {
    if (serverMode()) {
      await apiCall('node_reparent', {
        method: 'POST',
        body: { id, parent_id: parentId || '', before_id: beforeId || '' },
      });
      await reloadFromServer();
    } else {
      const loc = locate(id);
      if (!loc) return;
      const [node] = loc.arr.splice(loc.index, 1);
      const targetArr = parentId ? ((findNode(parentId) || {}).children) : tree;
      if (!targetArr) { loc.arr.splice(loc.index, 0, node); return; } // 失敗時は戻す
      let idx = targetArr.length;
      if (beforeId) { const bi = targetArr.findIndex((x) => x.id === beforeId); if (bi >= 0) idx = bi; }
      targetArr.splice(idx, 0, node);
      persist();
    }
  }

  async function opReplaceAll(nodes) {
    if (serverMode()) {
      await apiCall('replace_all', { method: 'POST', body: { nodes: treeToRowsMeta(nodes) } });
      await reloadFromServer();
    } else {
      tree = nodes; persist();
    }
  }

  /* ============================================================
     BODY rendering (very small markdown-ish)
     ============================================================ */
  function safeUrl(u) {
    u = String(u).trim();
    if (/^(https?:\/\/|\/?uploads\/)/i.test(u)) return u;
    if (/^[\w./-]+\.(png|jpe?g|gif|webp)$/i.test(u)) return u;
    return null;
  }
  // 文字装飾（**太字** / [color=red]色[/color] / [big]/[small] 等）
  const COLOR_MAP = {
    red: '#ff5a6e', blue: '#4aa3ff', green: '#38d39f', yellow: '#ffd54a',
    cyan: '#3fe0e0', white: '#ffffff', gray: '#9fb4bd', orange: '#ff9f45', pink: '#ff7ac6',
  };
  function cssColor(c) {
    c = String(c).toLowerCase();
    if (COLOR_MAP[c]) return COLOR_MAP[c];
    if (/^#[0-9a-f]{3}$|^#[0-9a-f]{6}$/.test(c)) return c;
    return '#d8f3f4';
  }
  function fmtInline(html) {
    html = html.replace(/\*\*([^*\n]+?)\*\*/g, '<strong>$1</strong>');
    html = html.replace(/\[color=([#a-z0-9]+)\]([\s\S]*?)\[\/color\]/gi, (m, c, t) => `<span style="color:${cssColor(c)}">${t}</span>`);
    html = html.replace(/\[(xbig|big|small)\]([\s\S]*?)\[\/\1\]/gi, (m, s, t) => `<span class="tm-fs-${s.toLowerCase()}">${t}</span>`);
    return html;
  }

  /* ---------- HTML サニタイズ（共有される本文HTMLを安全に描画） ---------- */
  const ALLOWED_TAGS = {
    b: {}, strong: {}, i: {}, em: {}, u: {},
    span: { attrs: ['style'] }, font: { attrs: ['color', 'size'] },
    br: { void: true }, div: { attrs: ['style', 'class', 'data-ff', 'data-value'] }, p: { attrs: ['style'] },
    a: { attrs: ['href', 'style', 'class'] }, img: { attrs: ['src', 'style', 'class', 'alt', 'title'], void: true },
    // 本文に保存する入力欄（記入フォーム）。スクリプトは持てない安全な素の入力要素のみ許可。
    label: { attrs: ['class'] },
    input: { attrs: ['type', 'class', 'value', 'checked', 'placeholder', 'maxlength'], void: true },
    textarea: { attrs: ['class', 'rows', 'placeholder'] },
  };
  function sanitizeClass(v) {
    const allow = {
      'tm-filechip': 1, 'tm-body-img': 1,
      'tm-formfield': 1, 'tm-ff-label': 1, 'tm-ff-input': 1, 'tm-ff-cb': 1,
      'tm-append-block': 1, 'tm-append-stamp': 1,
      // 本文中の画像の見せ方（小さく置く／文章を横に回り込ませる）
      'tm-img-s': 1, 'tm-img-m': 1, 'tm-img-wrap': 1,
    };
    return String(v).split(/\s+/).filter((t) => allow[t]).join(' ');
  }
  function safeLinkUrl(u) {
    u = String(u).trim();
    return /^(https?:\/\/|\/?uploads\/|mailto:)/i.test(u) ? u : null;
  }
  function sanitizeStyle(style) {
    const allow = { color: 1, 'font-size': 1, 'font-weight': 1, 'text-decoration': 1, 'font-style': 1, 'background-color': 1, 'text-align': 1 };
    const out = [];
    String(style).split(';').forEach((decl) => {
      const i = decl.indexOf(':');
      if (i < 0) return;
      const prop = decl.slice(0, i).trim().toLowerCase();
      const val = decl.slice(i + 1).trim();
      if (!allow[prop]) return;
      if (/url\(|expression|javascript:|@import/i.test(val)) return;
      if (!/^[#a-zA-Z0-9.,%()\s-]+$/.test(val)) return;
      out.push(`${prop}:${val}`);
    });
    return out.join(';');
  }
  // 素のURLを安全に <a> 化（既に<a>内のテキストは対象外）
  function linkifyText(text) {
    const s = String(text);
    if (s.indexOf('http') < 0) return esc(s);
    let out = '';
    let last = 0;
    const re = /https?:\/\/[^\s<>"'）)】」』]+/g;
    let m;
    while ((m = re.exec(s))) {
      out += esc(s.slice(last, m.index));
      let url = m[0];
      const tm = url.match(/[.,!?;:、。]+$/); // 末尾の句読点はリンクから除外
      let tail = '';
      if (tm) { tail = url.slice(url.length - tm[0].length); url = url.slice(0, url.length - tm[0].length); }
      const safe = safeLinkUrl(url);
      out += safe
        ? `<a href="${esc(safe)}" target="_blank" rel="noopener">${esc(url)}</a>${esc(tail)}`
        : esc(m[0]);
      last = re.lastIndex;
    }
    out += esc(s.slice(last));
    return out;
  }
  // プレーンテキスト（メモ等の貼り付け）を改行を保ったHTMLに変換
  function plainToHtml(text) {
    const norm = String(text == null ? '' : text).replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    return norm.split('\n').map((l) => linkifyText(l) || '').join('<br>');
  }
  // 貼り付けHTMLを安全化（文字サイズ・色・太字などは保持、画像は除外＝画像は「画像を追加」から）
  function sanitizePastedHtml(html) {
    const clean = sanitizeHtml(html);
    const tmp = document.createElement('div');
    tmp.innerHTML = clean;
    tmp.querySelectorAll('img').forEach((im) => im.remove());
    return tmp.innerHTML;
  }
  function sanitizeInto(node, out, insideLink) {
    node.childNodes.forEach((child) => {
      if (child.nodeType === 3) { out.push(insideLink ? esc(child.nodeValue) : linkifyText(child.nodeValue)); return; }
      if (child.nodeType !== 1) return;
      const tag = child.tagName.toLowerCase();
      const spec = ALLOWED_TAGS[tag];
      if (!spec) {
        if (tag === 'script' || tag === 'style') return;
        sanitizeInto(child, out, insideLink); // 不許可タグは中身だけ残す
        return;
      }
      let attrs = '';
      (spec.attrs || []).forEach((a) => {
        let v = child.getAttribute(a);
        if (v == null) return;
        if (a === 'href') { v = safeLinkUrl(v); if (!v) return; }
        else if (a === 'src') { v = safeUrl(v); if (!v) return; }
        else if (a === 'class') { v = sanitizeClass(v); if (!v) return; }
        else if (a === 'style') { v = sanitizeStyle(v); if (!v) return; }
        else if (a === 'color') { v = cssColor(v); }
        else if (a === 'size') { if (!/^[1-7]$/.test(v)) return; }
        else if (a === 'type') { v = String(v).toLowerCase(); if (!/^(text|checkbox)$/.test(v)) return; }
        else if (a === 'checked') { v = 'checked'; }
        else if (a === 'rows') { if (!/^\d{1,3}$/.test(v)) return; }
        else if (a === 'maxlength') { if (!/^\d{1,4}$/.test(v)) return; }
        else if (a === 'data-ff') { if (!/^(text|textarea|check|time)$/.test(v)) return; }
        else if (a === 'data-value') { if (!/^\d{2}:\d{2}$/.test(v)) return; }
        attrs += ` ${a}="${esc(v)}"`;
      });
      if (tag === 'a') attrs += ' target="_blank" rel="noopener"';
      if (spec.void) { out.push(`<${tag}${attrs}>`); return; }
      // textarea は中身を「そのままの文字」として扱う（タグ化・リンク化しない）
      if (tag === 'textarea') { out.push(`<textarea${attrs}>${esc(child.textContent)}</textarea>`); return; }
      out.push(`<${tag}${attrs}>`);
      sanitizeInto(child, out, insideLink || tag === 'a');
      out.push(`</${tag}>`);
    });
  }
  function sanitizeHtml(html) {
    const tpl = document.createElement('template');
    tpl.innerHTML = String(html == null ? '' : html);
    const out = [];
    sanitizeInto(tpl.content, out);
    return out.join('');
  }
  // HTML本文をプレーンテキスト化（Excel出力・検索用）
  function htmlToPlain(html) {
    const s = String(html == null ? '' : html);
    if (!/<[a-z!/]/i.test(s)) return s; // 既にプレーン/旧記法
    let t = s.replace(/<\s*br\s*\/?>/gi, '\n').replace(/<\/(div|p|li|h[1-6])\s*>/gi, '\n');
    t = t.replace(/<[^>]+>/g, '');
    const ta = document.createElement('textarea');
    ta.innerHTML = t;
    t = ta.value;
    return t.replace(/\n{3,}/g, '\n\n').replace(/[ \t]+\n/g, '\n').trim();
  }
  // 本文がHTMLらしいか（新方式）／プレーン・旧記法か（レガシー）で描画を切替
  function looksLikeHtml(s) { return /<(b|strong|i|em|u|span|font|br|div|p|a|img)\b[^>]*>/i.test(String(s)); }
  function renderBody(text, opts) {
    const s = String(text == null ? '' : text);
    if (looksLikeHtml(s)) return sanitizeHtml(s);
    return renderLegacyBody(s, opts);
  }

  // opts.ordered = true のときだけ「1. 」で始まる行を番号付きリスト(<ol>)にする。
  // 既定はオフ。項目本文の見え方を変えないため、AIの回答表示など明示した場所だけで有効にする。
  function renderLegacyBody(text, opts) {
    const ordered = !!(opts && opts.ordered);
    const lines = String(text).replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
    let html = '';
    let inList = false;
    let inOl = false;
    let para = [];
    const closeList = () => {
      if (inList) { html += '</ul>'; inList = false; }
      if (inOl) { html += '</ol>'; inOl = false; }
    };
    // 連続した通常行は1段落にまとめ、改行(Enter)は<br>で表示。空行で段落を分ける。
    const flushPara = () => { if (para.length) { html += `<p>${para.join('<br>')}</p>`; para = []; } };
    // [ラベル](URL) のリンク と 素のURL を安全にリンク化
    const inline = (raw) => {
      let out = '';
      let last = 0;
      const re = /\[([^\]]+)\]\(([^)]+)\)|(https?:\/\/[^\s]+)/g;
      let m;
      while ((m = re.exec(raw))) {
        out += esc(raw.slice(last, m.index));
        if (m[1] !== undefined) {
          const u = safeUrl(m[2]);
          out += u
            ? `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(m[1])}</a>`
            : esc(m[0]);
        } else {
          out += `<a href="${esc(m[3])}" target="_blank" rel="noopener">${esc(m[3])}</a>`;
        }
        last = re.lastIndex;
      }
      out += esc(raw.slice(last));
      return fmtInline(out);
    };

    for (const raw of lines) {
      const line = raw.trimEnd();
      const img = line.match(/^!\[([^\]]*)\]\(([^)]+)\)\s*$/);
      if (img) {
        flushPara(); closeList();
        const u = safeUrl(img[2]);
        if (u) html += `<img class="tm-body-img" src="${esc(u)}" alt="${esc(img[1])}" loading="lazy">`;
      } else if (/^#{1,3}\s+/.test(line)) {
        flushPara(); closeList();
        html += `<h3>${inline(line.replace(/^#{1,3}\s+/, ''))}</h3>`;
      } else if (ordered && /^\d+[.)]\s+/.test(line)) {
        flushPara();
        if (inList) { html += '</ul>'; inList = false; }
        if (!inOl) { html += '<ol>'; inOl = true; }
        // 番号は <ol> が振り直すので、書かれていた番号は取り除く
        html += `<li>${inline(line.replace(/^\d+[.)]\s+/, ''))}</li>`;
      } else if (/^[-*]\s+/.test(line)) {
        flushPara();
        if (inOl) { html += '</ol>'; inOl = false; }
        if (!inList) { html += '<ul>'; inList = true; }
        html += `<li>${inline(line.replace(/^[-*]\s+/, ''))}</li>`;
      } else if (line.trim() === '') {
        flushPara(); closeList();
      } else {
        closeList();
        para.push(inline(line));
      }
    }
    flushPara(); closeList();
    return html;
  }

  /* ============================================================
     NAVIGATION (chat) MODE
     ============================================================ */
  const chatLog = $('#chatLog');
  const choiceDock = $('#choiceDock');
  const navAddDock = $('#navAddDock');
  const breadcrumbBar = $('#breadcrumbBar');
  const backBtn = $('#backBtn');
  const restartBtn = $('#restartBtn');
  const backBtnTop = $('#backBtnTop');
  const restartBtnTop = $('#restartBtnTop');
  const remainHint = $('#remainHint');

  /* ---------- ピン留め（よく使う項目をTOPに固定・サーバーで全端末共有） ---------- */
  const PIN_KEY = 'treeManual.pins.v1'; // オフライン表示用のローカルキャッシュ
  let pins = loadPinsCache();
  function loadPinsCache() {
    try { const a = JSON.parse(localStorage.getItem(PIN_KEY) || '[]'); return Array.isArray(a) ? a.filter((x) => typeof x === 'string') : []; }
    catch (_) { return []; }
  }
  function savePinsCache() { try { localStorage.setItem(PIN_KEY, JSON.stringify(pins)); } catch (_) {} }
  function isPinned(id) { return pins.indexOf(id) >= 0; }
  // サーバーから共有ピンを取得（全端末で同じピンが見える）
  async function fetchPins() {
    if (!serverMode()) return;
    try {
      const d = await apiCall('pins_get');
      let arr = [];
      try { arr = JSON.parse(d.pins || '[]'); } catch (_) { arr = []; }
      if (Array.isArray(arr)) { pins = arr.filter((x) => typeof x === 'string'); savePinsCache(); }
    } catch (_) { /* 取得できなければローカルキャッシュのまま */ }
  }
  // サーバーへ共有ピンを保存
  async function pushPins() {
    savePinsCache();
    if (!serverMode()) { syncMsg('サーバー未接続のため、ピンはこの端末のみ保存されました', true); return; }
    try { await apiCall('pins_set', { method: 'POST', body: { pins } }); }
    catch (e) { syncMsg('ピンの共有保存に失敗：' + e.message, true); }
  }
  function togglePin(id) {
    const i = pins.indexOf(id);
    if (i >= 0) pins.splice(i, 1); else pins.push(id);
    pushPins(); // ローカル保存＋サーバー共有
  }

  /* ---------- 記入内容の一覧（別ポップアップ・コピー用） ---------- */
  function hasFormFields(body) { return /class="tm-formfield"|data-ff=/.test(String(body || '')); }
  // 入力欄のラベルが空のときは、欄のすぐ上（直前）にある本文テキストを項目名として使う。
  // 文書順で1つずつ前のノードへ遡り（入れ子・段落分割・空行をまたいでも拾える）、
  // 別の記入欄に達したらそこで打ち切る（＝その欄の直前に書かれた名前だけを採用）。
  function precedingLabel(ff) {
    const root = ff.closest('.tm-content-body');
    if (!root) return '';
    const prev = (n) => {
      if (n === root) return null;
      if (n.previousSibling) { let p = n.previousSibling; while (p.lastChild) p = p.lastChild; return p; }
      return n.parentNode;
    };
    let n = prev(ff);
    let steps = 0;
    while (n && n !== root && steps < 400) {
      steps++;
      if (n.nodeType === 1 && n.classList && n.classList.contains('tm-formfield')) break;
      if (n.nodeType === 1 && n.closest && n.closest('.tm-formfield')) break;
      if (n.nodeType === 3) {
        const par = n.parentNode;
        const inField = par && par.closest && par.closest('.tm-formfield');
        if (!inField) {
          const s = n.nodeValue.replace(/\u00a0/g, ' ').replace(/[\uFF1A:\s]+$/, '').trim();
          if (s) return s.split('\n').pop().replace(/[\uFF1A:\s]+$/, '').trim();
        }
      }
      n = prev(n);
    }
    return '';
  }
  // 現在表示中（案内画面）の記入欄から、今入力されている値を集める（DOMを書き換えない＝入力は保持）
  function collectFieldValues() {
    const out = [];
    chatLog.querySelectorAll('.tm-content-body .tm-formfield').forEach((ff) => {
      const kind = ff.getAttribute('data-ff') || (ff.querySelector('.tm-ff-cb') ? 'check' : (ff.querySelector('textarea') ? 'textarea' : 'text'));
      const labelEl = ff.querySelector('.tm-ff-label');
      let label = labelEl ? labelEl.textContent.replace(/[\uFF1A:\s]+$/, '').trim() : '';
      if (!label) label = precedingLabel(ff); // ラベル未入力なら直前の本文を名前に使う
      if (!label) label = '記入欄' + (out.length + 1); // それも無ければ通し番号
      if (kind === 'check') {
        const cb = ff.querySelector('.tm-ff-cb');
        out.push({ label, kind, checked: !!(cb && cb.checked) });
      } else if (kind === 'time') {
        const h = ff.querySelector('.tm-ff-hour'), m = ff.querySelector('.tm-ff-min');
        out.push({ label, kind, value: (h && h.value && m && m.value) ? (h.value + ':' + m.value) : '' });
      } else {
        const valEl = ff.querySelector('.tm-ff-input');
        out.push({ label, kind, value: valEl ? valEl.value : '' });
      }
    });
    return out;
  }
  const fieldListDialog = $('#fieldListDialog');
  let fieldListItems = []; // 直近に一覧表示した内容（印刷ボタンで再利用する）
  function openFieldList() {
    if (!fieldListDialog) return;
    const items = collectFieldValues();
    fieldListItems = items;
    const bodyEl = $('#fieldListBody');
    if (bodyEl) {
      bodyEl.innerHTML = items.length ? items.map((it) => {
        let val;
        if (it.kind === 'check') val = it.checked ? '<span class="tm-list-check">&#9745; チェック済み</span>' : '<span class="tm-list-empty">□ 未チェック</span>';
        else val = (it.value && it.value.trim()) ? esc(it.value) : '<span class="tm-list-empty">（未入力）</span>';
        return `<div class="tm-list-row"><span class="tm-list-label">${esc(it.label || '（ラベルなし）')}</span><span class="tm-list-value">${val}</span></div>`;
      }).join('') : '<p class="tm-list-empty">この画面には記入欄がありません。</p>';
    }
    // コピー用テキスト（ラベル：値）
    const text = items.map((it) => {
      let v;
      if (it.kind === 'check') v = it.checked ? 'チェック済み' : '未チェック';
      else v = it.value || '';
      return (it.label || '') + '：' + v;
    }).join('\n');
    const ta = $('#fieldListText'); if (ta) ta.value = text;
    const msg = $('#fieldListMsg'); if (msg) msg.textContent = '';
    listOpen = true;
    fieldListDialog.showModal();
    syncTrap();
  }
  if (fieldListDialog) {
    fieldListDialog.addEventListener('close', () => { listOpen = false; syncTrap(); });
    const cl = $('#fieldListClose'); if (cl) cl.addEventListener('click', () => fieldListDialog.close());
    const cp = $('#fieldListCopy'); if (cp) cp.addEventListener('click', async () => {
      const ta = $('#fieldListText'); const msg = $('#fieldListMsg');
      if (!ta) return;
      let ok = false;
      try { await navigator.clipboard.writeText(ta.value); ok = true; }
      catch (_) { try { ta.focus(); ta.select(); ok = document.execCommand('copy'); } catch (__) { ok = false; } }
      if (msg) msg.textContent = ok ? 'コピーしました。' : 'コピーできませんでした。テキストを選択してコピーしてください。';
    });
    const pr = $('#fieldListPrint'); if (pr) pr.addEventListener('click', printFieldList);
  }
  // 印刷する「引継ぎメモ」1枚ぶんのHTML（受付者名・印刷日時つき）を組み立てる。
  // 外部のCSSや画像を一切参照しない、それだけで完結した内容にする。
  function handoverPrintHtml() {
    const rows = fieldListItems.length ? fieldListItems.map((it) => {
      let val;
      if (it.kind === 'check') val = it.checked ? '☑ チェック済み' : '□ 未チェック';
      else val = (it.value && it.value.trim()) ? it.value : '（未入力）';
      return `<tr><th>${esc(it.label || '（ラベルなし）')}</th><td>${esc(val)}</td></tr>`;
    }).join('') : '<tr><td colspan="2">記入欄がありません。</td></tr>';
    return `<!doctype html><html lang="ja"><head><meta charset="utf-8">
<title>引継ぎメモ</title>
<style>
  /* A4いっぱいに文字や罫線が張り付くと読みにくいため、用紙の余白に加えて
     本文側にも「帯（.sheet）」として余白を持たせ、実際に使う横幅を
     A4の印字可能幅より少し狭く（172mm）して中央に置く。 */
  @page { size: A4; margin: 16mm 14mm; }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; }
  body { background: #fff; color: #1a1a1a;
    font-family: "Yu Gothic", YuGothic, "Hiragino Kaku Gothic ProN", Meiryo, sans-serif;
    -webkit-print-color-adjust: exact; print-color-adjust: exact; color-adjust: exact; }
  .sheet { max-width: 172mm; margin: 0 auto; }
  .head { display: flex; align-items: baseline; justify-content: space-between;
    border-bottom: 2px solid #222; padding-bottom: 8px; margin-bottom: 2px; }
  .head-label { font-size: 10px; letter-spacing: 3px; color: #888; }
  .t { font-size: 21px; font-weight: 700; margin: 0; letter-spacing: 2px; }
  .meta { display: flex; gap: 22px; font-size: 12px; color: #333;
    background: #f4f4f4; border: 1px solid #ddd; border-radius: 3px;
    padding: 8px 14px; margin: 14px 0 18px; }
  .meta-k { display: block; font-size: 10px; letter-spacing: 1px; color: #888; }
  .meta-v { display: block; font-size: 13px; font-weight: 700; color: #111; margin-top: 2px; }
  table { width: 100%; table-layout: fixed; border-collapse: collapse; font-size: 13px; }
  th, td { border: 1px solid #bbb; padding: 8px 12px; text-align: left; vertical-align: top;
    break-inside: avoid; }
  th { width: 32%; background: #f0f0f0; font-weight: 700; }
  td { white-space: pre-wrap; word-break: break-word; }
</style>
</head><body>
  <div class="sheet">
    <div class="head">
      <div>
        <div class="head-label">HANDOVER MEMO</div>
        <div class="t">引継ぎメモ</div>
      </div>
    </div>
    <div class="meta">
      <div><span class="meta-k">受付者</span><span class="meta-v">${esc(authorName() || '—')}</span></div>
      <div><span class="meta-k">印刷日時</span><span class="meta-v">${esc(fmtTime(Date.now()))}</span></div>
    </div>
    <table><tbody>${rows}</tbody></table>
  </div>
</body></html>`;
  }
  // 別ウィンドウを開いて印刷する（iframeが使えなかったときの予備）
  function printViaWindow(html) {
    const win = window.open('', '_blank');
    if (!win) {
      // ポップアップがブロックされている。閉じた一覧を開き直して、その場で理由を伝える。
      if (fieldListDialog && !fieldListDialog.open) { try { fieldListDialog.showModal(); listOpen = true; syncTrap(); } catch (_) {} }
      const msg = $('#fieldListMsg');
      if (msg) msg.textContent = '印刷用の画面を開けませんでした。ブラウザのポップアップの許可をご確認ください。';
      return;
    }
    win.document.open(); win.document.write(html); win.document.close();
    setTimeout(() => { try { win.focus(); win.print(); } catch (_) {} }, 120);
  }
  // 記入内容の一覧を「引継ぎメモ」として印刷する。
  // 印刷は環境差が大きいため、確実に動く順に手を打つ：
  //   1) 開いている一覧ポップアップ（<dialog>）を先に閉じる
  //      … ダイアログの ::backdrop が印刷結果を覆ってしまう不具合を避けるため
  //   2) 画面外の <iframe> に内容だけを書き出し、その iframe を印刷する
  //      … 別ウィンドウと違いポップアップブロックの影響を受けず、
  //        ホーム画面に追加したアプリ（PWA）の中でも動く
  //   3) それも駄目なときだけ、別ウィンドウを開いて印刷する
  function printFieldList() {
    const html = handoverPrintHtml();
    if (fieldListDialog && fieldListDialog.open) { try { fieldListDialog.close(); } catch (_) {} }
    let f = null;
    try {
      const old = document.getElementById('tmPrintFrame');
      if (old) old.remove(); // 前回ぶんは、次に印刷するこのタイミングまで残しておく
      f = document.createElement('iframe');
      f.id = 'tmPrintFrame';
      f.setAttribute('aria-hidden', 'true');
      f.style.cssText = 'position:fixed; right:0; bottom:0; width:1px; height:1px; opacity:0; border:0;';
      document.body.appendChild(f);
      const doc = f.contentWindow && f.contentWindow.document;
      if (!doc) throw new Error('印刷用フレームを作れませんでした');
      doc.open(); doc.write(html); doc.close();
      setTimeout(() => {
        try { f.contentWindow.focus(); f.contentWindow.print(); }
        catch (_) { printViaWindow(html); }
      }, 120);
    } catch (_) {
      if (f) { try { f.remove(); } catch (__) {} }
      printViaWindow(html);
    }
  }

  /* ---------- AI要約（Gemini・サーバー経由） ---------- */
  let aiOpen = false;             // AI要約ダイアログ表示中
  let lastAiSummaryText = '';
  const aiSummaryDialog = $('#aiSummaryDialog');
  async function openAiSummary(id) {
    if (!aiSummaryDialog) return;
    const node = findNode(id);
    const forEl = $('#aiSummaryFor'), bodyEl = $('#aiSummaryBody'), msg = $('#aiSummaryMsg');
    if (forEl) forEl.textContent = node ? '対象：' + node.title : '';
    if (bodyEl) bodyEl.textContent = '要約を作成中…';
    if (msg) msg.textContent = '';
    lastAiSummaryText = '';
    aiOpen = true;
    aiSummaryDialog.showModal();
    syncTrap();
    try {
      const d = await apiCall('ai_summarize', { method: 'POST', body: { id } });
      lastAiSummaryText = (d.summary || '').trim();
      if (bodyEl) bodyEl.textContent = lastAiSummaryText || '（要約を取得できませんでした）';
    } catch (e) {
      if (bodyEl) bodyEl.textContent = 'AI要約に失敗しました：' + e.message;
    }
  }
  // 修正画面のAI ON/OFFトグルの表示を状態に合わせて更新
  function updateAiToggleUI() {
    const chk = $('#aiToggle'), hint = $('#aiToggleHint'), state = $('#aiState');
    if (chk) chk.checked = aiOn;
    if (state) { state.textContent = aiOn ? 'ON' : 'OFF'; state.classList.toggle('is-on', aiOn); }
    if (hint) {
      hint.textContent = hasGemini
        ? 'サーバーにAPIキーが設定済みです。ONにすると「AIで探す」（検索）が使えます。'
        : 'サーバーにAPIキー（config.php の GEMINI_API_KEY）を設定すると使用可能になります。ONにしても、キー未設定のうちはAI検索は使えません。';
    }
  }
  { const chk = $('#aiToggle'); if (chk) chk.addEventListener('change', async () => {
    const want = chk.checked;
    aiOn = want;
    aiEnabled = hasGemini && aiOn;
    try {
      await apiCall('ai_set_enabled', { method: 'POST', body: { on: want } });
      syncMsg(want ? 'AI機能をONにしました' : 'AI機能をOFFにしました（AIボタンを非表示）');
    } catch (e) {
      // 失敗したら表示を戻す
      aiOn = !want; chk.checked = aiOn; aiEnabled = hasGemini && aiOn;
      syncMsg('AI設定の保存に失敗：' + e.message, true);
    }
    updateAiToggleUI();
    refreshAiIndexUI();
  }); }

  /* ---------- 意味検索の索引（管理者のみ・修正画面） ----------
     各項目の内容をベクトル化して保存しておくと、検索時は質問文だけをAIに送れば済むため大幅に速くなる。
     項目の追加・編集ぶんは検索時に自動で作り直されるので、ここを押すのは基本的に最初の1回だけ。 */
  let aiIndexBusy = false;
  function setAiIndexState(text, cls) {
    const el = $('#aiIndexState'); if (!el) return;
    el.textContent = text;
    el.classList.toggle('is-ok', cls === 'ok');
    el.classList.toggle('is-warn', cls === 'warn');
  }
  async function refreshAiIndexUI() {
    const box = $('#aiIndexBox'); if (!box) return;
    // 管理者かつAIが使える状態のときだけ表示する（一般利用者には関係のない設定のため）
    const show = !!(serverMode() && session && session.isAdmin && hasGemini && aiOn);
    box.hidden = !show;
    if (!show || aiIndexBusy) return;
    try {
      const d = await apiCall('ai_index_status');
      const total = Number(d.total) || 0, stale = Number(d.stale) || 0;
      if (total === 0) setAiIndexState('項目がまだありません', '');
      else if (stale === 0) setAiIndexState(`✔ 作成済み（${total}件）`, 'ok');
      else setAiIndexState(`未作成・要更新が ${stale} 件（全 ${total} 件）`, 'warn');
    } catch (e) { setAiIndexState('状況を取得できませんでした', 'warn'); }
  }
  { const btn = $('#aiIndexBtn'); if (btn) btn.addEventListener('click', async () => {
    if (aiIndexBusy) return;
    aiIndexBusy = true;
    btn.disabled = true;
    const bar = $('#aiIndexBar'), fill = $('#aiIndexBarFill');
    if (bar) bar.hidden = false;
    if (fill) fill.style.width = '0%';
    try {
      // 一度に全部作るとタイムアウトするため、少しずつ進めて残りが0になるまで繰り返す。
      let firstTotal = null, guard = 0;
      for (;;) {
        const d = await apiCall('ai_index_build', { method: 'POST', body: { limit: 50 } });
        const remaining = Number(d.remaining) || 0, done = Number(d.done) || 0;
        if (firstTotal === null) firstTotal = remaining + done;
        const finished = Math.max(0, firstTotal - remaining);
        if (fill && firstTotal > 0) fill.style.width = Math.round((finished / firstTotal) * 100) + '%';
        setAiIndexState(`作成中… ${finished} / ${firstTotal}`, '');
        if (remaining <= 0) break;
        if (done <= 0) break;            // 進まなくなったら打ち切る（無限ループ防止）
        if (++guard > 200) break;        // 念のための上限
      }
      if (fill) fill.style.width = '100%';
      syncMsg('AI検索の索引を作成しました');
    } catch (e) {
      syncMsg('索引の作成に失敗：' + e.message, true);
      setAiIndexState('作成に失敗しました', 'warn');
    }
    aiIndexBusy = false;
    btn.disabled = false;
    setTimeout(() => { const b = $('#aiIndexBar'); if (b) b.hidden = true; refreshAiIndexUI(); }, 600);
  }); }

  function updateInvToggleUI() {
    const chk = $('#invToggle'), state = $('#invState');
    if (chk) chk.checked = invOn;
    if (state) { state.textContent = invOn ? 'ON' : 'OFF'; state.classList.toggle('is-on', invOn); }
  }
  { const chk = $('#invToggle'); if (chk) chk.addEventListener('change', async () => {
    const want = chk.checked;
    invOn = want;
    try {
      await apiCall('inv_set_enabled', { method: 'POST', body: { on: want } });
      syncMsg(want ? '在庫管理を表示にしました' : '在庫管理を非表示にしました');
      renderNav();
    } catch (e) {
      invOn = !want; chk.checked = invOn;
      syncMsg('在庫管理の表示設定の保存に失敗：' + e.message, true);
    }
    updateInvToggleUI();
  }); }

  function updateTripToggleUI() {
    const chk = $('#tripToggle'), state = $('#tripState');
    if (chk) chk.checked = tripOn;
    if (state) { state.textContent = tripOn ? 'ON' : 'OFF'; state.classList.toggle('is-on', tripOn); }
  }
  { const chk = $('#tripToggle'); if (chk) chk.addEventListener('change', async () => {
    const want = chk.checked;
    tripOn = want;
    try {
      await apiCall('trip_set_enabled', { method: 'POST', body: { on: want } });
      syncMsg(want ? '交通費精算を表示にしました' : '交通費精算を非表示にしました');
      renderNav();
    } catch (e) {
      tripOn = !want; chk.checked = tripOn;
      syncMsg('交通費精算の表示設定の保存に失敗：' + e.message, true);
    }
    updateTripToggleUI();
    updateSessionUI();
  }); }

  /* ---------- ヘッダーロゴ（表示ON/OFF・画像の入れ替え。全端末共有・管理者のみ） ---------- */
  // ヘッダー左上と、ログイン画面の実際の画像表示に反映する
  function applyBrandLogo() {
    const img = $('#brandLogo'); if (!img) return;
    if (logoOn && logoUrl) { img.src = logoUrl; img.hidden = false; } else { img.hidden = true; }
    // ログイン画面：ロゴが設定されていればそれを表示し、未設定時は汎用アイコンで代替する
    const lImg = $('#loginLogo'), lFallback = $('#loginLogoFallback');
    if (lImg && lFallback) {
      if (logoOn && logoUrl) { lImg.src = logoUrl; lImg.hidden = false; lFallback.hidden = true; }
      else { lImg.hidden = true; lFallback.hidden = false; }
    }
  }
  // 修正画面のロゴON/OFFトグルと、現在の画像プレビューの表示を更新
  function updateLogoToggleUI() {
    const chk = $('#logoToggle'), state = $('#logoState');
    if (chk) chk.checked = logoOn;
    if (state) { state.textContent = logoOn ? 'ON' : 'OFF'; state.classList.toggle('is-on', logoOn); }
    const pv = $('#logoPreview');
    if (pv) { if (logoUrl) { pv.src = logoUrl; pv.hidden = false; } else { pv.hidden = true; } }
  }
  { const chk = $('#logoToggle'); if (chk) chk.addEventListener('change', async () => {
    const want = chk.checked;
    logoOn = want;
    try {
      await apiCall('logo_set_enabled', { method: 'POST', body: { on: want } });
      applyBrandLogo();
    } catch (e) {
      logoOn = !want; chk.checked = logoOn;
      const m = $('#logoMsg'); if (m) { m.textContent = 'ロゴ表示設定の保存に失敗：' + e.message; m.style.color = 'var(--tm-danger)'; }
    }
    updateLogoToggleUI();
  }); }
  { const b = $('#logoChangeBtn'); const f = $('#logoFile'); if (b && f) b.addEventListener('click', () => f.click()); }
  { const f = $('#logoFile'); if (f) f.addEventListener('change', async () => {
    const file = f.files[0]; if (!file) return;
    const m = $('#logoMsg');
    if (m) { m.style.color = ''; m.textContent = 'アップロード中…'; }
    try {
      const fd = new FormData();
      fd.append('file', file);
      const headers = {};
      const tok = apiToken(); if (tok) headers['X-Api-Token'] = tok;
      if (userToken()) headers['X-User-Token'] = userToken();
      const res = await fetch(`${API}?action=upload`, { method: 'POST', headers, body: fd });
      const data = await res.json();
      if (!res.ok || data.ok === false) throw new Error(data.error || ('HTTP ' + res.status));
      if (!data.is_image) throw new Error('画像ファイルを選んでください');
      await apiCall('logo_set_url', { method: 'POST', body: { url: data.url } });
      logoUrl = data.url;
      logoOn = true; // 画像を選んだら、そのまま表示ONにする
      applyBrandLogo();
      updateLogoToggleUI();
      if (m) m.textContent = 'ロゴ画像を切り替えました';
    } catch (e) {
      if (m) { m.style.color = 'var(--tm-danger)'; m.textContent = 'アップロードに失敗：' + e.message; }
    } finally { f.value = ''; }
  }); }

  /* ---------- 自動バックアップの方法（'access'=アプリ利用時 / 'cron'=サーバーのcronのみ。全端末共有・管理者のみ） ---------- */
  function updateBackupModeUI() {
    const a = $('#backupModeAccess'), c = $('#backupModeCron');
    if (a) a.checked = (backupMode === 'access');
    if (c) c.checked = (backupMode === 'cron');
  }
  { const group = document.querySelectorAll('input[name="backupMode"]'); group.forEach((r) => r.addEventListener('change', async (e) => {
    if (!e.target.checked) return;
    const want = e.target.value === 'cron' ? 'cron' : 'access';
    const prev = backupMode;
    backupMode = want;
    const m = $('#backupModeMsg');
    try {
      await apiCall('backup_set_mode', { method: 'POST', body: { mode: want } });
      if (m) { m.style.color = ''; m.textContent = want === 'cron' ? 'サーバーのcronだけに任せる設定にしました。' : 'アプリを開いたときに作成する設定にしました。'; }
    } catch (err) {
      backupMode = prev;
      if (m) { m.style.color = 'var(--tm-danger)'; m.textContent = '設定の保存に失敗：' + err.message; }
    }
    updateBackupModeUI();
  })); }

  if (aiSummaryDialog) {
    aiSummaryDialog.addEventListener('close', () => { aiOpen = false; syncTrap(); });
    const cl = $('#aiSummaryClose'); if (cl) cl.addEventListener('click', () => aiSummaryDialog.close());
    const cp = $('#aiSummaryCopy'); if (cp) cp.addEventListener('click', async () => {
      const msg = $('#aiSummaryMsg');
      if (!lastAiSummaryText) { if (msg) msg.textContent = 'コピーする要約がありません。'; return; }
      let ok = false;
      try { await navigator.clipboard.writeText(lastAiSummaryText); ok = true; }
      catch (_) { ok = false; }
      if (msg) msg.textContent = ok ? 'コピーしました。' : 'コピーできませんでした。テキストを選択してコピーしてください。';
    });
  }

  // navPath: array of node ids representing current descent (empty = root)
  let navPath = [];
  let navReorder = false; // 案内モードの簡易並べ替えモード
  let invOpen = false;    // 在庫管理ビューを開いているか
  let tripOpen = false;   // 交通費ビューを開いているか
  let searchOpen = false; // 検索ダイアログを開いているか
  let updatesOpen = false; // 更新履歴ダイアログを開いているか
  let helpOpen = false;    // 使い方ダイアログを開いているか
  let listOpen = false;    // 記入内容の一覧ダイアログを開いているか

  function currentChildren() {
    if (navPath.length === 0) return tree;
    const node = findNode(navPath[navPath.length - 1]);
    return node ? node.children : [];
  }

  function renderBreadcrumb() {
    let crumbs = `<span class="tm-crumb ${navPath.length ? '' : 'is-current'}" data-crumb-home>TOP</span>`;
    let cursor = tree;
    for (const id of navPath) {
      const node = cursor.find((x) => x.id === id);
      if (!node) break;
      const isCur = id === navPath[navPath.length - 1];
      crumbs += `<span class="tm-crumb-sep">&#8250;</span>` +
        `<span class="tm-crumb ${isCur ? 'is-current' : ''}" data-crumb="${node.id}">${esc(node.title)}</span>`;
      cursor = node.children;
    }
    breadcrumbBar.innerHTML = crumbs;
  }

  function categoryTile(c, i) {
    const count = (c.children || []).length;
    const flag = mediaFlag(c.body);
    const locked = isLocked(c);
    const sub = locked ? '要パスワード' : (count ? `${count} 項目` : (c.body && c.body.trim() ? '内容あり' : '未登録'));
    return `<button class="tm-cat-tile${locked ? ' is-locked' : ''}" data-goto="${c.id}">
      <span class="tm-cat-no">${locked ? '<span class="tm-lock-i">🔒</span>' : String(i + 1).padStart(2, '0')}</span>
      <span class="tm-cat-name">${esc(c.title)}</span>
      <span class="tm-cat-sub">${sub}${!locked && flag ? ' · ' + flag : ''}</span>
    </button>`;
  }

  // ピン留めした項目のパス表示（TOP › 親 › 子 …、末尾の自分は除く）
  function pinPathLabel(id) {
    const path = findPath(id);
    if (!path) return '';
    const names = path.slice(0, -1).map((n) => esc(n.title));
    return ['TOP', ...names].join(' › ');
  }
  // TOP画面のピン留めセクション（この端末のみ。存在しない項目は自動的に除外）
  function pinsSectionHtml() {
    // 「交通費精算」はツリーの項目ではないので、表示できるときだけ有効なピンとして扱う
    const valid = pins.filter((id) => (id === TRIP_PIN_ID) ? tripAvailable() : !!findNode(id));
    const stillKnown = pins.filter((id) => (id === TRIP_PIN_ID) || !!findNode(id));
    if (stillKnown.length !== pins.length) { pins = stillKnown; savePinsCache(); } // 消えた項目は掃除
    if (!valid.length) return '';
    const tiles = valid.map((id) => {
      if (id === TRIP_PIN_ID) {
        return `<div class="tm-pin-tile tm-pin-tile-trip" data-trip-open role="button" tabindex="0">
          <span class="tm-pin-star">&#9733;</span>
          <span class="tm-pin-body">
            <span class="tm-pin-name">&#129534; 交通費精算</span>
            <span class="tm-pin-path">交通費の入力・履歴検索</span>
          </span>
          <span class="tm-pin-remove" data-unpin="${id}" role="button" tabindex="0" title="ピン留めを外す">&#10005;</span>
        </div>`;
      }
      const node = findNode(id);
      const locked = isLocked(node);
      const path = pinPathLabel(id);
      return `<div class="tm-pin-tile" data-pingoto="${id}" role="button" tabindex="0">
        <span class="tm-pin-star">&#9733;</span>
        <span class="tm-pin-body">
          <span class="tm-pin-name">${locked ? '🔒 ' : ''}${esc(node.title)}</span>
          <span class="tm-pin-path">${path}</span>
        </span>
        <span class="tm-pin-remove" data-unpin="${id}" role="button" tabindex="0" title="ピン留めを外す">&#10005;</span>
      </div>`;
    }).join('');
    return `<div class="tm-pins">
      <div class="tm-pins-label">&#9733; ピン留め</div>
      <div class="tm-pins-grid">${tiles}</div>
    </div>`;
  }

  function choiceRow(c) {
    const count = (c.children || []).length;
    const flag = mediaFlag(c.body);
    const locked = isLocked(c);
    const meta = locked ? '要パスワード' : (count ? `${count} 項目` : (c.body && c.body.trim() ? '作業内容を表示' : '未登録'));
    return `<button class="tm-choice${locked ? ' is-locked' : ''}" data-goto="${c.id}">
      <span class="tm-choice-main">${locked ? '🔒 ' : ''}${esc(c.title)}</span>
      <span class="tm-choice-meta">${!locked && flag ? flag + ' · ' : ''}${meta}</span>
    </button>`;
  }

  /* ---- 交通費精算の表示条件（在庫管理と同じ扱い） ---- */
  const TRIP_PIN_ID = '__trip__'; // ピン留め用の特別ID（通常の項目IDとは別）
  // 交通費精算を使える状態か（サーバー接続＋ログイン＋管理者がONにしている＋本人に利用権限がある）。
  // 利用権限（session.tripAccess）はサーバー側で判定したものをそのまま使う：
  //   ・管理者は常に可
  //   ・「オンサイト」区分が1つも無い運用では、ログイン済みなら誰でも可（従来どおり）
  //   ・「オンサイト」区分があるときは、そのいずれかを閲覧できる権限を持つ人だけ
  // 表示側の判定を自分のツリー（権限で絞り込み済み）から推測すると、権限が無い人には
  // 「オンサイトが見えない＝無い」と誤認されてしまうため、必ずサーバー側の判定を使う。
  function tripAvailable() { return !!(serverMode() && session && tripOn && session.tripAccess); }
  // “オンサイト”区分が運用上どこにも無いか（サーバー全体の判定。無いときはTOPにタイルを出す）
  function noOnsiteCategory() { return !(session && session.onsiteExists); }
  function tripTopTileShown() { return tripAvailable() && noOnsiteCategory(); }
  // TOPの並べ替えモードに出す「交通費精算」の行
  function tripSortRow(i, n) {
    return `<div class="tm-sortrow tm-sortrow-trip" data-sortid="${TRIP_PIN_ID}">
      <span class="tm-drag-handle" style="visibility:hidden">&#8942;&#8942;</span>
      <span class="tm-sortrow-name">&#129534; 交通費精算</span>
      <span class="tm-sortrow-ctrls">
        <button class="tm-iconbtn" data-navup="${TRIP_PIN_ID}" type="button" ${i === 0 ? 'disabled' : ''} title="上へ">&#9650;</button>
        <button class="tm-iconbtn" data-navdown="${TRIP_PIN_ID}" type="button" ${i === n - 1 ? 'disabled' : ''} title="下へ">&#9660;</button>
      </span>
    </div>`;
  }
  // 「交通費精算」の並び順を変更して共有保存する
  async function tripMovePos(dir) {
    const max = (tree || []).length;
    let pos = Math.max(0, Math.min(tripPos, max)) + dir;
    if (pos < 0) pos = 0;
    if (pos > max) pos = max;
    tripPos = pos;
    renderNav();
    try { await apiCall('trip_set_pos', { method: 'POST', body: { pos } }); }
    catch (e) { syncMsg('並び順の保存に失敗：' + e.message, true); }
  }

  // 簡易並べ替えモードの1行（長押し／ハンドルのドラッグで移動、▲▼でも移動可）
  function sortRow(c, i, n) {
    const locked = isLocked(c);
    return `<div class="tm-sortrow" data-sortid="${c.id}">
      <span class="tm-drag-handle" title="長押し／ハンドルをドラッグで並べ替え">&#8942;&#8942;</span>
      <span class="tm-sortrow-name">${locked ? '🔒 ' : ''}${esc(c.title)}</span>
      <span class="tm-sortrow-ctrls">
        <button class="tm-iconbtn" data-navup="${c.id}" type="button" ${i === 0 ? 'disabled' : ''} title="上へ">&#9650;</button>
        <button class="tm-iconbtn" data-navdown="${c.id}" type="button" ${i === n - 1 ? 'disabled' : ''} title="下へ">&#9660;</button>
      </span>
    </div>`;
  }

  function renderNav() {
    refreshUpdatesBadge();
    // サーバーに正しく接続できていないとき（未ログイン/接続不可/DB未接続）は
    // 全画面ゲートで中身を隠し、ローカルの古いデータは一切表示しない。
    if (gateReason()) {
      breadcrumbBar.innerHTML = `<span class="tm-crumb is-current" data-crumb-home>TOP</span>`;
      chatLog.innerHTML = ''; choiceDock.innerHTML = ''; navAddDock.innerHTML = '';
      backBtn.disabled = true; if (backBtnTop) backBtnTop.disabled = true;
      remainHint.textContent = '';
      updateAuthGate();
      return;
    }
    // Basic認証は通ったが、アプリ内ログインが未了 → ログイン画面を出して中身は隠す
    if (serverMode() && !session) {
      breadcrumbBar.innerHTML = `<span class="tm-crumb is-current" data-crumb-home>TOP</span>`;
      chatLog.innerHTML = ''; choiceDock.innerHTML = ''; navAddDock.innerHTML = '';
      backBtn.disabled = true; remainHint.textContent = '';
      showAppLogin();
      return;
    }

    const atRoot = navPath.length === 0;
    const curNode = atRoot ? null : findNode(navPath[navPath.length - 1]);
    const kids = currentChildren();

    renderBreadcrumb();

    let html = '';
    if (atRoot) {
      const upd = recentUpdatesInfo();
      let notice = '';
      if (upd.count && upd.latest) {
        const l = upd.latest;
        const d = new Date(Number(l.when) || 0);
        const p = (n) => String(n).padStart(2, '0');
        const when = isNaN(d.getTime()) ? '' : `${p(d.getMonth() + 1)}/${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
        const more = upd.count > 1 ? ` ほか${upd.count - 1}件` : '';
        notice = `<button class="tm-hero-update" id="heroUpdate" type="button"><span class="tm-hero-update-ico">&#9679;</span>直近の更新：${esc(l.title)}${l.who ? '（' + esc(l.who) + '）' : ''}${when ? ' ' + when : ''}${more}</button>`;
      }
      html = `<div class="tm-hero">
        <div class="tm-hero-kicker">MANUAL NAVIGATOR</div>
        <h1 class="tm-hero-title">大項目を選択</h1>
        <p class="tm-hero-sub">該当のカテゴリを選択してください。</p>
        ${notice}
      </div>`;
      html += pinsSectionHtml();
    } else if (curNode) {
      const leaf = kids.length === 0;
      const stamp = editStampHtml(curNode);
      html += `<div class="tm-current">
        <div class="tm-current-head">
          <div class="tm-current-headtext">
            <div class="tm-current-kicker">現在地 · ${depthLabel(navPath.length - 1)}</div>
            <h2 class="tm-current-title">${esc(curNode.title)}</h2>
          </div>
          <div class="tm-current-actions">
            ${(AI_NODE_SUMMARY_ENABLED && aiEnabled && curNode.body && curNode.body.trim()) ? `<button class="tm-aibtn" data-aisummary="${curNode.id}" type="button" title="この項目をAIで要約">&#10024; AI要約</button>` : ''}
            ${hasFormFields(curNode.body) ? `<button class="tm-listbtn" data-listfields type="button" title="記入した内容を一覧で表示・コピー">&#128203; 記入内容を一覧</button>` : ''}
            <button class="tm-pinbtn ${isPinned(curNode.id) ? 'is-on' : ''}" data-pintoggle="${curNode.id}" type="button" title="TOP画面にピン留め">${isPinned(curNode.id) ? '&#9733; ピン留め中' : '&#9734; ピン留め'}</button>
            <button class="tm-appendthis" data-appendthis="${curNode.id}" type="button" title="今の内容は書き換えず、上に新しい内容を足す">&#128221; 追記する</button>
            <button class="tm-editthis" data-editthis="${curNode.id}" type="button">&#9998; この項目を編集</button>
          </div>
        </div>`;
      if (curNode.body && curNode.body.trim()) {
        html += `<div class="tm-content-card ${leaf ? 'is-final' : ''}">
          ${leaf ? '<span class="tm-leaf-tag">最終作業項目</span>' : ''}
          <div class="tm-content-body">${renderBody(curNode.body)}</div>
          ${stamp ? `<div class="tm-stamp-row">${stamp}</div>` : ''}
        </div>`;
      } else {
        html += `<div class="tm-content-card tm-content-empty">
          <p class="tm-emptynote">まだ内容がありません。「この項目を編集」から手順や画像・ファイルを追加できます。</p>
          ${stamp ? `<div class="tm-stamp-row">${stamp}</div>` : ''}
        </div>`;
      }
      html += `</div>`;
    }
    chatLog.innerHTML = html;
    enhanceContentImages();
    buildTimeSelects(chatLog); // 保存済み時刻フィールドに時・分プルダウンを表示
    chatLog.scrollTop = 0;

    const canReorder = kids.length > 1;
    if (navReorder && !canReorder) navReorder = false; // 並べ替え対象が無ければ解除

    // 大項目一覧の先頭に出す「在庫管理」タイル（特別項目）。管理者がONにしたときだけ表示。
    const invTile = invOn ? `<button class="tm-cat-tile tm-inv-tile" data-inv type="button">
      <span class="tm-cat-no">&#128230;</span>
      <span class="tm-cat-name">在庫管理</span>
      <span class="tm-cat-sub">持ち出し・返却・使用履歴</span>
    </button>` : '';

    // 「リテイルオンサイト」など“オンサイト”の中項目の一覧に、ほかと違う色の「交通費」入口を出す。
    const tripEntry = (tripAvailable() && !atRoot && curNode && /オンサイト/.test(curNode.title || ''))
      ? `<button class="tm-choice tm-choice-trip" data-trip-open type="button">
          <span class="tm-choice-main">交通費精算</span>
          <span class="tm-choice-meta">交通費の入力・履歴検索</span>
        </button>` : '';
    // “オンサイト”の大項目が無いときは、在庫管理と同じように大項目一覧（TOP）にタイルを出す。
    const tripTile = tripTopTileShown() ? `<button class="tm-cat-tile tm-trip-tile" data-trip-open type="button">
      <span class="tm-cat-no">&#129534;</span>
      <span class="tm-cat-name">交通費精算</span>
      <span class="tm-cat-sub">交通費の入力・履歴検索</span>
      <span class="tm-cat-pin ${isPinned(TRIP_PIN_ID) ? 'is-on' : ''}" data-pintoggle="${TRIP_PIN_ID}" role="button" tabindex="0"
        title="TOP画面にピン留め">${isPinned(TRIP_PIN_ID) ? '&#9733;' : '&#9734;'}</span>
    </button>` : '';

    if (navReorder && kids.length > 0) {
      choiceDock.className = 'tm-choicedock tm-sortmode';
      // TOPの並べ替えでは「交通費精算」も対象にする（tripPos の位置に差し込む）
      const rows = kids.map((c, i) => ({ html: sortRow(c, i, kids.length) }));
      if (atRoot && tripTopTileShown()) {
        const pos = Math.max(0, Math.min(tripPos, rows.length));
        rows.splice(pos, 0, { html: tripSortRow(pos, rows.length + 1) });
      }
      choiceDock.innerHTML =
        `<div class="tm-sort-hint">&#8645; 並べ替え中：<strong>長押し</strong>（またはハンドル&#8942;&#8942;をドラッグ）や ▲▼ でこの階層の順番を変更できます。</div>` +
        rows.map((r) => r.html).join('');
    } else if (atRoot) {
      choiceDock.className = 'tm-choicedock tm-cat-grid';
      const tiles = kids.map((c, i) => categoryTile(c, i));
      if (tripTile) tiles.splice(Math.max(0, Math.min(tripPos, tiles.length)), 0, tripTile);
      choiceDock.innerHTML = tiles.join('') + invTile;
    } else if (kids.length > 0) {
      choiceDock.className = 'tm-choicedock';
      choiceDock.innerHTML = `<div class="tm-choice-label">${depthLabel(navPath.length)}を選択</div>` +
        tripEntry + kids.map((c) => choiceRow(c)).join('');
    } else {
      choiceDock.className = 'tm-choicedock';
      choiceDock.innerHTML = tripEntry;
    }

    // 直接追加ボタン ＋ 簡易並べ替えの切替
    const addParent = atRoot ? '' : curNode.id;
    let addHtml = `<button class="tm-addhere" data-add="${addParent}" type="button">&#43; ${depthLabel(navPath.length)}を追加</button>`;
    if (curNode && hasFormFields(curNode.body)) {
      addHtml += `<button class="tm-listbtn" data-listfields type="button" title="記入した内容を一覧で表示・コピー">&#128203; 記入内容を一覧</button>`;
    }
    if (canReorder) {
      addHtml += `<button class="tm-sorttoggle ${navReorder ? 'is-active' : ''}" data-sorttoggle type="button">${navReorder ? '&#10003; 並べ替えを終了' : '&#8645; 並べ替え'}</button>`;
    }
    navAddDock.innerHTML = addHtml;

    backBtn.disabled = atRoot;
    if (backBtnTop) backBtnTop.disabled = atRoot;
    remainHint.textContent = '';
  }

  /* ---- 端末(Android等)の戻るで1つ前に戻るための履歴連携（単一センチネル方式） ----
     「戻るで閉じたい状態」がある間だけ、履歴マーカーを常に1個だけ積む。
     OSの戻る(popstate)で1階層だけ閉じ、まだ閉じたい状態が残っていれば積み直す。
     history.go(-n) を使わないので、ブラウザ毎の popstate 発火数の違いに影響されない
     （従来は go(-n) の発火数を数え違え、以降の「戻る」が効かなくなる不具合があった）。 */
  let trapped = false;    // センチネルを積んでいるか
  let absorbPop = false;  // 直後の1回の popstate を無視（プログラム的 back 用）
  try { history.replaceState({ cbcBase: 1 }, ''); } catch (_) {}
  function needTrap() { return navPath.length > 0 || !editView.hidden || navReorder || invOpen || tripOpen || searchOpen || updatesOpen || helpOpen || listOpen || aiOpen; }
  function syncTrap() {
    if (needTrap()) {
      if (!trapped) { try { history.pushState({ cbc: 1 }, ''); trapped = true; } catch (_) {} }
    } else if (trapped) {
      absorbPop = true; trapped = false;
      try { history.back(); } catch (_) { absorbPop = false; }
    }
  }

  async function navGoto(id) {
    const node = findNode(id);
    if (isLocked(node)) {
      if (!(await ensureUnlocked(node))) return;
    }
    navReorder = false;
    navPath.push(id);
    renderNav();
    syncTrap();
  }
  function navBack() {
    navReorder = false;
    navPath.pop();
    renderNav();
    syncTrap();
  }
  function navTo(id) {
    // jump to a specific ancestor in the path
    navReorder = false;
    const idx = navPath.indexOf(id);
    if (idx >= 0) navPath = navPath.slice(0, idx + 1);
    renderNav();
    syncTrap();
  }
  // 任意の項目（深い階層でも）へ、ルートからのフルパスで移動（ピン留めから使用）
  async function navGotoId(id) {
    const path = findPath(id); // ルート→対象 のノード配列
    if (!path) { syncMsg('項目が見つかりません（削除された可能性があります）', true); return; }
    navReorder = false;
    const newPath = [];
    for (const n of path) {
      if (isLocked(n)) { if (!(await ensureUnlocked(n))) return; }
      newPath.push(n.id);
    }
    navPath = newPath;
    renderNav();
    syncTrap();
  }
  function navRestart() {
    navReorder = false;
    navPath = [];
    renderNav();
    syncTrap();
  }
  // ヘッダーのロゴ／タイトルをクリックしたときの「TOPへ戻る」。
  // 開いているダイアログや修正モード・交通費/在庫管理の画面など、状態を問わず
  // 常に案内モードのTOPへ戻す（他の「最初から」ボタンより広く効くようにする）。
  function goHome() {
    document.querySelectorAll('dialog[open]').forEach((d) => d.close());
    setMode('nav');
    navRestart();
  }

  // 端末の戻るボタン（popstate）: このpopstateでセンチネルが1つ消費されている
  window.addEventListener('popstate', () => {
    if (absorbPop) { absorbPop = false; return; } // プログラム的backの分は無視
    trapped = false;
    const dlgs = document.querySelectorAll('dialog[open]');
    if (dlgs.length) { dlgs[dlgs.length - 1].close(); }         // 一番手前のダイアログを閉じる（重なりに対応）
    else if (!editView.hidden) { setMode('nav'); }             // 編集モード→案内モード
    else if (tripOpen) { closeTrips(); }                       // 交通費→元へ
    else if (invOpen) { closeInventory(); }                    // 在庫管理→大項目へ
    else if (navReorder) { navReorder = false; renderNav(); }  // 並べ替えを終了
    else if (navPath.length > 0) { navPath.pop(); renderNav(); } // 案内を1つ戻る
    // まだ閉じたい状態が残っていればセンチネルを積み直す（無ければ次の戻るで離脱）
    syncTrap();
  });

  async function navReorderMove(id, dir) {
    if (id === TRIP_PIN_ID) { tripMovePos(dir); return; } // 交通費精算は位置だけを保存
    try {
      await opMove(id, dir);
      renderNav();
    } catch (err) { syncMsg('並べ替えに失敗：' + err.message, true); }
  }
  choiceDock.addEventListener('click', (e) => {
    if (Date.now() < suppressClickUntil) return; // 直前のドラッグのクリックを無視
    // タイル内のピン留め（★）はタイル本体より先に処理する
    const pinT = e.target.closest('[data-pintoggle]');
    if (pinT) { e.stopPropagation(); togglePin(pinT.dataset.pintoggle); renderNav(); return; }
    if (e.target.closest('[data-trip-open]')) { openTrips(); return; }
    if (e.target.closest('[data-inv]')) { openInventory(); return; }
    const up = e.target.closest('[data-navup]');
    if (up) { if (!up.disabled) navReorderMove(up.dataset.navup, -1); return; }
    const down = e.target.closest('[data-navdown]');
    if (down) { if (!down.disabled) navReorderMove(down.dataset.navdown, 1); return; }
    const btn = e.target.closest('[data-goto]');
    if (btn) navGoto(btn.dataset.goto);
  });

  /* ---- 案内モードの簡易並べ替え：長押し／ハンドルのドラッグ（編集モードと同じ操作感） ---- */
  let sortDrag = null;
  function clearSortMarks() {
    choiceDock.querySelectorAll('.drop-before,.drop-after')
      .forEach((el) => el.classList.remove('drop-before', 'drop-after'));
  }
  function sortBeginDrag() {
    if (!sortDrag) return;
    sortDrag.active = true;
    sortDrag.row.classList.add('dragging');
    document.body.classList.add('tm-dragging');
    try { sortDrag.row.setPointerCapture(sortDrag.pointerId); } catch (_) {}
    if (navigator.vibrate) { try { navigator.vibrate(12); } catch (_) {} }
    sortUpdateTarget(sortDrag.startX, sortDrag.startY);
  }
  function sortUpdateTarget(x, y) {
    clearSortMarks();
    sortDrag.target = null;
    const el = document.elementFromPoint(x, y);
    const row = el && el.closest ? el.closest('.tm-sortrow') : null;
    if (!row || row === sortDrag.row) return;
    if (row.dataset.sortid === TRIP_PIN_ID) return; // 交通費精算の行は落とし先にしない
    const rect = row.getBoundingClientRect();
    const pos = (y - rect.top) < rect.height / 2 ? 'before' : 'after';
    row.classList.add(pos === 'before' ? 'drop-before' : 'drop-after');
    sortDrag.target = { tid: row.dataset.sortid, pos };
  }
  function sortCancelDrag() {
    if (!sortDrag) return;
    if (sortDrag.timer) clearTimeout(sortDrag.timer);
    if (sortDrag.row) sortDrag.row.classList.remove('dragging');
    try { sortDrag.row.releasePointerCapture(sortDrag.pointerId); } catch (_) {}
    clearSortMarks();
    document.body.classList.remove('tm-dragging');
    sortDrag = null;
  }
  function sortFinishDrag() {
    if (!sortDrag) return;
    const wasActive = sortDrag.active;
    const info = sortDrag.target;
    const draggedId = sortDrag.id;
    if (sortDrag.timer) clearTimeout(sortDrag.timer);
    if (sortDrag.row) sortDrag.row.classList.remove('dragging');
    clearSortMarks();
    document.body.classList.remove('tm-dragging');
    sortDrag = null;
    if (!wasActive) return;              // タップ扱い
    suppressClickUntil = Date.now() + 500;
    if (!info || info.tid === draggedId) return;
    const parentId = navPath.length ? navPath[navPath.length - 1] : '';
    const order = currentChildren().map((k) => k.id);
    const tIdx = order.indexOf(info.tid);
    let beforeId = info.pos === 'before' ? info.tid : (tIdx + 1 < order.length ? order[tIdx + 1] : null);
    if (beforeId === draggedId) return;  // 位置変化なし
    (async () => {
      try { await opReparent(draggedId, parentId, beforeId); renderNav(); }
      catch (err) { syncMsg('並べ替えに失敗：' + err.message, true); }
    })();
  }
  choiceDock.addEventListener('pointerdown', (e) => {
    if (!navReorder) return;
    if (e.button != null && e.button > 0) return;
    const row = e.target.closest('.tm-sortrow');
    if (!row) return;
    if (row.dataset.sortid === TRIP_PIN_ID) return; // 交通費精算は▲▼だけで移動（ドラッグ対象外）
    const onHandle = !!e.target.closest('.tm-drag-handle');
    if (!onHandle && e.target.closest('.tm-iconbtn, button')) return; // ▲▼等では開始しない
    sortDrag = { id: row.dataset.sortid, pointerId: e.pointerId, startX: e.clientX, startY: e.clientY, active: false, target: null, timer: null, row };
    if (onHandle) sortBeginDrag();
    else sortDrag.timer = setTimeout(sortBeginDrag, LONGPRESS_MS);
  });
  choiceDock.addEventListener('pointermove', (e) => {
    if (!sortDrag) return;
    if (!sortDrag.active) {
      const dx = e.clientX - sortDrag.startX, dy = e.clientY - sortDrag.startY;
      if (Math.abs(dx) > MOVE_TOL || Math.abs(dy) > MOVE_TOL) sortCancelDrag();
      return;
    }
    e.preventDefault();
    autoScroll(e.clientY);
    sortUpdateTarget(e.clientX, e.clientY);
  });
  choiceDock.addEventListener('pointerup', sortFinishDrag);
  choiceDock.addEventListener('pointercancel', sortCancelDrag);
  choiceDock.addEventListener('touchmove', (e) => { if (sortDrag && sortDrag.active) e.preventDefault(); }, { passive: false });
  // 本文の画像：名称をキャプション表示し、タップで拡大（ライトボックス）
  function enhanceContentImages() {
    chatLog.querySelectorAll('.tm-content-body img').forEach((img) => {
      if (img.dataset.enh) return;
      img.dataset.enh = '1';
      img.classList.add('tm-zoomable');
      const cap = (img.getAttribute('alt') || '').trim();
      if (cap) {
        const fig = document.createElement('figure');
        fig.className = 'tm-figure';
        // 大きさ・回り込みは、画像とキャプションをひとまとまりにした figure ごと適用する
        // （画像だけに掛けると、キャプションが画像の横に取り残されてしまう）
        ['tm-img-s', 'tm-img-m', 'tm-img-wrap'].forEach((c) => {
          if (img.classList.contains(c)) { fig.classList.add(c); img.classList.remove(c); }
        });
        img.replaceWith(fig);
        fig.appendChild(img);
        const fc = document.createElement('figcaption');
        fc.className = 'tm-figcaption';
        fc.textContent = cap;
        fig.appendChild(fc);
      }
    });
  }
  chatLog.addEventListener('click', (e) => {
    const zi = e.target.closest('.tm-content-body img.tm-zoomable');
    if (zi) { openLightbox(zi.getAttribute('src'), zi.getAttribute('alt')); return; }
    if (e.target.closest('#navRetryBtn')) { retryConnect(); return; }
    if (e.target.closest('#heroUpdate')) { openUpdates(); return; }
    // ピン留めを外す（タイル内の×。移動より先に判定）
    const un = e.target.closest('[data-unpin]');
    if (un) { e.stopPropagation(); togglePin(un.dataset.unpin); renderNav(); return; }
    // ピン留めタイルをタップ → その項目へ移動（交通費精算のピンは交通費画面へ）
    if (e.target.closest('[data-trip-open]')) { openTrips(); return; }
    const pg = e.target.closest('[data-pingoto]');
    if (pg) { navGotoId(pg.dataset.pingoto); return; }
    // 現在の項目をピン留め／解除
    const pt = e.target.closest('[data-pintoggle]');
    if (pt) { togglePin(pt.dataset.pintoggle); renderNav(); return; }
    // 記入内容の一覧（別ポップアップ）を開く
    if (e.target.closest('[data-listfields]')) { openFieldList(); return; }
    // AI要約
    const asb = e.target.closest('[data-aisummary]');
    if (asb) { openAiSummary(asb.dataset.aisummary); return; }
    const eb = e.target.closest('[data-editthis]');
    if (eb) { // 案内モードから直接編集
      const node = findNode(eb.dataset.editthis);
      if (isLocked(node)) { ensureUnlocked(node).then((ok) => { if (ok) openNodeDialog(eb.dataset.editthis); }); }
      else openNodeDialog(eb.dataset.editthis);
      return;
    }
    const apb = e.target.closest('[data-appendthis]');
    if (apb) { // 今の内容は書き換えず、上に新しい内容を足す
      const node = findNode(apb.dataset.appendthis);
      if (isLocked(node)) { ensureUnlocked(node).then((ok) => { if (ok) openAppendDialog(apb.dataset.appendthis); }); }
      else openAppendDialog(apb.dataset.appendthis);
    }
  });
  async function retryConnect() {
    await detectServer();
    if (serverMode()) { try { await reloadFromServer(); } catch (e) {} }
    renderNav();
  }

  /* ---------- 画像の拡大表示（ライトボックス） ---------- */
  const lightbox = $('#lightbox');
  function openLightbox(src, caption) {
    if (!lightbox || !src) return;
    const img = $('#lbImg'), cap = $('#lbCap');
    img.src = src;
    img.alt = caption || '';
    const c = (caption || '').trim();
    cap.textContent = c;
    cap.hidden = !c;
    lightbox.showModal();
    syncTrap();
  }
  if (lightbox) {
    lightbox.addEventListener('close', () => syncTrap());
    // 画像以外（背景・閉じるボタン）をクリックで閉じる
    lightbox.addEventListener('click', (e) => {
      if (!e.target.closest('#lbImg')) lightbox.close();
    });
    $('#lbClose').addEventListener('click', () => lightbox.close());
  }
  navAddDock.addEventListener('click', (e) => {
    if (e.target.closest('[data-sorttoggle]')) { navReorder = !navReorder; renderNav(); syncTrap(); return; }
    if (e.target.closest('[data-listfields]')) { openFieldList(); return; }
    const el = e.target.closest('[data-add]');
    if (el) openNodeDialog(null, el.dataset.add || null); // 案内モードから直接追加
  });
  breadcrumbBar.addEventListener('click', (e) => {
    if (e.target.closest('[data-crumb-home]')) return navRestart();
    const c = e.target.closest('[data-crumb]');
    if (c) navTo(c.dataset.crumb);
  });
  backBtn.addEventListener('click', () => history.back()); // 端末の戻ると同じ挙動
  restartBtn.addEventListener('click', navRestart);
  // 上部にも同じ「一つ戻る／最初から」を配置
  if (backBtnTop) backBtnTop.addEventListener('click', () => history.back());
  if (restartBtnTop) restartBtnTop.addEventListener('click', navRestart);
  // ヘッダーのロゴ／タイトル（CASE BY CASE）をクリック・Enter/Spaceで押すとTOPへ戻る
  { const b = $('#brandHomeBtn'); if (b) {
    b.addEventListener('click', goHome);
    b.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); goHome(); }
    });
  } }

  /* ============================================================
     EDIT MODE
     ============================================================ */
  const editTree = $('#editTree');
  const saveStatus = $('#saveStatus');

  const authorInput = $('#authorInput');
  authorInput.value = localStorage.getItem(AUTHOR_KEY) || '';
  authorInput.addEventListener('input', () => localStorage.setItem(AUTHOR_KEY, authorInput.value.trim()));

  function flashSaved(msg = '保存しました') {
    saveStatus.textContent = '✓ ' + msg;
    clearTimeout(flashSaved._t);
    flashSaved._t = setTimeout(() => { saveStatus.textContent = ''; }, 2200);
  }

  function renderEdit() {
    refreshUpdatesBadge();
    // サーバー未接続時は編集画面も出さない（ローカルの古いデータを見せない）
    if (gateReason()) { editTree.innerHTML = ''; updateAuthGate(); return; }
    if (tree.length === 0) {
      editTree.innerHTML =
        '<div class="tm-emptynote">まだカテゴリがありません。「大項目（カテゴリ）を追加」から始めてください。</div>';
      return;
    }
    editTree.innerHTML = tree.map((n, i) => nodeHtml(n, i, tree.length)).join('');
  }

  function nodeHtml(node, index, siblingCount) {
    const kids = node.children || [];
    const hasKids = kids.length > 0;
    const isOpen = openNodes.has(node.id);
    let badge;
    if (hasKids) badge = `<span class="tm-treenode-badge">${kids.length}項目</span>`;
    else if (node.body && node.body.trim()) badge = `<span class="tm-treenode-badge is-leaf">作業内容</span>`;
    else badge = `<span class="tm-treenode-badge is-doc">未登録</span>`;

    const toggle = hasKids
      ? `<button class="tm-treenode-toggle" data-toggle="${node.id}" title="開閉">${isOpen ? '▼' : '▶'}</button>`
      : `<span class="tm-treenode-toggle is-empty">•</span>`;

    const flag = mediaFlag(node.body);
    const metaText = [flag, nodeMetaText(node)].filter(Boolean).join(' ');

    let childrenHtml = '';
    if (hasKids && isOpen) {
      childrenHtml =
        `<div class="tm-treenode-children">` +
        kids.map((c, i) => nodeHtml(c, i, kids.length)).join('') +
        `<button class="tm-treenode-addchild" data-addchild="${node.id}">&#43; 子項目を追加</button>` +
        `</div>`;
    } else if (!hasKids) {
      childrenHtml =
        `<div class="tm-treenode-children">` +
        `<button class="tm-treenode-addchild" data-addchild="${node.id}">&#43; 子項目を追加</button>` +
        `</div>`;
    }

    return `
      <div class="tm-treenode">
        <div class="tm-treenode-row" data-id="${node.id}">
          <span class="tm-drag-handle" title="長押し／ハンドルをドラッグで移動（並べ替え・階層変更）">&#8942;&#8942;</span>
          ${toggle}
          <button class="tm-treenode-main" data-edit="${node.id}" title="クリックで内容を編集">
            <span class="tm-treenode-title">${node.locked ? '<span class="tm-lock-badge">🔒</span> ' : ''}${esc(node.title)}</span>
            ${metaText ? `<span class="tm-treenode-meta">${esc(metaText)}</span>` : ''}
          </button>
          ${badge}
          <button class="tm-iconbtn" data-up="${node.id}" title="上へ" ${index === 0 ? 'disabled' : ''}>&#9650;</button>
          <button class="tm-iconbtn" data-down="${node.id}" title="下へ" ${index === siblingCount - 1 ? 'disabled' : ''}>&#9660;</button>
          <button class="tm-iconbtn tm-iconbtn-edit" data-edit="${node.id}" title="編集">&#9998;</button>
          <button class="tm-iconbtn tm-iconbtn-danger" data-del="${node.id}" title="削除">&#128465;</button>
        </div>
        ${childrenHtml}
      </div>`;
  }

  editTree.addEventListener('click', (e) => {
    if (Date.now() < suppressClickUntil) return; // 直前のドラッグ操作のクリックを無視
    const t = e.target.closest('button');
    if (!t) return;
    const d = t.dataset;
    if (d.toggle) {
      const node = findNode(d.toggle);
      if (isLocked(node)) { ensureUnlocked(node).then((ok) => { if (ok) { openNodes.add(d.toggle); persistOpen(); renderEdit(); } }); return; }
      if (openNodes.has(d.toggle)) openNodes.delete(d.toggle);
      else openNodes.add(d.toggle);
      persistOpen();
      renderEdit();
    } else if (d.edit) {
      const node = findNode(d.edit);
      if (isLocked(node)) { ensureUnlocked(node).then((ok) => { if (ok) openNodeDialog(d.edit); }); return; }
      openNodeDialog(d.edit);
    } else if (d.addchild) {
      const node = findNode(d.addchild);
      if (isLocked(node)) { ensureUnlocked(node).then((ok) => { if (ok) openNodeDialog(null, d.addchild); }); return; }
      openNodeDialog(null, d.addchild);
    } else if (d.del) {
      confirmDelete(d.del);
    } else if (d.up) {
      moveNode(d.up, -1);
    } else if (d.down) {
      moveNode(d.down, 1);
    }
  });

  async function moveNode(id, dir) {
    try {
      await opMove(id, dir);
      renderEdit();
      flashSaved('並び順を変更しました');
    } catch (e) { flashSaved('変更に失敗：' + e.message); }
  }

  /* ---------- ドラッグ&ドロップ（並べ替え・階層変更） ---------- */
  function findParentId(id) {
    const p = findPath(id);
    return (p && p.length >= 2) ? p[p.length - 2].id : '';
  }
  function nextSiblingId(id) {
    const p = findPath(id);
    const arr = (p && p.length >= 2) ? p[p.length - 2].children : tree;
    const i = arr.findIndex((x) => x.id === id);
    return (i >= 0 && i + 1 < arr.length) ? arr[i + 1].id : null;
  }
  // maybeChild が ancestorId のサブツリー内にあるか
  function isInSubtree(maybeChild, ancestorId) {
    const anc = findNode(ancestorId);
    if (!anc) return false;
    const stack = [...(anc.children || [])];
    while (stack.length) {
      const n = stack.pop();
      if (n.id === maybeChild) return true;
      if (n.children) stack.push(...n.children);
    }
    return false;
  }
  function clearDropMarks() {
    editTree.querySelectorAll('.drop-before,.drop-after,.drop-inside')
      .forEach((el) => el.classList.remove('drop-before', 'drop-after', 'drop-inside'));
    editTree.classList.remove('drop-root');
  }

  /* ポインタ操作：タッチは「長押し」、マウスはハンドルのドラッグで移動 */
  const LONGPRESS_MS = 350;
  const MOVE_TOL = 8;
  let drag = null;                // 進行中のドラッグ状態
  let suppressClickUntil = 0;     // ドラッグ直後のクリック抑制

  function beginDrag() {
    if (!drag) return;
    drag.active = true;
    drag.row.classList.add('dragging');
    document.body.classList.add('tm-dragging');
    try { drag.row.setPointerCapture(drag.pointerId); } catch (_) {}
    if (navigator.vibrate) { try { navigator.vibrate(12); } catch (_) {} }
    updateDropTarget(drag.startX, drag.startY);
  }
  function updateDropTarget(x, y) {
    clearDropMarks();
    drag.target = null;
    const el = document.elementFromPoint(x, y);
    const row = el && el.closest ? el.closest('.tm-treenode-row') : null;
    if (!row) { editTree.classList.add('drop-root'); drag.target = { root: true }; return; }
    const tid = row.dataset.id;
    if (tid === drag.id || isInSubtree(tid, drag.id)) return;
    const rect = row.getBoundingClientRect();
    const ry = y - rect.top;
    const pos = ry < rect.height * 0.30 ? 'before' : (ry > rect.height * 0.70 ? 'after' : 'inside');
    row.classList.add(pos === 'before' ? 'drop-before' : pos === 'after' ? 'drop-after' : 'drop-inside');
    drag.target = { tid, pos };
  }
  function autoScroll(y) {
    const m = 64;
    if (y < m) window.scrollBy(0, -14);
    else if (y > window.innerHeight - m) window.scrollBy(0, 14);
  }
  function cancelDrag() {
    if (!drag) return;
    if (drag.timer) clearTimeout(drag.timer);
    if (drag.row) drag.row.classList.remove('dragging');
    try { drag.row.releasePointerCapture(drag.pointerId); } catch (_) {}
    clearDropMarks();
    document.body.classList.remove('tm-dragging');
    drag = null;
  }
  function finishDrag() {
    if (!drag) return;
    const wasActive = drag.active;
    const info = drag.target;
    const draggedId = drag.id;
    if (drag.timer) clearTimeout(drag.timer);
    if (drag.row) drag.row.classList.remove('dragging');
    clearDropMarks();
    document.body.classList.remove('tm-dragging');
    drag = null;
    if (!wasActive) return;             // タップ扱い（クリックへ）
    suppressClickUntil = Date.now() + 500;
    if (!info) return;                  // 移動先なし
    let parentId = '', beforeId = null;
    if (!info.root) {
      if (info.tid === draggedId || isInSubtree(info.tid, draggedId)) return;
      if (info.pos === 'inside') { parentId = info.tid; beforeId = null; openNodes.add(info.tid); persistOpen(); }
      else { parentId = findParentId(info.tid) || ''; beforeId = info.pos === 'before' ? info.tid : nextSiblingId(info.tid); }
    }
    const doMove = () => {
      (async () => {
        const dest = parentId ? findNode(parentId) : null;
        if (isLocked(dest) && !(await ensureUnlocked(dest))) return; // ロック中の項目の中へは、開けてから移す
        try { await opReparent(draggedId, parentId, beforeId); renderEdit(); flashSaved('移動しました'); }
        catch (err) { flashSaved('移動に失敗：' + err.message); }
      })();
    };
    // 親が変わる＝階層が変わる移動のときだけ、間違い防止の確認を出す。
    // 同じ階層内の並べ替え（親が同じ）は確認なしでそのまま反映。
    const curParent = findParentId(draggedId) || '';
    if (parentId !== curParent) {
      const childTitle = (findNode(draggedId) || {}).title || 'この項目';
      const dest = parentId
        ? `「${(findNode(parentId) || {}).title || ''}」の子項目`
        : '最上位（大項目）';
      askConfirm(`「${childTitle}」を ${dest} に移動します。階層が変わりますが、よろしいですか？`, doMove, '移動する');
    } else {
      doMove();
    }
  }

  editTree.addEventListener('pointerdown', (e) => {
    if (e.button != null && e.button > 0) return;
    const row = e.target.closest('.tm-treenode-row');
    if (!row) return;
    const onHandle = !!e.target.closest('.tm-drag-handle');
    // アイコン操作・入力欄などでは開始しない（ハンドルは常に開始）
    if (!onHandle && e.target.closest('.tm-treenode-toggle, .tm-iconbtn, .tm-treenode-addchild, input, textarea, select, a')) return;
    drag = { id: row.dataset.id, pointerId: e.pointerId, startX: e.clientX, startY: e.clientY, active: false, target: null, timer: null, row };
    if (onHandle) beginDrag();
    else drag.timer = setTimeout(beginDrag, LONGPRESS_MS);
  });
  editTree.addEventListener('pointermove', (e) => {
    if (!drag) return;
    if (!drag.active) {
      const dx = e.clientX - drag.startX, dy = e.clientY - drag.startY;
      if (Math.abs(dx) > MOVE_TOL || Math.abs(dy) > MOVE_TOL) cancelDrag(); // 長押し前に動いた＝スクロール
      return;
    }
    e.preventDefault();
    autoScroll(e.clientY);
    updateDropTarget(e.clientX, e.clientY);
  });
  editTree.addEventListener('pointerup', finishDrag);
  editTree.addEventListener('pointercancel', cancelDrag);
  // ドラッグ中はタッチスクロールを抑止
  editTree.addEventListener('touchmove', (e) => { if (drag && drag.active) e.preventDefault(); }, { passive: false });

  $('#addRootBtn').addEventListener('click', () => openNodeDialog(null, null));

  /* ---------- node dialog ---------- */
  const nodeDialog = $('#nodeDialog');
  const nodeForm = $('#nodeForm');
  const nodeTitleInput = $('#nodeTitleInput');
  const nodeAuthorInput = $('#nodeAuthorInput');
  const nodeBodyEditor = $('#nodeBodyEditor');
  const nodeDialogTitle = $('#nodeDialogTitle');
  const nodeLockChk = $('#nodeLockChk');
  const nodeLockPw = $('#nodeLockPw');
  const nodeLockHint = $('#nodeLockHint');
  if (nodeLockChk) {
    nodeLockChk.addEventListener('change', () => {
      const on = nodeLockChk.checked;
      if (nodeLockPw) nodeLockPw.hidden = !on;
      if (nodeLockHint) nodeLockHint.hidden = !on;
      if (on && nodeLockPw) nodeLockPw.focus();
    });
  }
  const nodeDateField = $('#nodeDateField');
  const nodeDateChk = $('#nodeDateChk');
  const nodeDateInput = $('#nodeDateInput');
  const nodeDateHint = $('#nodeDateHint');

  /* ---------- 本文に足す「記入フォーム（入力欄）」 ----------
     説明中のカーソル位置に ラベル＋白い入力欄（1行/複数行）や チェック欄 を差し込める。
     入力欄と記入内容は本文の一部として保存され、閲覧画面や再編集時にも表示される。
     編集中は「編集ウィジェット（ラベル入力＋×削除）」、保存/表示時は「素の入力欄」に変換する。 */
  const delBtnHtml = '<button type="button" class="tm-ff-del" title="この入力欄を削除" contenteditable="false">&#10005;</button>';
  // 時刻プルダウン（時00-23：分00-59）。マウスだけで 00:00〜23:59 を選べる。value は "HH:MM"。
  function timeSelectsHtml(value) {
    const mm = /^(\d{1,2}):(\d{1,2})$/.exec(value || '');
    const hSel = mm ? Math.min(23, parseInt(mm[1], 10)) : -1;
    const mSel = mm ? Math.min(59, parseInt(mm[2], 10)) : -1;
    let h = '<select class="tm-ff-hour tm-ff-timesel" aria-label="時"><option value="">--</option>';
    for (let i = 0; i < 24; i++) { const s = String(i).padStart(2, '0'); h += '<option value="' + s + '"' + (i === hSel ? ' selected' : '') + '>' + s + '</option>'; }
    h += '</select>';
    let m = '<select class="tm-ff-min tm-ff-timesel" aria-label="分"><option value="">--</option>';
    for (let i = 0; i < 60; i++) { const s = String(i).padStart(2, '0'); m += '<option value="' + s + '"' + (i === mSel ? ' selected' : '') + '>' + s + '</option>'; }
    m += '</select>';
    return '<span class="tm-ff-time">' + h + '<span class="tm-ff-timecolon">:</span>' + m + '<span class="tm-ff-timeunit">（時 : 分）</span></span>';
  }
  function editorFieldHtml(kind) {
    if (kind === 'check') {
      return '<div class="tm-formfield tm-ff-edit" data-ff="check" contenteditable="false">'
        + '<input type="checkbox" class="tm-ff-cb">'
        + '<input type="text" class="tm-ff-label" placeholder="チェック項目（例：確認した）">'
        + delBtnHtml + '</div>';
    }
    const head = '<div class="tm-ff-head">'
      + '<input type="text" class="tm-ff-label" placeholder="ラベル（例：お名前）">' + delBtnHtml + '</div>';
    if (kind === 'time') {
      const th = '<div class="tm-ff-head"><input type="text" class="tm-ff-label" placeholder="ラベル（例：開始時刻）">' + delBtnHtml + '</div>';
      return '<div class="tm-formfield tm-ff-edit" data-ff="time" contenteditable="false">' + th + timeSelectsHtml('') + '</div>';
    }
    if (kind === 'textarea') {
      return '<div class="tm-formfield tm-ff-edit" data-ff="textarea" contenteditable="false">' + head
        + '<textarea class="tm-ff-input" rows="4"></textarea></div>';
    }
    return '<div class="tm-formfield tm-ff-edit" data-ff="text" contenteditable="false">' + head
      + '<input type="text" class="tm-ff-input"></div>';
  }
  // 保存/表示された時刻フィールド（data-value のみ）に、時・分のプルダウンを組み立てる
  function buildTimeSelects(root) {
    if (!root) return;
    root.querySelectorAll('.tm-formfield[data-ff="time"]').forEach((ff) => {
      if (ff.querySelector('.tm-ff-time')) return; // 既に構築済み（編集ウィジェット等）
      ff.insertAdjacentHTML('beforeend', timeSelectsHtml(ff.getAttribute('data-value') || ''));
    });
  }
  // 本文内（フィールド外）の直近キャレット位置を覚えておく（白い入力欄にフォーカス中でも本文へ差し込めるように）
  let lastEditorRange = null;
  function inFormField(node) {
    const host = node && (node.nodeType === 1 ? node : node.parentNode);
    return !!(host && host.closest && host.closest('.tm-formfield'));
  }
  function saveEditorRange() {
    const sel = window.getSelection();
    if (sel && sel.rangeCount) {
      const r = sel.getRangeAt(0);
      if (nodeBodyEditor.contains(r.commonAncestorContainer) && !inFormField(r.commonAncestorContainer)) lastEditorRange = r.cloneRange();
    }
  }
  nodeBodyEditor.addEventListener('keyup', saveEditorRange);
  nodeBodyEditor.addEventListener('mouseup', saveEditorRange);
  function insertFormField(kind) {
    nodeBodyEditor.focus();
    const sel = window.getSelection();
    // 現在のキャレットが本文内（フィールド外）ならそこ、無ければ記憶した位置、それも無ければ末尾へ
    let range = null;
    if (sel && sel.rangeCount) {
      const cur = sel.getRangeAt(0);
      if (nodeBodyEditor.contains(cur.commonAncestorContainer) && !inFormField(cur.commonAncestorContainer)) range = cur;
    }
    if (!range && lastEditorRange && nodeBodyEditor.contains(lastEditorRange.commonAncestorContainer)) range = lastEditorRange;
    if (!range) { range = document.createRange(); range.selectNodeContents(nodeBodyEditor); range.collapse(false); }
    sel.removeAllRanges(); sel.addRange(range);
    insertEditorHtml(editorFieldHtml(kind) + '<p><br></p>');
    // 差し込み直後のキャレット（挿入した欄の直後）を記憶 → 連続追加は上から順に並ぶ
    saveEditorRange();
    // 追加した欄のラベルにフォーカス
    const fields = nodeBodyEditor.querySelectorAll('.tm-formfield');
    const last = fields[fields.length - 1];
    if (last) { const lbl = last.querySelector('.tm-ff-label'); if (lbl) lbl.focus(); }
  }
  { const fb = $('#fieldBar'); if (fb) {
    fb.addEventListener('mousedown', (e) => { if (e.target.closest('button')) e.preventDefault(); });
    fb.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-field]');
      if (!btn) return;
      e.preventDefault();
      insertFormField(btn.dataset.field);
    });
  } }
  nodeBodyEditor.addEventListener('click', (e) => {
    const del = e.target.closest('.tm-ff-del');
    if (del) { e.preventDefault(); const ff = del.closest('.tm-formfield'); if (ff) ff.remove(); }
  });
  nodeBodyEditor.addEventListener('keydown', (e) => {
    // 1行の入力欄・ラベル・時刻プルダウンで Enter を押しても項目が保存されないようにする（複数行は改行を許可）
    if (e.key === 'Enter' && e.target.matches('input.tm-ff-input, input.tm-ff-label, select.tm-ff-timesel')) e.preventDefault();
  });
  // 保存/表示用の「素の入力欄」HTML（現在の記入値を value/checked/本文に焼き込む）
  function fieldCanonicalHtml(ff) {
    const kind = ff.getAttribute('data-ff') || 'text';
    const labelEl = ff.querySelector('.tm-ff-label');
    const label = labelEl ? (labelEl.tagName === 'INPUT' ? labelEl.value : labelEl.textContent) : '';
    if (kind === 'check') {
      const cb = ff.querySelector('.tm-ff-cb');
      const checked = cb && cb.checked ? ' checked' : '';
      return '<div class="tm-formfield" data-ff="check"><label class="tm-ff-label">'
        + '<input class="tm-ff-cb" type="checkbox"' + checked + '>' + esc(label) + '</label></div>';
    }
    if (kind === 'time') {
      const hs = ff.querySelector('.tm-ff-hour'), ms = ff.querySelector('.tm-ff-min');
      const hv = hs && hs.value ? hs.value : '', mv = ms && ms.value ? ms.value : '';
      const dv = (hv && mv) ? ' data-value="' + esc(hv + ':' + mv) + '"' : '';
      return '<div class="tm-formfield" data-ff="time"' + dv + '><label class="tm-ff-label">' + esc(label) + '</label></div>';
    }
    const valEl = ff.querySelector('.tm-ff-input');
    if (kind === 'textarea') {
      const rows = (valEl && valEl.rows) ? valEl.rows : 4;
      const val = valEl ? valEl.value : '';
      return '<div class="tm-formfield" data-ff="textarea"><label class="tm-ff-label">' + esc(label)
        + '</label><textarea class="tm-ff-input" rows="' + rows + '">' + esc(val) + '</textarea></div>';
    }
    const val = valEl ? valEl.value : '';
    return '<div class="tm-formfield" data-ff="text"><label class="tm-ff-label">' + esc(label)
      + '</label><input class="tm-ff-input" type="text" value="' + esc(val) + '"></div>';
  }
  // 保存用の本文（編集ウィジェットを「素の入力欄＋現在値」に変換して保存する）
  function bodyForSave() {
    const live = nodeBodyEditor;
    const fields = Array.from(live.querySelectorAll('.tm-formfield'));
    const canon = fields.map(fieldCanonicalHtml);
    // 各フィールドを一意トークンのテキストに一時置換 → innerHTML 取得 → 元に戻す
    const tokens = fields.map((ff, i) => { const t = document.createTextNode('@@CBCFFPH' + i + '@@'); ff.replaceWith(t); return t; });
    let html = live.innerHTML;
    tokens.forEach((t, i) => t.replaceWith(fields[i]));
    html = html.replace(/@@CBCFFPH(\d+)@@/g, (m, i) => canon[Number(i)] || '');
    // 入力欄差し込み時に付く末尾の空段落を軽く掃除
    html = html.replace(/(?:<p><br\s*\/?><\/p>|<div><br\s*\/?><\/div>|<br\s*\/?>)+\s*$/i, '');
    return normalizeBody(html);
  }
  // 保存済みの「素の入力欄」を、編集用ウィジェット（ラベル入力＋×削除）に復元する
  function hydrateEditorFields() {
    nodeBodyEditor.querySelectorAll('.tm-formfield').forEach((ff) => {
      if (ff.classList.contains('tm-ff-edit')) return;
      const kind = ff.getAttribute('data-ff')
        || (ff.querySelector('.tm-ff-cb') ? 'check' : (ff.querySelector('textarea') ? 'textarea' : 'text'));
      const labelEl = ff.querySelector('.tm-ff-label');
      const label = labelEl ? labelEl.textContent.trim() : '';
      if (kind === 'check') {
        const cb = ff.querySelector('.tm-ff-cb');
        const checked = !!(cb && (cb.checked || cb.hasAttribute('checked')));
        ff.className = 'tm-formfield tm-ff-edit';
        ff.setAttribute('data-ff', 'check');
        ff.setAttribute('contenteditable', 'false');
        ff.innerHTML = '<input type="checkbox" class="tm-ff-cb">'
          + '<input type="text" class="tm-ff-label" placeholder="チェック項目">' + delBtnHtml;
        ff.querySelector('.tm-ff-cb').checked = checked;
        ff.querySelector('.tm-ff-label').value = label;
      } else if (kind === 'time') {
        const val = ff.getAttribute('data-value') || '';
        ff.className = 'tm-formfield tm-ff-edit';
        ff.setAttribute('data-ff', 'time');
        ff.setAttribute('contenteditable', 'false');
        ff.innerHTML = '<div class="tm-ff-head"><input type="text" class="tm-ff-label" placeholder="ラベル（例：開始時刻）">' + delBtnHtml + '</div>' + timeSelectsHtml(val);
        ff.querySelector('.tm-ff-label').value = label;
      } else {
        const valEl = ff.querySelector('.tm-ff-input');
        const isTextarea = kind === 'textarea' || (valEl && valEl.tagName === 'TEXTAREA');
        const val = valEl ? (valEl.tagName === 'TEXTAREA' ? valEl.textContent : (valEl.getAttribute('value') || '')) : '';
        const head = '<div class="tm-ff-head"><input type="text" class="tm-ff-label" placeholder="ラベル（例：お名前）">' + delBtnHtml + '</div>';
        ff.className = 'tm-formfield tm-ff-edit';
        ff.setAttribute('contenteditable', 'false');
        if (isTextarea) {
          ff.setAttribute('data-ff', 'textarea');
          ff.innerHTML = head + '<textarea class="tm-ff-input" rows="4"></textarea>';
          ff.querySelector('textarea').value = val;
        } else {
          ff.setAttribute('data-ff', 'text');
          ff.innerHTML = head + '<input type="text" class="tm-ff-input">';
          ff.querySelector('.tm-ff-input').value = val;
        }
        ff.querySelector('.tm-ff-label').value = label;
      }
    });
  }
  // ms → datetime-local の値（YYYY-MM-DDTHH:MM）
  function msToLocalInput(ms) {
    const d = new Date(Number(ms) || Date.now());
    if (isNaN(d.getTime())) return '';
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
  }
  if (nodeDateChk) {
    nodeDateChk.addEventListener('change', () => {
      const on = nodeDateChk.checked;
      if (nodeDateInput) nodeDateInput.hidden = !on;
      if (nodeDateHint) nodeDateHint.hidden = !on;
    });
  }

  // エディタのHTMLをサニタイズし、空なら '' を返す
  function normalizeBody(html) {
    const clean = sanitizeHtml(html);
    const tmp = document.createElement('div');
    tmp.innerHTML = clean;
    if (!tmp.textContent.trim() && !tmp.querySelector('img, a, input, textarea, .tm-formfield')) return '';
    return clean;
  }
  /* ---- 本文エディタのカーソル位置 ----
     ボタンを押したりダイアログを開いたりすると、本文の選択（カーソル）は外れてしまう。
     そのままだと画像は「文章の一番下」にしか入れられない。直前のカーソル位置を
     覚えておき、そこへ差し込むことで「いま書いている場所に画像が入る」ようにする。 */
  let editorRange = null;
  function saveEditorRange() {
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount) return;
    const r = sel.getRangeAt(0);
    if (nodeBodyEditor.contains(r.commonAncestorContainer)) editorRange = r.cloneRange();
  }
  function hasEditorRange() {
    return !!(editorRange && nodeBodyEditor.contains(editorRange.commonAncestorContainer));
  }
  function restoreEditorRange() {
    if (!hasEditorRange()) return false;
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(editorRange);
    return true;
  }
  // 画面上の位置（ドロップ地点）から、本文中のカーソル位置を求める
  function editorRangeFromPoint(x, y) {
    let r = null;
    if (document.caretRangeFromPoint) r = document.caretRangeFromPoint(x, y);
    else if (document.caretPositionFromPoint) {
      const p = document.caretPositionFromPoint(x, y);
      if (p) { r = document.createRange(); r.setStart(p.offsetNode, p.offset); r.collapse(true); }
    }
    return (r && nodeBodyEditor.contains(r.commonAncestorContainer)) ? r : null;
  }
  function insertEditorHtml(html) {
    nodeBodyEditor.focus();
    restoreEditorRange();
    document.execCommand('insertHTML', false, html);
    saveEditorRange();
  }
  // 添付（画像・ファイル）は本文の末尾に追加する
  function appendEditorHtml(html) {
    nodeBodyEditor.insertAdjacentHTML('beforeend', html);
    nodeBodyEditor.scrollTop = nodeBodyEditor.scrollHeight;
  }
  // カーソルがあればそこへ、無ければ末尾へ。画像・ファイルの差し込みに使う。
  function placeEditorHtml(html) {
    if (hasEditorRange()) insertEditorHtml(html);
    else appendEditorHtml(html);
  }
  // 拡張子に応じた小さなファイルアイコン（絵文字）
  function fileIcon(name) {
    const ext = String(name || '').split('.').pop().toLowerCase();
    if (ext === 'pdf') return '📕';
    if (['xls', 'xlsx', 'xlsm', 'csv'].includes(ext)) return '📊';
    if (['doc', 'docx'].includes(ext)) return '📘';
    if (['ppt', 'pptx'].includes(ext)) return '📙';
    if (['zip', 'rar', '7z'].includes(ext)) return '📦';
    if (['txt', 'md'].includes(ext)) return '📃';
    if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'].includes(ext)) return '🖼️';
    return '📎';
  }
  let dialogTarget = null; // { mode: 'edit'|'add', id, parentId }

  const nodeMetaEl = $('#nodeMeta');
  function openNodeDialog(editId, parentId) {
    let metaStr = '';
    if (editId) {
      const node = findNode(editId);
      if (!node) return;
      dialogTarget = { mode: 'edit', id: editId };
      nodeDialogTitle.textContent = '項目を編集';
      nodeTitleInput.value = node.title;
      nodeBodyEditor.innerHTML = node.body ? renderBody(node.body) : ''; // レガシーは自動でHTML化
      const upd = fmtTime(node.updated_at);
      const crt = fmtTime(node.created_at);
      const app = fmtTime(node.appended_at);
      const bits = [];
      if (node.updated_by || upd) bits.push(`最終更新: ${node.updated_by || '—'}${upd ? ' · ' + upd : ''}`);
      if (app) bits.push(`最終追記: ${node.appended_by || '—'} · ${app}`);
      if (node.created_by || crt) bits.push(`作成: ${node.created_by || '—'}${crt ? ' · ' + crt : ''}`);
      metaStr = bits.join('　／　');
      if (nodeLockChk) {
        nodeLockChk.checked = !!node.locked;
        if (nodeLockPw) { nodeLockPw.value = ''; nodeLockPw.hidden = !node.locked; nodeLockPw.placeholder = node.locked ? '変更する場合のみ入力' : 'パスワードを設定'; }
        if (nodeLockHint) { nodeLockHint.hidden = !node.locked; nodeLockHint.textContent = node.locked ? '空欄のままなら現在のパスワードを維持します。管理者パスワードでも上書きできます。' : ''; }
      }
      if (nodeDateField) {
        nodeDateField.hidden = false; // 更新日時の指定は編集時のみ
        if (nodeDateChk) nodeDateChk.checked = false;
        if (nodeDateInput) { nodeDateInput.hidden = true; nodeDateInput.value = msToLocalInput(node.updated_at); }
        if (nodeDateHint) nodeDateHint.hidden = true;
      }
    } else {
      dialogTarget = { mode: 'add', parentId: parentId || null };
      nodeDialogTitle.textContent = parentId ? '子項目を追加' : '大項目（カテゴリ）を追加';
      nodeTitleInput.value = '';
      nodeBodyEditor.innerHTML = '';
      if (nodeLockChk) {
        nodeLockChk.checked = false;
        if (nodeLockPw) { nodeLockPw.value = ''; nodeLockPw.hidden = true; nodeLockPw.placeholder = 'パスワードを設定'; }
        if (nodeLockHint) { nodeLockHint.hidden = true; nodeLockHint.textContent = ''; }
      }
      if (nodeDateField) nodeDateField.hidden = true; // 追加時は非表示
    }
    if (nodeAuthorInput) {
      nodeAuthorInput.value = authorName(); // ログイン中はアカウント名を自動入力
      nodeAuthorInput.readOnly = !!(session && session.name); // 自動なので編集不可
    }
    if (nodeMetaEl) nodeMetaEl.textContent = metaStr;
    if (nodeErrorEl) nodeErrorEl.textContent = '';
    // 削除ボタン：既存項目を編集しているときだけ、かつ管理者だけに表示する。
    // 「この項目を編集」は通常モードからも一般ユーザーが開けるため、ここで
    // 必ず権限を確認する（修正モードに入れること＝管理者、とは限らない）。
    { const db = $('#nodeDeleteBtn'); if (db) db.hidden = !(editId && session && session.isAdmin); }
    const canAttach = serverMode();
    [nodeImgBtn, nodeFileBtn].forEach((b) => {
      if (b) { b.disabled = false; b.title = canAttach ? '' : '添付はサーバー(DB)接続時のみ'; }
    });
    hydrateEditorFields(); // 保存済みの入力欄を編集用ウィジェットに復元
    // 開いた時点の中身を覚えておく。保存時にこれと同じなら「何も直していない」
    // と判断して、更新日時を動かさない（履歴の「更新」に出さない）。
    // 保存されているHTMLと直接くらべないのは、編集欄に読み込んだだけで
    // 見た目に影響しない整形（段落の<p>付けなど）が入ることがあるため。
    if (dialogTarget) {
      dialogTarget.openSnapshot = {
        title: nodeTitleInput.value.trim(),
        body: bodyForSave(),
        lockEnabled: !!(nodeLockChk && nodeLockChk.checked),
      };
    }
    nodeDialog.showModal();
    nodeTitleInput.focus();
  }

  // 開いてから閉じるまでに、見出し・本文・閲覧ロックのどれかが変わったか。
  // 何も変わっていなければ保存そのものを行わない（更新日時を動かさない）。
  // 更新日時を手で指定したときは、本人の意思なので保存する。
  function editSessionUnchanged(title, body, lockOpt, updatedAt) {
    const snap = dialogTarget && dialogTarget.openSnapshot;
    if (!snap) return false;
    if (updatedAt) return false;                       // 更新日時の手動指定あり
    if (lockOpt && lockOpt.pw) return false;           // 新しいロックのパスワードを入力
    if (lockOpt && !!lockOpt.enabled !== !!snap.lockEnabled) return false; // ロックの入切を変更
    return title === snap.title && body === snap.body;
  }

  // 編集ダイアログから直接削除する（管理者のみ。ボタン自体を隠しているが、
  // 念のためここでも権限と対象を確認してから実行する）。
  function nodeDeleteFromDialog() {
    if (!dialogTarget || dialogTarget.mode !== 'edit' || !dialogTarget.id) return;
    if (!(session && session.isAdmin)) return;
    const id = dialogTarget.id;
    const node = findNode(id);
    if (!node) return;
    const count = countDescendants(node);
    const extra = count > 0 ? `（子項目 ${count} 件も一緒に削除されます）` : '';
    const shared = serverMode() ? '（共有データから削除されます）' : '';
    askConfirm(`「${node.title}」を削除しますか？${extra}${shared}`, async () => {
      try {
        await opDelete(id);
        nodeDialog.close();
        if (!editView.hidden) {
          // 修正モードのツリーから開いた場合：ツリー全体を更新
          renderEdit();
          flashSaved('削除しました');
        } else {
          // 通常モードの「この項目を編集」から開いた場合：今見ていた項目が
          // 無くなるので、1つ上の階層へ戻ってから表示し直す
          if (navPath.length && navPath[navPath.length - 1] === id) navPath.pop();
          renderNav();
        }
      } catch (e) { nodeError('削除に失敗：' + e.message); }
    }, '削除');
  }

  nodeForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const title = nodeTitleInput.value.trim();
    if (!title) return;
    const body = bodyForSave();
    const author = (nodeAuthorInput ? nodeAuthorInput.value : '').trim();
    // 入力した登録者名を既定値としても記憶
    localStorage.setItem(AUTHOR_KEY, author);
    if (typeof authorInput !== 'undefined' && authorInput) authorInput.value = author;
    const lockOpt = nodeLockChk
      ? { enabled: nodeLockChk.checked, pw: nodeLockPw ? nodeLockPw.value : '' }
      : null;
    // 更新日時の手動指定（チェックが入っていて有効な日時のときのみ）
    let updatedAt = null;
    if (nodeDateChk && nodeDateChk.checked && nodeDateInput && nodeDateInput.value) {
      const t = new Date(nodeDateInput.value).getTime();
      if (!isNaN(t)) updatedAt = t;
    }
    const submitBtn = nodeForm.querySelector('button[type=submit]');
    submitBtn.disabled = true;
    nodeError('');
    try {
      let saveRes = null;
      if (dialogTarget.mode === 'edit') {
        if (editSessionUnchanged(title, body, lockOpt, updatedAt)) {
          saveRes = { unchanged: true }; // サーバーへ送らない（更新日時も動かさない）
        } else {
          saveRes = await opUpdate(dialogTarget.id, title, body, author, lockOpt, updatedAt);
        }
      } else {
        if (dialogTarget.parentId) { openNodes.add(dialogTarget.parentId); persistOpen(); }
        await opCreate(dialogTarget.parentId, title, body, author, lockOpt);
      }
      nodeDialog.close();
      renderEdit();
      if (!navView.hidden) renderNav(); // 案内モードから編集した場合は即反映
      // 中身が変わっていないときは、そう伝える（履歴の「更新」にも出していない）
      flashSaved(saveRes && saveRes.unchanged ? '変更はありませんでした（履歴には残しません）' : '保存しました');
    } catch (err) {
      nodeError('保存に失敗しました：' + err.message);
    } finally {
      submitBtn.disabled = false;
    }
  });
  $('#nodeCancelBtn').addEventListener('click', () => nodeDialog.close());
  { const b = $('#nodeDeleteBtn'); if (b) b.addEventListener('click', nodeDeleteFromDialog); }

  /* ---------- 追記（既存の内容は書き換えず、上に新しい内容を足す） ---------- */
  const appendDialog = $('#appendDialog');
  const appendForm = $('#appendForm');
  const appendTargetEl = $('#appendTarget');
  const appendBodyInput = $('#appendBodyInput');
  const appendErrorEl = $('#appendError');
  let appendTargetId = null;
  function appendError(msg) { if (appendErrorEl) appendErrorEl.textContent = msg || ''; }
  // 素朴なプレーンテキスト→HTML変換（空行区切りで段落、単独改行は<br>）。
  // リッチな装飾は不要な「一言追記」向けの想定なので、フル機能のエディタは使わない。
  function plainTextToHtml(text) {
    const paras = String(text || '').replace(/\r\n/g, '\n').split(/\n{2,}/);
    return paras.map((p) => p.trim()).filter(Boolean)
      .map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('');
  }
  function openAppendDialog(id) {
    if (!appendDialog) return;
    const node = findNode(id);
    if (!node) return;
    appendTargetId = id;
    if (appendTargetEl) appendTargetEl.textContent = `「${node.title}」に追記します。`;
    if (appendBodyInput) appendBodyInput.value = '';
    appendError('');
    appendDialog.showModal();
    if (appendBodyInput) setTimeout(() => appendBodyInput.focus(), 30);
  }
  if (appendForm) appendForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!appendTargetId) return;
    const text = (appendBodyInput ? appendBodyInput.value : '').trim();
    if (!text) { appendError('追記する内容を入力してください'); return; }
    const html = plainTextToHtml(text);
    const author = authorName();
    const submitBtn = appendForm.querySelector('button[type=submit]');
    submitBtn.disabled = true;
    appendError('');
    try {
      const node = findNode(appendTargetId);
      await opAppend(appendTargetId, html, author);
      appendDialog.close();
      renderEdit();
      if (!navView.hidden) renderNav();
      showCenterToast('追記完了', node ? node.title : '');
    } catch (err) {
      appendError('追記に失敗しました：' + err.message);
    } finally {
      submitBtn.disabled = false;
    }
  });
  { const b = $('#appendCancelBtn'); if (b) b.addEventListener('click', () => appendDialog.close()); }

  /* ---------- 文字装飾ツールバー（選択部分にWord風に反映） ---------- */
  const fmtBar = $('#fmtBar');
  if (fmtBar) {
    // ボタン押下でエディタの選択が外れないように
    fmtBar.addEventListener('mousedown', (e) => { if (e.target.closest('button')) e.preventDefault(); });
    fmtBar.addEventListener('click', (e) => {
      const btn = e.target.closest('button');
      if (!btn) return;
      e.preventDefault();
      nodeBodyEditor.focus();
      try { document.execCommand('styleWithCSS', false, true); } catch (_) {}
      if (btn.dataset.cmd === 'bold') document.execCommand('bold');
      else if (btn.dataset.size) document.execCommand('fontSize', false, btn.dataset.size);
      else if (btn.dataset.color) document.execCommand('foreColor', false, btn.dataset.color);
      else if (btn.dataset.clear) { document.execCommand('removeFormat'); }
    });
  }

  /* ---------- 画像アップロード / 貼り付け ---------- */
  const nodeImgBtn = $('#nodeImgBtn');
  const nodeImgFile = $('#nodeImgFile');
  const nodeErrorEl = $('#nodeError');
  function nodeError(msg) { if (nodeErrorEl) nodeErrorEl.textContent = msg || ''; }

  const nodeFileBtn = $('#nodeFileBtn');
  const nodeFileFile = $('#nodeFileFile');

  // 複数ファイルをまとめて取り込む（1枚ずつ順番に）。
  // 1枚だけのときは、続けて名称（キャプション）を入力できるようにする。
  async function uploadAttachments(files) {
    const list = Array.from(files || []);
    if (!list.length) return;
    for (const f of list) await uploadAttachment(f, { silentPrompt: list.length > 1 });
    if (list.length > 1) nodeError(`${list.length}件を本文に追加しました`);
  }
  async function uploadAttachment(file, opts) {
    if (!serverMode()) { nodeError('添付はサーバー(DB)接続時のみ利用できます'); return; }
    async function send(token) {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('author', authorName());
      const headers = {};
      if (token) headers['X-Api-Token'] = token;
      if (userToken()) headers['X-User-Token'] = userToken();
      const res = await fetch(`${API}?action=upload`, { method: 'POST', headers, body: fd });
      let data = null; try { data = await res.json(); } catch (e) {}
      return { res, data };
    }
    try {
      nodeError('アップロード中…');
      while (true) {
        const { res, data } = await send(apiToken());
        if (res.status === 401) {
          if (/ログイン/.test((data && data.error) || '')) throw new Error('ログインが切れています。もう一度ログインしてください');
          const t = await askToken(data && data.error);
          if (t != null) { apiTokenInput.value = t; localStorage.setItem(TOKEN_KEY, t); updateEditLock(); continue; }
          throw new Error('編集には合言葉（トークン）が必要です');
        }
        if (!data || typeof data !== 'object') throw new Error('サーバー応答が不正です');
        if (!res.ok || data.ok === false) throw new Error(data.error || ('HTTP ' + res.status));
        if (data.is_image) {
          // 目印を一緒に入れて、差し込んだ画像そのものを確実に取り出す
          const mark = 'cbcimg' + Date.now() + Math.random().toString(36).slice(2, 7);
          placeEditorHtml(`<img src="${esc(data.url)}" alt="" data-new="${mark}"><br>`);
          const added = nodeBodyEditor.querySelector(`img[data-new="${mark}"]`);
          if (added) added.removeAttribute('data-new');
          nodeError(hasEditorRange() ? '画像をカーソルの位置に入れました' : '画像を本文の下に追加しました');
          // 1枚だけのときは、続けて名称・大きさを指定できるようにする
          if (added && !(opts && opts.silentPrompt)) openImgNameDialog(added);
        } else {
          const nm = data.name || 'ファイル';
          placeEditorHtml(`<a class="tm-filechip" href="${esc(data.url)}">${fileIcon(nm)} ${esc(nm)}</a> `);
          nodeError('ファイルを追加しました');
        }
        break;
      }
    } catch (e) { nodeError('アップロード失敗：' + e.message); }
  }
  if (nodeImgBtn) {
    nodeImgBtn.addEventListener('click', () => {
      if (!serverMode()) { nodeError('添付はサーバー(DB)接続時のみ利用できます'); return; }
      nodeImgFile.click();
    });
    nodeImgFile.addEventListener('change', () => {
      uploadAttachments(nodeImgFile.files); nodeImgFile.value = '';
    });
    nodeFileBtn.addEventListener('click', () => {
      if (!serverMode()) { nodeError('添付はサーバー(DB)接続時のみ利用できます'); return; }
      nodeFileFile.click();
    });
    nodeFileFile.addEventListener('change', () => {
      uploadAttachments(nodeFileFile.files); nodeFileFile.value = '';
    });
    // カーソル位置を追いかける（画像をここへ差し込むため）
    ['keyup', 'mouseup', 'touchend', 'blur'].forEach((ev) =>
      nodeBodyEditor.addEventListener(ev, saveEditorRange));
    // 右クリック → 独自メニュー（画像の切り取り・コピー／その場所へ貼り付け）
    nodeBodyEditor.addEventListener('contextmenu', (e) => {
      const img = e.target.closest('img');
      if (!img && !imgClip) return; // 画像でもなく貼るものも無いときは、ブラウザ標準のメニューに任せる
      e.preventDefault();
      showImgCtx(e.clientX, e.clientY, img);
    });
    // タブレット・スマホ用：長押しでも同じメニューを出す
    let lpTimer = null, lpFired = false;
    nodeBodyEditor.addEventListener('touchstart', (e) => {
      lpFired = false;
      const t = e.touches && e.touches[0];
      if (!t) return;
      const img = e.target.closest('img');
      if (!img && !imgClip) return;
      const x = t.clientX, y = t.clientY;
      clearTimeout(lpTimer);
      lpTimer = setTimeout(() => { lpFired = true; showImgCtx(x, y, img); }, 550);
    }, { passive: true });
    ['touchmove', 'touchend', 'touchcancel'].forEach((ev) =>
      nodeBodyEditor.addEventListener(ev, () => clearTimeout(lpTimer), { passive: true }));
    // 長押しでメニューを出したときは、そのあとの通常タップ（名称ダイアログ）を止める
    nodeBodyEditor.addEventListener('click', (e) => {
      if (lpFired) { lpFired = false; e.preventDefault(); e.stopPropagation(); }
    }, true);
    document.addEventListener('selectionchange', () => {
      if (document.activeElement === nodeBodyEditor) saveEditorRange();
    });
    // 画像ファイルをエディタへドラッグ＆ドロップ → 落とした位置に差し込む
    const dragHasFiles = (e) => {
      const t = e.dataTransfer && e.dataTransfer.types;
      return !!(t && Array.prototype.indexOf.call(t, 'Files') !== -1);
    };
    nodeBodyEditor.addEventListener('dragover', (e) => {
      if (!dragHasFiles(e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      nodeBodyEditor.classList.add('is-dropping');
    });
    nodeBodyEditor.addEventListener('dragleave', (e) => {
      if (e.target === nodeBodyEditor) nodeBodyEditor.classList.remove('is-dropping');
    });
    nodeBodyEditor.addEventListener('drop', (e) => {
      if (!dragHasFiles(e)) return;
      e.preventDefault();
      nodeBodyEditor.classList.remove('is-dropping');
      const r = editorRangeFromPoint(e.clientX, e.clientY);
      if (r) editorRange = r; // 落とした場所へ入れる
      uploadAttachments(e.dataTransfer.files);
    });
    nodeBodyEditor.addEventListener('paste', (e) => {
      const cd = e.clipboardData;
      const items = cd && cd.items;
      // 画像（スクリーンショット等）の貼り付けはアップロード。
      // 貼り付け直前のカーソル位置に入れたいので、ここで位置を控えておく。
      if (items) {
        const imgs = [];
        for (const it of items) {
          if (it.type && it.type.indexOf('image/') === 0) {
            const f = it.getAsFile();
            if (f) imgs.push(f);
          }
        }
        if (imgs.length) {
          e.preventDefault();
          saveEditorRange();
          uploadAttachments(imgs);
          return;
        }
      }
      if (!cd) return;
      // リッチテキスト（文字サイズ・色・太字など）があればそれを保持して貼り付け
      const html = cd.getData('text/html');
      if (html && html.trim()) {
        e.preventDefault();
        insertEditorHtml(sanitizePastedHtml(html));
        return;
      }
      // プレーンテキストのみの場合は改行を保ちつつURLをリンク化
      const text = cd.getData('text/plain');
      if (text == null || text === '') return; // ファイル等はブラウザ既定に任せる
      e.preventDefault();
      insertEditorHtml(plainToHtml(text));
    });
    // 編集画面：画像タップで「名称の入力・削除」、添付ファイルはタップで削除
    nodeBodyEditor.addEventListener('click', (e) => {
      const img = e.target.closest('img');
      if (img) { e.preventDefault(); openImgNameDialog(img); return; }
      const chip = e.target.closest('a.tm-filechip');
      if (!chip) return;
      e.preventDefault();
      askConfirm('この添付ファイルを削除しますか？', () => { removeEditorEl(chip); }, '削除');
    });
  }
  function removeEditorEl(el) {
    const next = el.nextSibling;
    el.remove();
    if (next && next.nodeType === 1 && next.tagName === 'BR') next.remove();
    else if (next && next.nodeType === 3 && !next.nodeValue.trim()) next.remove();
    nodeBodyEditor.focus();
  }

  /* ---------- 画像の名称ダイアログ（キャプション＋削除） ---------- */
  const imgNameDialog = $('#imgNameDialog');
  const imgNameForm = $('#imgNameForm');
  let imgNameTarget = null;
  // 選択中の大きさ（'s' 小 / 'm' 中 / 'l' 大＝既定）
  let imgSizePick = 'l';
  function imgSizeOf(img) {
    if (img.classList.contains('tm-img-s')) return 's';
    if (img.classList.contains('tm-img-m')) return 'm';
    return 'l';
  }
  function paintImgSizeRow() {
    document.querySelectorAll('#imgSizeRow .tm-imgsize').forEach((b) => {
      b.classList.toggle('is-on', b.dataset.imgsize === imgSizePick);
    });
  }
  { const row = $('#imgSizeRow'); if (row) row.addEventListener('click', (e) => {
    const b = e.target.closest('[data-imgsize]');
    if (!b) return;
    imgSizePick = b.dataset.imgsize;
    paintImgSizeRow();
  }); }
  function openImgNameDialog(img) {
    imgNameTarget = img;
    const prev = $('#imgNamePreview');
    if (prev) prev.src = img.getAttribute('src') || '';
    $('#imgNameInput').value = img.getAttribute('alt') || '';
    imgSizePick = imgSizeOf(img);
    paintImgSizeRow();
    const wrapChk = $('#imgWrapChk');
    if (wrapChk) wrapChk.checked = img.classList.contains('tm-img-wrap');
    imgNameDialog.showModal();
    setTimeout(() => $('#imgNameInput').focus(), 30);
  }
  imgNameForm.addEventListener('submit', (e) => {
    e.preventDefault();
    if (imgNameTarget) {
      const v = $('#imgNameInput').value.trim();
      if (v) { imgNameTarget.setAttribute('alt', v); imgNameTarget.setAttribute('title', v); }
      else { imgNameTarget.setAttribute('alt', ''); imgNameTarget.removeAttribute('title'); }
      // 大きさ・回り込みをクラスで反映（大＝クラス無しが既定）
      imgNameTarget.classList.remove('tm-img-s', 'tm-img-m');
      if (imgSizePick === 's') imgNameTarget.classList.add('tm-img-s');
      else if (imgSizePick === 'm') imgNameTarget.classList.add('tm-img-m');
      const wrapChk = $('#imgWrapChk');
      imgNameTarget.classList.toggle('tm-img-wrap', !!(wrapChk && wrapChk.checked));
      if (!imgNameTarget.getAttribute('class')) imgNameTarget.removeAttribute('class');
    }
    imgNameDialog.close();
  });
  /* ---------- 画像の右クリック（長押し）メニュー：切り取り／コピー／貼り付け ----------
     ブラウザ標準の右クリックメニューでは、本文の中で画像を思った場所へ移動できないため、
     アプリ独自のメニューを出す。切り取った（コピーした）画像は覚えておき、
     貼り付けたい場所で右クリック →「ここに貼り付け」で差し込む。
     別の項目を開いてから貼り付けることもできる（項目をまたいだ画像の移動）。 */
  const imgCtxMenu = $('#imgCtxMenu');
  let imgClip = null;       // 切り取り／コピーした画像 { html, mode }
  let ctxTargetImg = null;  // 右クリックした画像（画像以外なら null）
  let ctxRange = null;      // 貼り付け先のカーソル位置
  function hideImgCtx() { if (imgCtxMenu) imgCtxMenu.hidden = true; ctxTargetImg = null; }
  function showImgCtx(x, y, img) {
    if (!imgCtxMenu) return;
    ctxTargetImg = img || null;
    ctxRange = img ? null : editorRangeFromPoint(x, y);
    // 画像の上なら「切り取り・コピー・削除」、それ以外の場所なら「貼り付け」
    imgCtxMenu.querySelectorAll('[data-ctx]').forEach((b) => {
      const forImg = ['cut', 'copy', 'delete'].indexOf(b.dataset.ctx) !== -1;
      b.hidden = forImg ? !ctxTargetImg : !!ctxTargetImg;
      if (b.dataset.ctx === 'paste') b.disabled = !imgClip;
    });
    imgCtxMenu.hidden = false;
    // 画面からはみ出さない位置に出す
    const r = imgCtxMenu.getBoundingClientRect();
    imgCtxMenu.style.left = Math.max(8, Math.min(x, window.innerWidth - r.width - 8)) + 'px';
    imgCtxMenu.style.top = Math.max(8, Math.min(y, window.innerHeight - r.height - 8)) + 'px';
  }
  if (imgCtxMenu) {
    imgCtxMenu.addEventListener('click', (e) => {
      const b = e.target.closest('[data-ctx]');
      if (!b || b.disabled) return;
      const k = b.dataset.ctx;
      if ((k === 'cut' || k === 'copy') && ctxTargetImg) {
        imgClip = { html: ctxTargetImg.outerHTML, mode: k };
        if (k === 'cut') removeEditorEl(ctxTargetImg);
        nodeError(k === 'cut'
          ? '画像を切り取りました。貼り付けたい場所を右クリック（長押し）してください。'
          : '画像をコピーしました。貼り付けたい場所を右クリック（長押し）してください。');
      } else if (k === 'delete' && ctxTargetImg) {
        const t = ctxTargetImg;
        askConfirm('この画像を削除しますか？', () => removeEditorEl(t), '削除');
      } else if (k === 'paste' && imgClip) {
        if (ctxRange) editorRange = ctxRange;
        placeEditorHtml(imgClip.html + '<br>');
        if (imgClip.mode === 'cut') imgClip = null; // 切り取りは1回だけ貼れる
        nodeError('画像を貼り付けました');
      }
      hideImgCtx();
    });
    document.addEventListener('click', (e) => {
      if (!imgCtxMenu.hidden && !e.target.closest('#imgCtxMenu')) hideImgCtx();
    });
    // Escでメニューを閉じる。<dialog> はEscで閉じてしまうので、メニューが開いている
    // ときは編集ダイアログごと閉じないよう、ここで食い止める（入力中の内容を守る）。
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || imgCtxMenu.hidden) return;
      e.preventDefault();
      e.stopPropagation();
      hideImgCtx();
    }, true);
  }
  $('#imgNameCancel').addEventListener('click', () => imgNameDialog.close());
  $('#imgNameDelete').addEventListener('click', () => {
    if (!imgNameTarget) { imgNameDialog.close(); return; }
    const img = imgNameTarget;
    askConfirm('この画像を削除しますか？', () => { removeEditorEl(img); imgNameDialog.close(); }, '削除');
  });

  /* ---------- confirm dialog ---------- */
  const confirmDialog = $('#confirmDialog');
  const confirmMsg = $('#confirmMsg');
  const confirmOk = $('#confirmOk');
  let confirmAction = null;

  function askConfirm(msg, action, okLabel = '実行') {
    confirmMsg.textContent = msg;
    confirmOk.textContent = okLabel;
    confirmAction = action;
    confirmDialog.showModal();
  }
  confirmOk.addEventListener('click', () => {
    if (confirmAction) confirmAction();
    confirmAction = null;
    confirmDialog.close();
  });
  $('#confirmCancel').addEventListener('click', () => confirmDialog.close());

  /* ---------- token dialog（編集の合言葉） ---------- */
  const tokenDialog = $('#tokenDialog');
  const tokenForm = $('#tokenForm');
  const tokenInput = $('#tokenInput');
  const tokenErrorEl = $('#tokenError');
  let tokenResolve = null;
  function askToken(message) {
    return new Promise((resolve) => {
      tokenResolve = resolve;
      tokenInput.value = apiToken() || '';
      tokenErrorEl.textContent = (message && /トークン|合言葉|401/.test(message))
        ? '合言葉が違います。もう一度入力してください。'
        : (message || '');
      tokenDialog.showModal();
      tokenInput.focus();
      tokenInput.select();
    });
  }
  function resolveToken(v) { const r = tokenResolve; tokenResolve = null; if (r) r(v); }
  tokenForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const v = tokenInput.value.trim();
    tokenDialog.close();
    resolveToken(v || null);
  });
  $('#tokenCancel').addEventListener('click', () => { tokenDialog.close(); resolveToken(null); });
  tokenDialog.addEventListener('cancel', () => resolveToken(null));

  /* ---------- admin password dialog（初期化などの保護） ---------- */
  // 管理者パスワードはこのファイルに書かない（誰でも読めるため）。入力された値をサーバーで
  // 確認し、在庫の修正で使うあいだだけメモリに持つ（保存しない・ログアウトで消す）。
  let adminPw = '';
  const adminDialog = $('#adminDialog');
  const adminForm = $('#adminForm');
  const adminInput = $('#adminInput');
  const adminErrorEl = $('#adminError');
  let adminResolve = null;
  function askAdmin() {
    return new Promise((resolve) => {
      adminResolve = resolve;
      adminInput.value = '';
      adminErrorEl.textContent = '';
      adminDialog.showModal();
      adminInput.focus();
    });
  }
  function resolveAdmin(ok) { const r = adminResolve; adminResolve = null; if (r) r(ok); }
  adminForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!serverMode()) { adminErrorEl.textContent = 'サーバー接続時のみ利用できます。'; return; }
    const pw = adminInput.value;
    try {
      await apiCall('admin_check', { method: 'POST', body: { admin: pw } });
      adminPw = pw; adminInput.value = '';
      adminDialog.close(); resolveAdmin(true);
    } catch (err) {
      if (err.needLogin) { adminDialog.close(); resolveAdmin(false); return; }
      adminErrorEl.textContent = /管理者パスワード/.test(err.message) ? 'パスワードが違います。' : err.message;
      adminInput.select();
    }
  });
  $('#adminCancel').addEventListener('click', () => { adminDialog.close(); resolveAdmin(false); });
  adminDialog.addEventListener('cancel', () => resolveAdmin(false));

  /* ---------- unlock dialog（項目の閲覧パスワード） ---------- */
  const unlockDialog = $('#unlockDialog');
  const unlockForm = $('#unlockForm');
  const unlockInput = $('#unlockInput');
  const unlockMsg = $('#unlockMsg');
  const unlockErrorEl = $('#unlockError');
  let unlockResolve = null;
  function askUnlock(title, err) {
    return new Promise((resolve) => {
      unlockResolve = resolve;
      unlockInput.value = '';
      if (unlockMsg) unlockMsg.textContent = `「${title || ''}」は閲覧パスワードで保護されています。`;
      unlockErrorEl.textContent = err || '';
      unlockDialog.showModal();
      unlockInput.focus();
    });
  }
  function resolveUnlock(v) { const r = unlockResolve; unlockResolve = null; if (r) r(v); }
  unlockForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const v = unlockInput.value;
    unlockDialog.close();
    resolveUnlock(v === '' ? null : v);
  });
  $('#unlockCancel').addEventListener('click', () => { unlockDialog.close(); resolveUnlock(null); });
  unlockDialog.addEventListener('cancel', () => resolveUnlock(null));

  function confirmDelete(id) {
    const node = findNode(id);
    if (!node) return;
    const count = countDescendants(node);
    const extra = count > 0 ? `（子項目 ${count} 件も一緒に削除されます）` : '';
    const shared = serverMode() ? '（共有データから削除されます）' : '';
    askConfirm(`「${node.title}」を削除しますか？${extra}${shared}`, async () => {
      try { await opDelete(id); renderEdit(); flashSaved('削除しました'); }
      catch (e) { flashSaved('削除に失敗：' + e.message); }
    }, '削除');
  }
  function countDescendants(node) {
    let c = 0;
    for (const child of node.children || []) c += 1 + countDescendants(child);
    return c;
  }

  /* ---------- reset ---------- */
  $('#resetBtn').addEventListener('click', async () => {
    if (!(await askAdmin())) return; // 管理者パスワードが必要
    const shared = serverMode() ? ' サーバー上の全員の共有データがサンプルに置き換わります。' : '';
    askConfirm('すべてのデータを初期状態（サンプル）に戻しますか？この操作は元に戻せません。' + shared, async () => {
      try {
        await opReplaceAll(seedData());
        openNodes = new Set();
        persistOpen();
        navRestart();
        renderEdit();
        flashSaved('初期化しました');
      } catch (e) { saveStatus.textContent = '✗ 初期化に失敗しました：' + e.message; }
    }, '初期化する');
  });

  /* ============================================================
     EXCEL  (.xlsx) 一括登録 — 大項目/中項目/小項目/内容/記入者 の階層形式
     SheetJS(vendor/xlsx.full.min.js) を利用
     ============================================================ */
  const XLS_HIER = ['大項目', '中項目', '小項目', '第4階層', '第5階層', '第6階層'];
  const XLS_BODY = '内容（手順・説明）';
  const XLS_AUTHOR = '記入者';
  const xlsxOk = () => typeof XLSX !== 'undefined';

  // 記録用メタ付きのフラット行（replace_all 用）
  function treeToRowsMeta(nodes = tree, parentId = '', out = []) {
    nodes.forEach((n, idx) => {
      out.push({ id: n.id, parent_id: parentId, sort_order: idx, title: n.title, body: n.body || '', created_by: n.created_by || '', updated_by: n.updated_by || '' });
      treeToRowsMeta(n.children || [], n.id, out);
    });
    return out;
  }
  function maxDepth(nodes) {
    let m = 0;
    const walk = (a, d) => a.forEach((n) => { m = Math.max(m, d); walk(n.children || [], d + 1); });
    walk(nodes, 1);
    return m;
  }
  function countAll(nodes) {
    let c = 0;
    nodes.forEach((n) => { c += 1 + countAll(n.children || []); });
    return c;
  }
  function fillAuthor(nodes, name) {
    if (!name) return;
    nodes.forEach((n) => {
      if (!n.updated_by) n.updated_by = name;
      if (!n.created_by) n.created_by = name;
      fillAuthor(n.children || [], name);
    });
  }

  // tree -> アウトライン形式の二次元配列（Excel出力）
  function treeToOutlineAoa() {
    const depth = Math.max(3, Math.min(maxDepth(tree) || 1, XLS_HIER.length));
    const cols = XLS_HIER.slice(0, depth);
    const head = [...cols, XLS_BODY, XLS_AUTHOR];
    const aoa = [head];
    const walk = (nodes, d) => {
      nodes.forEach((n) => {
        const row = new Array(head.length).fill('');
        row[Math.min(d, cols.length - 1)] = n.title;
        const plainBody = htmlToPlain(n.body);
        if (plainBody) row[cols.length] = plainBody;
        const by = n.updated_by || n.created_by;
        if (by) row[cols.length + 1] = by;
        aoa.push(row);
        walk(n.children || [], d + 1);
      });
    };
    walk(tree, 0);
    return aoa;
  }

  // アウトライン形式 -> tree
  function outlineToTree(aoa) {
    if (!aoa || !aoa.length) return [];
    const header = aoa[0].map((h) => String(h == null ? '' : h).trim());
    const hierIdx = [];
    XLS_HIER.forEach((name) => { const i = header.indexOf(name); if (i >= 0) hierIdx.push(i); });
    let bodyIdx = header.findIndex((h) => /内容|手順|説明/.test(h));
    let authIdx = header.findIndex((h) => /記入|担当|作成者/.test(h));
    if (hierIdx.length === 0) {
      const end = bodyIdx >= 0 ? bodyIdx : header.length;
      for (let i = 0; i < end; i++) hierIdx.push(i);
      if (bodyIdx < 0 && header.length > hierIdx.length) bodyIdx = hierIdx.length;
    }
    const roots = [];
    const stack = [];
    for (let r = 1; r < aoa.length; r++) {
      const row = aoa[r] || [];
      let deepest = -1;
      for (let l = 0; l < hierIdx.length; l++) {
        const val = String(row[hierIdx[l]] == null ? '' : row[hierIdx[l]]).trim();
        if (val !== '') {
          const parentArr = l === 0 ? roots : (stack[l - 1] ? stack[l - 1].children : roots);
          let node = parentArr.find((x) => x.title === val);
          if (!node) { node = { id: uid(), title: val, body: '', children: [], created_by: '', updated_by: '' }; parentArr.push(node); }
          stack[l] = node; stack.length = l + 1;
          deepest = l;
        }
      }
      const body = bodyIdx >= 0 ? String(row[bodyIdx] == null ? '' : row[bodyIdx]).trim() : '';
      const auth = authIdx >= 0 ? String(row[authIdx] == null ? '' : row[authIdx]).trim() : '';
      const target = deepest >= 0 ? stack[deepest] : stack[stack.length - 1];
      if (target) {
        if (body) target.body = target.body ? target.body + '\n' + body : body;
        if (auth) { target.updated_by = auth; if (!target.created_by) target.created_by = auth; }
      }
    }
    return roots;
  }

  // サーバー/ローカルに部分木を作成（追加登録）
  async function createSubtree(nodes, parentId) {
    for (const n of nodes) {
      if (serverMode()) {
        const res = await apiCall('node_create', { method: 'POST', body: { parent_id: parentId || '', title: n.title, body: n.body || '', author: n.updated_by || authorName() } });
        const newId = res.node && res.node.id;
        if (newId && n.children && n.children.length) await createSubtree(n.children, newId);
      } else {
        const now = Date.now();
        const nn = { id: uid(), title: n.title, body: n.body || '', children: [], created_by: n.updated_by || authorName(), updated_by: n.updated_by || authorName(), created_at: now, updated_at: now };
        if (parentId) { const p = findNode(parentId); if (p) p.children.push(nn); } else tree.push(nn);
        if (n.children && n.children.length) await createSubtree(n.children, nn.id);
      }
    }
  }

  function buildTemplateWorkbook() {
    const head = ['大項目', '中項目', '小項目', XLS_BODY, XLS_AUTHOR];
    const rows = [
      head,
      ['リテイルオンサイト', '搬入', '台車の手配', '1. 台車を1階に用意\n2. 搬入経路を確認', '山田'],
      ['リテイルオンサイト', '搬入', 'エレベーター確認', '使用可能時間を管理室に確認する', ''],
      ['リテイルオンサイト', '設置', '', '什器を所定位置に設置し水平を確認', '佐藤'],
      ['トラブル対応', 'ネットワーク', 'つながらない', '1. ルーターを再起動\n2. LANケーブルを挿し直す', '田中'],
    ];
    const ws = XLSX.utils.aoa_to_sheet(rows);
    ws['!cols'] = [{ wch: 18 }, { wch: 16 }, { wch: 18 }, { wch: 44 }, { wch: 10 }];
    const help = [
      ['Case By Case 一括登録用ひな型 — 使い方'], [''],
      ['1) 「登録」シートの2行目以降に、項目を1行ずつ入力してください。'],
      ['2) 列の意味'],
      ['   大項目/中項目/小項目 … 階層（大きい分類→小さい項目）'],
      ['   内容（手順・説明） … 選んだときに表示する手順。セル内改行(Alt+Enter)で段落、'],
      ['                        行頭「- 」で箇条書き、「# 」で見出しになります。'],
      ['   記入者 … 入力した人の名前（任意）'],
      ['3) 同じ大項目・中項目は各行に繰り返してOK（自動でまとめられます）。'],
      ['4) 中項目・小項目を空欄にすると、上位の項目に内容が付きます。'],
      ['5) さらに深い階層は「第4階層」「第5階層」列を追加できます。'],
      ['6) アプリの編集モード →「Excel一括登録」で読み込みます（置き換え/追加）。'],
    ];
    const wsH = XLSX.utils.aoa_to_sheet(help);
    wsH['!cols'] = [{ wch: 72 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, '登録');
    XLSX.utils.book_append_sheet(wb, wsH, '使い方');
    return wb;
  }

  $('#xlsxExportBtn').addEventListener('click', () => {
    if (!xlsxOk()) { flashSaved('Excelライブラリを読み込めませんでした'); return; }
    const ws = XLSX.utils.aoa_to_sheet(treeToOutlineAoa());
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'マニュアル');
    XLSX.writeFile(wb, `manual-${new Date().toISOString().slice(0, 10)}.xlsx`);
    flashSaved('Excelを出力しました');
  });
  $('#xlsxTemplateBtn').addEventListener('click', () => {
    if (!xlsxOk()) { flashSaved('Excelライブラリを読み込めませんでした'); return; }
    XLSX.writeFile(buildTemplateWorkbook(), '登録用ひな型.xlsx');
    flashSaved('ひな型を出力しました');
  });

  /* ---------- 完全バックアップ（JSON）：色・文字サイズ・入力欄・ユーザー権限もそのまま保存/復元 ---------- */
  { const be = $('#backupExportBtn'); if (be) be.addEventListener('click', async () => {
    try {
      const d = await apiCall('backup_export');
      const backup = d.backup || d;
      const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `casebycase-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      flashSaved('完全バックアップ（JSON）を出力しました');
    } catch (e) { flashSaved('バックアップ出力に失敗：' + e.message); }
  }); }

  const backupFile = $('#backupFile');
  { const bi = $('#backupImportBtn'); if (bi && backupFile) bi.addEventListener('click', () => backupFile.click()); }
  if (backupFile) backupFile.addEventListener('change', () => {
    const f = backupFile.files[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      let parsed = null;
      try { parsed = JSON.parse(reader.result); }
      catch (e) { flashSaved('JSONを読み込めませんでした（ファイルが壊れている可能性があります）'); backupFile.value = ''; return; }
      const b = (parsed && parsed.backup) ? parsed.backup : parsed;
      if (!b || !Array.isArray(b.nodes)) { flashSaved('完全バックアップのJSONではないようです（nodes がありません）'); backupFile.value = ''; return; }
      const nUsers = Array.isArray(b.users) ? b.users.length : 0;
      askConfirm(`このバックアップで全データを置き換えます（項目 ${b.nodes.length} 件・ユーザー権限 ${nUsers} 件）。色・文字サイズ・入力欄も復元され、現在のサーバー上のデータは上書きされます。よろしいですか？`, async () => {
        try {
          const r = await apiCall('backup_import', { method: 'POST', body: { backup: b } });
          await reloadFromServer();
          navRestart();
          renderEdit();
          flashSaved(`復元しました（項目 ${r.nodes} 件 / ユーザー権限 ${r.users} 件）`);
        } catch (e) { saveStatus.textContent = '✗ 復元に失敗：' + e.message; }
      }, '復元する');
      backupFile.value = '';
    };
    reader.readAsText(f);
  });

  /* ---------- 自動バックアップの履歴（管理者ダイアログ） ---------- */
  const backupHistDialog = $('#backupHistDialog');
  function backupHistMsg(m, isErr) { const el = $('#backupHistMsg'); if (el) { el.textContent = m || ''; el.style.color = isErr ? 'var(--tm-danger)' : ''; } }
  function fmtBytes(n) {
    n = Number(n) || 0;
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
    return (n / 1024 / 1024).toFixed(1) + ' MB';
  }
  async function refreshBackupHist() {
    const wrap = $('#backupHistWrap'); if (!wrap) return;
    wrap.innerHTML = '<div class="tm-trip-empty">読み込み中…</div>';
    try {
      const d = await apiCall('backup_list');
      const items = d.items || [];
      if (!items.length) { wrap.innerHTML = '<div class="tm-trip-empty">自動バックアップはまだありません（12時以降にアクセスがあると作成されます）。</div>'; return; }
      const rows = items.map((it) => {
        const dt = new Date(it.created_at);
        const created = isNaN(dt.getTime()) ? '' : dt.toLocaleString('ja-JP');
        return `<tr>
          <td>${esc(it.date)}</td>
          <td>${esc(created)}</td>
          <td class="num">${esc(fmtBytes(it.size))}</td>
          <td><div class="tm-trip-ops">
            <button class="tm-btn tm-btn-outline tm-btn-sm" data-bdl="${esc(it.name)}" type="button">&#8681; ダウンロード</button>
            <button class="tm-btn tm-btn-danger-outline tm-btn-sm" data-bdel="${esc(it.name)}" type="button">削除</button>
          </div></td>
        </tr>`;
      }).join('');
      wrap.innerHTML = `<table class="tm-trip-table">
        <thead><tr><th>日付</th><th>作成日時</th><th class="num">サイズ</th><th>操作</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>`;
    } catch (e) { wrap.innerHTML = `<div class="tm-trip-empty">読み込みに失敗：${esc(e.message)}</div>`; }
  }
  async function openBackupHist() {
    if (!backupHistDialog || !(session && session.isAdmin)) return;
    backupHistMsg('');
    await refreshBackupHist();
    backupHistDialog.showModal();
    syncTrap();
  }
  { const b = $('#backupHistBtn'); if (b) b.addEventListener('click', openBackupHist); }
  if (backupHistDialog) {
    backupHistDialog.addEventListener('close', () => { syncTrap(); });
    { const c = $('#backupHistClose'); if (c) c.addEventListener('click', () => backupHistDialog.close()); }
    { const r = $('#backupHistRefresh'); if (r) r.addEventListener('click', refreshBackupHist); }
    { const wrap = $('#backupHistWrap'); if (wrap) wrap.addEventListener('click', async (e) => {
      const dl = e.target.closest('[data-bdl]');
      if (dl) {
        const name = dl.dataset.bdl;
        backupHistMsg('ダウンロード準備中…');
        try {
          const d = await apiCall('backup_get', { method: 'POST', body: { name } });
          const backup = d.backup || d;
          const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json;charset=utf-8' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url; a.download = name; a.click();
          URL.revokeObjectURL(url);
          backupHistMsg('ダウンロードしました');
        } catch (ex) { backupHistMsg('ダウンロードに失敗：' + ex.message, true); }
        return;
      }
      const del = e.target.closest('[data-bdel]');
      if (del) {
        const name = del.dataset.bdel;
        askConfirm(`この自動バックアップ（${name}）を削除しますか？元に戻せません。`, async () => {
          try { await apiCall('backup_delete', { method: 'POST', body: { name } }); await refreshBackupHist(); backupHistMsg('削除しました'); }
          catch (ex) { backupHistMsg('削除に失敗：' + ex.message, true); }
        }, '削除する');
      }
    }); }
  }

  const xlsxDialog = $('#xlsxDialog');
  const xlsxFile = $('#xlsxFile');
  let xlsxParsed = null;
  $('#xlsxImportBtn').addEventListener('click', () => {
    if (!xlsxOk()) { flashSaved('Excelライブラリを読み込めませんでした'); return; }
    xlsxFile.click();
  });
  xlsxFile.addEventListener('change', () => {
    const f = xlsxFile.files[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const wb = XLSX.read(new Uint8Array(reader.result), { type: 'array' });
        const sheet = wb.SheetNames.includes('登録') ? '登録' : wb.SheetNames[0];
        const aoa = XLSX.utils.sheet_to_json(wb.Sheets[sheet], { header: 1, defval: '' });
        const roots = outlineToTree(aoa);
        fillAuthor(roots, authorName());
        const count = countAll(roots);
        if (count === 0) { flashSaved('取り込める項目がありませんでした'); xlsxFile.value = ''; return; }
        xlsxParsed = roots;
        $('#xlsxMsg').innerHTML = `Excelから <b>${count}</b> 項目を読み取りました。<br>「置き換え」＝現在の内容をすべて入れ替え、「追加登録」＝現在の内容に加えます。`;
        $('#xlsxError').textContent = '';
        xlsxDialog.showModal();
      } catch (err) {
        flashSaved('Excel読込に失敗：' + err.message);
      }
      xlsxFile.value = '';
    };
    reader.readAsArrayBuffer(f);
  });
  async function runXlsxImport(mode) {
    if (!xlsxParsed) return;
    const roots = xlsxParsed;
    try {
      if (mode === 'replace') {
        if (serverMode()) { await apiCall('replace_all', { method: 'POST', body: { nodes: treeToRowsMeta(roots) } }); await reloadFromServer(); }
        else { tree = roots; persist(); }
      } else {
        await createSubtree(roots, null);
        if (serverMode()) await reloadFromServer(); else persist();
      }
      xlsxDialog.close();
      xlsxParsed = null;
      navRestart();
      renderEdit();
      flashSaved(mode === 'replace' ? 'Excelで置き換えました' : 'Excelから追加しました');
    } catch (err) {
      $('#xlsxError').textContent = '取込に失敗：' + err.message;
    }
  }
  $('#xlsxReplace').addEventListener('click', () => runXlsxImport('replace'));
  $('#xlsxAppend').addEventListener('click', () => runXlsxImport('append'));
  $('#xlsxCancel').addEventListener('click', () => { xlsxDialog.close(); xlsxParsed = null; });

  /* ============================================================
     SERVER SYNC  (PHP + DB backend: api.php)
     ============================================================ */
  const API = 'api.php';
  const TOKEN_KEY = 'treeManual.apiToken.v1';
  const USER_TOKEN_KEY = 'treeManual.userToken.v1';
  // ログインセッションのトークンだけは sessionStorage に保存する（localStorageと違い、
  // ブラウザ／タブを閉じると自動的に消える）。これにより、無操作タイムアウトや
  // 手動ログアウトの仕組みはそのまま保ちつつ、「ブラウザを閉じたら自動ログアウト」も実現する。
  function userToken() { return sessionStorage.getItem(USER_TOKEN_KEY) || ''; }
  let session = null; // { username, isAdmin, allowed(null=all) } ／未ログインは null
  const apiTokenInput = $('#apiToken');
  const serverStatusEl = $('#serverStatus');
  const syncStatusEl = $('#syncStatus');
  const serverNoteEl = $('#serverNote');

  let serverAvailable = false;   // api.php に到達できる
  let dbConnected = false;       // DB が使える → サーバーが正データ
  let hasToken = false;          // サーバー側でトークン必須か
  let hasGemini = false;         // サーバーに Gemini APIキーが設定済みか
  let aiOn = true;               // 管理者による AI表示ON/OFF（全端末共有・既定ON）
  let aiEnabled = false;         // 実際にAIボタンを表示するか（hasGemini かつ aiOn）
  let invOn = false;             // 管理者による 在庫管理の表示ON/OFF（全端末共有・既定OFF）
  let tripOn = true;             // 管理者による 交通費精算の表示ON/OFF（全端末共有・既定ON）
  let tripPos = 999;             // TOPの大項目一覧での「交通費精算」タイルの並び順
  let hasMaps = false;           // サーバーに Google マップのキーが設定済みか（交通費の距離計算）
  let travelOrigin = '東京都台東区台東2-1-1'; // 交通費の起点（サーバー設定で上書き）
  let logoOn = false;            // 管理者による ヘッダーロゴ表示ON/OFF（全端末共有）
  let logoUrl = '';              // ヘッダーロゴの画像URL（全端末共有）
  let backupMode = 'access';     // 自動バックアップの方法：'access'=アプリ利用時 / 'cron'=サーバーのcronのみ
  let dbError = null;
  let authRequired = false;      // Basic認証等でログインが必要（401）→ 中身を出さない

  /* ---------- ログアウト / 自動ログアウト（無操作タイマー） ---------- */
  const LOGOUT_KEY = 'treeManual.loggedOut.v1';
  // 無操作で自動ログアウトするまでの時間（既定9時間）。?idlemin=... で上書き可（テスト/運用調整用）
  let IDLE_LIMIT = 9 * 60 * 60 * 1000;
  try {
    const qs = new URLSearchParams(location.search);
    if (qs.has('idlemin')) IDLE_LIMIT = Math.max(0.05, parseFloat(qs.get('idlemin')) || 540) * 60 * 1000;
    else if (qs.has('idlems')) IDLE_LIMIT = Math.max(3000, parseInt(qs.get('idlems'), 10) || IDLE_LIMIT);
    else {
      const m = parseFloat(localStorage.getItem('treeManual.idleMin.v1'));
      if (m > 0) IDLE_LIMIT = m * 60 * 1000;
    }
  } catch (_) {}
  let loggedOut = false;         // アプリ側でログアウト状態（サーバーに繋がっても中身を出さない）
  let logoutReason = '';         // 'manual' | 'timeout'
  try {
    const raw = localStorage.getItem(LOGOUT_KEY);
    if (raw) { const o = JSON.parse(raw); loggedOut = !!o.out; logoutReason = o.reason || 'manual'; }
  } catch (_) {}
  // 最終操作時刻（端末に保存）。setTimeout は端末スリープ等で止まることがあるため、
  // 「最終操作からの経過時間」でも判定する。これにより9時間たてば復帰時に確実にログアウトする。
  const ACTIVE_KEY = 'treeManual.lastActive.v1';
  let lastActiveAt = Date.now();
  try { const t = parseInt(localStorage.getItem(ACTIVE_KEY), 10); if (t > 0) lastActiveAt = t; } catch (_) {}
  let _lastPersist = 0;
  let idleTimer = null;
  function idleExpired() { return (IDLE_LIMIT > 0) && (Date.now() - lastActiveAt) >= IDLE_LIMIT; }
  function resetIdleTimer() {
    if (idleTimer) { clearTimeout(idleTimer); idleTimer = null; }
    if (!serverMode()) return;          // 接続できていない間は計測しない
    if (!session) return;               // アプリ内ログイン中のみ計測
    if (!(IDLE_LIMIT > 0)) return;
    const remain = IDLE_LIMIT - (Date.now() - lastActiveAt);
    if (remain <= 0) { appLogout('timeout'); return; }
    idleTimer = setTimeout(() => { appLogout('timeout'); }, remain);
  }
  // 操作があったら最終操作時刻を更新（localStorageへの書き込みは5秒に1回まで）
  function markActive() {
    lastActiveAt = Date.now();
    if (lastActiveAt - _lastPersist > 5000) { _lastPersist = lastActiveAt; try { localStorage.setItem(ACTIVE_KEY, String(lastActiveAt)); } catch (_) {} }
    resetIdleTimer();
  }
  function idleCheck() { if (session && serverMode() && idleExpired()) appLogout('timeout'); }
  ['pointerdown', 'keydown', 'touchstart', 'wheel', 'mousemove'].forEach((ev) => {
    document.addEventListener(ev, () => { if (session) markActive(); }, { passive: true });
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || !session) return;
    idleCheck();                    // 復帰時に半日超過していれば即ログアウト
    if (session) resetIdleTimer();  // まだ有効なら残り時間で計測しなおす（復帰だけでは操作扱いにしない）
  });
  // タイマーが端末スリープ等で発火しない場合に備え、定期的にも経過をチェック（サーバー通信なし）
  setInterval(idleCheck, 60 * 1000);
  // ウィンドウが再びアクティブになったときも経過を確認（visibilitychange が出ない環境の保険）
  window.addEventListener('focus', () => { if (session) idleCheck(); });

  // ブラウザにキャッシュされた Basic認証の資格情報をできる限り消す（再ログインでパスワードを求めるため）
  function clearBasicAuth() {
    try {
      return fetch(`${API}?action=config&_logout=${Date.now()}`, {
        headers: { 'Authorization': 'Basic ' + btoa('logout:' + Date.now()) },
        cache: 'no-store',
      }).catch(() => {});
    } catch (_) { return Promise.resolve(); }
  }

  async function doLogout(reason = 'manual') {
    loggedOut = true;
    logoutReason = reason;
    try { localStorage.setItem(LOGOUT_KEY, JSON.stringify({ out: true, reason, at: Date.now() })); } catch (_) {}
    if (idleTimer) { clearTimeout(idleTimer); idleTimer = null; }
    // 編集トークンも破棄（再ログイン時に入れ直し）
    try { localStorage.removeItem(TOKEN_KEY); } catch (_) {}
    if (apiTokenInput) apiTokenInput.value = '';
    updateAuthGate();          // 「ログアウトしました」ゲートを表示し中身を隠す
    clearGatedContent();
    await clearBasicAuth();     // ベストエフォートで資格情報を破棄
    setServerStatus();
  }

  function doLogin() {
    // ログアウト状態を解除し、ページを再読み込み → 必要ならログイン画面（Basic認証）が表示される
    loggedOut = false; logoutReason = '';
    try { localStorage.removeItem(LOGOUT_KEY); } catch (_) {}
    try { location.reload(); } catch (_) {}
  }

  apiTokenInput.value = localStorage.getItem(TOKEN_KEY) || '';
  apiTokenInput.addEventListener('change', async () => {
    localStorage.setItem(TOKEN_KEY, apiTokenInput.value.trim());
    await detectServer();
    if (serverMode()) {
      try { await reloadFromServer(); if (!editView.hidden) renderEdit(); else navRestart(); } catch (e) {}
    }
  });

  function apiToken() { return (apiTokenInput.value || '').trim(); }

  function syncMsg(msg, isErr = false) {
    syncStatusEl.textContent = msg;
    syncStatusEl.classList.toggle('is-err', isErr);
    if (!isErr) {
      clearTimeout(syncMsg._t);
      syncMsg._t = setTimeout(() => { syncStatusEl.textContent = ''; }, 4000);
    }
  }

  async function apiCall(action, callOpts = {}) {
    const { method = 'GET', body = null } = callOpts;
    let busyRetry = 0; // DB接続数オーバー(1040)など一時的なエラーの自動リトライ回数
    // 401（トークン不足/相違）の間は、合言葉を入力してもらい繰り返しリトライ
    while (true) {
      const opts = { method, headers: {}, cache: 'no-store' };
      const tok = apiToken();
      if (tok) opts.headers['X-Api-Token'] = tok;
      if (userToken()) opts.headers['X-User-Token'] = userToken(); // アプリ内ログインのセッション
      if (body != null) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
      const res = await fetch(`${API}?action=${encodeURIComponent(action)}`, opts);
      let data = null;
      try { data = await res.json(); } catch (e) { /* non-JSON */ }
      if (data === null || typeof data !== 'object') throw new Error('サーバー応答が不正です（PHP未対応の可能性）');
      if (res.status === 401) {
        const err = data.error || '';
        // アプリ内ログインのセッション切れ／未ログインは、編集トークンではなくログイン画面へ
        if (/ログイン/.test(err)) {
          session = null;
          try { sessionStorage.removeItem(USER_TOKEN_KEY); } catch (_) {}
          showAppLogin();
          const e = new Error(err || 'ログインが必要です'); e.needLogin = true; throw e;
        }
        const t = await askToken(err);
        if (t != null) {
          apiTokenInput.value = t;
          localStorage.setItem(TOKEN_KEY, t);
          updateEditLock();
          continue; // 新しい合言葉で再試行
        }
        throw new Error(err || '編集には合言葉（トークン）が必要です');
      }
      if (!res.ok || data.ok === false) {
        const emsg = data.error || data.message || `HTTP ${res.status}`;
        // 一時的にDBの同時接続が上限（[1040] Too many connections 等）のときは、少し待って自動リトライ
        if (/too many connections|max_connections|max_user_connections/i.test(emsg) && busyRetry < 3) {
          busyRetry++;
          await new Promise((r) => setTimeout(r, 400 * busyRetry));
          continue;
        }
        throw new Error(emsg);
      }
      return data;
    }
  }

  function setServerStatus() {
    serverStatusEl.classList.remove('is-off', 'is-on', 'is-ftp');
    if (serverAvailable && dbConnected) {
      serverStatusEl.classList.add('is-on');
      serverStatusEl.textContent = hasToken ? 'DB接続済み（共有中・要トークン）' : 'DB接続済み（共有中）';
    } else if (serverAvailable && !dbConnected) {
      serverStatusEl.classList.add('is-ftp');
      serverStatusEl.textContent = 'DB未接続（設定を確認）';
    } else {
      serverStatusEl.classList.add('is-off');
      serverStatusEl.textContent = 'サーバー未接続（この端末のみ）';
    }
    const dis = !(serverAvailable && dbConnected);
    const rb = $('#reloadBtn'), mb = $('#migrateBtn');
    if (rb) rb.disabled = dis;
    if (mb) mb.disabled = dis;
    // ヘッダーの共有状態チップ（常時表示・端末間の食い違い診断用）
    const chip = $('#connChip');
    if (chip) {
      chip.classList.remove('is-shared', 'is-nodb', 'is-local', 'is-busy');
      if (serverAvailable && dbConnected) { chip.textContent = '● 共有中'; chip.classList.add('is-shared'); }
      else if (serverAvailable && !dbConnected) { chip.textContent = '● DB未接続'; chip.classList.add('is-nodb'); }
      else { chip.textContent = '● この端末のみ'; chip.classList.add('is-local'); }
      // 共有中でないときは、タップでサーバー接続（必要ならログイン）できるようにする
      const canConnect = !(serverAvailable && dbConnected);
      chip.classList.toggle('is-clickable', canConnect);
      chip.title = canConnect
        ? 'タップでサーバーに接続し、最新の情報を取得します'
        : 'データの共有状態（全端末で共有中）';
    }
    // DB接続エラーの内容を画面に表示（原因特定用）
    const eb = $('#dbErrorBar');
    if (eb) {
      if (serverAvailable && !dbConnected) {
        eb.hidden = false;
        eb.innerHTML = '⚠ サーバーのデータベースに接続できません。<b>config.php</b> の設定'
          + '（データベースホスト・データベース名・ユーザー名・パスワード）と、PHPのバージョン（7.4以上）をご確認ください。'
          + (dbError ? `<span class="tm-dberror-detail">詳細: ${esc(dbError)}</span>` : '');
      } else {
        eb.hidden = true;
      }
    }
    if (serverNoteEl && serverAvailable && !dbConnected && dbError) {
      serverNoteEl.textContent = 'DBに接続できません（config.php の設定をご確認ください）: ' + dbError;
    }
    updateEditLock();
  }

  // 編集にトークンが必要なのに未入力のとき、目立つ通知を出す
  function updateEditLock() {
    const lock = $('#editLock');
    if (lock) lock.hidden = !(serverMode() && hasToken && !apiToken());
  }
  $('#editLockBtn').addEventListener('click', async () => {
    const t = await askToken();
    if (t != null) {
      apiTokenInput.value = t;
      localStorage.setItem(TOKEN_KEY, t);
      updateEditLock();
      syncMsg('合言葉を設定しました');
    }
  });

  async function detectServer(retry) {
    retry = retry || 0;
    authRequired = false;
    try {
      // config は認証不要のはずなので、401 はサーバー側のログイン(Basic認証)未通過を意味する
      const headers = {};
      const tok = apiToken();
      if (tok) headers['X-Api-Token'] = tok;
      const res = await fetch(`${API}?action=config`, { headers, cache: 'no-store' });
      if (res.status === 401 || res.status === 403) {
        authRequired = true;
        serverAvailable = false; dbConnected = false; hasToken = false; dbError = null;
        updateAuthGate();
        setServerStatus();
        return;
      }
      const cfg = await res.json();
      serverAvailable = true;
      dbConnected = !!cfg.dbConnected;
      hasToken = !!cfg.hasToken;
      hasGemini = !!cfg.hasGemini;
      aiOn = (cfg.aiOn !== false);            // 管理者の表示ON/OFF（既定ON）
      aiEnabled = hasGemini && aiOn;          // 実際にAIボタンを出すか
      invOn = (cfg.invOn === true);           // 在庫管理の表示ON/OFF（既定OFF）
      tripOn = (cfg.tripOn !== false);        // 交通費精算の表示ON/OFF（既定ON）
      if (cfg.tripPos != null) tripPos = parseInt(cfg.tripPos, 10) || 0;
      hasMaps = !!cfg.hasMaps;                // Google マップのキー有無（交通費の距離計算）
      if (cfg.travelOrigin) travelOrigin = cfg.travelOrigin;
      logoOn = !!cfg.logoOn;                  // ヘッダーロゴの表示ON/OFF（既定OFF）
      logoUrl = cfg.logoUrl || '';            // ヘッダーロゴの画像URL
      backupMode = (cfg.backupMode === 'cron') ? 'cron' : 'access'; // 自動バックアップの方法
      dbError = cfg.error || null;
      updateAiToggleUI();
      updateInvToggleUI();
      updateTripToggleUI();
      updateLogoToggleUI();
      updateBackupModeUI();
      applyBrandLogo();
      refreshAiIndexUI();
      // DB接続が一時的な「接続数オーバー(1040)」で失敗しているだけなら、
      // 少し待って数回だけ自動リトライする（アクセス集中時に怖いエラー画面を出さない）。
      if (!dbConnected && dbError && /too many connections|max_connections|max_user_connections/i.test(dbError) && retry < 3) {
        await new Promise((r) => setTimeout(r, 500 * (retry + 1)));
        return detectServer(retry + 1);
      }
    } catch (e) {
      serverAvailable = false; dbConnected = false; hasToken = false; dbError = null;
    }
    updateAuthGate();
    setServerStatus();
    resetIdleTimer();   // 接続できていれば自動ログアウトの計測を開始/更新
  }
  // サーバー（ログイン＋DB）に正しく接続できているときだけ中身を表示する。
  // それ以外（未ログイン / 接続不可 / DB未接続）は全画面ゲートで中身を隠し、
  // この端末に残ったローカルの古いデータは一切表示しない。
  // 戻り値: null=接続OK / 'auth'=未ログイン / 'offline'=サーバー接続不可 / 'nodb'=DB未接続
  function gateReason() {
    if (loggedOut) return 'loggedout';
    if (authRequired) return 'auth';
    if (!serverAvailable) return 'offline';
    if (!dbConnected) return 'nodb';
    return null;
  }
  // 接続確認中（起動直後・再接続中）にゲートを「接続中」表示にして中身を隠す
  function showConnecting() {
    if (loggedOut) { updateAuthGate(); return; }  // ログアウト中は「ログアウトしました」を優先
    const gate = $('#authGate'); if (!gate) return;
    gate.hidden = false;
    const ico = $('#authGateIco'), title = $('#authGateTitle'), msg = $('#authGateMsg');
    const detail = $('#authGateDetail'), reload = $('#authReloadBtn'), retry = $('#authRetryBtn');
    if (ico) ico.innerHTML = '&#128246;';
    if (title) title.textContent = 'サーバーに接続しています…';
    if (msg) msg.innerHTML = '最新の共有データを読み込んでいます。しばらくお待ちください。';
    if (detail) { detail.hidden = true; detail.textContent = ''; }
    if (reload) reload.hidden = true;
    if (retry) retry.hidden = true;
    clearGatedContent();
  }
  function clearGatedContent() {
    document.querySelectorAll('dialog[open]').forEach((d) => { try { d.close(); } catch (_) {} });
    if (chatLog) chatLog.innerHTML = '';
    if (choiceDock) choiceDock.innerHTML = '';
    if (navAddDock) navAddDock.innerHTML = '';
    if (typeof editTree !== 'undefined' && editTree) editTree.innerHTML = '';
  }
  function updateAuthGate() {
    const gate = $('#authGate');
    const reason = gateReason();
    const active = !!reason;
    if (gate) {
      gate.hidden = !active;
      if (active) {
        const ico = $('#authGateIco'), title = $('#authGateTitle'), msg = $('#authGateMsg');
        const detail = $('#authGateDetail'), reload = $('#authReloadBtn'), retry = $('#authRetryBtn');
        let showRetry = true;
        if (reason === 'loggedout') {
          if (ico) ico.innerHTML = '&#128274;';
          if (title) title.textContent = 'ログアウトしました';
          if (msg) msg.innerHTML = (logoutReason === 'timeout'
            ? '一定時間操作がなかったため、自動的にログアウトしました。<br>'
            : 'ログアウトしました。<br>')
            + '続けるには、もう一度ログインしてください。';
          if (reload) reload.innerHTML = '&#128274; ログイン';
          showRetry = false;  // 再ログインは必ず再読み込み経由（パスワードを求めるため）
        } else if (reason === 'auth') {
          if (ico) ico.innerHTML = '&#128274;';
          if (title) title.textContent = 'ログインが必要です';
          if (msg) msg.innerHTML = 'このマニュアルを見るには、ID・パスワードでのログインが必要です。<br>'
            + '下のボタンで再読み込みし、表示されるログイン画面で入力してください。';
          if (reload) reload.innerHTML = '&#8635; 再読み込みしてログイン';
        } else if (reason === 'nodb') {
          if (ico) ico.innerHTML = '&#9888;';
          if (title) title.textContent = 'データベースに接続できません';
          if (msg) msg.innerHTML = 'サーバーのデータベースに接続できないため、内容を表示できません。<br>'
            + '管理者は <b>config.php</b> の設定とPHPのバージョンをご確認ください。';
          if (reload) reload.innerHTML = '&#8635; 再読み込みしてログイン';
        } else { // offline / unreachable
          if (ico) ico.innerHTML = '&#128246;';
          if (title) title.textContent = 'サーバーに接続してください';
          if (msg) msg.innerHTML = 'サーバー（共有データ）に接続できないため、内容を表示できません。<br>'
            + 'この端末に保存された内容は表示しません。ネットワークを確認し、ログインし直してください。';
          if (reload) reload.innerHTML = '&#8635; 再読み込みしてログイン';
        }
        if (reload) reload.hidden = false;
        if (retry) retry.hidden = !showRetry;
        if (detail) {
          if (dbError && reason !== 'auth' && reason !== 'loggedout') { detail.hidden = false; detail.textContent = '詳細: ' + dbError; }
          else { detail.hidden = true; detail.textContent = ''; }
        }
      }
    }
    if (active) clearGatedContent();
  }

  { const arb = $('#authReloadBtn'); if (arb) arb.addEventListener('click', () => {
    if (loggedOut) { doLogin(); return; }  // ログアウト状態を解除してから再読み込み
    try { location.reload(); } catch (_) {}
  }); }
  { const lo = $('#footerLogout'); if (lo) lo.addEventListener('click', () => {
    askConfirm('ログアウトします。再び見るにはログインが必要です。よろしいですか？',
      () => { appLogout('manual'); }, 'ログアウト');
  }); }
  { const rb = $('#authRetryBtn'); if (rb) rb.addEventListener('click', async () => {
    rb.disabled = true; const t = rb.textContent; rb.textContent = '接続中…';
    showConnecting();
    try { await detectServer(); } catch (_) {}
    if (serverMode()) { try { await reloadFromServer(); } catch (_) {} setMode('nav'); }
    rb.disabled = false; rb.textContent = t;
  }); }

  // ヘッダーの接続チップ：未接続（この端末のみ）のときタップでサーバーへ接続し直す。
  // まず再接続を試み、それでも繋がらなければログイン画面を出すため再読み込みを促す。
  { const chip = $('#connChip'); if (chip) chip.addEventListener('click', async () => {
    if (serverMode()) return; // 共有中のときは何もしない
    chip.classList.add('is-busy');
    chip.textContent = '● 接続中…';
    try { await detectServer(); } catch (_) {}
    if (authRequired) { return; } // ログインゲートが表示される
    if (serverMode()) {
      try { syncMsg('サーバーに接続中…'); await reloadFromServer(); } catch (_) {}
      if (!editView.hidden) renderEdit(); else navRestart();
      syncMsg('サーバーに接続しました。最新の情報を表示しています');
      return;
    }
    setServerStatus(); // チップ表示を元に戻す
    if (serverAvailable && !dbConnected) {
      syncMsg('サーバーには繋がりましたが、データベースに接続できません（管理者に確認してください）', true);
      return;
    }
    askConfirm(
      'サーバーに接続できませんでした。ログイン画面を表示して接続をやり直しますか？（ログイン後、最新の情報が表示されます）',
      () => { try { location.reload(); } catch (_) {} },
      'ログインして接続'
    );
  }); }

  $('#reloadBtn').addEventListener('click', async () => {
    if (!serverMode()) { syncMsg('サーバー未接続です', true); return; }
    try {
      syncMsg('最新に更新中…');
      await reloadFromServer();
      if (!editView.hidden) renderEdit(); else navRestart();
      syncMsg('最新に更新しました');
    } catch (e) { syncMsg('更新に失敗：' + e.message, true); }
  });

  $('#migrateBtn').addEventListener('click', () => {
    if (!serverMode()) { syncMsg('サーバー未接続です', true); return; }
    askConfirm('この端末の現在の内容で、サーバー（全員の共有データ）を置き換えて登録します。よろしいですか？', async () => {
      try {
        syncMsg('サーバーへ登録中…');
        await apiCall('replace_all', { method: 'POST', body: { nodes: treeToRowsMeta() } });
        await reloadFromServer();
        renderEdit();
        syncMsg('サーバーへ登録しました');
      } catch (e) { syncMsg('登録に失敗：' + e.message, true); }
    }, '登録する');
  });

  /* ---------- 他端末の変更を反映（軽いポーリング + 可視化時） ---------- */
  async function pollTick() {
    if (session && idleExpired()) { appLogout('timeout'); return; } // 無操作が上限を超えていれば必ずログアウト
    if (!serverMode() || document.hidden) return;
    if (nodeDialog.open || confirmDialog.open) return; // 編集中は邪魔しない
    try {
      const data = await apiCall('tree');
      const rows = data.nodes || [];
      const h = rowsHash(rows);
      if (h !== lastTreeHash) {
        applyRows(rows);
        await reapplyUnlocks();
        if (!editView.hidden) renderEdit(); else renderNav();
        syncMsg('他の端末の変更を反映しました');
      }
    } catch (e) { /* 一時的なエラーは無視 */ }
  }
  setInterval(pollTick, 30000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) pollTick(); });

  /* ============================================================
     MODE SWITCH
     ============================================================ */
  const navView = $('#navView');
  const editView = $('#editView');
  const invViewEl = $('#invView');
  const navModeBtn = $('#navModeBtn');
  const editModeBtn = $('#editModeBtn');

  function setMode(mode) {
    const isNav = mode === 'nav';
    navReorder = false; // モード切替時は簡易並べ替えを解除
    invOpen = false;    // モード切替時は在庫管理を閉じる
    invAdmin = false;
    tripOpen = false;   // モード切替時は交通費を閉じる
    if (invViewEl) invViewEl.hidden = true;
    if (tripViewEl) tripViewEl.hidden = true;
    navView.hidden = !isNav;
    editView.hidden = isNav;
    navModeBtn.classList.toggle('is-active', isNav);
    editModeBtn.classList.toggle('is-active', !isNav);
    breadcrumbBar.style.display = isNav ? '' : 'none';
    // 修正画面を開くたびに索引の状況を取り直す（起動直後はまだ未ログインで判定できないため）
    if (!isNav) refreshAiIndexUI();
    if (isNav) {
      // re-validate navPath against possibly edited tree
      navPath = navPath.filter((id) => findNode(id));
      let valid = [];
      let cursor = tree;
      for (const id of navPath) {
        const found = cursor.find((x) => x.id === id);
        if (!found) break;
        valid.push(id);
        cursor = found.children;
      }
      navPath = valid;
      renderNav();
    } else {
      updateEditLock();
      renderEdit();
    }
  }
  navModeBtn.addEventListener('click', () => { setMode('nav'); syncTrap(); });
  editModeBtn.addEventListener('click', () => { setMode('edit'); syncTrap(); });

  /* ============================================================
     交通費（Travel Expense）— オンサイト案件の移動費を登録・集計
     ============================================================ */
  const tripViewEl = $('#tripView');
  let tripEditingId = '';   // 編集中のレコードID（空＝新規）
  let tripListData = [];    // 直近に取得した一覧（Excel出力にも使う）
  let tripReturnMode = 'nav';
  function tripMsg(m, isErr) { const el = $('#tripMsg'); if (el) { el.textContent = m || ''; el.style.color = isErr ? 'var(--tm-danger)' : ''; } }
  // 画面中央に一瞬だけ大きく出す完了メッセージ（交通費の登録完了など、見落としやすい通知を目立たせる）。
  // 履歴・編集ポップアップ（<dialog>）が開いたままのことがあるが、<dialog> は常に最前面の
  // 「トップレイヤー」で描画されるため、ただの固定配置divでは z-index をいくつ盛っても
  // 開いているダイアログの裏に隠れてしまう。Popover API（popover="manual"）を使うと
  // このトースト自身もトップレイヤーに乗るため、開いているダイアログより前に出せる。
  const centerToastEl = $('#centerToast');
  const centerToastSupportsPopover = !!(centerToastEl && typeof centerToastEl.showPopover === 'function');
  function showCenterToast(text, sub) {
    if (!centerToastEl) return;
    centerToastEl.innerHTML = `
      <div class="tm-centertoast-frame"></div>
      <div class="tm-centertoast-corner tl"></div>
      <div class="tm-centertoast-corner tr"></div>
      <div class="tm-centertoast-corner bl"></div>
      <div class="tm-centertoast-corner br"></div>
      <div class="tm-centertoast-tag">COMPLETE</div>
      <div class="tm-centertoast-body">
        <div class="tm-centertoast-main">${esc(text)}</div>
        ${sub ? `<div class="tm-centertoast-sub">${esc(sub)}</div>` : ''}
      </div>`;
    clearTimeout(showCenterToast._t);
    clearTimeout(showCenterToast._t2);
    if (centerToastSupportsPopover) { try { centerToastEl.hidePopover(); } catch (_) {} }
    centerToastEl.classList.remove('is-on');
    if (centerToastSupportsPopover) { try { centerToastEl.showPopover(); } catch (_) {} }
    // popoverを開いた直後（display:none→flexだがまだopacity:0のまま）にレイアウトを
    // 一度確定させてから is-on を付けないと、display切り替えとopacity切り替えが
    // 同じフレームにまとまってしまい、フェードインが再生されないことがある。
    void centerToastEl.offsetWidth; // 連続で出したときも毎回アニメーションし直す
    centerToastEl.classList.add('is-on');
    showCenterToast._t = setTimeout(() => {
      centerToastEl.classList.remove('is-on');
      if (centerToastSupportsPopover) {
        showCenterToast._t2 = setTimeout(() => { try { centerToastEl.hidePopover(); } catch (_) {} }, 260);
      }
    }, 1900);
  }
  function tval(id) { const el = $('#' + id); const v = el ? parseFloat(el.value) : NaN; return isNaN(v) ? 0 : v; }
  function tstr(id) { const el = $('#' + id); return el ? el.value : ''; }
  function tchk(id) { const el = $('#' + id); return !!(el && el.checked); }

  /* ---- 費用の内訳（高速代・駐車場代・その他）：行を追加して複数入力できる ---- */
  // 費用ブロックの定義。prefix は 'trip'（登録フォーム）/ 'te'（編集ポップアップ）
  const TRIP_COSTS = [
    { key: 'fare',  rows: 'FareRows',  sum: 'FareSum',  ph: '例：上野→新宿 往復' },
    { key: 'toll',  rows: 'TollRows',  sum: 'TollSum',  ph: '例：ETC 往路' },
    { key: 'park',  rows: 'ParkRows',  sum: 'ParkSum',  ph: '例：コインパーキング' },
    { key: 'other', rows: 'OtherRows', sum: 'OtherSum', ph: '例：宅配便' },
  ];
  const COST_FARE = TRIP_COSTS[0], COST_TOLL = TRIP_COSTS[1], COST_PARK = TRIP_COSTS[2], COST_OTHER = TRIP_COSTS[3];
  // 移動手段ごとに使う費用ブロック（車＝高速・駐車・その他／電車＝運賃・その他）
  const TRIP_MODE_COSTS = { car: [COST_TOLL, COST_PARK, COST_OTHER], train: [COST_FARE, COST_OTHER] };
  function tripCostsOf(mode) { return TRIP_MODE_COSTS[mode === 'train' ? 'train' : 'car']; }
  function costBox(prefix, c) { return $('#' + prefix + c.rows); }
  function costAddRow(prefix, c, amount, note) {
    const box = costBox(prefix, c); if (!box) return;
    const row = document.createElement('div');
    row.className = 'tm-trip-costrow';
    row.innerHTML = '<input class="tm-input tm-trip-cost-amt" type="number" min="0" step="1" inputmode="numeric" placeholder="0">'
      + '<span class="tm-trip-cost-yen">円</span>'
      + '<input class="tm-input tm-trip-cost-note" type="text" maxlength="100">'
      + '<button class="tm-trip-destdel" type="button" title="この行を削除">&times;</button>';
    const ai = row.querySelector('.tm-trip-cost-amt');
    const ni = row.querySelector('.tm-trip-cost-note');
    ai.value = (amount === 0 || amount) ? amount : '';
    ni.value = note || '';
    ni.placeholder = c.ph;
    // 運賃のメモ欄は、出発駅・到着駅から自動入力する対象にする（すでに値がある行＝読み込んだ記録は対象外）
    if (c.key === 'fare') ni.dataset.auto = note ? '0' : '1';
    box.appendChild(row);
    costUpdateRows(prefix, c);
  }
  function costUpdateRows(prefix, c) {
    const box = costBox(prefix, c); if (!box) return;
    const rows = box.children;
    for (let i = 0; i < rows.length; i++) {
      const del = rows[i].querySelector('.tm-trip-destdel');
      if (del) del.style.visibility = (rows.length > 1) ? 'visible' : 'hidden';
    }
  }
  function costSetRows(prefix, c, lines) {
    const box = costBox(prefix, c); if (!box) return;
    box.innerHTML = '';
    const arr = (lines && lines.length) ? lines : [{ amount: '', note: '' }];
    arr.forEach((l) => costAddRow(prefix, c, (l && l.amount != null) ? l.amount : '', l && l.note));
    costUpdateRows(prefix, c);
  }
  function costGetRows(prefix, c) {
    const box = costBox(prefix, c); if (!box) return [];
    const out = [];
    box.querySelectorAll('.tm-trip-costrow').forEach((r) => {
      const a = parseInt(r.querySelector('.tm-trip-cost-amt').value, 10);
      const n = r.querySelector('.tm-trip-cost-note').value.trim();
      const amt = isNaN(a) ? 0 : Math.max(0, a);
      if (amt === 0 && !n) return;
      out.push({ amount: amt, note: n });
    });
    return out;
  }
  function costSum(prefix, c) {
    let s = 0; costGetRows(prefix, c).forEach((l) => { s += l.amount; });
    return s;
  }
  // 各ブロックの小計を表示し、いま選んでいる移動手段で使うブロックの合計を返す
  function costRefreshSums(prefix) {
    const use = tripCostsOf(tripModeGet(prefix));
    let total = 0;
    TRIP_COSTS.forEach((c) => {
      const s = costSum(prefix, c);
      if (use.indexOf(c) >= 0) total += s;
      const el = $('#' + prefix + c.sum); if (el) el.textContent = s.toLocaleString();
    });
    return total;
  }
  // 費用ブロックの共通イベント（入力で再計算・×で行削除・＋で行追加）
  function costWire(prefix, recalc) {
    TRIP_COSTS.forEach((c) => {
      const box = costBox(prefix, c);
      if (box) {
        box.addEventListener('input', (e) => {
          // 運賃のメモを手で書き換えたら、以後は経路の自動入力の対象から外す
          if (c.key === 'fare' && e.target.classList.contains('tm-trip-cost-note')) e.target.dataset.auto = '0';
          recalc();
        });
        box.addEventListener('click', (e) => {
          const del = e.target.closest('.tm-trip-destdel');
          if (del && box.children.length > 1) { del.closest('.tm-trip-costrow').remove(); costUpdateRows(prefix, c); recalc(); }
        });
      }
      const add = $('#' + prefix + c.key.charAt(0).toUpperCase() + c.key.slice(1) + 'Add');
      if (add) add.addEventListener('click', () => { costAddRow(prefix, c, '', ''); recalc(); });
    });
  }

  /* ---- 移動手段（車／電車）の切り替え ---- */
  // prefix は 'trip'（登録フォーム）/ 'te'（編集ポップアップ）
  function tripModeGet(prefix) {
    const r = document.querySelector('input[name="' + prefix + 'Mode"]:checked');
    return (r && r.value === 'train') ? 'train' : 'car';
  }
  function tripModeApply(prefix) {
    const train = tripModeGet(prefix) === 'train';
    const car = $('#' + prefix + 'CarFields'), tr = $('#' + prefix + 'TrainFields');
    if (car) car.hidden = train;
    if (tr) tr.hidden = !train;
    const gl = $('#' + prefix + 'GasLine'), fl = $('#' + prefix + 'FareLine');
    if (gl) gl.hidden = train;
    if (fl) fl.hidden = !train;
  }
  function tripModeSet(prefix, mode) {
    const v = (mode === 'train') ? 'train' : 'car';
    document.querySelectorAll('input[name="' + prefix + 'Mode"]').forEach((r) => { r.checked = (r.value === v); });
    tripModeApply(prefix);
  }
  function tripRecalc() {
    tripModeApply('trip');
    const train = tripModeGet('trip') === 'train';
    const gas = train ? 0 : Math.round(tval('tripKm') * (tchk('tripRound') ? 2 : 1) * tval('tripRate'));
    const total = gas + costRefreshSums('trip');
    const g = $('#tripGas'), t = $('#tripTotal'), f = $('#tripFare');
    if (g) g.textContent = gas.toLocaleString();
    if (f) f.textContent = costSum('trip', COST_FARE).toLocaleString();
    if (t) t.textContent = total.toLocaleString();
  }
  /* ---- 電車の運賃：出発駅・到着駅から自動で経路メモを入れ、往復チェックで金額を自動計算 ---- */
  // prefix は 'trip'（登録フォーム）/ 'te'（編集ポップアップ）
  function tripFareRouteText(prefix) {
    const start = tstr(prefix + 'StartSt').trim();
    const stations = tripGetDests($('#' + prefix + 'Stations'));
    return [start].concat(stations).filter(Boolean).join('→');
  }
  // 運賃1行目のメモ欄に、出発駅→到着駅の経路を自動で入れる（手で書き換えた後は上書きしない）
  function tripFareNoteSync(prefix) {
    const box = costBox(prefix, COST_FARE); if (!box) return;
    const row = box.firstElementChild; if (!row) return;
    const note = row.querySelector('.tm-trip-cost-note'); if (!note || note.dataset.auto === '0') return;
    let text = tripFareRouteText(prefix);
    if (text && tchk(prefix + 'FareRound')) text += ' 往復';
    note.value = text;
    note.dataset.auto = '1';
  }
  // 「往復」チェックのON/OFFで、運賃1行目の金額を片道の2倍／片道に自動で入れ替える
  function tripFareRoundToggle(prefix) {
    const box = costBox(prefix, COST_FARE); if (!box) return;
    const row = box.firstElementChild; if (!row) return;
    const amt = row.querySelector('.tm-trip-cost-amt'); if (!amt) return;
    const cur = parseInt(amt.value, 10) || 0;
    if (tchk(prefix + 'FareRound')) {
      amt.dataset.oneway = String(cur); // 元の片道運賃を覚えておく（チェックを外したときに戻すため）
      if (cur > 0) amt.value = cur * 2;
    } else {
      const oneway = (amt.dataset.oneway != null) ? parseInt(amt.dataset.oneway, 10) : Math.round(cur / 2);
      amt.value = oneway || '';
      delete amt.dataset.oneway;
    }
    tripFareNoteSync(prefix);
    if (prefix === 'trip') tripRecalc(); else teRecalc();
  }
  function todayISO() { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); }
  // 手入力の日付を YYYY-MM-DD に正規化（2026/8/1・2026.08.01・2026年8月1日 なども受け付ける）
  function tripNormalizeDate(v) {
    v = String(v || '').trim();
    const m = v.match(/(\d{4})\s*[\/\.\-年]?\s*(\d{1,2})\s*[\/\.\-月]?\s*(\d{1,2})/);
    if (!m) return v; // 変換できないものはそのまま（保存時にサーバーが当日補正）
    return m[1] + '-' + String(m[2]).padStart(2, '0') + '-' + String(m[3]).padStart(2, '0');
  }
  // 日付（YYYY-MM-DD 等）から曜日を求める。読めない日付は null。
  const TRIP_DOW = ['日', '月', '火', '水', '木', '金', '土'];
  function tripDowOf(v) {
    const m = tripNormalizeDate(v).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return null;
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    if (d.getMonth() !== Number(m[2]) - 1) return null; // 2/30 など存在しない日付
    return d.getDay();
  }
  // 日付のすぐ横の曜日表示を更新する（日付を入力・変更するたびに呼ぶ）
  function tripSyncDow(prefix) {
    const b = $('#' + prefix + 'Dow'); if (!b) return;
    const w = tripDowOf(tstr(prefix + 'Date'));
    b.textContent = (w == null) ? '' : '(' + TRIP_DOW[w] + ')';
    // 入力欄の幅を、実際に入っている文字（空なら見本の文字）の幅に合わせる。
    // これで曜日が、枠の端ではなく日付の文字のすぐ後ろに来る。
    const inp = $('#' + prefix + 'Date'); if (!inp) return;
    const cs = getComputedStyle(inp);
    const c = tripSyncDow.ctx || (tripSyncDow.ctx = document.createElement('canvas').getContext('2d'));
    c.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    inp.style.width = Math.ceil(c.measureText(inp.value || inp.placeholder).width) + 3 + 'px';
  }
  // カレンダーからの選択。日付欄の右のアイコンに重ねた type=date を使う
  // （手入力の欄はそのまま。どちらで入れても同じ欄に入り、曜日も切り替わる）。
  document.querySelectorAll('.tm-trip-datepick').forEach((pk) => {
    const prefix = pk.dataset.for;
    const txt = () => $('#' + prefix + 'Date');
    // 開く直前に、いま入っている日付をカレンダーの初期位置にする
    const prime = () => {
      const n = tripNormalizeDate(txt() ? txt().value : '');
      pk.value = (tripDowOf(n) == null) ? '' : n;
    };
    pk.addEventListener('pointerdown', prime);
    pk.addEventListener('click', (e) => {
      prime();
      // パソコンでは透明な入力欄を押しても開かないことがあるため、明示的に開く
      if (typeof pk.showPicker === 'function') { try { pk.showPicker(); e.preventDefault(); } catch (_) {} }
    });
    pk.addEventListener('change', () => {
      if (!pk.value || !txt()) return;
      txt().value = pk.value; // YYYY-MM-DD
      tripSyncDow(prefix);
      { const bx = tripReqBox(prefix, 'Date'); if (bx) bx.classList.remove('is-missing'); }
      if (prefix === 'trip') tripMsg(''); else teMsg('');
    });
  });
  // 日付・出発時刻・到着時刻は必須。抜けている欄（日付は正しい日付でないもの）を
  // 赤枠にし、最初の1つへカーソルを移して、抜けている項目名の一覧を返す。
  const TRIP_REQUIRED = [['Date', '日付'], ['Depart', '出発時刻'], ['Arrive', '到着時刻']];
  function tripReqBox(prefix, key) {
    const el = $('#' + prefix + key);
    return el && key === 'Date' ? el.closest('.tm-trip-daterow') : el;
  }
  function tripReqFilled(prefix, key) {
    // type=time は「09:--」のような書きかけだと空になるので、そのまま未入力扱いになる
    return key === 'Date' ? tripDowOf(tstr(prefix + 'Date')) != null : !!tstr(prefix + key);
  }
  function tripRequiredMissing(prefix) {
    const miss = TRIP_REQUIRED.filter(([k]) => !tripReqFilled(prefix, k));
    TRIP_REQUIRED.forEach(([k]) => { const bx = tripReqBox(prefix, k); if (bx) bx.classList.toggle('is-missing', miss.some((m) => m[0] === k)); });
    if (miss.length) { const f = $('#' + prefix + miss[0][0]); if (f) { try { f.focus(); } catch (_) {} } }
    return miss.map((m) => m[1]);
  }
  function tripClearMissing(prefix) {
    TRIP_REQUIRED.forEach(([k]) => { const bx = tripReqBox(prefix, k); if (bx) bx.classList.remove('is-missing'); });
  }
  // 入力したら、その欄の赤枠はすぐ消す
  ['trip', 'te'].forEach((prefix) => TRIP_REQUIRED.forEach(([k]) => {
    const el = $('#' + prefix + k); if (!el) return;
    const upd = () => { if (tripReqFilled(prefix, k)) { const bx = tripReqBox(prefix, k); if (bx) bx.classList.remove('is-missing'); } };
    el.addEventListener('input', upd); el.addEventListener('change', upd);
  }));
  // 一覧・Excel用：「2026-11-29(日)」の形
  function tripDateWithDow(v) {
    const w = tripDowOf(v);
    return (v || '') + (w == null ? '' : '(' + TRIP_DOW[w] + ')');
  }
  // 一覧用：「09:00〜17:30」（片方だけなら片方だけ）
  function tripTimeRange(r) {
    const a = r.depart_time || '', b = r.arrive_time || '';
    return (a || b) ? (a + '〜' + b) : '';
  }
  const TRIP_MAX_DEST = 5;
  // 目的地の入力欄は、登録フォーム（#tripDests）と編集ポップアップ（#teDests）の両方で使う。
  function tripDestBox(box) { return box || $('#tripDests'); }
  function tripUpdateDestNos(boxArg) {
    const box = tripDestBox(boxArg); if (!box) return;
    const rows = box.children;
    // 入れ物ごとに、プレースホルダの文言（%n=番号）と「追加」ボタンのidを持たせている
    const ph = box.dataset.ph || '目的地%nの住所';
    for (let i = 0; i < rows.length; i++) {
      const no = rows[i].querySelector('.tm-trip-destno'); if (no) no.textContent = (i + 1);
      const inp = rows[i].querySelector('input'); if (inp) inp.placeholder = ph.replace('%n', i + 1);
      const del = rows[i].querySelector('.tm-trip-destdel'); if (del) del.style.visibility = (rows.length > 1) ? 'visible' : 'hidden';
    }
    const add = box.dataset.add ? $('#' + box.dataset.add) : null;
    if (add) add.disabled = (rows.length >= TRIP_MAX_DEST);
  }
  function tripAppendDest(value, boxArg) {
    const box = tripDestBox(boxArg); if (!box || box.children.length >= TRIP_MAX_DEST) return;
    const row = document.createElement('div');
    row.className = 'tm-trip-destrow';
    row.innerHTML = '<span class="tm-trip-destno"></span>'
      + '<input class="tm-input tm-trip-dest-in" type="text" maxlength="255">'
      + '<button class="tm-trip-destdel" type="button" title="削除">&times;</button>';
    row.querySelector('input').value = value || '';
    box.appendChild(row);
    tripUpdateDestNos(box);
  }
  function tripSetDests(values, boxArg) {
    const box = tripDestBox(boxArg); if (!box) return;
    box.innerHTML = '';
    const vals = (values && values.length) ? values.slice(0, TRIP_MAX_DEST) : [''];
    vals.forEach((v) => tripAppendDest(v, box));
    tripUpdateDestNos(box);
  }
  function tripGetDests(boxArg) {
    const box = tripDestBox(boxArg); if (!box) return [];
    const out = [];
    box.querySelectorAll('.tm-trip-dest-in').forEach((i) => { const v = i.value.trim(); if (v) out.push(v); });
    return out;
  }
  function tripResetForm() {
    tripEditingId = '';
    if ($('#tripDate')) $('#tripDate').value = todayISO();
    tripSyncDow('trip');
    tripClearMissing('trip');
    ['tripCase', 'tripStart', 'tripStartSt', 'tripNote', 'tripDepart', 'tripArrive'].forEach((id) => { if ($('#' + id)) $('#' + id).value = ''; });
    tripModeSet('trip', 'car'); // 既定は車
    tripSetDests(['']);
    tripSetDests([''], $('#tripStations'));
    if ($('#tripKm')) $('#tripKm').value = '';
    if ($('#tripRate')) $('#tripRate').value = '18';
    TRIP_COSTS.forEach((c) => costSetRows('trip', c, []));
    if ($('#tripRound')) $('#tripRound').checked = true;
    if ($('#tripFareRound')) $('#tripFareRound').checked = false;
    const sb = $('#tripSaveBtn'); if (sb) sb.innerHTML = '&#43; この内容で登録';
    tripRecalc(); tripMsg('');
  }
  function openTrips() {
    if (!tripViewEl || !session || !tripAvailable()) return; // 権限が無い人は開かない（実データの可否はサーバー側でも判定）
    tripReturnMode = !editView.hidden ? 'edit' : 'nav';
    tripOpen = true;
    navView.hidden = true; if (invViewEl) invViewEl.hidden = true; editView.hidden = true;
    tripViewEl.hidden = false;
    breadcrumbBar.style.display = 'none';
    tripResetForm();
    tripListData = [];
    // 開いたときは画面の先頭（入力の最初）を表示する
    try { window.scrollTo(0, 0); } catch (_) {}
    syncTrap();
  }
  function closeTrips() { setMode(tripReturnMode === 'edit' ? 'edit' : 'nav'); syncTrap(); }

  // 履歴検索はアプリ内のポップアップ（モーダル）で開く
  const tripHistoryDialog = $('#tripHistoryDialog');
  let tripFilterReady = false;  // 年・月の選択肢を作ったか
  let tripSearched = false;     // このポップアップで一度でも検索したか
  function thisMonthYM() {
    const n = new Date();
    return n.getFullYear() + '-' + String(n.getMonth() + 1).padStart(2, '0');
  }
  // 年・月の選択肢を用意する（年は「今年の4年前〜来年」）
  function tripBuildMonthPicker() {
    if (tripFilterReady) return;
    const ys = $('#tripFilterYear'), ms = $('#tripFilterMon');
    if (!ys || !ms) return;
    const y0 = new Date().getFullYear();
    let o = '';
    for (let y = y0 - 4; y <= y0 + 1; y++) o += `<option value="${y}">${y}年</option>`;
    ys.innerHTML = o;
    o = '';
    for (let m = 1; m <= 12; m++) o += `<option value="${String(m).padStart(2, '0')}">${m}月</option>`;
    ms.innerHTML = o;
    tripFilterReady = true;
  }
  // 選択されている年・月を YYYY-MM にして隠し入力へ写す（検索・Excel出力はこれを見る）
  function tripMonthSync() {
    const ys = $('#tripFilterYear'), ms = $('#tripFilterMon'), h = $('#tripFilterMonth');
    if (!ys || !ms || !h) return '';
    const ym = (ys.value || '') + '-' + (ms.value || '');
    h.value = /^\d{4}-\d{2}$/.test(ym) ? ym : '';
    return h.value;
  }
  // YYYY-MM を年・月のプルダウンに反映する。選択肢に無い年は足しておく
  function tripMonthSet(ym) {
    tripBuildMonthPicker();
    const ys = $('#tripFilterYear'), ms = $('#tripFilterMon');
    if (!ys || !ms) return;
    const m = String(ym || '').match(/^(\d{4})-(\d{2})$/);
    const y = m ? m[1] : String(new Date().getFullYear());
    const mo = m ? m[2] : String(new Date().getMonth() + 1).padStart(2, '0');
    if (!Array.prototype.some.call(ys.options, (op) => op.value === y)) {
      const op = document.createElement('option');
      op.value = y; op.textContent = y + '年';
      ys.appendChild(op);
      // 年が昇順に並ぶよう並べ替える
      const sorted = Array.prototype.slice.call(ys.options).sort((a, b) => Number(a.value) - Number(b.value));
      sorted.forEach((op2) => ys.appendChild(op2));
    }
    ys.value = y; ms.value = mo;
    tripMonthSync();
  }
  function tripMonthGet() { return tripMonthSync() || thisMonthYM(); }
  // 前月・翌月へ1つずらす
  function tripMonthStep(diff) {
    const m = tripMonthGet().match(/^(\d{4})-(\d{2})$/);
    if (!m) return;
    const d = new Date(Number(m[1]), Number(m[2]) - 1 + diff, 1);
    tripMonthSet(d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'));
    tripFilterChanged();
  }
  // 条件を変えたら、すでに一度検索している場合はそのまま一覧を出し直す。
  // （日付だけ変えて「検索」を押し忘れ、変わっていないように見えるのを防ぐ）
  function tripFilterChanged() {
    if (tripSearched) tripSearch();
  }
  function openTripHistory() {
    if (!tripHistoryDialog || !session) return;
    const uw = $('#tripFilterUserWrap'); if (uw) uw.hidden = !(session && session.isAdmin);
    tripBuildMonthPicker();
    // 前回選んだ条件はそのまま残す（閉じて開き直すたびに今月へ戻ると、
    // 日付を選び直せないように見えるため）。初回だけ今月を入れる。
    if (!tstr('tripFilterMonth')) {
      const ym = thisMonthYM();
      tripMonthSet(ym);
      // 期間検索の初期値は「今月の1日〜今日」
      if ($('#tripFilterFrom')) $('#tripFilterFrom').value = ym + '-01';
      if ($('#tripFilterTo')) $('#tripFilterTo').value = todayISO();
    }
    tripSyncFilterMode();
    // 開いた時点では検索しない（件数が多いと表示に時間がかかるため）。
    // 月・対象者を選んで「検索」を押したときに初めて一覧を読み込む。
    const wrap = $('#tripTableWrap');
    if (wrap) wrap.innerHTML = '<div class="tm-trip-empty">月（と対象者）を選んで「検索」を押すと、一覧が表示されます。</div>';
    tripListData = [];
    tripSearched = false;
    tripHistoryDialog.showModal();
    // ポップアップは必ず先頭（上部）から表示する
    tripHistoryDialog.scrollTop = 0;
    const hf = tripHistoryDialog.querySelector('.tm-dialog-form'); if (hf) hf.scrollTop = 0;
    tripLoadUsers(); // 担当者リストは開いた時点で用意する（記録は「検索」を押すまで読まない）
    syncTrap();
  }
  // 「月で検索」／「期間で検索」の切替
  function tripSyncFilterMode() {
    const range = tstr('tripFilterMode') === 'range';
    const mw = $('#tripMonthWrap'); if (mw) mw.hidden = range;
    const fw = $('#tripFromWrap'); if (fw) fw.hidden = !range;
    const tw = $('#tripToWrap'); if (tw) tw.hidden = !range;
  }
  if (tripHistoryDialog) {
    tripHistoryDialog.addEventListener('close', () => { syncTrap(); });
    { const c = $('#tripHistoryClose'); if (c) c.addEventListener('click', () => tripHistoryDialog.close()); }
    { const m = $('#tripFilterMode'); if (m) m.addEventListener('change', () => { tripSyncFilterMode(); tripFilterChanged(); }); }
    ['tripFilterYear', 'tripFilterMon'].forEach((id) => {
      const el = $('#' + id);
      if (el) el.addEventListener('change', () => { tripMonthSync(); tripFilterChanged(); });
    });
    ['tripFilterFrom', 'tripFilterTo', 'tripFilterKind'].forEach((id) => {
      const el = $('#' + id);
      if (el) el.addEventListener('change', tripFilterChanged);
    });
    { const b = $('#tripMonthPrev'); if (b) b.addEventListener('click', () => tripMonthStep(-1)); }
    { const b = $('#tripMonthNext'); if (b) b.addEventListener('click', () => tripMonthStep(1)); }
    { const b = $('#tripMonthThis'); if (b) b.addEventListener('click', () => { tripMonthSet(thisMonthYM()); tripFilterChanged(); }); }
  }

  // 「Yahoo!路線で運賃を調べる」：出発駅→到着駅…をYahoo!路線情報で別タブに開く
  //   経由駅は via（最大3つ）で渡す。最後の駅を到着駅として扱う。
  function tripYahooUrl(from, stations) {
    const enc = encodeURIComponent;
    const to = stations[stations.length - 1];
    const via = stations.slice(0, -1).slice(0, 3);
    let url = 'https://transit.yahoo.co.jp/search/result?from=' + enc(from) + '&to=' + enc(to);
    via.forEach((v) => { url += '&via=' + enc(v); });
    return url + '&type=1&ticket=ic';
  }
  // 「GoogleMapで距離測定」：出発地点→目的地1→…をGoogleマップの経路案内で別タブに開く
  function tripOpenMap() {
    let start = tstr('tripStart').trim();
    if (!start) start = travelOrigin;
    const dests = tripGetDests();
    if (!dests.length) { tripMsg('目的地を1つ以上入力してください', true); return; }
    const enc = encodeURIComponent;
    const destination = dests[dests.length - 1];
    const waypoints = dests.slice(0, -1);
    let url = 'https://www.google.com/maps/dir/?api=1&travelmode=driving&origin=' + enc(start) + '&destination=' + enc(destination);
    if (waypoints.length) url += '&waypoints=' + waypoints.map(enc).join('%7C');
    window.open(url, '_blank', 'noopener');
    tripMsg('Googleマップを別タブで開きました。距離を確認して「片道(km)」に入力してください。');
  }
  async function tripSave() {
    if (!serverMode()) { tripMsg('登録はサーバー接続時のみ可能です', true); return; }
    { const miss = tripRequiredMissing('trip');
      if (miss.length) { tripMsg('必須項目が入力されていません：' + miss.join('・'), true); return; } }
    const train = tripModeGet('trip') === 'train';
    const dests = train ? tripGetDests($('#tripStations')) : tripGetDests();
    if (!tstr('tripCase').trim() && !dests.length) {
      tripMsg(train ? '店舗名か到着駅を入力してください' : '店舗名か目的地を入力してください', true); return;
    }
    const body = {
      id: tripEditingId || '',
      trip_date: tripNormalizeDate(tstr('tripDate')),
      case_name: tstr('tripCase'),
      mode: train ? 'train' : 'car',
      origin: (train ? tstr('tripStartSt') : tstr('tripStart')).trim(),
      destination: dests.join('\n'),
      one_way_km: train ? 0 : tval('tripKm'),
      round_trip: train ? (tchk('tripFareRound') ? 1 : 0) : (tchk('tripRound') ? 1 : 0),
      gas_rate: Math.round(tval('tripRate')),
      fare_items: train ? costGetRows('trip', COST_FARE) : [],
      toll_items: train ? [] : costGetRows('trip', COST_TOLL),
      parking_items: train ? [] : costGetRows('trip', COST_PARK),
      other_items: costGetRows('trip', COST_OTHER),
      note: tstr('tripNote'),
      depart_time: tstr('tripDepart'),
      arrive_time: tstr('tripArrive'),
    };
    try {
      await apiCall('trip_save', { method: 'POST', body });
      const wasEdit = !!tripEditingId;
      tripResetForm();
      // 登録結果の一覧は自動表示しない（一覧は「検索」を押したときだけ表示する）
      tripMsg(wasEdit ? '更新しました' : '登録しました');
      showCenterToast(wasEdit ? '更新完了' : '登録完了', 'TRAVEL EXPENSE');
    } catch (e) { tripMsg('登録に失敗：' + e.message, true); }
  }
  /* ---- 編集は専用ポップアップで（履歴ポップアップの手前に開く。裏の入力画面は変えない） ---- */
  const tripEditDialog = $('#tripEditDialog');
  const teDestBox = () => $('#teDests');
  function teMsg(m, isErr) { const el = $('#teMsg'); if (el) { el.textContent = m || ''; el.style.color = isErr ? 'var(--tm-danger)' : ''; } }
  const teStationBox = () => $('#teStations');
  function teRecalc() {
    tripModeApply('te');
    const train = tripModeGet('te') === 'train';
    const gas = train ? 0 : Math.round(tval('teKm') * (tchk('teRound') ? 2 : 1) * tval('teRate'));
    const total = gas + costRefreshSums('te');
    const g = $('#teGas'), t = $('#teTotal'), f = $('#teFare');
    if (g) g.textContent = gas.toLocaleString();
    if (f) f.textContent = costSum('te', COST_FARE).toLocaleString();
    if (t) t.textContent = total.toLocaleString();
  }
  // 保存済みレコードから内訳を取り出す（内訳が無い古い記録は、合計金額1行として表示）
  function tripLinesOf(rec, key, fallbackAmount) {
    const d = rec.cost_details;
    if (d && Array.isArray(d[key]) && d[key].length) return d[key];
    const amt = Number(fallbackAmount) || 0;
    return amt ? [{ amount: amt, note: '' }] : [];
  }
  function tripEdit(rec) {
    if (!tripEditDialog) return;
    tripEditingId = rec.id;
    const train = (rec.mode === 'train');
    const places = String(rec.destination || '').split('\n').filter((x) => x);
    if ($('#teDate')) $('#teDate').value = rec.trip_date || '';
    tripSyncDow('te');
    if ($('#teDepart')) $('#teDepart').value = rec.depart_time || '';
    if ($('#teArrive')) $('#teArrive').value = rec.arrive_time || '';
    tripClearMissing('te');
    if ($('#teCase')) $('#teCase').value = rec.case_name || '';
    tripModeSet('te', train ? 'train' : 'car');
    if ($('#teStart')) $('#teStart').value = train ? '' : (rec.origin || '');
    if ($('#teStartSt')) $('#teStartSt').value = train ? (rec.origin || '') : '';
    tripSetDests(train ? [''] : places, teDestBox());
    tripSetDests(train ? places : [''], teStationBox());
    if ($('#teKm')) $('#teKm').value = (rec.one_way_km != null ? rec.one_way_km : 0);
    if ($('#teRound')) $('#teRound').checked = !train && !!rec.round_trip;
    if ($('#teFareRound')) $('#teFareRound').checked = train && !!rec.round_trip;
    if ($('#teRate')) $('#teRate').value = (rec.gas_rate != null ? rec.gas_rate : 18);
    costSetRows('te', COST_FARE, tripLinesOf(rec, 'fare', rec.fare_cost));
    costSetRows('te', COST_TOLL, tripLinesOf(rec, 'toll', rec.toll_cost));
    costSetRows('te', COST_PARK, tripLinesOf(rec, 'park', rec.parking_cost));
    costSetRows('te', COST_OTHER, tripLinesOf(rec, 'other', rec.other_cost));
    if ($('#teNote')) $('#teNote').value = rec.note || '';
    teRecalc(); teMsg('');
    tripEditDialog.showModal(); // 履歴ポップアップの手前に表示
    // ポップアップは必ず先頭（上部）から表示する
    tripEditDialog.scrollTop = 0;
    const ef = tripEditDialog.querySelector('.tm-dialog-form'); if (ef) ef.scrollTop = 0;
    syncTrap();
  }
  async function teSave() {
    if (!serverMode()) { teMsg('更新はサーバー接続時のみ可能です', true); return; }
    { const miss = tripRequiredMissing('te');
      if (miss.length) { teMsg('必須項目が入力されていません：' + miss.join('・'), true); return; } }
    const train = tripModeGet('te') === 'train';
    const dests = train ? tripGetDests(teStationBox()) : tripGetDests(teDestBox());
    if (!tstr('teCase').trim() && !dests.length) {
      teMsg(train ? '店舗名か到着駅を入力してください' : '店舗名か目的地を入力してください', true); return;
    }
    const body = {
      id: tripEditingId,
      trip_date: tripNormalizeDate(tstr('teDate')),
      case_name: tstr('teCase'),
      mode: train ? 'train' : 'car',
      origin: (train ? tstr('teStartSt') : tstr('teStart')).trim(),
      destination: dests.join('\n'),
      one_way_km: train ? 0 : tval('teKm'),
      round_trip: train ? (tchk('teFareRound') ? 1 : 0) : (tchk('teRound') ? 1 : 0),
      gas_rate: Math.round(tval('teRate')),
      fare_items: train ? costGetRows('te', COST_FARE) : [],
      toll_items: train ? [] : costGetRows('te', COST_TOLL),
      parking_items: train ? [] : costGetRows('te', COST_PARK),
      other_items: costGetRows('te', COST_OTHER),
      note: tstr('teNote'),
      depart_time: tstr('teDepart'),
      arrive_time: tstr('teArrive'),
    };
    try {
      await apiCall('trip_save', { method: 'POST', body });
      tripEditingId = '';
      tripEditDialog.close();
      // 日付を別の月に変えた場合、そのままだと絞り込みから外れて記録が
      // 消えたように見える。編集した記録の月へ絞り込みを合わせておく。
      const ym = String(body.trip_date || '').slice(0, 7);
      if (/^\d{4}-\d{2}$/.test(ym) && tstr('tripFilterMode') !== 'range' && ym !== tripMonthGet()) {
        tripMonthSet(ym);
      }
      tripSearch(); // 履歴ポップアップの一覧を更新
      showCenterToast('更新完了', 'TRAVEL EXPENSE');
    } catch (e) { teMsg('更新に失敗：' + e.message, true); }
  }
  if (tripEditDialog) {
    tripEditDialog.addEventListener('close', () => { tripEditingId = ''; syncTrap(); });
    { const c = $('#teCancelBtn'); if (c) c.addEventListener('click', () => tripEditDialog.close()); }
    { const c = $('#teCancelBtn2'); if (c) c.addEventListener('click', () => tripEditDialog.close()); }
    { const s = $('#teSaveBtn'); if (s) s.addEventListener('click', teSave); }
    { const d = $('#teDeleteBtn'); if (d) d.addEventListener('click', () => {
      const id = tripEditingId;
      if (!id) return;
      askConfirm('この交通費の記録を削除しますか？', async () => {
        try {
          await apiCall('trip_delete', { method: 'POST', body: { id } });
          tripEditingId = '';
          tripEditDialog.close();
          tripSearch(); // 履歴ポップアップの一覧を更新
        } catch (ex) { teMsg('削除に失敗：' + ex.message, true); }
      }, '削除する');
    }); }
    { const b = $('#teCompanyBtn'); if (b) b.addEventListener('click', () => { if ($('#teStart')) $('#teStart').value = travelOrigin; }); }
    { const b = $('#teAddDestBtn'); if (b) b.addEventListener('click', () => tripAppendDest('', teDestBox())); }
    { const b = $('#teMapBtn'); if (b) b.addEventListener('click', () => {
      let start = tstr('teStart').trim(); if (!start) start = travelOrigin;
      const dests = tripGetDests(teDestBox());
      if (!dests.length) { teMsg('目的地を1つ以上入力してください', true); return; }
      const enc = encodeURIComponent;
      let url = 'https://www.google.com/maps/dir/?api=1&travelmode=driving&origin=' + enc(start) + '&destination=' + enc(dests[dests.length - 1]);
      const wp = dests.slice(0, -1);
      if (wp.length) url += '&waypoints=' + wp.map(enc).join('%7C');
      window.open(url, '_blank', 'noopener');
      teMsg('Googleマップを別タブで開きました。距離を確認して「片道(km)」に入力してください。');
    }); }
    { const b = $('#teAddStBtn'); if (b) b.addEventListener('click', () => tripAppendDest('', teStationBox())); }
    { const b = $('#teYahooBtn'); if (b) b.addEventListener('click', () => {
      const from = tstr('teStartSt').trim();
      const st = tripGetDests(teStationBox());
      if (!from) { teMsg('出発駅を入力してください', true); return; }
      if (!st.length) { teMsg('到着駅を1つ以上入力してください', true); return; }
      window.open(tripYahooUrl(from, st), '_blank', 'noopener');
      tripFareNoteSync('te');
      teMsg('Yahoo!路線情報を別タブで開きました。運賃を確認して「運賃」に入力してください。');
    }); }
    [teDestBox(), teStationBox()].forEach((box) => { if (box) box.addEventListener('click', (e) => {
      const del = e.target.closest('.tm-trip-destdel');
      if (del && box.children.length > 1) { del.closest('.tm-trip-destrow').remove(); tripUpdateDestNos(box); }
    }); });
    { const s = $('#teStartSt'); if (s) s.addEventListener('input', () => tripFareNoteSync('te')); }
    { const box = teStationBox(); if (box) box.addEventListener('input', () => tripFareNoteSync('te')); }
    { const r = $('#teFareRound'); if (r) r.addEventListener('change', () => tripFareRoundToggle('te')); }
    document.querySelectorAll('input[name="teMode"]').forEach((r) => r.addEventListener('change', teRecalc));
    ['teKm', 'teRate'].forEach((id) => { const el = $('#' + id); if (el) el.addEventListener('input', teRecalc); });
    costWire('te', teRecalc);
    { const r = $('#teRound'); if (r) r.addEventListener('change', teRecalc); }
    { const dt = $('#teDate'); if (dt) dt.addEventListener('blur', () => {
      const v = dt.value.trim(); if (!v) return;
      const n = tripNormalizeDate(v); dt.value = n;
      const okFmt = /^\d{4}-\d{2}-\d{2}$/.test(n);
      teMsg(okFmt ? '' : '日付は「2026-08-01」の形式で入力してください', !okFmt);
      tripSyncDow('te');
    }); ['input', 'change'].forEach((ev) => dt.addEventListener(ev, () => tripSyncDow('te'))); }
  }
  function tripRoute(r) {
    const dests = String(r.destination || '').split('\n').filter((x) => x);
    return dests.join(' → ');
  }
  // 絞り込みプルダウンに「オンサイトを閲覧できる担当者」を並べる（選択中の値は維持）
  function tripFillUsers(users) {
    const sel = $('#tripFilterUser'); if (!sel) return;
    const cur = sel.value;
    sel.innerHTML = '<option value="">全員</option>'
      + (users || []).map((u) => `<option value="${esc(u.username)}">${esc(u.display_name || u.username)}</option>`).join('');
    sel.value = cur;
  }
  // 履歴検索を開いた時点で、記録は読まずに担当者リストだけ取得する
  async function tripLoadUsers() {
    if (!serverMode() || !(session && session.isAdmin)) return;
    try { const d = await apiCall('trip_users'); tripFillUsers(d.users || []); } catch (_) {}
  }
  async function tripSearch() {
    const wrap = $('#tripTableWrap');
    tripSearched = true;
    if (wrap) wrap.innerHTML = '<div class="tm-trip-empty">読み込み中…</div>';
    if (!serverMode()) { if (wrap) wrap.innerHTML = '<div class="tm-trip-empty">一覧はサーバー接続時のみ表示できます。</div>'; return; }
    const body = {};
    if (tstr('tripFilterMode') === 'range') {
      const f = tstr('tripFilterFrom'), t = tstr('tripFilterTo');
      if (f) body.from = f;
      if (t) body.to = t;
      if (!f && !t) { if (wrap) wrap.innerHTML = '<div class="tm-trip-empty">開始日・終了日のどちらかを指定してください。</div>'; return; }
    } else {
      const m = tripMonthGet(); if (m) body.month = m;
    }
    if (session && session.isAdmin) { const u = tstr('tripFilterUser'); if (u) body.username = u; }
    { const k = tstr('tripFilterKind'); if (k) body.mode = k; } // 車／電車の絞り込み
    try {
      const d = await apiCall('trip_list', { method: 'POST', body });
      tripListData = d.items || [];
      if (session && session.isAdmin && Array.isArray(d.users)) tripFillUsers(d.users);
      renderTripTable(d.items || [], d.total_sum || 0, !!d.is_admin);
    } catch (e) { if (wrap) wrap.innerHTML = `<div class="tm-trip-empty">読み込みに失敗：${esc(e.message)}</div>`; }
  }
  function renderTripTable(items, sum, isAdmin) {
    const wrap = $('#tripTableWrap'); if (!wrap) return;
    if (!items.length) { wrap.innerHTML = '<div class="tm-trip-empty">該当する記録はありません。</div>'; return; }
    const yen = (n) => (Number(n) || 0).toLocaleString();
    // 各列の合計（総距離・ガソリン代・運賃・高速代・駐車場代・その他）
    const sums = { km: 0, gas: 0, fare: 0, toll: 0, park: 0, other: 0 };
    items.forEach((r) => {
      sums.km += (Number(r.one_way_km) || 0) * (r.round_trip ? 2 : 1);
      sums.gas += Number(r.gas_cost) || 0;
      sums.fare += Number(r.fare_cost) || 0;
      sums.toll += Number(r.toll_cost) || 0;
      sums.park += Number(r.parking_cost) || 0;
      sums.other += Number(r.other_cost) || 0;
    });
    const rows = items.map((r) => {
      const train = (r.mode === 'train');
      const km = Number(r.one_way_km) || 0;
      const eff = km * (r.round_trip ? 2 : 1);
      return `<tr>
        <td><button class="tm-trip-datebtn" data-tedit="${esc(r.id)}" type="button" title="クリックで編集">${esc(tripDateWithDow(r.trip_date))}</button>${tripTimeRange(r) ? `<span class="tm-trip-timecell">${esc(tripTimeRange(r))}</span>` : ''}</td>
        ${isAdmin ? `<td>${esc(r.display_name || r.username || '')}</td>` : ''}
        <td><span class="tm-trip-kind ${train ? 'is-train' : 'is-car'}">${train ? '電車' : '車'}</span></td>
        <td>${esc(r.case_name || '')}</td>
        <td>${esc(tripRoute(r))}</td>
        <td class="num">${train ? '—' : eff.toFixed(1) + 'km'}</td>
        <td class="num">${train ? '—' : yen(r.gas_cost) + '円'}</td>
        <td class="num">${train ? yen(r.fare_cost) + '円' : '—'}</td>
        <td class="num">${train ? '—' : yen(r.toll_cost) + '円'}</td>
        <td class="num">${train ? '—' : yen(r.parking_cost) + '円'}</td>
        <td class="num">${yen(r.other_cost)}円</td>
        <td class="num tm-trip-total-cell">${yen(r.total)}円</td>
        <td><div class="tm-trip-ops">
          <button class="tm-btn tm-btn-outline tm-btn-sm" data-tedit="${esc(r.id)}" type="button">編集</button>
          <button class="tm-btn tm-btn-danger-outline tm-btn-sm" data-tdel="${esc(r.id)}" type="button">削除</button>
        </div></td>
      </tr>`;
    }).join('');
    const labelCols = isAdmin ? 5 : 4; // 日付(+登録者)+区分+店舗+目的地
    wrap.innerHTML = `<table class="tm-trip-table">
      <thead><tr>
        <th>日付</th>${isAdmin ? '<th>登録者</th>' : ''}<th>区分</th><th>店舗</th><th>目的地・到着駅</th>
        <th class="num">距離</th><th class="num">ガソリン</th><th class="num">運賃</th><th class="num">高速</th><th class="num">駐車</th><th class="num">その他</th><th class="num">合計</th><th>操作</th>
      </tr></thead>
      <tbody>${rows}</tbody>
      <tfoot><tr>
        <td colspan="${labelCols}">合計（${items.length}件）</td>
        <td class="num">${sums.km.toFixed(1)}km</td>
        <td class="num">${yen(sums.gas)}円</td>
        <td class="num">${yen(sums.fare)}円</td>
        <td class="num">${yen(sums.toll)}円</td>
        <td class="num">${yen(sums.park)}円</td>
        <td class="num">${yen(sums.other)}円</td>
        <td class="num tm-trip-total-cell">${yen(sum)}円</td>
        <td></td>
      </tr></tfoot>
    </table>`;
  }
  function tripExcel() {
    if (!xlsxOk()) { tripMsg('Excelライブラリを読み込めませんでした', true); return; }
    const items = tripListData || [];
    if (!items.length) { tripMsg('出力する記録がありません', true); return; }
    const isAdmin = !!(session && session.isAdmin);
    // 内訳（複数行入力ぶん）を「500(往路)+1200(復路)」のような文字列にする
    const breakdown = (rec, key, fallback) => {
      const lines = tripLinesOf(rec, key, fallback);
      if (!lines.length) return '';
      if (lines.length === 1 && !lines[0].note) return '';
      return lines.map((l) => (Number(l.amount) || 0).toLocaleString() + (l.note ? `(${l.note})` : '')).join(' + ');
    };
    const head = ['日付', '曜日', '出発時刻', '到着時刻'].concat(isAdmin ? ['登録者'] : []).concat(['区分', '店舗名', '出発地点・出発駅', '目的地・到着駅', '片道km', '往復', 'ガソリン単価', '対象km', 'ガソリン代', '運賃', '運賃の内訳', '高速代', '高速代の内訳', '駐車場代', '駐車場代の内訳', 'その他', 'その他の内訳', '合計', 'メモ']);
    const aoa = [head];
    let sum = 0;
    const s = { km: 0, gas: 0, fare: 0, toll: 0, park: 0, other: 0 };
    items.forEach((r) => {
      const train = (r.mode === 'train');
      const km = Number(r.one_way_km) || 0;
      const eff = km * (r.round_trip ? 2 : 1);
      const dw = tripDowOf(r.trip_date);
      const row = [r.trip_date || '', dw == null ? '' : TRIP_DOW[dw], r.depart_time || '', r.arrive_time || '']
        .concat(isAdmin ? [r.display_name || r.username || ''] : [])
        .concat([train ? '電車' : '車', r.case_name || '', r.origin || '', tripRoute(r),
          train ? '' : km, train ? '' : (r.round_trip ? '往復' : '片道'),
          train ? '' : (Number(r.gas_rate) || 0), train ? '' : eff, train ? '' : (Number(r.gas_cost) || 0),
          Number(r.fare_cost) || 0, breakdown(r, 'fare', r.fare_cost),
          Number(r.toll_cost) || 0, breakdown(r, 'toll', r.toll_cost),
          Number(r.parking_cost) || 0, breakdown(r, 'park', r.parking_cost),
          Number(r.other_cost) || 0, breakdown(r, 'other', r.other_cost),
          Number(r.total) || 0, r.note || '']);
      aoa.push(row);
      sum += Number(r.total) || 0;
      s.km += eff; s.gas += Number(r.gas_cost) || 0; s.fare += Number(r.fare_cost) || 0;
      s.toll += Number(r.toll_cost) || 0;
      s.park += Number(r.parking_cost) || 0; s.other += Number(r.other_cost) || 0;
    });
    aoa.push([]);
    // 合計行：対象km・ガソリン代・運賃・高速代・駐車場代・その他・合計を集計
    // 列並び: [日付・曜日・出発時刻・到着時刻(+登録者)] 区分/店舗名/出発地点/目的地/片道km/往復/ガソリン単価/対象km/ガソリン代/
    //         運賃/内訳・高速代/内訳・駐車場代/内訳・その他/内訳・合計・メモ
    const totalRow = ['合計', '', '', ''].concat(isAdmin ? [''] : []) // 日付・曜日・出発・到着（・登録者）
      .concat(['', '', '', '', '', '', '',           // 区分・店舗名・出発地点・目的地・片道km・往復・ガソリン単価
        Math.round(s.km * 10) / 10, s.gas,           // 対象km・ガソリン代
        s.fare, '', s.toll, '', s.park, '', s.other, '', // 運賃/内訳・高速代/内訳・駐車場代/内訳・その他/内訳
        sum, '']);
    aoa.push(totalRow);
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, '交通費');
    const mm = tstr('tripFilterMonth') || new Date().toISOString().slice(0, 7);
    XLSX.writeFile(wb, `交通費-${mm}.xlsx`);
    tripMsg('Excelを出力しました');
  }
  { const b = $('#footerTrips'); if (b) b.addEventListener('click', () => openTrips()); }
  { const b = $('#tripNavBtn'); if (b) b.addEventListener('click', () => openTrips()); }
  { const b = $('#backBtnTrip'); if (b) b.addEventListener('click', closeTrips); }
  { const b = $('#restartBtnTrip'); if (b) b.addEventListener('click', () => { closeTrips(); navRestart(); syncTrap(); }); }
  { const b = $('#tripHistoryBtn'); if (b) b.addEventListener('click', openTripHistory); }
  { const b = $('#tripCompanyBtn'); if (b) b.addEventListener('click', () => { if ($('#tripStart')) $('#tripStart').value = travelOrigin; }); }
  { const b = $('#tripAddDestBtn'); if (b) b.addEventListener('click', () => tripAppendDest('')); }
  { const b = $('#tripMapBtn'); if (b) b.addEventListener('click', tripOpenMap); }
  { const b = $('#tripAddStBtn'); if (b) b.addEventListener('click', () => tripAppendDest('', $('#tripStations'))); }
  { const b = $('#tripYahooBtn'); if (b) b.addEventListener('click', () => {
    const from = tstr('tripStartSt').trim();
    const st = tripGetDests($('#tripStations'));
    if (!from) { tripMsg('出発駅を入力してください', true); return; }
    if (!st.length) { tripMsg('到着駅を1つ以上入力してください', true); return; }
    window.open(tripYahooUrl(from, st), '_blank', 'noopener');
    tripFareNoteSync('trip');
    tripMsg('Yahoo!路線情報を別タブで開きました。運賃を確認して「運賃」に入力してください。');
  }); }
  [$('#tripDests'), $('#tripStations')].forEach((box) => { if (box) box.addEventListener('click', (e) => {
    const del = e.target.closest('.tm-trip-destdel');
    if (del && box.children.length > 1) { del.closest('.tm-trip-destrow').remove(); tripUpdateDestNos(box); }
  }); });
  { const s = $('#tripStartSt'); if (s) s.addEventListener('input', () => tripFareNoteSync('trip')); }
  { const box = $('#tripStations'); if (box) box.addEventListener('input', () => tripFareNoteSync('trip')); }
  { const r = $('#tripFareRound'); if (r) r.addEventListener('change', () => tripFareRoundToggle('trip')); }
  document.querySelectorAll('input[name="tripMode"]').forEach((r) => r.addEventListener('change', tripRecalc));
  { const b = $('#tripSaveBtn'); if (b) b.addEventListener('click', tripSave); }
  { const b = $('#tripResetBtn'); if (b) b.addEventListener('click', tripResetForm); }
  { const b = $('#tripSearchBtn'); if (b) b.addEventListener('click', tripSearch); }
  { const b = $('#tripExcelBtn'); if (b) b.addEventListener('click', tripExcel); }
  { const s = $('#tripFilterUser'); if (s) s.addEventListener('change', tripSearch); }
  { const dt = $('#tripDate'); if (dt) dt.addEventListener('blur', () => {
    const v = dt.value.trim(); if (!v) return;
    const n = tripNormalizeDate(v);
    dt.value = n;
    tripMsg(/^\d{4}-\d{2}-\d{2}$/.test(n) ? '' : '日付は「2026-08-01」の形式で入力してください', !/^\d{4}-\d{2}-\d{2}$/.test(n));
    tripSyncDow('trip');
  }); ['input', 'change'].forEach((ev) => dt.addEventListener(ev, () => tripSyncDow('trip'))); }
  ['tripKm', 'tripRate'].forEach((id) => { const el = $('#' + id); if (el) el.addEventListener('input', tripRecalc); });
  costWire('trip', tripRecalc);
  { const r = $('#tripRound'); if (r) r.addEventListener('change', tripRecalc); }
  { const wrap = $('#tripTableWrap'); if (wrap) wrap.addEventListener('click', (e) => {
    const ed = e.target.closest('[data-tedit]');
    if (ed) { const rec = (tripListData || []).find((x) => x.id === ed.dataset.tedit); if (rec) tripEdit(rec); return; }
    const del = e.target.closest('[data-tdel]');
    if (del) {
      const id = del.dataset.tdel;
      askConfirm('この交通費の記録を削除しますか？', async () => {
        try { await apiCall('trip_delete', { method: 'POST', body: { id } }); tripSearch(); }
        catch (ex) { tripMsg('削除に失敗：' + ex.message, true); }
      }, '削除する');
    }
  }); }

  /* ============================================================
     INVENTORY（在庫管理）
     ============================================================ */
  const INV_ITEMS_KEY = 'treeManual.inv.items.v1';
  const INV_LOGS_KEY = 'treeManual.inv.logs.v1';
  let invItems = [];
  let invAdmin = false;         // 在庫の管理者編集モード（数量修正・履歴修正・商品編集/削除）
  let invReturnMode = 'nav';    // 在庫を閉じたときに戻るモード（nav / edit）
  const invAdminCreds = () => ({ admin: adminPw }); // 管理者操作の送信用

  const invTableWrap = $('#invTableWrap');
  const invMsgEl = $('#invMsg');
  function invSetMsg(m, isErr) { if (invMsgEl) { invMsgEl.textContent = m || ''; invMsgEl.style.color = isErr ? 'var(--tm-danger)' : ''; } }

  // オフライン（この端末のみ）用ストア
  function invLoadLocal() { try { return JSON.parse(localStorage.getItem(INV_ITEMS_KEY) || '[]'); } catch (_) { return []; } }
  function invSaveLocal(items) { try { localStorage.setItem(INV_ITEMS_KEY, JSON.stringify(items)); } catch (_) {} }
  function invLoadLogs() { try { return JSON.parse(localStorage.getItem(INV_LOGS_KEY) || '[]'); } catch (_) { return []; } }
  function invSaveLogs(logs) { try { localStorage.setItem(INV_LOGS_KEY, JSON.stringify(logs)); } catch (_) {} }
  function invAddLocalLog(item_id, action, qty, balance, person, note) {
    const logs = invLoadLogs();
    logs.push({ id: uid(), item_id, action, qty, balance, person, note, created_at: Date.now() });
    invSaveLogs(logs);
  }

  async function invFetch() {
    if (serverMode()) { const d = await apiCall('inv_list'); invItems = d.items || []; }
    else { invItems = invLoadLocal(); }
  }

  function openInventory(opts) {
    opts = opts || {};
    invReturnMode = !editView.hidden ? 'edit' : 'nav';
    invAdmin = !!opts.admin;
    invOpen = true;
    navView.hidden = true; if (invViewEl) invViewEl.hidden = false; editView.hidden = true;
    breadcrumbBar.style.display = 'none';
    syncTrap();
    invSetMsg(serverMode() ? '読み込み中…' : 'この端末のみで保存中（サーバー未接続）');
    invTableWrap.innerHTML = '';
    invFetch().then(() => { if (serverMode()) invSetMsg(''); renderInventory(); })
      .catch((e) => { invSetMsg('読み込みに失敗：' + e.message, true); renderInventory(); });
  }
  function closeInventory() {
    invAdmin = false;
    setMode(invReturnMode === 'edit' ? 'edit' : 'nav'); // invOpen=false・invView非表示・元モードを表示
    syncTrap();
  }

  function renderInventory() {
    if (!invTableWrap) return;
    const adminBar = `<div class="tm-inv-adminbar">
      ${invAdmin
        ? '<span class="tm-inv-adminlabel">&#128295; 管理者編集モード（数量・履歴の修正が可能）</span><button class="tm-inv-btn is-plain" data-adm="off" type="button">通常表示に戻す</button>'
        : '<span class="tm-inv-adminlabel" style="color:var(--tm-muted)">数量や過去履歴の修正には管理者パスワードが必要です</span><button class="tm-inv-btn is-adjust" data-adm="on" type="button">&#128274; 管理者編集</button>'}
    </div>`;
    if (!invItems.length) {
      invTableWrap.innerHTML = adminBar + '<div class="tm-inv-empty">まだ商品が登録されていません。「＋ 商品を追加」から登録してください。</div>';
      return;
    }
    const rows = invItems.map((it) => {
      const q = Number(it.qty) || 0;
      const cls = q <= 0 ? 'is-zero' : (q <= 2 ? 'is-low' : 'is-ok');
      const adminBtns = invAdmin ? `
          <button class="tm-inv-btn is-adjust" data-act="adjust" data-id="${it.id}" type="button">数量修正</button>
          <button class="tm-inv-btn is-plain" data-act="edit" data-id="${it.id}" type="button">編集</button>
          <button class="tm-inv-btn is-danger" data-act="del" data-id="${it.id}" type="button">削除</button>` : '';
      return `<tr>
        <td><div class="tm-inv-name">${esc(it.name)}</div>${it.note ? `<div class="tm-inv-itemnote">${esc(it.note)}</div>` : ''}</td>
        <td><span class="tm-inv-model">${esc(it.model || '—')}</span></td>
        <td><div class="tm-inv-qty ${cls}">${q}</div></td>
        <td><div class="tm-inv-actions">
          <button class="tm-inv-btn is-out" data-act="out" data-id="${it.id}" type="button">− 持ち出し</button>
          <button class="tm-inv-btn is-return" data-act="return" data-id="${it.id}" type="button">＋ 返却</button>
          <button class="tm-inv-btn is-plain" data-act="history" data-id="${it.id}" type="button">履歴</button>${adminBtns}
        </div></td>
      </tr>`;
    }).join('');
    invTableWrap.innerHTML = adminBar + `<table class="tm-inv-table">
      <thead><tr><th>商品名</th><th>型番</th><th>現在個数</th><th>操作</th></tr></thead>
      <tbody>${rows}</tbody></table>`;
  }
  async function toggleInvAdmin(on) {
    if (on) { if (!(await askAdmin())) return; invAdmin = true; }
    else invAdmin = false;
    renderInventory();
  }

  if (invTableWrap) {
    invTableWrap.addEventListener('click', (e) => {
      const adm = e.target.closest('[data-adm]');
      if (adm) { toggleInvAdmin(adm.dataset.adm === 'on'); return; }
      const btn = e.target.closest('[data-act]');
      if (!btn) return;
      const id = btn.dataset.id, act = btn.dataset.act;
      if (act === 'history') openInvHistory(id);
      else if (act === 'edit') openInvItemDialog(id);
      else if (act === 'del') confirmInvDelete(id);
      else openInvActionDialog(id, act); // out / return / adjust
    });
  }
  $('#invAddBtn').addEventListener('click', () => openInvItemDialog(null));
  $('#invReloadBtn').addEventListener('click', async () => {
    invSetMsg('更新中…');
    try { await invFetch(); invSetMsg(''); renderInventory(); }
    catch (e) { invSetMsg('更新に失敗：' + e.message, true); }
  });
  $('#invBackBtn').addEventListener('click', () => closeInventory());
  // 編集モードから「在庫を修正（管理者）」で在庫を管理者編集モードで開く
  const invEditBtn = $('#invEditBtn');
  if (invEditBtn) invEditBtn.addEventListener('click', async () => {
    if (!(await askAdmin())) return;
    openInventory({ admin: true });
  });

  /* ---- 在庫: 商品の追加/編集ダイアログ ---- */
  const invItemDialog = $('#invItemDialog');
  const invItemForm = $('#invItemForm');
  let invEditId = null;
  function openInvItemDialog(id) {
    invEditId = id;
    const qtyField = $('#invQtyField');
    const delBtn = $('#invItemDelete');
    $('#invItemError').textContent = '';
    if (id) {
      const it = invItems.find((x) => x.id === id);
      if (!it) return;
      $('#invItemTitle').textContent = '商品を編集';
      $('#invName').value = it.name || '';
      $('#invModel').value = it.model || '';
      $('#invItemNote').value = it.note || '';
      if (qtyField) qtyField.hidden = true; // 個数は持ち出し/返却で変更
      if (delBtn) delBtn.hidden = false;
    } else {
      $('#invItemTitle').textContent = '商品を追加';
      $('#invName').value = ''; $('#invModel').value = ''; $('#invItemNote').value = ''; $('#invQty').value = '0';
      if (qtyField) qtyField.hidden = false;
      if (delBtn) delBtn.hidden = true;
    }
    invItemDialog.showModal();
    $('#invName').focus();
  }
  invItemForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = $('#invName').value.trim();
    if (!name) { $('#invItemError').textContent = '商品名を入力してください'; return; }
    const model = $('#invModel').value.trim();
    const note = $('#invItemNote').value.trim();
    const qty = parseInt($('#invQty').value, 10) || 0;
    const btn = invItemForm.querySelector('button[type=submit]');
    btn.disabled = true;
    try {
      if (invEditId) await invUpdateItem(invEditId, { name, model, note });
      else await invCreateItem({ name, model, note, qty });
      invItemDialog.close();
      await invFetch(); renderInventory();
    } catch (err) { $('#invItemError').textContent = '保存に失敗：' + err.message; }
    finally { btn.disabled = false; }
  });
  $('#invItemCancel').addEventListener('click', () => invItemDialog.close());
  function confirmInvDelete(id) {
    const it = invItems.find((x) => x.id === id);
    if (!it) return;
    askConfirm(`商品「${it.name}」と、その使用履歴を削除しますか？この操作は元に戻せません。`, async () => {
      try { await invDeleteItem(id); if (invItemDialog.open) invItemDialog.close(); await invFetch(); renderInventory(); }
      catch (err) { invSetMsg('削除に失敗：' + err.message, true); }
    }, '削除する');
  }
  $('#invItemDelete').addEventListener('click', () => { if (invEditId) confirmInvDelete(invEditId); });

  /* ---- 在庫: 持ち出し/返却/使用ダイアログ ---- */
  const invActionDialog = $('#invActionDialog');
  const invActionForm = $('#invActionForm');
  let invActionId = null, invActionKind = 'out';
  const INV_KIND_LABEL = { out: '持ち出し', return: '返却（戻す）', use: '使用（消費）', adjust: '数量修正' };
  function setInvKind(kind) {
    invActionKind = kind;
    const box = $('#invActionKind');
    box.querySelectorAll('.tm-inv-kind').forEach((b) => b.classList.toggle('is-active', b.dataset.kind === kind));
    $('#invActionTitle').textContent = INV_KIND_LABEL[kind] || '操作';
    $('#invActionSubmit').textContent = INV_KIND_LABEL[kind] || '実行';
    const qtyLabel = $('#invActionQtyLabel');
    if (qtyLabel) qtyLabel.firstChild.textContent = (kind === 'adjust' ? '正しい在庫数（棚卸し） ' : '個数 ');
  }
  function openInvActionDialog(id, kind) {
    const it = invItems.find((x) => x.id === id);
    if (!it) return;
    invActionId = id;
    const cur = Number(it.qty) || 0;
    kind = kind || 'out';
    $('#invActionItem').textContent = `${it.name}${it.model ? '（' + it.model + '）' : ''} ／ 現在 ${cur} 個`;
    // 管理者編集モードのときだけ「数量修正」種別を表示
    const adjBtn = $('#invActionKind').querySelector('[data-kind=adjust]');
    if (adjBtn) adjBtn.hidden = !invAdmin;
    $('#invActionQty').value = kind === 'adjust' ? String(cur) : '1';
    $('#invActionQty').min = kind === 'adjust' ? '0' : '1';
    $('#invActionPerson').value = authorName();
    $('#invActionNote').value = '';
    $('#invActionError').textContent = '';
    setInvKind(kind);
    invActionDialog.showModal();
    $('#invActionQty').focus(); $('#invActionQty').select();
  }
  $('#invActionKind').addEventListener('click', (e) => {
    const b = e.target.closest('[data-kind]');
    if (!b) return;
    setInvKind(b.dataset.kind);
    if (b.dataset.kind === 'adjust') { const it = invItems.find((x) => x.id === invActionId); $('#invActionQty').value = String(Number(it && it.qty) || 0); $('#invActionQty').min = '0'; }
    else { $('#invActionQty').min = '1'; }
  });
  invActionForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const qty = parseInt($('#invActionQty').value, 10);
    if (invActionKind !== 'adjust' && (!qty || qty <= 0)) { $('#invActionError').textContent = '個数は1以上を入力してください'; return; }
    if (invActionKind === 'adjust' && (isNaN(qty) || qty < 0)) { $('#invActionError').textContent = '在庫数は0以上を入力してください'; return; }
    const person = $('#invActionPerson').value.trim();
    const note = $('#invActionNote').value.trim();
    const btn = $('#invActionSubmit');
    btn.disabled = true;
    try {
      await invDoAction(invActionId, invActionKind, qty, person, note);
      invActionDialog.close();
      await invFetch(); renderInventory();
    } catch (err) { $('#invActionError').textContent = err.message; }
    finally { btn.disabled = false; }
  });
  $('#invActionCancel').addEventListener('click', () => invActionDialog.close());

  /* ---- 在庫: 使用履歴ダイアログ ---- */
  const invHistoryDialog = $('#invHistoryDialog');
  const INV_ACT_LABEL = { out: '持ち出し', return: '返却', use: '使用', init: '初期登録', adjust: '調整' };
  function invFmtWhen(ms) {
    const d = new Date(Number(ms) || 0);
    if (isNaN(d.getTime())) return '';
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}/${p(d.getMonth() + 1)}/${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  }
  let invHistoryItemId = null;
  let invHistoryLogs = [];
  async function openInvHistory(id) {
    const it = invItems.find((x) => x.id === id);
    invHistoryItemId = id;
    $('#invHistoryTitle').textContent = `使用履歴：${it ? it.name : ''}`;
    const body = $('#invHistoryBody');
    body.innerHTML = '<div class="tm-inv-empty">読み込み中…</div>';
    invHistoryDialog.showModal();
    try {
      const logs = await invFetchHistory(id);
      invHistoryLogs = logs;
      if (!logs.length) { body.innerHTML = '<div class="tm-inv-empty">履歴はありません。</div>'; return; }
      body.innerHTML = logs.map((l) => {
        const sign = (l.action === 'return' || l.action === 'init') ? '＋'
          : (l.action === 'adjust' ? (Number(l.qty) >= 0 ? '＋' : '−') : '−');
        const qtyAbs = Math.abs(Number(l.qty) || 0);
        const editRow = invAdmin ? `<span class="tm-inv-logedit">
          <button type="button" data-logedit="${l.id}">修正</button>
          <button type="button" data-logdel="${l.id}">削除</button>
        </span>` : '';
        return `<div class="tm-inv-logrow">
          <span class="tm-inv-when">${invFmtWhen(l.created_at)}</span>
          <span class="tm-inv-badge a-${l.action}">${INV_ACT_LABEL[l.action] || l.action}</span>
          <span class="tm-inv-logmain">${sign}${qtyAbs}個　${esc(l.person || '—')}</span>
          <span class="tm-inv-logbal">残 ${Number(l.balance) || 0}</span>
          ${l.note ? `<span class="tm-inv-lognote">${esc(l.note)}</span>` : ''}
          ${editRow}
        </div>`;
      }).join('');
    } catch (e) { body.innerHTML = '<div class="tm-inv-empty">履歴の取得に失敗しました。</div>'; }
  }
  $('#invHistoryClose').addEventListener('click', () => invHistoryDialog.close());
  $('#invHistoryBody').addEventListener('click', (e) => {
    const ed = e.target.closest('[data-logedit]');
    if (ed) { openInvLogDialog(ed.dataset.logedit); return; }
    const dl = e.target.closest('[data-logdel]');
    if (dl) {
      askConfirm('この履歴を削除しますか？（在庫数は履歴から再計算されます）', async () => {
        try { await invLogDelete(dl.dataset.logdel); await refreshHistoryAndTable(); }
        catch (err) { alert('削除に失敗：' + err.message); }
      }, '削除する');
    }
  });
  async function refreshHistoryAndTable() {
    await invFetch(); renderInventory();
    if (invHistoryItemId) await openInvHistory(invHistoryItemId);
  }

  /* ---- 在庫: 履歴の修正ダイアログ（管理者） ---- */
  const invLogDialog = $('#invLogDialog');
  const invLogForm = $('#invLogForm');
  let invLogEditId = null;
  function toLocalInput(ms) {
    const d = new Date(Number(ms) || 0);
    if (isNaN(d.getTime())) return '';
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
  }
  function openInvLogDialog(logId) {
    const l = invHistoryLogs.find((x) => x.id === logId);
    if (!l) return;
    invLogEditId = logId;
    $('#invLogKind').textContent = `種別：${INV_ACT_LABEL[l.action] || l.action}（持ち出し/使用は減算、返却/初期は加算、調整は差分）`;
    $('#invLogQty').value = String(Number(l.qty) || 0);
    $('#invLogPerson').value = l.person || '';
    $('#invLogWhen').value = toLocalInput(l.created_at);
    $('#invLogNote').value = l.note || '';
    $('#invLogError').textContent = '';
    invLogDialog.showModal();
  }
  invLogForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const qty = parseInt($('#invLogQty').value, 10);
    const person = $('#invLogPerson').value.trim();
    const note = $('#invLogNote').value.trim();
    const whenVal = $('#invLogWhen').value;
    const created_at = whenVal ? new Date(whenVal).getTime() : null;
    const btn = invLogForm.querySelector('button[type=submit]');
    btn.disabled = true;
    try {
      await invLogUpdate(invLogEditId, { qty: isNaN(qty) ? undefined : qty, person, note, created_at });
      invLogDialog.close();
      await refreshHistoryAndTable();
    } catch (err) { $('#invLogError').textContent = '保存に失敗：' + err.message; }
    finally { btn.disabled = false; }
  });
  $('#invLogCancel').addEventListener('click', () => invLogDialog.close());
  $('#invLogDelete').addEventListener('click', () => {
    if (!invLogEditId) return;
    const lid = invLogEditId;
    askConfirm('この履歴を削除しますか？（在庫数は履歴から再計算されます）', async () => {
      try { await invLogDelete(lid); invLogDialog.close(); await refreshHistoryAndTable(); }
      catch (err) { $('#invLogError').textContent = '削除に失敗：' + err.message; }
    }, '削除する');
  });

  /* ---- 在庫: 操作（サーバー / オフライン） ---- */
  async function invCreateItem({ name, model, note, qty }) {
    if (serverMode()) {
      await apiCall('inv_item_create', { method: 'POST', body: { name, model, note, qty, author: authorName() } });
    } else {
      const now = Date.now(), id = uid();
      invItems = invLoadLocal();
      const q = Math.max(0, qty | 0);
      invItems.push({ id, name, model, note, qty: q, created_at: now, updated_at: now });
      invSaveLocal(invItems);
      if (q > 0) invAddLocalLog(id, 'init', q, q, authorName(), '初期登録');
    }
  }
  async function invUpdateItem(id, { name, model, note }) {
    if (serverMode()) {
      await apiCall('inv_item_update', { method: 'POST', body: Object.assign({ id, name, model, note }, invAdminCreds()) });
    } else {
      invItems = invLoadLocal();
      const it = invItems.find((x) => x.id === id);
      if (it) { it.name = name; it.model = model; it.note = note; it.updated_at = Date.now(); invSaveLocal(invItems); }
    }
  }
  async function invDeleteItem(id) {
    if (serverMode()) {
      await apiCall('inv_item_delete', { method: 'POST', body: Object.assign({ id }, invAdminCreds()) });
    } else {
      invSaveLocal(invLoadLocal().filter((x) => x.id !== id));
      invSaveLogs(invLoadLogs().filter((l) => l.item_id !== id));
    }
  }
  async function invDoAction(id, kind, qty, person, note) {
    if (serverMode()) {
      const body = { id, action: kind, qty, author: person, note };
      if (kind === 'adjust') Object.assign(body, invAdminCreds());
      await apiCall('inv_action', { method: 'POST', body });
    } else {
      invItems = invLoadLocal();
      const it = invItems.find((x) => x.id === id);
      if (!it) throw new Error('商品が存在しません');
      const cur = Number(it.qty) || 0;
      let newQty, logQty;
      if (kind === 'out' || kind === 'use') {
        if (qty > cur) throw new Error('現在個数（' + cur + '）を超える数は指定できません');
        newQty = cur - qty; logQty = qty;
      } else if (kind === 'return') { newQty = cur + qty; logQty = qty; }
      else { newQty = qty < 0 ? 0 : qty; logQty = newQty - cur; }
      it.qty = newQty; it.updated_at = Date.now(); invSaveLocal(invItems);
      invAddLocalLog(id, kind, logQty, newQty, person || authorName(), note);
    }
  }
  // オフライン用：履歴から在庫と残数を再計算
  function invRecalcLocal(itemId) {
    const logs = invLoadLogs().filter((l) => l.item_id === itemId)
      .sort((a, b) => (Number(a.created_at) || 0) - (Number(b.created_at) || 0));
    let bal = 0;
    const all = invLoadLogs();
    logs.forEach((l) => {
      const n = Number(l.qty) || 0;
      bal += (l.action === 'out' || l.action === 'use') ? -n : n;
      const t = all.find((x) => x.id === l.id); if (t) t.balance = bal;
    });
    invSaveLogs(all);
    const items = invLoadLocal();
    const it = items.find((x) => x.id === itemId);
    if (it) { it.qty = bal; it.updated_at = Date.now(); invSaveLocal(items); }
    return bal;
  }
  async function invLogUpdate(logId, fields) {
    if (serverMode()) {
      const body = Object.assign({ id: logId }, invAdminCreds());
      if (fields.qty !== undefined) body.qty = fields.qty;
      if (fields.person !== undefined) body.person = fields.person;
      if (fields.note !== undefined) body.note = fields.note;
      if (fields.created_at) body.created_at = fields.created_at;
      await apiCall('inv_log_update', { method: 'POST', body });
    } else {
      const all = invLoadLogs();
      const l = all.find((x) => x.id === logId);
      if (!l) throw new Error('履歴が存在しません');
      if (fields.qty !== undefined) l.qty = fields.qty;
      if (fields.person !== undefined) l.person = fields.person;
      if (fields.note !== undefined) l.note = fields.note;
      if (fields.created_at) l.created_at = fields.created_at;
      invSaveLogs(all);
      invRecalcLocal(l.item_id);
    }
  }
  async function invLogDelete(logId) {
    if (serverMode()) {
      await apiCall('inv_log_delete', { method: 'POST', body: Object.assign({ id: logId }, invAdminCreds()) });
    } else {
      const all = invLoadLogs();
      const l = all.find((x) => x.id === logId);
      if (!l) return;
      const itemId = l.item_id;
      invSaveLogs(all.filter((x) => x.id !== logId));
      invRecalcLocal(itemId);
    }
  }
  async function invFetchHistory(id) {
    if (serverMode()) {
      const d = await apiCall('inv_history', { method: 'POST', body: { item_id: id || '' } });
      return d.logs || [];
    }
    let logs = invLoadLogs().filter((l) => !id || l.item_id === id);
    logs.sort((a, b) => (Number(b.created_at) || 0) - (Number(a.created_at) || 0));
    return logs;
  }

  /* ============================================================
     検索（キーワード）— どのページからでも利用可
     ============================================================ */
  const searchDialog = $('#searchDialog');
  const searchInput = $('#searchInput');
  const searchResultsEl = $('#searchResults');
  const searchMetaEl = $('#searchMeta');
  let searchResultData = [];
  let aiSearchGen = 0; // まとめの後追い取得が、後から実行された新しい検索の結果を上書きしないためのガード

  // 一致部分を <mark> で強調（エスケープ済み）
  function highlightHtml(text, q) {
    const s = String(text);
    if (!q) return esc(s);
    const lower = s.toLowerCase(), ql = q.toLowerCase();
    let out = '', i = 0;
    for (;;) {
      const idx = lower.indexOf(ql, i);
      if (idx < 0) { out += esc(s.slice(i)); break; }
      out += esc(s.slice(i, idx)) + '<mark class="tm-sr-mark">' + esc(s.slice(idx, idx + ql.length)) + '</mark>';
      i = idx + ql.length;
    }
    return out;
  }
  function makeSnippet(plain, q) {
    const ql = q.toLowerCase();
    const idx = plain.toLowerCase().indexOf(ql);
    if (idx < 0) return plain.slice(0, 70);
    const start = Math.max(0, idx - 26);
    const end = Math.min(plain.length, idx + q.length + 44);
    return (start > 0 ? '…' : '') + plain.slice(start, end) + (end < plain.length ? '…' : '');
  }
  function searchAll(query) {
    const q = query.trim();
    if (!q) return [];
    const ql = q.toLowerCase();
    const out = [];
    const walk = (nodes, pathTitles, pathIds) => {
      for (const n of nodes) {
        const title = n.title || '';
        const inTitle = title.toLowerCase().includes(ql);
        const bodyPlain = htmlToPlain(n.body || '');
        const inBody = bodyPlain.toLowerCase().includes(ql);
        if (inTitle || inBody) {
          out.push({
            kind: 'node', id: n.id, title,
            pathTitles: pathTitles.slice(), idPath: pathIds.concat(n.id),
            locked: isLocked(n), snippet: inBody ? makeSnippet(bodyPlain, q) : '',
          });
        }
        if (n.children && n.children.length) walk(n.children, pathTitles.concat(title), pathIds.concat(n.id));
      }
    };
    walk(tree, [], []);
    // 在庫（商品名・型番・メモ）も対象。ただし在庫管理が非表示ならヒットさせない。
    if (invOn) (invItems || []).forEach((it) => {
      const hay = ((it.name || '') + ' ' + (it.model || '') + ' ' + (it.note || '')).toLowerCase();
      if (hay.includes(ql)) out.push({ kind: 'inv', title: it.name || '', model: it.model || '', qty: it.qty });
    });
    return out;
  }
  function renderSearchResults() {
    // 通常のキーワード検索を描画し直すときは、前回のAI検索の結果（まとめ・聞き返し）を必ず消す。
    // 残したままだと、下の一覧は新しい語のものなのに上のまとめは前の質問のもの、という食い違いが起きる。
    // 追いかけて届く「まとめ」も無効化する（世代を進めることで、到着しても捨てられる）。
    aiSearchGen++;
    { const b = $('#aiSearchSummary'); if (b) b.hidden = true; }
    { const b = $('#aiSearchAsk'); if (b) b.hidden = true; }
    const q = searchInput.value;
    if (!q.trim()) {
      searchMetaEl.textContent = '';
      searchResultsEl.innerHTML = '<div class="tm-sr-empty">キーワードを入力すると、一致する項目（と在庫商品）を探します。<br>結果には、その項目がどの階層にあるかも表示されます。</div>';
      searchResultData = [];
      return;
    }
    const results = searchAll(q);
    searchResultData = results;
    searchMetaEl.textContent = `${results.length} 件ヒット`;
    if (!results.length) {
      searchResultsEl.innerHTML = '<div class="tm-sr-empty">一致する項目は見つかりませんでした。</div>';
      return;
    }
    searchResultsEl.innerHTML = results.slice(0, 100).map((r, i) => {
      if (r.kind === 'inv') {
        return `<button class="tm-sr-item is-inv" data-idx="${i}" type="button">
          <div class="tm-sr-path"><span class="tm-sr-root">&#128230; 在庫管理</span></div>
          <div class="tm-sr-title">${highlightHtml(r.title, q)}${r.model ? `<span class="tm-sr-tag">${esc(r.model)}</span>` : ''}<span class="tm-sr-tag">在庫 ${Number(r.qty) || 0}</span></div>
        </button>`;
      }
      const pathHtml = '<span class="tm-sr-root">TOP</span>' +
        r.pathTitles.map((t) => `<span class="tm-sr-sep">&#8250;</span><span class="tm-sr-seg">${esc(t)}</span>`).join('');
      return `<button class="tm-sr-item" data-idx="${i}" type="button">
        <div class="tm-sr-path">${pathHtml}</div>
        <div class="tm-sr-title">${highlightHtml(r.title, q)}${r.locked ? '<span class="tm-sr-tag">&#128274;</span>' : ''}</div>
        ${r.snippet ? `<div class="tm-sr-snippet">${highlightHtml(r.snippet, q)}</div>` : ''}
      </button>`;
    }).join('');
  }

  function openSearch() {
    searchOpen = true;
    searchInput.value = '';
    renderSearchResults();
    const aiRow = $('#aiSearchRow'); if (aiRow) aiRow.hidden = !aiEnabled; // AIキー未設定なら非表示
    const tipsBox = $('#aiTipsBox'); if (tipsBox) tipsBox.hidden = true;
    const sumBox = $('#aiSearchSummary'); if (sumBox) sumBox.hidden = true;
    searchDialog.showModal();
    syncTrap();
    setTimeout(() => searchInput.focus(), 30);
    // 在庫商品も検索対象にするため、サーバー接続時は最新を取得（ベストエフォート）
    if (serverMode() && invOn) { invFetch().then(() => { if (searchOpen) renderSearchResults(); }).catch(() => {}); }
  }
  // 「AIによるまとめ」パネル（検索結果の上に、AIが根拠項目をもとに整理した回答を表示する）。
  const AI_SEARCH_SUMMARY_ENABLED = true;
  // 参照チップ（AIによるまとめの根拠になった項目）を描画する
  function renderAiSummarySources(ids, results) {
    const sumSrc = $('#aiSearchSummarySources'); if (!sumSrc) return;
    const chips = (ids || []).map((id) => {
      const idx = results.findIndex((r) => r.id === id);
      if (idx < 0) return '';
      const r = results[idx];
      return `<button class="tm-aisearch-srcchip" data-idx="${idx}" type="button">
        <span class="tm-aisearch-srcchip-num">${idx + 1}</span>${esc(r.title)}${r.locked ? '&#128274;' : ''}
      </button>`;
    }).join('');
    sumSrc.innerHTML = chips;
  }
  // AIからの聞き返し（確認の質問と選択肢）を描画する。表示できたら true を返す。
  // 選択肢は「今の質問に足す言葉」として使うため、元の質問文も一緒に持たせておく。
  function renderAiSearchAsk(ask, baseQuery) {
    const box = $('#aiSearchAsk'), qEl = $('#aiSearchAskQ'), optsEl = $('#aiSearchAskOpts');
    if (!box || !qEl || !optsEl) return false;
    const opts = (ask && Array.isArray(ask.options)) ? ask.options.filter((o) => typeof o === 'string' && o.trim()) : [];
    if (!ask || !ask.question || opts.length < 2) { box.hidden = true; return false; }
    qEl.textContent = ask.question;
    optsEl.innerHTML = opts.map((o) => `<button class="tm-aisearch-askopt" type="button" data-askopt="${esc(o)}">${esc(o)}</button>`).join('');
    optsEl.dataset.baseq = baseQuery;
    box.hidden = false;
    return true;
  }
  // AIで探す（意味検索）。あらかじめ作った索引を使うので、AIに投げるのは「質問文のベクトル化」だけ。
  // 一覧はほぼ待たずに出る。続けて、その中身をもとにした「まとめ」を別リクエストで追いかけて取得する
  // （まとめの生成だけは時間がかかるため、一覧の表示を待たせない）。
  async function runAiSearch() {
    const q = searchInput.value.trim();
    if (!q) { searchMetaEl.textContent = ''; searchResultsEl.innerHTML = '<div class="tm-sr-empty">質問やキーワードを入力してから「AIで探す」を押してください。</div>'; return; }
    if (!serverMode()) { searchResultsEl.innerHTML = '<div class="tm-sr-empty">AI検索はサーバー接続時のみ利用できます。</div>'; return; }
    // 直前の入力で予約されたキーワード検索（デバウンス）がまだ残っていると、AIの結果を後から
    // 上書きしてしまうことがあるため、AI検索を始める時点でキャンセルしておく。
    clearTimeout(searchDebounce);
    const gen = ++aiSearchGen;
    searchMetaEl.textContent = '探しています…';
    searchResultsEl.innerHTML = '<div class="tm-sr-empty">&#10024; 関連する項目を探しています…</div>';
    const sumBox = $('#aiSearchSummary'), sumBody = $('#aiSearchSummaryBody'), sumSrc = $('#aiSearchSummarySources');
    if (sumBox) sumBox.hidden = true;
    if (sumSrc) sumSrc.innerHTML = '';
    const askBox = $('#aiSearchAsk');
    if (askBox) askBox.hidden = true;
    try {
      // 一覧の表示に必要な情報（項目名・階層・ロック有無）はサーバーが返してくれるので、
      // ツリー全体の取り直しは【待たない】。ツリーは項目数が増えると数百KBになり、
      // これを待つと検索結果が出るまでの体感がそのぶん遅くなるため。
      // 取り直しは裏で走らせ、届いたらクリック時の遷移先だけ解決し直す。
      const d = await apiCall('ai_search', { method: 'POST', body: { q } });
      if (gen !== aiSearchGen) return; // その間に別の検索が始まっていれば、この結果は捨てる
      const results = (d.results || []).map((r) => {
        // まず手元のツリーで解決を試みる（ロック解除状態やクリック時の遷移先の特定に必要）。
        // 見つからなくても、サーバーが返した title/path でそのまま一覧には表示する。
        const path = findPath(r.id);
        const node = path ? path[path.length - 1] : null;
        const pathTitles = path ? path.slice(0, -1).map((n) => n.title) : (r.path || []).slice(0, -1);
        const title = node ? node.title : (r.title || (r.path && r.path[r.path.length - 1]) || '（項目名不明）');
        const locked = node ? isLocked(node) : !!r.locked;
        return { kind: 'node', id: r.id, title, reason: r.reason || '',
          pathTitles, idPath: path ? path.map((n) => n.id) : null, locked, source: r.source || 'ai' };
      });
      searchResultData = results;
      const semantic = (d.mode === 'semantic');
      // 索引がまだ無い／作りかけのときは、語句一致だけの結果になる。黙って質を落とさず、理由を伝える。
      let note = '';
      if (d.need_index) {
        note = session && session.isAdmin
          ? '<span class="tm-sr-note">（意味検索の索引が未作成です。修正画面の「AI検索の索引」で作成してください）</span>'
          : '<span class="tm-sr-note">（意味検索の準備中のため、語句一致で表示しています）</span>';
      } else if (!semantic && d.embed_error) {
        note = '<span class="tm-sr-note">（意味検索を利用できないため、語句一致で表示しています）</span>';
      }
      searchMetaEl.innerHTML = (semantic
        ? `&#10024; 意味で検索 ${results.length} 件`
        : `&#128269; 語句一致 ${results.length} 件`) + note;
      if (!results.length) {
        searchResultsEl.innerHTML = '<div class="tm-sr-empty">関連する項目が見つかりませんでした。言い方を変えて再度お試しください。</div>';
        return;
      }
      searchResultsEl.innerHTML = results.map((r, i) => {
        const pathHtml = '<span class="tm-sr-root">TOP</span>' +
          r.pathTitles.map((t) => `<span class="tm-sr-sep">&#8250;</span><span class="tm-sr-seg">${esc(t)}</span>`).join('');
        const badge = (r.source === 'keyword') ? '<span class="tm-sr-kwbadge">&#128269; 語句</span>' : '<span class="tm-sr-aibadge">&#10024; 意味</span>';
        return `<button class="tm-sr-item" data-idx="${i}" type="button">
          <div class="tm-sr-path">${badge}${pathHtml}</div>
          <div class="tm-sr-title">${esc(r.title)}${r.locked ? '<span class="tm-sr-tag">&#128274;</span>' : ''}</div>
          ${r.reason ? `<div class="tm-sr-snippet">${esc(r.reason)}</div>` : ''}
        </button>`;
      }).join('');
      // ここからが本来AIが得意なところ：見つかった項目の中身を読んで、質問への答えを文章にまとめる。
      // 生成には時間がかかるため、一覧を出したあとに追いかけて取得する。
      // 対象を1つに絞れないとAIが判断した場合は、まとめの代わりに選択肢つきの聞き返しが返る。
      if (AI_SEARCH_SUMMARY_ENABLED && sumBox && sumBody) {
        sumBody.textContent = '';
        sumBody.innerHTML = '<span class="tm-sr-loading">&#10024; AIが手順をまとめています…</span>';
        sumBox.hidden = false;
        const srcIds = results.slice(0, 3).map((r) => r.id);
        apiCall('ai_search_summary', { method: 'POST', body: { q, ids: srcIds } }).then((sd) => {
          if (gen !== aiSearchGen) return; // 別の検索が始まっていれば無視
          if (sd.ask && renderAiSearchAsk(sd.ask, q)) {
            sumBox.hidden = true; // 聞き返しに切り替える（まとめは出さない）
          } else if (sd.summary) {
            sumBody.innerHTML = renderBody(sd.summary);
            renderAiSummarySources(srcIds, results);
            sumBox.hidden = false;
          } else {
            sumBox.hidden = true;
          }
        }).catch(() => { if (gen === aiSearchGen && sumBox) sumBox.hidden = true; });
      }
      // 裏でツリーを最新化し、届いたらクリック時の遷移先を解決し直す（表示はもう出ているので待たせない）
      reloadFromServer().then(() => {
        if (gen !== aiSearchGen) return;
        searchResultData.forEach((r) => {
          if (r.kind !== 'node' || r.idPath) return;
          const p = findPath(r.id);
          if (p) { r.idPath = p.map((n) => n.id); r.locked = isLocked(p[p.length - 1]); }
        });
      }).catch(() => {});
    } catch (e) {
      searchMetaEl.textContent = '';
      searchResultsEl.innerHTML = `<div class="tm-sr-empty">AI検索に失敗しました：${esc(e.message)}</div>`;
    }
  }
  { const aib = $('#aiSearchBtn'); if (aib) aib.addEventListener('click', runAiSearch); }

  /* ---------- AIに相談（会話で簡易手順をまとめる） ----------
     やりたいことを会話で伝えると、登録済みの項目から関連するものを探し、
     その内容だけを根拠にAIが簡易手順を書く。会話の流れは端末側で保持し、
     毎回まとめてサーバーへ送る（サーバー側に会話を保存しないので、他の人には見えない）。 */
  const aiChatDialog = $('#aiChatDialog');
  let aiChatMessages = [];   // [{role:'user'|'assistant', text}]
  let aiChatSources = [];    // 直近の回答が参照した項目（チップのクリック用）
  let aiChatBusy = false;

  function aiChatRenderEmpty() {
    const th = $('#aiChatThread'); if (!th) return;
    th.innerHTML = `<div class="tm-chat-empty">
      やりたいことを、話しかけるように書いてください。<br>
      登録されている項目から関連する内容を探し、<b>簡易手順</b>にまとめます。<br><br>
      例）「新しい店舗にレジを導入したい」<br>
      例）「レシートが出ないので直したい」
    </div>`;
  }
  function aiChatScroll() {
    const th = $('#aiChatThread'); if (th) th.scrollTop = th.scrollHeight;
  }
  // 回答が長いとき、下端ではなく回答の書き出し（吹き出しの先頭）が見えるようにする
  function aiChatScrollToTop(bubbleEl) {
    const th = $('#aiChatThread'); const row = bubbleEl && bubbleEl.closest('.tm-chat-row');
    if (th && row) th.scrollTop = Math.max(0, row.offsetTop - 8);
    else aiChatScroll();
  }
  // 1件ぶんの吹き出しを描画する。html を渡すと整形済みHTMLとして入れる。
  function aiChatAppend(role, opts) {
    const th = $('#aiChatThread'); if (!th) return null;
    const empty = th.querySelector('.tm-chat-empty'); if (empty) empty.remove();
    const row = document.createElement('div');
    row.className = 'tm-chat-row ' + (role === 'user' ? 'is-user' : 'is-ai');
    const bub = document.createElement('div');
    bub.className = 'tm-chat-bubble';
    if (opts && opts.html != null) bub.innerHTML = opts.html;
    else bub.textContent = (opts && opts.text) || '';
    row.appendChild(bub);
    th.appendChild(row);
    aiChatScroll();
    return bub;
  }
  // 参照した項目のチップ（押すとその項目へ移動）
  function aiChatSourcesHtml(sources) {
    if (!sources || !sources.length) return '';
    const chips = sources.map((sc, i) =>
      `<button class="tm-aisearch-srcchip" type="button" data-chatsrc="${i}">
        <span class="tm-aisearch-srcchip-num">${i + 1}</span>${esc(sc.title)}${sc.locked ? '&#128274;' : ''}
      </button>`).join('');
    return `<div class="tm-chat-srclabel">参照した項目（クリックで開きます）</div>
      <div class="tm-chat-sources">${chips}</div>`;
  }
  /* 白伝票（保守サービス報告書）の記入サンプル。
     てんや・とんでんのPOS交換の話題のときに、相談の回答から開けるようにする。 */
  const slipSampleDialog = $('#slipSampleDialog');
  // which: 'b'（作業報告書・B＝メイン）/ 'haku'（白伝票）
  function showSlipTab(which) {
    const b = $('#slipPaneB'), h = $('#slipPaneHaku');
    if (b) b.hidden = (which !== 'b');
    if (h) h.hidden = (which !== 'haku');
    document.querySelectorAll('[data-sliptab]').forEach((t) => {
      t.classList.toggle('is-on', t.dataset.sliptab === which);
    });
  }
  function openSlipSample(which) {
    if (!slipSampleDialog) return;
    showSlipTab(which === 'haku' ? 'haku' : 'b');
    slipSampleDialog.showModal();
    syncTrap();
  }
  { const tabs = $('.tm-slip-tabs'); if (tabs) tabs.addEventListener('click', (e) => {
    const t = e.target.closest('[data-sliptab]');
    if (t) showSlipTab(t.dataset.sliptab);
  }); }
  { const b = $('#slipSampleClose'); if (b) b.addEventListener('click', () => { if (slipSampleDialog.open) slipSampleDialog.close(); }); }
  if (slipSampleDialog) slipSampleDialog.addEventListener('close', () => { syncTrap(); });
  // 作業をすれば必ずどちらかの伝票を書くため、相談の内容にかかわらず常に入口を出す。
  // どちらの伝票が適切かは、回答のたびにAIが相談内容・参照した項目から判断する（サーバー側 report_form）。
  // ヘッダーの常設ボタンは、直近にAIが判断した伝票を覚えておいて開く（会話が進むほど的確になる）。
  let aiChatLastReportForm = 'b';
  const SLIP_LABEL = { b: '作業報告書・B', haku: '白伝票' };
  function slipSampleBtnHtml(which) {
    const w = (which === 'haku') ? 'haku' : 'b';
    return `<button class="tm-chat-slipbtn" type="button" data-slipsample="${w}">&#129534; 作業完了報告書の記入サンプルを見る（AIの判断：${SLIP_LABEL[w]}）</button>`;
  }
  // 回答の本文（プレーンテキスト）をコピーするボタン
  function aiChatCopyBtnHtml(text) {
    return `<button class="tm-chat-copybtn" type="button" data-copytext="${esc(text)}" title="回答をコピー">&#128203; コピー</button>`;
  }

  async function aiChatCopyAnswer(btn) {
    const text = btn.dataset.copytext || '';
    let ok = false;
    try { await navigator.clipboard.writeText(text); ok = true; }
    catch (_) {
      try {
        const ta = document.createElement('textarea');
        ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta); ta.focus(); ta.select();
        ok = document.execCommand('copy');
        document.body.removeChild(ta);
      } catch (__) { ok = false; }
    }
    const orig = btn.innerHTML;
    btn.innerHTML = ok ? '&#10003; コピーしました' : 'コピーできませんでした';
    clearTimeout(btn._resetT);
    btn._resetT = setTimeout(() => { btn.innerHTML = orig; }, 1800);
  }

  function aiChatAskHtml(ask) {
    const opts = (ask.options || []).map((o) =>
      `<button class="tm-aisearch-askopt" type="button" data-chatask="${esc(o)}">${esc(o)}</button>`).join('');
    return `<div>${esc(ask.question)}</div><div class="tm-chat-askopts">${opts}</div>`;
  }

  async function aiChatSend(text) {
    if (aiChatBusy) return;
    const msg = String(text || '').trim();
    if (!msg) return;
    if (!serverMode()) { aiChatAppend('assistant', { text: 'AIに相談はサーバー接続時のみ利用できます。' }); return; }
    aiChatBusy = true;
    const sendBtn = $('#aiChatSend'); if (sendBtn) sendBtn.disabled = true;
    const input = $('#aiChatInput'); if (input) input.value = '';

    aiChatAppend('user', { text: msg });
    aiChatMessages.push({ role: 'user', text: msg });
    const thinking = aiChatAppend('assistant', { html: '<span class="tm-chat-loading">&#10024; 登録内容を調べて手順をまとめています…</span>' });

    try {
      const d = await apiCall('ai_chat', { method: 'POST', body: { messages: aiChatMessages } });
      if (d.empty) {
        const note = d.need_index
          ? '関連する項目が見つかりませんでした。（意味検索の索引が未作成です。修正画面の「AI検索の索引」で作成すると精度が上がります）'
          : '関連する項目が見つかりませんでした。言い方を変えるか、もう少し具体的に教えてください。';
        if (thinking) { thinking.textContent = note; thinking.innerHTML += slipSampleBtnHtml(aiChatLastReportForm); }
        aiChatMessages.push({ role: 'assistant', text: note });
      } else if (d.ask) {
        if (thinking) thinking.innerHTML = aiChatAskHtml(d.ask);
        aiChatMessages.push({ role: 'assistant', text: 'ASK: ' + d.ask.question });
      } else if (d.answer) {
        aiChatSources = d.sources || [];
        if (d.report_form === 'haku' || d.report_form === 'b') aiChatLastReportForm = d.report_form;
        // 「1. 」で始まる手順を番号付きリストとして描画する（ordered:true）
        if (thinking) thinking.innerHTML = renderBody(d.answer, { ordered: true }) + aiChatCopyBtnHtml(d.answer) + aiChatSourcesHtml(aiChatSources) + slipSampleBtnHtml(aiChatLastReportForm);
        aiChatMessages.push({ role: 'assistant', text: d.answer });
      } else {
        const note = '回答を作成できませんでした。もう一度お試しください。';
        if (thinking) thinking.textContent = note;
      }
    } catch (e) {
      // AIが使えないときでも、伝票の記入サンプルは開けるようにしておく
      if (thinking) {
        thinking.textContent = 'エラー：' + e.message;
        thinking.innerHTML += slipSampleBtnHtml(aiChatLastReportForm);
      }
    }
    // 回答（吹き出し）の先頭が見えるようにスクロールする。下端まで送ると、
    // 長い回答では書き出しがスクロールの外に隠れてしまうため。
    aiChatScrollToTop(thinking);
    aiChatBusy = false;
    if (sendBtn) sendBtn.disabled = false;
    if (input) input.focus();
  }

  function openAiChat(seed) {
    if (!aiChatDialog) return;
    // 開くたびに前回の相談を消す。会話を続けたまま開き直すと、前の話題が検索にも混ざって
    // 見当違いの項目が出てしまうため、毎回まっさらな状態から始める。
    aiChatMessages = [];
    aiChatSources = [];
    aiChatLastReportForm = 'b'; // 新しい相談では、直前の案件の判断を持ち越さない
    aiChatRenderEmpty();
    aiChatDialog.showModal();
    syncTrap();
    const input = $('#aiChatInput');
    const q = String(seed || '').trim();
    if (q) {
      // 検索欄の内容を引き継いだときは、送信を二度手間にせず、開いた時点でそのまま相談を実行する
      if (input) input.value = q;
      setTimeout(() => aiChatSend(q), 30);
    } else if (input) {
      setTimeout(() => input.focus(), 30);
    }
  }
  { const b = $('#aiChatOpenBtn'); if (b) b.addEventListener('click', () => {
    // 検索欄に入力済みならそれを引き継ぐ（「探す」から「相談」への流れを切らさない）
    const q = searchInput ? searchInput.value.trim() : '';
    closeSearchThen(() => openAiChat(q));
  }); }
  { const b = $('#aiChatClose'); if (b) b.addEventListener('click', () => { if (aiChatDialog.open) aiChatDialog.close(); }); }
  // ヘッダーの常設ボタンは、この会話でAIが直近に判断した伝票を開く（未判断ならb＝作業報告書・B）
  { const b = $('#aiChatSlipBtn'); if (b) b.addEventListener('click', () => openSlipSample(aiChatLastReportForm)); }
  { const b = $('#aiChatReset'); if (b) b.addEventListener('click', () => {
    aiChatMessages = []; aiChatSources = [];
    aiChatLastReportForm = 'b';
    aiChatRenderEmpty();
    const input = $('#aiChatInput'); if (input) { input.value = ''; input.focus(); }
  }); }
  { const f = $('#aiChatForm'); if (f) f.addEventListener('submit', (e) => {
    e.preventDefault();
    const input = $('#aiChatInput');
    aiChatSend(input ? input.value : '');
  }); }
  // PCではEnterで送信・Shift+Enterで改行。スマホ等（タッチ主体）ではEnterは改行のままにする。
  { const input = $('#aiChatInput'); if (input) input.addEventListener('keydown', (e) => {
    const touch = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !touch) { e.preventDefault(); aiChatSend(input.value); }
  }); }
  // 参照チップ／聞き返しの選択肢
  { const th = $('#aiChatThread'); if (th) th.addEventListener('click', (e) => {
    const src = e.target.closest('[data-chatsrc]');
    if (src) {
      const sc = aiChatSources[parseInt(src.dataset.chatsrc, 10)];
      if (sc) openNodeById(sc.id);
      return;
    }
    const opt = e.target.closest('[data-chatask]');
    if (opt) { aiChatSend(opt.dataset.chatask); return; }
    const slipBtn = e.target.closest('[data-slipsample]');
    if (slipBtn) { openSlipSample(slipBtn.dataset.slipsample); return; }
    const cpy = e.target.closest('[data-copytext]');
    if (cpy) { aiChatCopyAnswer(cpy); return; }
  }); }
  if (aiChatDialog) aiChatDialog.addEventListener('close', () => { syncTrap(); });

  // 項目IDからその項目を開く（相談の「参照した項目」から移動するときに使う）
  async function openNodeById(id) {
    let p = findPath(id);
    if (!p) { try { await reloadFromServer(); } catch (_) {} p = findPath(id); }
    if (!p) return;
    if (aiChatDialog && aiChatDialog.open) aiChatDialog.close();
    gotoNodePath(p.map((n) => n.id));
  }
  { const tb = $('#aiTipsBtn'), tbox = $('#aiTipsBox'); if (tb && tbox) tb.addEventListener('click', () => { tbox.hidden = !tbox.hidden; }); }
  let searchDebounce = null;
  searchInput.addEventListener('input', () => {
    clearTimeout(searchDebounce);
    searchDebounce = setTimeout(renderSearchResults, 110);
  });
  // 検索結果の一覧、AIまとめの「参照した項目」チップ、どちらも同じ searchResultData を参照するため共通化
  async function openSearchResultByIdx(idx) {
    const r = searchResultData[idx];
    if (!r) return;
    if (r.kind === 'inv') { closeSearchThen(() => openInventory()); return; }
    // AI検索の一覧はツリーの取得を待たずに表示しているため、押した時点でまだ遷移先が
    // 分かっていないことがある。その場合はここで解決を試み、それでも駄目なら取り直してから再挑戦する。
    if (!r.idPath) {
      let p = findPath(r.id);
      if (!p) {
        searchMetaEl.textContent = '開いています…';
        try { await reloadFromServer(); } catch (_) {}
        p = findPath(r.id);
      }
      if (p) { r.idPath = p.map((n) => n.id); r.locked = isLocked(p[p.length - 1]); }
    }
    if (!r.idPath) { searchMetaEl.textContent = 'この項目は現在この端末では開けません（権限が変更されたか、削除された可能性があります）。'; return; }
    gotoNodePath(r.idPath);
  }
  searchResultsEl.addEventListener('click', (e) => {
    const el = e.target.closest('.tm-sr-item');
    if (!el) return;
    openSearchResultByIdx(parseInt(el.dataset.idx, 10));
  });
  { const ss = $('#aiSearchSummarySources'); if (ss) ss.addEventListener('click', (e) => {
    const el = e.target.closest('.tm-aisearch-srcchip');
    if (!el) return;
    openSearchResultByIdx(parseInt(el.dataset.idx, 10));
  }); }
  // 聞き返しの選択肢を押したら、その言葉を質問に足して探し直す（絞り込みを繰り返せる）
  { const ao = $('#aiSearchAskOpts'); if (ao) ao.addEventListener('click', (e) => {
    const el = e.target.closest('[data-askopt]');
    if (!el) return;
    const base = (ao.dataset.baseq || '').trim();
    const pick = el.dataset.askopt || '';
    searchInput.value = base ? `${base} ${pick}` : pick;
    runAiSearch();
  }); }
  function closeSearchThen(after) {
    searchOpen = false;
    if (searchDialog.open) searchDialog.close();
    if (after) after();
  }
  async function gotoNodePath(idPath) {
    // ロックされた祖先はパスワードを確認しながら辿る
    const newPath = [];
    for (const id of idPath) {
      const node = findNode(id);
      if (!node) break;
      if (isLocked(node)) { if (!(await ensureUnlocked(node))) break; }
      newPath.push(id);
    }
    searchOpen = false; updatesOpen = false;
    setMode('nav');
    navPath = newPath;
    renderNav();
    if (searchDialog.open) searchDialog.close();
    if (updatesDialog.open) updatesDialog.close();
    syncTrap();
  }
  // ダイアログが閉じられたら（ボタン・Escape・戻る いずれでも）状態を同期
  searchDialog.addEventListener('close', () => { searchOpen = false; syncTrap(); });
  $('#searchBtn').addEventListener('click', openSearch);
  $('#searchClose').addEventListener('click', () => searchDialog.close());

  /* ============================================================
     更新履歴（新規登録・更新のバックナンバー）
     ============================================================ */
  const updatesDialog = $('#updatesDialog');
  const updatesResultsEl = $('#updatesResults');
  const updatesMetaEl = $('#updatesMeta');
  let updatesData = [];
  function updFmtWhen(ms) {
    const d = new Date(Number(ms) || 0);
    if (isNaN(d.getTime())) return '';
    const p = (n) => String(n).padStart(2, '0');
    return `${p(d.getHours())}:${p(d.getMinutes())}`;
  }
  function updFmtDay(ms) {
    const d = new Date(Number(ms) || 0);
    if (isNaN(d.getTime())) return '日付なし';
    const p = (n) => String(n).padStart(2, '0');
    const w = ['日', '月', '火', '水', '木', '金', '土'][d.getDay()];
    return `${d.getFullYear()}/${p(d.getMonth() + 1)}/${p(d.getDate())}（${w}）`;
  }
  // 各項目の「直近の操作」を、新規登録／更新（全文書き換え）／追記（先頭に足す）の
  // 3種類のうち、最も新しい日時のものとして判定する。
  function buildRecentUpdates() {
    const out = [];
    const walk = (nodes, pathTitles, pathIds) => {
      for (const n of nodes) {
        const ua = Number(n.updated_at) || 0, ca = Number(n.created_at) || 0, aa = Number(n.appended_at) || 0;
        let kind = 'new', when = ca, who = n.created_by || n.updated_by || '';
        if (ua > when) { kind = 'update'; when = ua; who = n.updated_by || n.created_by || ''; }
        if (aa > when) { kind = 'append'; when = aa; who = n.appended_by || n.updated_by || n.created_by || ''; }
        out.push({
          id: n.id, title: n.title || '', pathTitles: pathTitles.slice(), idPath: pathIds.concat(n.id),
          when, kind, isNew: kind === 'new', locked: isLocked(n), who,
        });
        if (n.children && n.children.length) walk(n.children, pathTitles.concat(n.title || ''), pathIds.concat(n.id));
      }
    };
    walk(tree, [], []);
    out.sort((a, b) => (b.when || 0) - (a.when || 0));
    return out;
  }
  const UPD_TAG = { new: { cls: 'is-new', label: '新規' }, update: { cls: 'is-upd', label: '更新' }, append: { cls: 'is-app', label: '追記' } };
  function renderUpdates() {
    const list = buildRecentUpdates();
    updatesData = list;
    if (!list.length) {
      updatesMetaEl.textContent = '';
      updatesResultsEl.innerHTML = '<div class="tm-sr-empty">まだ登録・更新の履歴はありません。</div>';
      return;
    }
    updatesMetaEl.textContent = `直近の登録・更新（新しい順・最大80件）`;
    const top = list.slice(0, 80);
    let html = '', lastDay = '';
    top.forEach((r, i) => {
      const day = updFmtDay(r.when);
      if (day !== lastDay) { html += `<div class="tm-upd-day">${day}</div>`; lastDay = day; }
      const pathHtml = '<span class="tm-sr-root">TOP</span>' +
        r.pathTitles.map((t) => `<span class="tm-sr-sep">&#8250;</span><span class="tm-sr-seg">${esc(t)}</span>`).join('');
      const tag = UPD_TAG[r.kind] || UPD_TAG.update;
      html += `<button class="tm-sr-item" data-idx="${i}" type="button">
        <div class="tm-sr-path">${pathHtml}</div>
        <div class="tm-sr-title">${esc(r.title)}${r.locked ? ' &#128274;' : ''} <span class="tm-sr-tag ${tag.cls}">${tag.label}</span></div>
        <div class="tm-sr-snippet">${r.who ? esc(r.who) + '　' : ''}${updFmtWhen(r.when)}</div>
      </button>`;
    });
    updatesResultsEl.innerHTML = html;
  }
  function openUpdates() {
    updatesOpen = true;
    renderUpdates();
    updatesDialog.showModal();
    syncTrap();
  }
  // 直近3日以内に登録・更新があれば履歴ボタンをピンクで強調
  function anyRecentUpdate() {
    const cutoff = Date.now() - 3 * 24 * 3600 * 1000;
    let found = false;
    const walk = (arr) => {
      for (const n of arr) {
        if (found) return;
        const t = Number(n.updated_at) || Number(n.created_at) || 0;
        if (t >= cutoff) { found = true; return; }
        if (n.children && n.children.length) walk(n.children);
      }
    };
    walk(tree);
    return found;
  }
  function refreshUpdatesBadge() {
    const btn = $('#updatesBtn');
    if (btn) btn.classList.toggle('is-fresh', anyRecentUpdate());
  }
  // 直近3日以内の更新の概要（件数と最新1件）
  function recentUpdatesInfo() {
    const cutoff = Date.now() - 3 * 24 * 3600 * 1000;
    const recent = buildRecentUpdates().filter((r) => (r.when || 0) >= cutoff);
    return { count: recent.length, latest: recent[0] || null };
  }
  updatesResultsEl.addEventListener('click', (e) => {
    const el = e.target.closest('.tm-sr-item');
    if (!el) return;
    const r = updatesData[parseInt(el.dataset.idx, 10)];
    if (r) gotoNodePath(r.idPath);
  });
  updatesDialog.addEventListener('close', () => { updatesOpen = false; syncTrap(); });
  $('#updatesBtn').addEventListener('click', openUpdates);
  $('#updatesClose').addEventListener('click', () => updatesDialog.close());

  /* ---------- 使い方（ヘルプ）ダイアログ ---------- */
  const helpDialog = $('#helpDialog');
  function openHelp() {
    if (!helpDialog) return;
    helpOpen = true;
    helpDialog.showModal();
    const body = helpDialog.querySelector('.tm-help-body');
    if (body) body.scrollTop = 0;
    syncTrap();
  }
  if (helpDialog) {
    helpDialog.addEventListener('close', () => { helpOpen = false; syncTrap(); });
    $('#helpClose').addEventListener('click', () => helpDialog.close());
    const footerHelp = $('#footerHelp');
    if (footerHelp) footerHelp.addEventListener('click', openHelp);
  }

  /* ============================================================
     PWA
     ============================================================ */
  if ('serviceWorker' in navigator) {
    // 新しい版をアップロードしたのに端末に反映されない、を防ぐための登録手順。
    //   - updateViaCache:'none' … sw.js 自体をブラウザの古い写しから読ませない
    //   - update() … 開くたびに新しい版が無いか確認しにいく
    //   - controllerchange … 新しい版が有効になった瞬間に、1回だけ自動で読み込み直す
    //     （これが無いと、更新されても「次に開き直すまで古いまま」になる）
    const hadController = !!navigator.serviceWorker.controller;
    let swReloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || swReloaded) return; // 初回登録時は再読み込みしない
      swReloaded = true;
      try { location.reload(); } catch (_) {}
    });
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' })
        .then((reg) => { try { reg.update(); } catch (_) {} })
        .catch(() => {});
    });
  }
  // 実際に読み込まれている manual.js の版番号（?v=…）。
  // 「アップロードしたのに反映されない」を一目で切り分けられるよう、フッターに小さく出す。
  // v1.43 から、アプリ全体で1つの版番号（例：1.43）に統一している
  // （以前は manual.css と manual.js が別々の連番だった）。
  function appVersion() {
    const s = document.querySelector('script[src*="manual.js"]');
    const m = s && (s.getAttribute('src') || '').match(/v=([\d.]+)/);
    return m ? m[1] : '?';
  }
  { const el = $('#appVer'); if (el) el.textContent = 'v' + appVersion(); }
  const DISMISS_KEY = 'treeManual.installDismissed.v1';
  const RENAG_MS = 7 * 24 * 60 * 60 * 1000; // 「あとで」から7日後に再表示
  let deferredPrompt = null;

  const installHint = $('#installHint');   // フッターの手動トリガー
  const installBtn = $('#installBtn');
  const banner = $('#installBanner');
  const installMsg = $('#installMsg');

  const isStandalone = () =>
    window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  // iPadOS 13以降は既定で「デスクトップ用サイトを表示」がONのため、UAに ipad が含まれず
  // Mac として名乗る（platform=MacIntel）。タッチ対応（maxTouchPoints）で見分ける。
  const isIOS = () =>
    (/iphone|ipad|ipod/i.test(navigator.userAgent) && !window.MSStream) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isAndroid = () => /android/i.test(navigator.userAgent);
  // iPadと同じ判定式で「タッチ対応のMac」に該当しない、純粋なMacのSafari（デスクトップ）
  const isMacSafari = () =>
    /Macintosh/.test(navigator.userAgent) && /Safari/.test(navigator.userAgent) &&
    !/Chrome|Chromium|Edg\//.test(navigator.userAgent) && !isIOS();
  const recentlyDismissed = () => {
    const t = Number(localStorage.getItem(DISMISS_KEY) || 0);
    return t && (Date.now() - t) < RENAG_MS;
  };

  const INSTALL_MSGS = {
    ios: 'Safari で <b>共有</b> ボタン → <b>「ホーム画面に追加」</b> を選ぶと、アプリのように使えます。',
    android: 'ブラウザのメニュー（<b>⋮</b>）から <b>「アプリをインストール」</b> または <b>「ホーム画面に追加」</b> を選んでください。',
    macsafari: 'Safari のメニューの <b>「ファイル」</b> → <b>「Dockに追加」</b> を選ぶと、アプリのように使えます。',
    generic: 'ご利用のブラウザでは、自動でのインストール案内ができませんでした。ブラウザのメニューに <b>「インストール」</b> や <b>「ホーム画面に追加」</b> の項目があれば、そちらから追加できます。',
  };
  function showBanner(mode) {
    if (isStandalone() || recentlyDismissed()) return;
    banner.classList.remove('is-manual');
    if (mode !== 'prompt') {
      banner.classList.add('is-manual');
      installMsg.innerHTML = INSTALL_MSGS[mode] || INSTALL_MSGS.generic;
    } else {
      installMsg.textContent = 'ホーム画面に追加すると、アプリのように起動できオフラインでも使えます。';
    }
    banner.hidden = false;
  }
  // ブラウザ側のインストール判定（beforeinstallprompt）に頼らず、常に導線を出す。
  // 押した時点で分かる情報から、最善の案内を出す。
  function installFallbackMode() {
    if (isIOS()) return 'ios';
    if (isAndroid()) return 'android';
    if (isMacSafari()) return 'macsafari';
    return 'generic';
  }
  function hideBanner(remember) {
    banner.hidden = true;
    if (remember) localStorage.setItem(DISMISS_KEY, String(Date.now()));
  }

  async function runInstall() {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    const res = await deferredPrompt.userChoice;
    deferredPrompt = null;
    installHint.hidden = true;
    hideBanner(res && res.outcome === 'dismissed');
  }

  // Android / デスクトップ Chrome 等：インストール可能になったら確認バナー表示
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    installHint.hidden = false;   // フッターにも常設の導線
    showBanner('prompt');
  });

  $('#installNow').addEventListener('click', runInstall);
  installBtn.addEventListener('click', () => {
    if (deferredPrompt) { runInstall(); return; }
    // ブラウザ標準のインストール案内（beforeinstallprompt）が出ないブラウザ・端末でも、
    // 押せば必ず何らかの案内が出るようにする（iPadがデスクトップ表示でiOSと分からない等、
    // 判定できずボタンごと出ないよりは、押した時点の情報で最善の案内を出す方がよい）。
    localStorage.removeItem(DISMISS_KEY);
    showBanner(installFallbackMode());
  });
  $('#installLater').addEventListener('click', () => hideBanner(true));
  $('#installClose').addEventListener('click', () => hideBanner(true));

  window.addEventListener('appinstalled', () => {
    installHint.hidden = true;
    hideBanner(false);
    deferredPrompt = null;
  });

  // フッターの「アプリとしてインストール」は、beforeinstallprompt の可否に関わらず常に出す
  // （出るかどうかはブラウザ・端末・過去の操作履歴に左右され当てにならないため）。
  // 既にアプリとして起動中（インストール済みで開いている）のときだけ隠す。
  if (!isStandalone()) installHint.hidden = false;
  // iOS Safari は beforeinstallprompt 非対応 → 手動で案内バナーを自動表示（従来通り）
  if (isIOS() && !isStandalone()) {
    setTimeout(() => showBanner('ios'), 800);
  }

  /* ============================================================
     アプリ内ログイン（IDごとの閲覧権限）＋ ユーザー管理
     ============================================================ */
  const appLoginEl = $('#appLogin');
  function showAppLogin(msg) {
    if (!appLoginEl) return;
    // Basic認証ゲートが出ているときはそちらを優先
    if (gateReason()) { appLoginEl.hidden = true; return; }
    const g = $('#authGate'); if (g) g.hidden = true; // 接続中ゲートは隠す
    appLoginEl.hidden = false;
    const err = $('#loginError'); if (err) err.textContent = msg || '';
    // 中身を隠す
    document.querySelectorAll('dialog[open]').forEach((d) => { try { d.close(); } catch (_) {} });
    if (chatLog) chatLog.innerHTML = '';
    if (choiceDock) choiceDock.innerHTML = '';
    if (navAddDock) navAddDock.innerHTML = '';
    setTimeout(() => { const el = $('#loginId'); if (el) el.focus(); }, 30);
  }
  function hideAppLogin() { if (appLoginEl) appLoginEl.hidden = true; }
  // セッション（アプリ内ログイン）状態に応じて、編集ボタン・ユーザー管理ボタンの表示を切替
  function updateSessionUI() {
    const isAdmin = !!(session && session.isAdmin);
    if (editModeBtn) editModeBtn.hidden = !isAdmin;       // 編集は管理者のみ
    const ub = $('#usersBtn'); if (ub) ub.hidden = !isAdmin;
    const lo = $('#footerLogout'); if (lo) lo.hidden = !session;
    const cp = $('#footerChangePw'); if (cp) cp.hidden = !(session && session.canChangePw);
    const ft = $('#footerTrips'); if (ft) ft.hidden = !tripAvailable();
    const tnb = $('#tripNavBtn'); if (tnb) tnb.hidden = !tripAvailable(); // 画面上部の交通費精算ボタン（権限がある人だけ）
    // 上部にログイン中の名前を小さく表示
    const sn = $('#sessionName');
    if (sn) {
      if (session && session.name) { sn.textContent = '👤 ' + session.name; sn.hidden = false; }
      else { sn.textContent = ''; sn.hidden = true; }
    }
    // 記入者名の入力欄は、ログイン中はアカウント名で自動入力＆編集不可にする
    const nm = (session && session.name) ? session.name : '';
    const ai = (typeof authorInput !== 'undefined') ? authorInput : $('#authorInput');
    if (ai) { if (session && session.name) { ai.value = nm; ai.readOnly = true; } else { ai.readOnly = false; } }
    const bar = document.querySelector('.tm-author-bar'); if (bar) bar.hidden = !!(session && session.name);
  }
  // 保存済みトークンでセッション確認（me）
  async function checkSession() {
    session = null;
    const tok = userToken();
    if (tok) {
      try {
        const res = await fetch(`${API}?action=me`, { headers: { 'X-User-Token': tok }, cache: 'no-store' });
        if (res.ok) { const d = await res.json(); if (d && d.ok !== false) session = { username: d.username, name: d.name || d.username, isAdmin: !!d.isAdmin, allowed: d.allowed, tripAccess: !!d.tripAccess, onsiteExists: !!d.onsiteExists, canChangePw: !!d.canChangePw }; }
      } catch (_) { session = null; }
    }
    updateSessionUI();
    return session;
  }
  async function doAppLogin(id, pw) {
    const res = await fetch(`${API}?action=login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, pw }), cache: 'no-store',
    });
    let d = null; try { d = await res.json(); } catch (_) {}
    if (!res.ok || !d || d.ok === false) throw new Error((d && d.error) || ('HTTP ' + res.status));
    try { sessionStorage.setItem(USER_TOKEN_KEY, d.token); } catch (_) {}
    session = { username: d.username, name: d.name || d.username, isAdmin: !!d.isAdmin, allowed: d.allowed, tripAccess: !!d.tripAccess, onsiteExists: !!d.onsiteExists, canChangePw: !!d.canChangePw };
    updateSessionUI();
    hideAppLogin();
    try { await reloadFromServer(); } catch (e) {}
    setMode('nav');
    markActive(); // ログイン直後を操作起点にする（ここから半日で自動ログアウト）
  }
  async function appLogout(reason) {
    if (idleTimer) { clearTimeout(idleTimer); idleTimer = null; }
    try { await apiCall('logout'); } catch (_) {}
    adminPw = ''; invAdmin = false;
    try { sessionStorage.removeItem(USER_TOKEN_KEY); } catch (_) {}
    session = null;
    updateSessionUI();
    setMode('nav');
    showAppLogin(reason === 'timeout' ? '一定時間操作がなかったため、ログアウトしました。もう一度ログインしてください。' : '');
  }
  { const f = $('#appLoginForm'); if (f) f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = ($('#loginId').value || '').trim();
    const pw = $('#loginPw').value || '';
    const err = $('#loginError'); if (err) err.textContent = '';
    const btn = f.querySelector('button[type="submit"]'); if (btn) btn.disabled = true;
    try { await doAppLogin(id, pw); $('#loginPw').value = ''; }
    catch (ex) { if (err) err.textContent = ex.message || 'ログインに失敗しました'; }
    finally { if (btn) btn.disabled = false; }
  }); }

  /* ---------- ユーザーとページ権限（管理者ダイアログ） ---------- */
  const usersDialog = $('#usersDialog');
  let usersEditing = null; // 編集中のユーザー名（新規は null）
  function topCategories() { return tree.map((n) => ({ id: n.id, title: n.title })); }
  async function openUsers() {
    if (!usersDialog || !(session && session.isAdmin)) return;
    // 最新のカテゴリ（大項目）を反映するためにツリーを取り直す。
    // これで、たった今追加した大項目もすぐに割り当てのチェック欄に出る。
    if (serverMode()) { try { await reloadFromServer(); } catch (e) {} }
    usersEditing = null;
    resetUserForm();
    await refreshUsersList();
    usersDialog.showModal();
    syncTrap();
  }
  async function refreshUsersList() {
    const listEl = $('#usersList');
    if (!listEl) return;
    listEl.innerHTML = '<div class="tm-sr-empty">読み込み中…</div>';
    try {
      const d = await apiCall('users_list');
      const users = d.users || [];
      if (!users.length) { listEl.innerHTML = '<div class="tm-sr-empty">ユーザーはまだいません。下のフォームから追加してください。</div>'; return; }
      const catName = {}; topCategories().forEach((c) => { catName[c.id] = c.title; });
      listEl.innerHTML = users.map((u) => {
        const pages = u.isAdmin ? '全ページ（管理者）'
          : (u.allowed.length ? u.allowed.map((id) => esc(catName[id] || '（削除済み）')).join('、') : '（許可なし）');
        const nmeta = u.name ? ` <span class="tm-user-realname">（${esc(u.name)}）</span>` : '';
        const abadge = u.isAdmin ? ' <span class="tm-user-adminbadge">管理者</span>' : '';
        return `<div class="tm-user-row">
          <div class="tm-user-info">
            <span class="tm-user-name">${esc(u.username)}${nmeta}${abadge}</span>
            <span class="tm-user-pages">閲覧可: ${pages}</span>
          </div>
          <div class="tm-user-ops">
            <button type="button" class="tm-btn tm-btn-outline tm-btn-sm" data-uedit="${esc(u.username)}">編集</button>
            <button type="button" class="tm-btn tm-btn-danger-outline tm-btn-sm" data-udel="${esc(u.username)}">削除</button>
          </div>
        </div>`;
      }).join('');
    } catch (e) { listEl.innerHTML = `<div class="tm-sr-empty">読み込みに失敗しました：${esc(e.message)}</div>`; }
  }
  function renderAllowedChecks(allowed) {
    const box = $('#uAllowed'); if (!box) return;
    const set = {}; (allowed || []).forEach((id) => { set[id] = true; });
    const cats = topCategories();
    box.innerHTML = cats.length ? cats.map((c) => `<label class="tm-allowed-item">
        <input type="checkbox" value="${esc(c.id)}"${set[c.id] ? ' checked' : ''}> ${esc(c.title)}</label>`).join('')
      : '<span class="tm-sr-empty">大項目がありません。先に大項目を作成してください。</span>';
  }
  function resetUserForm() {
    usersEditing = null;
    const t = $('#userFormTitle'); if (t) t.innerHTML = '&#43; ユーザーを追加';
    const uu = $('#uUsername'); if (uu) { uu.value = ''; uu.disabled = false; }
    const un = $('#uName'); if (un) un.value = '';
    const up = $('#uPassword'); if (up) { up.value = ''; up.placeholder = 'パスワード（必須）'; }
    const ua = $('#uIsAdmin'); if (ua) ua.checked = false;
    const ue = $('#userFormError'); if (ue) ue.textContent = '';
    renderAllowedChecks([]);
  }
  function editUserForm(u) {
    usersEditing = u.username;
    const t = $('#userFormTitle'); if (t) t.textContent = '「' + u.username + '」を編集';
    const uu = $('#uUsername'); if (uu) { uu.value = u.username; uu.disabled = true; }
    const un = $('#uName'); if (un) un.value = u.name || '';
    const up = $('#uPassword'); if (up) { up.value = ''; up.placeholder = '変更する場合のみ入力'; }
    const ua = $('#uIsAdmin'); if (ua) ua.checked = !!u.isAdmin;
    const ue = $('#userFormError'); if (ue) ue.textContent = '';
    renderAllowedChecks(u.allowed || []);
  }
  if (usersDialog) {
    usersDialog.addEventListener('close', () => { syncTrap(); });
    { const c = $('#usersClose'); if (c) c.addEventListener('click', () => usersDialog.close()); }
    { const r = $('#userFormReset'); if (r) r.addEventListener('click', resetUserForm); }
    { const ub = $('#usersBtn'); if (ub) ub.addEventListener('click', openUsers); }
    $('#usersList').addEventListener('click', async (e) => {
      const ed = e.target.closest('[data-uedit]');
      if (ed) {
        try { const d = await apiCall('users_list'); const u = (d.users || []).find((x) => x.username === ed.dataset.uedit); if (u) editUserForm(u); } catch (_) {}
        return;
      }
      const del = e.target.closest('[data-udel]');
      if (del) {
        const name = del.dataset.udel;
        askConfirm(`ユーザー「${name}」を削除します。よろしいですか？`, async () => {
          try { await apiCall('user_delete', { method: 'POST', body: { username: name } }); await refreshUsersList(); if (usersEditing === name) resetUserForm(); }
          catch (ex) { const ue = $('#userFormError'); if (ue) ue.textContent = '削除に失敗：' + ex.message; }
        }, '削除する');
      }
    });
    $('#userForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const ue = $('#userFormError'); if (ue) ue.textContent = '';
      const username = ($('#uUsername').value || '').trim();
      const name = ($('#uName').value || '').trim();
      const pw = $('#uPassword').value || '';
      const isAdmin = $('#uIsAdmin').checked;
      const allowed = [...$('#uAllowed').querySelectorAll('input[type="checkbox"]:checked')].map((c) => c.value);
      const body = { username, name, isAdmin, allowed };
      if (pw) body.pw = pw;
      try {
        await apiCall('user_save', { method: 'POST', body });
        await refreshUsersList();
        resetUserForm();
        syncMsg('ユーザーを保存しました');
      } catch (ex) { if (ue) ue.textContent = ex.message || '保存に失敗しました'; }
    });
  }

  /* ---------- パスワード変更（本人） ---------- */
  const pwDialog = $('#pwDialog');
  function openChangePw() {
    if (!pwDialog || !(session && session.canChangePw)) return;
    const who = $('#pwWho'); if (who) who.textContent = session.name ? `${session.name}（${session.username}）` : session.username;
    ['#pwCurrent', '#pwNew', '#pwNew2'].forEach((s) => { const el = $(s); if (el) el.value = ''; });
    const err = $('#pwError'); if (err) err.textContent = '';
    pwDialog.showModal();
    syncTrap();
    setTimeout(() => { const c = $('#pwCurrent'); if (c) c.focus(); }, 30);
  }
  if (pwDialog) {
    pwDialog.addEventListener('close', () => { syncTrap(); });
    { const b = $('#footerChangePw'); if (b) b.addEventListener('click', openChangePw); }
    { const c = $('#pwCancel'); if (c) c.addEventListener('click', () => pwDialog.close()); }
    { const f = $('#pwForm'); if (f) f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const err = $('#pwError'); if (err) err.textContent = '';
      const cur = $('#pwCurrent').value || '';
      const nw = $('#pwNew').value || '';
      const nw2 = $('#pwNew2').value || '';
      if (nw.length < 4) { if (err) err.textContent = '新しいパスワードは4文字以上にしてください'; return; }
      if (nw !== nw2) { if (err) err.textContent = '新しいパスワード（確認）が一致しません'; return; }
      const btn = f.querySelector('button[type="submit"]'); if (btn) btn.disabled = true;
      try {
        await apiCall('change_password', { method: 'POST', body: { current: cur, new: nw } });
        if (err) { err.textContent = '✓ パスワードを変更しました'; err.classList.add('is-ok'); }
        setTimeout(() => { if (err) err.classList.remove('is-ok'); pwDialog.close(); }, 1200);
      } catch (ex) { if (err) { err.classList.remove('is-ok'); err.textContent = ex.message || '変更に失敗しました'; } }
      finally { if (btn) btn.disabled = false; }
    }); }
  }

  /* ---------- boot ---------- */
  (async () => {
    // 接続が確認できるまではゲートを表示して中身（ローカルの古いデータ）を出さない
    showConnecting();
    setServerStatus();
    await detectServer();
    if (serverMode() && !gateReason()) {
      await checkSession();
      if (session && idleExpired()) {
        // 前回の操作から半日以上たっていれば、復帰時に自動ログアウト
        await appLogout('timeout');
      } else if (session) {
        try { await reloadFromServer(); } catch (e) { /* サーバー接続済みなら再取得のみ */ }
        hideAppLogin();
      } else {
        showAppLogin();
      }
    }
    setMode('nav');
    resetIdleTimer();
  })();
})();
