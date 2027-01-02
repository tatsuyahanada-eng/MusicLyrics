<?php
/* Case By Case — MCPサーバーの入口。casebycase/.htaccess からここへ振り分けられる。 */
define('CBC_MCP', 1);
@ini_set('display_errors', '0');
require __DIR__ . '/lib.php';
require __DIR__ . '/oauth.php';
require __DIR__ . '/body.php';
require __DIR__ . '/tools_read.php';
require __DIR__ . '/tools_write.php';
require __DIR__ . '/actions.php';
require __DIR__ . '/page.php';
require __DIR__ . '/server.php';

set_exception_handler(function ($e) {
  error_log('[cbc-mcp] ' . $e->getMessage() . ' @' . basename($e->getFile()) . ':' . $e->getLine());
  mcp_json(array('error' => 'server_error', 'error_description' => 'サーバーでエラーが発生しました'), 500);
});

switch (isset($_GET['r']) ? (string)$_GET['r'] : '') {
  case 'mcp':               mcp_endpoint(); break;
  case 'resource-metadata': oauth_resource_metadata(); break;
  case 'server-metadata':   oauth_server_metadata(); break;
  case 'jwks':              mcp_json(array('keys' => array())); break;
  case 'register':          oauth_register(); break;
  case 'authorize':         oauth_authorize(); break;
  case 'token':             oauth_token(); break;
  case 'revoke':            oauth_revoke(); break;
  case 'action':            page_action(); break;
  case 'page.js':           page_script(); break;
  default:                  mcp_json(array('error' => 'not_found'), 404);
}
