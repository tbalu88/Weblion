<?php
/**
 * Plugin Name: Crazy galéria (szelfigépek)
 * Description: A Crazy Booth szelfigépek felhő-galériája: a gépek ide töltik fel a képeket (gépkulccsal, amit az eventcrazy.hu panel ellenőriz), a vendégek a QR-kóddal a /galeria/<rendezvény>/<kép> oldalon töltik le. A képek 60 nap után törlődnek.
 * Version: 0.3.0 (videó / boomerang / videós üzenet is; ZIP, jelszó, cím, elrejtés – a panelből kezelve)
 */
if (!defined('ABSPATH')) { exit; }
define('CG_VER', '0.12.0');
define('CG_KEEP_DAYS', 60);
define('CG_PANEL', 'https://eventcrazy.hu/wp-json/crazy/v1/booth/verify');

function cg_t() { global $wpdb; return $wpdb->prefix . 'crazy_galeria'; }
function cg_pt() { global $wpdb; return $wpdb->prefix . 'crazy_print'; }
function cg_dir() { $u = wp_upload_dir(null, false); return trailingslashit($u['basedir']) . 'crazy-galeria'; }
function cg_url() { $u = wp_upload_dir(null, false); return trailingslashit($u['baseurl']) . 'crazy-galeria'; }
/* v0.12.0 (2026-11-22): a galéria nyilvános címe galeria.eventcrazy.hu (ugyanez a szerver). Minden új galérialink ezt kapja;
   a régi tartalek.eventcrazy.hu/galeria/… címek véglegesen (301) ide irányítanak – a nyomatok QR-kódjai, a kiküldött linkek
   így tovább működnek. A gépek feltöltése és a többi belső kapcsolat (REST, híd) a régi néven is változatlanul megy. */
define('CG_PUBLIC', 'https://galeria.eventcrazy.hu');
add_filter('home_url', function ($url, $path) { return is_string($path) && strpos($path, '/galeria') === 0 ? CG_PUBLIC . $path : $url; }, 10, 2);
/* a galériaoldal a saját címéről hívja a REST-et (nem kell más címre átnyúlnia) */
add_filter('rest_url', function ($url) { $h = strtolower((string) ($_SERVER['HTTP_HOST'] ?? '')); return in_array($h, array('galeria.eventcrazy.hu', 'ugyfel.eventcrazy.hu'), true) ? preg_replace('#^https?://[^/]+#', 'https://' . $h, $url) : $url; });
add_action('init', function () {
	$h = strtolower((string) ($_SERVER['HTTP_HOST'] ?? '')); $u = (string) ($_SERVER['REQUEST_URI'] ?? '');
	if ($h === 'tartalek.eventcrazy.hu' && strpos($u, '/galeria/') === 0 && in_array($_SERVER['REQUEST_METHOD'] ?? 'GET', array('GET', 'HEAD'), true)) {
		wp_redirect(CG_PUBLIC . $u, 301); exit;
	}
}, 0);
/* 12-15: többnapos rendezvény – a kép „napja” budapesti idő szerint, hajnali 6-ig az előző naphoz tartozik (éjszakába nyúló buli ne szakadjon ketté) */
function cg_day($created) { return wp_date('Y-m-d', strtotime($created . ' UTC') - 6 * HOUR_IN_SECONDS); }
function cg_nap() { $n = (string) ($_GET['nap'] ?? ''); return preg_match('/^\d{4}-\d{2}-\d{2}$/', $n) ? $n : ''; }
function cg_tok_ok($s) { return is_string($s) && preg_match('/^[a-z0-9]{6,32}$/', $s); }
/* v0.8.1: ideiglenes fájl – a WP saját tempnam-függvénye csak az admin-oldalon töltődik be, REST- és galéria-kérésben végzetes hiba lenne */
function cg_tmp($ext) {
	$d = trailingslashit(get_temp_dir()); $b = @tempnam($d, 'cg');
	if ($b === false) { $b = $d . 'cg' . strtolower(wp_generate_password(12, false, false)); } else { @unlink($b); }
	return $b . '.' . $ext;
}

register_activation_hook(__FILE__, 'cg_install');
add_action('plugins_loaded', function () { if (get_option('cg_db') !== CG_VER) { cg_install(); } });
function cg_install() {
	global $wpdb;
	require_once ABSPATH . 'wp-admin/includes/upgrade.php';
	dbDelta('CREATE TABLE ' . cg_t() . " (
  id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  ev varchar(32) NOT NULL,
  photo varchar(32) NOT NULL,
  deal bigint(20) unsigned NOT NULL DEFAULT 0,
  evdate date NULL,
  device varchar(60) NOT NULL DEFAULT '',
  file varchar(120) NOT NULL DEFAULT '',
  w int(10) unsigned NOT NULL DEFAULT 0,
  h int(10) unsigned NOT NULL DEFAULT 0,
  bytes int(10) unsigned NOT NULL DEFAULT 0,
  hidden tinyint(1) NOT NULL DEFAULT 0,
  kind varchar(12) NOT NULL DEFAULT 'photo',
  cost decimal(8,4) NOT NULL DEFAULT 0,
  created_at datetime NOT NULL,
  PRIMARY KEY  (id),
  UNIQUE KEY evphoto (ev, photo),
  KEY ev (ev),
  KEY created_at (created_at)
) " . $wpdb->get_charset_collate() . ';');
	/* v0.4: nyomtatási sor (nyomtatóállomás: a képet egy másik gép nyomtatja) */
	dbDelta('CREATE TABLE ' . cg_pt() . " (
  id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  ev varchar(32) NOT NULL,
  photo varchar(32) NOT NULL,
  copies tinyint(3) unsigned NOT NULL DEFAULT 1,
  src varchar(60) NOT NULL DEFAULT '',
  station varchar(60) NOT NULL DEFAULT '',
  status varchar(8) NOT NULL DEFAULT 'new',
  msg varchar(190) NOT NULL DEFAULT '',
  created_at datetime NOT NULL,
  updated_at datetime NOT NULL,
  PRIMARY KEY  (id),
  KEY evst (ev, status),
  KEY created_at (created_at)
) " . $wpdb->get_charset_collate() . ';');
	wp_mkdir_p(cg_dir());
	@file_put_contents(cg_dir() . '/index.php', "<?php // Silence is golden.\n");
	update_option('cg_db', CG_VER, false);
}

/* ---------- gépkulcs: az eventcrazy.hu panel ellenőrzi; a jó kulcsot 24 órára megjegyezzük (panel-kiesés esetére) */
function cg_device() {
	$key = isset($_SERVER['HTTP_X_BOOTH_KEY']) ? trim((string) $_SERVER['HTTP_X_BOOTH_KEY']) : '';
	if ((strlen($key) < 20 && !preg_match('/^\d{12}$/', $key)) || strlen($key) > 200) { return null; }
	$h = hash('sha256', $key);
	$c = get_transient('cg_dev_' . $h);
	if (is_array($c)) { return $c['name']; }
	if (get_transient('cg_bad_' . $h)) { return null; }
	/* a tartalékon a WordPress kimenő kérései tiltva vannak (WP_HTTP_BLOCK_EXTERNAL) – csak a panel felé, közvetlenül kérdezünk */
	$b = null;
	if (function_exists('curl_init')) {
		$ch = curl_init(CG_PANEL);
		curl_setopt_array($ch, array(CURLOPT_POST => true, CURLOPT_POSTFIELDS => http_build_query(array('h' => $h)), CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 8, CURLOPT_CONNECTTIMEOUT => 5, CURLOPT_SSL_VERIFYPEER => true));
		$body = curl_exec($ch); curl_close($ch);
		$b = is_string($body) ? json_decode($body, true) : null;
	}
	if (is_array($b) && !empty($b['ok']) && !empty($b['name'])) { set_transient('cg_dev_' . $h, array('name' => (string) $b['name']), DAY_IN_SECONDS); return (string) $b['name']; }
	if (is_array($b) && isset($b['ok']) && !$b['ok']) { set_transient('cg_bad_' . $h, 1, 10 * MINUTE_IN_SECONDS); }
	return null;
}

/* ---------- rendezvény-beállítások (a panelből): cím, jelszó (hash) */
function cg_evset($ev) { $a = get_option('cg_events', array()); return is_array($a) && isset($a[$ev]) && is_array($a[$ev]) ? $a[$ev] : array(); }
function cg_evset_put($ev, $v) { $a = get_option('cg_events', array()); if (!is_array($a)) { $a = array(); } $a[$ev] = $v; update_option('cg_events', $a, false); }
/* a panel kulcsa (a panelben „Panel” nevű gép) – csak az kezelheti a galériát */
function cg_is_panel() { $d = cg_device(); return $d === 'Panel'; }
/* jelszavas galéria: süti a helyes jelszó után (30 nap) */
function cg_unlocked($ev) {
	$s = cg_evset($ev); if (empty($s['pw'])) { return true; }
	$c = isset($_COOKIE['cg_' . $ev]) ? (string) $_COOKIE['cg_' . $ev] : '';
	return $c !== '' && hash_equals(hash_hmac('sha256', $ev . '|' . $s['pw'], wp_salt('auth')), $c);
}

/* ---------- feltöltés: POST /wp-json/crazy-galeria/v1/upload (multipart: ev, photo, deal, date, file) */
add_action('rest_api_init', function () {
	register_rest_route('crazy-galeria/v1', '/upload', array('methods' => 'POST', 'permission_callback' => '__return_true', 'callback' => 'cg_upload'));
	register_rest_route('crazy-galeria/v1', '/event/(?P<ev>[a-z0-9]{6,32})', array('methods' => 'GET', 'permission_callback' => '__return_true', 'callback' => function ($r) {
		global $wpdb;
		$n = (int) $wpdb->get_var($wpdb->prepare('SELECT COUNT(*) FROM ' . cg_t() . ' WHERE ev = %s AND hidden = 0', $r['ev']));
		return array('ev' => $r['ev'], 'n' => $n, 'url' => home_url('/galeria/' . $r['ev'] . '/'));
	}));
	/* v0.10.0: az összes galéria összesítve a panel „Galériák” gyűjtőoldalához (csak a panel kulcsával):
	 * képek / elrejtett / AI / videó, első és utolsó feltöltés, gépek, a legutóbbi 4 kép bélyegképe, cím, jelszó, webhook */
	register_rest_route('crazy-galeria/v1', '/admin-list', array('methods' => 'GET', 'permission_callback' => 'cg_is_panel', 'callback' => function () {
		global $wpdb; $t = cg_t();
		$rows = (array) $wpdb->get_results("SELECT ev, COUNT(*) n, SUM(hidden = 1) h, SUM(kind = 'ai') ai, SUM(kind NOT IN ('photo','ai')) v, MIN(created_at) first, MAX(created_at) last, MAX(deal) deal, COUNT(DISTINCT device) devs, MAX(evdate) evdate FROM $t GROUP BY ev ORDER BY last DESC LIMIT 2000", ARRAY_A);
		$th = array();
		$tr = $wpdb->get_results("SELECT ev, photo FROM (SELECT ev, photo, ROW_NUMBER() OVER (PARTITION BY ev ORDER BY id DESC) rn FROM $t WHERE hidden = 0 AND w > 0) x WHERE rn <= 4", ARRAY_A);
		foreach ((array) $tr as $r) { $th[$r['ev']][] = cg_url() . '/' . $r['ev'] . '/' . $r['photo'] . '_t.jpg'; }
		$S = get_option('cg_events', array()); $S = is_array($S) ? $S : array(); $out = array(); $seen = array();
		$one = function ($ev, $r) use ($S, $th) {
			$s = isset($S[$ev]) && is_array($S[$ev]) ? $S[$ev] : array();
			return array('ev' => $ev, 'n' => (int) ($r['n'] ?? 0), 'hidden' => (int) ($r['h'] ?? 0), 'ai' => (int) ($r['ai'] ?? 0), 'video' => (int) ($r['v'] ?? 0),
				'first' => (string) ($r['first'] ?? ''), 'last' => (string) ($r['last'] ?? ''), 'deal' => (int) ($r['deal'] ?? 0), 'devices' => (int) ($r['devs'] ?? 0), 'evdate' => (string) ($r['evdate'] ?? ''),
				'title' => (string) ($s['title'] ?? ''), 'has_pw' => !empty($s['pw']), 'hook' => !empty($s['hook']), 'thumbs' => $th[$ev] ?? array(), 'url' => home_url('/galeria/' . $ev . '/'));
		};
		foreach ($rows as $r) { $ev = (string) $r['ev']; if (!cg_tok_ok($ev)) { continue; } $out[] = $one($ev, $r); $seen[$ev] = 1; }
		/* beállított (pl. címet, jelszót kapott), de még kép nélküli galériák */
		foreach ($S as $ev => $s) { $ev = (string) $ev; if (cg_tok_ok($ev) && !isset($seen[$ev])) { $out[] = $one($ev, array()); } }
		/* v0.10.1: a videók borítóképe is bélyegkép (w > 0 = van kép / borító); a szerver feltöltési korlátai a hibakereséshez */
		return array('ok' => true, 'list' => $out, 'keep_days' => CG_KEEP_DAYS, 'limits' => array('upload' => (string) ini_get('upload_max_filesize'), 'post' => (string) ini_get('post_max_size'), 'video_mb' => 80));
	}));
	/* kezelés a panelből (csak a panel kulcsával): képek listája + beállítások; beállítás; elrejtés */
	register_rest_route('crazy-galeria/v1', '/admin/(?P<ev>[a-z0-9]{6,32})', array(
		array('methods' => 'GET', 'permission_callback' => 'cg_is_panel', 'callback' => function ($r) {
			global $wpdb; $ev = $r['ev']; $s = cg_evset($ev);
			$rows = $wpdb->get_results($wpdb->prepare('SELECT photo, hidden, device, kind, created_at FROM ' . cg_t() . ' WHERE ev = %s ORDER BY id DESC LIMIT 3000', $ev), ARRAY_A);
			foreach ($rows as &$x) { $x['thumb'] = cg_url() . '/' . $ev . '/' . $x['photo'] . '_t.jpg'; $x['hidden'] = (int) $x['hidden']; } unset($x);
			return array('ev' => $ev, 'ai' => cg_ai_ev_info($ev), 'title' => (string) ($s['title'] ?? ''), 'hook' => (string) ($s['hook'] ?? ''), 'station' => home_url('/galeria/' . $ev . '/?allomas=1'), 'show' => home_url('/galeria/' . $ev . '/?vetites=1'), 'has_pw' => !empty($s['pw']), 'photos' => $rows, 'url' => home_url('/galeria/' . $ev . '/'));
		}),
		array('methods' => 'POST', 'permission_callback' => 'cg_is_panel', 'callback' => function ($r) {
			global $wpdb; $ev = $r['ev']; $s = cg_evset($ev);
			if ($r->get_param('title') !== null) { $s['title'] = mb_substr(sanitize_text_field((string) $r->get_param('title')), 0, 120); }
			/* v0.8: AI rendezvényenként – be/ki és keret (képek száma) */
			if ($r->get_param('ai_on') !== null) { $s['ai']['on'] = (bool) $r->get_param('ai_on'); }
			if ($r->get_param('ai_limit') !== null) { $s['ai']['limit'] = max(0, min(5000, (int) $r->get_param('ai_limit'))); }
			if ($r->get_param('hook') !== null) { $hk = trim((string) $r->get_param('hook')); if ($hk === '') { unset($s['hook']); } elseif (preg_match('#^https://[^\s]{4,300}$#', $hk) && wp_http_validate_url($hk)) { $s['hook'] = esc_url_raw($hk); } }
			if ($r->get_param('password') !== null) { $pw = trim((string) $r->get_param('password')); if ($pw === '') { unset($s['pw']); } else { $s['pw'] = wp_hash_password($pw); } }
			cg_evset_put($ev, $s);
			$ph = (string) $r->get_param('photo');
			if ($ph !== '' && cg_tok_ok($ph) && $r->get_param('hidden') !== null) { $wpdb->update(cg_t(), array('hidden' => $r->get_param('hidden') ? 1 : 0), array('ev' => $ev, 'photo' => $ph)); }
			return array('ok' => true, 'has_pw' => !empty($s['pw']), 'title' => (string) ($s['title'] ?? ''), 'hook' => (string) ($s['hook'] ?? ''));
		}),
	));
});
function cg_upload(WP_REST_Request $req) {
	global $wpdb;
	$dev = cg_device();
	if (!$dev) { return new WP_REST_Response(array('ok' => false, 'message' => 'Ismeretlen vagy letiltott gépkulcs.'), 401); }
	$ev = (string) $req->get_param('ev'); $ph = (string) $req->get_param('photo');
	if (!cg_tok_ok($ev) || !cg_tok_ok($ph)) { return new WP_REST_Response(array('ok' => false, 'message' => 'Hibás azonosító.'), 400); }
	$ex = $wpdb->get_row($wpdb->prepare('SELECT id, kind FROM ' . cg_t() . ' WHERE ev = %s AND photo = %s', $ev, $ph));
	/* 2026-11-27: a gép az AI-képet a rendezvény sablonjával is feltölti (kind=aiframed) – ez felülírja a szerver nyers AI-képét */
	if ($ex && $ex->kind === 'ai' && (string) $req->get_param('kind') === 'aiframed') {
		$fp = $req->get_file_params(); $f = isset($fp['file']) ? $fp['file'] : null;
		if (!$f || !empty($f['error']) || !is_uploaded_file($f['tmp_name']) || (int) $f['size'] > 25 * MB_IN_BYTES) { return new WP_REST_Response(array('ok' => false, 'message' => 'Nincs fájl.'), 400); }
		$info = @getimagesize($f['tmp_name']); if (!$info || !in_array($info[2], array(IMAGETYPE_JPEG, IMAGETYPE_PNG), true)) { return new WP_REST_Response(array('ok' => false, 'message' => 'Csak JPG / PNG.'), 415); }
		$dir = cg_dir() . '/' . $ev; $ed = wp_get_image_editor($f['tmp_name']);
		if (is_wp_error($ed)) { return new WP_REST_Response(array('ok' => false, 'message' => 'A kép nem dolgozható fel.'), 415); }
		$ed->resize(2000, 2000, false); $ed->set_quality(86); $sv = $ed->save($dir . '/' . $ph . '.jpg', 'image/jpeg');
		if (is_wp_error($sv)) { return new WP_REST_Response(array('ok' => false, 'message' => 'Mentési hiba.'), 500); }
		$th = wp_get_image_editor($sv['path']); if (!is_wp_error($th)) { $th->resize(480, 480, false); $th->set_quality(78); $th->save($dir . '/' . $ph . '_t.jpg', 'image/jpeg'); }
		$wpdb->update(cg_t(), array('w' => (int) $sv['width'], 'h' => (int) $sv['height'], 'bytes' => (int) @filesize($sv['path'])), array('id' => (int) $ex->id));
		return array('ok' => true, 'replaced' => true, 'url' => home_url('/galeria/' . $ev . '/' . $ph));
	}
	if ($ex) { return array('ok' => true, 'dup' => true, 'url' => home_url('/galeria/' . $ev . '/' . $ph)); }
	$fp = $req->get_file_params(); $f = isset($fp['file']) ? $fp['file'] : null;
	if (!$f || !empty($f['error']) || !is_uploaded_file($f['tmp_name'])) { return new WP_REST_Response(array('ok' => false, 'message' => 'Nincs fájl.'), 400); }
	/* v0.3: videó (MP4 / WebM) – a fájl tartalma alapján ellenőrizve, eredeti formában tárolva; a borítókép külön („poster”) */
	$head = (string) @file_get_contents($f['tmp_name'], false, null, 0, 16);
	$vext = substr($head, 4, 4) === 'ftyp' ? 'mp4' : (strncmp($head, "\x1A\x45\xDF\xA3", 4) === 0 ? 'webm' : '');
	if ($vext !== '') {
		if ((int) $f['size'] > 80 * MB_IN_BYTES) { return new WP_REST_Response(array('ok' => false, 'message' => 'Túl nagy videó.'), 413); }
		$kind = in_array((string) $req->get_param('kind'), array('video', 'guestbook'), true) ? (string) $req->get_param('kind') : 'video';
		$dir = cg_dir() . '/' . $ev; wp_mkdir_p($dir);
		if (!is_file($dir . '/index.php')) { @file_put_contents($dir . '/index.php', "<?php // Silence is golden.\n"); }
		if (!@move_uploaded_file($f['tmp_name'], $dir . '/' . $ph . '.' . $vext)) { return new WP_REST_Response(array('ok' => false, 'message' => 'Mentési hiba.'), 500); }
		$po = isset($fp['poster']) ? $fp['poster'] : null; $w = 0; $h = 0;
		if ($po && empty($po['error']) && is_uploaded_file($po['tmp_name']) && @getimagesize($po['tmp_name'])) {
			$ed = wp_get_image_editor($po['tmp_name']);
			if (!is_wp_error($ed)) { $ed->resize(1600, 1600, false); $ed->set_quality(84); $sv = $ed->save($dir . '/' . $ph . '.jpg', 'image/jpeg'); if (!is_wp_error($sv)) { $w = (int) $sv['width']; $h = (int) $sv['height']; $th = wp_get_image_editor($sv['path']); if (!is_wp_error($th)) { $th->resize(480, 480, false); $th->set_quality(78); $th->save($dir . '/' . $ph . '_t.jpg', 'image/jpeg'); } } }
		}
		$d = (string) $req->get_param('date');
		$wpdb->insert(cg_t(), array('ev' => $ev, 'photo' => $ph, 'deal' => (int) $req->get_param('deal'), 'evdate' => preg_match('/^\d{4}-\d{2}-\d{2}$/', $d) ? $d : null, 'device' => mb_substr($dev, 0, 60), 'file' => $ph . '.' . $vext, 'w' => $w, 'h' => $h, 'bytes' => (int) @filesize($dir . '/' . $ph . '.' . $vext), 'kind' => $kind, 'created_at' => current_time('mysql', true)));
		cg_hook($ev, $ph, $kind);
		return array('ok' => true, 'url' => home_url('/galeria/' . $ev . '/' . $ph));
	}
	if ((int) $f['size'] > 25 * MB_IN_BYTES) { return new WP_REST_Response(array('ok' => false, 'message' => 'Túl nagy fájl.'), 413); }
	$info = @getimagesize($f['tmp_name']);
	if (!$info || !in_array($info[2], array(IMAGETYPE_JPEG, IMAGETYPE_PNG), true)) { return new WP_REST_Response(array('ok' => false, 'message' => 'Csak JPG / PNG.'), 415); }
	$dir = cg_dir() . '/' . $ev; wp_mkdir_p($dir);
	if (!is_file($dir . '/index.php')) { @file_put_contents($dir . '/index.php', "<?php // Silence is golden.\n"); }
	/* újrakódolás (biztonság + méret): legfeljebb 2000 px, JPG; és 480 px-es bélyegkép */
	$ed = wp_get_image_editor($f['tmp_name']);
	if (is_wp_error($ed)) { return new WP_REST_Response(array('ok' => false, 'message' => 'A kép nem dolgozható fel.'), 415); }
	$ed->resize(2000, 2000, false); $ed->set_quality(86);
	$sv = $ed->save($dir . '/' . $ph . '.jpg', 'image/jpeg');
	if (is_wp_error($sv)) { return new WP_REST_Response(array('ok' => false, 'message' => 'Mentési hiba.'), 500); }
	$th = wp_get_image_editor($dir . '/' . $ph . '.jpg');
	if (!is_wp_error($th)) { $th->resize(480, 480, false); $th->set_quality(78); $th->save($dir . '/' . $ph . '_t.jpg', 'image/jpeg'); }
	$d = (string) $req->get_param('date');
	$wpdb->insert(cg_t(), array('ev' => $ev, 'photo' => $ph, 'deal' => (int) $req->get_param('deal'), 'evdate' => preg_match('/^\d{4}-\d{2}-\d{2}$/', $d) ? $d : null, 'device' => mb_substr($dev, 0, 60), 'file' => $ph . '.jpg', 'w' => (int) $sv['width'], 'h' => (int) $sv['height'], 'bytes' => (int) @filesize($sv['path']), 'created_at' => current_time('mysql', true)));
	cg_hook($ev, $ph, 'photo');
	return array('ok' => true, 'url' => home_url('/galeria/' . $ev . '/' . $ph));
}

/* ---------- nyilvános oldalak: /galeria/<ev>/ és /galeria/<ev>/<kép> (?dl=1 letöltés) */
add_action('init', function () {
	$p = (string) parse_url(isset($_SERVER['REQUEST_URI']) ? $_SERVER['REQUEST_URI'] : '', PHP_URL_PATH);
	/* v0.7 mobil alkalmazás (PWA): rövid cím + ikonok */
	/* (kiterjesztés nélkül: a .png címeket a webszerver statikus fájlként keresné, a WordPress meg sem kapná) */
	if (preg_match('#^/galeria/app(?:/icon-(192|512))?/?$#', $p, $am)) {
		if (!empty($am[1])) { header('Content-Type: image/png'); header('Cache-Control: public, max-age=604800'); echo base64_decode($am[1] === '192' ? CG_ICON_192 : CG_ICON_512); exit; }
		wp_redirect(content_url('/plugins/crazy-booth-ui/mobil.html'), 302); exit;
	}
	/* 2026-12-03: a puszta /galeria/ (és bármi más, ami nem rendezvény- vagy képcím) a főoldalra visz – idegen kutakodó ne lásson semmit */
	if (preg_match('#^/galeria/?$#', $p) || (strpos($p, '/galeria/') === 0 && !preg_match('#^/galeria/([a-z0-9]{6,32})(?:/([a-z0-9]{6,32}|zip))?/?$#', $p))) { wp_redirect('https://eventcrazy.hu/', 302); exit; }
	if (!preg_match('#^/galeria/([a-z0-9]{6,32})(?:/([a-z0-9]{6,32}|zip))?/?$#', $p, $m)) { return; }
	nocache_headers(); header('X-Robots-Tag: noindex, nofollow', true);
	global $wpdb;
	$ev = $m[1]; $ph = isset($m[2]) ? $m[2] : '';
	/* jelszó beküldése */
	if ($ph === '' && $_SERVER['REQUEST_METHOD'] === 'POST' && isset($_POST['pw'])) {
		$s = cg_evset($ev);
		if (!empty($s['pw']) && wp_check_password(wp_unslash((string) $_POST['pw']), $s['pw'])) {
			setcookie('cg_' . $ev, hash_hmac('sha256', $ev . '|' . $s['pw'], wp_salt('auth')), array('expires' => time() + 30 * DAY_IN_SECONDS, 'path' => '/galeria/' . $ev . '/', 'secure' => true, 'httponly' => true, 'samesite' => 'Lax'));
			wp_safe_redirect(home_url('/galeria/' . $ev . '/')); exit;
		}
		cg_page('pw', $ev, array('bad' => 1)); exit;
	}
	/* összes kép ZIP-ben */
	if ($ph === 'zip') {
		if (!cg_unlocked($ev)) { cg_page('pw', $ev, array()); exit; }
		$rows = $wpdb->get_results($wpdb->prepare('SELECT photo, file, created_at FROM ' . cg_t() . ' WHERE ev = %s AND hidden = 0 ORDER BY id', $ev));
		if (($nap = cg_nap()) !== '') { $rows = array_values(array_filter($rows, function ($r) use ($nap) { return cg_day($r->created_at) === $nap; })); }
		if (!$rows || !class_exists('ZipArchive')) { cg_page('empty', $ev, null); exit; }
		@set_time_limit(120);
		$tmp = cg_tmp('zip'); $z = new ZipArchive();
		if ($z->open($tmp, ZipArchive::CREATE | ZipArchive::OVERWRITE) !== true) { status_header(500); exit; }
		$i = 0; foreach ($rows as $r) { $f = cg_dir() . '/' . $ev . '/' . $r->file; if (is_file($f)) { $z->addFile($f, sprintf('eventcrazy-%03d.', ++$i) . strtolower(pathinfo($r->file, PATHINFO_EXTENSION))); } }
		$z->close();
		header('Content-Type: application/zip'); header('Content-Length: ' . filesize($tmp)); header('Content-Disposition: attachment; filename="eventcrazy-fotok' . (cg_nap() !== '' ? '-' . cg_nap() : '') . '.zip"');
		readfile($tmp); @unlink($tmp); exit;
	}
	if ($ph !== '') {
		$row = $wpdb->get_row($wpdb->prepare('SELECT * FROM ' . cg_t() . ' WHERE ev = %s AND photo = %s AND hidden = 0', $ev, $ph));
		if ($row && isset($_GET['dl'])) {
			$path = cg_dir() . '/' . $ev . '/' . $row->file;
			if (!is_file($path)) { status_header(404); exit; }
			$ext = strtolower(pathinfo($row->file, PATHINFO_EXTENSION));
			header('Content-Type: ' . ($ext === 'mp4' ? 'video/mp4' : ($ext === 'webm' ? 'video/webm' : 'image/jpeg'))); header('Content-Length: ' . filesize($path));
			header('Content-Disposition: attachment; filename="eventcrazy-' . $ph . '.' . $ext . '"');
			readfile($path); exit;
		}
		cg_page($row ? 'photo' : 'wait', $ev, $row); exit;
	}
	if (!cg_unlocked($ev)) { cg_page('pw', $ev, array()); exit; }
	if (isset($_GET['allomas'])) { cg_station($ev); exit; }
	if (isset($_GET['vetites'])) { cg_show($ev); exit; }
	$rows = $wpdb->get_results($wpdb->prepare('SELECT * FROM ' . cg_t() . ' WHERE ev = %s AND hidden = 0 ORDER BY id DESC LIMIT 2000', $ev));
	cg_page($rows ? 'event' : 'empty', $ev, $rows); exit;
}, 1);

function cg_page($kind, $ev, $data) {
	$u = cg_url() . '/' . $ev . '/';
	$css = ':root{--n:#141C33;--o:#E8894A;--g:linear-gradient(120deg,#E8894A,#F2B35B)}*{box-sizing:border-box}body{margin:0;background:#F6F3EE;color:#1A1F2B;font:16px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif}'
		. 'header{background:var(--n);color:#fff;padding:12px 16px;font:800 20px system-ui,sans-serif}header span{background:var(--g);-webkit-background-clip:text;background-clip:text;color:transparent}'
		. 'main{max-width:1100px;margin:0 auto;padding:16px}h1{font-size:22px;margin:4px 0 12px}.big{display:block;max-width:100%;max-height:72vh;margin:0 auto 14px;border-radius:10px;box-shadow:0 10px 30px rgba(20,28,51,.18);background:#fff}'
		. '.btn{display:flex;align-items:center;justify-content:center;max-width:420px;margin:0 auto 10px;height:52px;border-radius:999px;background:var(--g);color:#141C33;font-weight:800;text-decoration:none;font-size:17px}.btn.ghost{background:#fff;border:1.5px solid var(--o);color:#B85A1C}'
		. '.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:8px}.grid a{position:relative;display:block;aspect-ratio:2/3;background:#e9e4dc center/cover no-repeat;border-radius:8px}.grid .pl{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:44px;height:44px;border-radius:50%;background:rgba(0,0,0,.55);color:#fff;font-style:normal;display:flex;align-items:center;justify-content:center;font-size:18px}.mu{color:#5B6275;text-align:center}'
		. '.rp{width:100%;cursor:pointer;font:inherit;font-weight:800}.rp[hidden]{display:none}'
		. '.back{display:inline-flex;align-items:center;gap:6px;margin:0 0 12px;padding:8px 14px;border-radius:999px;background:#fff;border:1.5px solid #E7E2DA;color:#1A1F2B;font-weight:700;font-size:15px;text-decoration:none}.back:hover{border-color:#E8894A}'
		. '.big.zoom{cursor:zoom-in}.lb{position:fixed;inset:0;z-index:99;background:rgba(14,18,32,.92);display:flex;align-items:center;justify-content:center;padding:2vh 2vw;cursor:zoom-out}.lb[hidden]{display:none}.lb img{max-width:96vw;max-height:96vh;width:auto;height:auto;object-fit:contain;border-radius:6px;box-shadow:0 20px 60px rgba(0,0,0,.5);background:#fff}'
		. '.lbx{position:absolute;top:12px;right:16px;width:44px;height:44px;border:0;border-radius:50%;background:rgba(255,255,255,.14);color:#fff;font-size:28px;line-height:1;cursor:pointer}.lbn{position:absolute;top:50%;transform:translateY(-50%);width:52px;height:72px;border:0;border-radius:12px;background:rgba(255,255,255,.14);color:#fff;font-size:44px;line-height:1;cursor:pointer}.lbn.p{left:12px}.lbn.n{right:12px}.lbx:hover,.lbn:hover{background:rgba(255,255,255,.26)}.lb.gl{cursor:default}.lb.gl img{max-height:86vh;cursor:pointer}.lbf{position:absolute;bottom:12px;left:0;right:0;display:flex;justify-content:center;align-items:center;gap:16px;color:#E9EAF0;font-size:14px}.lbf a{color:#141C33;background:var(--g);border-radius:999px;padding:7px 18px;font-weight:800;text-decoration:none}@media (max-width:640px){.lbn{width:40px;height:56px;font-size:34px}}'
		. '.days{display:flex;flex-wrap:wrap;gap:8px;justify-content:center;margin:0 0 14px}.days a{padding:8px 16px;border-radius:999px;background:#fff;border:1.5px solid #E7E2DA;color:#1A1F2B;font-weight:700;font-size:15px;text-decoration:none}.days a.on{background:var(--n);border-color:var(--n);color:#fff}'
		. 'footer{text-align:center;color:#5B6275;font-size:13px;padding:20px}';
	$refresh = $kind === 'wait' ? '<meta http-equiv="refresh" content="15">' : '';
	echo '<!doctype html><html lang="hu"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow">' . $refresh . '<title>EventCrazy fotók</title><style>' . $css . '</style></head><body><header>Event<span>Crazy</span></header><main>';
	$st = cg_evset($ev); $title = isset($st['title']) ? (string) $st['title'] : '';
	if ($title !== '') { echo '<h1>' . esc_html($title) . '</h1>'; }
	if ($kind === 'pw') {
		echo '<h1>' . ($title !== '' ? 'A galéria jelszóval védett' : 'Jelszóval védett galéria') . '</h1><p class="mu">Az összes fotó megtekintéséhez add meg a jelszót, amit a szervezőtől kaptál.</p>';
		echo '<form method="post" style="max-width:420px;margin:0 auto"><input type="password" name="pw" required autofocus placeholder="Jelszó" style="width:100%;height:50px;border-radius:12px;border:1.5px solid #E7E2DA;padding:0 14px;font-size:16px;margin-bottom:10px">';
		if (!empty($data['bad'])) { echo '<p class="mu" style="color:#C2392F">Hibás jelszó – próbáld újra.</p>'; }
		echo '<button class="btn" style="width:100%;border:0;cursor:pointer">Megnyitás</button></form>';
	} elseif ($kind === 'photo') {
		/* 2026-12-02: a QR-kódos fotóoldal csak az adott képet mutatja – nincs link a rendezvény többi fotójára (a felhasználó kérése) */
		if (preg_match('/\.(mp4|webm)$/', $data->file)) { echo '<video class="big" src="' . esc_url($u . $data->file) . '"' . (is_file(cg_dir() . '/' . $ev . '/' . $data->photo . '.jpg') ? ' poster="' . esc_url($u . $data->photo . '.jpg') . '"' : '') . ' controls autoplay muted playsinline id="v1"></video>'
			. '<button type="button" class="btn ghost rp" id="rp" hidden onclick="var v=document.getElementById(\'v1\');v.currentTime=0;v.play();this.hidden=true">↻ Újrajátszás</button>'
			. '<script>(function(){var v=document.getElementById("v1"),b=document.getElementById("rp");if(v&&b){v.addEventListener("ended",function(){b.hidden=false});v.addEventListener("play",function(){b.hidden=true})}})();</script>'; } /* 2026-11-28: egyszeri lejátszás + újrajátszás gomb */
		else { echo '<img class="big zoom" src="' . esc_url($u . $data->file . '?v=' . (int) $data->bytes) . '" alt="A fotód" title="Kattints a nagyításhoz">'
			/* 12-14: kattintásra akkorára nagyít, amekkora kifér a képernyőre (asztali gépen); kattintás / Esc: vissza */
			. '<div class="lb" id="lb" hidden><img alt="A fotód nagyítva"></div><script>(function(){var i=document.querySelector(".big.zoom"),b=document.getElementById("lb");if(!i||!b)return;var o=b.querySelector("img");o.src=i.src;function c(){b.hidden=true;document.body.style.overflow=""}i.addEventListener("click",function(){b.hidden=false;document.body.style.overflow="hidden"});b.addEventListener("click",c);document.addEventListener("keydown",function(e){if(e.key==="Escape")c()})})();</script>'; }
		echo '<a class="btn" href="?dl=1">Letöltés</a>';
		echo '<p class="mu">Tipp: telefonon a képet hosszan nyomva is elmentheted.</p>';
	} elseif ($kind === 'wait') {
		echo '<h1>A fotód úton van…</h1><p class="mu">A kép feltöltése folyamatban – ez az oldal magától frissül. Ha a helyszínen gyenge a net, pár perc is lehet.</p>';
	} elseif ($kind === 'event') {
		/* 12-15: több napos rendezvénynél napok szerinti bontás – minden napnak saját linkje (?nap=ÉÉÉÉ-HH-NN) */
		$days = array(); foreach ($data as $r) { $days[cg_day($r->created_at)] = 1; } ksort($days); $nap = cg_nap(); if (!isset($days[$nap])) { $nap = ''; }
		if ($nap !== '') { $data = array_values(array_filter($data, function ($r) use ($nap) { return cg_day($r->created_at) === $nap; })); }
		$hn = function ($d) { $m = array('', 'jan.', 'febr.', 'márc.', 'ápr.', 'máj.', 'jún.', 'júl.', 'aug.', 'szept.', 'okt.', 'nov.', 'dec.'); return $m[(int) substr($d, 5, 2)] . ' ' . (int) substr($d, 8, 2) . '.'; };
		echo '<h1>' . ($title !== '' ? 'Fotók' : 'A rendezvény fotói') . ($nap !== '' ? ' – ' . esc_html($hn($nap)) : '') . ' <small class="mu">(' . count($data) . ')</small></h1>';
		if (count($days) > 1) { echo '<nav class="days"><a href="' . esc_url(home_url('/galeria/' . $ev . '/')) . '"' . ($nap === '' ? ' class="on"' : '') . '>Mindegyik nap</a>'; foreach (array_keys($days) as $d) { echo '<a href="' . esc_url(home_url('/galeria/' . $ev . '/?nap=' . $d)) . '"' . ($nap === $d ? ' class="on"' : '') . '>' . esc_html($hn($d)) . '</a>'; } echo '</nav>'; }
		echo '<a class="btn ghost" href="' . esc_url(home_url('/galeria/' . $ev . '/zip' . ($nap !== '' ? '?nap=' . $nap : ''))) . '" style="margin-bottom:14px">' . ($nap !== '' ? 'A nap összes fotója (ZIP)' : 'Összes letöltése (ZIP)') . '</a><div class="grid">';
		foreach ($data as $r) { $vid = preg_match('/\.(mp4|webm)$/', $r->file); echo '<a href="' . esc_url(home_url('/galeria/' . $ev . '/' . $r->photo)) . '"' . ($vid ? '' : ' data-full="' . esc_url($u . $r->file . '?v=' . (int) $r->bytes) . '"') . ' style="background-image:url(' . esc_url($u . $r->photo . '_t.jpg?v=' . (int) $r->bytes) . ')" aria-label="' . ($vid ? 'Videó' : 'Fotó') . '">' . ($vid ? '<i class="pl">▶</i>' : '') . '</a>'; }
		echo '</div>';
		/* 12-16: egységes csempék – mind a galéria leggyakoribb képarányát kapja (pl. álló, keretes fotó), a más arányú kép (pl. karikatúra-rajz videója) ebbe vágódik; megnyitva a teljes kép látszik */
		$cnt = array(); foreach ($data as $r) { if ((int) $r->w > 0 && (int) $r->h > 0 && !preg_match('/\.(mp4|webm)$/', $r->file)) { $q = (string) round($r->w / $r->h, 2); $cnt[$q] = ($cnt[$q] ?? 0) + 1; } }
		if ($cnt) { arsort($cnt); $q = (float) array_key_first($cnt); echo '<style>.grid a{aspect-ratio:' . max(0.3, min(3.5, $q)) . '}</style>'; }
		/* 12-14: kattintásra nagy nézet léptetéssel (nyilak, ← →, húzás, Esc); a videó a saját oldalán nyílik */
		echo '<div class="lb gl" id="glb" hidden><button type="button" class="lbx" data-c aria-label="Bezárás">×</button><button type="button" class="lbn p" data-p aria-label="Előző">‹</button><img alt="Fotó"><button type="button" class="lbn n" data-n aria-label="Következő">›</button><div class="lbf"><span data-i></span><a data-dl download>Letöltés</a></div></div>'
			. '<script>(function(){var A=[].slice.call(document.querySelectorAll(".grid a[data-full]")),b=document.getElementById("glb");if(!A.length||!b)return;var im=b.querySelector("img"),ix=0,dl=b.querySelector("[data-dl]"),ct=b.querySelector("[data-i]");'
			. 'function go(i){ix=(i+A.length)%A.length;var a=A[ix];im.src=a.getAttribute("data-full");dl.href=a.getAttribute("href")+"?dl=1";ct.textContent=(ix+1)+" / "+A.length;var nx=A[(ix+1)%A.length];(new Image()).src=nx.getAttribute("data-full")}'
			. 'function cl(){b.hidden=true;document.body.style.overflow=""}'
			. 'A.forEach(function(a,i){a.addEventListener("click",function(e){if(e.ctrlKey||e.metaKey||e.shiftKey)return;e.preventDefault();go(i);b.hidden=false;document.body.style.overflow="hidden"})});'
			. 'b.querySelector("[data-p]").onclick=function(e){e.stopPropagation();go(ix-1)};b.querySelector("[data-n]").onclick=function(e){e.stopPropagation();go(ix+1)};b.querySelector("[data-c]").onclick=cl;'
			. 'b.addEventListener("click",function(e){if(e.target===b)cl()});im.addEventListener("click",function(e){e.stopPropagation();go(ix+1)});'
			. 'document.addEventListener("keydown",function(e){if(b.hidden)return;if(e.key==="Escape")cl();if(e.key==="ArrowRight")go(ix+1);if(e.key==="ArrowLeft")go(ix-1)});'
			. 'var sx=null;b.addEventListener("touchstart",function(e){sx=e.touches[0].clientX},{passive:true});b.addEventListener("touchend",function(e){if(sx===null)return;var d=e.changedTouches[0].clientX-sx;if(Math.abs(d)>50)go(ix+(d<0?1:-1));sx=null})})();</script>';
	} else {
		status_header(404);
		echo '<h1>Még nincs itt fotó</h1><p class="mu">Ha most fotóztatok, nézz vissza pár perc múlva.</p>';
	}
	echo '</main><footer>A fotók ' . CG_KEEP_DAYS . ' napig érhetők el. · EventCrazy</footer></body></html>';
}

/* ---------- 60 napnál régebbi képek törlése (naponta) */
add_action('init', function () { if (!wp_next_scheduled('cg_cleanup')) { wp_schedule_event(time() + 600, 'daily', 'cg_cleanup'); } });
/* egy kép végleges törlése: a fájl (kép / videó), a bélyegkép, a borítókép és a sor */
function cg_del_row($r) {
	global $wpdb; $d = cg_dir() . '/' . $r->ev . '/';
	if ((string) $r->file !== '' && strpos((string) $r->file, '/') === false) { @unlink($d . $r->file); }
	@unlink($d . $r->photo . '_t.jpg'); @unlink($d . $r->photo . '.jpg');
	$wpdb->delete(cg_t(), array('id' => (int) $r->id));
}
add_action('cg_cleanup', function () {
	global $wpdb;
	$old = $wpdb->get_results($wpdb->prepare('SELECT id, ev, photo, file FROM ' . cg_t() . ' WHERE created_at < %s LIMIT 5000', gmdate('Y-m-d H:i:s', time() - CG_KEEP_DAYS * DAY_IN_SECONDS)));
	foreach ((array) $old as $r) { cg_del_row($r); }
});
/* v0.9.0: végleges törlés (tömegesen is) – a gép csak a saját maga által feltöltött képeit törölheti, a panel bármelyiket.
 * ev + photos (tömb vagy vesszős lista, max. 500). Ami már nincs meg, az „missing” (a gép sora így újrapróbálható). */
add_action('rest_api_init', function () {
	register_rest_route('crazy-galeria/v1', '/delete', array('methods' => 'POST', 'permission_callback' => '__return_true', 'callback' => function (WP_REST_Request $r) {
		global $wpdb; $dev = cg_device();
		if (!$dev) { return new WP_REST_Response(array('ok' => false, 'code' => 'key', 'message' => 'Ismeretlen vagy letiltott gépkulcs.'), 401); }
		$ev = (string) $r->get_param('ev');
		$L = $r->get_param('photos'); $L = is_array($L) ? $L : explode(',', (string) $L);
		$L = array_values(array_unique(array_filter(array_map(function ($x) { return trim((string) $x); }, $L), 'cg_tok_ok')));
		if (!cg_tok_ok($ev) || !$L) { return new WP_REST_Response(array('ok' => false, 'code' => 'bad', 'message' => 'Hibás azonosító.'), 400); }
		if (count($L) > 500) { return new WP_REST_Response(array('ok' => false, 'code' => 'bad', 'message' => 'Egyszerre legfeljebb 500 kép törölhető.'), 400); }
		$in = implode(',', array_fill(0, count($L), '%s'));
		$rows = (array) $wpdb->get_results($wpdb->prepare('SELECT id, ev, photo, file, device, kind, cost FROM ' . cg_t() . " WHERE ev = %s AND photo IN ($in)", array_merge(array($ev), $L)));
		$panel = $dev === 'Panel'; $me = mb_substr($dev, 0, 60); $done = array(); $denied = array(); $ain = 0; $aic = 0.0;
		foreach ($rows as $x) {
			if (!$panel && (string) $x->device !== $me) { $denied[] = (string) $x->photo; continue; }
			if ((string) $x->kind === 'ai') { $ain++; $aic += (float) $x->cost; }
			cg_del_row($x); $done[] = (string) $x->photo;
		}
		/* az AI-keret és -költség a törlés után is a valós fogyást mutassa */
		if ($ain) { $s = cg_evset($ev); $s['ai']['del_n'] = (int) ($s['ai']['del_n'] ?? 0) + $ain; $s['ai']['del_cost'] = round((float) ($s['ai']['del_cost'] ?? 0) + $aic, 4); cg_evset_put($ev, $s); }
		/* a törölt képek még ki nem nyomtatott nyomtatási feladatai is törlődnek */
		if ($done) { $in2 = implode(',', array_fill(0, count($done), '%s')); $wpdb->query($wpdb->prepare('DELETE FROM ' . cg_pt() . " WHERE ev = %s AND status = 'new' AND photo IN ($in2)", array_merge(array($ev), $done))); }
		$found = array_map(function ($x) { return (string) $x->photo; }, $rows);
		if ($done || $denied) { $G = get_option('cg_del_log', array()); if (!is_array($G)) { $G = array(); } array_unshift($G, array('t' => gmdate('Y-m-d H:i:s'), 'ev' => $ev, 'dev' => $me, 'n' => count($done), 'denied' => count($denied))); update_option('cg_del_log', array_slice($G, 0, 300), false); }
		return array('ok' => true, 'deleted' => $done, 'denied' => $denied, 'missing' => array_values(array_diff($L, $found)));
	}));
});


/* ---------- v0.4 nyomtatási sor: a fotózó gép feladja, a nyomtatóállomás (ugyanarra a rendezvényre állított másik gép) kinyomtatja.
 * Minden hívás gépkulccsal (X-Booth-Key). A kép a galériából jön (a feltöltés után), base64-ben. */
add_action('rest_api_init', function () {
	$dev = function () { return cg_device() ? true : new WP_Error('cg_key', 'Ismeretlen vagy letiltott gépkulcs.', array('status' => 401)); };
	register_rest_route('crazy-galeria/v1', '/print', array('methods' => 'POST', 'permission_callback' => $dev, 'callback' => function ($r) {
		global $wpdb; $ev = (string) $r->get_param('ev'); $ph = (string) $r->get_param('photo');
		if (!cg_tok_ok($ev) || !cg_tok_ok($ph)) { return new WP_REST_Response(array('ok' => false, 'message' => 'Hibás azonosító.'), 400); }
		$now = current_time('mysql', true);
		$wpdb->insert(cg_pt(), array('ev' => $ev, 'photo' => $ph, 'copies' => max(1, min(10, (int) $r->get_param('copies'))), 'src' => mb_substr((string) cg_device(), 0, 60), 'status' => 'new', 'created_at' => $now, 'updated_at' => $now));
		$ahead = (int) $wpdb->get_var($wpdb->prepare('SELECT COUNT(*) FROM ' . cg_pt() . " WHERE ev = %s AND status IN ('new','taken') AND id < %d", $ev, $wpdb->insert_id));
		return array('ok' => true, 'id' => (int) $wpdb->insert_id, 'ahead' => $ahead);
	}));
	register_rest_route('crazy-galeria/v1', '/print/next', array('methods' => 'GET', 'permission_callback' => $dev, 'callback' => function ($r) {
		global $wpdb; $ev = (string) $r->get_param('ev'); $st = mb_substr((string) cg_device(), 0, 60);
		if (!cg_tok_ok($ev)) { return new WP_REST_Response(array('ok' => false, 'message' => 'Hibás azonosító.'), 400); }
		$now = current_time('mysql', true); $pt = cg_pt();
		/* 3 percnél régebben felvett, de le nem zárt feladat visszakerül a sorba; 3 napnál régebbi lezártak törlése */
		$wpdb->query($wpdb->prepare("UPDATE $pt SET status = 'new', station = '' WHERE status = 'taken' AND updated_at < %s", gmdate('Y-m-d H:i:s', time() - 180)));
		$wpdb->query($wpdb->prepare("DELETE FROM $pt WHERE status IN ('done','err') AND updated_at < %s", gmdate('Y-m-d H:i:s', time() - 3 * 86400)));
		$waiting = (int) $wpdb->get_var($wpdb->prepare("SELECT COUNT(*) FROM $pt WHERE ev = %s AND status = 'new'", $ev));
		/* csak a már feltöltött képek */
		$job = $wpdb->get_row($wpdb->prepare("SELECT p.id, p.photo, p.copies, p.src, g.file FROM $pt p JOIN " . cg_t() . " g ON g.ev = p.ev AND g.photo = p.photo WHERE p.ev = %s AND p.status = 'new' ORDER BY p.id LIMIT 1", $ev));
		if (!$job) { return array('ok' => true, 'job' => null, 'waiting' => $waiting); }
		$ok = $wpdb->query($wpdb->prepare("UPDATE $pt SET status = 'taken', station = %s, updated_at = %s WHERE id = %d AND status = 'new'", $st, $now, $job->id));
		if (!$ok) { return array('ok' => true, 'job' => null, 'waiting' => $waiting); }
		$f = cg_dir() . '/' . $ev . '/' . $job->file;
		if (!is_file($f) || !preg_match('/\.jpg$/', $job->file)) { $wpdb->update($pt, array('status' => 'err', 'msg' => 'nincs nyomtatható kép', 'updated_at' => $now), array('id' => $job->id)); return array('ok' => true, 'job' => null, 'waiting' => $waiting - 1); }
		return array('ok' => true, 'waiting' => $waiting - 1, 'job' => array('id' => (int) $job->id, 'photo' => $job->photo, 'copies' => (int) $job->copies, 'src' => $job->src, 'img' => 'data:image/jpeg;base64,' . base64_encode(file_get_contents($f))));
	}));
	register_rest_route('crazy-galeria/v1', '/print/(?P<id>\d+)', array('methods' => 'POST', 'permission_callback' => $dev, 'callback' => function ($r) {
		global $wpdb; $s = $r->get_param('status') === 'done' ? 'done' : ($r->get_param('status') === 'new' ? 'new' : 'err');
		$wpdb->update(cg_pt(), array('status' => $s, 'msg' => mb_substr(sanitize_text_field((string) $r->get_param('msg')), 0, 190), 'updated_at' => current_time('mysql', true)), array('id' => (int) $r['id']));
		return array('ok' => true);
	}));
	/* a sor állapota (a fotózó gép és az állomás kijelzőjéhez) */
	register_rest_route('crazy-galeria/v1', '/print/status', array('methods' => 'GET', 'permission_callback' => $dev, 'callback' => function ($r) {
		global $wpdb; $ev = (string) $r->get_param('ev'); $pt = cg_pt();
		if (!cg_tok_ok($ev)) { return new WP_REST_Response(array('ok' => false, 'message' => 'Hibás azonosító.'), 400); }
		$rows = $wpdb->get_results($wpdb->prepare("SELECT status, COUNT(*) n, SUM(copies) c FROM $pt WHERE ev = %s GROUP BY status", $ev), ARRAY_A);
		$o = array('new' => 0, 'taken' => 0, 'done' => 0, 'err' => 0, 'copies' => 0);
		foreach ($rows as $x) { $o[$x['status']] = (int) $x['n']; if ($x['status'] === 'done') { $o['copies'] = (int) $x['c']; } }
		$o['stations'] = $wpdb->get_col($wpdb->prepare("SELECT DISTINCT station FROM $pt WHERE ev = %s AND station <> '' AND updated_at > %s", $ev, gmdate('Y-m-d H:i:s', time() - 600)));
		$o['last_err'] = (string) $wpdb->get_var($wpdb->prepare("SELECT msg FROM $pt WHERE ev = %s AND status = 'err' ORDER BY updated_at DESC LIMIT 1", $ev));
		return array('ok' => true) + $o;
	}));
});

/* ---------- v0.5 webhook: új fotónál / videónál POST az ügyfél rendszerébe (csak a fotó linkje – személyes adat nélkül).
 * Beállítás a panelből (Fotógaléria kezelése → Webhook). A tartalékon a WP kimenő kérései tiltva vannak, ezért curl. */
function cg_hook($ev, $ph, $kind) {
	$s = cg_evset($ev); $url = isset($s['hook']) ? (string) $s['hook'] : '';
	if ($url === '' || !function_exists('curl_init')) { return; }
	$body = wp_json_encode(array('event' => $ev, 'photo' => $ph, 'kind' => $kind, 'url' => home_url('/galeria/' . $ev . '/' . $ph), 'gallery' => home_url('/galeria/' . $ev . '/'), 'time' => gmdate('c')));
	$ch = curl_init($url);
	curl_setopt_array($ch, array(CURLOPT_POST => true, CURLOPT_POSTFIELDS => $body, CURLOPT_HTTPHEADER => array('Content-Type: application/json', 'User-Agent: EventCrazy-Galeria/' . CG_VER), CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 4, CURLOPT_CONNECTTIMEOUT => 3, CURLOPT_FOLLOWLOCATION => false, CURLOPT_PROTOCOLS => CURLPROTO_HTTPS));
	curl_exec($ch); curl_close($ch);
}

/* ---------- v0.5 megosztó állomás: /galeria/<ev>/?allomas=1 – tabletre, a sorban álló vendégeknek: a legfrissebb képek,
 * koppintásra nagyban + QR a letöltéshez. 20 mp-enként frissül (nyitott kép mellett nem). */
function cg_station($ev) {
	global $wpdb;
	$rows = $wpdb->get_results($wpdb->prepare('SELECT photo, file FROM ' . cg_t() . ' WHERE ev = %s AND hidden = 0 ORDER BY id DESC LIMIT 30', $ev));
	$u = cg_url() . '/' . $ev . '/'; $st = cg_evset($ev); $title = (string) ($st['title'] ?? '');
	nocache_headers();
	echo '<!doctype html><html lang="hu"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Fotók – megosztás</title>';
	echo '<script src="https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js"></script>';
	echo '<style>*{box-sizing:border-box}body{margin:0;background:#0E1220;color:#fff;font:16px/1.4 system-ui,-apple-system,sans-serif;-webkit-user-select:none;user-select:none}header{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:14px 18px;flex-wrap:wrap}header b{font-size:22px}header span{color:rgba(255,255,255,.7)}'
		. '.g{display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:10px;padding:0 18px 18px}.g button{position:relative;aspect-ratio:2/3;border:0;border-radius:12px;background:#1E2848 center/cover no-repeat;cursor:pointer}.g i{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:48px;height:48px;border-radius:50%;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;font-style:normal}'
		. '.ov{position:fixed;inset:0;background:rgba(8,10,20,.94);display:none;align-items:center;justify-content:center;gap:4vw;padding:4vh 4vw}.ov.on{display:flex}.ov img,.ov video{max-height:86vh;max-width:56vw;border-radius:10px}.ov .q{display:flex;flex-direction:column;align-items:center;gap:14px;text-align:center}.ov .q div{background:#fff;padding:14px;border-radius:14px;width:260px;max-width:70vw}.ov .q svg{display:block;width:100%;height:auto}.ov .q b{font-size:24px}.ov .x{position:absolute;top:16px;right:16px;width:60px;height:60px;border-radius:50%;border:2px solid rgba(255,255,255,.35);background:rgba(0,0,0,.4);color:#fff;font-size:28px}'
		. '@media (max-aspect-ratio:1/1){.ov{flex-direction:column}.ov img,.ov video{max-width:90vw;max-height:56vh}}.e{padding:40px;text-align:center;color:rgba(255,255,255,.7)}</style></head><body>';
	echo '<header><b>' . esc_html($title !== '' ? $title : 'A rendezvény fotói') . '</b><span>Koppints a fotódra, és töltsd le QR-ral</span></header>';
	if (!$rows) { echo '<p class="e">Még nincs fotó – az első képek pár percen belül megjelennek.</p>'; }
	echo '<div class="g">';
	foreach ($rows as $r) { $vid = preg_match('/\.(mp4|webm)$/', $r->file); echo '<button type="button" data-u="' . esc_url(home_url('/galeria/' . $ev . '/' . $r->photo)) . '" data-src="' . esc_url($u . $r->file) . '" data-v="' . ($vid ? 1 : 0) . '" style="background-image:url(' . esc_url($u . $r->photo . '_t.jpg') . ')">' . ($vid ? '<i>▶</i>' : '') . '</button>'; }
	echo '</div><div class="ov" id="ov"><button class="x" type="button" id="x" aria-label="Bezárás">✕</button><div id="m"></div><div class="q"><div id="qr"></div><b>Olvasd be a telefonoddal!</b><span>és töltsd le a fotódat</span></div></div>';
	echo '<script>(function(){var ov=document.getElementById("ov"),t=0,r=0;function close(){ov.classList.remove("on");document.getElementById("m").innerHTML="";clearTimeout(t);}'
		. 'function rl(){clearTimeout(r);r=setTimeout(function(){if(!ov.classList.contains("on"))location.reload();else rl();},20000);}rl();'
		. 'document.querySelector(".g").addEventListener("click",function(e){var b=e.target.closest("button");if(!b)return;var m=document.getElementById("m");m.innerHTML=b.dataset.v==="1"?"<video autoplay muted loop playsinline></video>":"<img alt=\"\">";m.firstChild.src=b.dataset.src;'
		. 'var q=document.getElementById("qr");q.innerHTML="";try{var c=qrcode(0,"M");c.addData(b.dataset.u);c.make();q.innerHTML=c.createSvgTag({cellSize:7,margin:0});}catch(x){q.textContent=b.dataset.u;}ov.classList.add("on");clearTimeout(t);t=setTimeout(close,45000);});'
		. 'document.getElementById("x").addEventListener("click",close);ov.addEventListener("click",function(e){if(e.target===ov)close();});})();</script></body></html>';
}

/* ---------- v0.6 élő diavetítés (TV / projektor): /galeria/<ev>/?vetites=1 – a legfrissebb képek váltakozva,
 * az újonnan feltöltött kép azonnal nagyban („Friss!”), sarokban QR a galériához. A jelszó itt is érvényes. */
add_action('rest_api_init', function () {
	register_rest_route('crazy-galeria/v1', '/latest/(?P<ev>[a-z0-9]{6,32})', array('methods' => 'GET', 'permission_callback' => '__return_true', 'callback' => function ($r) {
		global $wpdb; $ev = $r['ev'];
		if (!cg_unlocked($ev)) { return new WP_REST_Response(array('ok' => false), 403); }
		return array('ok' => true, 'photos' => cg_latest($ev, (int) $r->get_param('after')));
	}));
});
function cg_latest($ev, $after = 0) {
	global $wpdb; $u = cg_url() . '/' . $ev . '/';
	$rows = $wpdb->get_results($wpdb->prepare('SELECT id, photo, file, kind FROM ' . cg_t() . ' WHERE ev = %s AND hidden = 0 AND id > %d ORDER BY id DESC LIMIT 40', $ev, $after));
	$out = array();
	foreach ($rows as $x) { $out[] = array('id' => (int) $x->id, 'v' => preg_match('/\.(mp4|webm)$/', $x->file) ? 1 : 0, 'src' => $u . $x->file, 'poster' => $u . $x->photo . '.jpg'); }
	return $out;
}
function cg_show($ev) {
	$st = cg_evset($ev); $title = (string) ($st['title'] ?? '');
	nocache_headers();
	$init = wp_json_encode(cg_latest($ev));
	echo '<!doctype html><html lang="hu"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Diavetítés</title>';
	echo '<script src="https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js"></script>';
	echo '<style>html,body{margin:0;height:100%;background:#000;overflow:hidden;cursor:none;font-family:system-ui,-apple-system,sans-serif;color:#fff}.s{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;opacity:0;transition:opacity .9s ease}.s.on{opacity:1}.s img,.s video{max-width:100%;max-height:100%;object-fit:contain}'
		. '.bar{position:absolute;left:0;right:0;bottom:0;display:flex;align-items:flex-end;justify-content:space-between;gap:20px;padding:2.4vh 2.6vw;background:linear-gradient(transparent,rgba(0,0,0,.65))}.bar b{font-size:3.4vh;font-weight:800;text-shadow:0 2px 10px rgba(0,0,0,.5)}.bar small{display:block;font-size:2vh;opacity:.8;font-weight:400}'
		. '.q{display:flex;align-items:center;gap:1.4vw;font-size:2vh}.q div{background:#fff;padding:.8vh;border-radius:1vh;width:14vh;height:14vh}.q svg{display:block;width:100%;height:100%}'
		. '.new{position:absolute;top:3vh;left:50%;transform:translateX(-50%);background:linear-gradient(120deg,#E8894A,#F2B35B);color:#141C33;font-weight:800;font-size:3vh;padding:1vh 3vh;border-radius:999px;opacity:0;transition:opacity .4s}.new.on{opacity:1}'
		. '.e{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:4vh;opacity:.7}@media (prefers-reduced-motion:reduce){.s{transition:none}}</style></head><body>';
	echo '<div id="st"></div><div class="e" id="e">Itt jelennek meg a fotók…</div><div class="new" id="nw">Friss fotó!</div>';
	echo '<div class="bar"><b>' . esc_html($title !== '' ? $title : 'EventCrazy') . '<small>Az összes fotó a telefonodon →</small></b><div class="q"><div id="qr"></div></div></div>';
	echo '<script>(function(){var L=' . $init . ',api=' . wp_json_encode(rest_url('crazy-galeria/v1/latest/' . $ev)) . ',gal=' . wp_json_encode(home_url('/galeria/' . $ev . '/')) . ',i=0,cur=null,t=0,max=0,fresh=[];'
		. 'L.forEach(function(p){if(p.id>max)max=p.id;});try{var c=qrcode(0,"M");c.addData(gal);c.make();document.getElementById("qr").innerHTML=c.createSvgTag({cellSize:6,margin:0});}catch(x){}'
		. 'function el(p){var d=document.createElement("div");d.className="s";var m=document.createElement(p.v?"video":"img");if(p.v){m.muted=true;m.loop=true;m.playsInline=true;m.autoplay=true;m.poster=p.poster;}m.src=p.src;d.appendChild(m);return d;}'
		. 'function show(p,isNew){var st=document.getElementById("st"),d=el(p);st.appendChild(d);requestAnimationFrame(function(){requestAnimationFrame(function(){d.classList.add("on");});});if(cur){var o=cur;o.classList.remove("on");setTimeout(function(){o.remove();},1000);}cur=d;document.getElementById("e").style.display="none";var n=document.getElementById("nw");n.classList.toggle("on",!!isNew);}'
		. 'function next(){clearTimeout(t);if(fresh.length){show(fresh.shift(),true);t=setTimeout(next,9000);return;}if(!L.length){t=setTimeout(next,3000);return;}i=(i+1)%Math.min(L.length,40);show(L[i],false);t=setTimeout(next,L[i].v?10000:6000);}'
		. 'function poll(){fetch(api+"?after="+max,{credentials:"same-origin",cache:"no-store"}).then(function(r){return r.json();}).then(function(j){if(!j||!j.photos||!j.photos.length)return;var a=j.photos.slice().reverse();a.forEach(function(p){if(p.id>max)max=p.id;L.unshift(p);fresh.push(p);});L=L.slice(0,40);if(fresh.length&&!cur)next();}).catch(function(){});}'
		. 'if(L.length){i=-1;next();}setInterval(poll,8000);if(navigator.wakeLock){navigator.wakeLock.request("screen").catch(function(){});}})();</script></body></html>';
}


/* ---------- v0.7 mobil alkalmazás (telefon / tablet: járkálós fotós és iPad-szelfigép) – a felület: plugins/crazy-booth-ui/mobil.html.
 * A böngésző nem érheti el közvetlenül a panelt (más domain, saját fejléc), ezért a gépkulccsal érkező kéréseket változatlanul továbbítjuk:
 * rendezvények, sablon, vendégadat. A kulcsot nem tároljuk, csak továbbadjuk (a panel ellenőrzi). */
define('CG_PANEL_API', 'https://eventcrazy.hu/wp-json/crazy/v1/booth');
function cg_relay($method, $path, $body = null) {
	$key = isset($_SERVER['HTTP_X_BOOTH_KEY']) ? trim((string) $_SERVER['HTTP_X_BOOTH_KEY']) : '';
	if ((strlen($key) < 20 && !preg_match('/^\d{12}$/', $key)) || strlen($key) > 200 || !function_exists('curl_init')) { return new WP_REST_Response(array('ok' => false, 'message' => 'Hiányzó vagy hibás gépkulcs.'), 401); }
	$ch = curl_init(CG_PANEL_API . $path);
	$h = array('X-Booth-Key: ' . $key, 'Accept: application/json');
	$o = array(CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 25, CURLOPT_CONNECTTIMEOUT => 6, CURLOPT_SSL_VERIFYPEER => true);
	if ($method === 'POST') { $o[CURLOPT_POST] = true; $o[CURLOPT_POSTFIELDS] = wp_json_encode($body); $h[] = 'Content-Type: application/json'; }
	$o[CURLOPT_HTTPHEADER] = $h; curl_setopt_array($ch, $o);
	$res = curl_exec($ch); $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE); curl_close($ch);
	$j = is_string($res) ? json_decode($res, true) : null;
	if (!is_array($j)) { return new WP_REST_Response(array('ok' => false, 'message' => 'A panel most nem érhető el.'), 502); }
	return new WP_REST_Response($j, $code ?: 502);
}
add_action('rest_api_init', function () {
	register_rest_route('crazy-galeria/v1', '/m/events', array('methods' => 'GET', 'permission_callback' => '__return_true', 'callback' => function ($r) { $d = (string) $r->get_param('date'); return cg_relay('GET', '/events?date=' . (preg_match('/^\d{4}-\d{2}-\d{2}$/', $d) ? $d : '')); }));
	register_rest_route('crazy-galeria/v1', '/m/template', array('methods' => 'GET', 'permission_callback' => '__return_true', 'callback' => function ($r) { return cg_relay('GET', '/template?deal=' . (int) $r->get_param('deal')); }));
	register_rest_route('crazy-galeria/v1', '/m/guest', array('methods' => 'POST', 'permission_callback' => '__return_true', 'callback' => function ($r) { $j = $r->get_json_params(); return cg_relay('POST', '/guest', is_array($j) ? $j : array()); }));
});
define('CG_ICON_192', 'iVBORw0KGgoAAAANSUhEUgAAAMAAAADACAYAAABS3GwHAAArq0lEQVR42u2deZxddXn/38/3e85dZ89kJhsJARQhiUlMwCJqEFksarVI0Fao1R+uv9rFuvLTonWt/bX19bO1VaxLA9qCUEVFQVxCkTWBsCQIJmQh20wy+9z1nPP9/v44584MMUBmcu9k7p3zvF6XJMydu5zzfJ7n8zzfZxGmTwTWaeiycGMw/r/X6+5FO88IlFpiA//3EDldRJ1srdGCXQmiiaWOxQYWeVhEBdaaXVj7hGjnXm3M7p69Sx8/UhegV2BjANhpUsqai4J1Cjb6lf/RsfDsRVrZC8C+3MLZWPsCEZVCBOz497bWxPrTACKiJv4DrMVaU0TktwL3g9wVGLmjf9/9e8efuM6BjQYw9QoABeulgvCuruXdNpG6xGLfCLxKlG4GAWsqim6hovEi468RSwOIqZi06P4qQERU9FeLNcEI8EtBvi/l4q29vY/1jHuFG22tgCC1ec31qqL47YvWLtcib8OaK5Vyui0WawxgIjcXXoxp8kaxzCBuNMHoCSgtSiEIxvg9iNoQWPvtgb2bHpsABFNtalRlpVvnVKhOpPgfwNq3KqUTxgZgTTDRAsQ6EMszARExAFFaicaYoIzI9YG1/zgOhHEdm0kAqLyO7e5+cVfgJD6OyLtFSSLUeetHwWys9LEcKxgCEEeUxhpbxtqvar/8mZ6eR3on6lsVePrxynpdcWedi9a+w7iJh0Tr94NJWONXaI4TK38skzOo4oR5ED8AkxCt32/cxEOdi9a+Y5w+rddVeKPjpzxzTlq9QNDfUKIvHqc6Mc2Jpcr0qEKNbHCbJXhH39MP7T9eSiTH8XsCmLmLXnIxqG+i1Hxr/JjqxFJzaiTKcTDmAJi3H9r74G0Rk7FToURTcSEVy246F629RkR9HaHZ2iCIqU4s00CNFNYEItKCqCsyLQvID+//1QS9tLUEgCLMx9o5i9Z8TWv3r60JKpmd+MQ2lunCQaSH1ijtnp9q7l5YGD5wS6T8ajIgkMkqf+viFe0Jk/w3lLrcmsADYqsfywmkRPiitIsxN5RV6T1Dex4dmGCoqwYABdC6eEWraxO3KXHOMsbzI8oTSywnGge+Uq5jrP+AJ+WLh/Y8OhT9wByTYj8/SK4BMK5JXBspfzlW/lhmECVyjPHKSpyzXJO4NlT8a47JwB8Db1+v4StmzqI1X1PKucKGlt+NL3osMwwE2trAF+UuTzfPW1gY/u4toe5us8cBgHUO3BrMWbjmk9pxP2CN78XKH8uMDo6t8bR2z0o1dUth5I5fhjq820whBliv4cagY/6aC7WjbrfW+BFg4oA3lpkeGAciygl8c1H/gc0/q+jyZACgANO19KXdxvMfRqQLay1xeXIs9SEGEcHaXuU6K3t33tfDs2SG1HN4BmXK3gZRujuqX46VP5Z6EYU1RpTuNmVvA+OHZBwDANZrIOhYsOZKpd0LJ5Q3xBJLfQXFxveVdi/sWLDmSiA4WvGcHOXf0rp4RatrEttAuqJDtdj6x1KfVCisjuj1VPnM6HzgGTVDRyj2egUYN3A+LcqZBybm/bHUNxXCWFHOPDdwPh0CYr16Fg9wjYJP2TkL1r5QFI+BjVsVY2kEiSy+GGtY3rd/05NwjcCnzBEeYJsAVpS5WpR2ogbmWPljqftgAKwVpR1R5uoQDNvkCAp0jYIbTceS1WeAerM1vokq7mKJpREwoEKdVm8OdfxGE+r8GAB+pQArvlyllE6Od+rHEkvDeAGjlE6KL1eFXuBXigkc3zbNWzU35ejHQOZGQXIMgFgaLBYQwB4q+sHy0YNbDgGiWLdOAySUvE4ppwtMbP1jaVAvYIxSTldCyesAWLdOKzZ2heZeyWV24lzCWGJpSDdgrSi5DICNXVYA5i45a54JzG8FaYqzP7E0OA0Six1VWr3g0O4HDjoAxrcXau00GeMFcdlDg/p/EZRS41NXq6lVFowxUb3kjKdBgVZuU+AHFwIbHACFWRe1BsQUqAFFa02pVKZQKBIEQU1eP51OkUwmavL61fcCFZ1ng8OaNa49aM+xGOLcf+OJEmFwcJhFi+aZc39vjfei008JjLFV8QTWglLCb554Sv/63s3u3r0HVWtLE2ZGewJRJqyKPoc1a1ynvUdORzg1TP7EdT8NpfxKGB3N8463XVb84mc/mmtqylZ9unJFq0ZHc+rD/+cL2W9fd3OqqSmDMTMWBApjQOTU9h45XWdb55+jRK6ILkwc/DYQ7RkYGOLqD783/8XPfWwkkUjg+b4YY8QEJvyzGg8b/plOpexrf//8UhAEcvsdd7nZbGYmxwRWRBzE3u6ItStRGqxv4gC4QZRfKYZHRrnogpd7f3P1n+eMMcpai+vUbpBHEAQiIvI3V/957v5ND7u/2Hiv29KUJTAzccuPNYjWYvyVClgRq0zDpXwwgeE9V721ABAYg9a1tW1a6zFlf89Vby2YwFCTlFN1ZYWyVk6LUv8x/WkI3RfKZY+5czvs6lXLfEC0mp7QLnofWb1qmT93boctlz1kRqqVSLinTE475hFysdSPWGtJJhI0NWdOCAlvas7YZCJRD+cCRonYldGSujgD1GAgMMGJsW0mmPGHYspag4hdqeLAN5ZZTBh1bPUb3AvMpvedkiuI1aQxRSlBOydmfrF2HJSSGACxnBjRWjEympfe3sMKpq/Aq/I+vb2H1choXnQdEIwYAA1Ie1zHoa9/kF/fvdkFjO9PT4Fa9D7m13dvdvv6B3EdZ8bToRgADSjGGDLpFF/652+kC4WCTiZcW/a8mr5n2fNIJlxbKBT0l/75G+lMOoUxMz/DHgOgEQFgLZl0isef2KHf9s4PNQOScF0LEARB1R8A0evL2975oebHn9ihM+nUDK8KDUU6F62JewCm84JX/mOfm0dXQxytGRga5iWrlvl/95kP51561movkXCrfr/LZU/ue+Ah9yMf/2L2wS1bnfbWFvyZ3xcQA6CmF1aikcRSscrhn4GFwBwdA0rAUeO/L4Q193bCn5MPiDW5XB4LnLr0JHPykoVBNUuVlRJ27d6nd+x8WgmQzWbqoSkmBkDVuaREym7Bt+AFlnIAfqRsCS1YC81JoTmpMNaO1Z5bwsaVkm/pKxgU4BmLsaBFcHX4+44afw8zCUAoFW4OLRbL1CIWSLguqVQCkLrg/c/wkrHqTp3KVJTeMzBatniBRYvQnBSWtDmc0q45s8sl7Qorul0E6GpSdGc1gf1dAI2WDTsHAlwFjx/yGS5Znur3ebLPZ9+wz2Axeg8lpF0hoce9y3PR7YpSJpMJ0ulkdXmWgDE2aoCpP1sae4ApWHol4AWQ8yy+sbSnFcvmuqxe4LJmQYJTOxwWtmjaUoKrBWHcE/gmtO5yFO6vJVRqCzhq/PdGypaDIwE7BwIePuixaV+ZR3s8DowECJBJKFJOCAQT380YADWjOEDesxQ8y5yM4pUnJzl7UYKXL0lyeqdD2hWMDamPF1h8M87dK7GA8ByF5zYszZ3I/UXAEXB1CA6tBC+w7BkK+PXuMg/sK/OrnSV2Dfq4SmhKCkrCOCOWGADHLVpCRRwpWYy1rJqf4A/PTHP+0iRndrloBUXfUvTsmPUVGQ9iqyU2Akc42QaSOqRBIrB70GfjrjK3PF5g464SXmBpSiocFQMhBkAVFF8Ezj8lyZWrMrx8SZLOjCJftuR9O6aQ0136YifQnaQD2YSi6Fs27Stzw2MF/ntbgaGioTWl0DEQYgAc8wWJlHm4aFEC5y1N8u6zsqxbmsRRwmjJ4JnxWGAmSAUMItCUEBwlPNLjce2mHD94vMBw0dCWVmMBcywxAI6eEovoTK5sefWpKd53dqj4SkJPYC3M9PquSkYokxCSjvDIwRAINzyax0Rp2MDEE9BiABxp9YH+gmFJm8OHXtHM5cvTuAqGSzbK0NTXd5oIhJQj/PKpIp+/c5R79pRoSyu08Dup2BgAs5HrKyj7YXZn/fI0nzivhSVtmv6CqUvFPxoQjIW2lFDwLV++N8eX7xmlHFiak4JvYgDMWgA4CoaKls6s4jMXtHLZshQFL6RBToOVCQYmBHtbSnHf3jIfvm2IzfvLzEmrSZ0qxwBohC9NGMAOFAwvW5LkS5e0cXqnQ3/ejJc0NKDYCAgtKWG0ZPmbnw+zYUuO5qRCyewMkGddOXRFwQeKhv+1NsvNfzSHJW2avrxBq8aejiSR1xspWrSCL7+ujf/7mjbKQaXEIvYADa/8noGCZ/n7i1u5am2WoaIhsPXP9SftDaKDtY604q7dJf705gEGCoaWWRYXzBrMa4FSxO2//No23rk22zCB7pQsn4Tf+3DecO6SJN9Z38HSds1wqfHin1nvAbRAwbc0JxXXr+/gnJMSHMqZWXWjn0t8Ay1JYaBg+OMb+9m0z6M9PTs8QcOrgBIoB9CSVHxnfQdnL3TpjZX/GeJE5x3NScV3Lu9g7UJ31niChv6KEmU9Amv55qXtnL3Ipa9gcWPlPyoICr6lOaGeQYcanR6qRlZ+iajPFy5q5dzFSfrysfI/H1XMe2F/w1de305HWlEOZk7NUwyAydxMFQZ4nzy/ZSzgjWnPsdOhsxe5fPPSdgIblnlLDID6uol9ecPbVmd479lZenOGeArq5K7f4bzl5UuSfPaCVkZKpmG9QMOphZbQgq1ekOBzF7RS9ML2w5l0/yZOeZj4mEniqrA48Kq1Wa5claWvQT1oQ32lsIc2LPn90u+3kU3ICeewlrDEIAzGw78rwNWhpXWjh5bxwjU/eu6JnisVloEb/vbVLaxZkGCk3HhBcUMBQCsYKhk+9soW1ix0GSqdmOP9Ss1NYMJ+3uak0JFRtCXDiRGBDSnaYMEyULD05Q15z9KUCH/emVG0JoWEI2PgORFgEMKT8+aE8MWLW0moEJiNhIGGGYviCAwULBefluLtL8nQlzfTnvGpWPCEhpZ0qCYHRwz37yvz5GGfRw769OQC+vKGg6PBmDUNG1UUJ7VompLCi+e5nN7pcnqn5uR2B1cJeS/sO0am9+RaCwyWLC9dlOD95zTz2Y3DzM2ohjkka4iTYCG0TClH+NEVc1ja4VDw7LRRn0pLYiYhpB2hZzTg9h0lfra9yKM9HnsGA8qBjdotJaI+Msb7w88fTpOwhHN2tBK6sorl3S4vX5LkD16UYmm7g7GWkZIdoyjT5dGEcGzLpd89zOb9Hs0JaYiGmoYAQCXr84lXtfCRVzTTm5s+6+8bSDmQcRVbDpa5aWuBW58s8lR/OB4w5UDSkfEq0wmjDo9EsZrwd2tD+lGMZg91N2nOPyXJZcvSrFuaxNpwGJdW00NJAgutSeHOXWUu/68+Mq40RPl03QNASVjdeXqnw4+v7Jy+ZRCRIrenFfuHA750zyjXP5xnuGTIumEbIvL8U9uez7OpKIXlBeHkOEcJF56a5GPrWlg1z2U4atKfDlrkG5iTUfzZjwbZsCVPRwPUC+lMy4JP1nvgO1K2fOK8Vs5e5JLzak8NAgMJB1KucP3DBd73o0Hu2FEk7QpNCUEpOS7FP5J+WBt+p0xCSGhh2yGf720tMFK2rFng0pJUFPzpoUQisKTN4aathYbwAHWdBQrnaVpWznN5wxkphqahgMuL0qyjZcu7fzDAe384wKFcwJyMGrOStcjYVDJLJqIiAvzdnSNc+t1+Huv1mJNReKb21ztXtqzsdnnDGelpud4xAJ7HGpV8yzvXNNE6DY0cvoGurOKhAx6v3dDHTVsLdGUVrp5eKhBE9Ku7SbG1x+MN1/dx3ZY885pq39+rBEqB5Z1rs7QmBc/Ud1q0bilQhfuvmJfgU+e3UKrxgVdgw+6pm7cVeM8tgxwYCehIn9h0oLEhDfMC+NGTRXwDrzw5OQYCqZnRgZPbHHYNBjyw1wsD4tgDTD8A8p7l0jPTtKVqq4i+gbak8K2Hcrz95n7y5XCkiDcD7npgwlPlpoTwt78Y5iO3D5GMdhHUzvWGU6vfvDyNqyGgfqUuASBA0YeT2zVvPCPFaLl2xW5elPn4+VMlPvCTIVqTKrzpM8jkVQLu+S2Kr96f4x/vHmVutnYxgY5irzULE6xbmmS0jvsG6hIAWkGubDhvaYqT2xyKfm3cfWDDVsEtBzze98PBsWnMMzH7YQE/CBdw/MNdI3zrwTydNTyxNdHB4x+8KB3uO4gBML1BYNIRXv+iVM0uviUsUsuXLX9x6yB9eUNSz+zZOZWPltDC1XcM8dABj5ZkbU5sK0Zo3cmJmhqhGABH+cBFD1401+GckxLkalShaC2kXeETPx/mwf1l2lL1cehjbHhGkStb/vLWQYZLYRdctTEwRkPbHM5bmiTv1WfPRf0BQEHJN6yal6A5oWrCxSvU52fbS2zYkmNOunp8WiS0no4SHD3+0Eqq5skCE54VPLC3zL/cN0pzUtUsZjEWzlqUoD43hNVhNaixoLVw0WnJcBFzla2/JawszZUtn9s4HG53rAplCD9oyTOUvHAS28RiOK2EpCukXEFECI6Ta1WC969tyvGGM9K8qNMhX+UCQa2g4BvOXZxgfpNmJDoYszEAapf9KQewoEmxen6Col/9is/AQFtG8fd3jfDwwfCE9XioT+XzDeUDrIXFnS6nzkvw4iVpWrPhwZUfWB7dXWT7wTJP9ZQpeQGtGY1WxwcELTBUsnx+4zD/cVlHTe5HyYfFrZoV81x+saNUs5gjBkCkTCXfckZXgq6sIldli2YJqzefHgr45oM5ssdJsRwt5IqGwFguXNnEW17exnnLmpjbonHdZ5ZxBr5lKB/wwPYCN949yC0PDDOUD2jLavwpalSFyt2+o8TGnSVedUqy6qNOjA0X+K1dkOD23xYRkbpyAfXlASRcMfrieQmSjjBSri4AQu6s+O6jOfYOBcdl/R0tHB72WXZSis9dMY/XrGpGaSFfNOTLFlvyxw+rBBRhB9iFK5u4eHUzj+wq8Inv9vDjzcN0NOmxwHwqRiMw8L1tBV59aip8EanuPQlMWI/l6Porka6rIDhcUSSc0akJbPXTn5X5oTdvLeAex2mqVtA34nP5uW3cfs1SLlnTwnDBMDjq4wchaPXEIFgJSoXWdDhvGBjxOXNRips+tIRPXt5NvmQwZmqTqwMTnhL/YkeRnQM+KbfKe7IFyoFlabtDe5QpkxgAtRHfhv2pp81x8YLqAiCwkE0I9+0ts3l/mewUO54cBQM5wzsv6OD6v1pMU0ozMOKjFc+b6ZEIPI4WRouGXNHw8bfO40vvWEBximkoS9ii2TNquOU3RTJOdTNCirBXYX6zYkGLphzEAKjZB/UCWNiiWFSDC21tuHv37qfL5L2p8eSK8r9mdRP//K6FDOcDPN/iTOHFtAJR0N/ncdXvd/LRS7voHw2m9FrWhmnXu3aX8E31EwcVw3R6Z/UNUwyAifw/sCxodmitgavVKqxv+fXu0pSKySSqTl081+XLVy2kWLZYE55bHE+WxXGEoSGfj/xhF69d08xgLpj0gVOlavSxHo+dgwFJp7o0qEJNT2l3akJNYwBMcOctKan6BbZAQkFPzvDbPp/EFII5JVAoGa5+UxeLuxIUyua4lH8iCCpx66ffMo/mtCIIJv/9XAW9OcOThz2SNQhWbZRxUvWVBKovD+Aby5lzXVxV3RtoLLiOsHvQD2eI6sndRCWQK1mWL05x6UtbGc0HuFXMNWoFI4WAFy9N8wdntTBYmDwVUlG25jeHAxxV3XJpEfCt5cy5TtVfOwbAEVKuwZG+teGYkkd7PErB5Pm/UkLRM1x6TistWY3n2xoYgPBQ7PKXtZFy1aQPyKwNx5o8crCMZ2ozMsYz1JXy1xUAKoHcmZ0Ofg14piKMAaZyA4PA0pRUXLCimcC3qBqQYCVQLFnOOi3NKd0JSlM4AxEJBwhUm6NU4rOT2x3mZOorFVo/AIiUoC1VfRcrAmVjefKwP2kXXsmDd7W5LJ7rUPJrEwRWKGBLRnPavASlSWZbbHRiu3fIp69Q3ZodiWhkU0JIOvV1GFZ3FKgG7GIs0BwomklbLiVQ9iynzXPpbKltGtAYi3aEFUtS+IENyw4maUBGSpaSXxsKZGxMgWofDNfwtZ0pvrglTANO16hC5zgC7EZeBD4rADBjL+Q0Ktbxni3EUscAqKWHnWrTixIYKYZ1/rUGgbUwlDNTep/K/oRacXQbA6D2Uouht5Vl2Uva9KSVw0T9yTsOlukd9MIGmhppglKC71se2V0Ip0tP4o0qlbTzmnVYs1/lTI0lLAWpt1VK9XMQRliwtmcoqPpFrqRY5zfrSadYbXSIdnjYZ/vBMokaTU22FhKOcHjIY/vBMslJvk9lZeycjBpb0lHNz+YqoWckCPsNVAyA6gMgSgM+PWzQUn0rG1jozir0FI7ylYKyb7ll0zBKCbYGZCAwllRC8cutOZ4+5JF0J5+uDWw4Zl0h1a0FIjyt7s2ZsYYbGwOgNl6gFlxTRfRgWZdL1p18uXBgIJtU/GjTCPsOl0m5qgZnFYIxlv+8a3DKcYYFXtztolTtBvjGFKiGwZ+rhEcPlseaSqrpXbzAsqhV0zGFk0xrIZVQ7DlU5to7+klnFH4VeZAfQFuT5vYtI/z8kVFa0pMHqYmu3wvnaPwqz1KaWEpSDmxdgaDuPEDRp+pN15Vm+66sYuW8qTXbB8bSltV8+dY+7np09Lh6eZ+huAaSCaF30ONj1x8Mp0vI5L9fyQ+D/BfNdWsyTMACBb/+8kB1A4BKxeauAY/DeYOrq0uFwuV2wjknJaY0bS6siYeyZ3jf1/bTNxKQTanjAkGlDTKTVPzVNw+wdU+RbEphJmn9tUDRtyzvdpnfrClXeYqbknCyxbZeP64GrRkFolLTbnl6KKh6ulFFM25eeXKSzrTCm0LHWWCgKaXYfrDEm764i8G8oTWrwxlAk/ysfmBJukJzRvG/v7qXG+8epLNlal7FSngFLzotFQboVZ6k4SgYKFqe6q9tGnjWUyCtIO8ZnjjsV70nQAF5D5Z3ubzi5OSUR674BlrSmk07ClxwzVPc/Zs8HW0Ojhb8wD7rzt/KpsmKgre3Ohwa9nnj53fx9Z/309Gk8acwh1wIR0me0uFw0alJ8uXqj5JxNewbDjgwEnrmetoVUHcxgLXw+CGvZoGWxXLZsvRxWcrAWFrSmp09Jd7whV188vqDDOQC2psdWjIK15FoHer4bmFHC9mkor3ZwQDfuqOfV3/yKW7bMkp7Vk+5kV0ryHmGS16YprtJU6pBL3VCCzv6fUbKdsr1VCdK6mouUIWnbznghUNxqwzfyg6sdScnWdbl8uRhf8rrQANjyUR8/bPf62XDxgFet6aF15/VwgvmJ+lqdUgmIyBYy+HhgD2HytzxyCg33zvEY3uKpJOKtqw+rulwvoGWpOJNy9IUahH82nD38eb9HsbYeDBWTeOAqOxge5/HvpGARS2qqhZNCMut21PCX5zTzLt/0I8cx6tXgtXOFof+kYB/va2Pf/95P53NDqfOT9Cc0hgb0qLtB0r0DvnkioZUQtHe5EQ/m7o2VfYnv+fsJlbNcxkomqpP0tYqHAbw0IHylHqpYwBMgW8eyhvu3lPmT1ZlyHumqpsKtcBg0fKmM1PcvDXF7duPf96lH1hcR+hwHay1DBcC7n0iP6YsAiTccAVqR3P4nOMdjju+RcfhL89pIu+Zqlt/A6Qd+M0hn609Hik3ngw3LSgQhF88VcTWcASHZ+DqdS2k3PDc4XjfxtqQFlX4flNa0ZoJHy0ZRSKKCyrPqYZlHi4ZPnhuMwtadE0WWBgDKUdx154SA0VTk0LFGABHiQNSTnjqeChvSKjalEbky5bl3Q5Xv7KFwWJ1vYy1ofIEEx7VTB26CvoKhsuXZ3jLijQDBVOTfb6VuaD3PV2uu/x/3QLAAikXnur3uWNHiUyiNm5XKxgqWt57dpbLlqXpydWHhauMRH/hHIcvXNSCVyNOYoCMC9t6ff5nV4lsHdKf+qRAFRQg3PpkMQxSa3jhC77l7y5q5ZyTEjN+M7qSsKSjPa34yuvb6Uirmu1PNgYyruIXO0scLlT/ZD4GwPPQoKZkOOtyy4FyzbzAkQrVng53EsxEECgJaVTOM3zx4nHA1mp9qRtlmG7eViDj1Kf1r1sA2Ik34PHilHP1x0ophkuWpe2a76zvoCWpxhbPzRjao8LBwSNly5cuaeMPz0jRW0PKFkQG6H9qbIBiADzXTTDQnFR8f1uB3YMBKad2LthR4TiR1fNdbr2yk9Xz3bGY4EQffLoKhouWbEK44c0dvG11hoFibb1Upbd4w5Y8us4OvhoGAJV1RrsGfa57OE9TQtV0e3uYVhz3BJcvT3Mob8a6oU4E5dESnomsmOdy41s6uPC0FAOF2m5tDyw0J4WNO0v84qlS1dsrYwBM0gs0JRTXbcmxZ6j6Y7+P6gnKlkxC+Pob2/n8ha0ENrTAWqanG0ok/BwFzzJYNPzp6iw/+OM5nNnl0pc3NY9PKlPg/u2BHDVY0hkDYCpeYM9QwHUP52lJ1tYLVGICLwi9wfte2sRP/qSTi05LMlSy4WINFT6n2oqhIsX3gjD2Ob3T4TuXz+GfLmkNdxtMQ4aqsnRv484Sv9pZ/9YfQDoXranrr1Dho21p4dYrO5mbDZdaT4dlCgxkEoKr4KZtRf7fPSNs7fUAIetKmBq0Yc580gs3ImuvJFS8XNlGbZsOb1+d4d1nZ8m6wnDJjj231mIspF3hj27oZ+PO+luJ2pAAqFCTvrzhT1Zn+ZfXtXF4GqjARKUAaE0JQ0XLnbtKfG9rgf/ZVQopiRZSTggSFQXNlmcua7QTFN5Gr+mbcGFf2Q8p15oFCS5dlubi05Kc1OowVDQElpry/YniG+jMKL69Jc+f/XDguPcnxwCoAUUoeJbr1nfw6lOSDJamtzY9MCEQmxKCRdja63HnrhL3Pl1my0GP/rwh51mMsSglY6NDJoLAN6E1TzlCW1rxwjkO5y5J8rKTErz0pAQpR8iVDUWfaT2LMBaSGg7nLa/dcDhsSVV1nfxpXAAs7XD48ZWdJHV1itgmG5NUPELGFdKOUAosh3KGvUMBW3s9enOG/SMBuwfDrrYKeNrSwgvnuDQlhRXdLkvaNN1ZRVNSUfItuXJYJHcihtuGn0/xrh8McMOj+Yax/g0FgAoVOhzVv//Da1o5lDMn7NS20umlJCzhTmjBVYJWoaWfOHqlMk/HVWFFqB9YSoHFiwrllJy4eTt+NE3uhscKvOv7/bSlVN3z/oYFQMUTjJQt176hnTedmQ7rVE5wrqvC+W20nEWeJUtk7HgsMF2B7fNlfTKusHsg4PXXHw4zTZq6rPp8Vn2hASWphY/ePsSTfT7NiROfqZAImFqFXqpyZnDkw1Hhc2bCDP/KwGBr4S9/MsjhnCHRYMrfkACoBGz9BcP7fjhAwQvrdowllklex9aU4v/cMcSvd5doTUlDUZ+G9gCVA5v79pa5+o4hMq6MpR9jOTbe35lWfH1Tjn/fnKMj3ThB76wAwNhNzCj+46E8H7ptiNaUir3AMYhnYG5G8R8Pz47r1tArkiog+PfNOb6+OcfcTONasmop/5y0cM/eMlf/bIj0LPCcDb8jzFhoTSo+ctsQ127O0ZUN03ixM/hd5e/MKB7Y5/HWG/sp+5bELIidGh4AUfck2YTwwZ8M8W8P5OhIqbFRhLNdbOQp56QVv95d4q039jNSMqScxgx6Zx0AIKq7kbBM4YM/HeQDPx2kJSk4illxk5/LOxoL3U2Kbz2U49Lv9pErG9KzRPlnDQAqIABoTymu3ZTj/T8eCje7uDLl7ZD1LIEJT6hbksI/3T3KB386hKsEV8usMgqzak+wJbT4nRnFhi05LvvPPnYPBnRGab7Zct89E/b0+gb+/MdDfOz2IZoSgpqF5yWzclF2JTv00AGP1244zE3bCsyNFuQFDewNKpSnK6vY2uPxhuv7uG5LjrnZMNVpZyEdbLhaoMmIVuHqoHJgeceaLB95RRPtKc1gNERWpLFAn00ISuCbD+b4/J0jjJQsLZEnmK0yqwEA41WW/QXDsi6Xv311CxeflmK0bCn6tu6B4Ed9Cu1pxWO9Hn9zxzC3by/SnFS4szwJEANggjgqbDsEuHxFhg+e28QpHQ7DJUPJp+6AEJjQw7WmFENFw7Wbcvzr/Tn68wFt0ZbJ+MbHADiqNxgoGBa1aq5cleWKlWkWtzqMRp1YJ7I2/3mDfBtadGeC4v/g8SLXbh7l4QNeaPV1Y8c5MQCq5A1KPoyUDYtbHa5YleGKlWmWtDnkvXD6A3a8x3emBLcpJxwTMzhB8R856JHUQjYhsdWPATCJCyOV9aIwWjKc3O7wxjNSXLoszcp5CSBsU/QMIRimkSKNtV5Gq1mzibDbbNegz/cfL/Lf2wo8uL9MyhEyCYlPvWMAHD8QSn64cKIzozh3SZJLXpjiglOTdGYUSoSCbykHdmwtksizd35NVtkndpNVWizTjqBEGCkb7tlT5odPFNm4s8TOgXCvWaz4MQBqAgTPhEOoAE7p0Kzodjn/lCQvW5xkQbMmGymeZ0JAeME4Pz9y/MkzXn+Csk+MRxwV9RNr0CIU/bDJ/qEDZW7fXmLLwTK/OeRT8i3ZhCLljFOiWI4JAC/xQXR8KY5dtAq1tehbin6ouHOzihd0OKyc73LGXIfTO10Wt2o6MuEBm6slGitox6ZVHKmjCtCR5nsmXK49VLTsHQ7Y3ufx+CGfR3o8tvX6HBwN8AJLypGwbFmYtYdZx+FfA5mzcM1mpdRLrDWGWXoyfDxeoWKpvSAaZBWEq0IzrtCVVZzc7pB2YHm3C8BJrZrFrQ5eNAOoQnO0gsGC5fFD4bb1bYc8houWfSMB+4cDRssW31hcJSQdIaEjTxJb+ynlDUSUMsY86MRKfxz2w44fJOmo5LopioSNgd6c4emhEha49ckiBnAkrEI9GgUyEXUi8gSK8ZEqrUlBZJzXV4LgWI5LlCNityOyCtsIs35PIBgq/H2CUlaUN+T98oxY4FnvyITnwfhc0SBW+OqaLhFE7HYFPBpfkNp5CBMpr2/CRzDBgh/tMfF5Qczpay2PKivyMNYAElOhWGZL9KawBivysDJWdlhrS8T8J5ZZhABrbclY2aEGuu0TWLsDpSqUM5ZYGlkMSoG1Owa67ROKzZs9gXsUCkIuFEssjRyZGYVC4B42b/Yis682VlxDfIFiaXT6M1HnFYBy5GeB8UdBaeJkWywNbP5B6cD4o8qRn0UAWK8P7X7gINg7RSkb06BYGpn+RDp+Z6jz67ViXa+EP7Lfk4bqgo0llqPxHxFr7PcAWNcrEnEi2zRv1dyUox8DmTs+Ty2WWBqJ/ghgDxX9YPnowS2HiA6/LKxzRg9uOWStvU4pLWCD+HrF0mD6HyilxVp7Xaj86xzARqe/5xlArGO/bkxQGgdGLLE0jPVXxgQl69ivh+zmPBMFwQCfMrBe9e9+6HEw/yXKUXEwHEtjBb+OAvNfoY6vV6HOP6MU+kwLiDXqc9YEftThGnuBWBrB+os1gW+N+lxo/c8c0+sJnWAbLazXhZE7DmWau7tFuy/FBiYukoul/q2/qzH+v/btf3ADrNfwlTF2c2SmRwBpXbyi1TWJbSBdkROIQRBLPUq0jdn2eqp85tCeR4ciVjPmAdTvuov1MrTn0QFj+KhSOo4FYqlr66+UVsbw0aE9jw7A+t+h9c+W69eA7Vz4kp+Kdi60xg/ixvlY6kz5A1GOtoH/s8P7HnxNpOu/k95Xzx44YFTCvdKaoAdRirhUOpZ6oj6ilDVBj0q4V0a6e9SEjnp27rRe9+68r8cEXBmVSDzri8QSy0wy/YARREzAlb077+sJA9+jG/DnoDXbLKxzCqP3bE83zxftuOdba/zn/p1YYjnh4ivtuiYIPtW/f/M3whPfW5+1suF5lHm3iVKjv0w1dy9UyjkLG/hxajSWGWr8fVGua4x/bd++zX8dWv5bn7Os5xgU+UYD16i+vZvfZY1/k1KuA7YcX+xYZpjyl5VyHWv8m/r2bn4XXKNC3X1uOdaKTwXQunhFq2sTtylxzjLG80Gc+MLHMhMsv1KuY6z/gCfli6N8PxxD4uZY+bwFpDTUW3DbOr+njVoqSq/AWi8CR1w6HcuJCnh9UY6LMTd4qvyWMN+PcIxZy8kq7lg6dM6iNV/T2n2nCbwgep04LohlOsUAVmlXB4F3bUh7nqmjxyJ6CohTgBSGD9ySbp6HiDpfhKiHIA6OY5kWwx+IKC2ilDXmk317N39wAhOZ1HnVVKlLpZPMzF30kotBfROl5lvjV0atx5QolhpRHhuIchyMOQDm7Yf2PnhbpPxTmp6qpv5BMLDOObT3wduMBGutNbcp5TrhFFgbEB+axVJlxUdElHIda81tRoK1ofKvcziOQ9oqWOr1Gm4MADoXrX2HwKdRekF4ZjZGi2KPEMtUFd+AaFEOmGC/hU8c3rvpG0fq3lSlWoo5tuuhu/vFXYGT+Dgi7xYlCWsCwMbUKJbJW3zEEaWxxpax9qvaL3+mp+eR3on6Vi3FrZKsc2CjD9C+aO1yLfIBrH2rUjphbAAhGoi9QizPbu0BUVqJxpigjMj1gbX/OLB302NH6lg1LXc1RcKey9A1RUB4G9ZcqZTTbbGE25hMFCeMgSEGxKxT+DGlF1BalEIQjPF7ELUhsPbb44q/Xkcnu7bKylozUWEDQgiErq7l3TaRusRi3wi8SpRuBgFrsCHwJ0ylGxvQFadVG0Oi+1pZ9xEaPRE1NoDEmmAE+KUg35dy8dbe3sd6Jii+pUbl+NNhdRWsUxPdVsfCsxdpZS8A+3ILZ2PtC0RUamzrW8VExM1oDSEy8XgousfWmiIivxW4H+SuwMgd/fvu33sEnTbUuA9lOmmHwDoNXfaZkft63b1o5xmBUkts4P8eIqeLqJOtNVqwK+NOtLpnOoFFHhZRgbVmF9Y+Idq5Vxuzu2fv0seP1AXoFdg4bWn0/w98jRio1WsumgAAAABJRU5ErkJggg==');
define('CG_ICON_512', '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');

/* ---------- v0.8 AI-kép (karikatúra, magazinborító, filmplakát …): a gép a fotót ide küldi, a szerver az OpenRouteren át a beállított
 * modellel elkészíti, a kész képet a galériába menti (kind 'ai'), és visszaküldi a gépnek. A kulcs titkosítva, a panelből érkezik.
 * Fék: rendezvényenként be/ki és keret (képszám), gépenként óránként legfeljebb 120 kép; napló az utolsó 300 hívásról. */
define('CG_AI_API', 'https://openrouter.ai/api/v1/images');
define('CG_AI_MODELS', 'google/gemini-nano-banana-2.1,google/gemini-3.1-flash-image,openai/gpt-image-2.6-flare');
function cg_ai_opts() { $o = get_option('cg_ai', array()); return is_array($o) ? $o : array(); }
function cg_ai_k() { return hash('sha256', wp_salt('auth') . '|cg_ai', true); }
function cg_ai_enc($s) { $iv = random_bytes(16); return base64_encode($iv . openssl_encrypt($s, 'aes-256-cbc', cg_ai_k(), OPENSSL_RAW_DATA, $iv)); }
function cg_ai_dec($s) { $b = base64_decode((string) $s, true); if ($b === false || strlen($b) < 17) { return ''; } $r = openssl_decrypt(substr($b, 16), 'aes-256-cbc', cg_ai_k(), OPENSSL_RAW_DATA, substr($b, 0, 16)); return $r === false ? '' : $r; }
function cg_ai_key() { $o = cg_ai_opts(); return !empty($o['key']) ? cg_ai_dec($o['key']) : ''; }
function cg_ai_model() { $o = cg_ai_opts(); $m = (string) ($o['model'] ?? ''); return in_array($m, explode(',', CG_AI_MODELS), true) ? $m : 'google/gemini-nano-banana-2.1'; }
/* v0.10.2: OpenRouter-egyenleg (5 percig gyorsítótárazva). Előbb /credits (összes vásárolt − elhasznált), ha ez a kulccsal
 * nem kérdezhető le, a kulcs saját kerete (/key: limit_remaining). Visszaad: bal (USD vagy null), src, at. */
function cg_ai_get($url, $key) { $ch = curl_init($url); curl_setopt_array($ch, array(CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 12, CURLOPT_CONNECTTIMEOUT => 6, CURLOPT_HTTPHEADER => array('Authorization: Bearer ' . $key))); $res = curl_exec($ch); $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE); curl_close($ch); $j = $code === 200 && $res ? json_decode($res, true) : null; return is_array($j) && isset($j['data']) && is_array($j['data']) ? $j['data'] : null; }
function cg_ai_balance($fresh = false) {
	$key = cg_ai_key(); if ($key === '') { return array('bal' => null, 'src' => 'nokey', 'at' => time()); }
	$c = get_transient('cg_ai_bal'); if (!$fresh && is_array($c)) { return $c; }
	$out = array('bal' => null, 'src' => 'none', 'at' => time());
	$d = cg_ai_get('https://openrouter.ai/api/v1/credits', $key);
	if ($d && isset($d['total_credits'])) { $out = array('bal' => round((float) $d['total_credits'] - (float) ($d['total_usage'] ?? 0), 2), 'src' => 'credits', 'at' => time()); }
	else { $k = cg_ai_get('https://openrouter.ai/api/v1/key', $key); if ($k && isset($k['limit_remaining']) && $k['limit_remaining'] !== null) { $out = array('bal' => round((float) $k['limit_remaining'], 2), 'src' => 'key', 'at' => time()); } }
	set_transient('cg_ai_bal', $out, $out['src'] === 'none' ? 60 : 300);
	return $out;
}
/* ---------- v0.10.3: a FŐ szerver (eventcrazy.hu, Crazy panel) figyelése innen – ha az leáll, magáról nem tud szólni.
 * Futtatás: a CloudPanel percenkénti cron-sora hívja a /watch-tick címet (bejelentkezés nélkül, 50 mp-es korláttal).
 * Két egymás utáni hiba (~2 perc) = Pumble-üzenet a közös értesítési csatornába; helyreálláskor is. A Pumble-címet a panel
 * adja át (/watch-setup, titkosítva tárolva). Az állapotot a panel az /ai-setup válaszában látja (Eszközök → AI-kredit). */
function cg_watch_opts() { $o = get_option('cg_watch', array()); return is_array($o) ? $o : array(); }
function cg_watch_pumble($text) {
	$o = cg_watch_opts(); $h = !empty($o['hook']) ? cg_ai_dec($o['hook']) : '';
	if ($h === '' || strpos($h, 'https://') !== 0) { return false; }
	/* közvetlen cURL – a tartalékon a WordPress külső HTTP-kérései tiltva vannak (az AI-hívás is így megy) */
	$ch = curl_init($h); curl_setopt_array($ch, array(CURLOPT_POST => true, CURLOPT_POSTFIELDS => wp_json_encode(array('text' => $text)), CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 10, CURLOPT_HTTPHEADER => array('Content-Type: application/json')));
	curl_exec($ch); $c = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE); curl_close($ch);
	return $c >= 200 && $c < 300;
}
function cg_watch_tick() {
	$o = cg_watch_opts(); $now = time();
	if (strpos((string) ($o['err'] ?? ''), 'letiltotta') !== false) { $o['fail'] = 0; $o['down'] = 0; $o['err'] = ''; } /* a 0.10.3 téves (WP-tiltás miatti) állapota */
	if ($now - (int) ($o['at'] ?? 0) < 50) { return array('skip' => 1); }
	$o['at'] = $now;
	$ch = curl_init('https://eventcrazy.hu/wp-json/crazy-bridge/v1/alive?t=' . $now); curl_setopt_array($ch, array(CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 15, CURLOPT_CONNECTTIMEOUT => 8, CURLOPT_FOLLOWLOCATION => false, CURLOPT_HTTPHEADER => array('Cache-Control: no-cache')));
	$body = curl_exec($ch); $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE); $cerr = curl_error($ch); curl_close($ch);
	$err = $body === false ? 'nem érhető el (' . mb_substr($cerr, 0, 60) . ')' : ($code === 200 && strpos((string) $body, 'alive') !== false ? '' : 'HTTP ' . $code);
	if ($err === '') {
		if (!empty($o['down'])) { cg_watch_pumble('✅ **Crazy panel / eventcrazy.hu újra elérhető** – ' . max(1, (int) round(($now - (int) $o['down']) / 60)) . ' perc kiesés után.'); }
		$o['fail'] = 0; $o['down'] = 0; $o['ok_at'] = $now;
	} else {
		$o['fail'] = (int) ($o['fail'] ?? 0) + 1; $o['err'] = $err;
		if ($o['fail'] === 2 && empty($o['down'])) { $o['down'] = $now - 60; cg_watch_pumble('🚨 **A fő szerver nem érhető el** (eventcrazy.hu – a Crazy panel, a weboldal és az ügyfélportál) – ' . $err . '. Teendő: a tárhelyszolgáltató felületén ellenőrizd / indítsd újra. (A tartalék szerver figyeli, percenként.)'); }
		elseif (!empty($o['down']) && ($now - (int) $o['down']) >= 3600 && empty($o['remind'])) { $o['remind'] = 1; cg_watch_pumble('🚨 **A fő szerver még mindig nem érhető el** (' . (int) round(($now - (int) $o['down']) / 60) . ' perce) – ' . $err . '.'); }
	}
	if ($err === '') { unset($o['remind']); }
	update_option('cg_watch', $o, false);
	return array('ok' => $err === '' ? 1 : 0, 'fail' => (int) ($o['fail'] ?? 0));
}
function cg_watch_status() { $o = cg_watch_opts(); return array('hook' => !empty($o['hook']) ? 1 : 0, 'at' => (int) ($o['at'] ?? 0), 'ok_at' => (int) ($o['ok_at'] ?? 0), 'down' => (int) ($o['down'] ?? 0), 'err' => (string) ($o['err'] ?? '')); }
add_action('rest_api_init', function () {
	register_rest_route('crazy-galeria/v1', '/watch-tick', array('methods' => 'GET', 'permission_callback' => '__return_true', 'callback' => function () { nocache_headers(); return cg_watch_tick(); }));
	register_rest_route('crazy-galeria/v1', '/watch-setup', array('methods' => 'POST', 'permission_callback' => 'cg_is_panel', 'callback' => function ($r) {
		$h = trim((string) $r->get_param('hook')); $o = cg_watch_opts();
		if ($h === '') { unset($o['hook']); } elseif (preg_match('#^https://[a-z0-9.-]+/#i', $h)) { $o['hook'] = cg_ai_enc($h); } else { return new WP_REST_Response(array('ok' => false, 'message' => 'Hibás webhook-cím.'), 400); }
		update_option('cg_watch', $o, false);
		if ($r->get_param('test')) { cg_watch_pumble('ℹ️ Crazy panel: a tartalék szerver mostantól figyeli a fő szervert (eventcrazy.hu) – leálláskor ide jön riasztás.'); }
		return array('ok' => true) + cg_watch_status();
	}));
});

function cg_ai_ev_info($ev) {
	global $wpdb; $s = cg_evset($ev); $a = isset($s['ai']) && is_array($s['ai']) ? $s['ai'] : array();
	$row = $wpdb->get_row($wpdb->prepare('SELECT COUNT(*) n, COALESCE(SUM(cost),0) c FROM ' . cg_t() . " WHERE ev = %s AND kind = 'ai'", $ev));
	return array('on' => !empty($a['on']), 'limit' => (int) ($a['limit'] ?? 300), 'used' => (int) ($row ? $row->n : 0) + (int) ($a['del_n'] ?? 0), 'cost' => round((float) ($row ? $row->c : 0) + (float) ($a['del_cost'] ?? 0), 3));
}
/* 2026-11-27: visszaállításig a gépkulccsal rendelkező gép bármely rendezvényen kérhet AI-képet (nem kell a dealen bekapcsolni);
   kikapcsolás: update_option('cg_ai_open', '0'). A rendezvényenkénti keret (alapból 300 kép) továbbra is érvényes. */
function cg_ai_open() { return get_option('cg_ai_open', '1') === '1'; }
function cg_ai_log($e) { $L = get_option('cg_ai_log', array()); if (!is_array($L)) { $L = array(); } array_unshift($L, $e); update_option('cg_ai_log', array_slice($L, 0, 300), false); }
function cg_ai_ratio($w, $h) { $r = $h ? $w / $h : 1; foreach (array(array(1.6, '16:9'), array(1.4, '3:2'), array(1.15, '4:3'), array(0.87, '1:1'), array(0.72, '3:4'), array(0.6, '2:3')) as $x) { if ($r >= $x[0]) { return $x[1]; } } return '9:16'; }
/* egy kép az OpenRouteren át: visszaad array(png-bájtok, költség) vagy WP_Error */
function cg_ai_call($prompt, $jpeg, $w, $h, $model = '') {
	$key = cg_ai_key(); if ($key === '') { return new WP_Error('nokey', 'Az AI nincs beállítva (hiányzik a kulcs a panelben).'); }
	$model = in_array($model, explode(',', CG_AI_MODELS), true) ? $model : cg_ai_model(); /* 12-24: a gép választhat motort (fehérlista) */
	$body = array('model' => $model, 'prompt' => $prompt, 'input_references' => array(array('type' => 'image_url', 'image_url' => array('url' => 'data:image/jpeg;base64,' . base64_encode($jpeg)))), 'aspect_ratio' => cg_ai_ratio($w, $h));
	if (strpos($model, 'google/') === 0) { $body['resolution'] = '2K'; } else { $body['quality'] = 'high'; }
	$ch = curl_init(CG_AI_API);
	curl_setopt_array($ch, array(CURLOPT_POST => true, CURLOPT_POSTFIELDS => wp_json_encode($body), CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 100, CURLOPT_CONNECTTIMEOUT => 8,
		CURLOPT_HTTPHEADER => array('Authorization: Bearer ' . $key, 'Content-Type: application/json', 'X-Title: Crazy Booth', 'HTTP-Referer: https://eventcrazy.hu')));
	$res = curl_exec($ch); $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE); $cerr = curl_error($ch); curl_close($ch);
	if ($res === false) { return new WP_Error('net', 'Az AI-szolgáltató nem érhető el (' . mb_substr($cerr, 0, 80) . ').'); }
	$j = json_decode($res, true);
	$b64 = is_array($j) && isset($j['data'][0]['b64_json']) ? (string) $j['data'][0]['b64_json'] : '';
	if ($code !== 200 || $b64 === '') {
		$m = is_array($j) && isset($j['error']['message']) ? (string) $j['error']['message'] : ('HTTP ' . $code);
		$refused = $code === 400 && preg_match('/safety|moderat|policy|content/i', $m);
		return new WP_Error($refused ? 'refused' : ($code === 402 ? 'credits' : 'ai'), $refused ? 'Az AI-szolgáltató ezt a képet nem dolgozta fel.' : ($code === 402 ? 'Elfogyott az AI-kredit.' : 'Az AI most nem tudta elkészíteni a képet.'), mb_substr($m, 0, 200));
	}
	$png = base64_decode($b64, true);
	if ($png === false || strlen($png) < 1000) { return new WP_Error('ai', 'Hibás AI-válasz.'); }
	return array($png, (float) ($j['usage']['cost'] ?? 0));
}
add_action('rest_api_init', function () {
	/* beállítás a panelből (csak a panel kulcsával): kulcs (írható, nem olvasható vissza), modell; állapot + havi összesítő */
	register_rest_route('crazy-galeria/v1', '/ai-setup', array(
		array('methods' => 'GET', 'permission_callback' => 'cg_is_panel', 'callback' => function ($r) {
			$o = cg_ai_opts(); $L = get_option('cg_ai_log', array()); $mo = gmdate('Y-m'); $n = 0; $c = 0.0; $err = 0;
			foreach ((array) $L as $e) { if (strpos((string) ($e['t'] ?? ''), $mo) === 0) { if (!empty($e['ok'])) { $n++; $c += (float) ($e['cost'] ?? 0); } else { $err++; } } }
			return array('ok' => true, 'has_key' => !empty($o['key']), 'model' => cg_ai_model(), 'models' => explode(',', CG_AI_MODELS), 'month' => array('n' => $n, 'cost' => round($c, 2), 'err' => $err), 'credits' => !empty($o['key']) ? cg_ai_balance((bool) $r->get_param('fresh')) : null, 'watch' => cg_watch_status());
		}),
		array('methods' => 'POST', 'permission_callback' => 'cg_is_panel', 'callback' => function ($r) {
			$o = cg_ai_opts();
			if ($r->get_param('clear')) { unset($o['key']); }
			$k = trim((string) $r->get_param('key'));
			if ($k !== '') {
				if (!preg_match('/^sk-or-[a-z0-9-]{20,200}$/i', $k)) { return new WP_REST_Response(array('ok' => false, 'message' => 'Ez nem OpenRouter-kulcs (sk-or-… kezdetű).'), 400); }
				/* ellenőrzés költség nélkül: a kulcs adatai */
				$ch = curl_init('https://openrouter.ai/api/v1/key'); curl_setopt_array($ch, array(CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 15, CURLOPT_HTTPHEADER => array('Authorization: Bearer ' . $k)));
				$res = curl_exec($ch); $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE); curl_close($ch);
				if ($code !== 200) { return new WP_REST_Response(array('ok' => false, 'message' => 'Az OpenRouter nem fogadta el a kulcsot (' . $code . ').'), 400); }
				$o['key'] = cg_ai_enc($k); $o['set_at'] = time(); delete_transient('cg_ai_bal');
			}
			$m = (string) $r->get_param('model'); if ($m !== '' && in_array($m, explode(',', CG_AI_MODELS), true)) { $o['model'] = $m; }
			update_option('cg_ai', $o, false);
			return array('ok' => true, 'has_key' => !empty($o['key']), 'model' => cg_ai_model());
		}),
	));
	/* a gép kérése: ev, deal, date, src (az eredeti fotó azonosítója), photo (az AI-kép új azonosítója), prompt, file (JPG) */
	/* v0.11.1: a gép (gépkulccsal) lekérdezi a rendezvény AI-keretét és a közös kreditet – a kezelő Áttekintés fülén látszik */
	register_rest_route('crazy-galeria/v1', '/ai-status', array('methods' => 'GET', 'permission_callback' => '__return_true', 'callback' => function (WP_REST_Request $req) {
		$dev = cg_device(); if (!$dev) { return new WP_REST_Response(array('ok' => false, 'code' => 'key', 'message' => 'Ismeretlen vagy letiltott gépkulcs.'), 401); }
		$ev = (string) $req->get_param('ev'); if (!cg_tok_ok($ev)) { return new WP_REST_Response(array('ok' => false, 'code' => 'bad', 'message' => 'Hibás azonosító.'), 400); }
		$info = cg_ai_ev_info($ev); $b = cg_ai_balance(false);
		/* egy kép átlagos ára az utolsó 50 sikeres hívásból (különben 0,055 $) */
		$n = 0; $c = 0.0; foreach ((array) get_option('cg_ai_log', array()) as $l) { if (!empty($l['ok']) && isset($l['cost']) && (float) $l['cost'] > 0) { $n++; $c += (float) $l['cost']; if ($n >= 50) { break; } } }
		$per = $n ? $c / $n : 0.055; $imgs = $b['bal'] === null ? null : (int) floor(max(0, (float) $b['bal']) / max(0.001, $per));
		return array('ok' => true, 'on' => ($info['on'] || cg_ai_open()) ? 1 : 0, 'limit' => $info['limit'], 'used' => $info['used'], 'left' => $info['limit'] > 0 ? max(0, $info['limit'] - $info['used']) : null, 'imgs' => $imgs, 'per' => round($per, 4));
	}));
	register_rest_route('crazy-galeria/v1', '/ai', array('methods' => 'POST', 'permission_callback' => '__return_true', 'callback' => function (WP_REST_Request $req) {
		global $wpdb; @set_time_limit(150);
		$t0 = microtime(true); $dev = cg_device();
		$fail = function ($code, $msg, $http, $detail = '') use (&$ev, $dev, $t0) { cg_ai_log(array('t' => gmdate('Y-m-d H:i:s'), 'ev' => (string) $ev, 'dev' => (string) $dev, 'ok' => 0, 'code' => $code, 'err' => mb_substr($detail !== '' ? $detail : $msg, 0, 160), 'sec' => round(microtime(true) - $t0, 1))); return new WP_REST_Response(array('ok' => false, 'code' => $code, 'message' => $msg), $http); };
		if (!$dev) { return new WP_REST_Response(array('ok' => false, 'code' => 'key', 'message' => 'Ismeretlen vagy letiltott gépkulcs.'), 401); }
		$ev = (string) $req->get_param('ev'); $ph = (string) $req->get_param('photo');
		if (!cg_tok_ok($ev) || !cg_tok_ok($ph)) { return new WP_REST_Response(array('ok' => false, 'code' => 'bad', 'message' => 'Hibás azonosító.'), 400); }
		$info = cg_ai_ev_info($ev);
		if (!$info['on'] && !cg_ai_open()) { return $fail('off', 'Ezen a rendezvényen nincs bekapcsolva az AI.', 403); }
		if ($info['limit'] > 0 && $info['used'] >= $info['limit']) { return $fail('limit', 'Elfogyott a rendezvény AI-kerete.', 429); }
		/* 2026-12-04: a gépenkénti AI-darabszám-korlát a felhasználó kérésére megszűnt – csak a rendezvény AI-kerete (limit) korlátoz */
		if ($wpdb->get_var($wpdb->prepare('SELECT id FROM ' . cg_t() . ' WHERE ev = %s AND photo = %s', $ev, $ph))) { return new WP_REST_Response(array('ok' => false, 'code' => 'dup', 'message' => 'Ez a kép már elkészült.'), 409); }
		$prompt = trim(wp_strip_all_tags((string) $req->get_param('prompt')));
		$aim = ''; if (preg_match('#^\[\[M:([a-z0-9./_-]{3,60})\]\]#', $prompt, $mm)) { $aim = $mm[1]; $prompt = trim(substr($prompt, strlen($mm[0]))); } /* 12-24: gépenkénti AI-motor */
		if ($prompt === '' || mb_strlen($prompt) > (strpos($prompt, '[[STICKER]]') === 0 ? 10000 : 2000)) { return $fail('bad', 'Hiányzó vagy túl hosszú utasítás.', 400); } /* 12-17: a matricaív-prompt hosszabb lehet */
		/* 12-17: AI matricaív („[[STICKER]]” a prompt elején): a névfelirat-matrica szándékos, ezt nem szűrjük; minden más szöveg tilos */
		$stk = strpos($prompt, '[[STICKER]]') === 0; if ($stk) { $prompt = trim(substr($prompt, 11)); }
		if ($stk) { $prompt .= ' IMPORTANT: apart from the requested name sticker (if any), no logos, signatures, watermarks or other text.'; } else {
		/* 2026-11-27: a felhasználó kérése – AI-képen soha ne legyen felirat: a feliratot kérő mondatok kikerülnek, és a végére tiltás kerül */
		$prompt = trim(preg_replace('/[^.]*\b(write|put the masthead|cover lines?|caption|title "|the date "|name plate)\b[^.]*\.\s*/i', '', $prompt));
		$prompt = trim(preg_replace('/\s*No (other )?text\.?/i', '', $prompt)) . ' IMPORTANT: the image must contain no text at all – no letters, words, numbers, titles, names, dates, logos, signatures or watermarks.';
		}
		$f = $req->get_file_params(); $f = $f['file'] ?? null;
		if (!$f || !is_uploaded_file($f['tmp_name']) || $f['size'] > 15 * 1048576) { return $fail('bad', 'Hiányzó vagy túl nagy kép.', 400); }
		$inf = @getimagesize($f['tmp_name']);
		if (!$inf || !in_array($inf[2], array(IMAGETYPE_JPEG, IMAGETYPE_PNG), true)) { return $fail('bad', 'Csak JPG / PNG.', 415); }
		/* kicsinyítés ~1600 px-re (olcsóbb, gyorsabb, kevesebb személyes adat megy ki) */
		$ed = wp_get_image_editor($f['tmp_name']); if (is_wp_error($ed)) { return $fail('bad', 'A kép nem dolgozható fel.', 415); }
		$ed->resize(1600, 1600, false); $ed->set_quality(88);
		$tmp = cg_tmp('jpg'); $sv = $ed->save($tmp, 'image/jpeg');
		if (is_wp_error($sv)) { return $fail('bad', 'A kép nem dolgozható fel.', 500); }
		$jpeg = (string) @file_get_contents($sv['path']); @unlink($sv['path']); @unlink($tmp);
		$r = cg_ai_call($prompt, $jpeg, (int) $sv['width'], (int) $sv['height'], $aim);
		if (is_wp_error($r)) { $d = $r->get_error_data(); return $fail($r->get_error_code(), $r->get_error_message(), $r->get_error_code() === 'nokey' ? 503 : 502, is_string($d) ? $d : ''); }
		list($png, $cost) = $r;
		/* mentés a galériába: 2000 px-es JPG + bélyegkép (mint a feltöltésnél) */
		$dir = cg_dir() . '/' . $ev; wp_mkdir_p($dir);
		if (!is_file($dir . '/index.php')) { @file_put_contents($dir . '/index.php', "<?php // Silence is golden.\n"); }
		$tp = cg_tmp('png'); file_put_contents($tp, $png);
		$ed2 = wp_get_image_editor($tp); if (is_wp_error($ed2)) { @unlink($tp); return $fail('ai', 'Hibás AI-kép.', 502); }
		$ed2->resize(2000, 2000, false); $ed2->set_quality(88);
		$sv2 = $ed2->save($dir . '/' . $ph . '.jpg', 'image/jpeg'); @unlink($tp);
		if (is_wp_error($sv2)) { return $fail('ai', 'Mentési hiba.', 500); }
		$th = wp_get_image_editor($dir . '/' . $ph . '.jpg'); if (!is_wp_error($th)) { $th->resize(480, 480, false); $th->set_quality(78); $th->save($dir . '/' . $ph . '_t.jpg', 'image/jpeg'); }
		$d = (string) $req->get_param('date');
		$wpdb->insert(cg_t(), array('ev' => $ev, 'photo' => $ph, 'deal' => (int) $req->get_param('deal'), 'evdate' => preg_match('/^\d{4}-\d{2}-\d{2}$/', $d) ? $d : null, 'device' => mb_substr($dev, 0, 60), 'file' => $ph . '.jpg', 'w' => (int) $sv2['width'], 'h' => (int) $sv2['height'], 'bytes' => (int) @filesize($sv2['path']), 'kind' => 'ai', 'cost' => $cost, 'created_at' => current_time('mysql', true)));
		$sec = round(microtime(true) - $t0, 1);
		cg_ai_log(array('t' => gmdate('Y-m-d H:i:s'), 'ev' => $ev, 'dev' => $dev, 'ok' => 1, 'cost' => $cost, 'sec' => $sec));
		cg_hook($ev, $ph, 'ai');
		return array('ok' => true, 'photo' => $ph, 'url' => home_url('/galeria/' . $ev . '/' . $ph), 'img' => 'data:image/jpeg;base64,' . base64_encode((string) file_get_contents($sv2['path'])), 'cost' => $cost, 'sec' => $sec, 'left' => $info['limit'] > 0 ? max(0, $info['limit'] - $info['used'] - 1) : null);
	}));
});

/* ------------------------------------------------------------ 0.11.0: Segítség-chat (a panel hívja; OpenRouter, a meglévő kulccsal)
 * Csak a panel érheti el (X-Booth-Key = Panel). A panel küldi az üzeneteket és az eszközök leírását; itt csak továbbítjuk,
 * modell-fehérlistával, tokenkorláttal, és a napi költséget összesítjük. */
define('CG_SUP_MODELS', 'anthropic/claude-haiku-5.5,anthropic/claude-sonnet-5.5');
add_action('rest_api_init', function () {
	register_rest_route('crazy-galeria/v1', '/support-chat', array('methods' => 'POST', 'permission_callback' => 'cg_is_panel', 'callback' => function (WP_REST_Request $r) {
		$j = json_decode((string) $r->get_param('j'), true);
		if (!is_array($j) || empty($j['messages']) || !is_array($j['messages'])) { return new WP_Error('bad', 'Hibás kérés.', array('status' => 400)); }
		$key = cg_ai_key(); if ($key === '') { return new WP_Error('nokey', 'Az AI nincs beállítva.', array('status' => 503)); }
		$model = in_array((string) ($j['model'] ?? ''), explode(',', CG_SUP_MODELS), true) ? (string) $j['model'] : 'anthropic/claude-haiku-5.5';
		$body = array('model' => $model, 'messages' => array_slice($j['messages'], -40), 'max_tokens' => 1200, 'temperature' => 0.2, 'usage' => array('include' => true));
		if (!empty($j['tools']) && is_array($j['tools'])) { $body['tools'] = array_slice($j['tools'], 0, 30); }
		$ch = curl_init('https://openrouter.ai/api/v1/chat/completions');
		curl_setopt_array($ch, array(CURLOPT_POST => true, CURLOPT_POSTFIELDS => wp_json_encode($body), CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 45, CURLOPT_CONNECTTIMEOUT => 8,
			CURLOPT_HTTPHEADER => array('Authorization: Bearer ' . $key, 'Content-Type: application/json', 'X-Title: Crazy panel – Segítség', 'HTTP-Referer: https://eventcrazy.hu')));
		$res = curl_exec($ch); $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE); curl_close($ch);
		$a = $res ? json_decode($res, true) : null;
		if ($code !== 200 || !is_array($a) || empty($a['choices'][0]['message'])) {
			$m = is_array($a) && isset($a['error']['message']) ? (string) $a['error']['message'] : ('HTTP ' . $code);
			return new WP_Error('ai', $code === 402 ? 'Elfogyott az AI-kredit.' : 'Az AI most nem válaszolt.', array('status' => 502, 'detail' => mb_substr($m, 0, 200)));
		}
		$cost = (float) ($a['usage']['cost'] ?? 0); $d = wp_date('Y-m-d');
		$u = get_option('cg_sup_usage', array()); if (!is_array($u)) { $u = array(); } $u[$d] = round(($u[$d] ?? 0) + $cost, 5); $u = array_slice($u, -62, null, true); update_option('cg_sup_usage', $u, false);
		return array('ok' => 1, 'message' => $a['choices'][0]['message'], 'finish' => (string) ($a['choices'][0]['finish_reason'] ?? ''), 'cost' => $cost, 'model' => $model);
	}));
	register_rest_route('crazy-galeria/v1', '/support-usage', array('methods' => 'GET', 'permission_callback' => 'cg_is_panel', 'callback' => function () { $u = get_option('cg_sup_usage', array()); return array('ok' => 1, 'usage' => is_array($u) ? $u : array()); }));
});
