<?php
/* 第3段階：一時リンクで行う操作と、利用者・設定の管理。
   ツールは「何をするか」を mcp_actions に保存してリンクを返すだけ。実行は、利用者がリンク先のページで行う。 */
if (!defined('CBC_MCP')) exit;

/* ---- バックアップ ---- */
function bk_dir() { return rtrim(BACKUP_DIR, '/'); }
function bk_is_own($n) { return (bool)preg_match('/^mcp-before-\d{8}-\d{6}-[0-9a-f]{6}\.json$/D', $n); }
function bk_is_auto($n) { return (bool)preg_match('/^backup-\d{4}-\d{2}-\d{2}\.json$/D', $n); }
/* 置き換え・復元・初期化の前に、今のデータ全部を書き出す（中身は画面の完全バックアップと同じ処理）。
   その日の自動バックアップを上書きしないよう、別の名前にする。書けなければ、先へ進まない。 */
function bk_make() {
  if (!is_dir(bk_dir())) @mkdir(bk_dir(), 0775, true);
  // 直接開けないようにする設定が無いときは置く（パスワードのハッシュなどを含むため）
  if (!is_file(bk_dir() . '/.htaccess')) @copy(__DIR__ . '/.htaccess', bk_dir() . '/.htaccess');
  $n = 'mcp-before-' . date('Ymd-His') . '-' . bin2hex(random_bytes(3)) . '.json';
  $j = json_encode(cbc_build_backup_array(mcp_pdo()), JSON_UNESCAPED_UNICODE);
  if ($j === false || @file_put_contents(bk_dir() . '/' . $n, $j, LOCK_EX) !== strlen($j)) { @unlink(bk_dir() . '/' . $n); mcp_err('実行前のバックアップを作れなかったため、中止しました。backups フォルダの書き込みと空き容量を確認してください'); }
  return $n;
}
function bk_own() {
  $o = array(); if (is_dir(bk_dir())) foreach (scandir(bk_dir(), SCANDIR_SORT_DESCENDING) as $f) if (bk_is_own($f))
    $o[] = array('name' => $f, 'date' => date('Y-m-d', filemtime(bk_dir() . '/' . $f)), 'size_bytes' => (int)filesize(bk_dir() . '/' . $f), 'created_at' => date('Y-m-d H:i', filemtime(bk_dir() . '/' . $f)));
  return $o;
}
function bk_check($n) { if (!(bk_is_own($n) || bk_is_auto($n)) || !is_file(bk_dir() . '/' . $n)) mcp_err('そのバックアップはありません。list_backups の name を指定してください'); return $n; }
function bk_load($n) {
  bk_check($n); if (bk_is_auto($n)) return mcp_api('backup_get', array('name' => $n))['backup'];
  $d = json_decode((string)file_get_contents(bk_dir() . '/' . $n), true); if (!is_array($d)) mcp_err('バックアップを読み込めませんでした'); return $d;
}

/* ---- 利用者 ---- */
function u_ver($u) { return substr(sha1(mcp_enc(array($u['username'], (string)$u['name'], !empty($u['isAdmin']), array_values($u['allowed'])))), 0, 16); }
function u_get($id) { foreach (mcp_api('users_list')['users'] as $u) if ($u['username'] === $id) return $u; mcp_err('利用者「' . $id . '」は登録されていません'); }
function u_admins() { return (int)mcp_q("SELECT COUNT(*) FROM users WHERE is_admin = 1 AND pass_hash IS NOT NULL AND pass_hash <> ''")->fetchColumn(); }
function u_exists($id) { return (bool)mcp_q('SELECT 1 FROM users WHERE username = ?', array($id))->fetchColumn(); }
function u_cats($ids) { foreach ($ids as $i) { if ((string)n_get($i)['parent_id'] !== '') mcp_err('categories には大項目のIDを指定してください（' . n_get($i)['title'] . ' は大項目ではありません）'); } return array_values(array_unique($ids)); }
function u_show($u) { return array('id' => $u['username'], 'name' => $u['name'], 'is_admin' => !empty($u['isAdmin']), 'categories' => !empty($u['isAdmin']) ? 'すべて' : cat_names($u['allowed'])); }
function t_update_user($a) {
  $u = u_get($a['id']); w_ver($a['version'], u_ver($u)); $n = $u;
  if (isset($a['name'])) $n['name'] = trim($a['name']);
  if (isset($a['is_admin'])) $n['isAdmin'] = $a['is_admin'];
  if (isset($a['categories'])) $n['allowed'] = u_cats($a['categories']);
  if (u_ver($n) === u_ver($u)) mcp_err('変更する内容がありません');
  if ($u['isAdmin'] && !$n['isAdmin'] && u_admins() <= 1) mcp_err('最後の管理者なので、管理者から外せません');
  $info = array('before' => u_show($u), 'after' => u_show($n));
  if (($u['isAdmin'] !== $n['isAdmin'] || $u['allowed'] !== $n['allowed']) && empty($a['confirm'])) return w_ask('利用者の権限を変更します。' . ($u['username'] === Ctx::$user['username'] ? 'これは、今ログインしている自分自身です。' : ''), $info);
  $x = w_do('update_user', $u['username'], '利用者を変更：' . $u['username'], array('user' => array($u['username'])), function () use ($n) { mcp_api('user_save', array('username' => $n['username'], 'name' => (string)$n['name'], 'isAdmin' => $n['isAdmin'], 'allowed' => $n['allowed'])); });
  return $x + $info;
}
function t_delete_user($a) {
  $u = u_get($a['id']); w_ver($a['version'], u_ver($u));
  if ($u['isAdmin'] && u_admins() <= 1) mcp_err('最後の管理者なので、削除できません');
  if (empty($a['confirm'])) return w_ask('この利用者を削除します。交通費などの記録は残ります。パスワードは記録しないため、元に戻すには作り直しが必要です。', array('user' => u_show($u)));
  return w_do('delete_user', $u['username'], '利用者を削除：' . $u['username'], array('user' => array($u['username'])), function () use ($u) { mcp_api('user_delete', array('username' => $u['username'])); }) + array('before' => u_show($u));
}

/* ---- 設定 ---- */
function s_do($tool, $keys, $msg, $fn) { Ctx::$cfg = null; $x = w_do($tool, '', $msg, array('setting' => $keys), $fn); Ctx::$cfg = null; return $x; }
function t_set_display_option($a) {
  $m = array('AI機能' => array('ai_set_enabled', 'ai_enabled', 'aiOn'), '在庫管理' => array('inv_set_enabled', 'inv_enabled', 'invOn'), '交通費精算' => array('trip_set_enabled', 'trip_enabled', 'tripOn'), 'ロゴ' => array('logo_set_enabled', 'logo_enabled', 'logoOn'));
  $k = $m[$a['option']]; $old = mcp_cfg()[$k[2]];
  return s_do('set_display_option', array($k[1]), $a['option'] . 'の表示を' . ($a['on'] ? 'ON' : 'OFF'), function () use ($k, $a) { mcp_api($k[0], array('on' => $a['on'] ? 1 : 0)); }) + array('before' => array('on' => $old), 'after' => array('on' => mcp_cfg()[$k[2]]));
}
function t_set_trip_tile_position($a) {
  $old = mcp_cfg()['tripPos'];
  return s_do('set_trip_tile_position', array('trip_pos'), '交通費タイルの位置', function () use ($a) { mcp_api('trip_set_pos', array('pos' => $a['position'] - 1)); }) + array('before' => array('position' => min($old, count(n_kids(''))) + 1), 'after' => array('position' => min($a['position'] - 1, count(n_kids(''))) + 1));
}
function t_set_backup_mode($a) {
  $l = function () { return mcp_cfg()['backupMode'] === 'cron' ? 'サーバーのcron' : 'アプリを開いたとき'; }; $old = $l();
  return s_do('set_backup_mode', array('backup_mode'), '自動バックアップの方法：' . $a['mode'], function () use ($a) { mcp_api('backup_set_mode', array('mode' => $a['mode'] === 'サーバーのcron' ? 'cron' : 'access')); }) + array('before' => $old, 'after' => $l());
}
function t_delete_backup($a) {
  $n = bk_check($a['name']); if (empty($a['confirm'])) return w_ask('このバックアップを削除します。元に戻せません。', array('name' => $n, 'size_bytes' => (int)filesize(bk_dir() . '/' . $n)));
  if (bk_is_auto($n)) mcp_api('backup_delete', array('name' => $n)); else @unlink(bk_dir() . '/' . $n);
  clearstatcache(); if (is_file(bk_dir() . '/' . $n)) mcp_err('削除できませんでした。backups フォルダの権限を確認してください');
  mcp_log('delete_backup', 'changed', '', 'バックアップを削除：' . $n); return array('deleted' => $n, '_logged' => 1);
}
function t_rebuild_ai_index() {
  if (empty(mcp_cfg()['hasGemini'])) mcp_err('AIのAPIキーが設定されていないため、索引は作れません');
  $t = time(); $done = 0; do { $r = mcp_api('ai_index_build', array('limit' => 25)); $done += $r['done']; } while ($r['remaining'] > 0 && $r['done'] > 0 && time() - $t < 100);
  mcp_log('rebuild_ai_index', 'ok', '', '索引を作成：' . $done . '件'); return array('indexed_now' => $done, 'remaining' => $r['remaining'], 'total' => $r['total'], 'note' => $r['remaining'] ? '続きがあります。もう一度呼び出してください' : '完了しました', '_logged' => 1);
}

/* ---- 一時リンク ---- */
function act_kinds() { // 種類 => (見出し, ボタン, 管理者だけか, 入力欄)
  return array(
    'get_file_link' => array('画像・添付ファイルを開く', 'ファイルの一覧を表示する', 0, array()),
    'export_manual' => array('マニュアルをExcelで出力', 'ダウンロードする', 1, array()),
    'download_import_template' => array('Excel登録用のひな型', 'ダウンロードする', 1, array()),
    'import_manual' => array('Excelの取り込み', '取り込む', 1, array('xlsx')),
    'upload_file' => array('画像・ファイルの追加', '追加する', 0, array('file')),
    'set_view_lock' => array('閲覧ロックの設定', '実行する', 0, array('newpw')),
    'unlock_item' => array('ロック中の項目を開く', '開く', 0, array('lockpw')),
    'export_transport' => array('交通費をExcelで出力', 'ダウンロードする', 0, array()),
    'update_inventory_item' => array('在庫商品の編集', '変更する', 0, array('adminpw')),
    'delete_inventory_item' => array('在庫商品の削除', '削除する', 0, array('adminpw')),
    'correct_inventory_count' => array('在庫数の修正', '修正する', 0, array('adminpw')),
    'correct_inventory_history' => array('在庫履歴の訂正・削除', '実行する', 0, array('adminpw')),
    'initialize_data' => array('マニュアルの初期化', '初期化する', 1, array('adminpw')),
    'create_user' => array('利用者の追加', '追加する', 1, array('newpw')),
    'reset_user_password' => array('利用者のパスワード変更', '変更する', 1, array('newpw')),
    'download_backup' => array('バックアップのダウンロード', 'ダウンロードする', 1, array()),
    'restore_backup' => array('バックアップからの復元', '復元する', 1, array()),
    'change_logo' => array('ロゴ画像の入れ替え', '入れ替える', 1, array('image')),
    'change_my_password' => array('自分のパスワード変更', '変更する', 0, array('curpw', 'newpw')),
  );
}
/* $show = 利用者に見せる内容（項目 => 値）。$p = 実行に使う値。どちらにもパスワードは入れない */
function act_new($kind, $p, $show) {
  mcp_q('DELETE FROM mcp_actions WHERE created_at < ?', array(mcp_now() - 30 * 86400000));
  $id = 'A' . bin2hex(random_bytes(9)); $tok = mcp_rand(); $now = mcp_now();
  mcp_q('INSERT INTO mcp_actions (id, token_hash, username, family, client_name, kind, params, status, created_at, expires_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
    array($id, mcp_hash($tok), Ctx::$user['username'], Ctx::$family, Ctx::$client, $kind, mcp_enc(array('p' => $p, 'show' => $show)), 'pending', $now, $now + 600000));
  mcp_log($kind, 'link', isset($p['id']) ? $p['id'] : '', act_kinds()[$kind][0] . 'のリンクを発行');
  return array('executed' => false, 'url' => MCP_RESOURCE . '/action?t=' . $tok, 'action_id' => $id, 'content' => $show ? $show : new stdClass(), 'expires_at' => mcp_time($now + 600000),
    'message' => 'まだ実行していません。このリンクを利用者に渡してください。利用者が自分のIDでログインし、内容を確かめて実行します（10分以内、1回だけ）。パスワードは、チャットではなくリンク先で入力してもらってください。終わったら get_action_status で結果を確認できます', '_logged' => 1);
}
function act_name($id) { return implode(' ＞ ', n_path($id)); }
function t_get_action_status($a) {
  $r = mcp_q('SELECT * FROM mcp_actions WHERE id = ? AND username = ?', array($a['action_id'], Ctx::$user['username']))->fetch(); if (!$r) mcp_err('その操作は見つかりません');
  $m = array('pending' => '待っています（まだ実行されていません）', 'running' => '実行中です（長く続く場合は途中で止まった可能性があります。画面で確認してください）', 'done' => '完了しました', 'failed' => '失敗しました');
  $s = $r['status'] === 'pending' && (int)$r['expires_at'] < mcp_now() ? '期限切れです（実行されていません）' : $m[$r['status']];
  return array('action' => act_kinds()[$r['kind']][0], 'status' => $s, 'result' => $r['result'], 'failed_attempts' => (int)$r['attempts'], 'expires_at' => mcp_time($r['expires_at']));
}

/* リンクを作るツール */
function t_get_file_link($a) { $r = n_get($a['id'], true); $i = b_inventory($r['body']); if (!$i['images'] && !$i['files']) mcp_err('この項目に画像・添付ファイルはありません'); return act_new('get_file_link', array('id' => $a['id']), array('項目' => act_name($a['id']), '画像' => count($i['images']) . '件', '添付ファイル' => count($i['files']) . '件')); }
function t_export_manual() { return act_new('export_manual', array(), array('対象' => 'マニュアル全体（ロック中の項目は本文を含みません）')); }
function t_download_import_template() { return act_new('download_import_template', array(), array()); }
function t_import_manual($a) { $rep = $a['mode'] === '置き換え'; return act_new('import_manual', array('mode' => $a['mode']), array('取り込み方' => $rep ? '置き換え（今のマニュアルをすべて消して入れ替えます）' : '追加登録（今の内容に加えます）') + ($rep ? array('今ある項目' => act_count() . '件', '実行前' => '自動でバックアップを取ります', '注意' => '閲覧ロックと、利用者ごとの「見られる大項目」の設定は引き継がれません') : array())); }
function act_count() { return (int)mcp_q('SELECT COUNT(*) FROM nodes')->fetchColumn(); }
function t_upload_file($a) { $r = n_get($a['id'], true); return act_new('upload_file', $a, array('追加先' => act_name($a['id']), '位置' => isset($a['after_text']) ? '「' . $a['after_text'] . '」のあと' : (isset($a['position']) ? $a['position'] : '末尾'))); }
function t_set_view_lock($a) {
  $r = n_get($a['id'], true); $has = n_has_lock(array($a['id']));
  if ($a['action'] === '設定' && $has) mcp_err('すでに閲覧ロックがかかっています。変更か解除を指定してください'); if ($a['action'] !== '設定' && !$has) mcp_err('閲覧ロックはかかっていません');
  return act_new('set_view_lock', $a, array('項目' => act_name($a['id']), '操作' => '閲覧ロックの' . $a['action'], '影響' => '配下の' . count(n_desc($a['id'])) . '件にも適用されます'));
}
function t_unlock_item($a) { $r = n_get($a['id']); if (empty($r['locked'])) mcp_err('この項目はロックされていないか、すでに開いています'); return act_new('unlock_item', $a, array('項目' => act_name($a['id']), '開く範囲' => '接続元「' . Ctx::$client . '」から、30分だけ見られるようにします')); }
function t_export_transport($a) { $l = trip_query($a); if (!$l) mcp_err('出力する記録がありません'); return act_new('export_transport', $a, array('件数' => count($l) . '件', '合計' => number_format(array_sum(array_column($l, 'total'))) . '円')); }
function t_update_inventory_item($a) { $r = inv_item($a['id']); $n = array(); foreach (array('name' => '商品名', 'model' => '型番', 'note' => 'メモ') as $k => $l) { if (!isset($a[$k])) $a[$k] = (string)$r[$k]; elseif ((string)$a[$k] !== (string)$r[$k]) $n[$l] = $r[$k] . ' → ' . $a[$k]; } if (trim($a['name']) === '') mcp_err('商品名を入力してください'); if (!$n) mcp_err('変更する内容がありません'); return act_new('update_inventory_item', $a, array('商品' => $r['name']) + $n); }
function t_delete_inventory_item($a) { $r = inv_item($a['id']); return act_new('delete_inventory_item', $a, array('商品' => $r['name'] . ' ' . $r['model'], '現在の個数' => (string)$r['qty'], '一緒に消える履歴' => count(inv_logids($a['id'])) . '件')); }
function t_correct_inventory_count($a) { $r = inv_item($a['id']); return act_new('correct_inventory_count', $a + array('was' => $r['qty']), array('商品' => $r['name'] . ' ' . $r['model'], '現在の個数' => $r['qty'] . ' → ' . $a['quantity']) + (isset($a['note']) ? array('メモ' => $a['note']) : array())); }
function inv_log_get($id) { inv_need(); foreach (mcp_api('inv_history')['logs'] as $l) if ($l['id'] === $id) return $l; mcp_err('その履歴は見つかりません。get_inventory_history の log_id を指定してください'); }
function inv_log_mark($l) { return sha1(mcp_enc(array($l['qty'], $l['person'], $l['note'], $l['created_at']))); }
function t_correct_inventory_history($a) {
  $l = inv_log_get($a['log_id']); $it = inv_item($l['item_id']); $p = array('log_id' => $l['id'], 'item_id' => $l['item_id'], 'mark' => inv_log_mark($l), 'action' => $a['action']);
  $show = array('商品' => $it['name'], '履歴' => mcp_time($l['created_at']) . ' ' . inv_label($l['action']) . ' ' . $l['qty'] . '個 ' . $l['person'], '操作' => $a['action'], '影響' => '残数と現在の個数が計算し直されます');
  if ($a['action'] === '訂正') {
    $f = array(); if (isset($a['quantity'])) { if ($a['quantity'] < 0 && $l['action'] !== 'adjust') mcp_err('個数は0以上にしてください'); $f['qty'] = $a['quantity']; $show['個数'] = $l['qty'] . ' → ' . $a['quantity']; }
    if (isset($a['person'])) { $f['person'] = $a['person']; $show['実施者'] = $l['person'] . ' → ' . $a['person']; } if (isset($a['note'])) { $f['note'] = $a['note']; $show['メモ'] = $l['note'] . ' → ' . $a['note']; }
    if (isset($a['at'])) { $d = DateTime::createFromFormat('!Y-m-d H:i', $a['at']); if (!$d || $d->format('Y-m-d H:i') !== $a['at']) mcp_err('at は 2026-08-01 09:30 の形にしてください'); $f['created_at'] = $d->getTimestamp() * 1000; $show['日時'] = mcp_time($l['created_at']) . ' → ' . $a['at']; }
    if (!$f) mcp_err('訂正する内容を指定してください'); $p['fields'] = $f;
  }
  return act_new('correct_inventory_history', $p, $show);
}
function t_initialize_data() { return act_new('initialize_data', array(), array('消えるもの' => 'マニュアル ' . act_count() . '件（サンプルに置き換わります）', '残るもの' => '交通費・在庫・利用者', '実行前' => '自動でバックアップを取ります')); }
function t_create_user($a) {
  if (!preg_match('/^[\w.@\-]{1,64}$/uD', $a['id'])) mcp_err('IDに使えない文字が含まれています'); if (u_exists($a['id'])) mcp_err('そのIDはすでに登録されています');
  $c = u_cats(isset($a['categories']) ? $a['categories'] : array()); $u = array('username' => $a['id'], 'name' => isset($a['name']) ? trim($a['name']) : '', 'isAdmin' => !empty($a['is_admin']), 'allowed' => $c); $s = u_show($u);
  return act_new('create_user', $u, array('ID' => $a['id'], '名前' => $u['name'], '権限' => $u['isAdmin'] ? '管理者' : '一般', '見られる大項目' => $u['isAdmin'] ? 'すべて' : ($c ? implode('、', array_column($s['categories'], 'title')) : 'なし')));
}
function t_reset_user_password($a) { $u = u_get($a['id']); return act_new('reset_user_password', $a, array('ID' => $u['username'], '名前' => (string)$u['name'], '影響' => 'この利用者のAI接続は切れます（ログインし直すと使えます）')); }
function t_download_backup($a) { return act_new('download_backup', isset($a['name']) ? array('name' => bk_check($a['name'])) : array(), array('対象' => isset($a['name']) ? $a['name'] : '今のデータ全部', '注意' => 'パスワードのハッシュなどを含みます。ほかの人に渡さないでください')); }
function t_restore_backup($a) { return act_new('restore_backup', isset($a['name']) ? array('name' => bk_check($a['name'])) : array(), array('復元するもの' => isset($a['name']) ? $a['name'] : 'リンク先で選ぶファイル', '影響' => 'マニュアル・利用者・交通費・在庫・設定が、すべてバックアップの内容に置き換わります', '実行前' => '今のデータを自動でバックアップします')); }
function t_change_logo() { return act_new('change_logo', array(), array()); }
function t_change_my_password() { return act_new('change_my_password', array(), array('ID' => Ctx::$user['username'], '影響' => '変更すると、AIの接続も切れます。Claudeのコネクタを接続し直してください')); }

/* ---- 実行（リンク先のページから）。array(結果の文, ブラウザに渡すデータ) を返す ---- */
function act_admin_pw($in) { // 管理者パスワードは api.php で確かめる。連続の失敗を止める
  $k = 'adminpw:' . Ctx::$user['username']; if (mcp_limited($k, 5)) mcp_err('管理者パスワードの間違いが続いたため、しばらく使えません。15分ほどおいて試してください');
  mcp_count($k, 15); mcp_api('admin_check', array('admin' => $in['adminpw'])); mcp_reset($k); return $in['adminpw'];
}
function act_rows($in) { // Excelから読み取った行（画面の treeToRowsMeta の形）
  $l = json_decode(isset($in['rows']) ? $in['rows'] : '', true); if (!is_array($l) || !$l) mcp_err('取り込める項目がありません'); if (count($l) > 5000) mcp_err('一度に取り込めるのは5000件までです');
  $o = array(); foreach ($l as $r) { $id = isset($r['id']) ? (string)$r['id'] : ''; $p = isset($r['parent_id']) ? (string)$r['parent_id'] : ''; $t = isset($r['title']) ? trim((string)$r['title']) : '';
    if (!preg_match('/^[A-Za-z0-9_-]{1,40}$/D', $id) || isset($o[$id]) || ($p !== '' && !isset($o[$p])) || $t === '') mcp_err('読み取った内容が正しくありません'); if (mb_strlen($t) > 255) mcp_err('項目名が長すぎます：' . mb_substr($t, 0, 30) . '…');
    $o[$id] = array('id' => $id, 'parent_id' => $p, 'sort_order' => (int)$r['sort_order'], 'title' => $t, 'body' => (string)$r['body'], 'created_by' => (string)$r['created_by'], 'updated_by' => (string)$r['updated_by']); }
  return array_values($o);
}
function act_replace($tool, $rows, $msg) { $f = bk_make(); Ctx::$begun = true; mcp_api('replace_all', array('nodes' => $rows)); Ctx::$tree = null; mcp_log($tool, 'changed', '', $msg . '（' . count($rows) . '件。実行前のバックアップ ' . $f . '）'); return array($msg . '（' . count($rows) . '件）。実行前のバックアップ：' . $f, null); }
function act_inv($tool, $id, $msg, $fn) { inv_need(); w_do($tool, $id, $msg, array('inv' => array($id), 'invlog' => inv_logids($id)), $fn); return array($msg, null); }

function act_run($kind, $p, $in, $files) {
  $me = Ctx::$user['username'];
  switch ($kind) {
    case 'get_file_link': { $root = b_dom(b_html(n_get($p['id'], true)['body'])); $o = array(); $abs = function ($u) { return preg_match('#^/?uploads/#', $u) ? MCP_BASE_URL . '/' . ltrim($u, '/') : $u; };
      foreach (b_imgs($root) as $i => $e) if (($u = b_img_url($e->getAttribute('src'))) !== null) $o[] = array('name' => '画像' . ($i + 1) . ' ' . $e->getAttribute('alt'), 'url' => $abs($u));
      foreach (b_files($root) as $e) if (($u = b_link_url($e->getAttribute('href'))) !== null) $o[] = array('name' => trim($e->textContent), 'url' => $abs($u));
      return array('ファイルの一覧を表示しました', array('links' => $o)); }
    case 'export_manual': return array('マニュアルをExcelで出力しました', array('xlsx' => 'manual', 'nodes' => mcp_api('tree')['nodes']));
    case 'download_import_template': return array('ひな型を出力しました', array('xlsx' => 'template'));
    case 'export_transport': { $l = trip_query($p); if (!$l) mcp_err('出力する記録がありません'); return array('交通費をExcelで出力しました（' . count($l) . '件）', array('xlsx' => 'trip', 'items' => $l, 'admin' => Ctx::$user['is_admin'], 'month' => isset($p['month']) ? $p['month'] : '')); }
    case 'import_manual': { $rows = act_rows($in); if ($p['mode'] === '置き換え') return act_replace($kind, $rows, 'Excelで置き換えました');
      $map = array('' => ''); $err = null; Ctx::$begun = true;
      w_do($kind, '', 'Excelから追加：' . count($rows) . '件', array(), function () use ($rows, &$map, &$err) {
        foreach ($rows as $r) { try { $map[$r['id']] = mcp_api('node_create', array('parent_id' => $map[$r['parent_id']], 'title' => $r['title'], 'body' => $r['body'], 'author' => $r['updated_by']))['node']['id']; } catch (Exception $e) { $err = $e->getMessage(); break; } }
        $n = $map; unset($n['']); return array('node' => array_values($n)); });
      if ($err !== null) mcp_err((count($map) - 1) . '件を追加したところで止まりました：' . $err . '。追加された分は revert_ai_change で戻せます');
      return array('Excelから' . count($rows) . '件を追加しました', null); }
    case 'initialize_data': act_admin_pw($in); return act_replace($kind, act_rows($in), 'マニュアルを初期化しました');
    case 'upload_file': { $r = n_get($p['id'], true); if (isset($p['after_text'])) { $t = b_dom(b_html($r['body'])); b_place($t, $t->ownerDocument->createElement('br'), 'end', $p['after_text'], true); } // 置き場所が無いときは、ファイルを送る前に止める
      $u = mcp_upload(act_file($files)); $cap = isset($in['caption']) ? mb_substr(trim($in['caption']), 0, 120) : ''; $r = n_get($p['id'], true); $root = b_dom(b_html($r['body'])); $at = isset($p['position']) && $p['position'] === '先頭' ? 'start' : 'end'; $af = isset($p['after_text']) ? $p['after_text'] : '';
      $el = b_import($root, $u['is_image'] ? '<img src="' . b_esc($u['url']) . '" alt="' . b_esc($cap) . '"' . ($cap !== '' ? ' title="' . b_esc($cap) . '"' : '') . '>' : '<a class="tm-filechip" href="' . b_esc($u['url']) . '">' . act_icon($u['name']) . ' ' . b_esc($u['name']) . '</a>');
      b_place($root, $el, $at, $af, true); $el->parentNode->insertBefore($u['is_image'] ? $root->ownerDocument->createElement('br') : $root->ownerDocument->createTextNode(' '), $el->nextSibling);
      n_save_dom($kind, $r, $root, 'ファイルを追加：' . $r['title'], array($u['is_image'] ? 'images' : 'files' => 1)); return array('「' . $u['name'] . '」を追加しました', null); }
    case 'set_view_lock': { $r = n_get($p['id'], true); $off = $p['action'] === '解除';
      mcp_api('node_update', array('id' => $r['id'], 'title' => $r['title'], 'body' => (string)$r['body'], 'lock_enabled' => $off ? 0 : 1) + ($off ? array() : array('lock' => act_newpw($in))));
      mcp_log($kind, 'changed', $r['id'], '閲覧ロックの' . $p['action'] . '：' . $r['title']); return array('閲覧ロックの' . $p['action'] . 'をしました', null); }
    case 'unlock_item': { $r = n_get($p['id']); $k = 'unlock:' . $me . ':' . $p['id']; if (mcp_limited($k, 5)) mcp_err('パスワードの間違いが続いたため、しばらく使えません。15分ほどおいて試してください');
      mcp_count($k, 15); mcp_api('unlock', array('id' => $p['id'], 'password' => $in['lockpw'])); mcp_reset($k); $h = (string)mcp_q('SELECT lock_hash FROM nodes WHERE id = ?', array($p['id']))->fetchColumn(); $uk = mcp_hash(Ctx::$family . ':' . $p['id']);
      mcp_q('DELETE FROM mcp_unlocks WHERE k = ? OR until_at < ?', array($uk, mcp_now())); mcp_q('INSERT INTO mcp_unlocks (k, family, node_id, lock_mark, until_at) VALUES (?,?,?,?,?)', array($uk, Ctx::$family, $p['id'], mcp_hash($h), mcp_now() + 1800000));
      mcp_log($kind, 'ok', $p['id'], 'ロック中の項目を30分だけ開いた'); return array('「' . $r['title'] . '」を30分だけ開きました', null); }
    case 'update_inventory_item': $w = act_admin_pw($in); return act_inv($kind, $p['id'], '在庫商品を変更しました：' . $p['name'], function () use ($p, $w) { mcp_api('inv_item_update', array('id' => $p['id'], 'name' => $p['name'], 'model' => $p['model'], 'note' => $p['note'], 'admin' => $w)); });
    case 'delete_inventory_item': { $w = act_admin_pw($in); $r = inv_item($p['id']); return act_inv($kind, $p['id'], '在庫商品を削除しました：' . $r['name'], function () use ($p, $w) { mcp_api('inv_item_delete', array('id' => $p['id'], 'admin' => $w)); }); }
    case 'correct_inventory_count': { $w = act_admin_pw($in); $r = inv_item($p['id']); if ((int)$r['qty'] !== (int)$p['was']) mcp_err('リンクを作ったあとに個数が変わっています（今は' . $r['qty'] . '個）。もう一度やり直してください'); $old = inv_logids($p['id']);
      w_do($kind, $p['id'], '在庫数を修正：' . $r['name'], array('inv' => array($p['id'])), function () use ($p, $w, $old) { mcp_api('inv_action', array('id' => $p['id'], 'action' => 'adjust', 'qty' => $p['quantity'], 'note' => isset($p['note']) ? $p['note'] : '', 'author' => Ctx::$user['name'], 'admin' => $w)); return array('invlog' => array_values(array_diff(inv_logids($p['id']), $old))); });
      return array('在庫数を' . $p['quantity'] . '個に修正しました：' . $r['name'], null); }
    case 'correct_inventory_history': { $w = act_admin_pw($in); if (inv_log_mark(inv_log_get($p['log_id'])) !== $p['mark']) mcp_err('リンクを作ったあとに、この履歴が変わっています。もう一度やり直してください'); $del = $p['action'] === '削除';
      return act_inv($kind, $p['item_id'], '在庫履歴を' . $p['action'] . 'しました', function () use ($p, $w, $del) { mcp_api($del ? 'inv_log_delete' : 'inv_log_update', array('id' => $p['log_id'], 'admin' => $w) + ($del ? array() : $p['fields'])); }); }
    case 'create_user': { if (u_exists($p['username'])) mcp_err('そのIDはすでに登録されています'); $w = act_newpw($in); w_do($kind, $p['username'], '利用者を追加：' . $p['username'], array('user' => array($p['username'])), function () use ($p, $w) { mcp_api('user_save', $p + array('pw' => $w)); }); return array('利用者「' . $p['username'] . '」を追加しました', null); }
    case 'reset_user_password': { $u = u_get($p['id']); mcp_api('user_save', array('username' => $u['username'], 'name' => (string)$u['name'], 'isAdmin' => $u['isAdmin'], 'allowed' => $u['allowed'], 'pw' => act_newpw($in))); mcp_log($kind, 'changed', $p['id'], '利用者のパスワードを変更：' . $p['id']); return array('「' . $p['id'] . '」のパスワードを変更しました', null); }
    case 'change_my_password': mcp_api('change_password', array('current' => $in['curpw'], 'new' => act_newpw($in))); mcp_log($kind, 'changed', $me, '自分のパスワードを変更'); return array('パスワードを変更しました。Claudeのコネクタを接続し直してください', null);
    case 'download_backup': $b = isset($p['name']) ? bk_load($p['name']) : mcp_api('backup_export')['backup']; mcp_log($kind, 'ok', '', 'バックアップをダウンロード'); return array('バックアップをダウンロードしました', array('json' => $b, 'name' => isset($p['name']) ? $p['name'] : 'case-by-case-backup-' . date('Y-m-d') . '.json'));
    case 'restore_backup': { if (isset($p['name'])) $b = bk_load($p['name']); else { $b = json_decode((string)file_get_contents(act_file($files)['tmp_name']), true); if (is_array($b) && isset($b['backup'])) $b = $b['backup']; }
      if (!is_array($b) || !isset($b['nodes']) || !is_array($b['nodes'])) mcp_err('Case By Case のバックアップではないようです');
      if (isset($b['users']) && is_array($b['users'])) { $ad = 0; foreach ($b['users'] as $u) if (!empty($u['is_admin']) && !empty($u['pass_hash'])) $ad++; if (!$ad) mcp_err('このバックアップには管理者が1人もいないため、復元すると管理できなくなります。画面で復元してください'); }
      $f = bk_make(); Ctx::$begun = true; $r = mcp_api('backup_import', array('backup' => $b)); mcp_log($kind, 'changed', '', 'バックアップから復元（実行前のバックアップ ' . $f . '）'); return array('復元しました（マニュアル ' . $r['nodes'] . '件、利用者 ' . $r['users'] . '人）。実行前のバックアップ：' . $f, null); }
    case 'change_logo': { $f = act_file($files); if (!preg_match('/\.(jpe?g|png|gif|webp)$/iD', $f['name'])) mcp_err('画像ファイルを選んでください'); $u = mcp_upload($f); if (!$u['is_image']) mcp_err('画像ファイルを選んでください'); s_do($kind, array('logo_url'), 'ロゴ画像を入れ替え', function () use ($u) { mcp_api('logo_set_url', array('url' => $u['url'])); }); return array('ロゴ画像を入れ替えました', null); }
  }
  mcp_err('不明な操作です');
}
function act_newpw($in) { if ($in['newpw'] === '') mcp_err('新しいパスワードを入力してください'); if ($in['newpw'] !== $in['newpw2']) mcp_err('確認用のパスワードが一致しません'); return $in['newpw']; }
function act_file($files) {
  $f = isset($files['file']) && is_array($files['file']) ? $files['file'] : null; $e = $f ? $f['error'] : UPLOAD_ERR_NO_FILE;
  if ($e === UPLOAD_ERR_INI_SIZE || $e === UPLOAD_ERR_FORM_SIZE) mcp_err('ファイルが大きすぎます'); if ($e !== UPLOAD_ERR_OK || !is_uploaded_file($f['tmp_name'])) mcp_err('ファイルを選んでください'); return $f;
}
function act_icon($n) { // 画面の fileIcon と同じ
  foreach (array('📕' => 'pdf', '📊' => 'xls xlsx xlsm csv', '📘' => 'doc docx', '📙' => 'ppt pptx', '📦' => 'zip rar 7z', '📃' => 'txt md') as $i => $x) if (in_array(strtolower(pathinfo($n, PATHINFO_EXTENSION)), explode(' ', $x), true)) return $i; return '📎';
}

function tools_actions() {
  $id = p_s('項目ID', 40); $iv = p_s('商品ID', 40); $ver = p_s('list_users の version', 40); $cf = p_b('利用者の了承を得たあとにだけ true にする'); $un = p_s('利用者のID', 64); $link = ' 実行用の一時リンクを返します（利用者がリンク先で確認して実行します）。'; $bk = p_s('list_backups の name', 60);
  $cat = array('type' => 'array', 'description' => '見られる大項目のID（すべて入れ替わる）', 'items' => p_s('大項目のID', 40), 'maxItems' => 500);
  $T = function ($n, $t, $d, $p = array(), $r = array(), $x = array()) { return array('name' => $n, 'title' => $t, 'desc' => $d, 'props' => $p, 'required' => $r, 'scope' => 'write', 'fn' => 't_' . $n) + $x; };
  $rd = array('scope' => 'read'); $ad = array('scope' => 'admin', 'admin' => 1); $ro = array('ro' => 1);
  return array(
    $T('get_action_status', '一時リンクの結果', '一時リンクで行う操作が、終わったか、失敗したか、期限切れかを返します。', array('action_id' => p_s('リンクと一緒に返された action_id', 40)), array('action_id'), $rd),
    $T('get_file_link', '画像・添付ファイルを開く', '項目の画像と添付ファイルを開くための一時リンクを返します。', array('id' => $id), array('id'), $rd),
    $T('unlock_item', 'ロック中の項目を開く', '閲覧パスワードを入力するための一時リンクを返します。入力されると、この接続に限り30分だけ本文を読めます。', array('id' => $id), array('id'), $rd),
    $T('export_transport', '交通費をExcelで出力', '条件に合う交通費を、画面と同じ形のExcelで出力します。' . $link, trip_filter(), array(), $rd),
    $T('upload_file', '画像・ファイルを追加', '本文に画像または添付ファイルを1件追加します。' . $link, array('id' => $id, 'position' => p_e('置く場所（省略すると末尾）', array('先頭', '末尾')), 'after_text' => p_s('この文のすぐあとに置く（本文の中で1か所に決まる文）')), array('id'), array('adds' => 1)),
    $T('set_view_lock', '閲覧ロックの設定・変更・解除', '項目と配下に閲覧パスワードをかける、変える、または外します。ロック中の項目は、先に unlock_item で開いてください。' . $link, array('id' => $id, 'action' => p_e('操作', array('設定', '変更', '解除'))), array('id', 'action')),
    $T('update_inventory_item', '在庫商品の編集', '商品名・型番・メモを変更します。管理者パスワードが必要です。' . $link, array('id' => $iv, 'name' => p_s('商品名', 255), 'model' => p_s('型番', 255), 'note' => p_s('メモ', 255)), array('id')),
    $T('delete_inventory_item', '在庫商品の削除', '商品を、履歴ごと削除します。管理者パスワードが必要です。' . $link, array('id' => $iv), array('id')),
    $T('correct_inventory_count', '在庫数の修正', '現在の個数を直接修正します。管理者パスワードが必要です。' . $link, array('id' => $iv, 'quantity' => p_i('正しい個数'), 'note' => p_s('メモ', 255)), array('id', 'quantity')),
    $T('correct_inventory_history', '在庫履歴の訂正・削除', '過去の履歴を1件訂正、または削除します。管理者パスワードが必要です。' . $link, array('log_id' => p_s('get_inventory_history の log_id', 40), 'action' => p_e('操作', array('訂正', '削除')), 'quantity' => p_i('個数（「調整」の履歴だけは増減の数で、マイナスも可）', -1000000), 'person' => p_s('実施者', 120), 'note' => p_s('メモ', 255), 'at' => p_s('日時（2026-08-01 09:30 の形）', 16)), array('log_id', 'action')),
    $T('change_my_password', '自分のパスワード変更', '自分のパスワードを変更します。' . $link),
    $T('export_manual', 'マニュアルをExcelで出力', 'マニュアル全体を、画面と同じ形のExcelで出力します。管理者だけが使えます。' . $link, array(), array(), $ad + $ro),
    $T('download_import_template', 'Excel登録用のひな型', 'Excel取り込み用のひな型を出力します。管理者だけが使えます。' . $link, array(), array(), $ad + $ro),
    $T('import_manual', 'Excelの取り込み', 'Excelからマニュアルを登録します。「置き換え」は今のマニュアルをすべて消して入れ替えます（実行前に自動でバックアップします）。管理者だけが使えます。' . $link, array('mode' => p_e('取り込み方', array('追加登録', '置き換え'))), array('mode'), $ad),
    $T('initialize_data', 'マニュアルの初期化', 'マニュアルをすべて消してサンプルに戻します。交通費・在庫・利用者は残ります。管理者のIDと管理者パスワードが必要です。' . $link, array(), array(), $ad),
    $T('create_user', '利用者の追加', '利用者を1人追加します。パスワードはリンク先で入力します。管理者だけが使えます。' . $link, array('id' => $un, 'name' => p_s('名前', 120), 'is_admin' => p_b('管理者にするなら true'), 'categories' => $cat), array('id'), $ad + array('adds' => 1)),
    $T('update_user', '利用者の変更', '名前、管理者かどうか、見られる大項目を変更します。管理者だけが使えます。', array('id' => $un, 'version' => $ver, 'name' => p_s('名前', 120), 'is_admin' => p_b('管理者かどうか'), 'categories' => $cat, 'confirm' => $cf), array('id', 'version'), $ad),
    $T('reset_user_password', '利用者のパスワード変更', '利用者のパスワードを新しくします。管理者だけが使えます。' . $link, array('id' => $un), array('id'), $ad),
    $T('delete_user', '利用者の削除', '利用者を1人削除します。管理者だけが使えます。', array('id' => $un, 'version' => $ver, 'confirm' => $cf), array('id', 'version'), $ad),
    $T('download_backup', 'バックアップのダウンロード', '今のデータ全部、または保存済みのバックアップをダウンロードします。管理者だけが使えます。' . $link, array('name' => $bk), array(), $ad + $ro),
    $T('restore_backup', 'バックアップからの復元', 'すべてのデータをバックアップの内容に置き換えます（実行前に自動でバックアップします）。管理者だけが使えます。' . $link, array('name' => p_s('list_backups の name（省略すると、リンク先でファイルを選ぶ）', 60)), array(), $ad),
    $T('delete_backup', 'バックアップの削除', '保存済みのバックアップを1件削除します。管理者だけが使えます。', array('name' => $bk, 'confirm' => $cf), array('name'), $ad),
    $T('set_backup_mode', '自動バックアップの方法', '自動バックアップの方法を切り替えます。管理者だけが使えます。', array('mode' => p_e('方法', array('アプリを開いたとき', 'サーバーのcron'))), array('mode'), $ad),
    $T('set_display_option', '表示のON・OFF', 'AI機能・在庫管理・交通費精算・ロゴの表示を切り替えます。全員の画面に反映されます。管理者だけが使えます。', array('option' => p_e('対象', array('AI機能', '在庫管理', '交通費精算', 'ロゴ')), 'on' => p_b('表示するなら true')), array('option', 'on'), $ad),
    $T('change_logo', 'ロゴ画像の入れ替え', 'ヘッダーのロゴ画像を入れ替えます。管理者だけが使えます。' . $link, array(), array(), $ad),
    $T('rebuild_ai_index', 'AI検索の索引を作成', '画面の「AIで探す」で使う索引を作ります（AIの利用料がかかることがあります）。管理者だけが使えます。', array(), array(), $ad + array('adds' => 1)),
    $T('set_trip_tile_position', '交通費タイルの位置', 'TOP画面での「交通費精算」の位置を変えます。管理者だけが使えます。', array('position' => p_i('何番目に置くか（1が先頭）', 1, 1000)), array('position'), $ad),
  );
}
