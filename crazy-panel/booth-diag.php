<?php
/* =====================================================================
 * v2.9.388: Crazy Booth hibanaplók a panelben
 * A gépek (az online felület) indításkor, minden hibánál (legfeljebb percenként) és a panel kérésére elküldik a naplójuk
 * végét és az állapotukat: POST /crazy/v1/booth/diag. Gépkulccsal a gép nevén, kulcs nélkül / hibás kulccsal
 * „azonosítatlan gépként” (gyakoriság- és méretkorláttal). 14 napig őrizzük. Nézet: Beállítások → Crazy Booth gépek.
 * ===================================================================== */
if (!defined('ABSPATH')) { exit; }
define('CP_BDG_DB_VER', '1');
function cp_bdg_t() { global $wpdb; return $wpdb->prefix . 'cp_booth_diag'; }
function cp_bdg_ok() { return get_option('cp_bdg_db_ver') === CP_BDG_DB_VER; }
add_action('init', function () {
	if (cp_bdg_ok()) { return; }
	require_once ABSPATH . 'wp-admin/includes/upgrade.php';
	global $wpdb;
	dbDelta('CREATE TABLE ' . cp_bdg_t() . " (
  id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  at int(10) unsigned NOT NULL DEFAULT 0,
  dev varchar(40) NOT NULL DEFAULT '',
  inst varchar(40) NOT NULL DEFAULT '',
  name varchar(120) NOT NULL DEFAULT '',
  reasons text NULL,
  meta text NULL,
  log mediumtext NULL,
  PRIMARY KEY  (id),
  KEY at (at),
  KEY dev (dev, at)
) " . $wpdb->get_charset_collate() . ';');
	update_option('cp_bdg_db_ver', CP_BDG_DB_VER, false);
}, 7);

/* a panel kérheti egy gép naplóját: a gép a következő állapotjelentésre (1 percen belül) küldi */
function cp_bdg_req_all() { $r = get_option('cp_bdg_req', array()); return is_array($r) ? $r : array(); }
function cp_bdg_req_take($dev) { $r = cp_bdg_req_all(); if (empty($r[$dev])) { return false; } unset($r[$dev]); update_option('cp_bdg_req', $r, false); return true; }

add_action('rest_api_init', function () {
	register_rest_route('crazy/v1', '/booth/diag', array('methods' => 'POST', 'permission_callback' => '__return_true', 'callback' => function (WP_REST_Request $r) {
		if (!cp_bdg_ok()) { return new WP_REST_Response(array('ok' => false), 503); }
		$raw = (string) $r->get_body();
		if (strlen($raw) > 400000) { return new WP_REST_Response(array('ok' => false, 'message' => 'túl nagy'), 413); }
		$j = json_decode($raw, true); if (!is_array($j)) { return new WP_REST_Response(array('ok' => false), 400); }
		$d = cp_booth_auth();
		$inst = substr(preg_replace('/[^a-z0-9]/', '', strtolower((string) ($j['inst'] ?? ''))), 0, 40);
		/* gyakoriságkorlát: gépkulccsal 30 / óra, kulcs nélkül 10 / óra / telepítés és 40 / óra / IP */
		$ipk = 'cp_bdg_ip_' . md5((string) ($_SERVER['REMOTE_ADDR'] ?? ''));
		$ik = 'cp_bdg_i_' . md5($d ? $d['id'] : 'x' . $inst);
		$ni = (int) get_transient($ik); $np = (int) get_transient($ipk);
		if ($ni >= ($d ? 30 : 10) || (!$d && $np >= 40)) { return new WP_REST_Response(array('ok' => false, 'message' => 'túl sok'), 429); }
		set_transient($ik, $ni + 1, HOUR_IN_SECONDS); set_transient($ipk, $np + 1, HOUR_IN_SECONDS);
		$clip = function ($v, $n) { return mb_substr(sanitize_text_field((string) $v), 0, $n); };
		$reasons = array(); foreach (array_slice((array) ($j['reasons'] ?? array()), 0, 30) as $x) { $reasons[] = $clip($x, 300); }
		$meta = array();
		foreach (array('ver' => 60, 'os' => 200, 'key' => 10, 'cam' => 20, 'scr' => 20, 'upErr' => 200) as $k => $n) { $meta[$k] = $clip($j[$k] ?? '', $n); }
		$meta['mac'] = !empty($j['mac']); $meta['net'] = !empty($j['net']); $meta['camOk'] = array_key_exists('camOk', $j) && $j['camOk'] !== null ? (bool) $j['camOk'] : null; $meta['queue'] = max(0, (int) ($j['queue'] ?? 0));
		if (!empty($j['event']) && is_array($j['event'])) { $meta['event'] = array('deal' => (int) ($j['event']['deal'] ?? 0), 'title' => $clip($j['event']['title'] ?? '', 120), 'date' => $clip($j['event']['date'] ?? '', 12)); }
		if (!$d && isset($_SERVER['HTTP_X_BOOTH_KEY']) && trim((string) $_SERVER['HTTP_X_BOOTH_KEY']) !== '') { $meta['keybad'] = 1; } /* volt kulcs, de a panel nem fogadta el */
		$log = (string) ($j['log'] ?? ''); $log = mb_substr(wp_check_invalid_utf8($log, true), -150000);
		$log = preg_replace('/cb_[A-Za-z0-9]{30,}/', '[gépkulcs]', $log); /* biztonsági háló: kulcs ne maradjon a naplóban */
		global $wpdb;
		/* v2.9.391: gépenként egyetlen, mindig friss naplófájl. A gép csak az előző küldés óta írt sorokat küldi; ezeket az
		   eddigi naplóhoz fűzzük (legfeljebb 150 ezer karakter marad), és a gép régebbi bejegyzéseiből a napló törlődik. */
		$who = $d ? $wpdb->prepare('dev = %s', (string) $d['id']) : $wpdb->prepare("dev = '' AND inst = %s", $inst);
		$prev = array_key_exists('full', $j) && empty($j['full']) ? /* a régi felület (full nélkül) mindig a teljes véget küldi: az felülír */ (string) $wpdb->get_var('SELECT log FROM ' . cp_bdg_t() . ' WHERE ' . $who . " AND log <> '' ORDER BY id DESC LIMIT 1") : '';
		if ($prev !== '') { $log = $log === '' ? $prev : rtrim($prev, "\n") . "\n" . $log; $log = mb_substr($log, -150000); }
		$wpdb->query('UPDATE ' . cp_bdg_t() . " SET log = '' WHERE " . $who . " AND log <> ''");
		$wpdb->insert(cp_bdg_t(), array('at' => time(), 'dev' => $d ? (string) $d['id'] : '', 'inst' => $inst, 'name' => $d ? (string) $d['name'] : 'Azonosítatlan gép (' . substr($inst, 0, 6) . ')',
			'reasons' => wp_json_encode($reasons, JSON_UNESCAPED_UNICODE), 'meta' => wp_json_encode($meta, JSON_UNESCAPED_UNICODE), 'log' => $log));
		if ($d) { cp_bdg_req_take((string) $d['id']); }
		if (wp_rand(1, 20) === 1) { $wpdb->query($wpdb->prepare('DELETE FROM ' . cp_bdg_t() . ' WHERE at < %d', time() - 14 * DAY_IN_SECONDS)); }
		return array('ok' => true);
	}));
});

/* v2.9.389: Crazy panel → Napló → Szelfigépek (a WordPress-admin helyett). Jogosultság: mint a Napló fül. */
add_action('wp_ajax_nopriv_cp_bdg_list', 'cp_bdg_ajax_list'); add_action('wp_ajax_cp_bdg_list', 'cp_bdg_ajax_list');
add_action('wp_ajax_nopriv_cp_bdg_log', 'cp_bdg_ajax_log'); add_action('wp_ajax_cp_bdg_log', 'cp_bdg_ajax_log');
add_action('wp_ajax_nopriv_cp_bdg_ask', 'cp_bdg_ajax_ask'); add_action('wp_ajax_cp_bdg_ask', 'cp_bdg_ajax_ask');
function cp_bdg_guard() {
	cp_el_auth();
	if (!function_exists('cp_panel_can') || !(cp_panel_can('naplo') || cp_panel_can('gepnaplo'))) { cp_el_err('A szelfigép-naplók nincsenek engedélyezve a fiókodnak (Beállítások → Láthatóság).', 403); }
	if (!cp_bdg_ok()) { cp_el_err('Az adatbázis még készül.', 503); }
}
function cp_bdg_ops($deal) {
	static $c = array();
	if (isset($c[$deal])) { return $c[$deal]; }
	if (!$deal || !function_exists('cp_slot_t') || !function_exists('cp_kz_t')) { return $c[$deal] = array(); }
	global $wpdb;
	return $c[$deal] = array_values(array_unique(array_map('strval', (array) $wpdb->get_col($wpdb->prepare('SELECT k.name FROM ' . cp_slot_t() . ' p JOIN ' . cp_kz_t() . " k ON k.id = p.kz_id WHERE p.deal_id = %d AND p.status = 'final' ORDER BY p.id", $deal)))));
}
function cp_bdg_ajax_list() {
	cp_bdg_guard();
	set_transient('cp_bdg_hot', 1, 3 * MINUTE_IN_SECONDS); /* 12-11: amíg valaki nézi a Szelfigépek oldalt, a gépek 8 mp-enként jelentkeznek (gyors távparancs) */
	global $wpdb;
	$dev = sanitize_text_field(wp_unslash($_POST['dev'] ?? ''));
	$w = $dev === '' ? '' : ($dev === 'anon' ? " WHERE dev = ''" : $wpdb->prepare(' WHERE dev = %s', $dev));
	$rows = array();
	/* v2.9.408: gépenként legfeljebb 80 bejegyzés (10+ gépnél se szorítsa ki egy beszédes gép a többit) */
	$cap = array();
	foreach ((array) $wpdb->get_results('SELECT id, at, dev, inst, name, reasons, meta, CHAR_LENGTH(log) AS ln FROM ' . cp_bdg_t() . $w . ' ORDER BY id DESC LIMIT 3000', ARRAY_A) as $x) {
		$gk = $x['dev'] !== '' ? $x['dev'] : 'i:' . $x['inst']; $cap[$gk] = ($cap[$gk] ?? 0) + 1; if ($cap[$gk] > 80) { continue; }
		$rows[] = array('id' => (int) $x['id'], 'at' => (int) $x['at'], 'dev' => (string) $x['dev'], 'name' => (string) $x['name'], 'r' => json_decode((string) $x['reasons'], true) ?: array(), 'm' => json_decode((string) $x['meta'], true) ?: new stdClass(), 'ln' => (int) $x['ln']);
	}
	$req = cp_bdg_req_all(); $devs = array(); $gb = 2; /* 12-13: térkép – a Logisztika helyszín-gyorsítótára, lekérésenként legfeljebb 2 új címmel */
	$geo = function ($q) use (&$gb) { if (!function_exists('cp_logi_geo') || trim((string) $q) === '') { return null; } $g = cp_logi_geo((string) $q, $gb); return is_array($g) ? array(round($g[0], 5), round($g[1], 5)) : null; };
	foreach (cp_booth_devs() as $id => $d) {
		if ($id === 'panel') { continue; }
		$b = function_exists('cp_booth_beat_get') ? cp_booth_beat_get($id) : null;
		$up = cp_bdg_upd_all()[$id] ?? null;
		$devs[] = array('id' => (string) $id, 'name' => (string) $d['name'], 'off' => !empty($d['off']), 'seen' => (int) ($d['seen'] ?? 0), 'beat' => $b ? (int) $b['t'] : 0, 'ver' => $b ? (string) $b['ver'] : '', 'req' => (int) ($req[$id] ?? 0), 'upd' => $up ? array('res' => (string) $up['res'], 'at' => (int) $up['res_at'], 'done' => (int) $up['done']) : null,
			'deal' => $b ? (int) ($b['deal'] ?? 0) : 0, 'title' => $b ? (string) ($b['title'] ?? '') : '', 'gal' => $b && !empty($b['ev']) ? CP_BOOTH_GAL . $b['ev'] . '/' : '', 'probs' => $b ? (array) ($b['probs'] ?? array()) : array(),
			'cam' => $b ? ($b['cam'] ?? null) : null, 'bnet' => $b ? !empty($b['net']) : null, 'queue' => $b ? (int) ($b['queue'] ?? 0) : 0, 'err' => $b && !empty($b['err']) && time() - (int) ($b['err_at'] ?? 0) < 1800 ? (string) $b['err'] : '',
			'build' => $b && strpos((string) $b['ver'], '/') !== false ? (string) substr(strrchr((string) $b['ver'], '/'), 1) : '', 'build_new' => (function () use ($id) { $bl = cp_bdg_builds(); $t = $bl['stable']; if (!empty(cp_bdg_canary_all()[$id]) && $bl['canary'] > $t) { $t = $bl['canary']; } return $t; })(),
			'canary' => !empty(cp_bdg_canary_all()[$id]), 'cmd' => array_keys((array) (cp_bdg_cmd_all()[$id] ?? array())), 'evp' => (int) ((cp_bdg_cmd_all()[$id] ?? array())['ev'] ?? 0), 'xp' => $b ? (string) ($b['xp'] ?? '') : '', 'shot' => (int) get_transient('cp_bshot_at_' . md5((string) $id)), 'v20' => $b ? version_compare(cp_bdg_shell($b['ver']), '0.20.0', '>=') : false,
			/* 12-13: flottanézet – mai nyomatok, papír (a legkevesebb a gép nyomtatói közül / DNP-számláló), képernyő, távoli asztal */
			'prints' => $b ? (int) ($b['prints'] ?? 0) : 0, 'paper' => $b ? (function () use ($b) { $v = array_filter(array_map(function ($x) { return $x === null ? null : (int) $x; }, (array) ($b['paper'] ?? array())), function ($x) { return $x !== null; }); if (!empty($b['dnp']['l'])) { $v[] = (int) $b['dnp']['l']; } return $v ? min($v) : null; })() : null,
			'loc' => ($vn = $b && !empty($b['deal']) && function_exists('cp_crm_t') ? (string) $wpdb->get_var($wpdb->prepare('SELECT venue FROM ' . cp_crm_t('deals') . ' WHERE id = %d', (int) $b['deal'])) : ''), 'll' => $vn !== '' ? $geo($vn) : null, 'disk' => $b ? (int) ($b['disk'] ?? 0) : 0, 'lim' => $b && isset($b['lim']) ? (int) $b['lim'] : null,
			'em' => ($emx = cp_bdg_em_all()[$id] ?? null) && empty($emx['off']) && time() - (int) $emx['at'] < DAY_IN_SECONDS ? array('txt' => $emx['txt'], 'at' => (int) $emx['at'], 'by' => (string) $emx['by'], 'shown' => (int) $emx['shown'], 'ack' => (int) $emx['ack']) : null,
			'sys' => $b && is_array($b['sys'] ?? null) ? $b['sys'] : null, 'type' => (string) ((get_option('cp_bdg_type', array()) ?: array())[$id] ?? ''), 'scr' => $b ? (string) ($b['scr'] ?? '') : '', 'crd' => function_exists('cp_bn_crd_link') ? cp_bn_crd_link((string) $id, '') : '',
			'last' => (int) $wpdb->get_var($wpdb->prepare('SELECT MAX(at) FROM ' . cp_bdg_t() . ' WHERE dev = %s', $id)),
			/* 2026-12-04: a Beosztásban erre a dealre véglegesített kezelő(k) – így látszik, ki van a gépnél */
			'ops' => $b && !empty($b['deal']) ? cp_bdg_ops((int) $b['deal']) : array());
	}
	/* 2026-12-02: a legújabb kiadott program (minden [booth-release]-nél frissítendő) – vagy amit bármelyik gép már futtat */
	/* 0.21.0: a legújabb program platformonként – egy csak Macre kiadott (pl. PixCut) verzió miatt a windowsos gépek ne látszódjanak elavultnak */
	$isMac = array(); foreach ($rows as $x) { if ($x['dev'] !== '' && !isset($isMac[$x['dev']])) { $isMac[$x['dev']] = !empty(((array) $x['m'])['mac']); } }
	$shell_new = CP_BOOTH_SHELL_LATEST; $shell_new_mac = defined('CP_BOOTH_SHELL_LATEST_MAC') ? CP_BOOTH_SHELL_LATEST_MAC : CP_BOOTH_SHELL_LATEST;
	foreach ($devs as $dv) { $sv = cp_bdg_shell($dv['ver']); if ($sv === '') { continue; } if (!empty($isMac[$dv['id']])) { if (version_compare($sv, $shell_new_mac, '>')) { $shell_new_mac = $sv; } } elseif (version_compare($sv, $shell_new, '>')) { $shell_new = $sv; } }
	$ph = get_option('cp_booth_ph', array()); $ph = is_array($ph) ? $ph : array(); $td = $ph[wp_date('Y-m-d')] ?? array(); $yd = $ph[wp_date('Y-m-d', time() - DAY_IN_SECONDS)] ?? array();
	$pday = array('h' => array_map('intval', array_replace(array_fill(0, 24, 0), (array) ($td['h'] ?? array()))), 'dev' => (array) ($td['d'] ?? array()), 'y' => array_sum((array) ($yd['h'] ?? array())), 'yh' => array_sum(array_slice(array_replace(array_fill(0, 24, 0), (array) ($yd['h'] ?? array())), 0, (int) wp_date('G') + 1)), 'hn' => (int) wp_date('G'));
	$hm = function_exists('cp_logi_opts') ? (string) cp_logi_opts()['home'] : ''; $hll = $hm !== '' ? $geo($hm) : null;
	$pdays = array(); foreach ($ph as $k => $v) { $pdays[$k] = array_map('intval', array_replace(array_fill(0, 24, 0), (array) ($v['h'] ?? array()))); } ksort($pdays);
	$bn = function_exists('cp_bn_cfg') ? cp_bn_cfg() : null;
	wp_send_json_success(array('home' => $hll ? array('ll' => $hll, 'n' => $hm) : null, 'pdays' => $pdays, 'notif' => $bn ? (int) (!empty($bn['k']['booth_down']['on']) || !empty($bn['k']['booth_help']['on'])) : null, 'pday' => $pday, 'shell_new' => $shell_new, 'shell_new_mac' => $shell_new_mac, 'ui_new' => cp_bdg_builds()['stable'], 'rows' => $rows, 'devs' => $devs, 'anon' => (int) $wpdb->get_var('SELECT COUNT(*) FROM ' . cp_bdg_t() . " WHERE dev = ''"), 'now' => time()));
}
function cp_bdg_ajax_log() {
	cp_bdg_guard();
	global $wpdb;
	$row = $wpdb->get_row($wpdb->prepare('SELECT dev, inst, log FROM ' . cp_bdg_t() . ' WHERE id = %d', (int) ($_POST['id'] ?? 0)), ARRAY_A);
	if (!$row) { cp_el_err('Nincs ilyen napló.', 404); }
	$l = (string) $row['log'];
	/* v2.9.405: gépenként egy friss napló van – ha közben újabb érkezett, a régi sorból átkerült oda; ilyenkor azt adjuk */
	if ($l === '') { $who = $row['dev'] !== '' ? $wpdb->prepare('dev = %s', $row['dev']) : $wpdb->prepare("dev = '' AND inst = %s", $row['inst']); $l = (string) $wpdb->get_var('SELECT log FROM ' . cp_bdg_t() . ' WHERE ' . $who . " AND log <> '' ORDER BY id DESC LIMIT 1"); }
	if ($l === '') { cp_el_err('Ennek a gépnek most nincs elmentett naplója.', 404); }
	wp_send_json_success(array('log' => (string) $l));
}
function cp_bdg_ajax_ask() {
	cp_bdg_guard();
	$id = sanitize_text_field(wp_unslash($_POST['dev'] ?? '')); $devs = cp_booth_devs();
	if (!isset($devs[$id]) || $id === 'panel') { cp_el_err('Nincs ilyen gép.', 404); }
	$r = cp_bdg_req_all(); $r[$id] = time(); update_option('cp_bdg_req', $r, false);
	if (function_exists('cp_audit_add')) { cp_audit_add('rendszer', 'booth_diag', 'Szelfigép-napló bekérve: ' . $devs[$id]['name'], '', ''); }
	wp_send_json_success(array('ok' => 1));
}

/* ------------------------------------------------------------ v2.9.402: programfrissítés a panelből (távolról, visszaigazolással)
 * A kérés a gép következő állapotjelentésére (1 percen belül) megy ki; a gép csak tétlen kezdőképernyőn frissít. Az állapotot
 * (keresés / letöltés / telepítés / hiba / naprakész) a jelentésekben küldi; a sikert az jelzi, hogy a gép újabb verzióval jelentkezik. */
function cp_bdg_upd_all() { $u = get_option('cp_bdg_upd', array()); return is_array($u) ? $u : array(); }
if (!defined('CP_BOOTH_SHELL_LATEST')) { define('CP_BOOTH_SHELL_LATEST', '0.20.21'); } if (!defined('CP_BOOTH_SHELL_LATEST_MAC')) { define('CP_BOOTH_SHELL_LATEST_MAC', '0.21.0'); } /* 0.21.0: külön Mac-ág (PixCut) */ /* a legutóbbi Crazy Booth programkiadás (booth-v…) */
function cp_bdg_shell($ver) { return preg_replace('/\/.*$/', '', (string) $ver); }
add_action('wp_ajax_nopriv_cp_bdg_upd', 'cp_bdg_ajax_upd'); add_action('wp_ajax_cp_bdg_upd', 'cp_bdg_ajax_upd');
function cp_bdg_ajax_upd() {
	cp_bdg_guard();
	$id = sanitize_text_field(wp_unslash($_POST['dev'] ?? '')); $devs = cp_booth_devs();
	if (!isset($devs[$id]) || $id === 'panel') { cp_el_err('Nincs ilyen gép.', 404); }
	$b = function_exists('cp_booth_beat_get') ? cp_booth_beat_get($id) : null;
	$u = cp_bdg_upd_all(); $u[$id] = array('at' => time(), 'from' => $b ? cp_bdg_shell($b['ver']) : '', 'by' => function_exists('cp_panel_who') ? cp_panel_who() : '', 'res' => 'kérve', 'res_at' => time(), 'done' => 0, 'to' => '');
	update_option('cp_bdg_upd', $u, false);
	if (function_exists('cp_audit_add')) { cp_audit_add('rendszer', 'booth_upd', 'Szelfigép-programfrissítés kérve: ' . $devs[$id]['name'], '', ''); }
	wp_send_json_success(array('ok' => 1));
}
/* az állapotjelentésből (booth.php /beat hívja): eredmény rögzítése, és kell-e még kérni */
function cp_bdg_upd_beat($dev, $ver, $res) {
	$u = cp_bdg_upd_all(); if (empty($u[$dev]) || !empty($u[$dev]['done'])) { return false; }
	$x = $u[$dev]; $sv = cp_bdg_shell($ver); $ch = false;
	if ($x['from'] !== '' && $sv !== '' && $sv !== $x['from'] && version_compare($sv, $x['from'], '>')) { $x['done'] = 1; $x['to'] = $sv; $x['res'] = 'sikeres: ' . $x['from'] . ' → ' . $sv; $x['res_at'] = time(); $ch = true; }
	elseif ($res !== '' && $res !== $x['res']) { $x['res'] = mb_substr($res, 0, 160); $x['res_at'] = time(); $ch = true; if (strpos($res, 'naprakész') === 0 || strpos($res, 'hiba') === 0) { $x['done'] = strpos($res, 'naprakész') === 0 ? 1 : 2; } }
	if (!$x['done'] && time() - (int) $x['at'] > 6 * HOUR_IN_SECONDS) { $x['done'] = 2; $x['res'] = 'lejárt: a gép 6 órán belül nem frissült'; $x['res_at'] = time(); $ch = true; }
	if ($ch) { $u[$dev] = $x; update_option('cp_bdg_upd', $u, false); }
	return !$x['done'] && strpos((string) $x['res'], 'telepítés') !== 0 && strpos((string) $x['res'], 'letöltés') !== 0;
}


/* ------------------------------------------------------------ 2026-11-28 (0.20.0-s program): távparancsok és képernyőkép
 * A panel parancsa a gép következő állapotjelentésének válaszában megy ki, egyszer (kiadás után törlődik):
 *  uinow – a felület frissítése most (a rendezvény alatti tilalom felülírása), uiback – vissza az előző felületre,
 *  shot – képernyőkép a panelnek. A „próbagép” állandó jelölés: a gép a felület próba-csatornáját követi. */
/* a legfrissebb build (online felület) a tartalékon – stabil és próba-csatorna, 5 percig tárolva */
function cp_bdg_builds() {
	$c = get_transient('cp_bdg_builds'); if (is_array($c)) { return $c; }
	$o = array('stable' => '', 'canary' => '');
	foreach (array('stable' => 'manifest.json', 'canary' => 'manifest-canary.json') as $k => $f) {
		$r = wp_remote_get('https://tartalek.eventcrazy.hu/wp-content/plugins/crazy-booth-ui/' . $f . '?t=' . time(), array('timeout' => 8));
		if (!is_wp_error($r) && (int) wp_remote_retrieve_response_code($r) === 200) { $j = json_decode(wp_remote_retrieve_body($r), true); if (is_array($j) && preg_match('/^\d{14}$/', (string) ($j['v'] ?? ''))) { $o[$k] = (string) $j['v']; } }
	}
	set_transient('cp_bdg_builds', $o, 5 * MINUTE_IN_SECONDS);
	return $o;
}
function cp_bdg_cmd_all() { $c = get_option('cp_bdg_cmd', array()); return is_array($c) ? $c : array(); }
function cp_bdg_em_all() { $c = get_option('cp_bdg_em', array()); return is_array($c) ? $c : array(); }
/* 12-13: vészjelzés küldése / visszavonása egy gépre (a gép alján sárga sáv, amíg a kezelő nem nyugtázza) */
add_action('wp_ajax_nopriv_cp_bdg_em', 'cp_bdg_ajax_em'); add_action('wp_ajax_cp_bdg_em', 'cp_bdg_ajax_em');
function cp_bdg_ajax_em() {
	cp_bdg_guard();
	$id = sanitize_text_field(wp_unslash($_POST['dev'] ?? '')); $devs = cp_booth_devs();
	if (!isset($devs[$id]) || $id === 'panel') { cp_el_err('Nincs ilyen gép.', 404); }
	$a = cp_bdg_em_all(); $who = function_exists('cp_panel_who') ? (string) cp_panel_who() : '';
	if (($_POST['op'] ?? '') === 'off') { if (isset($a[$id])) { $a[$id]['off'] = time(); } $log = 'visszavonva'; }
	else { $txt = trim(mb_substr(sanitize_text_field(wp_unslash((string) ($_POST['txt'] ?? ''))), 0, 160)); if ($txt === '') { $txt = 'Hívd fel a rendezvénykoordinátort!'; } $a[$id] = array('id' => strtolower(wp_generate_password(8, false, false)), 'txt' => $txt, 'by' => $who, 'at' => time(), 'shown' => 0, 'ack' => 0, 'off' => 0); $log = 'elküldve: ' . $txt; }
	update_option('cp_bdg_em', $a, false); set_transient('cp_bdg_hot', 1, 3 * MINUTE_IN_SECONDS);
	if (function_exists('cp_audit_add')) { cp_audit_add('rendszer', 'booth_em', 'Szelfigép-vészjelzés ' . $log . ' – ' . $devs[$id]['name'], '', ''); }
	wp_send_json_success(array('ok' => 1));
}
function cp_bdg_canary_all() { $c = get_option('cp_bdg_canary', array()); return is_array($c) ? $c : array(); }
/* a beat válaszához: a kiadott egyszeri parancsok (és törlésük) + a próbagép-jelölés */
function cp_bdg_cmd_take($dev) {
	$dev = (string) $dev; $all = cp_bdg_cmd_all(); $out = array('canary' => !empty(cp_bdg_canary_all()[$dev]) ? 1 : 0);
	if (!empty($all[$dev]) && is_array($all[$dev])) {
		foreach (array('uinow', 'uiback', 'shot', 'restart', 'reboot', 'tprint', 'clearq') as $k) { if (!empty($all[$dev][$k]) && time() - (int) $all[$dev][$k] < DAY_IN_SECONDS) { $out[$k] = 1; } }
		if (!empty($all[$dev]['ev'])) { $out['ev'] = max(-9, min(9, (int) $all[$dev]['ev'])); } /* 12-11: kézi expozíció, harmad fényértékben (összesítve) */
		unset($all[$dev]); update_option('cp_bdg_cmd', $all, false);
	}
	return $out;
}
add_action('wp_ajax_nopriv_cp_bdg_cmd', 'cp_bdg_ajax_cmd'); add_action('wp_ajax_cp_bdg_cmd', 'cp_bdg_ajax_cmd');
function cp_bdg_ajax_cmd() {
	cp_bdg_guard();
	$id = sanitize_text_field(wp_unslash($_POST['dev'] ?? '')); $devs = cp_booth_devs();
	if (!isset($devs[$id]) || $id === 'panel') { cp_el_err('Nincs ilyen gép.', 404); }
	$cmd = sanitize_key(wp_unslash($_POST['cmd'] ?? ''));
	$L = array('evup' => 'expozíció +⅓', 'evdn' => 'expozíció −⅓', 'uinow' => 'felület frissítése most', 'uiback' => 'vissza az előző felületre', 'shot' => 'képernyőkép kérése', 'canary_on' => 'próbagép bekapcsolva', 'canary_off' => 'próbagép kikapcsolva');
	$L += array('restart' => 'program újraindítása', 'reboot' => 'gép (Windows) újraindítása', 'tprint' => 'tesztnyomtatás', 'clearq' => 'nyomtatási sor törlése');
	$L += array('type_tripod' => 'gép típusa: állványos', 'type_pole' => 'gép típusa: oszlopos', 'type_mirror' => 'gép típusa: tükrös', 'type_laptop' => 'gép típusa: teszt / laptop', 'type_kiosk' => 'gép típusa: kioszk (polcos)', 'type_mini' => 'gép típusa: mini (kis fejű)', 'type_auto' => 'gép típusa: a névből');
	if (!isset($L[$cmd])) { cp_el_err('Ismeretlen parancs.'); }
	if (strpos($cmd, 'type_') === 0) {
		$t = get_option('cp_bdg_type', array()); if (!is_array($t)) { $t = array(); } if ($cmd === 'type_auto') { unset($t[$id]); } else { $t[$id] = substr($cmd, 5); } update_option('cp_bdg_type', $t, false);
	} elseif ($cmd === 'canary_on' || $cmd === 'canary_off') {
		$c = cp_bdg_canary_all(); if ($cmd === 'canary_on') { $c[$id] = 1; } else { unset($c[$id]); } update_option('cp_bdg_canary', $c, false);
	} elseif ($cmd === 'evup' || $cmd === 'evdn') {
		$a = cp_bdg_cmd_all(); $cur = is_array($a[$id] ?? null) ? $a[$id] : array(); $cur['ev'] = max(-9, min(9, (int) ($cur['ev'] ?? 0) + ($cmd === 'evup' ? 1 : -1))); if (!$cur['ev']) { unset($cur['ev']); }
		if ($cur) { $a[$id] = $cur; } else { unset($a[$id]); } update_option('cp_bdg_cmd', $a, false);
	} else {
		$a = cp_bdg_cmd_all(); $a[$id] = array_merge(is_array($a[$id] ?? null) ? $a[$id] : array(), array($cmd => time())); update_option('cp_bdg_cmd', $a, false);
		if ($cmd === 'shot') { delete_transient('cp_bshot_' . md5($id)); delete_transient('cp_bshot_at_' . md5($id)); }
	}
	if (function_exists('cp_audit_add')) { cp_audit_add('rendszer', 'booth_cmd', 'Szelfigép: ' . $L[$cmd] . ' – ' . $devs[$id]['name'], '', ''); }
	wp_send_json_success(array('ok' => 1));
}
/* képernyőkép: a gép küldi (gépkulccsal), csak a legutolsót őrizzük 24 óráig */
add_action('rest_api_init', function () {
	register_rest_route('crazy/v1', '/booth/shot', array('methods' => 'POST', 'permission_callback' => function () { return (bool) cp_booth_auth(); }, 'callback' => function (WP_REST_Request $r) {
		$d = cp_booth_auth(); $raw = (string) $r->get_body();
		if (strlen($raw) > 2500000) { return new WP_REST_Response(array('ok' => false, 'message' => 'túl nagy'), 413); }
		$j = json_decode($raw, true); $img = is_array($j) ? (string) ($j['img'] ?? '') : '';
		if (!preg_match('#^data:image/jpeg;base64,[A-Za-z0-9+/=]+$#', $img)) { return new WP_REST_Response(array('ok' => false, 'message' => 'hibás kép'), 400); }
		$bin = base64_decode(substr($img, 23), true); if ($bin === false || substr($bin, 0, 3) !== "\xFF\xD8\xFF") { return new WP_REST_Response(array('ok' => false, 'message' => 'hibás kép'), 400); }
		set_transient('cp_bshot_' . md5((string) $d['id']), array('at' => time(), 'img' => $img), DAY_IN_SECONDS);
		set_transient('cp_bshot_at_' . md5((string) $d['id']), time(), DAY_IN_SECONDS);
		return array('ok' => true);
	}));
});
add_action('wp_ajax_nopriv_cp_bdg_shot', 'cp_bdg_ajax_shot'); add_action('wp_ajax_cp_bdg_shot', 'cp_bdg_ajax_shot');
function cp_bdg_ajax_shot() {
	cp_bdg_guard();
	$id = sanitize_text_field(wp_unslash($_POST['dev'] ?? ''));
	$s = get_transient('cp_bshot_' . md5($id));
	wp_send_json_success(is_array($s) ? array('at' => (int) $s['at'], 'img' => (string) $s['img']) : array('at' => 0));
}
