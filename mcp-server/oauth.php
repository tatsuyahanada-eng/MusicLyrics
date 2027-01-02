<?php
/* OAuth 2.0（認可コード＋PKCE S256、DCR、更新用トークンの切り替え）。
   ログインは「ユーザー権限」に登録されたIDとパスワードだけ。管理者パスワード（ADMIN_PW）は使えない。 */
if (!defined('CBC_MCP')) exit;

function oauth_scopes() {
  return array('read' => '見る（検索・一覧・集計）', 'write' => '登録・変更・削除（画面で編集できる範囲だけ）', 'admin' => '管理者の操作（管理者のIDのときだけ）');
}
function oauth_redirects() {
  $l = array('https://claude.ai/api/mcp/auth_callback');
  foreach (explode(',', MCP_EXTRA_REDIRECTS) as $u) if (trim($u) !== '') $l[] = trim($u);
  return $l;
}
function oauth_resource_metadata() {
  mcp_json(array('resource' => MCP_RESOURCE, 'authorization_servers' => array(MCP_BASE_URL),
    'scopes_supported' => array_keys(oauth_scopes()), 'bearer_methods_supported' => array('header'), 'resource_name' => 'Case By Case'));
}
function oauth_server_metadata_array() {
  return array('issuer' => MCP_BASE_URL,
    'authorization_endpoint' => MCP_RESOURCE . '/authorize', 'token_endpoint' => MCP_RESOURCE . '/token',
    'registration_endpoint' => MCP_RESOURCE . '/register', 'revocation_endpoint' => MCP_RESOURCE . '/revoke',
    'scopes_supported' => array_keys(oauth_scopes()), 'response_types_supported' => array('code'),
    'grant_types_supported' => array('authorization_code', 'refresh_token'),
    'token_endpoint_auth_methods_supported' => array('none'), 'code_challenge_methods_supported' => array('S256'));
}
/* /casebycase/.well-known/openid-configuration として公開する。ドメイン直下に何も置かずに見つけてもらうため、
   この形式で必須の項目も入れる（IDトークンは発行しないので、鍵の一覧は空） */
function oauth_server_metadata() {
  mcp_json(oauth_server_metadata_array() + array('jwks_uri' => MCP_RESOURCE . '/jwks', 'subject_types_supported' => array('public'), 'id_token_signing_alg_values_supported' => array('RS256')));
}

function oauth_fail($code, $desc, $http = 400) { mcp_json(array('error' => $code, 'error_description' => $desc), $http); }

function oauth_register() {
  if ($_SERVER['REQUEST_METHOD'] !== 'POST') oauth_fail('invalid_request', 'POST で送ってください', 405);
  if (!MCP_ENABLED || mcp_limited('reg:' . mcp_ip(), 60)) oauth_fail('temporarily_unavailable', '時間をおいて試してください', 429);
  mcp_count('reg:' . mcp_ip(), 60);
  $d = json_decode((string)file_get_contents('php://input', false, null, 0, 20000), true);
  $uris = is_array($d) && isset($d['redirect_uris']) && is_array($d['redirect_uris']) ? array_values($d['redirect_uris']) : array();
  if (!$uris) oauth_fail('invalid_redirect_uri', 'redirect_uris が必要です');
  foreach ($uris as $u) if (!is_string($u) || !in_array($u, oauth_redirects(), true)) oauth_fail('invalid_redirect_uri', '許可されていない戻り先です');
  $name = isset($d['client_name']) && is_string($d['client_name']) ? trim(preg_replace('/[\x00-\x1f\x7f]+/u', ' ', $d['client_name'])) : '';
  $name = $name === '' ? '名前のない接続元' : mb_substr($name, 0, 100);
  $id = 'cbc_' . mcp_rand(18); $now = mcp_now();
  // 使われていない古い登録を片づける
  mcp_q('DELETE FROM mcp_clients WHERE created_at < ? AND client_id NOT IN (SELECT client_id FROM mcp_tokens)', array($now - 30 * 86400000));
  mcp_q('INSERT INTO mcp_clients (client_id, name, redirects, created_at) VALUES (?,?,?,?)', array($id, $name, mcp_enc($uris), $now));
  mcp_json(array('client_id' => $id, 'client_id_issued_at' => (int)($now / 1000), 'client_name' => $name, 'redirect_uris' => $uris,
    'grant_types' => array('authorization_code', 'refresh_token'), 'response_types' => array('code'), 'token_endpoint_auth_method' => 'none'), 201);
}

function oauth_page($title, $html, $code = 200, $formTo = '') {
  http_response_code($code);
  header('Content-Type: text/html; charset=utf-8'); header('Cache-Control: no-store');
  header('X-Frame-Options: DENY'); header('Referrer-Policy: no-referrer'); header('X-Content-Type-Options: nosniff');
  header("Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'self' " . $formTo);
  echo '<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>' . mcp_h($title) . '</title><style>'
    . 'body{margin:0;background:#0a1420;color:#d8f3f4;font:15px/1.7 system-ui,"Yu Gothic",Meiryo,sans-serif}main{max-width:420px;margin:6vh auto;padding:22px;border:1px solid #1f5a60;border-radius:8px;background:#0d1d2b}'
    . 'h1{font-size:18px;margin:0 0 12px;color:#3fe0e0}label{display:block;margin:12px 0}input[type=text],input[type=password]{box-sizing:border-box;width:100%;margin-top:4px;padding:10px;font-size:16px;color:#d8f3f4;background:#04101a;border:1px solid #2b6e74;border-radius:5px}'
    . '.b{display:flex;gap:10px;margin-top:18px}button{flex:1;padding:11px;font-size:15px;border-radius:5px;border:1px solid #2b6e74;background:transparent;color:#d8f3f4;cursor:pointer}button.p{background:#3fe0e0;color:#04101a;font-weight:700}button:focus-visible,input:focus-visible{outline:2px solid #3fe0e0;outline-offset:2px}'
    . '.e{color:#ff8c9a}dl{margin:0}dt{font-size:12px;color:#9fb4bd}dd{margin:0 0 8px;overflow-wrap:anywhere}.c{margin:6px 0}</style><main>' . $html . '</main></html>';
  exit;
}
function mcp_h($s) { return htmlspecialchars((string)$s, ENT_QUOTES, 'UTF-8'); }

/* IDとパスワードを確かめる。戻り値：array(利用者 または null, エラー文) */
function oauth_check_login($id, $pw) {
  $kU = 'login:u:' . mb_strtolower($id); $kI = 'login:ip:' . mcp_ip();
  if (mcp_limited($kU, 5) || mcp_limited($kI, 30)) return array(null, 'ログインの失敗が続いたため、しばらく使えません。15分ほどおいて試してください。');
  mcp_count($kU, 15); mcp_count($kI, 15); // 先に数える（同時に大量に試されても上限を超えないように）
  $u = $id === '' ? null : mcp_user($id);
  // IDが無い場合も同じだけ時間をかけ、IDの有無を悟られないようにする
  $okPw = password_verify($pw, $u ? $u['hash'] : '$2y$10$SQMwQekXwz65ePvmZql0XOBhTBR5wnbVbFRsadotui52L82C9re2e');
  if (!$u || !$okPw) return array(null, 'IDまたはパスワードが違います。（管理者パスワードではログインできません）');
  mcp_reset($kU); mcp_uncount($kI); // 回線全体の回数は、自分のIDで成功しても0に戻さない
  return array($u, '');
}

function oauth_authorize() {
  if (!MCP_ENABLED) oauth_page('停止中', '<h1>接続は停止中です</h1><p>担当者にお問い合わせください。</p>', 503);
  $post = $_SERVER['REQUEST_METHOD'] === 'POST';
  $in = $post ? $_POST : $_GET;
  $g = function ($k) use ($in) { return isset($in[$k]) && is_string($in[$k]) ? $in[$k] : ''; };
  // 接続元と戻り先が確認できないうちは、絶対に転送しない
  $c = mcp_q('SELECT client_id, name, redirects FROM mcp_clients WHERE client_id = ?', array($g('client_id')))->fetch();
  $reg = $c ? json_decode($c['redirects'], true) : array();
  $redir = $g('redirect_uri');
  if (!$c || !in_array($redir, $reg, true) || !in_array($redir, oauth_redirects(), true))
    oauth_page('接続できません', '<h1>接続できません</h1><p>接続元の登録か戻り先を確認できませんでした。Claudeの画面でコネクタをいったん削除し、追加し直してください。</p>', 400);
  $p = parse_url($redir); $host = $p['host']; $origin = $p['scheme'] . '://' . $host . (isset($p['port']) ? ':' . $p['port'] : '');
  $back = function ($q) use ($redir, $g) {
    if ($g('state') !== '') $q['state'] = $g('state');
    $q['iss'] = MCP_BASE_URL;
    header('Cache-Control: no-store');
    header('Location: ' . $redir . (strpos($redir, '?') === false ? '?' : '&') . http_build_query($q), true, 302); exit;
  };
  if ($g('response_type') !== 'code') $back(array('error' => 'unsupported_response_type'));
  if ($g('code_challenge_method') !== 'S256' || !preg_match('/^[A-Za-z0-9_-]{43}$/', $g('code_challenge'))) $back(array('error' => 'invalid_request', 'error_description' => 'PKCE (S256) is required'));
  if ($g('resource') !== '' && rtrim($g('resource'), '/') !== MCP_RESOURCE) $back(array('error' => 'invalid_target'));
  $known = array_keys(oauth_scopes());
  $want = array_values(array_intersect($known, preg_split('/\s+/', $g('scope'), -1, PREG_SPLIT_NO_EMPTY)));
  if (!$want) $want = $known;
  if ($post && $g('deny') !== '') $back(array('error' => 'access_denied'));

  $err = '';
  if ($post) {
    $id = trim($g('login_id')); $pw = $g('login_pw');
    list($u, $err) = oauth_check_login($id, $pw);
    if ($u) {
      $sel = isset($_POST['grant']) && is_array($_POST['grant']) ? $_POST['grant'] : array();
      $sc = array('read');
      if (in_array('write', $want, true) && in_array('write', $sel, true)) $sc[] = 'write';
      if (in_array('admin', $want, true) && in_array('admin', $sel, true) && $u['is_admin']) $sc[] = 'admin';
      $code = mcp_rand();
      mcp_q('DELETE FROM mcp_codes WHERE expires_at < ?', array(mcp_now() - 3600000));
      mcp_q('INSERT INTO mcp_codes (code_hash, client_id, username, scope, redirect_uri, challenge, pw_mark, expires_at) VALUES (?,?,?,?,?,?,?,?)',
        array(mcp_hash($code), $c['client_id'], $u['username'], implode(' ', $sc), $redir, $g('code_challenge'), $u['pw_mark'], mcp_now() + 300000));
      Ctx::$user = $u; Ctx::$client = $c['name']; mcp_log('login', 'ok', '', '接続を許可（' . implode(' ', $sc) . '）');
      $back(array('code' => $code));
    }
  }
  $hid = '';
  foreach (array('response_type', 'client_id', 'redirect_uri', 'state', 'scope', 'code_challenge', 'code_challenge_method', 'resource') as $k)
    $hid .= '<input type="hidden" name="' . $k . '" value="' . mcp_h($g($k)) . '">';
  $chk = '';
  foreach (oauth_scopes() as $k => $label) if (in_array($k, $want, true) || $k === 'read')
    $chk .= '<div class="c"><label style="margin:0"><input type="checkbox" name="grant[]" value="' . $k . '" checked' . ($k === 'read' ? ' disabled' : '') . '> ' . mcp_h($label) . '</label></div>';
  oauth_page('Case By Case への接続', '<h1>Case By Case への接続</h1><dl><dt>接続元</dt><dd>' . mcp_h($c['name']) . '</dd><dt>許可したあとに戻る先</dt><dd>' . mcp_h($host) . '</dd></dl>'
    . ($err !== '' ? '<p class="e" role="alert">' . mcp_h($err) . '</p>' : '')
    . '<form method="post" action="' . mcp_h(MCP_RESOURCE . '/authorize') . '">' . $hid
    . '<p style="margin:10px 0 2px">許可する内容</p>' . $chk
    . '<label>ID<input type="text" name="login_id" autocomplete="username" autocapitalize="none" required maxlength="64"></label>'
    . '<label>パスワード<input type="password" name="login_pw" autocomplete="current-password" required maxlength="200"></label>'
    . '<div class="b"><button type="submit" class="p">ログインして許可</button><button type="submit" name="deny" value="1" formnovalidate>許可しない</button></div></form>', $err !== '' ? 401 : 200, $origin);
}

function oauth_issue($family, $client, $user, $scope, $mark) {
  $a = 'cbca_' . mcp_rand(); $r = 'cbcr_' . mcp_rand(); $now = mcp_now();
  foreach (array(array($a, 'access', 3600000), array($r, 'refresh', 30 * 86400000)) as $t)
    mcp_q('INSERT INTO mcp_tokens (token_hash, kind, family, client_id, username, scope, pw_mark, created_at, expires_at) VALUES (?,?,?,?,?,?,?,?,?)',
      array(mcp_hash($t[0]), $t[1], $family, $client, $user, $scope, $mark, $now, $now + $t[2]));
  mcp_json(array('access_token' => $a, 'token_type' => 'Bearer', 'expires_in' => 3600, 'refresh_token' => $r, 'scope' => $scope), 200, array('Pragma: no-cache'));
}
function oauth_token() {
  if ($_SERVER['REQUEST_METHOD'] !== 'POST') oauth_fail('invalid_request', 'POST で送ってください', 405);
  if (!MCP_ENABLED) oauth_fail('temporarily_unavailable', '停止中です', 503);
  $g = function ($k) { return isset($_POST[$k]) && is_string($_POST[$k]) ? $_POST[$k] : ''; };
  if ($g('resource') !== '' && rtrim($g('resource'), '/') !== MCP_RESOURCE) oauth_fail('invalid_target', 'resource が違います');
  $now = mcp_now();
  mcp_q('DELETE FROM mcp_tokens WHERE expires_at < ?', array($now - 86400000));
  if ($g('grant_type') === 'authorization_code') {
    $h = mcp_hash($g('code'));
    $c = mcp_q('SELECT * FROM mcp_codes WHERE code_hash = ?', array($h))->fetch();
    if (!$c) oauth_fail('invalid_grant', '認可コードが無効です');
    if (!mcp_q('UPDATE mcp_codes SET used = 1 WHERE code_hash = ? AND used = 0', array($h))->rowCount()) {
      mcp_q('DELETE FROM mcp_tokens WHERE family = ?', array($h)); // 使い回しは漏えいの疑いがあるため、発行済みも無効にする
      oauth_fail('invalid_grant', '認可コードは使用済みです');
    }
    $v = $g('code_verifier');
    $u = mcp_user($c['username']);
    if ((int)$c['expires_at'] < $now || !hash_equals($c['client_id'], $g('client_id')) || !hash_equals($c['redirect_uri'], $g('redirect_uri'))
      || !preg_match('/^[A-Za-z0-9._~-]{43,128}$/', $v) || !hash_equals($c['challenge'], rtrim(strtr(base64_encode(hash('sha256', $v, true)), '+/', '-_'), '='))
      || !$u || !hash_equals($c['pw_mark'], $u['pw_mark'])) oauth_fail('invalid_grant', '認可コードを確認できませんでした');
    oauth_issue($h, $c['client_id'], $c['username'], $c['scope'], $c['pw_mark']);
  }
  if ($g('grant_type') === 'refresh_token') {
    $h = mcp_hash($g('refresh_token'));
    $t = mcp_q("SELECT * FROM mcp_tokens WHERE token_hash = ? AND kind = 'refresh'", array($h))->fetch();
    if (!$t || (int)$t['expires_at'] < $now || !hash_equals($t['client_id'], $g('client_id'))) oauth_fail('invalid_grant', '更新用トークンが無効です');
    $u = mcp_user($t['username']);
    if (!$u || !hash_equals($t['pw_mark'], $u['pw_mark'])) { mcp_q('DELETE FROM mcp_tokens WHERE family = ?', array($t['family'])); oauth_fail('invalid_grant', '利用者の情報が変わりました。ログインし直してください'); }
    if (!mcp_q('UPDATE mcp_tokens SET used_at = ? WHERE token_hash = ? AND used_at = 0', array($now, $h))->rowCount()) {
      // 通信の再送（直後の重複）は断るだけ。時間がたってからの使い回しは、この接続をすべて無効にする
      if ((int)$t['used_at'] > 0 && $now - (int)$t['used_at'] > 60000) mcp_q('DELETE FROM mcp_tokens WHERE family = ?', array($t['family']));
      oauth_fail('invalid_grant', '更新用トークンは使用済みです');
    }
    $sc = explode(' ', $t['scope']);
    if ($g('scope') !== '') $sc = array_values(array_intersect($sc, explode(' ', $g('scope'))));
    if (!$sc) oauth_fail('invalid_scope', '許可されていない範囲です');
    oauth_issue($t['family'], $t['client_id'], $t['username'], implode(' ', $sc), $t['pw_mark']);
  }
  oauth_fail('unsupported_grant_type', '対応していない grant_type です');
}
function oauth_revoke() {
  $tok = isset($_POST['token']) && is_string($_POST['token']) ? $_POST['token'] : '';
  $t = mcp_q('SELECT family FROM mcp_tokens WHERE token_hash = ?', array(mcp_hash($tok)))->fetch();
  if ($t) mcp_q('DELETE FROM mcp_tokens WHERE family = ?', array($t['family']));
  mcp_json(new stdClass());
}

/* Authorization ヘッダーを読む（サーバーの設定で名前が変わって届く場合も拾う） */
function oauth_bearer() {
  $v = '';
  foreach (array('HTTP_AUTHORIZATION', 'REDIRECT_HTTP_AUTHORIZATION', 'REDIRECT_REDIRECT_HTTP_AUTHORIZATION') as $k) if (!empty($_SERVER[$k])) { $v = $_SERVER[$k]; break; }
  if ($v === '' && function_exists('getallheaders')) foreach (getallheaders() as $k => $x) if (strtolower($k) === 'authorization') $v = $x;
  return preg_match('/^Bearer\s+(\S+)$/i', trim($v), $m) ? $m[1] : '';
}
/* トークンを確かめ、利用者の今の権限を Ctx に入れる。だめなら 401 */
function oauth_require() {
  $tok = oauth_bearer();
  $deny = function ($err) {
    mcp_json(array('error' => $err !== '' ? $err : 'unauthorized'), 401,
      array('WWW-Authenticate: Bearer resource_metadata="' . MCP_RESOURCE . '/resource-metadata"' . ($err !== '' ? ', error="' . $err . '"' : '')));
  };
  if ($tok === '') $deny('');
  $t = mcp_q("SELECT t.*, c.name AS cname FROM mcp_tokens t LEFT JOIN mcp_clients c ON c.client_id = t.client_id WHERE t.token_hash = ? AND t.kind = 'access'", array(mcp_hash($tok)))->fetch();
  if (!$t || (int)$t['expires_at'] < mcp_now()) $deny('invalid_token');
  $u = mcp_user($t['username']);
  if (!$u || !hash_equals($t['pw_mark'], $u['pw_mark'])) $deny('invalid_token');
  Ctx::$user = $u; Ctx::$client = (string)$t['cname']; Ctx::$family = $t['family'];
  Ctx::$scopes = array_values(array_filter(explode(' ', $t['scope']), function ($s) use ($u) { return $s !== 'admin' || $u['is_admin']; }));
}
