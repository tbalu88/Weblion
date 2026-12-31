<?php
/**
 * Crazy panel – Crazy Booth szelfigépek kiszolgálása (v2.9.238).
 * - Gépkulcsok: WP admin → Beállítások → Crazy Booth gépek (a kulcs csak létrehozáskor látszik, sha256-tal tárolva; letiltható).
 * - A gépeknek (X-Booth-Key fejléc): a nap foglalt rendezvényei, a dealhez az ügyfélportálon mentett nyomtatható sablon, a deal galéria-azonosítója.
 * - A tartalék szerver galériájának: kulcs-ellenőrzés (csak sha256-ot kap, a kulcsot nem).
 * A Salesmate-be semmi nem íródik.
 */
if (!defined('ABSPATH')) { exit; }
define('CP_BOOTH_GAL', 'https://galeria.eventcrazy.hu/galeria/'); /* 2026-11-22: a galéria nyilvános címe (a régi tartalek-címek 301-gyel ide visznek) */

/* 2026-12-17: új kulcs a régi formában; 12 számjegyű kulcsot csak kézzel kapott gép (Selfie - JoyLens) – mindkettő érvényes */
function cp_booth_newkey() { return 'cb_' . wp_generate_password(40, false, false); }
function cp_booth_key_ok($k) { return strlen($k) >= 20 || preg_match('/^\d{12}$/', $k); }
function cp_booth_devs() { $d = get_option('cp_booth_devices', array()); return is_array($d) ? $d : array(); }
function cp_booth_dev_by_hash($h) {
	foreach (cp_booth_devs() as $id => $d) { if (!empty($d['h']) && hash_equals($d['h'], (string) $h) && empty($d['off'])) { return array('id' => $id) + $d; } }
	return null;
}
function cp_booth_auth() {
	$k = isset($_SERVER['HTTP_X_BOOTH_KEY']) ? trim((string) $_SERVER['HTTP_X_BOOTH_KEY']) : '';
	if (!cp_booth_key_ok($k)) { return null; }
	$d = cp_booth_dev_by_hash(hash('sha256', $k));
	if ($d) { $all = cp_booth_devs(); if (time() - (int) ($all[$d['id']]['seen'] ?? 0) > 300) { $all[$d['id']]['seen'] = time(); update_option('cp_booth_devices', $all, false); } }
	return $d;
}
/* a deal galéria-azonosítója (egyszer generált, utána állandó) */
function cp_booth_gal_tok($deal) {
	$m = get_option('cp_booth_gal', array()); if (!is_array($m)) { $m = array(); }
	$deal = (string) (int) $deal;
	if (empty($m[$deal])) { $m[$deal] = strtolower(wp_generate_password(14, false, false)); update_option('cp_booth_gal', $m, false); }
	return $m[$deal];
}
function cp_booth_gal_url($deal) { return CP_BOOTH_GAL . cp_booth_gal_tok($deal) . '/'; }
function cp_booth_gal_has($deal) { $m = get_option('cp_booth_gal', array()); return is_array($m) && !empty($m[(string) (int) $deal]); }

add_action('rest_api_init', function () {
	/* a tartalék galéria kérdezi: él-e ez a kulcs (sha256) */
	register_rest_route('crazy/v1', '/booth/verify', array('methods' => 'POST', 'permission_callback' => '__return_true', 'callback' => function (WP_REST_Request $r) {
		$d = cp_booth_dev_by_hash((string) $r->get_param('h'));
		return $d ? array('ok' => true, 'name' => $d['name']) : array('ok' => false);
	}));
	$need = function () { return (bool) cp_booth_auth(); };
	/* a nap foglalt rendezvényei */
	register_rest_route('crazy/v1', '/booth/events', array('methods' => 'GET', 'permission_callback' => $need, 'callback' => function (WP_REST_Request $r) {
		$date = (string) $r->get_param('date');
		if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $date)) { $date = wp_date('Y-m-d'); }
		$info = null; $rows = cp_sm_fetch_range($date, $date, $info);
		if (is_wp_error($rows)) { return new WP_REST_Response(array('ok' => false, 'message' => 'A rendezvények most nem kérhetők le.'), 502); }
		$out = array();
		$GLOBALS['cp_keep_soft'] = 1; $norm = cp_panel_normalize($rows); unset($GLOBALS['cp_keep_soft']); /* a kivételes (csak szoftver) deal-ek a gépen látszanak */
		foreach ($norm as $e) {
			if ($e['date'] !== $date || $e['state'] !== 'booked') { continue; }
			$deal = function_exists('cp_mday_base') ? cp_mday_base($e['id']) : $e['id'];
			$p = function_exists('cp_portal_get_by_deal') ? cp_portal_get_by_deal($deal) : null;
			$tpl = (bool) cp_booth_tpl_get((int) $deal);
			if (!$tpl && $p) { $a = cp_portal_answers($p->id); $tpl = !empty($a['photo_template']['png']); }
			$out[] = array('deal' => (int) $deal, 'title' => $e['title'], 'time' => $e['time'] ?: (is_array($e['win'] ?? null) ? sprintf('%02d:%02d', intdiv($e['win'][0], 60), $e['win'][0] % 60) : ''), 'kind' => $e['kind'], 'loc' => $e['loc'], 'template' => $tpl, 'ev' => cp_booth_gal_tok($deal), 'gallery' => cp_booth_gal_url($deal), 'el' => function_exists('cp_el_link') ? cp_el_link((string) $e['id']) : '');  /* 2026-12-08: a kezelői adatlap (kilépéskori emlékeztető QR-kódja) */
		}
		return array('ok' => true, 'date' => $date, 'events' => $out);
	}));
	/* a deal sablonja: a portálon mentett nyomtatható PNG (átlátszó fotóablakokkal), base64 */
	register_rest_route('crazy/v1', '/booth/template', array('methods' => 'GET', 'permission_callback' => $need, 'callback' => function (WP_REST_Request $r) {
		$deal = (int) $r->get_param('deal');
		/* 12-15: további sablonok (a vendég választ) – a felület külön kéri, hogy a régi gépprogramnak ne kelljen változnia */
		if ($r->get_param('only') === 'more') { $bt = cp_booth_tpl_get($deal); $o = array(); foreach (($bt['more'] ?? array()) as $x) { $f = cp_sb_dir() . '/' . basename((string) ($x['f'] ?? '')); if (is_file($f)) { $o[] = array('name' => (string) $x['name'], 'at' => (int) $x['at'], 'png' => 'data:image/png;base64,' . base64_encode((string) file_get_contents($f))); } } return array('ok' => true, 'more' => $o); }
		$p = $deal && function_exists('cp_portal_get_by_deal') ? cp_portal_get_by_deal($deal) : null;
		$a = $p ? cp_portal_answers($p->id) : array();
		$t = isset($a['photo_template']) && is_array($a['photo_template']) ? $a['photo_template'] : null;
		/* v2.9.243: a panel Sablonkészítőjéből a szelfigépnek mentett sablon – ha az újabb, az a nyerő */
		$bt = cp_booth_tpl_get($deal);
		if ($bt && (!$t || empty($t['png']) || (int) $bt['at'] >= (int) ($t['at'] ?? 0))) {
			return array('ok' => true, 'template' => array('name' => (string) $bt['name'], 'at' => (int) $bt['at'], 'src' => 'panel', 'png' => 'data:image/png;base64,' . base64_encode((string) file_get_contents($bt['path']))));
		}
		if (!$t) { return array('ok' => true, 'template' => null); }
		$f = !empty($t['png']) ? $t['png'] : '';
		$path = $f !== '' ? cp_portal_sb_dir() . '/' . $f : '';
		if ($path === '' || !is_file($path)) { return array('ok' => true, 'template' => null, 'note' => 'Nincs nyomtatható sablon (csak előnézet).'); }
		return array('ok' => true, 'template' => array('name' => (string) ($t['name'] ?? ''), 'at' => (int) ($t['at'] ?? 0), 'png' => 'data:image/png;base64,' . base64_encode((string) file_get_contents($path))));
	}));
});

/* v2.9.243: a panel Sablonkészítőjéből a szelfigépnek mentett sablon (dealenként egy, a legutóbbi) */
function cp_booth_tpl_get($deal) {
	$m = get_option('cp_booth_tpl', array()); $x = is_array($m) && isset($m[(string) (int) $deal]) ? $m[(string) (int) $deal] : null;
	if (!$x || empty($x['f']) || !function_exists('cp_sb_dir')) { return null; }
	$x['path'] = cp_sb_dir() . '/' . basename($x['f']);
	return is_file($x['path']) ? $x : null;
}
/* 2026-11-28: a deal szelfigép-sablonja a Szelfigép-beállításokhoz (előnézet) – a panel sablonja, különben az ügyfélportálon mentett */
/* 12-10: a panel-belépés nem WP-belépés → nopriv is kell (enélkül 400 „0” → „Hiba” a Sablon résznél) */
/* 12-18: a szerkeszthető változat: a panelben mentett beállítás, ha nincs (pl. kész PNG), az ügyfélportálon mentett */
function cp_booth_tpl_snap($deal, $bt) {
	if (!empty($bt['snap']) && is_array($bt['snap'])) { return $bt['snap']; }
	$p = function_exists('cp_portal_get_by_deal') ? cp_portal_get_by_deal($deal) : null; $a = $p ? cp_portal_answers($p->id) : array();
	return isset($a['photo_template']['snap']) && is_array($a['photo_template']['snap']) ? $a['photo_template']['snap'] : null;
}
add_action('wp_ajax_nopriv_cp_booth_tpl_info', 'cp_booth_ajax_tpl_info'); add_action('wp_ajax_cp_booth_tpl_info', 'cp_booth_ajax_tpl_info');
function cp_booth_ajax_tpl_info() {
	cp_el_auth();
	cp_tab_need(array('deals', 'sablon'));
	$deal = (int) ($_POST['deal'] ?? 0); if (!$deal) { cp_el_err('Hibás kérés.'); }
	$u = wp_upload_dir(null, false); $toUrl = function ($path) use ($u) { $b = wp_normalize_path($u['basedir']); $p = wp_normalize_path($path); return strpos($p, $b) === 0 ? $u['baseurl'] . substr($p, strlen($b)) : ''; };
	$bt = cp_booth_tpl_get($deal);
	if ($bt) { wp_send_json_success(array('url' => $toUrl($bt['path']) . '?v=' . (int) $bt['at'], 'name' => (string) $bt['name'], 'at' => wp_date('Y.m.d. H:i', (int) $bt['at']), 'by' => (string) ($bt['by'] ?? ''), 'src' => 'panel', 'snap' => cp_booth_tpl_snap($deal, $bt),
		'more' => array_map(function ($x) use ($toUrl) { return array('url' => $toUrl(cp_sb_dir() . '/' . basename((string) $x['f'])) . '?v=' . (int) $x['at'], 'name' => (string) $x['name'], 'at' => wp_date('Y.m.d. H:i', (int) $x['at']), 'by' => (string) ($x['by'] ?? '')); }, array_values($bt['more'] ?? array())))); }
	$p = function_exists('cp_portal_get_by_deal') ? cp_portal_get_by_deal($deal) : null;
	$a = $p ? cp_portal_answers($p->id) : array(); $t = isset($a['photo_template']) && is_array($a['photo_template']) ? $a['photo_template'] : null;
	if ($t && !empty($t['png']) && function_exists('cp_portal_sb_dir') && is_file(cp_portal_sb_dir() . '/' . $t['png'])) { wp_send_json_success(array('url' => $toUrl(cp_portal_sb_dir() . '/' . $t['png']), 'name' => (string) ($t['name'] ?? 'Ügyfélportálon mentett sablon'), 'at' => !empty($t['at']) ? wp_date('Y.m.d. H:i', (int) $t['at']) : '', 'by' => '', 'src' => 'portal', /* 12-18: a szerkesztés az ügyfél beállításaival nyílik */ 'snap' => isset($t['snap']) && is_array($t['snap']) ? $t['snap'] : null, 'logo' => !empty($t['logo']) && is_file(cp_portal_sb_dir() . '/' . $t['logo']) ? $toUrl(cp_portal_sb_dir() . '/' . $t['logo']) : '')); }
	wp_send_json_success(array('url' => ''));
}
add_action('wp_ajax_nopriv_cp_booth_tpl_save', 'cp_booth_ajax_tpl_save'); add_action('wp_ajax_cp_booth_tpl_save', 'cp_booth_ajax_tpl_save');
function cp_booth_ajax_tpl_save() {
	cp_el_auth();
	cp_tab_need(array('sablon'));
	$deal = (int) ($_POST['deal'] ?? 0);
	/* 2026-11-28: törlés a Szelfigép-beállításokból */
	if (!empty($_POST['del']) && $deal) {
		$m = get_option('cp_booth_tpl', array()); if (!is_array($m)) { $m = array(); }
		$k = (string) $deal; $sl = (int) ($_POST['slot'] ?? 0); $mo = isset($m[$k]['more']) && is_array($m[$k]['more']) ? array_values($m[$k]['more']) : array();
		if ($sl > 0) { /* 12-15: egy további sablon törlése */
			if (empty($mo[$sl - 1])) { cp_el_err('Nincs ilyen sablon.'); }
			@unlink(cp_sb_dir() . '/' . basename((string) $mo[$sl - 1]['f'])); array_splice($mo, $sl - 1, 1); $m[$k]['more'] = $mo; $m[$k]['at'] = time();
		} else {
			if (!empty($m[$k]['f'])) { @unlink(cp_sb_dir() . '/' . basename($m[$k]['f'])); }
			if ($mo) { $nx = array_shift($mo); $m[$k] = array('f' => $nx['f'], 'at' => time(), 'name' => (string) $nx['name'], 'by' => (string) ($nx['by'] ?? ''), 'more' => $mo); } else { unset($m[$k]); } /* a következő lép elő */
		}
		update_option('cp_booth_tpl', $m, false);
		if (function_exists('cp_audit_add')) { cp_audit_add('deal', 'booth_tpl', 'Szelfigép-sablon törölve', 'deal:' . $deal, ''); }
		wp_send_json_success(array('ok' => true));
	}
	$png = (string) wp_unslash($_POST['png'] ?? '');
	if (!$deal || strncmp($png, 'data:image/png;base64,', 22) !== 0) { cp_el_err('Hibás kérés.'); }
	$bin = base64_decode(substr($png, 22), true);
	if (!$bin || strlen($bin) > 15 * MB_IN_BYTES || substr($bin, 0, 8) !== "\x89PNG\r\n\x1a\n") { cp_el_err('A sablon képe hibás vagy túl nagy.'); }
	$m = get_option('cp_booth_tpl', array()); if (!is_array($m)) { $m = array(); }
	$old = $m[(string) $deal] ?? null;
	$f = 'booth-' . $deal . '-' . strtolower(wp_generate_password(10, false, false)) . '.png';
	if (@file_put_contents(cp_sb_dir() . '/' . $f, $bin) === false) { cp_el_err('A sablont nem sikerült menteni.', 500); }
	$nm = mb_substr(sanitize_text_field(wp_unslash((string) ($_POST['name'] ?? ''))), 0, 80); $by = function_exists('cp_panel_who') ? cp_panel_who() : '';
	if (!empty($_POST['add'])) { /* 12-15: további sablon (legfeljebb 4 összesen) – a gépen a vendég választ */
		if (!$old || empty($old['f'])) { @unlink(cp_sb_dir() . '/' . $f); cp_el_err('Előbb az első sablont töltsd fel.'); }
		$mo = isset($old['more']) && is_array($old['more']) ? array_values($old['more']) : array();
		if (count($mo) >= 3) { @unlink(cp_sb_dir() . '/' . $f); cp_el_err('Legfeljebb 4 sablon lehet egy rendezvényen.'); }
		$mo[] = array('f' => $f, 'at' => time(), 'name' => $nm, 'by' => $by); $old['more'] = $mo; $old['at'] = time(); $m[(string) $deal] = $old;
	} else {
	if ($old && !empty($old['f'])) { @unlink(cp_sb_dir() . '/' . basename($old['f'])); }
	/* 12-18: a Sablonkészítő beállításai (sablon, feliratok) – a „Szerkesztés” ezzel nyílik újra */
	$sn = json_decode(wp_unslash((string) ($_POST['snap'] ?? '')), true); $sn = is_array($sn) && strlen((string) wp_json_encode($sn)) < 4000 ? $sn : null;
	$m[(string) $deal] = array('f' => $f, 'at' => time(), 'name' => $nm, 'by' => $by, 'more' => $old['more'] ?? array()) + ($sn ? array('snap' => $sn) : array());
	}
	update_option('cp_booth_tpl', $m, false);
	if (function_exists('cp_audit_add')) { cp_audit_add('deal', 'booth_tpl', 'Sablon mentve a szelfigéphez', 'deal:' . $deal, $m[(string) $deal]['name']); }
	wp_send_json_success(array('ok' => true));
}

/* v2.9.241: a deal adatlapjára – a galéria linkje és a képek száma (a tartalék galériából, 10 percig tárolva) */
function cp_booth_gal_count($deal) {
	$tok = cp_booth_gal_tok($deal);
	$ck = 'cp_booth_galn_' . $tok;
	$n = get_transient($ck);
	if ($n === false) {
		$r = wp_remote_get('https://tartalek.eventcrazy.hu/wp-json/crazy-galeria/v1/event/' . rawurlencode($tok), array('timeout' => 5));
		$b = is_wp_error($r) ? null : json_decode(wp_remote_retrieve_body($r), true);
		$n = is_array($b) && isset($b['n']) ? (int) $b['n'] : -1;
		set_transient($ck, $n, $n >= 0 ? 10 * MINUTE_IN_SECONDS : MINUTE_IN_SECONDS);
	}
	return (int) $n;
}
add_filter('cp_crm_deal_data', function ($x) {
	$id = isset($x['deal']['id']) ? (int) $x['deal']['id'] : 0;
	if ($id && cp_booth_gal_has($id)) { $x['gal'] = array('url' => cp_booth_gal_url($id), 'n' => cp_booth_gal_count($id)); }
	return $x;
}, 22);

/* v2.9.242: a panel saját kulcsa a galéria kezeléséhez („Panel” nevű belső gép) */
function cp_booth_panel_key() {
	$k = get_option('cp_booth_pkey', '');
	if (!is_string($k) || strlen($k) < 30) { $k = 'cb_' . wp_generate_password(40, false, false); update_option('cp_booth_pkey', $k, false); }
	$d = cp_booth_devs(); $h = hash('sha256', $k);
	if (empty($d['panel']) || $d['panel']['h'] !== $h || !empty($d['panel']['off'])) { $d['panel'] = array('name' => 'Panel', 'h' => $h, 'at' => time(), 'seen' => 0, 'off' => 0); update_option('cp_booth_devices', $d, false); }
	return $k;
}
function cp_booth_gal_api($method, $ev, $body = null, $timeout = 15) {
	$args = array('method' => $method, 'timeout' => $timeout, 'headers' => array('X-Booth-Key' => cp_booth_panel_key()));
	if ($body !== null) { $args['body'] = $body; }
	$r = wp_remote_request('https://tartalek.eventcrazy.hu/wp-json/crazy-galeria/v1/admin/' . rawurlencode($ev), $args);
	if (is_wp_error($r)) { return new WP_Error('gal', 'A galéria most nem érhető el.'); }
	$b = json_decode(wp_remote_retrieve_body($r), true);
	if ((int) wp_remote_retrieve_response_code($r) !== 200 || !is_array($b)) { return new WP_Error('gal', 'A galéria nem fogadta a kérést (' . wp_remote_retrieve_response_code($r) . ').'); }
	return $b;
}
/* a deal galériájának kezelése a panelből: képek, cím, jelszó, elrejtés */
add_action('wp_ajax_nopriv_cp_booth_gal', 'cp_booth_ajax_gal'); add_action('wp_ajax_cp_booth_gal', 'cp_booth_ajax_gal');
function cp_booth_ajax_gal() {
	cp_crm_ajax_guard(array('deals'));
	$deal = (int) ($_POST['deal'] ?? 0);
	/* v2.9.255: a Galériák gyűjtőoldalról a deal nélküli (pl. „Kézi” rendezvényes) galéria is kezelhető, a token alapján */
	$evp = isset($_POST['ev']) ? sanitize_key(wp_unslash((string) $_POST['ev'])) : '';
	if (!$deal && $evp !== '') {
		if (!preg_match('/^[a-z0-9]{6,32}$/', $evp)) { cp_el_err('Hibás galéria-azonosító.', 400); }
		$ev = $evp;
	} else {
		if (!$deal || !cp_booth_gal_has($deal)) { cp_el_err('Ennek a dealnek még nincs galériája.', 404); }
		$ev = cp_booth_gal_tok($deal);
	}
	/* 2026-11-28: a teljes galéria törlése (minden kép és videó véglegesen) – csak admin */
	if (!empty($_POST['delall'])) {
		if (!function_exists('cp_panel_is_admin') || !cp_panel_is_admin()) { cp_el_err('A galéria törlése csak adminnak engedélyezett.', 403); }
		$g0 = cp_booth_gal_api('GET', $ev); if (is_wp_error($g0)) { cp_el_err($g0->get_error_message(), 502); }
		$all = array_values(array_filter(array_map(function ($x) { return (string) ($x['photo'] ?? ''); }, (array) ($g0['photos'] ?? array())), function ($x) { return (bool) preg_match('/^[a-z0-9]{6,32}$/', $x); }));
		$_POST['del'] = implode(',', $all); $_POST['delall_n'] = count($all);
		if (!$all) { delete_transient('cp_booth_gal_list'); wp_send_json_success(array('deleted_n' => 0)); }
		if (function_exists('cp_audit_add')) { cp_audit_add('deal', 'gal_del', 'Teljes galéria törlése indult (' . count($all) . ' kép, ' . $ev . ')', 'deal:' . $deal, ''); }
		delete_transient('cp_booth_gal_list');
	}
	/* v2.9.253: végleges törlés (tömegesen is) – a galériából és a szerverről, 500-as darabokban */
	if (isset($_POST['del'])) {
		$L = array_values(array_unique(array_filter(array_map('trim', explode(',', sanitize_text_field(wp_unslash((string) $_POST['del'])))), function ($x) { return (bool) preg_match('/^[a-z0-9]{6,32}$/', $x); })));
		if (!$L) { cp_el_err('Nincs kijelölt kép.', 400); }
		$n = 0;
		foreach (array_chunk(array_slice($L, 0, 3000), 500) as $ch) {
			$r = cp_booth_gal_req('POST', '/delete', array('ev' => $ev, 'photos' => implode(',', $ch)), 40);
			if (is_wp_error($r)) { if ($n && function_exists('cp_audit_add')) { cp_audit_add('deal', 'gal_del', $n . ' kép törölve a fotógalériából (a többi hibára futott)', 'deal:' . $deal, ''); } cp_el_err($r->get_error_message() . ($n ? ' (' . $n . ' kép már törlődött)' : ''), 502); }
			$n += count((array) ($r['deleted'] ?? array()));
		}
		if (function_exists('cp_audit_add')) { cp_audit_add('deal', 'gal_del', $n . ' kép törölve a fotógalériából', 'deal:' . $deal, ''); }
		delete_transient('cp_booth_galn_' . $ev);
		$g = cp_booth_gal_api('GET', $ev); if (is_wp_error($g)) { cp_el_err($g->get_error_message(), 502); }
		$g['deleted_n'] = $n;
		wp_send_json_success($g);
	}
	/* v2.9.359: csoportos elrejtés / visszaállítás – a kijelölt képek egyenként (a galéria-API képenként fogad), legfeljebb 500 */
	if (isset($_POST['hide'])) {
		$L = array_values(array_unique(array_filter(array_map('trim', explode(',', sanitize_text_field(wp_unslash((string) $_POST['hide'])))), function ($x) { return (bool) preg_match('/^[a-z0-9]{6,32}$/', $x); })));
		if (!$L) { cp_el_err('Nincs kijelölt kép.', 400); }
		$hid = !empty($_POST['hidden']) ? 1 : 0; $n = 0;
		foreach (array_slice($L, 0, 500) as $ph) {
			$r = cp_booth_gal_api('POST', $ev, array('photo' => $ph, 'hidden' => (string) $hid));
			if (is_wp_error($r)) { cp_el_err($r->get_error_message() . ($n ? ' (' . $n . ' kép már ' . ($hid ? 'elrejtve' : 'visszaállítva') . ')' : ''), 502); }
			$n++;
		}
		if (function_exists('cp_audit_add')) { cp_audit_add('deal', 'gal_hide', $n . ' kép ' . ($hid ? 'elrejtve' : 'visszaállítva') . ' a fotógalériában', 'deal:' . $deal, ''); }
		delete_transient('cp_booth_galn_' . $ev);
		$g = cp_booth_gal_api('GET', $ev); if (is_wp_error($g)) { cp_el_err($g->get_error_message(), 502); }
		$g['changed_n'] = $n;
		wp_send_json_success($g);
	}
	$body = null;
	foreach (array('title', 'password', 'photo', 'hidden', 'hook') as $k) { if (isset($_POST[$k])) { $body[$k] = sanitize_text_field(wp_unslash((string) $_POST[$k])); } }
	if ($body && isset($body['password']) && function_exists('cp_audit_add')) { cp_audit_add('deal', 'gal_pw', $body['password'] === '' ? 'Galéria jelszava törölve' : 'Galéria jelszava beállítva', 'deal:' . $deal, ''); }
	$r = cp_booth_gal_api($body ? 'POST' : 'GET', $ev, $body);
	if (is_wp_error($r)) { cp_el_err($r->get_error_message(), 502); }
	if ($body) { delete_transient('cp_booth_galn_' . $ev); $r = cp_booth_gal_api('GET', $ev); if (is_wp_error($r)) { cp_el_err($r->get_error_message(), 502); } }
	wp_send_json_success($r);
}

/* ---------- v2.9.255: Galériák gyűjtőoldal – az összes galéria (deal és deal nélküli), deal-adatokkal; 60 mp gyorsítótár */
add_action('wp_ajax_nopriv_cp_booth_gal_list', 'cp_booth_ajax_gal_list'); add_action('wp_ajax_cp_booth_gal_list', 'cp_booth_ajax_gal_list');
function cp_booth_ajax_gal_list() {
	cp_crm_ajax_guard(array('deals'));
	$ck = 'cp_booth_gal_list';
	$g = !empty($_POST['fresh']) ? false : get_transient($ck);
	if (!is_array($g)) {
		$g = cp_booth_gal_req('GET', '/admin-list', null, 25);
		if (is_wp_error($g)) { cp_el_err($g->get_error_message(), 502); }
		set_transient($ck, $g, MINUTE_IN_SECONDS);
	}
	$map = get_option('cp_booth_gal', array()); $rev = array();
	foreach ((array) $map as $d => $tok) { $rev[(string) $tok] = (int) $d; }
	$list = array(); $seen = array();
	foreach ((array) ($g['list'] ?? array()) as $x) {
		if (!is_array($x) || empty($x['ev'])) { continue; }
		$ev = (string) $x['ev']; $seen[$ev] = 1; if ((int) ($x['n'] ?? 0) < 1) { continue; } /* 2026-11-28: csak a galériák, ahol készült kép */ $x['deal'] = $rev[$ev] ?? 0; $list[] = $x;
	}
	/* a dealhez már létrehozott, de még üres galériák – 2026-11-28 óta nem listázzuk (a felhasználó kérése: csak ahol készült kép) */
	foreach ($rev as $ev => $d) {
		if (false && !isset($seen[$ev])) { $list[] = array('ev' => $ev, 'n' => 0, 'hidden' => 0, 'ai' => 0, 'video' => 0, 'first' => '', 'last' => '', 'deal' => $d, 'devices' => 0, 'evdate' => '', 'title' => '', 'has_pw' => false, 'hook' => false, 'thumbs' => array(), 'url' => CP_BOOTH_GAL . $ev . '/'); }
	}
	/* deal-adatok: cím, rendezvény dátuma, állapot, ügyfél neve és e-mail-címe (a levélíróhoz) */
	$ids = array_values(array_unique(array_filter(array_map(function ($x) { return (int) $x['deal']; }, $list))));
	$D = array();
	if ($ids && function_exists('cp_crm_t')) {
		global $wpdb; $dt = cp_crm_t('deals'); $ct = cp_crm_t('contacts'); $in = implode(',', array_map('intval', $ids));
		foreach ((array) $wpdb->get_results("SELECT d.id, d.title, d.event_d, d.status, c.name cname, c.first_name cfirst, c.email cemail FROM $dt d LEFT JOIN $ct c ON c.id = d.contact_id WHERE d.id IN ($in)", ARRAY_A) as $r) { $D[(int) $r['id']] = $r; }
	}
	foreach ($list as &$x) {
		$d = $D[(int) $x['deal']] ?? null;
		$x['dtitle'] = $d ? (string) $d['title'] : '';
		$x['date'] = $d && !empty($d['event_d']) ? substr((string) $d['event_d'], 0, 10) : (string) ($x['evdate'] ?? '');
		$x['dstatus'] = $d ? (string) $d['status'] : '';
		$x['cname'] = $d ? (string) ($d['cname'] ?: '') : ''; $x['cfirst'] = $d ? (string) ($d['cfirst'] ?: '') : ''; $x['cemail'] = $d ? (string) ($d['cemail'] ?: '') : '';
	}
	unset($x);
	wp_send_json_success(array('list' => $list, 'keep_days' => (int) ($g['keep_days'] ?? 60), 'at' => time()));
}

/* ---------- WP admin: gépek kezelése */
add_action('admin_menu', function () { add_options_page('Crazy Booth gépek', 'Crazy Booth gépek', 'manage_options', 'cp-booth', 'cp_booth_admin'); });
function cp_booth_admin() {
	if (!current_user_can('manage_options')) { return; }
	$devs = cp_booth_devs(); $newkey = ''; $note = '';
	/* v2.9.401: a kulcs titkosítva is tárolódik (visszanézhető); a régi gépeknél csak a lenyomat van meg – ott „Új kulcs” kell */
	$enc = function ($k) { return function_exists('cp_st_enc') ? cp_st_enc($k) : ''; };
	if (!empty($_POST['cp_booth_nonce']) && wp_verify_nonce($_POST['cp_booth_nonce'], 'cp_booth')) {
		if (!empty($_POST['add']) && trim((string) $_POST['name']) !== '') {
			$newkey = cp_booth_newkey();
			$id = 'd' . time() . wp_rand(10, 99);
			$devs[$id] = array('name' => sanitize_text_field(wp_unslash($_POST['name'])), 'h' => hash('sha256', $newkey), 'enc' => $enc($newkey), 'at' => time(), 'seen' => 0, 'off' => 0);
		}
		/* 2026-12-03: gép átnevezése (a kulcs marad; a panel minden nézete a következő jelentkezéstől az új nevet mutatja) */
		$rn = sanitize_key(wp_unslash($_POST['rename'] ?? '')); $rnn = mb_substr(trim(sanitize_text_field(wp_unslash((string) ($_POST['rnname'] ?? '')))), 0, 60);
		if ($rn !== '' && $rn !== 'panel' && isset($devs[$rn]) && $rnn !== '' && $rnn !== $devs[$rn]['name']) { $note = '„' . $devs[$rn]['name'] . '” új neve: „' . $rnn . '”.'; $devs[$rn]['name'] = $rnn; if (function_exists('cp_audit_add')) { cp_audit_add('rendszer', 'booth_rename', 'Szelfigép átnevezve', '', $note); } }
		$tg = sanitize_key(wp_unslash($_POST['toggle'] ?? '')); if ($tg !== '' && isset($devs[$tg])) { $devs[$tg]['off'] = empty($devs[$tg]['off']) ? 1 : 0; }
		$rk = sanitize_key(wp_unslash($_POST['rekey'] ?? ''));
		if ($rk !== '' && isset($devs[$rk]) && $rk !== 'panel') { $newkey = cp_booth_newkey(); $devs[$rk]['h'] = hash('sha256', $newkey); $devs[$rk]['enc'] = $enc($newkey); $note = 'Új kulcs készült „' . $devs[$rk]['name'] . '” géphez – a régi kulcs már nem működik, az újat írd be a gépen (F2 → Gépkulcs).'; }
		$dl = sanitize_key(wp_unslash($_POST['del'] ?? ''));
		if ($dl !== '' && isset($devs[$dl]) && $dl !== 'panel') { $note = '„' . $devs[$dl]['name'] . '” törölve – a kulcsa már nem működik.'; unset($devs[$dl]); delete_transient('cp_bb_' . $dl); if (function_exists('cp_audit_add')) { cp_audit_add('rendszer', 'booth_del', 'Szelfigép törölve', '', $note); } }
		update_option('cp_booth_devices', $devs, false);
	}
	echo '<div class="notice notice-info"><p>A gépkulcsok mostantól a panelben is kezelhetők: Crazy panel → Szelfigépek → Gépkulcsok.</p></div>';
	echo '<div class="wrap"><h1>Crazy Booth gépek</h1><p>Minden szelfigép saját kulcsot kap. A kulcsot a gép Beállításaiban (F2) kell megadni. A kulcs a „Megjelenítés” gombbal bármikor visszanézhető (a 2026.11.27. előtt készült kulcsok nem – ott „Új kulcs” kell, és az újat be kell írni a gépen).</p>';
	if ($note !== '') { echo '<div class="notice notice-warning"><p>' . esc_html($note) . '</p></div>'; }
	if ($newkey !== '') { echo '<div class="notice notice-success"><p><b>A kulcs:</b> <code style="font-size:15px;user-select:all">' . esc_html($newkey) . '</code></p></div>'; }
	echo '<form method="post"><input type="hidden" name="rnname" value=""><button type="submit" name="add" value="1" tabindex="-1" aria-hidden="true" style="position:absolute;left:-9999px"></button>'; wp_nonce_field('cp_booth', 'cp_booth_nonce');
	echo '<table class="widefat striped" style="max-width:1100px"><thead><tr><th>Gép</th><th>Létrehozva</th><th>Utoljára jelentkezett</th><th>Állapot</th><th>Gépkulcs</th><th></th></tr></thead><tbody>';
	foreach ($devs as $id => $d) {
		if ($id === 'panel') { echo '<tr><td>Panel (belső – a galéria kezeléséhez)</td><td>' . esc_html(wp_date('Y.m.d. H:i', (int) $d['at'])) . '</td><td>' . ($d['seen'] ? esc_html(wp_date('Y.m.d. H:i', (int) $d['seen'])) : '–') . '</td><td>aktív</td><td>–</td><td></td></tr>'; continue; }
		$k = !empty($d['enc']) && function_exists('cp_st_dec') ? (string) cp_st_dec($d['enc']) : '';
		$kc = $k !== '' ? '<button type="button" class="button" onclick="var c=this.nextElementSibling;c.hidden=!c.hidden;this.textContent=c.hidden?\'Megjelenítés\':\'Elrejtés\'">Megjelenítés</button><code hidden style="user-select:all;margin-left:6px">' . esc_html($k) . '</code>' : '<span style="color:#787c82">nem visszanézhető</span>';
		echo '<tr><td>' . esc_html($d['name']) . '</td><td>' . esc_html(wp_date('Y.m.d. H:i', (int) $d['at'])) . '</td><td>' . ($d['seen'] ? esc_html(wp_date('Y.m.d. H:i', (int) $d['seen'])) : '–') . '</td><td>' . (empty($d['off']) ? 'aktív' : '<b>letiltva</b>') . '</td><td>' . $kc . '</td><td style="white-space:nowrap">' .
			'<button class="button" name="rename" value="' . esc_attr($id) . '" data-n="' . esc_attr($d['name']) . '" onclick="var n=prompt(\'A gép új neve:\',this.dataset.n);if(!n||!n.trim()||n.trim()===this.dataset.n)return false;this.form.rnname.value=n.trim();return true">Átnevezés</button> ' .
			'<button class="button" name="toggle" value="' . esc_attr($id) . '">' . (empty($d['off']) ? 'Letiltás' : 'Engedélyezés') . '</button> ' .
			'<button class="button" name="rekey" value="' . esc_attr($id) . '" onclick="return confirm(\'Új kulcsot készítesz ehhez a géphez? A régi kulcs azonnal megszűnik, a gépen az újat kell beírni.\')">Új kulcs</button> ' .
			'<button class="button button-link-delete" name="del" value="' . esc_attr($id) . '" onclick="return confirm(\'Biztosan törlöd ezt a gépet? A kulcsa azonnal megszűnik. (A képei a galériában megmaradnak.)\')">Törlés</button></td></tr>';
	}
	if (!$devs) { echo '<tr><td colspan="6">Még nincs gép.</td></tr>'; }
	echo '</tbody></table><p><input name="name" placeholder="pl. Szelfigép 1 (Mac)" class="regular-text"> <button class="button button-primary" name="add" value="1">Új gép + kulcs</button></p></form>';
	cp_booth_admin_ai();
	if (function_exists('cp_blog_admin')) { cp_blog_admin(); }
	echo '</div>';
}
/* v2.9.287: AI-kredit a panel Eszközök csoportjában – egyenleg (OpenRouter), havi felhasználás, feltöltés linkje */
add_action('wp_ajax_nopriv_cp_ai_credit', 'cp_booth_ajax_ai_credit'); add_action('wp_ajax_cp_ai_credit', 'cp_booth_ajax_ai_credit');
/* v2.9.305: a figyelő (monitor.php) állapota az AI-kredit oldalon */
function cp_booth_mon_out() { $s = get_option('cp_mon_state', array()); if (!is_array($s)) { $s = array(); } return array('srv_ok' => empty($s['srv_down']) && (int) ($s['srv_fail'] ?? 0) === 0 ? 1 : 0, 'srv_at' => (int) ($s['srv_at'] ?? 0), 'srv_down' => (int) ($s['srv_down'] ?? 0), 'srv_err' => (string) ($s['srv_err'] ?? ''), 'thr' => (float) get_option('cp_mon_ai_thr', 10)); }
function cp_booth_ajax_ai_credit() {
	cp_crm_ajax_guard(array('aikredit'));
	$st = cp_booth_gal_req('GET', '/ai-setup' . (!empty($_POST['fresh']) ? '?fresh=1' : ''));
	if (is_wp_error($st)) { wp_send_json_success(array('down' => 1, 'err' => $st->get_error_message(), 'mon' => cp_booth_mon_out())); }
	wp_send_json_success(array('has_key' => !empty($st['has_key']), 'model' => (string) ($st['model'] ?? ''), 'month' => $st['month'] ?? null, 'credits' => $st['credits'] ?? null, 'admin' => function_exists('cp_panel_is_admin') && cp_panel_is_admin() ? admin_url('options-general.php?page=cp-booth') : '', 'mon' => cp_booth_mon_out(), 'watch' => $st['watch'] ?? null));
}
/* v2.9.251: AI-kép (OpenRouter) – a kulcs a tartalék szerveren, titkosítva tárolódik; itt csak beírni lehet, visszaolvasni nem */
function cp_booth_admin_ai() {
	$note = '';
	if (!empty($_POST['cp_ai_nonce']) && wp_verify_nonce($_POST['cp_ai_nonce'], 'cp_booth_ai')) {
		$body = array('model' => sanitize_text_field(wp_unslash((string) ($_POST['ai_model'] ?? ''))));
		$k = trim((string) wp_unslash($_POST['ai_key'] ?? '')); if ($k !== '') { $body['key'] = $k; }
		if (!empty($_POST['ai_clear'])) { $body['clear'] = 1; }
		$r = cp_booth_gal_req('POST', '/ai-setup', $body);
		$note = is_wp_error($r) ? '<div class="notice notice-error"><p>' . esc_html($r->get_error_message()) . '</p></div>' : '<div class="notice notice-success"><p>Mentve.' . (isset($body['key']) ? ' A kulcs ellenőrizve és eltárolva.' : '') . '</p></div>';
		if (function_exists('cp_audit_add')) { cp_audit_add('rendszer', 'booth_ai', 'AI-beállítás módosítva' . (isset($body['key']) ? ' (új kulcs)' : '') . (!empty($body['clear']) ? ' (kulcs törölve)' : ''), '', ''); }
	}
	$st = cp_booth_gal_req('GET', '/ai-setup');
	echo '<h2 style="margin-top:28px">AI-kép (karikatúra és társai)</h2>' . $note;
	if (is_wp_error($st)) { echo '<p>' . esc_html($st->get_error_message()) . '</p>'; return; }
	$names = array('google/gemini-nano-banana-2.1' => 'Google Nano Banana 2.1 (ajánlott, kb. 0,055 $ / kép)', 'google/gemini-3.1-flash-image' => 'Google Nano Banana 2 (kb. 0,10 $ / kép)', 'openai/gpt-image-2.6-flare' => 'OpenAI GPT-Image 2.6 Flare (kb. 0,05 $ / kép)');
	echo '<p>Állapot: <b>' . ($st['has_key'] ? 'kulcs beállítva' : 'nincs kulcs – az AI nem működik') . '</b> · ebben a hónapban: <b>' . (int) $st['month']['n'] . '</b> kép, kb. <b>' . esc_html(number_format((float) $st['month']['cost'], 2, ',', ' ')) . ' $</b>' . ((int) $st['month']['err'] ? ', ' . (int) $st['month']['err'] . ' sikertelen' : '') . '.</p>';
	echo '<p>Az AI rendezvényenként kapcsolható be a deal adatlapján: Szelfigép → „Beállítások a gépekre” → „AI-kép” mód + stílus és keret.</p>';
	echo '<form method="post">'; wp_nonce_field('cp_booth_ai', 'cp_ai_nonce');
	echo '<table class="form-table"><tr><th>OpenRouter API-kulcs</th><td><input type="password" name="ai_key" class="regular-text" autocomplete="new-password" placeholder="' . ($st['has_key'] ? 'beállítva – új kulcshoz írd be ide' : 'sk-or-v1-…') . '"><p class="description">Külön kulcsot használj ehhez (költési korláttal). A kulcs a tartalék szerveren titkosítva tárolódik; innen nem olvasható vissza.</p>' . ($st['has_key'] ? '<label><input type="checkbox" name="ai_clear" value="1"> Kulcs törlése (az AI leáll)</label>' : '') . '</td></tr>';
	echo '<tr><th>Modell</th><td><select name="ai_model">';
	foreach ((array) $st['models'] as $m) { echo '<option value="' . esc_attr($m) . '"' . selected($m, $st['model'], false) . '>' . esc_html($names[$m] ?? $m) . '</option>'; }
	echo '</select></td></tr></table><p><button class="button button-primary">AI-beállítás mentése</button></p></form>';
}

/* ---------- v2.9.244: vendégadatok a szelfigépről (név, e-mail, telefon, kérdőív) – CSAK a panelben, a dealhez kötve,
 * 60 nap után törlődnek; a Salesmate-be nem kerülnek. Ha a vendég kéri, a panel levélküldője elküldi neki a fotója linkjét. */
function cp_bg_t() { global $wpdb; return $wpdb->prefix . 'cp_booth_guest'; }
add_action('plugins_loaded', function () {
	if (get_option('cp_bg_db') === '1') { return; }
	global $wpdb; require_once ABSPATH . 'wp-admin/includes/upgrade.php';
	dbDelta('CREATE TABLE ' . cp_bg_t() . " (
  id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  deal bigint(20) unsigned NOT NULL DEFAULT 0,
  ev varchar(32) NOT NULL DEFAULT '',
  photo varchar(32) NOT NULL DEFAULT '',
  name varchar(120) NOT NULL DEFAULT '',
  email varchar(190) NOT NULL DEFAULT '',
  phone varchar(40) NOT NULL DEFAULT '',
  answers text NULL,
  consent tinyint(1) NOT NULL DEFAULT 0,
  mail varchar(20) NOT NULL DEFAULT '',
  device varchar(60) NOT NULL DEFAULT '',
  created_at datetime NOT NULL,
  PRIMARY KEY  (id),
  KEY deal (deal),
  KEY created_at (created_at)
) " . $wpdb->get_charset_collate() . ';');
	update_option('cp_bg_db', '1', false);
}, 30);
/* 60 napos törlés (naponta egyszer) */
add_action('init', function () {
	if (get_option('cp_bg_db') !== '1' || get_transient('cp_bg_purge')) { return; }
	set_transient('cp_bg_purge', 1, DAY_IN_SECONDS);
	global $wpdb; $wpdb->query($wpdb->prepare('DELETE FROM ' . cp_bg_t() . ' WHERE created_at < %s', gmdate('Y-m-d H:i:s', time() - 60 * DAY_IN_SECONDS)));
});
function cp_bg_mail($row, $title) {
	$url = 'https://galeria.eventcrazy.hu/galeria/' . $row['ev'] . '/' . $row['photo'];
	$gal = 'https://galeria.eventcrazy.hu/galeria/' . $row['ev'] . '/';
	$hi = $row['name'] !== '' ? 'Kedves ' . esc_html($row['name']) . '!' : 'Szia!';
	$t = $title !== '' ? esc_html($title) : 'a rendezvényen';
	$body = '<p>' . $hi . '</p><p>Itt a fotód, ami ' . ($title !== '' ? 'a(z) <b>' . $t . '</b> rendezvényen' : 'a rendezvényen') . ' készült a szelfigépünkkel:</p>' .
		'<p style="margin:22px 0"><a href="' . esc_url($url) . '" style="background:#E8894A;color:#141C33;text-decoration:none;padding:12px 22px;border-radius:999px;font-weight:bold">A fotóm megnyitása és letöltése</a></p>' .
		'<p>A rendezvény többi fotója: <a href="' . esc_url($gal) . '">' . esc_html(preg_replace('#^https?://#', '', $gal)) . '</a></p>' .
		'<p style="color:#666;font-size:13px">A képeket 60 napig őrizzük, utána automatikusan töröljük – addig töltsd le, amit szeretnél megtartani. Ezt a levelet azért kaptad, mert a szelfigépen megadtad az e-mail-címedet.</p>';
	$doc = '<!doctype html><html><head><meta charset="utf-8"></head><body style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#1A1F2B">' . $body . '<p style="color:#999;font-size:12px">EventCrazy · eventcrazy.hu</p></body></html>';
	try {
		$m = cp_send_mailer();
		$m->addAddress($row['email'], $row['name']);
		$m->Subject = 'A fotód' . ($title !== '' ? ' – ' . $title : '') . ' 📸';
		$m->isHTML(true); $m->Body = $doc;
		$m->AltBody = ($row['name'] !== '' ? 'Kedves ' . $row['name'] . "!\n\n" : '') . "Itt a fotód: " . $url . "\nA rendezvény többi fotója: " . $gal . "\n\nA képeket 60 napig őrizzük.\nEventCrazy";
		$m->XMailer = 'Crazy panel';
		$m->send();
		return 'sent';
	} catch (\Throwable $ex) { return 'err'; }
}
add_action('rest_api_init', function () {
	register_rest_route('crazy/v1', '/booth/guest', array('methods' => 'POST', 'permission_callback' => function () { return (bool) cp_booth_auth(); }, 'callback' => function (WP_REST_Request $r) {
		global $wpdb;
		if (get_option('cp_bg_db') !== '1') { return new WP_REST_Response(array('ok' => false, 'message' => 'A vendégtábla még nem jött létre.'), 503); }
		$dev = cp_booth_auth(); $deal = (int) $r->get_param('deal'); $ev = (string) $r->get_param('ev'); $ph = (string) $r->get_param('photo');
		if (!$deal || !preg_match('/^[a-z0-9]{6,32}$/', $ev) || $ev !== cp_booth_gal_tok($deal)) { return new WP_REST_Response(array('ok' => false, 'message' => 'Ismeretlen rendezvény.'), 400); }
		if ($ph !== '' && !preg_match('/^[a-z0-9]{6,32}$/', $ph)) { $ph = ''; }
		if (!$r->get_param('consent')) { return new WP_REST_Response(array('ok' => false, 'message' => 'Hozzájárulás nélkül nem tárolunk adatot.'), 400); }
		$email = sanitize_email((string) $r->get_param('email')); if ($email !== '' && !is_email($email)) { $email = ''; }
		$row = array('deal' => $deal, 'ev' => $ev, 'photo' => $ph, 'name' => mb_substr(sanitize_text_field((string) $r->get_param('name')), 0, 120), 'email' => mb_substr($email, 0, 190), 'phone' => mb_substr(preg_replace('/[^0-9+ ()\/-]/', '', (string) $r->get_param('phone')), 0, 40), 'consent' => 1, 'mail' => '', 'device' => mb_substr((string) $dev['name'], 0, 60), 'created_at' => current_time('mysql', true));
		$ans = $r->get_param('answers'); $clean = array();
		if (is_array($ans)) { foreach (array_slice($ans, 0, 6, true) as $q => $a) { $clean[mb_substr(sanitize_text_field((string) $q), 0, 120)] = mb_substr(sanitize_text_field((string) $a), 0, 300); } }
		$row['answers'] = $clean ? wp_json_encode($clean, JSON_UNESCAPED_UNICODE) : '';
		if ($row['name'] === '' && $row['email'] === '' && $row['phone'] === '' && !$clean) { return array('ok' => true, 'skipped' => true); }
		/* ugyanaz a vendég + kép újraküldése (a gép offline sora) ne duplikáljon és ne küldjön kétszer */
		$dup = $wpdb->get_row($wpdb->prepare('SELECT id, mail FROM ' . cp_bg_t() . ' WHERE ev = %s AND photo = %s AND email = %s AND name = %s', $ev, $ph, $row['email'], $row['name']), ARRAY_A);
		if ($dup) { return array('ok' => true, 'id' => (int) $dup['id'], 'mail' => $dup['mail'], 'dup' => true); }
		$wpdb->insert(cp_bg_t(), $row); $id = (int) $wpdb->insert_id;
		if ($r->get_param('send') && $row['email'] !== '' && $ph !== '' && function_exists('cp_send_mailer') && cp_send_ready()) {
			/* visszaélés ellen: gépenként óránként legfeljebb 300 levél */
			$ck = 'cp_bg_rate_' . md5($row['device']); $n = (int) get_transient($ck);
			if ($n < 300) { set_transient($ck, $n + 1, HOUR_IN_SECONDS); $row['mail'] = cp_bg_mail($row, mb_substr(sanitize_text_field((string) $r->get_param('title')), 0, 120)); }
			else { $row['mail'] = 'limit'; }
			$wpdb->update(cp_bg_t(), array('mail' => $row['mail']), array('id' => $id));
		}
		return array('ok' => true, 'id' => $id, 'mail' => $row['mail']);
	}));
});
/* a deal adatlapjára: a vendégadatok száma (a lista CSV-ben tölthető le) */
add_filter('cp_crm_deal_data', function ($x) {
	$id = isset($x['deal']['id']) ? (int) $x['deal']['id'] : 0;
	if ($id && get_option('cp_bg_db') === '1') { global $wpdb; $n = (int) $wpdb->get_var($wpdb->prepare('SELECT COUNT(*) FROM ' . cp_bg_t() . ' WHERE deal = %d', $id)); if ($n) { $x['guests'] = array('n' => $n, 'mailed' => (int) $wpdb->get_var($wpdb->prepare("SELECT COUNT(*) FROM " . cp_bg_t() . " WHERE deal = %d AND mail = 'sent'", $id))); } }
	return $x;
}, 23);
add_action('wp_ajax_nopriv_cp_booth_guests', 'cp_booth_ajax_guests'); add_action('wp_ajax_cp_booth_guests', 'cp_booth_ajax_guests');
function cp_booth_ajax_guests() {
	cp_crm_ajax_guard(array('deals'));
	global $wpdb; $deal = (int) ($_POST['deal'] ?? 0);
	$rows = $deal ? $wpdb->get_results($wpdb->prepare('SELECT name, email, phone, answers, mail, photo, created_at FROM ' . cp_bg_t() . ' WHERE deal = %d ORDER BY id', $deal), ARRAY_A) : array();
	$qs = array(); foreach ($rows as $x) { $a = json_decode((string) $x['answers'], true); if (is_array($a)) { foreach ($a as $q => $_) { $qs[$q] = 1; } } }
	$qs = array_keys($qs);
	$esc = function ($v) { $v = (string) $v; if ($v !== '' && strpos('=+-@', $v[0]) !== false) { $v = "'" . $v; } return '"' . str_replace('"', '""', $v) . '"'; };
	$out = array(implode(';', array_map($esc, array_merge(array('Időpont', 'Név', 'E-mail', 'Telefon'), $qs, array('Levél', 'Fotó')))));
	foreach ($rows as $x) {
		$a = json_decode((string) $x['answers'], true); $a = is_array($a) ? $a : array();
		$line = array(get_date_from_gmt($x['created_at'], 'Y.m.d. H:i'), $x['name'], $x['email'], $x['phone']);
		foreach ($qs as $q) { $line[] = $a[$q] ?? ''; }
		$line[] = $x['mail'] === 'sent' ? 'elküldve' : ($x['mail'] === 'err' ? 'hiba' : ($x['mail'] === 'limit' ? 'korlát' : '')); $line[] = $x['photo'];
		$out[] = implode(';', array_map($esc, $line));
	}
	if (function_exists('cp_audit_add')) { cp_audit_add('deal', 'booth_guests_csv', 'Vendégadatok letöltve (' . count($rows) . ' sor)', 'deal:' . $deal, ''); }
	wp_send_json_success(array('csv' => "\xEF\xBB\xBF" . implode("\r\n", $out), 'n' => count($rows)));
}

/* ---------- v2.9.246 (Crazy Booth 7. fázis): gépállapot (v7), távoli beállítások (v8), statisztika + ügyfélriport (v10), sorsolás (d4).
 * A gépek percenként jelentkeznek (állapot); a válaszban kapják a deal panelből mentett beállításait. Salesmate-be semmi nem megy. */
const CP_BOOTH_MODES = array('photo', 'glam', 'group', 'gif', 'boom', 'video', 'slow', 'spin', 'guestbook', 'ai', 'aidraw', 'aisticker', 'greenbox', 'aibg');
function cp_booth_beat_get($id) { $b = get_transient('cp_bb_' . $id); return is_array($b) ? $b : null; }
function cp_booth_dcfg_all() { $a = get_option('cp_booth_dcfg', array()); return is_array($a) ? $a : array(); }
function cp_booth_dcfg_get($deal) { $a = cp_booth_dcfg_all(); return isset($a[(string) (int) $deal]) && is_array($a[(string) (int) $deal]) ? $a[(string) (int) $deal] : null; }
/* a panelből a gépre küldhető beállítások (fehérlista + korlátok) */
function cp_booth_dcfg_clean($in) {
	$in = is_array($in) ? $in : array(); $o = array(); $ui = array(); $sc = array();
	$num = function ($v, $a, $b) { $v = (int) $v; return max($a, min($b, $v)); };
	if (isset($in['shots'])) { $o['shots'] = (int) $in['shots'] >= 3 ? 3 : 1; }
	foreach (array('countdown' => array(1, 10), 'copies' => array(1, 10), 'reviewSec' => array(5, 120)) as $k => $r) { if (isset($in[$k]) && $in[$k] !== '') { $o[$k] = $num($in[$k], $r[0], $r[1]); } }
	if (isset($in['autoPrint'])) { $o['autoPrint'] = (bool) $in['autoPrint']; }
	if (isset($in['modes']) && is_array($in['modes'])) { $m = array_values(array_intersect(CP_BOOTH_MODES, array_map('strval', $in['modes']))); if ($m) { $ui['modes'] = $m; } }
	foreach (array('cdNext' => array(1, 10), 'groupCd' => array(3, 15), 'videoSec' => array(3, 30), 'gbSec' => array(10, 90), 'limitPhoto' => array(0, 20), 'limitEvent' => array(0, 5000)) as $k => $r) { if (isset($in[$k]) && $in[$k] !== '') { $ui[$k] = $num($in[$k], $r[0], $r[1]); } }
	foreach (array('bestOf', 'retake', 'shareEmail', 'formBefore') as $k) { if (isset($in[$k])) { $ui[$k] = (bool) $in[$k]; } }
	if (isset($in['askName']) && in_array($in['askName'], array('off', 'opt', 'req'), true)) { $ui['askName'] = $in['askName']; }
	/* 12-17: AI matrica */
	if (isset($in['aiStkPaper']) && in_array($in['aiStkPaper'], array('4x7', '4x6'), true)) { $ui['aiStkPaper'] = $in['aiStkPaper']; }
	if (isset($in['aiStkN'])) { $ui['aiStkN'] = (string) $num($in['aiStkN'], 4, 12); }
	if (isset($in['aiStkTheme']) && (in_array($in['aiStkTheme'], array('karacsony', 'emoji', 'party', 'sport', 'elegans', 'sajat'), true) || isset(cp_booth_stk_lib()[(string) $in['aiStkTheme']]))) { $ui['aiStkTheme'] = (string) $in['aiStkTheme']; }
	if (isset($in['aiStkCustom'])) { $ui['aiStkCustom'] = mb_substr(sanitize_textarea_field((string) $in['aiStkCustom']), 0, 6000); }
	if (isset($in['aiStkName'])) { $ui['aiStkName'] = (bool) $in['aiStkName']; }
	if (isset($in['questions'])) { $ui['questions'] = mb_substr(implode("\n", array_slice(array_filter(array_map('trim', explode("\n", sanitize_textarea_field((string) $in['questions'])))), 0, 3)), 0, 300); }
	foreach (array('t1' => 60, 't2' => 80, 'brand' => 60) as $k => $n) { if (isset($in[$k])) { $sc[$k] = mb_substr(sanitize_text_field((string) $in[$k]), 0, $n); } }
	if (isset($in['color']) && preg_match('/^#[0-9a-fA-F]{6}$/', (string) $in['color'])) { $sc['color'] = (string) $in['color']; }
	/* v2.9.251: AI-kép – stílusok (előre megírt promptok + saját), kimenet, keret */
	if (isset($in['ai']) && is_array($in['ai'])) {
		$P = cp_booth_ai_presets(); $keys = array(); $st = array();
		foreach ((array) ($in['ai']['styles'] ?? array()) as $k) { $k = (string) $k; if (isset($P[$k]) && !in_array($k, $keys, true)) { $keys[] = $k; $st[] = array('k' => $k, 'label' => $P[$k][0], 'prompt' => $P[$k][1]); } }
		$cp = mb_substr(trim(sanitize_textarea_field((string) ($in['ai']['custom'] ?? ''))), 0, 1500);
		$cl = mb_substr(trim(sanitize_text_field((string) ($in['ai']['custom_label'] ?? ''))), 0, 40);
		if ($cp !== '') { $st[] = array('k' => 'sajat', 'label' => $cl !== '' ? $cl : 'Saját stílus', 'prompt' => $cp); }
		$ui['ai'] = array('styles' => array_slice($st, 0, 6), 'keys' => $keys, 'custom' => $cp, 'custom_label' => $cl, 'out' => (($in['ai']['out'] ?? '') === 'both') ? 'both' : 'ai', 'limit' => max(1, min(5000, (int) ($in['ai']['limit'] ?? 300))));
	}
	if ($ui) { $o['ui'] = $ui; } if ($sc) { $o['screen'] = $sc; }
	return $o;
}
/* AI-stílusok (angol prompt – a modellek így a legpontosabbak). Helyettesítők: {nev} vendég neve, {rendezveny} a rendezvény, {datum} dátum */
/* 2026-11-27: a felhasználó kérése – az AI-képeken soha ne legyen felirat (cím, név, dátum, logó) */
function cp_booth_ai_presets() {
	$keep = ' Keep every person recognizable. Show exactly the same people as in the photo – the same number of people, nobody added, duplicated or invented; do not add extra characters or figures. Leave out anyone who is only partly visible at the edge of the photo. Fill any extra space with background only.';
	return array(
		'karikatura' => array('Karikatúra', 'Convert this photo into a funny street-artist caricature with exaggerated faces: big heads and small bodies, humorous expressions and playful details. Coloured drawing that looks sketched by a street artist on canvas. Clean white or lightly textured paper background, no graffiti – classic caricature art seen in tourist spots and city streets.' . $keep . ' Do not add any text, letters, numbers, titles, names, dates, logos or watermarks anywhere in the image.'),
		'magazin' => array('Magazinborító', 'Turn this photo into a glossy fashion magazine cover with professional studio lighting, elegant retouching and a stylish layout.' . $keep . ' Do not add any text, letters, numbers, titles, names, dates, logos or watermarks anywhere in the image.'),
		'plakat' => array('Filmplakát', 'Turn this photo into a dramatic Hollywood blockbuster movie poster with cinematic lighting and an epic background.' . $keep . ' Do not add any text, letters, numbers, titles, names, dates, logos or watermarks anywhere in the image.'),
		'kartya' => array('Gyűjtőkártya', 'Turn this photo into a collectible fantasy trading card illustration with an ornate golden frame and a glowing magical background.' . $keep . ' Leave the name plate at the bottom empty.' . ' Do not add any text, letters, numbers, titles, names, dates, logos or watermarks anywhere in the image.'),
		'portre' => array('Céges portré', 'Create a professional corporate headshot from this photo: neutral light grey studio background, soft studio lighting, smart business attire and natural retouching. Keep the face and identity exactly the same and keep the same number of people.' . ' Do not add any text, letters, numbers, titles, names, dates, logos or watermarks anywhere in the image.'),
	);
}
/* általános kérés a galériához a panel kulcsával (pl. /ai-setup) */
function cp_booth_gal_req($method, $path, $body = null, $timeout = 20) {
	$args = array('method' => $method, 'timeout' => $timeout, 'headers' => array('X-Booth-Key' => cp_booth_panel_key()));
	if ($body !== null) { $args['body'] = $body; }
	$r = wp_remote_request('https://tartalek.eventcrazy.hu/wp-json/crazy-galeria/v1' . $path, $args);
	if (is_wp_error($r)) { return new WP_Error('gal', 'A galéria most nem érhető el.'); }
	$b = json_decode(wp_remote_retrieve_body($r), true);
	if (!is_array($b)) { return new WP_Error('gal', 'A galéria nem válaszolt (' . wp_remote_retrieve_response_code($r) . ').'); }
	if ((int) wp_remote_retrieve_response_code($r) !== 200) { return new WP_Error('gal', (string) ($b['message'] ?? ('Hiba (' . wp_remote_retrieve_response_code($r) . ')'))); }
	return $b;
}
add_action('rest_api_init', function () {
	register_rest_route('crazy/v1', '/booth/beat', array('methods' => 'POST', 'permission_callback' => function () { return (bool) cp_booth_auth(); }, 'callback' => function (WP_REST_Request $r) {
		$d = cp_booth_auth(); $j = $r->get_json_params(); $j = is_array($j) ? $j : array();
		$deal = (int) ($j['deal'] ?? 0); $paper = array();
		if (isset($j['paper']) && is_array($j['paper'])) { foreach (array_slice($j['paper'], 0, 4, true) as $k => $v) { $paper[mb_substr(sanitize_text_field((string) $k), 0, 60)] = $v === null ? null : max(0, (int) $v); } }
		$b = array('t' => time(), 'name' => (string) $d['name'], 'deal' => $deal, 'title' => mb_substr(sanitize_text_field((string) ($j['title'] ?? '')), 0, 120),
			'ver' => mb_substr(sanitize_text_field((string) ($j['ver'] ?? '')), 0, 40), 'scr' => mb_substr(sanitize_key((string) ($j['scr'] ?? '')), 0, 12),
			'paper' => $paper, 'queue' => max(0, (int) ($j['queue'] ?? 0)), 'guests' => max(0, (int) ($j['guests'] ?? 0)), 'prints' => max(0, (int) ($j['prints'] ?? 0)), 'lim' => isset($j['lim']) ? max(0, (int) $j['lim']) : null, /* 12-15: hátralévő rendezvénykeret (null = nincs keret) */
			'err' => mb_substr(sanitize_text_field((string) ($j['err'] ?? '')), 0, 160), 'err_at' => max(0, (int) ($j['err_at'] ?? 0)), 'cam' => array_key_exists('cam', $j) && $j['cam'] !== null ? (bool) $j['cam'] : null, 'net' => !empty($j['net']), 'station' => !empty($j['station']),
			/* 2026-11-28: a panel csempéjéhez – a rendezvény galéria-azonosítója és a gép Áttekintésének aktuális hibái */
			'ev' => preg_match('/^[a-z0-9]{6,32}$/', (string) ($j['ev'] ?? '')) ? (string) $j['ev'] : '',
			/* 0.20.9: a DNP DS620 saját papírszámlálója (l: maradt, i: tekercs, a: mikor olvasta) */
			'dnp' => isset($j['dnp']['l']) ? array('l' => max(0, (int) $j['dnp']['l']), 'i' => isset($j['dnp']['i']) ? max(0, (int) $j['dnp']['i']) : null, 'a' => max(0, (int) ($j['dnp']['a'] ?? 0))) : null,
			'disk' => max(0, min(100, (int) ($j['disk'] ?? 0))), 'sys' => is_array($j['sys'] ?? null) ? array('cpu' => isset($j['sys']['cpu']) ? max(0, min(100, (int) $j['sys']['cpu'])) : null, 'ram' => isset($j['sys']['ram']) ? max(0, min(100, (int) $j['sys']['ram'])) : null, 'temp' => isset($j['sys']['temp']) ? max(0, min(120, (int) $j['sys']['temp'])) : null, 'up' => max(0, (int) ($j['sys']['up'] ?? 0))) : null,
			'probs' => array_values(array_slice(array_filter(array_map(function ($x) { return mb_substr(sanitize_text_field((string) $x), 0, 180); }, is_array($j['probs'] ?? null) ? $j['probs'] : array())), 0, 8)),
			/* 12-11: a gép expozíció-állapota a panel csempéjéhez (pl. „ISO 500” vagy „webkamera +2/3”) */
			'xp' => mb_substr(sanitize_text_field((string) ($j['xp'] ?? '')), 0, 60));
		$prev = cp_booth_beat_get($d['id']);
		/* 12-13: óránkénti nyomatszám (a flottanézet grafikonjához) – az előző jelentéshez képesti növekmény, ugyanannál a dealnél */
		$pv = cp_booth_beat_get($d['id']);
		if ($pv && (int) ($pv['deal'] ?? 0) === $deal && $deal && $b['prints'] > (int) ($pv['prints'] ?? 0)) {
			$inc = min(200, $b['prints'] - (int) ($pv['prints'] ?? 0)); $ph = get_option('cp_booth_ph', array()); if (!is_array($ph)) { $ph = array(); }
			$dk = wp_date('Y-m-d'); $hk = (int) wp_date('G'); $ph[$dk]['h'][$hk] = (int) ($ph[$dk]['h'][$hk] ?? 0) + $inc; $ph[$dk]['d'][$d['id']] = (int) ($ph[$dk]['d'][$d['id']] ?? 0) + $inc;
			foreach (array_keys($ph) as $x) { if ($x < wp_date('Y-m-d', time() - 14 * DAY_IN_SECONDS)) { unset($ph[$x]); } }
			update_option('cp_booth_ph', $ph, false);
		}
		set_transient('cp_bb_' . $d['id'], $b, 3 * DAY_IN_SECONDS);
		if (function_exists('cp_blog_beat')) { cp_blog_beat($d['id'], $prev, $b); } /* v2.9.256: eseménynapló */
		/* a nyomatok száma dealenként és gépenként (a riporthoz: a legnagyobb jelentett érték marad meg) */
		if ($deal && $b['prints']) { $p = get_option('cp_booth_prints', array()); if (!is_array($p)) { $p = array(); } $k = (string) $deal; if ((int) ($p[$k][$d['id']] ?? 0) < $b['prints']) { $p[$k][$d['id']] = $b['prints']; update_option('cp_booth_prints', $p, false); if (function_exists('cp_el_auto_prints')) { cp_el_auto_prints($k, array_sum(array_map('intval', $p[$k])), (string) array_key_first((array) $b['paper'])); /* v2.9.437: a nyomtató neve is */ } } }
		if (function_exists('cp_bn_beat')) { cp_bn_beat($d, $b, $j); } /* v2.9.433: beragadt nyomtatás, papír */
		$c = $deal ? cp_booth_dcfg_get($deal) : null;
		/* 2026-11-27: az AI-stílusok listája a gépnek (a kezelő a gépen választ belőle rendezvényenként) – csak ha változott */
		$aip = array(); foreach (cp_booth_ai_presets() as $k => $x) { $aip[] = array('k' => $k, 'label' => $x[0], 'prompt' => $x[1]); }
		$aipv = substr(md5(wp_json_encode($aip)), 0, 12);
		$aipOut = ((string) ($j['aipv'] ?? '')) === $aipv ? null : array('v' => $aipv, 'list' => $aip);
		/* 12-17: AI matrica – a panelben mentett saját témák (csak ha változtak) */
		$stp = array_values(cp_booth_stk_lib()); $stpv = substr(md5(wp_json_encode($stp)), 0, 12); $stpOut = ((string) ($j['stpv'] ?? '')) === $stpv ? null : array('v' => $stpv, 'list' => $stp);
		/* 2026-11-28: távparancsok (csak a 0.20-as programnak – a régebbi nem tudná végrehajtani, ne vesszen el) */
		$cmds = function_exists('cp_bdg_cmd_take') && version_compare(cp_bdg_shell($b['ver']), '0.20.0', '>=') ? cp_bdg_cmd_take((string) $d['id']) : array();
		/* 12-13: vészjelzés a kezelőnek – a panelből; a gép jelzi, hogy megjelent (em_s) és hogy a kezelő nyugtázta (em_a) */
		$emOut = null;
		if (function_exists('cp_bdg_em_all')) {
			$ea = cp_bdg_em_all(); $em = $ea[$d['id']] ?? null;
			if ($em) { $ch = false; if (!empty($j['em_s']) && (string) $j['em_s'] === $em['id'] && empty($em['shown'])) { $em['shown'] = time(); $ch = true; } if (!empty($j['em_a']) && (string) $j['em_a'] === $em['id'] && empty($em['ack'])) { $em['ack'] = time(); $ch = true; } if ($ch) { $ea[$d['id']] = $em; update_option('cp_bdg_em', $ea, false); } if (empty($em['ack']) && empty($em['off'])) { $emOut = array('id' => $em['id'], 'txt' => $em['txt'], 'by' => $em['by']); } }
		}
		$xr = get_option('cp_booth_xref', null);
		/* 12-11: a panelben / portálon mentett sablon ideje – ha újabb a gépen szerkesztettnél, a gép átáll rá */
		$tat = 0; if ($deal) { $bt0 = function_exists('cp_booth_tpl_get') ? cp_booth_tpl_get($deal) : null; if ($bt0) { $tat = (int) $bt0['at']; foreach (($bt0['more'] ?? array()) as $x0) { $tat = max($tat, (int) ($x0['at'] ?? 0)); } } $p0 = function_exists('cp_portal_get_by_deal') ? cp_portal_get_by_deal($deal) : null; $a0 = $p0 ? cp_portal_answers($p0->id) : array(); if (!empty($a0['photo_template']['png'])) { $tat = max($tat, (int) ($a0['photo_template']['at'] ?? 0)); } }
		return $cmds + array('em' => $emOut, 'tat' => $tat, 'fast' => get_transient('cp_bdg_hot') ? 1 : 0, 'aip' => $aipOut, 'stp' => $stpOut, 'xref' => is_array($xr) ? array('y' => (int) $xr['y'], 'rg' => (float) $xr['rg'], 'bg' => (float) $xr['bg'], 'at' => (int) $xr['at']) : null, 'ok' => true, 'cfg' => $c ? $c['cfg'] : null, 'at' => $c ? (int) $c['at'] : 0, 'diag' => isset(cp_bdg_req_all()[(string) $d['id']]) ? 1 : 0, 'upd' => function_exists('cp_bdg_upd_beat') && cp_bdg_upd_beat((string) $d['id'], $b['ver'], mb_substr(sanitize_text_field((string) ($j['upd_res'] ?? '')), 0, 160)) ? 1 : 0); /* v2.9.402 */ /* v2.9.388: a panel kérte a naplót */
	}));
});
/* a deal statisztikája a galériából (5 percig tárolva) */
function cp_booth_stats($deal) {
	if (!cp_booth_gal_has($deal)) { return null; }
	$ev = cp_booth_gal_tok($deal); $ck = 'cp_booth_st_' . $ev; $s = get_transient($ck);
	if (is_array($s)) { return empty($s['err']) ? $s : null; }
	/* rövid időkorlát: a deal megnyitását nem tarthatja fel a galéria; hiba után 2 percig nem próbálkozunk */
	$g = cp_booth_gal_api('GET', $ev, null, 5);
	if (is_wp_error($g)) { set_transient($ck, array('err' => 1), 2 * MINUTE_IN_SECONDS); return null; }
	$s = array('photos' => 0, 'videos' => 0, 'guestbook' => 0, 'hidden' => 0, 'hours' => array(), 'devices' => array(), 'first' => '', 'last' => '');
	foreach ((array) ($g['photos'] ?? array()) as $x) {
		$k = (string) ($x['kind'] ?? 'photo'); if ($k === 'guestbook') { $s['guestbook']++; } elseif ($k === 'video') { $s['videos']++; } else { $s['photos']++; }
		if (!empty($x['hidden'])) { $s['hidden']++; }
		$loc = get_date_from_gmt((string) $x['created_at'], 'Y-m-d H:i'); $h = substr($loc, 11, 2) . ':00';
		$s['hours'][$h] = ($s['hours'][$h] ?? 0) + 1; $dv = (string) ($x['device'] ?? ''); if ($dv !== '') { $s['devices'][$dv] = ($s['devices'][$dv] ?? 0) + 1; }
		if ($s['first'] === '' || $loc < $s['first']) { $s['first'] = $loc; } if ($loc > $s['last']) { $s['last'] = $loc; }
	}
	ksort($s['hours']);
	$s['ai'] = isset($g['ai']) && is_array($g['ai']) ? $g['ai'] : null;
	set_transient($ck, $s, 5 * MINUTE_IN_SECONDS);
	return $s;
}
add_filter('cp_crm_deal_data', function ($x) {
	$id = isset($x['deal']['id']) ? (int) $x['deal']['id'] : 0; if (!$id) { return $x; }
	$m = array();
	foreach (cp_booth_devs() as $did => $dv) { if ($did === 'panel') { continue; } $b = cp_booth_beat_get($did); if ($b && (int) $b['deal'] === $id && time() - (int) $b['t'] < 12 * HOUR_IN_SECONDS) { $b['ago'] = time() - (int) $b['t']; $m[] = $b; } }
	$p = get_option('cp_booth_prints', array()); $prints = is_array($p) && isset($p[(string) $id]) ? array_sum(array_map('intval', $p[(string) $id])) : 0;
	$c = cp_booth_dcfg_get($id);
	$x['booth'] = array('machines' => $m, 'cfg' => $c ? $c['cfg'] : null, 'cfg_at' => $c ? (int) $c['at'] : 0, 'cfg_by' => $c ? (string) ($c['by'] ?? '') : '', 'prints' => $prints, 'stats' => cp_booth_stats($id), 'seen' => (function () use ($id) { $v = get_option('cp_booth_seen', array()); return is_array($v) && !empty($v[(string) $id]); })(),
		'show' => cp_booth_gal_has($id) ? cp_booth_gal_url($id) . '?vetites=1' : '', 'station' => cp_booth_gal_has($id) ? cp_booth_gal_url($id) . '?allomas=1' : '');
	return $x;
}, 24);
/* beállítások mentése a deal szelfigépeire (a gépek a következő jelentkezéskor, legfeljebb 1 percen belül átveszik) */
add_action('wp_ajax_nopriv_cp_booth_dcfg', 'cp_booth_ajax_dcfg'); add_action('wp_ajax_cp_booth_dcfg', 'cp_booth_ajax_dcfg');
/* 12-17: AI matrica – saját témák könyvtára (közös, minden dealnél választható): k => {k, label, prompt} */
function cp_booth_stk_lib() { $o = get_option('cp_booth_stk_lib', array()); return is_array($o) ? $o : array(); }
add_action('wp_ajax_nopriv_cp_booth_stk_lib', 'cp_booth_ajax_stk_lib'); add_action('wp_ajax_cp_booth_stk_lib', 'cp_booth_ajax_stk_lib');
function cp_booth_ajax_stk_lib() {
	cp_crm_ajax_guard(array('deals'));
	$L = cp_booth_stk_lib(); $k = sanitize_key(wp_unslash((string) ($_POST['k'] ?? '')));
	if (!empty($_POST['list'])) { wp_send_json_success(array('list' => array_values($L))); }
	if (!empty($_POST['del'])) { if (!isset($L[$k])) { cp_el_err('Nincs ilyen téma.'); } unset($L[$k]); update_option('cp_booth_stk_lib', $L, false); wp_send_json_success(array('list' => array_values($L))); }
	$label = trim(mb_substr(sanitize_text_field(wp_unslash((string) ($_POST['label'] ?? ''))), 0, 40)); $prompt = trim(mb_substr(sanitize_textarea_field(wp_unslash((string) ($_POST['prompt'] ?? ''))), 0, 6000));
	if ($prompt === '') { cp_el_err('Írd be a téma leírását.'); }
	if ($k === '' || !isset($L[$k])) { if ($label === '') { cp_el_err('Adj nevet a témának.'); } if (count($L) >= 40) { cp_el_err('Legfeljebb 40 saját téma lehet.'); } $k = 'c' . strtolower(wp_generate_password(8, false, false)); }
	$L[$k] = array('k' => $k, 'label' => $label !== '' ? $label : $L[$k]['label'], 'prompt' => $prompt, 'by' => function_exists('cp_panel_who') ? cp_panel_who() : '', 'at' => time());
	update_option('cp_booth_stk_lib', $L, false);
	wp_send_json_success(array('k' => $k, 'list' => array_values($L)));
}
function cp_booth_ajax_dcfg() {
	cp_crm_ajax_guard(array('deals'));
	$deal = (int) ($_POST['deal'] ?? 0); if (!$deal) { cp_el_err('Hiányzó deal.', 400); }
	$a = cp_booth_dcfg_all(); $k = (string) $deal;
	if (!empty($_POST['clear'])) { unset($a[$k]); update_option('cp_booth_dcfg', $a, false); if (cp_booth_gal_has($deal)) { cp_booth_gal_api('POST', cp_booth_gal_tok($deal), array('ai_on' => 0)); } wp_send_json_success(array('cfg' => null)); }
	$in = json_decode(wp_unslash((string) ($_POST['cfg'] ?? '')), true);
	$c = cp_booth_dcfg_clean($in);
	$cu = function_exists('cp_pu_current') ? cp_pu_current() : null; $who = is_array($cu) ? (string) ($cu['name'] ?? '') : '';
	$a[$k] = array('at' => time(), 'by' => $who, 'cfg' => $c); update_option('cp_booth_dcfg', $a, false);
	if (function_exists('cp_audit_add')) { cp_audit_add('deal', 'booth_cfg', 'Szelfigép-beállítások mentve', 'deal:' . $deal, ''); }
	/* v2.9.251: az AI be/ki és a keret a galérián (ott fizetünk) – a „AI-kép” mód és legalább egy stílus kell hozzá */
	$aion = ((in_array('ai', (array) ($c['ui']['modes'] ?? array()), true) || in_array('aidraw', (array) ($c['ui']['modes'] ?? array()), true)) && !empty($c['ui']['ai']['styles'])) || in_array('aisticker', (array) ($c['ui']['modes'] ?? array()), true); /* 12-17: az AI matrica is */ /* v2.9.331: az AI-rajz is */
	$warn = '';
	if ($aion || cp_booth_gal_has($deal)) { $g = cp_booth_gal_api('POST', cp_booth_gal_tok($deal), array('ai_on' => $aion ? 1 : 0, 'ai_limit' => (int) ($c['ui']['ai']['limit'] ?? 300))); if (is_wp_error($g)) { $warn = 'Az AI-beállítás a galérián most nem frissült: ' . $g->get_error_message(); } delete_transient('cp_booth_st_' . cp_booth_gal_tok($deal)); }
	wp_send_json_success(array('cfg' => $c, 'at' => $a[$k]['at'], 'warn' => $warn));
}
/* sorsolás a vendégek közül (akik adatot adtak meg); egy vendég egyszer nyerhet */
add_action('wp_ajax_nopriv_cp_booth_draw', 'cp_booth_ajax_draw'); add_action('wp_ajax_cp_booth_draw', 'cp_booth_ajax_draw');
function cp_booth_ajax_draw() {
	cp_crm_ajax_guard(array('deals'));
	global $wpdb; $deal = (int) ($_POST['deal'] ?? 0);
	if (!$deal || get_option('cp_bg_db') !== '1') { cp_el_err('Nincs vendégadat.', 404); }
	$dr = get_option('cp_booth_drawn', array()); if (!is_array($dr)) { $dr = array(); } $k = (string) $deal; $done = array_map('intval', (array) ($dr[$k] ?? array()));
	if (!empty($_POST['reset'])) { unset($dr[$k]); update_option('cp_booth_drawn', $dr, false); wp_send_json_success(array('reset' => true)); }
	$rows = $wpdb->get_results($wpdb->prepare('SELECT id, name, email FROM ' . cp_bg_t() . " WHERE deal = %d AND (name <> '' OR email <> '')", $deal), ARRAY_A);
	$seen = array(); $pool = array();
	foreach ($rows as $x) { $key = strtolower($x['email'] !== '' ? $x['email'] : $x['name']); if (isset($seen[$key])) { continue; } $seen[$key] = 1; if (!in_array((int) $x['id'], $done, true)) { $pool[] = $x; } }
	if (!$pool) { cp_el_err($rows ? 'Már mindenki nyert, akit lehetett.' : 'Még nincs vendég, aki megadta az adatait.', 404); }
	$w = $pool[random_int(0, count($pool) - 1)];
	$done[] = (int) $w['id']; $dr[$k] = $done; update_option('cp_booth_drawn', $dr, false);
	$em = $w['email']; if ($em !== '') { $p = explode('@', $em); $em = mb_substr($p[0], 0, 2) . str_repeat('•', max(1, min(6, mb_strlen($p[0]) - 2))) . '@' . ($p[1] ?? ''); }
	if (function_exists('cp_audit_add')) { cp_audit_add('deal', 'booth_draw', 'Sorsolás a szelfigép vendégei közül', 'deal:' . $deal, ''); }
	wp_send_json_success(array('name' => $w['name'], 'email' => $em, 'left' => count($pool) - 1, 'n' => count($seen), 'round' => count($done)));
}

/* 12-10: gépkulcsok a panelben (Szelfigépek nézet, csak admin) – a WP-admin „Crazy Booth gépek” táblájával azonos műveletek */
add_action('wp_ajax_nopriv_cp_bdg_keys', 'cp_booth_ajax_keys'); add_action('wp_ajax_cp_bdg_keys', 'cp_booth_ajax_keys');
function cp_booth_ajax_keys() {
	cp_el_auth();
	if (!function_exists('cp_panel_is_admin') || !cp_panel_is_admin()) { cp_el_err('A gépkulcsokat csak admin kezelheti.', 403); }
	$devs = cp_booth_devs(); $op = sanitize_key($_POST['op'] ?? 'list'); $id = sanitize_key(wp_unslash($_POST['id'] ?? ''));
	$enc = function ($k) { return function_exists('cp_st_enc') ? cp_st_enc($k) : ''; };
	$au = function ($t, $tx) use ($id) { if (function_exists('cp_audit_add')) { cp_audit_add('rendszer', 'booth_key', $t, 'booth:' . $id, $tx); } };
	$out = array('note' => '', 'key' => '');
	if ($op !== 'list' && $id !== '' && ($id === 'panel' || !isset($devs[$id]))) { cp_el_err('Ismeretlen gép.'); }
	if ($op === 'add') {
		$nm = mb_substr(trim(sanitize_text_field(wp_unslash((string) ($_POST['name'] ?? '')))), 0, 60); if ($nm === '') { cp_el_err('Add meg a gép nevét.'); }
		$k = cp_booth_newkey(); $nid = 'd' . time() . wp_rand(10, 99);
		$devs[$nid] = array('name' => $nm, 'h' => hash('sha256', $k), 'enc' => $enc($k), 'at' => time(), 'seen' => 0, 'off' => 0);
		$out['key'] = $k; $out['note'] = '„' . $nm . '” létrehozva – a kulcsot a gép Beállításaiban (F2) kell megadni.'; $id = $nid; $au('Új szelfigép: ' . $nm, '');
	} elseif ($op === 'rename') {
		$nm = mb_substr(trim(sanitize_text_field(wp_unslash((string) ($_POST['name'] ?? '')))), 0, 60); if ($nm === '') { cp_el_err('Add meg az új nevet.'); }
		$out['note'] = '„' . $devs[$id]['name'] . '” új neve: „' . $nm . '”.'; $au('Szelfigép átnevezve', $devs[$id]['name'] . ' → ' . $nm); $devs[$id]['name'] = $nm;
	} elseif ($op === 'toggle') {
		$devs[$id]['off'] = empty($devs[$id]['off']) ? 1 : 0; $out['note'] = '„' . $devs[$id]['name'] . '” ' . ($devs[$id]['off'] ? 'letiltva.' : 'engedélyezve.'); $au($devs[$id]['off'] ? 'Szelfigép letiltva' : 'Szelfigép engedélyezve', $devs[$id]['name']);
	} elseif ($op === 'rekey') {
		$k = cp_booth_newkey(); $devs[$id]['h'] = hash('sha256', $k); $devs[$id]['enc'] = $enc($k);
		$out['key'] = $k; $out['note'] = 'Új kulcs készült „' . $devs[$id]['name'] . '” géphez – a régi már nem működik.'; $au('Szelfigép új kulcs', $devs[$id]['name']);
	} elseif ($op === 'del') {
		$out['note'] = '„' . $devs[$id]['name'] . '” törölve – a kulcsa már nem működik.'; $au('Szelfigép törölve', $devs[$id]['name']); unset($devs[$id]); delete_transient('cp_bb_' . $id);
	} elseif ($op === 'show') {
		$k = !empty($devs[$id]['enc']) && function_exists('cp_st_dec') ? (string) cp_st_dec($devs[$id]['enc']) : '';
		if ($k === '') { cp_el_err('Ennek a gépnek a kulcsa nem nézhető vissza (2026.11.27. előtt készült) – készíts új kulcsot.'); }
		wp_send_json_success(array('key' => $k));
	}
	if ($op !== 'list') { update_option('cp_booth_devices', $devs, false); }
	$list = array();
	foreach ($devs as $did => $d) { if ($did === 'panel') { continue; } $list[] = array('id' => $did, 'name' => (string) $d['name'], 'at' => !empty($d['at']) ? wp_date('Y.m.d.', (int) $d['at']) : '', 'seen' => !empty($d['seen']) ? wp_date('Y.m.d. H:i', (int) $d['seen']) : '', 'off' => empty($d['off']) ? 0 : 1, 'enc' => empty($d['enc']) ? 0 : 1); }
	$out['list'] = $list;
	wp_send_json_success($out);
}

/* 12-11: központi expozíció-referencia (a felhasználó döntése: nem gépenként, hanem az admin határozza meg) – a gépek a jelentkezéskor kapják */
add_action('wp_ajax_nopriv_cp_bdg_xref', 'cp_booth_ajax_xref'); add_action('wp_ajax_cp_bdg_xref', 'cp_booth_ajax_xref');
function cp_booth_ajax_xref() {
	cp_el_auth();
	if (!function_exists('cp_panel_is_admin') || !cp_panel_is_admin()) { cp_el_err('A referenciát csak admin állíthatja be.', 403); }
	$op = sanitize_key($_POST['op'] ?? 'get');
	if ($op === 'del') { delete_option('cp_booth_xref'); if (function_exists('cp_audit_add')) { cp_audit_add('rendszer', 'booth_xref', 'Expozíció-referencia törölve', '', ''); } }
	if ($op === 'set') {
		$y = (int) ($_POST['y'] ?? 0); $rg = (float) ($_POST['rg'] ?? 0); $bg = (float) ($_POST['bg'] ?? 0);
		$th = (string) ($_POST['th'] ?? '');
		if ($y < 20 || $y > 235 || $rg < 0.3 || $rg > 3 || $bg < 0.3 || $bg > 3) { cp_el_err('A kép mért értékei nem értelmezhetők.'); }
		if ($th !== '' && (strlen($th) > 200000 || strpos($th, 'data:image/jpeg;base64,') !== 0)) { $th = ''; }
		update_option('cp_booth_xref', array('y' => $y, 'rg' => round($rg, 3), 'bg' => round($bg, 3), 'at' => time(), 'th' => $th, 'by' => function_exists('cp_panel_who') ? (string) cp_panel_who() : ''), false);
		if (function_exists('cp_audit_add')) { cp_audit_add('rendszer', 'booth_xref', 'Expozíció-referencia beállítva', '', 'fényesség ' . $y . ' · R/G ' . $rg . ' · B/G ' . $bg); }
	}
	$x = get_option('cp_booth_xref', null);
	wp_send_json_success(array('ref' => is_array($x) ? array('y' => (int) $x['y'], 'rg' => (float) $x['rg'], 'bg' => (float) $x['bg'], 'at' => wp_date('Y.m.d. H:i', (int) $x['at']), 'by' => (string) ($x['by'] ?? ''), 'th' => (string) ($x['th'] ?? '')) : null));
}
