<?php
/* 登録・変更・削除のツール。保存は必ず api.php を通す（計算・検査・権限は画面と同じ）。
   変更の前後の行を mcp_log に残し、revert_ai_change で戻せるようにする。 */
if (!defined('CBC_MCP')) exit;

/* ---- 変更の記録 ---- */
function w_cols($kind) {
  $c = array(
    'node' => array('nodes', 'id, parent_id, sort_order, title, body, created_by, updated_by, updated_at, created_at, appended_by, appended_at'),
    'content' => array('nodes', 'id, title, body, updated_by, updated_at, appended_by, appended_at'),
    'place' => array('nodes', 'id, parent_id, sort_order'),
    'trip' => array('trips', 'id, username, display_name, trip_date, case_name, mode, origin, destination, one_way_km, round_trip, gas_rate, gas_cost, fare_cost, toll_cost, parking_cost, other_cost, total, cost_details, note, depart_time, arrive_time, created_at, updated_at'),
    'inv' => array('inv_items', 'id, name, model, qty, note, sort_order, created_at, updated_at'),
    'invlog' => array('inv_logs', 'id, item_id, action, qty, balance, person, note, created_at'),
    'setting' => array('app_settings', 'k, v'),
    'user' => array('users', 'username, display_name, is_admin, allowed'), // パスワードのハッシュは記録しない
  );
  return $c[$kind];
}
function w_key($kind) { return $kind === 'setting' ? 'k' : ($kind === 'user' ? 'username' : 'id'); }
/* $spec = array(種類 => IDの配列)。無い行は null */
function w_snap($spec) {
  $o = array();
  foreach ($spec as $kind => $ids) {
    list($t, $cols) = w_cols($kind); $key = w_key($kind); $o[$kind] = array();
    foreach ($ids as $id) { $r = mcp_q("SELECT $cols FROM $t WHERE $key = ?", array($id))->fetch(PDO::FETCH_ASSOC); $o[$kind][$id] = $r ? $r : null; }
  }
  return $o;
}
/* 変更を実行し、前後を記録する。$fn は、新しくできた行があれば array(種類 => ID) を返す */
function w_do($tool, $target, $summary, $spec, $fn) {
  $before = w_snap($spec);
  $new = $fn();
  if (is_array($new)) foreach ($new as $kind => $ids) foreach ($ids as $id) { $spec[$kind][] = $id; $before[$kind][$id] = null; }
  $after = w_snap($spec); Ctx::$tree = null;
  if (mcp_enc($before) === mcp_enc($after)) { mcp_log($tool, 'ok', $target, '変更なし：' . $summary); return array('changed' => false, '_logged' => 1); }
  return array('changed' => true, 'change_id' => mcp_log($tool, 'changed', $target, $summary, $before, $after), '_logged' => 1);
}
function w_ver($given, $now) { if (!hash_equals($now, $given)) mcp_err('読み取ったあとに、ほかの人が変更しています。上書きを防ぐため中止しました。もう一度読み取ってから、やり直してください'); }
function w_cut($s) { return mb_strlen($s) > 20000 ? mb_substr($s, 0, 20000) . '…（以下省略）' : $s; }
function w_ask($msg, $o) { return array('executed' => false, 'message' => $msg . ' まだ実行していません。利用者の了承を得てから、同じ内容に confirm=true を付けて呼び出してください') + $o; }

/* ---- マニュアル ---- */
function n_show($r) { $i = b_inventory($r['body']); return array('title' => $r['title'], 'body_text' => w_cut(b_plain(b_html($r['body']))), 'images' => count($i['images']), 'files' => count($i['files']), 'fields' => $i['fields']); }
function n_open_ver($a) { $r = n_get($a['id'], true); w_ver($a['version'], n_ver($r)); return $r; }
function n_body_arg($a) {
  if (isset($a['body_html']) && isset($a['body_text'])) mcp_err('body_text と body_html は、どちらか一方にしてください');
  if (isset($a['body_html'])) return b_normalize($a['body_html']);
  return isset($a['body_text']) ? b_from_text($a['body_text']) : null;
}
/* 画面の「保存」と同じ api を呼ぶ */
function n_save($tool, $r, $title, $body, $summary, $when = 0) {
  $x = w_do($tool, $r['id'], $summary, array('content' => array($r['id'])), function () use ($r, $title, $body, $when) {
    mcp_api('node_update', array('id' => $r['id'], 'title' => $title, 'body' => $body) + ($when ? array('updated_at' => $when) : array()));
  });
  $n = n_get($r['id']);
  return $x + array('id' => $r['id'], 'before' => n_show($r), 'after' => n_show($n), 'version' => n_ver($n), 'screen_url' => n_url());
}
/* 一部だけを直したあと、ほかの画像・添付・記入欄が減っていないことを確かめてから保存する */
function n_save_dom($tool, $r, $root, $summary, $delta = array()) {
  $new = b_out($root); $a = b_inventory($r['body']); $b = b_inventory($new);
  foreach (array('images', 'files', 'fields') as $k) if (count($b[$k]) !== count($a[$k]) + (isset($delta[$k]) ? $delta[$k] : 0)) mcp_err('本文の画像・添付ファイル・記入欄を正しく残せないため、変更を中止しました。画面で変更してください');
  return n_save($tool, $r, $r['title'], $new, $summary);
}
function n_title($t) { $t = trim($t); if ($t === '') mcp_err('項目名を入力してください'); return $t; }

function t_create_manual_item($a) {
  $p = isset($a['parent_id']) ? $a['parent_id'] : ''; if ($p !== '') n_get($p, true);
  $t = n_title($a['title']); $b = n_body_arg($a); $id = null;
  $x = w_do('create_manual_item', $p, '項目を追加：' . $t, array(), function () use ($p, $t, $b, &$id) {
    $id = mcp_api('node_create', array('parent_id' => $p, 'title' => $t, 'body' => (string)$b))['node']['id']; return array('node' => array($id)); });
  return $x + array('item' => n_full(n_get($id)));
}
function t_update_manual_item($a) {
  $r = n_open_ver($a); $t = isset($a['title']) ? n_title($a['title']) : $r['title']; $nb = n_body_arg($a);
  if ($nb !== null && !empty($a['replacements'])) mcp_err('本文の全体（body_text・body_html）と replacements は、どちらか一方にしてください');
  if ($nb === null && !empty($a['replacements'])) $nb = b_replace((string)$r['body'], array_map(function ($p) { return array($p['find'], $p['replace']); }, $a['replacements']));
  $w = 0;
  if (isset($a['updated_at'])) {
    $d = DateTime::createFromFormat('!Y-m-d H:i', $a['updated_at']);
    if (!$d || $d->format('Y-m-d H:i') !== $a['updated_at']) mcp_err('updated_at は 2026-08-01 09:30 の形にしてください'); $w = $d->getTimestamp() * 1000;
  }
  if (!isset($a['title']) && $nb === null && !$w) mcp_err('変更する内容（title、本文、updated_at のどれか）を指定してください');
  if ($nb !== null) { $lost = b_missing($r['body'], $nb, !empty($a['allow_format_change']));
    if ($lost) mcp_err('この内容で保存すると、今の本文にある ' . implode('、', $lost) . ' が失われるため、変更を中止しました。get_manual_item を html=true で読み、残したまま body_html で指定するか、replacements で一部だけを置き換えてください'); }
  return n_save('update_manual_item', $r, $t, $nb === null ? (string)$r['body'] : $nb, '項目を変更：' . $r['title'], $w);
}
function t_append_manual_note($a) {
  $r = n_get($a['id'], true); $b = n_body_arg($a); if ((string)$b === '') mcp_err('追記する内容を指定してください');
  $x = w_do('append_manual_note', $r['id'], '追記：' . $r['title'], array('content' => array($r['id'])), function () use ($r, $b) { mcp_api('node_append', array('id' => $r['id'], 'body' => $b)); });
  return $x + array('before' => n_show($r), 'item' => n_full(n_get($r['id'])));
}
function n_nth($list, $no, $what) { if (!isset($list[$no - 1])) mcp_err($what . $no . ' はありません（この項目には' . count($list) . '件あります）'); return $list[$no - 1]; }
function t_fill_manual_fields($a) {
  $r = n_open_ver($a); $root = b_dom(b_html($r['body'])); $ffs = b_ffs($root); if (!$a['values']) mcp_err('values を1件以上指定してください');
  foreach ($a['values'] as $v) {
    $ff = n_nth($ffs, $v['no'], '記入欄'); $f = b_field_info($ff); $val = b_field_value($f['kind'], $v['value']);
    if ($f['kind'] === 'time') { if ($val === '') $ff->removeAttribute('data-value'); else $ff->setAttribute('data-value', $val); continue; }
    $in = b_first($ff, function ($e) use ($f) { return b_has($e, $f['kind'] === 'check' ? 'tm-ff-cb' : 'tm-ff-input'); });
    if (!$in) mcp_err('記入欄' . $v['no'] . ' の形を読み取れませんでした。画面で入力してください');
    if ($f['kind'] === 'check') { if ($val) $in->setAttribute('checked', 'checked'); else $in->removeAttribute('checked'); }
    elseif ($in->nodeName === 'textarea') { while ($in->firstChild) $in->removeChild($in->firstChild); $in->appendChild($in->ownerDocument->createTextNode($val)); }
    else $in->setAttribute('value', $val);
  }
  return n_save_dom('fill_manual_fields', $r, $root, '記入欄に入力：' . $r['title']);
}
function t_edit_manual_fields($a) {
  $r = n_open_ver($a); $root = b_dom(b_html($r['body'])); $ffs = b_ffs($root); $kinds = array('チェック' => 'check', '1行' => 'text', '複数行' => 'textarea', '時刻' => 'time');
  $after = isset($a['after_text']) ? $a['after_text'] : ''; $pos = isset($a['position']) && $a['position'] === '先頭' ? 'start' : 'end';
  if ($a['action'] === '追加') {
    if (empty($a['kind']) || !isset($a['label']) || trim($a['label']) === '') mcp_err('追加するときは kind と label を指定してください');
    b_place($root, b_import($root, b_field_html($kinds[$a['kind']], trim($a['label']), $a['kind'] === 'チェック' ? false : '')), $pos, $after, false);
    return n_save_dom('edit_manual_fields', $r, $root, '記入欄を追加：' . $r['title'], array('fields' => 1));
  }
  if (!isset($a['no'])) mcp_err('no（記入欄の番号）を指定してください');
  $ff = n_nth($ffs, $a['no'], '記入欄'); $f = b_field_info($ff);
  if ($a['action'] === '削除') {
    if (empty($a['confirm'])) return w_ask('記入欄を1つ、入力済みの値ごと削除します。', array('item' => $r['title'], 'field' => array('name' => b_field_name($root, $ff, $f, $a['no']), 'value' => $f['value'])));
    $ff->parentNode->removeChild($ff);
    return n_save_dom('edit_manual_fields', $r, $root, '記入欄を削除：' . $r['title'], array('fields' => -1));
  }
  $k = isset($a['kind']) ? $kinds[$a['kind']] : $f['kind']; $l = isset($a['label']) ? trim($a['label']) : $f['label'];
  $txt = array('text', 'textarea');
  if ($k !== $f['kind'] && $f['value'] !== '' && $f['value'] !== false && !(in_array($k, $txt, true) && in_array($f['kind'], $txt, true) && strpos((string)$f['value'], "\n") === false))
    mcp_err('この記入欄には値が入っているため、種類を変えると失われます。先に fill_manual_fields で空にしてください');
  $keep = $k === $f['kind'] || (in_array($k, $txt, true) && in_array($f['kind'], $txt, true));
  $new = b_import($root, b_field_html($k, $l, $keep ? $f['value'] : ($k === 'check' ? false : '')));
  $ff->parentNode->replaceChild($new, $ff);
  if ($after !== '' || isset($a['position'])) { $new->parentNode->removeChild($new); b_place($root, $new, $pos, $after, false); }
  return n_save_dom('edit_manual_fields', $r, $root, '記入欄を変更：' . $r['title']);
}
function n_drop($el) { $n = $el->nextSibling; if ($n && $n->nodeName === 'br') $n->parentNode->removeChild($n); $el->parentNode->removeChild($el); }
function t_update_image($a) {
  $r = n_open_ver($a); $root = b_dom(b_html($r['body'])); $im = n_nth(b_imgs($root), $a['no'], '画像');
  if (!isset($a['name']) && !isset($a['size']) && !isset($a['wrap']) && !isset($a['position']) && !isset($a['after_text'])) mcp_err('変更する内容を指定してください');
  if (isset($a['name'])) { $v = trim($a['name']); $im->setAttribute('alt', $v); if ($v !== '') $im->setAttribute('title', $v); else $im->removeAttribute('title'); }
  $c = array_diff(preg_split('/\s+/', $im->getAttribute('class'), -1, PREG_SPLIT_NO_EMPTY), isset($a['size']) ? array('tm-img-s', 'tm-img-m') : array(), isset($a['wrap']) ? array('tm-img-wrap') : array());
  if (isset($a['size']) && $a['size'] !== '大') $c[] = $a['size'] === '小' ? 'tm-img-s' : 'tm-img-m';
  if (!empty($a['wrap'])) $c[] = 'tm-img-wrap';
  if ($c) $im->setAttribute('class', implode(' ', $c)); else $im->removeAttribute('class');
  if (isset($a['position']) || isset($a['after_text'])) { n_drop($im); b_place($root, $im, isset($a['position']) && $a['position'] === '先頭' ? 'start' : 'end', isset($a['after_text']) ? $a['after_text'] : '', true); }
  return n_save_dom('update_image', $r, $root, '画像を変更：' . $r['title']);
}
function t_delete_file($a) {
  $r = n_open_ver($a); $root = b_dom(b_html($r['body'])); $img = $a['kind'] === '画像';
  $e = n_nth($img ? b_imgs($root) : b_files($root), $a['no'], $a['kind']); $nm = $img ? $e->getAttribute('alt') : trim($e->textContent);
  if (empty($a['confirm'])) return w_ask('本文から' . $a['kind'] . 'を1件外します（サーバー上のファイル本体は残ります）。', array('item' => $r['title'], 'file' => $nm !== '' ? $nm : '（名称なし）'));
  n_drop($e);
  return n_save_dom('delete_file', $r, $root, $a['kind'] . 'を削除：' . $r['title'], array($img ? 'images' : 'files' => -1));
}
function t_delete_manual_item($a) {
  if (!Ctx::$user['is_admin']) mcp_err('項目の削除は管理者だけができます');
  $r = n_open_ver($a); $ids = n_desc($r['id']); $names = array();
  foreach (array_merge(array($r['id']), $ids) as $i) if (!empty(n_get($i)['locked'])) mcp_err('配下にロック中の項目（' . n_get($i)['title'] . '）があり、中身を確認できません。unlock_item で開いてから、もう一度試してください');
  foreach ($ids as $i) $names[] = implode(' ＞ ', array_slice(n_path($i), count(n_path($r['id']))));
  $info = array('item' => array('id' => $r['id'], 'title' => $r['title'], 'path' => n_path($r['id'])), 'descendants' => count($ids), 'descendant_titles' => array_slice($names, 0, 200), 'before' => n_show($r));
  if (empty($a['confirm'])) return w_ask('この項目' . ($ids ? 'と、配下の' . count($ids) . '件' : '') . 'を削除します。', $info);
  if (isset($a['expected_descendants']) ? $a['expected_descendants'] !== count($ids) : count($ids) > 0) mcp_err('配下の件数を expected_descendants で指定してください（今は' . count($ids) . '件です。確認したときから増減していないかを確かめるためです）');
  $all = array_merge(array($r['id']), $ids);
  if (n_has_lock($all)) { // 閲覧パスワードは記録に残せず、1件だけを元に戻せないので、先に全体のバックアップを取る
    $f = bk_make(); mcp_api('node_delete', array('id' => $r['id'])); Ctx::$tree = null;
    mcp_log('delete_manual_item', 'changed', $r['id'], '項目を削除：' . $r['title'] . '（ロックあり。削除前のバックアップ ' . $f . '）');
    return array('changed' => true, 'backup' => $f, 'note' => '閲覧ロックがあった項目のため、revert_ai_change では戻せません。戻すときは、このバックアップを使います', '_logged' => 1) + $info;
  }
  $x = w_do('delete_manual_item', $r['id'], '項目を削除：' . $r['title'] . ($ids ? '（配下' . count($ids) . '件を含む）' : ''), array('node' => $all), function () use ($r) { mcp_api('node_delete', array('id' => $r['id'])); });
  return $x + $info;
}
function n_has_lock($ids) { foreach ($ids as $i) if ((string)mcp_q('SELECT lock_hash FROM nodes WHERE id = ?', array($i))->fetchColumn() !== '') return true; return false; }
function n_names($p) { return array_map(function ($i) { return n_get($i)['title']; }, n_kids($p)); }
function t_reorder_manual_items($a) {
  $p = isset($a['parent_id']) ? $a['parent_id'] : ''; if ($p !== '') n_get($p, true); $cur = n_kids($p); $old = n_names($p); $ids = isset($a['ids']) ? $a['ids'] : array();
  if (isset($a['id'])) { // 1つだけ上か下へ（画面の↑↓と同じ）
    if ($ids || empty($a['direction'])) mcp_err('id と direction を組で指定するか、ids だけを指定してください');
    $r = n_get($a['id']); $p = (string)$r['parent_id']; $cur = n_kids($p); $old = n_names($p);
    // 一般の利用者には見えない隣の大項目と入れ替わることがあるので、兄弟はデータベースから読む
    $sib = array_column(mcp_q('SELECT id FROM nodes WHERE ' . ($p === '' ? "parent_id IS NULL OR parent_id = ''" : 'parent_id = ?'), $p === '' ? array() : array($p))->fetchAll(), 'id');
    $x = w_do('reorder_manual_items', $p, '並べ替え：' . $r['title'], array('place' => $sib), function () use ($a) { mcp_api('node_move', array('id' => $a['id'], 'dir' => $a['direction'] === '上' ? -1 : 1)); });
    return $x + array('before' => $old, 'after' => n_names($p));
  }
  $s1 = $cur; $s2 = $ids; sort($s1); sort($s2);
  if ($s1 !== $s2) mcp_err('ids には、同じ親の下にある' . count($cur) . '件の項目IDを、新しい順番で過不足なく指定してください');
  if ($p === '' && !Ctx::$user['is_admin']) mcp_err('大項目の並び順をまとめて変えられるのは管理者だけです。id と direction で1つずつ動かしてください');
  if (count($ids) > 100) mcp_err('一度に並べ替えられるのは100件までです');
  $x = w_do('reorder_manual_items', $p, '並べ替え（' . count($ids) . '件）', array('place' => $cur), function () use ($ids, $p, $cur) {
    for ($i = count($ids) - 1; $i >= 0; $i--) {
      $next = isset($ids[$i + 1]) ? $ids[$i + 1] : ''; $at = array_search($ids[$i], $cur, true);
      if ((isset($cur[$at + 1]) ? $cur[$at + 1] : '') === $next) continue;
      mcp_api('node_reparent', array('id' => $ids[$i], 'parent_id' => $p, 'before_id' => $next));
      array_splice($cur, $at, 1); array_splice($cur, $next === '' ? count($cur) : array_search($next, $cur, true), 0, array($ids[$i]));
    }
  });
  return $x + array('before' => $old, 'after' => n_names($p));
}
function t_move_manual_item($a) {
  $r = n_get($a['id']); $p = $a['parent_id']; if ($p !== '') n_get($p, true); $b = isset($a['before_id']) ? $a['before_id'] : ''; $from = n_path($r['id']);
  if ($b !== '' && !in_array($b, n_kids($p), true)) mcp_err('before_id は、移動先の下にある項目にしてください');
  $x = w_do('move_manual_item', $r['id'], '移動：' . $r['title'], array('place' => array_values(array_unique(array_merge(n_kids((string)$r['parent_id']), n_kids($p), array($r['id']))))),
    function () use ($r, $p, $b) { mcp_api('node_reparent', array('id' => $r['id'], 'parent_id' => $p, 'before_id' => $b)); });
  return $x + array('before' => $from, 'after' => n_path($r['id']));
}
function t_set_pin($a) {
  if ($a['id'] === '__trip__') trip_need(); else n_get($a['id']);
  $p = pins_all(); $has = in_array($a['id'], $p, true); // 見えない項目のピンも、そのまま残す
  if ($has !== $a['pinned']) $p = $a['pinned'] ? array_merge($p, array($a['id'])) : array_values(array_diff($p, array($a['id'])));
  $x = w_do('set_pin', $a['id'], $a['pinned'] ? 'ピン留め' : 'ピン留めを解除', array('setting' => array('pins')), function () use ($p, $has, $a) { if ($has !== $a['pinned']) mcp_api('pins_set', array('pins' => $p)); });
  return $x + array('before' => array('pinned' => $has), 'after' => array('pinned' => $a['pinned']));
}

/* ---- 交通費。入力の組み立ては画面の tripSave / teSave と同じにし、計算は trip_save に任せる ---- */
function trip_lines($l) { return array_map(function ($x) { return array('amount' => $x['amount'], 'note' => isset($x['note']) ? $x['note'] : ''); }, $l); }
function trip_route($o, $dests, $round) { $s = implode('→', array_filter(array_merge(array($o), $dests), 'strlen')); return $s === '' ? '' : $s . ($round ? ' 往復' : ''); }
function trip_build($a, $old = null) {
  $o = $old ? trip_out($old) : array();
  $mode = isset($a['mode']) ? $a['mode'] : ($old ? $o['mode'] : ''); if ($mode === '') mcp_err('mode（車・電車）を指定してください'); $train = $mode === '電車';
  foreach ($train ? array('one_way_km', 'round_trip', 'rate_yen_per_km', 'tolls', 'parkings') : array('fares', 'fare_round_trip') as $k) if (isset($a[$k])) mcp_err('「' . $k . '」は' . ($train ? '車' : '電車') . 'のときだけ指定できます');
  $sw = $old && $o['mode'] !== $mode; if ($sw && empty($a['destinations'])) mcp_err('移動手段を変えるときは、destinations（' . ($train ? '到着駅' : '目的地') . '）も指定してください');
  $v = function ($k, $ok, $def, $keep = true) use ($a, $old, $o, $sw) { return isset($a[$k]) ? $a[$k] : ($old && !($sw && !$keep) && isset($o[$ok]) ? $o[$ok] : $def); };
  $dests = array_values(array_filter(array_map('trim', $v('destinations', 'destinations', array(), false)), 'strlen'));
  foreach ($dests as $d) if (strpos($d, "\n") !== false) mcp_err('destinations は1件ずつ分けて指定してください');
  $store = trim($v('store', 'store', '')); $origin = trim($v('origin', 'origin', '', false));
  if ($store === '' && !$dests) mcp_err($train ? '店舗名か到着駅を指定してください' : '店舗名か目的地を指定してください');
  foreach (array('depart_time' => '出発時刻', 'arrive_time' => '到着時刻') as $k => $l) if ($v($k, $k, '') === '') mcp_err($l . 'を指定してください' . ($old ? '（時刻が入っていない古い記録は、変更するときに時刻も必要です）' : ''));
  $b = array('trip_date' => $v('date', 'date', ''), 'case_name' => $store, 'mode' => $train ? 'train' : 'car', 'origin' => $origin, 'destination' => implode("\n", $dests),
    'depart_time' => $v('depart_time', 'depart_time', ''), 'arrive_time' => $v('arrive_time', 'arrive_time', ''), 'note' => $v('note', 'note', ''), 'other_items' => trip_lines($v('others', 'others', array())),
    'one_way_km' => 0, 'fare_items' => array(), 'toll_items' => array(), 'parking_items' => array(), 'gas_rate' => $old ? (int)$old['gas_rate'] : 18);
  if (!$train) return array_merge($b, array('round_trip' => $v('round_trip', 'round_trip', false, false) ? 1 : 0, 'one_way_km' => $v('one_way_km', 'one_way_km', 0, false), 'gas_rate' => $v('rate_yen_per_km', 'rate_yen_per_km', $b['gas_rate']),
    'toll_items' => trip_lines($v('tolls', 'tolls', array(), false)), 'parking_items' => trip_lines($v('parkings', 'parkings', array(), false))));
  $was = $old && !$sw && !empty($o['fare_is_round_trip']); $round = $v('fare_round_trip', 'fare_is_round_trip', false, false);
  $f = trip_lines($v('fares', 'fares', array(), false));
  // 画面の「往復」と同じ：1行目の運賃を2倍／片道に戻す。保存済みの金額は、往復ならすでに2倍になっている
  if ($f) {
    $stored = !isset($a['fares']);
    if ($round && !($stored && $was)) $f[0]['amount'] *= 2;
    elseif (!$round && $stored && $was) $f[0]['amount'] = (int)round($f[0]['amount'] / 2);
    $auto = $stored ? trip_route(trim($o['origin']), $o['destinations'], $was) : '';
    if ($f[0]['note'] === '' && !$stored || $stored && !$sw && $f[0]['note'] === $auto) $f[0]['note'] = mb_substr(trip_route($origin, $dests, $round), 0, 100);
  }
  return array_merge($b, array('round_trip' => $round ? 1 : 0, 'fare_items' => $f));
}
function trip_norm($s) { return mb_strtolower(preg_replace('/[\s　]+/u', '', mb_convert_kana((string)$s, 'asKV'))); }
function t_create_transport_expense($a) {
  trip_need(); $force = !empty($a['force']); unset($a['force']); $b = trip_build($a); $id = null;
  if (!$force) {
    $dup = array();
    foreach (mcp_api('trip_list', array('from' => $b['trip_date'], 'to' => $b['trip_date']))['items'] as $r)
      if ($r['username'] === Ctx::$user['username'] && trip_norm($r['case_name']) === trip_norm($b['case_name']) && ($b['case_name'] !== '' || $r['destination'] === $b['destination'])) $dup[] = trip_out($r);
    if ($dup) return array('registered' => false, 'message' => '同じ日付・同じ店舗名の記録がすでにあるため、登録していません。別の記録だと利用者が確認した場合だけ、force=true を付けて呼び出してください', 'existing' => $dup);
  }
  $x = w_do('create_transport_expense', '', '交通費を登録：' . $b['trip_date'] . ' ' . $b['case_name'], array(), function () use ($b, &$id) { $id = mcp_api('trip_save', $b)['id']; return array('trip' => array($id)); });
  return array('registered' => true) + $x + array('record' => trip_out(trip_get($id)));
}
function t_update_transport_expense($a) {
  $r = trip_get($a['id']); w_ver($a['version'], trip_ver($r)); $id = $a['id']; unset($a['id'], $a['version']); if (!$a) mcp_err('変更する項目を指定してください');
  $b = trip_build($a, $r) + array('id' => $id);
  $x = w_do('update_transport_expense', $id, '交通費を変更：' . $b['trip_date'] . ' ' . $b['case_name'], array('trip' => array($id)), function () use ($b) { mcp_api('trip_save', $b); });
  return $x + array('before' => trip_out($r), 'after' => trip_out(trip_get($id)));
}
function t_delete_transport_expense($a) {
  $r = trip_get($a['id']); w_ver($a['version'], trip_ver($r));
  if (empty($a['confirm'])) return w_ask('この交通費1件を削除します。', array('record' => trip_out($r)));
  $x = w_do('delete_transport_expense', $a['id'], '交通費を削除：' . $r['trip_date'] . ' ' . $r['case_name'], array('trip' => array($a['id'])), function () use ($a) { mcp_api('trip_delete', array('id' => $a['id'])); });
  return $x + array('before' => trip_out($r));
}

/* ---- 在庫 ---- */
function inv_logids($id) { return array_column(mcp_q('SELECT id FROM inv_logs WHERE item_id = ?', array($id))->fetchAll(), 'id'); }
function t_create_inventory_item($a) {
  inv_need(); $id = null; if (trim($a['name']) === '') mcp_err('商品名を入力してください');
  $x = w_do('create_inventory_item', '', '在庫商品を追加：' . $a['name'], array(), function () use ($a, &$id) {
    $id = mcp_api('inv_item_create', array('name' => $a['name'], 'model' => isset($a['model']) ? $a['model'] : '', 'qty' => isset($a['quantity']) ? $a['quantity'] : 0, 'note' => isset($a['note']) ? $a['note'] : '', 'author' => Ctx::$user['name']))['id'];
    return array('inv' => array($id), 'invlog' => inv_logids($id)); });
  $r = inv_item($id); return $x + array('item' => array('id' => $id, 'name' => $r['name'], 'model' => $r['model'], 'quantity' => $r['qty'], 'note' => $r['note']));
}
function t_record_inventory_movement($a) {
  $r = inv_item($a['id']); $m = array('持ち出し' => 'out', '返却' => 'return', '使用' => 'use'); $old = inv_logids($r['id']);
  $x = w_do('record_inventory_movement', $r['id'], $a['action'] . ' ' . $a['quantity'] . '個：' . $r['name'], array('inv' => array($r['id'])), function () use ($a, $m, $old) {
    mcp_api('inv_action', array('id' => $a['id'], 'action' => $m[$a['action']], 'qty' => $a['quantity'], 'note' => isset($a['note']) ? $a['note'] : '', 'author' => isset($a['person']) && trim($a['person']) !== '' ? $a['person'] : Ctx::$user['name']));
    return array('invlog' => array_values(array_diff(inv_logids($a['id']), $old))); });
  return $x + array('item' => $r['name'], 'before' => array('quantity' => $r['qty']), 'after' => array('quantity' => inv_item($r['id'])['qty']));
}

/* ---- AIによる変更の一覧と、元に戻す ---- */
function t_list_ai_changes($a) {
  $w = "status IN ('changed', 'revert')"; $p = array(); if (!empty($a['username'])) { $w .= ' AND username = ?'; $p[] = $a['username']; }
  $l = isset($a['limit']) ? $a['limit'] : 50; $o = isset($a['offset']) ? $a['offset'] : 0; $n = (int)mcp_q("SELECT COUNT(*) FROM mcp_log WHERE $w", $p)->fetchColumn(); $out = array();
  foreach (mcp_q("SELECT id, created_at, username, client_name, tool, summary, status, reverted_at FROM mcp_log WHERE $w ORDER BY created_at DESC, id DESC LIMIT " . (int)$l . ' OFFSET ' . (int)$o, $p)->fetchAll() as $r)
    $out[] = array('change_id' => $r['id'], 'at' => mcp_time($r['created_at']), 'by' => $r['username'], 'client' => $r['client_name'], 'tool' => $r['tool'], 'summary' => $r['summary'], 'reverted_at' => mcp_time($r['reverted_at']));
  return array('total' => $n, 'items' => $out, 'next_offset' => $o + $l < $n ? $o + $l : null);
}
/* 記録したときの「変更後」と今の中身が同じかを比べる（数字の文字と数値の違いは無視する） */
function w_same($x, $y) {
  $f = function ($s) { foreach ($s as $k => $rows) foreach ($rows as $i => $r) if ($r) foreach ($r as $c => $v) $s[$k][$i][$c] = $v === null ? null : (is_numeric($v) ? (string)(float)$v : (string)$v); return mcp_enc($s); };
  return $f($x) === $f($y);
}
function t_revert_ai_change($a) {
  $r = mcp_q("SELECT * FROM mcp_log WHERE id = ? AND status IN ('changed', 'revert')", array($a['change_id']))->fetch(); if (!$r) mcp_err('その変更の記録は見つかりません');
  if ((int)$r['reverted_at']) mcp_err('この変更は、すでに元に戻しています');
  if ($r['before_json'] === null) mcp_err('この変更は、1件だけを元に戻すことができません（' . $r['summary'] . '）。バックアップがある場合は restore_backup で戻せます');
  $b = json_decode($r['before_json'], true); $c = json_decode($r['after_json'], true); $spec = array(); foreach ($c as $k => $rows) $spec[$k] = array_map('strval', array_keys($rows));
  if (!w_same(w_snap($spec), $c)) mcp_err('この変更のあとに、同じデータがさらに変更されています。新しい変更を消さないよう、戻すのを中止しました。新しい変更から順に戻すか、画面で直してください');
  foreach (array('node', 'content') as $k) if (isset($c[$k])) foreach ($c[$k] as $id => $row) {
    if ($row && (string)mcp_q('SELECT lock_hash FROM nodes WHERE id = ?', array($id))->fetchColumn() !== '') mcp_err('対象の項目に閲覧ロックがかかっているため、戻せません。画面でロックを外してください');
    if ($row && $b[$k][$id] === null && array_diff(array_column(mcp_q('SELECT id FROM nodes WHERE parent_id = ?', array($id))->fetchAll(), 'id'), array_map('strval', array_keys($c[$k])))) mcp_err('追加した項目の下に、ほかの項目が作られているため、戻せません');
  }
  if (isset($c['user'])) foreach ($c['user'] as $id => $row) if ($row === null) mcp_err('削除した利用者は、パスワードを記録していないため戻せません。create_user で作り直してください');
  foreach (array('node', 'place') as $k) if (isset($b[$k])) foreach ($b[$k] as $row) if ($row && (string)$row['parent_id'] !== '' && !isset($b[$k][$row['parent_id']]) && !mcp_q('SELECT 1 FROM nodes WHERE id = ?', array($row['parent_id']))->fetchColumn()) mcp_err('戻す先の項目がすでに無いため、戻せません');
  if (empty($a['confirm'])) return w_ask('次の変更を元に戻します：' . $r['summary'] . '（' . mcp_time($r['created_at']) . '、' . $r['username'] . '）。', array('change_id' => $r['id']));
  $pdo = mcp_pdo(); $pdo->beginTransaction();
  try {
    if (!mcp_q('UPDATE mcp_log SET reverted_at = ? WHERE id = ? AND reverted_at = 0', array(mcp_now(), $r['id']))->rowCount()) mcp_err('この変更は、すでに元に戻しています');
    foreach ($b as $kind => $rows) { $t = w_cols($kind)[0]; $key = w_key($kind);
      foreach ($rows as $id => $row) { $id = (string)$id;
        if ($row === null) mcp_q("DELETE FROM $t WHERE $key = ?", array($id));
        elseif ($c[$kind][$id] === null) mcp_q("INSERT INTO $t (" . implode(', ', array_keys($row)) . ') VALUES (' . implode(',', array_fill(0, count($row), '?')) . ')', array_values($row));
        else mcp_q("UPDATE $t SET " . implode(', ', array_map(function ($x) { return $x . ' = ?'; }, array_keys($row))) . " WHERE $key = ?", array_merge(array_values($row), array($id)));
        if ($kind === 'node' || $kind === 'content') { try { mcp_q('DELETE FROM node_vectors WHERE node_id = ?', array($id)); } catch (PDOException $e) {} }
      } }
    if (isset($b['user']) && !u_admins()) mcp_err('管理者が1人もいなくなるため、戻せません');
    $new = mcp_log('revert_ai_change', 'revert', $r['target'], '元に戻した：' . $r['summary'], $c, $b);
    $pdo->commit();
  } catch (Throwable $e) { $pdo->rollBack(); throw $e; }
  Ctx::$tree = null;
  return array('reverted' => true, 'summary' => $r['summary'], 'change_id' => $new, '_logged' => 1);
}

function tools_write() {
  $id = p_s('項目ID', 40); $ver = p_s('get で受け取った version（ほかの人の変更を上書きしないため）', 40); $cf = p_b('利用者の了承を得たあとにだけ true にする');
  $txt = p_s('本文（ただの文章。改行はそのまま反映）', 200000); $html = p_s('本文（HTML。画面で使える飾りだけが残る）', 400000);
  $pos = array('position' => p_e('置く場所', array('先頭', '末尾')), 'after_text' => p_s('この文のすぐあとに置く（本文の中で1か所に決まる文）'));
  $line = function ($d, $n = '金額（円）') { return array('type' => 'array', 'description' => $d, 'maxItems' => 20, 'items' => array('type' => 'object', 'properties' => array('amount' => p_i($n, 0, 10000000), 'note' => p_s('メモ', 100)), 'required' => array('amount'), 'additionalProperties' => false)); };
  $time = function ($d) { return p_s($d . '（09:30 の形）', 5); };
  $trip = array('date' => p_d('日付'), 'depart_time' => $time('出発時刻'), 'arrive_time' => $time('到着時刻'), 'mode' => p_e('移動手段', array('車', '電車')), 'store' => p_s('店舗名', 255), 'origin' => p_s('出発地点（車）または出発駅（電車）', 255),
    'destinations' => array('type' => 'array', 'description' => '目的地（車）または到着駅（電車）。回る順番に最大5件', 'items' => p_s('住所・駅名', 190), 'maxItems' => 5),
    'one_way_km' => array('type' => 'number', 'description' => '車：片道の距離（km）', 'minimum' => 0, 'maximum' => 10000), 'round_trip' => p_b('車：往復なら true（距離を2倍で計算）'), 'rate_yen_per_km' => p_i('車：1kmあたりの単価（円。登録時の既定は18）', 0, 10000),
    'tolls' => $line('車：高速代（円）'), 'parkings' => $line('車：駐車場代（円）'), 'fares' => $line('電車：運賃（円）。1件目は片道の金額を入れる', '金額（円）'), 'fare_round_trip' => p_b('電車：往復なら true（1件目の運賃を2倍にする）'), 'others' => $line('その他費用（円）'), 'note' => p_s('メモ', 500));
  $T = function ($n, $t, $d, $p, $r = array(), $x = array()) { return array('name' => $n, 'title' => $t, 'desc' => $d, 'props' => $p, 'required' => $r, 'scope' => 'write', 'fn' => 't_' . $n) + $x; };
  $add = array('adds' => 1); $adm = array('scope' => 'admin', 'admin' => 1);
  $val = array('type' => array('string', 'boolean'), 'description' => '入力する値。チェック欄は true/false、時刻は 09:30 の形、そのほかは文字', 'maxLength' => 5000);
  return array(
    $T('create_manual_item', 'マニュアルに項目を追加', '大項目・中項目・小項目を1件追加します。大項目の追加は管理者だけができます。', array('parent_id' => p_s('追加先の項目ID（省略すると大項目）', 40), 'title' => p_s('項目名', 255), 'body_text' => $txt, 'body_html' => $html), array('title'), $add),
    $T('update_manual_item', 'マニュアルの項目を変更', '項目名・本文・更新日時を変更します。文の一部を直すときは replacements を使ってください。今ある画像・添付ファイル・記入欄・文字の飾りが失われる変更は、エラーになります。',
      array('id' => $id, 'version' => $ver, 'title' => p_s('新しい項目名', 255), 'replacements' => array('type' => 'array', 'description' => '文の一部の置き換え', 'maxItems' => 50, 'items' => array('type' => 'object', 'properties' => array('find' => p_s('今ある文（1か所に決まるもの）', 5000), 'replace' => p_s('置き換えたあとの文', 20000)), 'required' => array('find', 'replace'), 'additionalProperties' => false)),
        'body_text' => $txt, 'body_html' => $html, 'allow_format_change' => p_b('文字の飾り（太字・色など）を外すことを、利用者が望んでいるときだけ true'), 'updated_at' => p_s('履歴の並び順を調整するための更新日時（2026-08-01 09:30 の形。省略すると今）', 16)), array('id', 'version')),
    $T('append_manual_note', 'マニュアルに追記', '今の本文を残したまま、先頭に追記します。日付と記入者は自動で付きます。', array('id' => $id, 'body_text' => $txt, 'body_html' => $html), array('id'), $add),
    $T('fill_manual_fields', '記入欄に入力', '本文の中の記入欄に値を入れて保存します。番号は get_manual_item の fields の no です。', array('id' => $id, 'version' => $ver, 'values' => array('type' => 'array', 'description' => '入力する欄と値', 'maxItems' => 200, 'items' => array('type' => 'object', 'properties' => array('no' => p_i('記入欄の番号', 1, 10000), 'value' => $val), 'required' => array('no', 'value'), 'additionalProperties' => false))), array('id', 'version', 'values')),
    $T('edit_manual_fields', '記入欄の追加・変更・削除', '本文に記入欄を追加、変更、または削除します。', array('id' => $id, 'version' => $ver, 'action' => p_e('操作', array('追加', '変更', '削除')), 'no' => p_i('記入欄の番号（変更・削除のとき）', 1, 10000), 'kind' => p_e('種類', array('チェック', '1行', '複数行', '時刻')), 'label' => p_s('項目名', 200)) + $pos + array('confirm' => $cf), array('id', 'version', 'action')),
    $T('update_image', '画像の見せ方を変更', '本文の中の画像の名称・大きさ・文章の回り込み・位置を変更します。', array('id' => $id, 'version' => $ver, 'no' => p_i('画像の番号', 1, 10000), 'name' => p_s('名称（空にすると消える）', 120), 'size' => p_e('大きさ', array('小', '中', '大')), 'wrap' => p_b('文章を横に回り込ませる')) + $pos, array('id', 'version', 'no')),
    $T('delete_file', '画像・添付を外す', '本文から画像または添付ファイルを1件外します。', array('id' => $id, 'version' => $ver, 'kind' => p_e('種類', array('画像', '添付ファイル')), 'no' => p_i('番号', 1, 10000), 'confirm' => $cf), array('id', 'version', 'kind', 'no')),
    $T('delete_manual_item', 'マニュアルの項目を削除', '項目を、配下の項目もまとめて削除します。管理者だけができます。', array('id' => $id, 'version' => $ver, 'confirm' => $cf, 'expected_descendants' => p_i('確認したときの、配下の件数（配下があるときは必須）')), array('id', 'version'), array('admin' => 1)),
    $T('reorder_manual_items', '並べ替え', '同じ親の下の並び順を変えます。1つだけ動かすときは id と direction、まとめて変えるときは parent_id と ids を使います。', array('parent_id' => p_s('親の項目ID（大項目の並べ替えは省略）', 40), 'ids' => array('type' => 'array', 'description' => '新しい順番に並べた、すべての項目ID', 'items' => p_s('項目ID', 40), 'maxItems' => 100), 'id' => p_s('動かす項目ID', 40), 'direction' => p_e('動かす向き', array('上', '下')))),
    $T('move_manual_item', '別の項目の下へ移動', '項目を、配下ごと別の項目の下へ移動します。別の大項目へ移すと、見られる人が変わることがあります。', array('id' => $id, 'parent_id' => p_s('移動先の項目ID（空文字にすると大項目になる。管理者だけ）', 40), 'before_id' => p_s('この項目の前に置く（省略すると末尾）', 40)), array('id', 'parent_id')),
    $T('set_pin', 'ピン留め・解除', 'TOP画面のピン留めを付け外しします。全員の画面に反映されます。', array('id' => p_s('項目ID（交通費精算は __trip__）', 40), 'pinned' => p_b('付けるなら true、外すなら false')), array('id', 'pinned')),
    $T('create_transport_expense', '交通費を登録', '自分の交通費を1件登録します。ガソリン代と合計はシステムが計算します。金額は円です。店舗名か目的地のどちらかが必要です。', $trip + array('force' => p_b('同じ日付・同じ店舗名の記録とは別だと、利用者が確認したときだけ true')), array('date', 'depart_time', 'arrive_time', 'mode'), $add),
    $T('update_transport_expense', '交通費を変更', '渡した項目だけを変更します。合計は計算し直されます。tolls・parkings・fares・others は、渡すと中身がすべて入れ替わります。', array('id' => p_s('交通費の記録ID', 40), 'version' => $ver) + $trip, array('id', 'version')),
    $T('delete_transport_expense', '交通費を削除', '交通費を1件削除します。', array('id' => p_s('交通費の記録ID', 40), 'version' => $ver, 'confirm' => $cf), array('id', 'version')),
    $T('create_inventory_item', '在庫の商品を追加', '在庫に商品を1件追加します。', array('name' => p_s('商品名', 255), 'model' => p_s('型番', 255), 'quantity' => p_i('初期個数'), 'note' => p_s('メモ', 255)), array('name'), $add),
    $T('record_inventory_movement', '在庫の持ち出し・返却・使用', '持ち出し・返却・使用を記録し、現在の個数を変えます。日時は記録した時刻になります（指定はできません）。', array('id' => p_s('商品ID', 40), 'action' => p_e('操作', array('持ち出し', '返却', '使用')), 'quantity' => p_i('個数', 1), 'person' => p_s('実施者（省略すると自分）', 120), 'note' => p_s('メモ', 255)), array('id', 'action', 'quantity'), $add),
    $T('list_ai_changes', 'AIからの変更の一覧', 'AIから行った変更の記録を、新しい順に返します。管理者だけが使えます。', array('username' => p_s('利用者のID', 64)) + p_page(), array(), $adm + array('ro' => 1)),
    $T('revert_ai_change', 'AIからの変更を元に戻す', 'AIから行った変更を1件、元に戻します。あとから別の変更がされている場合は戻しません。管理者だけが使えます。', array('change_id' => p_s('list_ai_changes の change_id', 40), 'confirm' => $cf), array('change_id'), $adm),
  );
}
