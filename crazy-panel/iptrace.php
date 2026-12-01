<?php
/* v2.9.420 (2026-11-30): IDEIGLENES – a tárhelyszolgáltató 4 címről nagyon sok kérést látott (8 nap alatt >10 000 / cím).
   Csak erre a 4 címre számolja 48 óráig, melyik végpontot hívják (cím helyett sorszám, user-agent eleje). Más látogatót nem rögzít.
   2026-12-02 17:00 UTC után magától nem számol; az elemzés után törlendő. */
if (!defined('ABSPATH')) { exit; }
function cp_ipt_on() { return time() < 1796230800; } /* 2026-12-02 17:00 UTC */
function cp_ipt_count() {
	if (!cp_ipt_on()) { return; }
	$L = array('80.99.183.242', '31.46.250.235', '31.46.250.137', '85.155.240.50');
	$ip = (string) ($_SERVER['REMOTE_ADDR'] ?? ''); $n = array_search($ip, $L, true); if ($n === false) { return; }
	$u = (string) ($_SERVER['REQUEST_URI'] ?? ''); $p = (string) parse_url($u, PHP_URL_PATH); parse_str((string) parse_url($u, PHP_URL_QUERY), $q);
	if (strpos($p, 'admin-ajax.php') !== false) { $k = 'ajax:' . sanitize_key($_REQUEST['action'] ?? '?'); }
	elseif (strpos($p, '/wp-json/') !== false || isset($q['rest_route'])) { $r = isset($q['rest_route']) ? $q['rest_route'] : substr($p, strpos($p, '/wp-json/') + 8); $k = 'rest:' . implode('/', array_slice(explode('/', trim(preg_replace('/[^a-z0-9\/_-]/i', '', $r), '/')), 0, 3)); }
	else { $seg = explode('/', trim($p, '/')); $k = 'page:/' . preg_replace('/[^a-z0-9._-]/i', '', $seg[0] ?? '') . ($q ? '?' . implode(',', array_slice(array_map('sanitize_key', array_keys($q)), 0, 3)) : ''); }
	$k = substr($_SERVER['REQUEST_METHOD'] ?? 'GET', 0, 4) . ' ' . substr($k, 0, 80);
	$o = get_option('cp_ipt', array()); if (!is_array($o)) { $o = array(); }
	$i = 'ip' . ($n + 1); if (!isset($o[$i])) { $o[$i] = array('n' => 0, 'from' => gmdate('c'), 'k' => array(), 'ua' => array()); }
	$o[$i]['n']++; $o[$i]['last'] = gmdate('c');
	if (isset($o[$i]['k'][$k]) || count($o[$i]['k']) < 60) { $o[$i]['k'][$k] = ($o[$i]['k'][$k] ?? 0) + 1; }
	$ua = substr(preg_replace('/[^\x20-\x7e]/', '', (string) ($_SERVER['HTTP_USER_AGENT'] ?? '')), 0, 90);
	if (isset($o[$i]['ua'][$ua]) || count($o[$i]['ua']) < 8) { $o[$i]['ua'][$ua] = ($o[$i]['ua'][$ua] ?? 0) + 1; }
	update_option('cp_ipt', $o, false);
}
/* 2026-12-01: ideiglenes (1 óra) – az iPhone-ról jövő panelkérések (a telepített app nem nyílik meg): idő, cím első 3 tagja, útvonal */
function cp_ipt_iph() {
	if (time() > 1796137200) { return; } /* 2026-12-01 11:00 UTC */
	$ua = (string) ($_SERVER['HTTP_USER_AGENT'] ?? ''); $u = (string) ($_SERVER['REQUEST_URI'] ?? '');
	if (stripos($ua, 'iPhone') === false || (strpos($u, 'crazy-panel') === false && strpos($u, 'admin-ajax') === false)) { return; }
	$L = get_option('cp_ipt_iph', array()); if (!is_array($L)) { $L = array(); }
	array_unshift($L, array(gmdate('H:i:s'), preg_replace('/\.\d+$/', '.x', (string) ($_SERVER['REMOTE_ADDR'] ?? '')), mb_substr(preg_replace('/([?&]t=)[^&]+/', '$1…', $u), 0, 90), strpos($ua, 'Safari/') === false ? 'app/webview' : 'safari'));
	update_option('cp_ipt_iph', array_slice($L, 0, 60), false);
}
cp_ipt_iph();
cp_ipt_count();
