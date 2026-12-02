<?php
/**
 * Plugin Name: Edzés – saját edzésnapló webapp
 * Description: (2026-12-02) A tulajdonos saját edzésnaplója a tartalék szerveren: https://tartalek.eventcrazy.hu/edzes/
 *   Kezdőképernyőre tehető webapp (offline is megy), az adatok a telefonon és itt a szerveren (szinkron).
 *   Belépés: a tartalék WordPress-fiókjával, csak adminisztrátor. Fájlok: mu-plugins/edzes*.{php,js,css,json}.
 * Version: 0.1.0
 */
if (!defined('ABSPATH')) { exit; }

define('EDZ_VER', '0.3.0');
define('EDZ_DB_VER', '1');

function edz_t() { global $wpdb; return $wpdb->prefix . 'edzes_docs'; }
function edz_can() { return is_user_logged_in() && current_user_can('manage_options'); }

/* tábla: egy sor = egy dokumentum (edzés, saját gyakorlat, gép, heti terv, beállítás); utolsó módosítás nyer */
add_action('init', function () {
	if (get_option('edz_db_ver') === EDZ_DB_VER) { return; }
	global $wpdb;
	require_once ABSPATH . 'wp-admin/includes/upgrade.php';
	dbDelta('CREATE TABLE ' . edz_t() . " (
  id varchar(64) NOT NULL,
  kind varchar(16) NOT NULL DEFAULT '',
  data longtext NULL,
  updated bigint(20) unsigned NOT NULL DEFAULT 0,
  deleted tinyint(1) NOT NULL DEFAULT 0,
  seq bigint(20) unsigned NOT NULL DEFAULT 0,
  PRIMARY KEY  (id),
  KEY seq (seq)
) " . $wpdb->get_charset_collate() . ';');
	update_option('edz_db_ver', EDZ_DB_VER, false);
}, 5);

/* az oldal és a fájlok: /edzes/ … */
add_action('init', function () {
	$p = (string) parse_url(isset($_SERVER['REQUEST_URI']) ? $_SERVER['REQUEST_URI'] : '', PHP_URL_PATH);
	if (!preg_match('#^/edzes(?:/([a-z0-9.\-]*))?/?$#', $p, $m)) { return; }
	$f = isset($m[1]) ? $m[1] : '';
	header('X-Robots-Tag: noindex, nofollow', true);
	$static = array(
		'app-js' => array('edzes-app.js', 'text/javascript'),
		'app-css' => array('edzes.css', 'text/css'),
		'exercises.json' => array('edzes-exercises.json', 'application/json'),
	);
	if (isset($static[$f])) {
		$file = __DIR__ . '/' . $static[$f][0];
		header('Content-Type: ' . $static[$f][1] . '; charset=utf-8'); header('Cache-Control: no-cache');
		readfile($file); exit;
	}
	if ($f === 'sw') { /* kiterjesztés nélkül: a webszerver a .js/.css címeket statikus fájlként keresné */
		header('Content-Type: text/javascript; charset=utf-8'); header('Cache-Control: no-cache'); header('Service-Worker-Allowed: /edzes/');
		$ver = EDZ_VER . '-' . substr(md5((string) @filemtime(__DIR__ . '/edzes-app.js') . (string) @filemtime(__DIR__ . '/edzes.css') . (string) @filemtime(__FILE__)), 0, 8);
		echo str_replace('__VER__', $ver, (string) file_get_contents(__DIR__ . '/edzes-sw.js')); exit;
	}
	if ($f === 'icon-192' || $f === 'icon-512') {
		header('Content-Type: image/png'); header('Cache-Control: public, max-age=604800');
		echo base64_decode($f === 'icon-192' ? EDZ_ICON_192 : EDZ_ICON_512); exit;
	}
	if ($f === 'manifest.webmanifest') {
		header('Content-Type: application/manifest+json; charset=utf-8');
		echo wp_json_encode(array('name' => 'Edzés', 'short_name' => 'Edzés', 'start_url' => '/edzes/', 'scope' => '/edzes/', 'display' => 'standalone',
			'background_color' => '#121418', 'theme_color' => '#121418', 'lang' => 'hu',
			'icons' => array(array('src' => '/edzes/icon-192', 'sizes' => '192x192', 'type' => 'image/png'), array('src' => '/edzes/icon-512', 'sizes' => '512x512', 'type' => 'image/png', 'purpose' => 'any maskable'))));
		exit;
	}
	/* friss REST-nonce (az offline gyorsítótárazott oldalé lejárhat) */
	if ($f === 'nonce') {
		nocache_headers(); header('Content-Type: application/json; charset=utf-8');
		echo wp_json_encode(edz_can() ? array('ok' => 1, 'nonce' => wp_create_nonce('wp_rest')) : array('ok' => 0, 'login' => wp_login_url('/edzes/'))); exit;
	}
	if ($f !== '') { status_header(404); exit; }
	nocache_headers();
	if (!edz_can()) {
		if (is_user_logged_in()) { wp_die('Ehhez az oldalhoz adminisztrátori fiók kell.', 'Edzés', array('response' => 403)); }
		wp_safe_redirect(wp_login_url(home_url('/edzes/'))); exit;
	}
	header('Content-Type: text/html; charset=utf-8');
	$v = rawurlencode(EDZ_VER . '-' . (string) @filemtime(__DIR__ . '/edzes-app.js') . '-' . (string) @filemtime(__DIR__ . '/edzes.css'));
	?><!doctype html>
<html lang="hu">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex, nofollow">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="apple-mobile-web-app-title" content="Edzés">
<meta name="theme-color" content="#121418">
<title>Edzés</title>
<link rel="manifest" href="/edzes/manifest.webmanifest">
<link rel="apple-touch-icon" href="/edzes/icon-192">
<link rel="stylesheet" href="/edzes/app-css?v=<?php echo $v; ?>">
</head>
<body>
<div id="app"></div>
<script>window.EDZ = <?php echo wp_json_encode(array('nonce' => wp_create_nonce('wp_rest'), 'api' => esc_url_raw(rest_url('edzes/v1/')), 'ver' => EDZ_VER, 'login' => wp_login_url(home_url('/edzes/')))); ?>;</script>
<script src="/edzes/app-js?v=<?php echo $v; ?>"></script>
</body>
</html><?php
	exit;
}, 1);

/* előre betöltött dokumentumok (pl. a Hevyből átvett rutin): mu-plugins/edzes-seed.json – fájlonként egyszer, a már meglévőt nem írja felül */
function edz_seed() {
	$f = __DIR__ . '/edzes-seed.json'; if (!is_file($f)) { return; }
	$h = md5_file($f); if (get_option('edz_seed') === $h) { return; }
	global $wpdb; $t = edz_t(); $seq = (int) floor(microtime(true) * 1000000);
	foreach ((array) json_decode((string) file_get_contents($f), true) as $d) {
		if (!is_array($d) || empty($d['id']) || empty($d['kind'])) { continue; }
		if ($wpdb->get_var($wpdb->prepare("SELECT id FROM $t WHERE id = %s", (string) $d['id']))) { continue; }
		$wpdb->insert($t, array('id' => (string) $d['id'], 'kind' => (string) $d['kind'], 'data' => wp_json_encode($d), 'updated' => (int) ($d['updated'] ?? 1), 'deleted' => 0, 'seq' => $seq++));
	}
	update_option('edz_seed', $h, false);
}

/* szinkron: a telefon elküldi a változott dokumentumokat, és megkapja, ami a szerveren `since` óta változott */
add_action('rest_api_init', function () {
	register_rest_route('edzes/v1', '/sync', array('methods' => 'POST', 'permission_callback' => 'edz_can', 'callback' => function (WP_REST_Request $r) {
		global $wpdb; $t = edz_t();
		edz_seed();
		$j = $r->get_json_params(); $j = is_array($j) ? $j : array();
		$since = max(0, (int) ($j['since'] ?? 0));
		$docs = is_array($j['docs'] ?? null) ? array_slice($j['docs'], 0, 2000) : array();
		$saved = 0; $seq = (int) floor(microtime(true) * 1000000); /* a szerver írási sorszáma: erre szinkronizál a telefon (nem a saját órájára) */
		foreach ($docs as $d) {
			if (!is_array($d)) { continue; }
			$id = (string) ($d['id'] ?? ''); $kind = (string) ($d['kind'] ?? ''); $up = (int) ($d['updated'] ?? 0);
			if (!preg_match('/^[a-zA-Z0-9_.:\-]{1,64}$/', $id) || !preg_match('/^[a-z]{1,16}$/', $kind) || $up <= 0) { continue; }
			$cur = (int) $wpdb->get_var($wpdb->prepare("SELECT updated FROM $t WHERE id = %s", $id));
			if ($cur >= $up) { continue; } /* a szerveren újabb vagy ugyanaz van */
			$json = wp_json_encode($d);
			if (strlen($json) > 2000000) { continue; }
			$wpdb->replace($t, array('id' => $id, 'kind' => $kind, 'data' => $json, 'updated' => $up, 'deleted' => !empty($d['deleted']) ? 1 : 0, 'seq' => $seq++));
			$saved++;
		}
		/* a válasz: minden, ami a `since` sorszám óta változott (a most küldötteket is – a telefon a frissebbet tartja meg) */
		$rows = $wpdb->get_results($wpdb->prepare("SELECT data, seq FROM $t WHERE seq > %d ORDER BY seq ASC LIMIT 3000", $since), ARRAY_A);
		$out = array(); $cursor = $since;
		foreach ((array) $rows as $row) { $x = json_decode((string) $row['data'], true); if (is_array($x)) { $out[] = $x; } $cursor = max($cursor, (int) $row['seq']); }
		return array('ok' => true, 'saved' => $saved, 'docs' => $out, 'cursor' => $cursor, 'more' => count((array) $rows) >= 3000);
	}));
});
