<?php
/* 一時リンクのページ。ツールを呼んだ人と同じIDでログインした人だけが、10分以内に1回だけ実行できる。 */
if (!defined('CBC_MCP')) exit;

// Referrer-Policy は same-origin。no-referrer にすると、自分のページからの送信でも Origin が null になり、送信元を確かめられない
function page_out($title, $html, $code = 200) {
  http_response_code($code); $v = substr(sha1(MCP_VERSION . filemtime(__DIR__ . '/page.js') . filemtime(dirname(__DIR__) . '/manual.js')), 0, 12);
  foreach (array('Content-Type: text/html; charset=utf-8', 'Cache-Control: no-store', 'X-Frame-Options: DENY', 'Referrer-Policy: same-origin', 'X-Content-Type-Options: nosniff',
    "Content-Security-Policy: default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'") as $h) header($h);
  echo '<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>' . mcp_h($title) . '</title><style>'
    . 'body{margin:0;padding:0 14px;background:#0a1420;color:#d8f3f4;font:15px/1.7 system-ui,"Yu Gothic",Meiryo,sans-serif}main{box-sizing:border-box;max-width:520px;margin:6vh auto;padding:22px;border:1px solid #1f5a60;border-radius:8px;background:#0d1d2b}'
    . 'h1{font-size:18px;margin:0 0 12px;color:#3fe0e0}label{display:block;margin:12px 0}input{box-sizing:border-box;width:100%;margin-top:4px;padding:10px;font-size:16px;color:#d8f3f4;background:#04101a;border:1px solid #2b6e74;border-radius:5px}'
    . 'button{width:100%;margin-top:14px;padding:11px;font-size:15px;border-radius:5px;border:1px solid #2b6e74;background:#3fe0e0;color:#04101a;font-weight:700;cursor:pointer}button:disabled{opacity:.5;cursor:default}button:focus-visible,input:focus-visible,a:focus-visible{outline:2px solid #3fe0e0;outline-offset:2px}'
    . '.e{color:#ff8c9a}.ok{color:#38d39f;font-weight:700}a{color:#3fe0e0}dl{margin:0}dt{font-size:12px;color:#9fb4bd}dd{margin:0 0 8px;overflow-wrap:anywhere;white-space:pre-wrap}li{margin:4px 0;overflow-wrap:anywhere}#msg:empty,#prev:empty{display:none}</style><main>' . $html . '</main>'
    . '<script src="' . mcp_h(page_path('/vendor/xlsx.full.min.js')) . '"></script><script src="' . mcp_h(page_path('/mcp/page.js?v=' . $v)) . '"></script></html>';
  exit;
}
function page_path($p) { return rtrim((string)parse_url(MCP_BASE_URL, PHP_URL_PATH), '/') . $p; }
function page_end($m, $code = 410) { page_out('一時リンク', '<h1>このリンクは使えません</h1><p>' . mcp_h($m) . '</p><p>必要なときは、Claudeにもう一度頼んでください。</p>', $code); }

function page_action() {
  if (!MCP_ENABLED) page_end('接続は停止中です。', 503);
  $post = $_SERVER['REQUEST_METHOD'] === 'POST'; $ajax = isset($_SERVER['HTTP_X_CBC_ACTION']);
  if ($post && !$_POST && (int)(isset($_SERVER['CONTENT_LENGTH']) ? $_SERVER['CONTENT_LENGTH'] : 0) > 0) mcp_json(array('ok' => false, 'error' => 'ファイルが大きすぎます（サーバーの上限を超えています）'), 413);
  $tok = isset($_GET['t']) && is_string($_GET['t']) ? $_GET['t'] : '';
  $a = mcp_q('SELECT * FROM mcp_actions WHERE token_hash = ?', array(mcp_hash($tok)))->fetch();
  $bad = !$a ? 'リンクが正しくありません。' : ($a['status'] !== 'pending' ? 'このリンクは、すでに使われています。' : ((int)$a['expires_at'] < mcp_now() ? '期限（10分）が切れています。' : ''));
  if ($bad !== '') { if ($ajax) mcp_json(array('ok' => false, 'over' => true, 'error' => $bad), 410); page_end($bad); }
  $kind = act_kinds()[$a['kind']]; $d = json_decode($a['params'], true); $ck = 'cbc_act_' . substr($a['id'], 1, 8);
  $c = isset($_COOKIE[$ck]) && is_string($_COOKIE[$ck]) ? $_COOKIE[$ck] : ''; $u = null;
  if ($c !== '' && (string)$a['page_hash'] !== '' && hash_equals($a['page_hash'], mcp_hash($c))) $u = mcp_user($a['username']);
  $url = page_path('/mcp/action?t=' . rawurlencode($tok));
  if ($post && isset($_SERVER['HTTP_ORIGIN'])) { $p = parse_url(MCP_BASE_URL); if ($_SERVER['HTTP_ORIGIN'] !== $p['scheme'] . '://' . $p['host'] . (isset($p['port']) ? ':' . $p['port'] : '')) mcp_json(array('ok' => false, 'error' => '送信元が正しくありません'), 403); }

  if (!$u) { // 操作の内容は、本人と確かめるまで見せない
    if ($ajax) mcp_json(array('ok' => false, 'over' => true, 'error' => 'ログインが切れました。ページを開き直してください'), 401);
    $err = '';
    if ($post) {
      $g = function ($k) { return isset($_POST[$k]) && is_string($_POST[$k]) ? $_POST[$k] : ''; };
      list($l, $err) = oauth_check_login(trim($g('login_id')), $g('login_pw'));
      if ($l && $l['username'] !== $a['username']) $err = 'このリンクは、別のIDの人のために作られたものです。';
      elseif ($l) {
        $n = mcp_rand(); mcp_q('UPDATE mcp_actions SET page_hash = ? WHERE id = ?', array(mcp_hash($n), $a['id']));
        setcookie($ck, $n, array('expires' => (int)($a['expires_at'] / 1000), 'path' => page_path('/mcp'), 'secure' => strpos(MCP_BASE_URL, 'https:') === 0, 'httponly' => true, 'samesite' => 'Strict'));
        header('Cache-Control: no-store'); header('Location: ' . $url, true, 303); exit;
      }
    }
    page_out('ログイン', '<h1>本人の確認</h1><p>Claudeから頼んだ操作を続けるため、Case By Case のIDとパスワードを入れてください。</p>' . ($err !== '' ? '<p class="e" role="alert">' . mcp_h($err) . '</p>' : '')
      . '<form method="post" action="' . mcp_h($url) . '"><label>ID<input type="text" name="login_id" autocomplete="username" autocapitalize="none" required maxlength="64"></label><label>パスワード<input type="password" name="login_pw" autocomplete="current-password" required maxlength="200"></label><button type="submit">ログイン</button></form>', $err !== '' ? 401 : 200);
  }
  Ctx::$user = $u; Ctx::$client = (string)$a['client_name']; Ctx::$family = $a['family']; Ctx::$scopes = array('read', 'write', 'admin'); $csrf = mcp_hash('csrf:' . $c);
  if ($kind[2] && !$u['is_admin']) { if ($ajax) mcp_json(array('ok' => false, 'error' => 'この操作は管理者だけができます'), 403); page_end('この操作は管理者だけができます。', 403); }

  if ($post) {
    $in = array('newpw' => '', 'newpw2' => '', 'curpw' => '', 'adminpw' => '', 'lockpw' => ''); foreach ($_POST as $k => $v) if (is_string($v)) $in[$k] = $v;
    if (!$ajax || !isset($in['csrf']) || !hash_equals($csrf, $in['csrf'])) mcp_json(array('ok' => false, 'error' => 'ページを開き直してください'), 403);
    if (!mcp_q("UPDATE mcp_actions SET status = 'running' WHERE id = ? AND status = 'pending' AND expires_at > ?", array($a['id'], mcp_now()))->rowCount()) mcp_json(array('ok' => false, 'over' => true, 'error' => 'このリンクは、すでに使われたか、期限が切れています'), 410);
    @set_time_limit(230); ignore_user_abort(true); $err = '';
    try {
      list($msg, $data) = act_run($a['kind'], $d['p'], $in, $_FILES);
      mcp_q("UPDATE mcp_actions SET status = 'done', result = ?, page_hash = NULL WHERE id = ?", array($msg, $a['id']));
      mcp_json(array('ok' => true, 'message' => $msg, 'data' => $data));
    } catch (McpError $e) { $err = $e->getMessage(); }
    catch (Throwable $e) { error_log('[cbc-mcp] action ' . $a['kind'] . ': ' . $e->getMessage() . ' @' . basename($e->getFile()) . ':' . $e->getLine()); $err = 'サーバーでエラーが発生しました。変更が行われたか、画面で確認してください'; Ctx::$begun = true; }
    // まだ何も変えていない失敗（パスワード違いなど）は、5回までやり直せる
    $over = Ctx::$begun || (int)$a['attempts'] >= 4;
    mcp_q('UPDATE mcp_actions SET status = ?, attempts = attempts + 1, result = ? WHERE id = ?', array($over ? 'failed' : 'pending', $err, $a['id']));
    mcp_log($a['kind'], 'error', '', $err);
    mcp_json(array('ok' => false, 'over' => $over, 'error' => $err . ($over ? '（このリンクはもう使えません）' : '')), 400);
  }

  $dl = ''; foreach ($d['show'] as $k => $v) $dl .= '<dt>' . mcp_h($k) . '</dt><dd>' . mcp_h($v) . '</dd>';
  $f = $kind[3]; if ($a['kind'] === 'restore_backup' && !isset($d['p']['name'])) $f[] = 'json'; if ($a['kind'] === 'set_view_lock' && $d['p']['action'] === '解除') $f = array();
  $pw = function ($n, $l, $ac) { return '<label>' . $l . '<input type="password" name="' . $n . '" autocomplete="' . $ac . '" required maxlength="200"></label>'; };
  $fl = function ($acc, $l) { return '<label>' . $l . '<input type="file" name="file" accept="' . $acc . '" required></label>'; }; $h = '';
  foreach ($f as $k) switch ($k) {
    case 'adminpw': $h .= $pw('adminpw', '管理者パスワード', 'off'); break;
    case 'lockpw': $h .= $pw('lockpw', '閲覧パスワード', 'off'); break;
    case 'curpw': $h .= $pw('curpw', '今のパスワード', 'current-password'); break;
    case 'newpw': $h .= $pw('newpw', '新しいパスワード', 'new-password') . $pw('newpw2', '新しいパスワード（確認）', 'new-password'); break;
    case 'file': $h .= $fl('.jpg,.jpeg,.png,.gif,.webp,.pdf,.txt,.csv,.zip,.doc,.docx,.xls,.xlsx,.ppt,.pptx', '追加するファイル（' . round((defined('UPLOAD_MAX_BYTES') ? UPLOAD_MAX_BYTES : 5242880) / 1048576, 1) . 'MBまで）') . '<label>画像の名称（任意）<input type="text" name="caption" maxlength="120"></label>'; break;
    case 'image': $h .= $fl('.jpg,.jpeg,.png,.gif,.webp', 'ロゴ画像'); break;
    case 'xlsx': $h .= $fl('.xlsx,.xls', 'Excelファイル'); break;
    case 'json': $h .= $fl('.json', 'バックアップのファイル（.json）'); break;
  }
  page_out($kind[0], '<h1>' . mcp_h($kind[0]) . '</h1><dl><dt>頼んだ人</dt><dd>' . mcp_h($u['name'] . '（' . $u['username'] . '）') . '</dd>' . $dl . '<dt>期限</dt><dd>' . mcp_h(mcp_time($a['expires_at'])) . ' まで・1回だけ</dd></dl>'
    . '<form id="act" data-kind="' . mcp_h($a['kind']) . '" data-url="' . mcp_h($url) . '" data-csrf="' . mcp_h($csrf) . '" data-user="' . mcp_h($u['name']) . '">' . $h . '<div id="prev"></div><button type="submit">' . mcp_h($kind[1]) . '</button></form><p id="msg" role="status"></p><ul id="links"></ul>');
}

/* ページの動き。Excelの変換とサンプルのデータは、画面の manual.js にある関数をそのまま取り出して使う（二重に持たない）。 */
function page_script() {
  header('Content-Type: application/javascript; charset=utf-8'); header('X-Content-Type-Options: nosniff'); header('Cache-Control: no-cache');
  $src = str_replace("\r\n", "\n", (string)file_get_contents(dirname(__DIR__) . '/manual.js')); $out = ''; $miss = array();
  foreach (array('uid', 'XLS_HIER', 'XLS_BODY', 'XLS_AUTHOR', 'TRIP_DOW') as $n) { if (preg_match('/^  const ' . $n . ' =.*?;\n/ms', $src, $m)) $out .= $m[0]; else $miss[] = $n; }
  foreach (array('seedData', 'htmlToPlain', 'treeToRowsMeta', 'maxDepth', 'countAll', 'fillAuthor', 'treeToOutlineAoa', 'outlineToTree', 'buildTemplateWorkbook', 'tripNormalizeDate', 'tripDowOf', 'tripRoute', 'tripLinesOf', 'tripExcel') as $n) {
    $i = strpos($src, "\n  function " . $n . '('); $e = $i === false ? false : strpos($src, "\n", $i + 1); if ($e === false) { $miss[] = $n; continue; }
    // 1行で書かれた関数はその行だけ、そうでなければ字下げ2つの閉じかっこまで
    if (substr(rtrim(substr($src, $i, $e - $i)), -1) !== '}') { $e = strpos($src, "\n  }\n", $i); if ($e === false) { $miss[] = $n; continue; } $e += 4; }
    $out .= substr($src, $i, $e - $i) . "\n";
  }
  echo "(function () {\n'use strict';\nconst MISSING = " . mcp_enc($miss) . ";\nlet tree = [], tripListData = [], session = null, tripMonth = '';\nconst xlsxOk = () => typeof XLSX !== 'undefined';\nconst tripMsg = () => {};\nconst tstr = () => tripMonth;\n" . $out . "\n" . file_get_contents(__DIR__ . '/page.js') . "\n})();\n";
  exit;
}
