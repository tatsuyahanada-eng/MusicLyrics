<?php
/* MCPサーバーの共通部品：設定・データベース・既存 api.php の呼び出し・記録。 */
if (!defined('CBC_MCP')) exit;

$mcpCfg = dirname(__DIR__) . '/config.php';
if (is_file($mcpCfg)) require_once $mcpCfg;
require_once dirname(__DIR__) . '/db.php';
require_once dirname(__DIR__) . '/backup.php';
date_default_timezone_set('Asia/Tokyo');

/* ---- 設定（変える場合は config.php に define を書く） ---- */
if (!defined('MCP_BASE_URL')) define('MCP_BASE_URL', 'https://welsysapp.com/casebycase'); // 末尾に / を付けない
if (!defined('MCP_INTERNAL_API')) define('MCP_INTERNAL_API', MCP_BASE_URL . '/api.php');
if (!defined('MCP_ENABLED')) define('MCP_ENABLED', true);           // false で接続をすべて止める
if (!defined('MCP_EXTRA_REDIRECTS')) define('MCP_EXTRA_REDIRECTS', ''); // 動作確認用の戻り先（カンマ区切り）
if (!defined('API_TOKEN')) define('API_TOKEN', '');

define('MCP_RESOURCE', MCP_BASE_URL . '/mcp');
define('MCP_VERSION', '1.0.1');

function mcp_now() { return (int) round(microtime(true) * 1000); }
function mcp_rand($bytes = 32) { return rtrim(strtr(base64_encode(random_bytes($bytes)), '+/', '-_'), '='); }
function mcp_hash($s) { return hash('sha256', (string)$s); }
function mcp_enc($v) { return json_encode($v, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE); }
function mcp_json($v, $code = 200, $headers = array()) {
  http_response_code($code);
  header('Content-Type: application/json; charset=utf-8');
  header('Cache-Control: no-store');
  header('X-Content-Type-Options: nosniff');
  foreach ($headers as $h) header($h);
  echo mcp_enc($v);
  exit;
}
function mcp_ip() { return isset($_SERVER['REMOTE_ADDR']) ? (string)$_SERVER['REMOTE_ADDR'] : ''; }

/* ---- データベース：既存の表は変えず、mcp_ で始まる表だけを追加する ---- */
function mcp_pdo() {
  static $ready = false;
  $pdo = cbc_pdo();
  if (!$ready) {
    try { $pdo->query('SELECT 1 FROM mcp_unlocks WHERE 1 = 0'); }
    catch (Throwable $e) { mcp_create_tables($pdo); }
    $ready = true;
  }
  return $pdo;
}
function mcp_create_tables($pdo) {
  $my = (defined('DB_DRIVER') ? DB_DRIVER : 'mysql') === 'mysql';
  $text = $my ? 'MEDIUMTEXT' : 'TEXT';
  $eng = $my ? ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci' : '';
  foreach (array(
    "mcp_clients (client_id VARCHAR(64) NOT NULL PRIMARY KEY, name VARCHAR(120) NULL, redirects $text NULL, created_at BIGINT NOT NULL DEFAULT 0)",
    "mcp_codes (code_hash VARCHAR(64) NOT NULL PRIMARY KEY, client_id VARCHAR(64) NOT NULL, username VARCHAR(64) NOT NULL, scope VARCHAR(120) NOT NULL, redirect_uri VARCHAR(255) NOT NULL, challenge VARCHAR(128) NOT NULL, pw_mark VARCHAR(64) NOT NULL, used INT NOT NULL DEFAULT 0, expires_at BIGINT NOT NULL DEFAULT 0)",
    "mcp_tokens (token_hash VARCHAR(64) NOT NULL PRIMARY KEY, kind VARCHAR(10) NOT NULL, family VARCHAR(64) NOT NULL, client_id VARCHAR(64) NOT NULL, username VARCHAR(64) NOT NULL, scope VARCHAR(120) NOT NULL, pw_mark VARCHAR(64) NOT NULL, used_at BIGINT NOT NULL DEFAULT 0, created_at BIGINT NOT NULL DEFAULT 0, expires_at BIGINT NOT NULL DEFAULT 0)",
    "mcp_log (id VARCHAR(40) NOT NULL PRIMARY KEY, created_at BIGINT NOT NULL DEFAULT 0, username VARCHAR(64) NULL, client_name VARCHAR(120) NULL, tool VARCHAR(60) NOT NULL, target VARCHAR(80) NULL, status VARCHAR(20) NOT NULL, summary VARCHAR(255) NULL, before_json $text NULL, after_json $text NULL, reverted_at BIGINT NOT NULL DEFAULT 0)",
    "mcp_limits (k VARCHAR(80) NOT NULL PRIMARY KEY, n INT NOT NULL DEFAULT 0, until_at BIGINT NOT NULL DEFAULT 0)",
    "mcp_actions (id VARCHAR(40) NOT NULL PRIMARY KEY, token_hash VARCHAR(64) NOT NULL, page_hash VARCHAR(64) NULL, username VARCHAR(64) NOT NULL, family VARCHAR(64) NOT NULL, client_name VARCHAR(120) NULL, kind VARCHAR(40) NOT NULL, params $text NULL, status VARCHAR(10) NOT NULL, attempts INT NOT NULL DEFAULT 0, result $text NULL, created_at BIGINT NOT NULL DEFAULT 0, expires_at BIGINT NOT NULL DEFAULT 0)",
    "mcp_unlocks (k VARCHAR(64) NOT NULL PRIMARY KEY, family VARCHAR(64) NOT NULL, node_id VARCHAR(40) NOT NULL, lock_mark VARCHAR(64) NOT NULL, until_at BIGINT NOT NULL DEFAULT 0)",
  ) as $t) $pdo->exec('CREATE TABLE IF NOT EXISTS ' . $t . $eng);
}
function mcp_q($sql, $args = array()) { $st = mcp_pdo()->prepare($sql); $st->execute($args); return $st; }

/* ---- 回数の制限（ログイン失敗・接続登録）。時間内に上限を超えたら true ---- */
function mcp_limited($key, $max) {
  $r = mcp_q('SELECT n, until_at FROM mcp_limits WHERE k = ?', array(mcp_hash($key)))->fetch();
  return $r && (int)$r['until_at'] > mcp_now() && (int)$r['n'] >= $max;
}
function mcp_count($key, $minutes) {
  $k = mcp_hash($key); $until = mcp_now() + $minutes * 60000;
  if (mcp_q('UPDATE mcp_limits SET n = n + 1 WHERE k = ? AND until_at > ?', array($k, mcp_now()))->rowCount()) return;
  mcp_q('DELETE FROM mcp_limits WHERE k = ? OR until_at < ?', array($k, mcp_now()));
  try { mcp_q('INSERT INTO mcp_limits (k, n, until_at) VALUES (?, 1, ?)', array($k, $until)); } catch (PDOException $e) {}
}
function mcp_uncount($key) { mcp_q('UPDATE mcp_limits SET n = n - 1 WHERE k = ? AND n > 0', array(mcp_hash($key))); }
function mcp_reset($key) { mcp_q('DELETE FROM mcp_limits WHERE k = ?', array(mcp_hash($key))); }

/* ---- 利用者。権限はトークンに固定せず、毎回この表から読む ---- */
function mcp_user($username) {
  $u = mcp_q('SELECT username, display_name, pass_hash, is_admin, allowed FROM users WHERE username = ?', array($username))->fetch();
  if (!$u || (string)$u['pass_hash'] === '') return null;
  $al = json_decode((string)$u['allowed'], true);
  return array(
    'username' => $u['username'], 'is_admin' => (int)$u['is_admin'] === 1, 'hash' => $u['pass_hash'],
    'name' => trim((string)$u['display_name']) !== '' ? trim((string)$u['display_name']) : $u['username'],
    'allowed' => is_array($al) ? array_values(array_filter($al, 'is_string')) : array(),
    'pw_mark' => mcp_hash('pw:' . $u['pass_hash']), // パスワードが変わったら接続を無効にするための印
  );
}

/* ---- 利用者に見せるエラー（ツールの結果として返す） ---- */
class McpError extends Exception {}
function mcp_err($m) { throw new McpError($m); }

/* ---- 1回の呼び出しの間だけ有効な情報 ---- */
class Ctx { public static $begun = false; public static $user; public static $scopes = array(); public static $client = ''; public static $sess = ''; public static $family = ''; public static $tree = null; public static $cfg = null; }

/* 既存の api.php を、その利用者としてサーバー内から呼ぶ。計算・検査・権限は画面と同じになる。
   ログインの行は数分で切れるものを1回の呼び出しの間だけ作り、終わったら消す。 */
function mcp_sess() {
  if (Ctx::$sess === '') {
    Ctx::$sess = bin2hex(random_bytes(24));
    mcp_q('INSERT INTO sessions (token, username, is_admin, created_at, expires_at) VALUES (?,?,?,?,?)',
      array(Ctx::$sess, Ctx::$user['username'], Ctx::$user['is_admin'] ? 1 : 0, mcp_now(), mcp_now() + 300000));
    // この接続で開いている項目（unlock_item）は、画面側の処理でも開いているものとして扱う
    $uk = array();
    if (Ctx::$family !== '' && function_exists('cbc_init_security')) foreach (mcp_q('SELECT node_id, lock_mark, until_at FROM mcp_unlocks WHERE family = ? AND until_at > ?', array(Ctx::$family, mcp_now()))->fetchAll() as $u) {
      $uk[] = $k = mcp_hash(Ctx::$sess . ':' . $u['node_id']);
      mcp_q('INSERT INTO session_unlocks (k, lock_mark, until_at) VALUES (?,?,?)', array($k, $u['lock_mark'], min((int)$u['until_at'], mcp_now() + 300000)));
    }
    register_shutdown_function(function () use ($uk) { try { foreach ($uk as $k) mcp_q('DELETE FROM session_unlocks WHERE k = ?', array($k)); mcp_q('DELETE FROM sessions WHERE token = ?', array(Ctx::$sess)); } catch (Throwable $e) {} });
  }
  return Ctx::$sess;
}
function mcp_api($action, $body = array()) { return mcp_send($action, mcp_enc($body ? $body : new stdClass()), true); }
/* 画像・ファイルの追加。検査と保存は画面と同じ upload に任せる */
function mcp_upload($f) { return mcp_send('upload', array('file' => new CURLFile($f['tmp_name'], 'application/octet-stream', $f['name'])), false); }
function mcp_send($action, $body, $json) {
  $ch = curl_init(MCP_INTERNAL_API . '?action=' . rawurlencode($action));
  $h = array('X-User-Token: ' . mcp_sess(), 'Expect:'); if ($json) $h[] = 'Content-Type: application/json';
  if (API_TOKEN !== '') $h[] = 'X-Api-Token: ' . API_TOKEN;
  curl_setopt_array($ch, array(CURLOPT_POST => true, CURLOPT_POSTFIELDS => $body,
    CURLOPT_HTTPHEADER => $h, CURLOPT_RETURNTRANSFER => true, CURLOPT_CONNECTTIMEOUT => 10, CURLOPT_TIMEOUT => 100));
  $r = curl_exec($ch); $e = curl_error($ch); curl_close($ch);
  $d = $r === false ? null : json_decode($r, true);
  if (!is_array($d)) { error_log('[cbc-mcp] internal api ' . $action . ': ' . $e); mcp_err('Case By Case の内部処理に接続できませんでした。時間をおいて試してください。'); }
  if (empty($d['ok'])) mcp_err(isset($d['error']) ? $d['error'] : '処理に失敗しました');
  return $d;
}
function mcp_cfg() { if (Ctx::$cfg === null) Ctx::$cfg = mcp_api('config'); return Ctx::$cfg; }

/* ---- 記録。パスワードやトークンを含みうる項目は残さない ---- */
function mcp_log($tool, $status, $target = '', $summary = '', $before = null, $after = null) {
  $id = 'L' . bin2hex(random_bytes(9));
  mcp_q('INSERT INTO mcp_log (id, created_at, username, client_name, tool, target, status, summary, before_json, after_json) VALUES (?,?,?,?,?,?,?,?,?,?)',
    array($id, mcp_now(), Ctx::$user ? Ctx::$user['username'] : null, Ctx::$client, $tool, mb_substr((string)$target, 0, 80), $status, mb_substr((string)$summary, 0, 250),
      $before === null ? null : mcp_enc($before), $after === null ? null : mcp_enc($after)));
  return $id;
}
function mcp_time($ms) { $ms = (int)$ms; return $ms > 0 ? date('Y-m-d H:i', (int)($ms / 1000)) : null; }
