<?php
/* 本文（HTML）の扱い。画面の manual.js にある規則をそのまま移したもの。
   画面側の規則（ALLOWED_TAGS・sanitize*・renderLegacyBody・fieldCanonicalHtml）を変えたら、ここも合わせる。 */
if (!defined('CBC_MCP')) exit;

function b_esc($s) { return str_replace(array('&', '<', '>', '"', "'"), array('&amp;', '&lt;', '&gt;', '&quot;', '&#39;'), (string)$s); }
function b_is_html($s) { return (bool)preg_match('/<(b|strong|i|em|u|span|font|br|div|p|a|img)\b[^>]*>/i', (string)$s); }
function b_link_url($u) { $u = trim((string)$u); return preg_match('#^(https?://|/?uploads/|mailto:)#i', $u) ? $u : null; }
function b_img_url($u) {
  $u = trim((string)$u);
  return preg_match('#^(https?://|/?uploads/)#i', $u) || preg_match('#^[\w./-]+\.(png|jpe?g|gif|webp)$#i', $u) ? $u : null;
}
function b_color($c) {
  $m = array('red' => '#ff5a6e', 'blue' => '#4aa3ff', 'green' => '#38d39f', 'yellow' => '#ffd54a', 'cyan' => '#3fe0e0', 'white' => '#ffffff', 'gray' => '#9fb4bd', 'orange' => '#ff9f45', 'pink' => '#ff7ac6');
  $c = strtolower((string)$c);
  return isset($m[$c]) ? $m[$c] : (preg_match('/^#([0-9a-f]{3}|[0-9a-f]{6})$/D', $c) ? $c : '#d8f3f4');
}
function b_style($v) {
  $ok = array('color', 'font-size', 'font-weight', 'text-decoration', 'font-style', 'background-color', 'text-align'); $o = array();
  foreach (explode(';', (string)$v) as $d) {
    $i = strpos($d, ':'); if ($i === false) continue;
    $p = strtolower(trim(substr($d, 0, $i))); $x = trim(substr($d, $i + 1));
    if (!in_array($p, $ok, true) || preg_match('/url\(|expression|javascript:|@import/i', $x) || !preg_match('/^[#a-zA-Z0-9.,%()\s-]+$/D', $x)) continue;
    $o[] = $p . ':' . $x;
  }
  return implode(';', $o);
}
function b_class($v) {
  $ok = array('tm-filechip', 'tm-body-img', 'tm-formfield', 'tm-ff-label', 'tm-ff-input', 'tm-ff-cb', 'tm-append-block', 'tm-append-stamp', 'tm-img-s', 'tm-img-m', 'tm-img-wrap');
  return implode(' ', array_filter(preg_split('/\s+/', (string)$v), function ($t) use ($ok) { return in_array($t, $ok, true); }));
}
function b_linkify($t) {
  if (strpos($t, 'http') === false) return b_esc($t);
  $o = ''; $last = 0;
  preg_match_all('/https?:\/\/[^\s<>"\'）)】」』]+/u', $t, $ms, PREG_OFFSET_CAPTURE);
  foreach ($ms[0] as $m) {
    $o .= b_esc(substr($t, $last, $m[1] - $last));
    $url = preg_replace('/[.,!?;:、。]+$/u', '', $m[0]); $tail = substr($m[0], strlen($url));
    $o .= '<a href="' . b_esc($url) . '" target="_blank" rel="noopener">' . b_esc($url) . '</a>' . b_esc($tail);
    $last = $m[1] + strlen($m[0]);
  }
  return $o . b_esc(substr($t, $last));
}
function b_attrs() {
  return array('b' => array(), 'strong' => array(), 'i' => array(), 'em' => array(), 'u' => array(), 'span' => array('style'), 'font' => array('color', 'size'), 'br' => array(),
    'div' => array('style', 'class', 'data-ff', 'data-value'), 'p' => array('style'), 'a' => array('href', 'style', 'class'), 'img' => array('src', 'style', 'class', 'alt', 'title'),
    'label' => array('class'), 'input' => array('type', 'class', 'value', 'checked', 'placeholder', 'maxlength'), 'textarea' => array('class', 'rows', 'placeholder'));
}
function b_out($node, $inLink = false) {
  $allow = b_attrs(); $o = '';
  foreach ($node->childNodes as $c) {
    if ($c->nodeType === XML_TEXT_NODE || $c->nodeType === XML_CDATA_SECTION_NODE) { $o .= $inLink ? b_esc($c->nodeValue) : b_linkify($c->nodeValue); continue; }
    if ($c->nodeType !== XML_ELEMENT_NODE) continue;
    $t = strtolower($c->nodeName);
    if (!isset($allow[$t])) { if ($t !== 'script' && $t !== 'style') $o .= b_out($c, $inLink); continue; }
    $at = '';
    foreach ($allow[$t] as $a) {
      if (!$c->hasAttribute($a)) continue;
      $v = $c->getAttribute($a);
      if ($a === 'href') { $v = b_link_url($v); if ($v === null) continue; }
      elseif ($a === 'src') { $v = b_img_url($v); if ($v === null) continue; }
      elseif ($a === 'class') { $v = b_class($v); if ($v === '') continue; }
      elseif ($a === 'style') { $v = b_style($v); if ($v === '') continue; }
      elseif ($a === 'color') $v = b_color($v);
      elseif ($a === 'size') { if (!preg_match('/^[1-7]$/D', $v)) continue; }
      elseif ($a === 'type') { $v = strtolower($v); if ($v !== 'text' && $v !== 'checkbox') continue; }
      elseif ($a === 'checked') $v = 'checked';
      elseif ($a === 'rows') { if (!preg_match('/^\d{1,3}$/D', $v)) continue; }
      elseif ($a === 'maxlength') { if (!preg_match('/^\d{1,4}$/D', $v)) continue; }
      elseif ($a === 'data-ff') { if (!in_array($v, array('text', 'textarea', 'check', 'time'), true)) continue; }
      elseif ($a === 'data-value') { if (!preg_match('/^\d{2}:\d{2}$/D', $v)) continue; }
      $at .= ' ' . $a . '="' . b_esc($v) . '"';
    }
    if ($t === 'a') $at .= ' target="_blank" rel="noopener"';
    if (in_array($t, array('br', 'img', 'input'), true)) { $o .= "<$t$at>"; continue; }
    if ($t === 'textarea') { $o .= "<textarea$at>" . b_esc($c->textContent) . '</textarea>'; continue; }
    $o .= "<$t$at>" . b_out($c, $inLink || $t === 'a') . "</$t>";
  }
  return $o;
}
/* HTML文字列を読み込み、中身が入った要素を返す */
function b_dom($html) {
  // 複数行入力の中身は、画面と同じく「そのままの文字」として読む（タグとして扱わない）
  $html = preg_replace_callback('#(<textarea\b[^>]*>)(.*?)(</textarea)#is', function ($m) { return $m[1] . str_replace('<', '&lt;', $m[2]) . $m[3]; }, (string)$html);
  $d = new DOMDocument(); $prev = libxml_use_internal_errors(true);
  $d->loadHTML('<?xml encoding="UTF-8"><html><body><div>' . $html . '</div></body></html>', LIBXML_NONET);
  libxml_clear_errors(); libxml_use_internal_errors($prev);
  $body = $d->getElementsByTagName('body')->item(0); $root = $body->firstChild;
  while ($root->nextSibling) $root->appendChild($root->nextSibling); // 閉じタグが多い本文でも、あふれた分を拾う
  return $root;
}
function b_sanitize($html) { return b_out(b_dom($html)); }
function b_normalize($html) {
  $c = preg_replace('#(?:<p><br\s*/?></p>|<div><br\s*/?></div>|<br\s*/?>)+\s*$#i', '', $html);
  $c = b_sanitize($c);
  return trim(strip_tags($c)) === '' && !preg_match('/<(img|a|input|textarea)\b|tm-formfield/', $c) ? '' : $c;
}
function b_from_text($t) { return implode('<br>', array_map('b_linkify', explode("\n", str_replace(array("\r\n", "\r"), "\n", (string)$t)))); }

/* 旧い書き方（Excel取り込みなど、HTMLでない本文）を、画面の表示と同じHTMLにする */
function b_legacy($text) {
  $fmt = function ($h) {
    $h = preg_replace('/\*\*([^*\n]+?)\*\*/u', '<strong>$1</strong>', $h);
    $h = preg_replace_callback('/\[color=([#a-z0-9]+)\](.*?)\[\/color\]/isu', function ($m) { return '<span style="color:' . b_color($m[1]) . '">' . $m[2] . '</span>'; }, $h);
    return preg_replace_callback('/\[(xbig|big|small)\](.*?)\[\/\1\]/isu', function ($m) {
      $z = array('xbig' => '150%', 'big' => '120%', 'small' => '85%'); return '<span style="font-size:' . $z[strtolower($m[1])] . '">' . $m[2] . '</span>'; }, $h);
  };
  $inline = function ($raw) use ($fmt) {
    $o = ''; $last = 0;
    preg_match_all('/\[([^\]]+)\]\(([^)]+)\)|(https?:\/\/[^\s]+)/u', $raw, $ms, PREG_SET_ORDER | PREG_OFFSET_CAPTURE);
    foreach ($ms as $m) {
      $o .= b_esc(substr($raw, $last, $m[0][1] - $last));
      if (isset($m[3]) && $m[3][0] !== '') $o .= '<a href="' . b_esc($m[3][0]) . '">' . b_esc($m[3][0]) . '</a>';
      else { $u = b_img_url($m[2][0]); $o .= $u !== null ? '<a href="' . b_esc($u) . '">' . b_esc($m[1][0]) . '</a>' : b_esc($m[0][0]); }
      $last = $m[0][1] + strlen($m[0][0]);
    }
    return $fmt($o . b_esc(substr($raw, $last)));
  };
  $h = ''; $para = array();
  $flush = function () use (&$h, &$para) { if ($para) { $h .= '<p>' . implode('<br>', $para) . '</p>'; $para = array(); } };
  foreach (explode("\n", str_replace(array("\r\n", "\r"), "\n", $text)) as $raw) {
    $l = rtrim($raw);
    if (preg_match('/^!\[([^\]]*)\]\(([^)]+)\)\s*$/u', $l, $m)) { $flush(); $u = b_img_url($m[2]); if ($u !== null) $h .= '<img class="tm-body-img" src="' . b_esc($u) . '" alt="' . b_esc($m[1]) . '">'; }
    elseif (preg_match('/^#{1,3}\s+/', $l, $m)) { $flush(); $h .= '<p><strong>' . $inline(substr($l, strlen($m[0]))) . '</strong></p>'; }
    elseif (preg_match('/^[-*]\s+/', $l, $m)) $para[] = '・' . $inline(substr($l, strlen($m[0]))); // 保存できるタグに箇条書きが無いため記号にする
    elseif (trim($l) === '') $flush();
    else $para[] = $inline($l);
  }
  $flush();
  return $h;
}
function b_html($body) { $body = (string)$body; return trim($body) === '' ? '' : (b_is_html($body) ? $body : b_legacy($body)); }
function b_plain($html) {
  $s = (string)$html;
  if (!preg_match('/<[a-z!\/]/i', $s)) return trim($s);
  $s = preg_replace('/<\s*br\s*\/?>/i', "\n", $s); $s = preg_replace('/<\/(div|p|li|h[1-6])\s*>/i', "\n", $s);
  $s = html_entity_decode(strip_tags($s), ENT_QUOTES | ENT_HTML5, 'UTF-8');
  return trim(preg_replace(array("/[ \t]+\n/", "/\n{3,}/"), array("\n", "\n\n"), $s));
}

/* ---- 本文の中身の一覧（画像・添付・記入欄） ---- */
function b_has($el, $c) { return $el->nodeType === XML_ELEMENT_NODE && in_array($c, preg_split('/\s+/', $el->getAttribute('class')), true); }
function b_find($root, $pred) { $o = array(); foreach ($root->getElementsByTagName('*') as $e) if ($pred($e)) $o[] = $e; return $o; }
function b_imgs($root) { return b_find($root, function ($e) { return $e->nodeName === 'img'; }); }
function b_files($root) { return b_find($root, function ($e) { return $e->nodeName === 'a' && (b_has($e, 'tm-filechip') || preg_match('#^/?uploads/#', $e->getAttribute('href'))); }); }
function b_ffs($root) { return b_find($root, function ($e) { return b_has($e, 'tm-formfield'); }); }
function b_in_ff($n) { for (; $n; $n = $n->parentNode) if ($n->nodeType === XML_ELEMENT_NODE && b_has($n, 'tm-formfield')) return true; return false; }
function b_first($root, $pred) { $r = b_find($root, $pred); return $r ? $r[0] : null; }
function b_field_info($ff) {
  $lab = b_first($ff, function ($e) { return b_has($e, 'tm-ff-label'); });
  $cb = b_first($ff, function ($e) { return b_has($e, 'tm-ff-cb'); });
  $in = b_first($ff, function ($e) { return b_has($e, 'tm-ff-input'); });
  $k = $ff->getAttribute('data-ff'); if ($k === '') $k = $cb ? 'check' : ($in && $in->nodeName === 'textarea' ? 'textarea' : 'text');
  $v = $k === 'check' ? ($cb && $cb->hasAttribute('checked')) : ($k === 'time' ? $ff->getAttribute('data-value') : ($in ? ($in->nodeName === 'textarea' ? $in->textContent : $in->getAttribute('value')) : ''));
  return array('kind' => $k, 'label' => $lab ? trim($lab->textContent) : '', 'value' => $v);
}
/* ラベルが空の記入欄は、画面と同じく、すぐ前にある文を項目名として使う */
function b_field_name($root, $ff, $info, $no) {
  if ($info['label'] !== '') return $info['label'];
  $prev = function ($n) use ($root) { if ($n->isSameNode($root)) return null; if ($n->previousSibling) { $p = $n->previousSibling; while ($p->lastChild) $p = $p->lastChild; return $p; } return $n->parentNode; };
  for ($n = $prev($ff), $i = 0; $n && !$n->isSameNode($root) && $i < 400; $n = $prev($n), $i++) {
    if ($n->nodeType === XML_ELEMENT_NODE && b_in_ff($n)) break;
    if ($n->nodeType === XML_TEXT_NODE) { if (b_in_ff($n->parentNode)) break; $s = trim(preg_replace('/[：:\s]+$/u', '', str_replace("\xC2\xA0", ' ', $n->nodeValue))); if ($s !== '') { $q = explode("\n", $s); return trim(end($q)); } }
  }
  return '記入欄' . $no;
}
function b_inventory($html) {
  $r = b_dom(b_html($html)); $o = array('images' => array(), 'files' => array(), 'fields' => array());
  foreach (b_imgs($r) as $i => $e) $o['images'][] = array('no' => $i + 1, 'name' => $e->getAttribute('alt'), 'size' => b_has($e, 'tm-img-s') ? '小' : (b_has($e, 'tm-img-m') ? '中' : '大'), 'wrap' => b_has($e, 'tm-img-wrap'));
  foreach (b_files($r) as $i => $e) $o['files'][] = array('no' => $i + 1, 'name' => trim(preg_replace('/^[^\p{L}\p{N}]+/u', '', $e->textContent)));
  foreach (b_ffs($r) as $i => $e) { $f = b_field_info($e); $o['fields'][] = array('no' => $i + 1, 'name' => b_field_name($r, $e, $f, $i + 1), 'kind' => $f['kind'], 'value' => $f['value']); }
  return $o;
}
function b_field_html($k, $label, $v) {
  $l = b_esc($label);
  if ($k === 'check') return '<div class="tm-formfield" data-ff="check"><label class="tm-ff-label"><input class="tm-ff-cb" type="checkbox"' . ($v ? ' checked' : '') . '>' . $l . '</label></div>';
  if ($k === 'time') return '<div class="tm-formfield" data-ff="time"' . ($v !== '' && $v !== null ? ' data-value="' . b_esc($v) . '"' : '') . '><label class="tm-ff-label">' . $l . '</label></div>';
  if ($k === 'textarea') return '<div class="tm-formfield" data-ff="textarea"><label class="tm-ff-label">' . $l . '</label><textarea class="tm-ff-input" rows="4">' . b_esc($v) . '</textarea></div>';
  return '<div class="tm-formfield" data-ff="text"><label class="tm-ff-label">' . $l . '</label><input class="tm-ff-input" type="text" value="' . b_esc($v) . '"></div>';
}
function b_field_value($k, $v) {
  if ($k === 'check') { if (!is_bool($v)) mcp_err('チェック欄の値は true か false で指定してください'); return $v; }
  if (!is_string($v)) mcp_err('記入欄の値は文字で指定してください');
  if ($k === 'time') { if ($v !== '' && !preg_match('/^([01]\d|2[0-3]):[0-5]\d$/D', $v)) mcp_err('時刻は 09:30 の形で指定してください（空にするときは ""）'); return $v; }
  if ($k === 'text' && preg_match('/[\r\n]/', $v)) mcp_err('1行入力の欄に改行は入れられません');
  return $v;
}
function b_import($root, $html) { return $root->ownerDocument->importNode(b_dom($html)->firstChild, true); }

/* 位置の指定（start / end / 文のあと）に要素を入れる */
function b_place($root, $el, $pos, $after, $inline) {
  if ($after !== '') {
    $hit = null; $x = new DOMXPath($root->ownerDocument); $n = 0;
    foreach ($x->query('.//text()', $root) as $t) if (!b_in_ff($t) && strpos($t->nodeValue, $after) !== false) { $n++; if (!$hit) $hit = $t; }
    if (!$hit) mcp_err('指定された文「' . $after . '」が本文に見つかりません');
    if ($n > 1) mcp_err('指定された文「' . $after . '」が本文に' . $n . 'か所あります。1か所に決まる長さで指定してください');
    if ($inline || $hit->parentNode->isSameNode($root)) {
      $off = mb_strpos($hit->nodeValue, $after) + mb_strlen($after);
      $rest = $off < mb_strlen($hit->nodeValue) ? $hit->splitText($off) : $hit->nextSibling;
      $hit->parentNode->insertBefore($el, $rest ? $rest : null); return;
    }
    $top = $hit; while (!$top->parentNode->isSameNode($root)) $top = $top->parentNode;
    $root->insertBefore($el, $top->nextSibling); return;
  }
  if ($pos === 'start') $root->insertBefore($el, $root->firstChild); else $root->appendChild($el);
}

/* 変更前の画像・添付・記入欄・文字の飾りが、変更後にも残っているか。足りないものの説明を返す */
function b_missing($old, $new, $format = false) {
  $a = b_dom(b_html($old)); $b = b_dom(b_html($new)); $lost = array();
  $cmp = function ($x, $y, $name) use (&$lost) { foreach ($y as $k) { $i = array_search($k, $x, true); if ($i !== false) unset($x[$i]); } if ($x) $lost[] = $name . ' ' . count($x) . '件'; };
  $im = function ($r) { $o = array(); foreach (b_imgs($r) as $e) $o[] = $e->getAttribute('src') . '|' . $e->getAttribute('alt') . '|' . b_class($e->getAttribute('class')); return $o; };
  $fl = function ($r) { $o = array(); foreach (b_files($r) as $e) $o[] = $e->getAttribute('href') . '|' . trim($e->textContent); return $o; };
  $ff = function ($r) { $o = array(); foreach (b_ffs($r) as $e) $o[] = mcp_enc(b_field_info($e)); return $o; };
  $cmp($im($a), $im($b), '画像'); $cmp($fl($a), $fl($b), '添付ファイル'); $cmp($ff($a), $ff($b), '記入欄');
  if (!$format) {
    $de = function ($r) { $o = array(); foreach (b_find($r, function ($e) { return in_array($e->nodeName, array('b', 'strong', 'i', 'em', 'u', 'font'), true) || ($e->nodeName === 'span' && b_style($e->getAttribute('style')) !== ''); }) as $e) {
      $t = trim($e->textContent); if ($t !== '') $o[] = array(array('strong' => 'b', 'em' => 'i')[$e->nodeName] ?? $e->nodeName, b_style($e->getAttribute('style')) . $e->getAttribute('color') . $e->getAttribute('size'), $t); } return $o; };
    $nd = $de($b); $txt = $b->textContent; $n = 0;
    foreach ($de($a) as $d) { if (strpos($txt, $d[2]) === false) continue; $ok = false; foreach ($nd as $e) if ($e[0] === $d[0] && $e[1] === $d[1] && strpos($e[2], $d[2]) !== false) { $ok = true; break; } if (!$ok) $n++; }
    if ($n) $lost[] = '文字の飾り ' . $n . '件';
  }
  return $lost;
}
/* 文の一部だけを置き換える（画像・飾り・記入欄には触れない） */
function b_replace($body, $pairs) {
  if (!b_is_html($body)) {
    foreach ($pairs as $p) { $n = $p[0] === '' ? 0 : substr_count($body, $p[0]); if ($n !== 1) mcp_err('置き換える文「' . $p[0] . '」が本文に' . $n . 'か所あります。1か所に決まる文で指定してください'); $body = str_replace($p[0], $p[1], $body); }
    return $body;
  }
  $root = b_dom($body); $doc = $root->ownerDocument;
  foreach ($pairs as $p) {
    $x = new DOMXPath($doc); $hits = array(); $n = 0;
    if ($p[0] !== '') foreach ($x->query('.//text()', $root) as $t) if (!b_in_ff($t) && ($c = substr_count($t->nodeValue, $p[0]))) { $n += $c; $hits[] = $t; }
    if ($n !== 1) mcp_err('置き換える文「' . $p[0] . '」が本文に' . $n . 'か所あります。' . ($n ? '1か所に決まる文で指定してください' : '改行や飾りをまたぐ文は、短く分けて指定してください'));
    $t = $hits[0]; $parts = explode("\n", str_replace("\r\n", "\n", str_replace($p[0], $p[1], $t->nodeValue)));
    foreach ($parts as $i => $s) { if ($i) $t->parentNode->insertBefore($doc->createElement('br'), $t); $t->parentNode->insertBefore($doc->createTextNode($s), $t); }
    $t->parentNode->removeChild($t);
  }
  return b_out($root);
}
