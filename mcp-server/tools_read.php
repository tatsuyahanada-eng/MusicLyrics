<?php
/* 読み取りのツール。見える範囲は api.php の tree / trip_list などがそのまま決める。 */
if (!defined('CBC_MCP')) exit;

function p_s($d, $max = 300) { return array('type' => 'string', 'description' => $d, 'maxLength' => $max); }
function p_e($d, $e) { return array('type' => 'string', 'description' => $d, 'enum' => $e); }
function p_i($d, $min = 0, $max = 1000000) { return array('type' => 'integer', 'description' => $d, 'minimum' => $min, 'maximum' => $max); }
function p_b($d) { return array('type' => 'boolean', 'description' => $d); }
function p_d($d) { return array('type' => 'string', 'description' => $d . '（YYYY-MM-DD）', 'format' => 'date'); }
function p_page() { return array('limit' => p_i('返す件数（既定50、最大200）', 1, 200), 'offset' => p_i('何件目から返すか（続きは next_offset を指定）')); }
function r_page($list, $a, $key = 'items') {
  $o = isset($a['offset']) ? $a['offset'] : 0; $l = isset($a['limit']) ? $a['limit'] : 50; $n = count($list);
  return array('total' => $n, $key => array_slice($list, $o, $l), 'next_offset' => $o + $l < $n ? $o + $l : null);
}

/* ---- マニュアルの木 ---- */
function n_tree($fresh = false) {
  if (Ctx::$tree !== null && !$fresh) return Ctx::$tree;
  $by = array(); $ch = array();
  $d = mcp_api('tree');
  foreach ($d['nodes'] as $r) { $by[$r['id']] = $r; $ch[(string)$r['parent_id']][] = $r['id']; }
  Ctx::$tree = array('by' => $by, 'ch' => $ch); n_apply_unlocks();
  return Ctx::$tree;
}
/* 一時リンクで閲覧パスワードを入れた項目を、その接続に限り期限まで開く。中にある別のロックはそのまま。 */
function n_apply_unlocks() {
  if (Ctx::$family === '') return;
  $un = array(); foreach (mcp_q('SELECT node_id, lock_mark, until_at FROM mcp_unlocks WHERE family = ? AND until_at > ?', array(Ctx::$family, mcp_now()))->fetchAll() as $u) $un[$u['node_id']] = $u;
  if (!$un) return;
  $all = array(); $kids = array();
  foreach (mcp_pdo()->query('SELECT id, parent_id, sort_order, title, body, created_by, updated_by, updated_at, created_at, appended_by, appended_at, lock_hash FROM nodes ORDER BY parent_id, sort_order, created_at')->fetchAll() as $r) { $all[$r['id']] = $r; $kids[(string)$r['parent_id']][] = $r['id']; }
  $open = function ($id) use (&$open, &$un, &$all, &$kids) { // ロック中と返ってきた項目を、開いた状態の行に置き換える
    $u = $un[$id]; $r = isset($all[$id]) ? $all[$id] : null;
    if (!$r || (string)$r['lock_hash'] === '' || !hash_equals($u['lock_mark'], mcp_hash($r['lock_hash']))) return; // パスワードが変わっていたら無効
    unset($r['lock_hash']); $r['locked'] = 0; $r['unlocked_until'] = (int)$u['until_at']; Ctx::$tree['by'][$id] = $r;
    $emit = function ($p) use (&$emit, &$open, &$un, &$all, &$kids) {
      Ctx::$tree['ch'][$p] = isset($kids[$p]) ? $kids[$p] : array();
      foreach (Ctx::$tree['ch'][$p] as $c) { $x = $all[$c]; $lk = (string)$x['lock_hash'] !== ''; unset($x['lock_hash']); $x['locked'] = $lk ? 1 : 0; if ($lk) $x['body'] = '';
        Ctx::$tree['by'][$c] = $x; if (!$lk) $emit($c); elseif (isset($un[$c])) $open($c); }
    };
    $emit($id);
  };
  foreach (array_keys(Ctx::$tree['by']) as $id) { $id = (string)$id; if (!empty(Ctx::$tree['by'][$id]['locked']) && isset($un[$id])) $open($id); }
}
function n_get($id, $open = false) {
  $t = n_tree();
  if (!isset($t['by'][$id])) mcp_err('項目が見つかりません（無いか、見る権限がありません。ロック中の項目の配下の場合もあります）');
  if ($open && !empty($t['by'][$id]['locked'])) mcp_err('この項目はロック中です。unlock_item で開いてから操作してください');
  return $t['by'][$id];
}
function n_path($id) { $t = n_tree(); $p = array(); for ($i = 0; isset($t['by'][$id]) && $i < 60; $i++) { array_unshift($p, $t['by'][$id]['title']); $id = (string)$t['by'][$id]['parent_id']; } return $p; }
function n_kids($id) { $t = n_tree(); return isset($t['ch'][$id]) ? $t['ch'][$id] : array(); }
function n_desc($id) { $o = array(); foreach (n_kids($id) as $c) { $o[] = $c; $o = array_merge($o, n_desc($c)); } return $o; }
function n_ver($r) { return substr(sha1(mcp_enc(array((string)$r['title'], (string)$r['body'], (int)$r['updated_at'], (int)$r['appended_at']))), 0, 16); }
function n_brief($r) {
  $p = n_path($r['id']); array_pop($p);
  return array('id' => $r['id'], 'title' => $r['title'], 'path' => $p, 'locked' => !empty($r['locked']), 'children' => count(n_kids($r['id'])),
    'updated_at' => mcp_time($r['updated_at']), 'updated_by' => $r['updated_by'] ? $r['updated_by'] : $r['created_by']) + (!empty($r['unlocked_until']) ? array('unlocked_until' => mcp_time($r['unlocked_until'])) : array());
}
function n_url() { return MCP_BASE_URL . '/manual.html'; }
function t_list_categories($a) {
  $out = array(); $max = isset($a['depth']) ? $a['depth'] : 3;
  $walk = function ($pid, $d) use (&$walk, &$out, $max) { foreach (n_kids($pid) as $i => $id) { $r = n_get($id);
    $out[] = array('id' => $id, 'parent_id' => $pid === '' ? null : $pid, 'level' => $d, 'order' => $i + 1, 'title' => $r['title'], 'locked' => !empty($r['locked']), 'children' => count(n_kids($id)), 'has_body' => trim((string)$r['body']) !== '');
    if ($d < $max) $walk($id, $d + 1); } };
  $root = isset($a['id']) ? $a['id'] : ''; if ($root !== '') n_get($root);
  $walk($root, 1);
  return r_page($out, $a + array('limit' => 200)) + array('note' => 'level 1＝大項目、2＝中項目、3以降＝小項目' . ($root !== '' ? '（指定した項目の下から数えた段）' : ''), 'screen_url' => n_url());
}
function t_search_manual($a) {
  $words = preg_split('/[\s　]+/u', mb_strtolower(isset($a['query']) ? trim($a['query']) : ''), -1, PREG_SPLIT_NO_EMPTY);
  $cat = isset($a['category_id']) ? $a['category_id'] : ''; $in = null; if ($cat !== '') { n_get($cat); $in = array_flip(array_merge(array($cat), n_desc($cat))); }
  if (!$words && $cat === '' && empty($a['author']) && empty($a['from']) && empty($a['to'])) mcp_err('query（キーワード）か、絞り込みの条件を指定してください');
  $hit = array();
  foreach (n_tree()['by'] as $id => $r) {
    if ($in !== null && !isset($in[$id])) continue;
    $when = max((int)$r['updated_at'], (int)$r['appended_at'], (int)$r['created_at']); $day = date('Y-m-d', (int)($when / 1000));
    if (!empty($a['from']) && $day < $a['from'] || !empty($a['to']) && $day > $a['to']) continue;
    if (!empty($a['author']) && mb_stripos($r['created_by'] . "\n" . $r['updated_by'] . "\n" . $r['appended_by'], $a['author']) === false) continue;
    $plain = b_plain($r['body']); $hayT = mb_strtolower($r['title']); $hayB = mb_strtolower($plain); $path = mb_strtolower(implode(' ', n_path($id))); $score = 0; $pos = null;
    foreach ($words as $w) { $t = mb_strpos($hayT, $w) !== false; $b = mb_strpos($hayB, $w); if (!$t && $b === false && mb_strpos($path, $w) === false) continue 2; $score += $t ? 10 : ($b !== false ? 3 : 1); if ($pos === null && $b !== false) $pos = $b; }
    $s = max(0, (int)$pos - 40);
    $hit[] = array($score, $when, n_brief($r) + array('snippet' => ($s ? '…' : '') . preg_replace('/\s+/u', ' ', mb_substr($plain, $s, 160)) . (mb_strlen($plain) > $s + 160 ? '…' : '')));
  }
  usort($hit, function ($x, $y) { return $x[0] === $y[0] ? $y[1] <=> $x[1] : $y[0] <=> $x[0]; });
  $r = r_page(array_map(function ($h) { return $h[2]; }, $hit), $a + array('limit' => 20));
  if (!$r['total']) $r['note'] = '該当する項目はありません。言い換えや短い語でも試してください（ロック中の項目の本文は対象外です）';
  return $r + array('screen_url' => n_url());
}
function n_full($r, $html = false, $off = 0) {
  $o = n_brief($r) + array('created_at' => mcp_time($r['created_at']), 'created_by' => $r['created_by'], 'appended_at' => mcp_time($r['appended_at']), 'appended_by' => $r['appended_by'], 'screen_url' => n_url());
  if (!empty($r['locked'])) return $o + array('message' => 'ロック中です。本文・画像・添付ファイルは返せません。利用者が見たい場合は unlock_item を使ってください');
  $kids = array(); foreach (n_kids($r['id']) as $c) { $k = n_get($c); $kids[] = array('id' => $c, 'title' => $k['title'], 'locked' => !empty($k['locked'])); }
  $b = $html ? b_html($r['body']) : b_plain(b_html($r['body'])); $len = mb_strlen($b);
  $o['version'] = n_ver($r); $o[$html ? 'body_html' : 'body_text'] = mb_substr($b, $off, 60000);
  if ($off + 60000 < $len) $o['next_body_offset'] = $off + 60000;
  return $o + b_inventory($r['body']) + array('child_items' => $kids);
}
function t_get_manual_item($a) { return n_full(n_get($a['id']), !empty($a['html']), isset($a['body_offset']) ? $a['body_offset'] : 0); }
function t_list_manual_history($a) {
  $o = array();
  foreach (n_tree()['by'] as $r) {
    $k = '新規'; $w = (int)$r['created_at']; $by = $r['created_by'];
    if ((int)$r['updated_at'] > $w) { $k = '更新'; $w = (int)$r['updated_at']; $by = $r['updated_by']; }
    if ((int)$r['appended_at'] > $w) { $k = '追記'; $w = (int)$r['appended_at']; $by = $r['appended_by']; }
    if (!empty($a['kind']) && $a['kind'] !== $k) continue;
    $p = n_path($r['id']); array_pop($p); $o[] = array('_w' => $w, 'kind' => $k, 'at' => mcp_time($w), 'by' => $by, 'id' => $r['id'], 'title' => $r['title'], 'path' => $p);
  }
  usort($o, function ($x, $y) { return $y['_w'] <=> $x['_w']; });
  return r_page(array_map(function ($x) { unset($x['_w']); return $x; }, $o), $a) + array('note' => '項目ごとに最後の1回だけが残ります。途中の版はありません');
}
function pins_all() { $p = json_decode((string)mcp_api('pins_get')['pins'], true); return is_array($p) ? array_values(array_filter($p, 'is_string')) : array(); }
function t_list_pins() {
  $o = array(); $t = n_tree();
  foreach (pins_all() as $id) { if ($id === '__trip__') { if (trip_ok()) $o[] = array('id' => $id, 'title' => '交通費精算'); } elseif (isset($t['by'][$id])) $o[] = n_brief($t['by'][$id]); }
  return array('total' => count($o), 'items' => $o);
}
function t_get_report_sample($a) {
  $f = @file_get_contents(dirname(__DIR__) . '/manual.html'); if ($f === false) mcp_err('記入例を読み込めませんでした');
  $d = new DOMDocument(); $p = libxml_use_internal_errors(true); $d->loadHTML('<?xml encoding="UTF-8">' . $f, LIBXML_NONET); libxml_clear_errors(); libxml_use_internal_errors($p);
  $x = new DOMXPath($d); $out = array();
  foreach (array('b' => array('slipPaneB', '作業完了報告書（作業報告書・B）'), 'haku' => array('slipPaneHaku', '保守サービス報告書（白伝票）')) as $k => $v) {
    if (!empty($a['form']) && $a['form'] !== $k) continue;
    $n = $x->query('//*[@id="' . $v[0] . '"]')->item(0); if (!$n) continue; $l = array();
    foreach ($x->query('.//tr | .//div[not(.//div) and not(.//table) and not(ancestor::td) and not(ancestor::th)] | .//p[not(ancestor::td)] | .//li', $n) as $e) {
      if ($e->nodeName === 'tr') { $c = array(); foreach ($e->childNodes as $td) if (in_array($td->nodeName, array('td', 'th'), true)) $c[] = trim(preg_replace('/\s+/u', ' ', $td->textContent)); $s = implode(' ｜ ', $c); }
      else $s = trim(preg_replace('/\s+/u', ' ', $e->textContent));
      if (trim($s, ' ｜') !== '') $l[] = $s;
    }
    $out[] = array('form' => $k, 'title' => $v[1], 'text' => implode("\n", $l));
  }
  if (!$out) mcp_err('記入例が見つかりませんでした');
  return array('samples' => $out, 'note' => '｜は表の区切りです。数字は画面の図に付いた説明番号です');
}

/* ---- 交通費 ---- */
function trip_ok() {
  $c = mcp_cfg(); if (empty($c['tripOn'])) return false;
  static $r = null; if ($r === null) { try { $r = !empty(mcp_api('me')['tripAccess']); } catch (McpError $e) { $r = false; } } return $r;
}
function trip_need() { if (!trip_ok()) mcp_err(empty(mcp_cfg()['tripOn']) ? '交通費精算は、画面で表示OFFになっています' : '交通費精算を利用する権限がありません'); }
function trip_ver($r) { unset($r['version']); return substr(sha1(mcp_enc($r)), 0, 16); }
function trip_out($r) {
  $w = array('日', '月', '火', '水', '木', '金', '土'); $ts = strtotime($r['trip_date']); $tr = $r['mode'] === 'train'; $cd = is_array($r['cost_details']) ? $r['cost_details'] : array();
  $ln = function ($k, $amt) use ($cd) { return !empty($cd[$k]) ? $cd[$k] : ($amt ? array(array('amount' => $amt, 'note' => '')) : array()); };
  $o = array('id' => $r['id'], 'date' => $r['trip_date'], 'weekday' => $ts ? $w[(int)date('w', $ts)] : '', 'depart_time' => $r['depart_time'], 'arrive_time' => $r['arrive_time'], 'store' => $r['case_name'],
    'mode' => $tr ? '電車' : '車', 'origin' => $r['origin'], 'destinations' => array_values(array_filter(explode("\n", (string)$r['destination']), 'strlen')));
  if ($tr) $o += array('fares' => $ln('fare', $r['fare_cost']), 'fare_total_yen' => $r['fare_cost'], 'fare_is_round_trip' => (bool)$r['round_trip']);
  else $o += array('one_way_km' => $r['one_way_km'], 'round_trip' => (bool)$r['round_trip'], 'distance_km' => $r['one_way_km'] * ($r['round_trip'] ? 2 : 1), 'rate_yen_per_km' => $r['gas_rate'], 'gas_yen' => $r['gas_cost'],
    'tolls' => $ln('toll', $r['toll_cost']), 'parkings' => $ln('park', $r['parking_cost']));
  return $o + array('others' => $ln('other', $r['other_cost']), 'total_yen' => $r['total'], 'note' => $r['note'], 'registered_by' => $r['display_name'] ? $r['display_name'] : $r['username'], 'version' => trip_ver($r));
}
function trip_query($a) {
  trip_need(); $q = array();
  if (!empty($a['month'])) { if (!preg_match('/^\d{4}-(0[1-9]|1[0-2])$/D', $a['month'])) mcp_err('month は 2026-08 の形にしてください'); $q['month'] = $a['month']; }
  foreach (array('from', 'to') as $k) if (!empty($a[$k])) $q[$k] = $a[$k];
  if (!empty($a['from']) && !empty($a['to']) && $a['from'] > $a['to']) mcp_err('from は to より前の日付にしてください');
  if (!empty($a['mode'])) $q['mode'] = $a['mode'] === '電車' ? 'train' : 'car';
  if (!empty($a['username'])) { if (!Ctx::$user['is_admin']) mcp_err('ほかの人の交通費は見られません'); $q['username'] = $a['username']; }
  $l = mcp_api('trip_list', $q)['items'];
  if (!empty($a['store'])) $l = array_values(array_filter($l, function ($r) use ($a) { return mb_stripos((string)$r['case_name'], $a['store']) !== false; }));
  return $l;
}
function trip_get($id) { trip_need(); foreach (mcp_api('trip_list')['items'] as $r) if ($r['id'] === $id) return $r; mcp_err('交通費の記録が見つかりません（無いか、見る権限がありません）'); }
function trip_filter() { return array('month' => p_s('年月（YYYY-MM）。期間を指定するときは使わない', 7), 'from' => p_d('期間の開始日'), 'to' => p_d('期間の終了日'), 'mode' => p_e('移動手段', array('車', '電車')), 'store' => p_s('店舗名の一部'), 'username' => p_s('利用者のID（管理者だけ）', 64)); }
function t_search_transport_expenses($a) {
  $l = trip_query($a); $r = r_page(array_map('trip_out', $l), $a); $r['sum_total_yen'] = array_sum(array_column($l, 'total'));
  if (!$l) $r['note'] = '該当する記録はありません'; return $r;
}
function t_get_transport_expense($a) { return trip_out(trip_get($a['id'])); }
function t_summarize_transport_expenses($a) {
  $l = trip_query($a); $by = isset($a['group_by']) ? $a['group_by'] : '月'; $g = array();
  $sum = function ($rs) { $s = array('count' => count($rs), 'total_yen' => 0, 'distance_km' => 0.0, 'gas_yen' => 0, 'fare_yen' => 0, 'toll_yen' => 0, 'parking_yen' => 0, 'other_yen' => 0);
    foreach ($rs as $r) { $s['total_yen'] += $r['total']; $s['distance_km'] += $r['one_way_km'] * ($r['round_trip'] ? 2 : 1); foreach (array('gas', 'fare', 'toll', 'parking', 'other') as $k) $s[$k . '_yen'] += $r[$k . '_cost']; }
    $s['distance_km'] = round($s['distance_km'], 1); return $s; };
  foreach ($l as $r) $g[$by === '月' ? substr($r['trip_date'], 0, 7) : ($by === '店舗' ? ((string)$r['case_name'] !== '' ? $r['case_name'] : '（店舗名なし）') : ($by === '利用者' ? ($r['display_name'] ? $r['display_name'] : $r['username']) : ($r['mode'] === 'train' ? '電車' : '車')))][] = $r;
  ksort($g); $o = array(); foreach ($g as $k => $rs) $o[] = array('group' => (string)$k) + $sum($rs);
  return array('group_by' => $by) + r_page($o, $a + array('limit' => 200), 'groups') + array('all' => $sum($l), 'note' => '税込か税抜かはシステムに記録が無く不明です');
}
function t_get_route_links($a) {
  trip_need(); $enc = 'rawurlencode'; $d = array_values(array_filter(array_map('trim', $a['destinations']), 'strlen')); if (!$d) mcp_err('目的地を1つ以上指定してください');
  $from = trim(isset($a['origin']) ? $a['origin'] : ''); $last = $d[count($d) - 1]; $mid = array_slice($d, 0, -1);
  if ($a['mode'] === '電車') { if ($from === '') mcp_err('出発駅を指定してください');
    return array('yahoo_transit_url' => 'https://transit.yahoo.co.jp/search/result?from=' . $enc($from) . '&to=' . $enc($last) . implode('', array_map(function ($v) use ($enc) { return '&via=' . $enc($v); }, array_slice($mid, 0, 3))) . '&type=1&ticket=ic') + (count($mid) > 3 ? array('note' => '経由できるのは3駅までです。4駅目以降は含まれていません') : array()); }
  if ($from === '') $from = mcp_cfg()['travelOrigin'];
  return array('origin' => $from, 'google_maps_url' => 'https://www.google.com/maps/dir/?api=1&travelmode=driving&origin=' . $enc($from) . '&destination=' . $enc($last) . ($mid ? '&waypoints=' . implode('%7C', array_map($enc, $mid)) : ''));
}

/* ---- 在庫。画面で表示OFFの間は、管理者パスワードの画面からしか使えないため、ここでは断る ---- */
function inv_need() { if (empty(mcp_cfg()['invOn'])) mcp_err('在庫管理は、画面で表示OFFになっているため使えません。管理者が修正モードで表示をONにすると使えます'); }
function inv_items() { inv_need(); $o = array(); foreach (mcp_api('inv_list')['items'] as $r) $o[$r['id']] = $r; return $o; }
function inv_item($id) { $l = inv_items(); if (!isset($l[$id])) mcp_err('商品が見つかりません'); return $l[$id]; }
function t_list_inventory($a) {
  $o = array(); foreach (inv_items() as $r) if (empty($a['query']) || mb_stripos($r['name'] . ' ' . $r['model'] . ' ' . $r['note'], $a['query']) !== false)
    $o[] = array('id' => $r['id'], 'name' => $r['name'], 'model' => $r['model'], 'quantity' => $r['qty'], 'note' => $r['note'], 'updated_at' => mcp_time($r['updated_at']));
  return r_page($o, $a);
}
function inv_label($k) { $m = array('out' => '持ち出し', 'return' => '返却', 'use' => '使用', 'init' => '初期登録', 'adjust' => '調整'); return isset($m[$k]) ? $m[$k] : $k; }
function t_get_inventory_history($a) {
  $it = inv_items(); if (isset($a['id'])) inv_item($a['id']); $o = array();
  foreach (mcp_api('inv_history', isset($a['id']) ? array('item_id' => $a['id']) : array())['logs'] as $r) { $day = date('Y-m-d', (int)($r['created_at'] / 1000));
    if (!empty($a['from']) && $day < $a['from'] || !empty($a['to']) && $day > $a['to']) continue;
    $o[] = array('log_id' => $r['id'], 'at' => mcp_time($r['created_at']), 'item_id' => $r['item_id'], 'item' => isset($it[$r['item_id']]) ? $it[$r['item_id']]['name'] : null, 'action' => inv_label($r['action']), 'quantity' => $r['qty'], 'balance' => $r['balance'], 'person' => $r['person'], 'note' => $r['note']); }
  return r_page($o, $a);
}

/* ---- 利用者・設定 ---- */
function cat_names($ids) { $t = n_tree(); $o = array(); foreach ($ids as $i) if (isset($t['by'][$i])) $o[] = array('id' => $i, 'title' => $t['by'][$i]['title']); return $o; }
function t_get_my_profile() {
  $u = Ctx::$user; return array('id' => $u['username'], 'name' => $u['name'], 'is_admin' => $u['is_admin'], 'categories' => $u['is_admin'] ? 'すべて' : cat_names($u['allowed']),
    'can_use_transport' => trip_ok(), 'can_use_inventory' => !empty(mcp_cfg()['invOn']), 'allowed_scopes' => Ctx::$scopes);
}
function t_list_users($a) { $o = array(); foreach (mcp_api('users_list')['users'] as $u) $o[] = array('id' => $u['username'], 'name' => $u['name'], 'is_admin' => $u['isAdmin'], 'categories' => $u['isAdmin'] ? 'すべて' : cat_names($u['allowed']), 'version' => u_ver($u)); return r_page($o, $a); }
function t_list_backups($a) { $o = array(); foreach (mcp_api('backup_list')['items'] as $b) $o[] = array('name' => $b['name'], 'date' => $b['date'], 'size_bytes' => $b['size'], 'created_at' => mcp_time($b['created_at'])); foreach (bk_own() as $b) $o[] = $b; return array('mode' => mcp_cfg()['backupMode'] === 'cron' ? 'サーバーのcron' : 'アプリを開いたとき') + r_page($o, $a); }

function tools_read() {
  $id = p_s('項目ID', 40); $pg = p_page();
  $T = function ($n, $t, $d, $p = array(), $r = array(), $x = array()) { return array('name' => $n, 'title' => $t, 'desc' => $d, 'props' => $p, 'required' => $r, 'scope' => 'read', 'fn' => 't_' . $n) + $x; };
  return array(
    $T('list_categories', 'マニュアルの一覧', '大項目・中項目・小項目の一覧を、階層と並び順つきで返します。', array('id' => p_s('この項目の下だけを返す（省略すると全体）', 40), 'depth' => p_i('何段目まで返すか（既定3）', 1, 20)) + $pg),
    $T('search_manual', 'マニュアルを探す', 'キーワードなどでマニュアルを探します。空白で区切ると、すべての語を含む項目を探します。本文は get_manual_item で読んでください。',
      array('query' => p_s('キーワード'), 'category_id' => p_s('この項目の配下だけを探す（項目ID）', 40), 'author' => p_s('登録・更新・追記した人の名前の一部'), 'from' => p_d('最後に更新された日の範囲の開始'), 'to' => p_d('最後に更新された日の範囲の終わり')) + $pg),
    $T('get_manual_item', 'マニュアルを読む', '1件の本文、画像の名称、添付ファイル名、記入欄、ロックの有無、更新日時、登録者名を返します。変更に使う version も返します。', array('id' => $id, 'html' => p_b('本文を、飾りつきのHTMLで返す（本文を書き直すときに使う）'), 'body_offset' => p_i('長い本文の続き（next_body_offset の値）')), array('id')),
    $T('list_manual_history', 'マニュアルの履歴', '新規登録・更新・追記の履歴を、新しい順に返します。', array('kind' => p_e('種類', array('新規', '更新', '追記'))) + $pg),
    $T('list_pins', 'ピン留めの一覧', 'ピン留めされた項目を返します（全端末で共有）。'),
    $T('get_report_sample', '報告書の記入例', '作業完了報告書と保守サービス報告書（白伝票）の記入例を返します。', array('form' => p_e('b＝作業報告書・B、haku＝白伝票（省略すると両方）', array('b', 'haku')))),
    $T('search_transport_expenses', '交通費を探す', '交通費の記録を探します。一般の利用者は自分の記録だけ、管理者は全員の記録が対象です。金額は円です。', trip_filter() + $pg),
    $T('get_transport_expense', '交通費を1件見る', '交通費1件のすべての項目を返します。', array('id' => p_s('交通費の記録ID', 40)), array('id')),
    $T('summarize_transport_expenses', '交通費を集計する', '交通費を月別・店舗別・移動手段別・利用者別に集計します。金額は円です。', array('group_by' => p_e('まとめ方（既定は月）', array('月', '店舗', '移動手段', '利用者'))) + trip_filter() + $pg),
    $T('get_route_links', '経路のリンク', 'Googleマップ（車）かYahoo!路線（電車）で距離や運賃を調べるためのリンクを作ります。距離や運賃そのものは返しません。',
      array('mode' => p_e('移動手段', array('車', '電車')), 'origin' => p_s('出発地点・出発駅（車で省略すると会社）'), 'destinations' => array('type' => 'array', 'description' => '目的地または到着駅（順番どおり、最大5）', 'items' => p_s('住所・駅名'), 'maxItems' => 5)), array('mode', 'destinations')),
    $T('list_inventory', '在庫の一覧', '商品名、型番、現在の個数、メモを返します。', array('query' => p_s('商品名・型番・メモの一部')) + $pg),
    $T('get_inventory_history', '在庫の履歴', '持ち出し・返却・使用などの履歴を、新しい順に返します。', array('id' => p_s('商品ID（省略すると全商品）', 40), 'from' => p_d('開始日'), 'to' => p_d('終了日')) + $pg),
    $T('get_my_profile', '自分の情報', 'ログイン中のIDの名前、権限、見られる大項目を返します。'),
    $T('list_users', '利用者の一覧', '利用者のID、名前、管理者かどうか、見られる大項目を返します。管理者だけが使えます。', $pg, array(), array('scope' => 'admin', 'ro' => 1, 'admin' => 1)),
    $T('list_backups', 'バックアップの一覧', '自動バックアップと、AIからの置き換え・復元・初期化の前に取ったバックアップ（mcp-before-）の日付と大きさを返します（中身は返しません）。管理者だけが使えます。', $pg, array(), array('scope' => 'admin', 'ro' => 1, 'admin' => 1)),
  );
}
