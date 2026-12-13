<?php
/* v2.9.433 (2026-12-01): Szelfigép-értesítések – Beállítások → Szelfigép-értesítések.
   Típusonként: be/ki, kinek (kollégák), hova (csengő / telefon / személyes Pumble + közös Pumble-csatorna),
   csak rendezvény alatt; közös csendes órák (ilyenkor csak a csengő). A kolléga saját Értesítések-beállítása ezen felül érvényes. */
if (!defined('ABSPATH')) { exit; }

/* kulcs => (név, mikor jön, alapcímzett: 'akos+admin' | 'akos', csak rendezvény alatt alapból, alap Pumble-csatorna) */
function cp_bn_kinds() {
	return array(
		'booth_miss'  => array('Gép nem jelentkezett', 'A rendezvény kezdése előtt 30, majd 15 perccel még egyetlen gép sem jelentkezett.', 'akos+admin', 1, ''),
		'booth_down'  => array('Gép kiesett', 'Rendezvény közben a gép 3 perce nem jelentkezik.', 'akos+admin', 1, ''),
		'booth_cam'   => array('Nincs fényképezőgép', 'Rendezvény közben 2 perce nincs fényképezőgép a gépen.', 'akos+admin', 1, ''),
		'booth_ok'    => array('Gép újra rendben', 'A kiesés vagy a kamerahiba után a gép újra rendben van.', 'akos+admin', 1, ''),
		'booth_print' => array('Beragadt nyomtatás', 'Egy kép a nyomtató sorában ragadt, és az újraindítás sem segített (Crazy Booth 0.20.4-től).', 'akos', 1, ''),
		'booth_paper' => array('Fogy / elfogyott a papír', 'A nyomtatóban 30 lap alatt van, illetve elfogyott a papír (a gépen beállított számláló szerint).', 'akos', 1, ''),
		'booth_help'  => array('Segítséget kér a kezelő', 'A kezelő a Crazy Boothban a „Segítséget kérek” gombot nyomta meg – Chrome Távoli asztallal rá lehet csatlakozni a gépre (Crazy Booth felület 12-10-től).', 'akos+admin', 0, 'setup'),
		'booth_expo'  => array('Sötét / világos / elszínezett képek', 'A Crazy Booth expozíció-őre szerint egymás után 2 kép 25%-nál jobban eltér a referenciától (fényesség vagy szín) – óránként legfeljebb egyszer gépenként.', 'akos+admin', 0, 'setup'),
		'booth_disk'  => array('Megtelik a gép tárhelye', 'A gépen 90% fölött van a merevlemez telítettsége (Crazy Booth 0.20.7-től; gépenként naponta egyszer).', 'akos', 0, 'own'),
		'el_gm'       => array('Gépprobléma a kezelői adatlapon', 'A kezelő a rendezvény utáni adatlapon nem „Jó”-t jelölt a „Jól működött a gép?” kérdésnél (Foglalkozós / HIBA).', 'akos', 0, 'akos'),
		'el_sa'       => array('Elégedetlen / foglalkozós ügyfél', 'A kezelő az adatlapon az ügyfél elégedettségénél nem „Elégedett”-et jelölt (Foglalkozós / Elégedetlen).', 'akos', 0, 'akos'),
		'ai_low'      => array('Kevés az AI-kredit', 'Az AI-egyenleg 10 $ alá esett.', 'akos+admin', 0, ''),
	);
}
function cp_bn_def_to($who) {
	$out = array();
	if (function_exists('cp_pu_data')) { foreach ((array) cp_pu_data()['list'] as $uid => $u) { if (empty($u['a'])) { continue; } $ak = (bool) preg_match('/ákos/iu', (string) $u['n']); if ($ak || ($who === 'akos+admin' && ($u['r'] ?? '') === 'admin')) { $out[] = (int) $uid; } } }
	return $out;
}
function cp_bn_cfg() {
	$s = get_option('cp_bn', array()); if (!is_array($s)) { $s = array(); }
	$old = get_option('cp_booth_alert_to', null); /* a régi közös címzettlista (Crazy Booth gépek oldal) az alap, amíg itt nem mentenek */
	$k = array();
	foreach (cp_bn_kinds() as $key => $x) {
		$c = isset($s['k'][$key]) && is_array($s['k'][$key]) ? $s['k'][$key] : array();
		$k[$key] = array(
			'on' => isset($c['on']) ? (int) !empty($c['on']) : 1,
			'to' => isset($c['to']) && is_array($c['to']) ? array_values(array_map('intval', $c['to'])) : (is_array($old) && $x[2] === 'akos+admin' ? array_map('intval', $old) : cp_bn_def_to($x[2])),
			'b' => isset($c['b']) ? (int) !empty($c['b']) : 1, 'p' => isset($c['p']) ? (int) !empty($c['p']) : 1, 'u' => isset($c['u']) ? (int) !empty($c['u']) : 1,
			'chan' => isset($c['chan']) && in_array($c['chan'], array('', 'setup', 'notif', 'akos', 'own'), true) ? $c['chan'] : $x[4],
			'ev' => isset($c['ev']) ? (int) !empty($c['ev']) : (int) $x[3],
		);
	}
	$q = isset($s['quiet']) && is_array($s['quiet']) ? $s['quiet'] : array();
	return array('k' => $k, 'quiet' => array('on' => !empty($q['on']) ? 1 : 0, 'from' => preg_match('/^\d{2}:\d{2}$/', $q['from'] ?? '') ? $q['from'] : '23:00', 'to' => preg_match('/^\d{2}:\d{2}$/', $q['to'] ?? '') ? $q['to'] : '07:00'));
}
function cp_bn_quiet_now($cfg) {
	if (empty($cfg['quiet']['on'])) { return false; }
	$n = wp_date('H:i'); $f = $cfg['quiet']['from']; $t = $cfg['quiet']['to'];
	return $f <= $t ? ($n >= $f && $n < $t) : ($n >= $f || $n < $t);
}
/* éles rendezvény-e: a deal ma lefoglalt rendezvény (a próbagépek, teszt-rendezvények nem) */
/* 12-11: éjfél után reggel 6-ig az előző nap rendezvényei is élesek (a tegnapi éjféli riasztások elmaradtak) */
function cp_bn_live_deal($deal) {
	$deal = (int) $deal; if (!$deal || !function_exists('cp_blog_today')) { return false; }
	$days = array(wp_date('Y-m-d')); if ((int) wp_date('G') < 6) { $days[] = wp_date('Y-m-d', time() - DAY_IN_SECONDS); }
	foreach ($days as $dy) { foreach (cp_blog_today($dy) as $e) { if ((int) $e['deal'] === $deal) { return true; } } }
	return false;
}
/* küldés: $live = most rendezvény alatt van-e (a „csak rendezvény alatt” beállításhoz) */
/* $pum: csak a Pumble-üzenethez fűzött további linkek (markdown), pl. a kezelői adatlap */
function cp_bn_send($kind, $txt, $hash, $by = 'Crazy Booth', $live = true, $pum = '') {
	$cfg = cp_bn_cfg(); $c = $cfg['k'][$kind] ?? null;
	if (!$c || !$c['on'] || ($c['ev'] && !$live)) { return; }
	$quiet = cp_bn_quiet_now($cfg);
	$mask = array('b' => $c['b'], 'p' => $quiet ? 0 : $c['p'], 'u' => $quiet ? 0 : $c['u']);
	if (function_exists('cp_notify')) { foreach ($c['to'] as $uid) { cp_notify((int) $uid, $kind, $txt, $hash, $by, $mask); } }
	if ($c['chan'] !== '' && !$quiet) {
		$hook = '';
		if ($c['chan'] === 'setup' && function_exists('cp_el_opts')) { $hook = trim((string) cp_el_opts()['pumble_url']); }
		if ($c['chan'] === 'notif' && function_exists('cp_nt_hook_get')) { $hook = cp_nt_hook_get('notif_hook'); }
			if ($c['chan'] === 'akos') { $hook = trim((string) get_option('cp_bn_hook_akos', '')); }
			if ($c['chan'] === 'own') { $hook = trim((string) get_option('cp_bn_hook_' . $kind, '')); } /* 2026-12-03: típusonkénti saját webhook */ /* 2026-12-03: Ákos privát Pumble-webhookja (Beállítások → Szelfigép-értesítések) */
		if ($hook !== '' && preg_match('#^https://api\.pumble\.com/#', $hook)) {
			$url = function_exists('cp_pu_panel_url') && $hash !== '' ? "\n[" . (strpos($hash, 'deals:') === 0 ? 'Deal megnyitása a Crazy panelben' : (strpos($hash, 'kbfault:') === 0 ? 'Feladat a Géphibákhoz' : 'Megnyitás a Crazy panelben')) . '](' . cp_pu_panel_url() . '#' . $hash . ')' . (strpos($hash, 'kbfault:') === 0 ? ' – ha a hiba nem hárult el' : '') : '';
				$url .= $pum !== '' ? "\n" . $pum : '';
			wp_remote_post($hook, array('timeout' => 3, 'blocking' => false, 'headers' => array('Content-Type' => 'application/json'), 'body' => wp_json_encode(array('text' => '**' . cp_bn_kinds()[$kind][0] . '** – ' . $txt . $url))));
		}
	}
	if (function_exists('cp_audit_add')) { cp_audit_add('rendszer', $kind, 'Szelfigép-értesítés', '', mb_substr($txt, 0, 250)); }
}

/* a gép állapotjelentéséből: beragadt nyomtatás (pstuck), papír (30 alatt / 0) */
function cp_bn_beat($dev, $b, $j) {
	$name = (string) $dev['name']; $deal = (int) ($b['deal'] ?? 0); $hash = $deal ? 'deals:' . $deal : 'naplo';
	$what = mb_substr((string) ($b['title'] ?? ''), 0, 80);
	$ps = (int) ($j['pstuck'] ?? 0);
	if ($ps > 0) { $k = 'cp_bn_ps_' . md5($dev['id']); if ((int) get_transient($k) < $ps) { set_transient($k, $ps, 2 * DAY_IN_SECONDS); cp_bn_send('booth_print', '⚠ ' . $name . ': ' . max(1, (int) ($j['pstuck_n'] ?? 1)) . ' kép beragadt a nyomtatóban' . ($what !== '' ? ' – ' . $what : '') . '. Nézd meg a nyomtatót (papír, szalag), vagy nyomtassák újra a Galériából.', $hash, 'Crazy Booth', cp_bn_live_deal($deal)); } }
	/* 0.20.7: tárhely 90% fölött – gépenként naponta egyszer */
	$dk = $b['disk'] ?? ($j['disk'] ?? null);
	if (is_numeric($dk) && (int) $dk >= 90) { $k = 'cp_bn_dk_' . md5($dev['id'] . '|' . wp_date('Y-m-d')); if (!get_transient($k)) { set_transient($k, 1, DAY_IN_SECONDS); cp_bn_send('booth_disk', '⚠ ' . $name . ': ' . (int) $dk . '% tele a merevlemez – szabadíts fel helyet (Crazy Booth → Áttekintés → Régi képek törlése)', $hash, 'Crazy Booth', $deal ? cp_bn_live_deal($deal) : false); } }
	foreach ((array) ($b['paper'] ?? array()) as $pr => $left) {
		if ($left === null || !$deal) { continue; }
		$lvl = (int) $left <= 0 ? 0 : ((int) $left < 30 ? 30 : -1); if ($lvl < 0) { continue; }
		$k = 'cp_bn_pp_' . md5($dev['id'] . '|' . $pr . '|' . $deal . '|' . $lvl);
		if (get_transient($k)) { continue; }
		set_transient($k, 1, 2 * DAY_IN_SECONDS);
		cp_bn_send('booth_paper', ($lvl === 0 ? '⚠ ' . $name . ': elfogyott a papír' : $name . ': fogy a papír (' . (int) $left . ' lap)') . ' – ' . $pr . ($what !== '' ? ' · ' . $what : ''), $hash, 'Crazy Booth', cp_bn_live_deal($deal));
	}
}

/* a Beállítások oldal adatai és mentése */
function cp_bn_settings_out() {
	$users = array(); if (function_exists('cp_pu_data')) { foreach ((array) cp_pu_data()['list'] as $id => $u) { if (!empty($u['a'])) { $users[] = array('id' => (int) $id, 'n' => (string) $u['n']); } } }
	$kinds = array(); foreach (cp_bn_kinds() as $k => $x) { $kinds[] = array('k' => $k, 'l' => $x[0], 'd' => $x[1], 'own' => trim((string) get_option('cp_bn_hook_' . $k, '')) !== ''); }
	$hooks = array('setup' => function_exists('cp_el_opts') && trim((string) cp_el_opts()['pumble_url']) !== '', 'notif' => function_exists('cp_nt_hook_get') && cp_nt_hook_get('notif_hook') !== '', 'akos' => trim((string) get_option('cp_bn_hook_akos', '')) !== '');
	return array('users' => $users, 'kinds' => $kinds, 'cfg' => cp_bn_cfg(), 'hooks' => $hooks);
}
function cp_bn_settings_save($in) {
	$in = is_array($in) ? $in : array(); $uids = array(); foreach ((array) cp_pu_data()['list'] as $id => $u) { $uids[(int) $id] = 1; }
	$out = array('k' => array());
	foreach (cp_bn_kinds() as $k => $x) {
		$c = isset($in['k'][$k]) && is_array($in['k'][$k]) ? $in['k'][$k] : array();
		$out['k'][$k] = array('on' => (int) !empty($c['on']), 'to' => array_values(array_filter(array_map('intval', (array) ($c['to'] ?? array())), function ($u) use ($uids) { return isset($uids[$u]); })),
			'b' => (int) !empty($c['b']), 'p' => (int) !empty($c['p']), 'u' => (int) !empty($c['u']), 'chan' => in_array($c['chan'] ?? '', array('', 'setup', 'notif', 'akos', 'own'), true) ? (string) $c['chan'] : '', 'ev' => (int) !empty($c['ev']));
	}
	$q = isset($in['quiet']) && is_array($in['quiet']) ? $in['quiet'] : array();
	$out['quiet'] = array('on' => (int) !empty($q['on']), 'from' => preg_match('/^\d{2}:\d{2}$/', $q['from'] ?? '') ? $q['from'] : '23:00', 'to' => preg_match('/^\d{2}:\d{2}$/', $q['to'] ?? '') ? $q['to'] : '07:00');
	update_option('cp_bn', $out, false);
	/* Ákos privát webhookja: csak ha megadták (üres = marad, „-” = törlés) */
	$hk = trim((string) ($in['hook_akos'] ?? ''));
	foreach (cp_bn_kinds() as $k => $x) { $ho = trim((string) ($in['k'][$k]['hook'] ?? '')); if ($ho === '-') { delete_option('cp_bn_hook_' . $k); } elseif ($ho !== '' && preg_match('#^https://api\.pumble\.com/[\w/\-]+$#', $ho)) { update_option('cp_bn_hook_' . $k, $ho, false); } }
	if ($hk === '-') { delete_option('cp_bn_hook_akos'); } elseif ($hk !== '' && preg_match('#^https://api\.pumble\.com/[\w/\-]+$#', $hk)) { update_option('cp_bn_hook_akos', $hk, false); }
	if (function_exists('cp_audit_add')) { cp_audit_add('rendszer', 'bn', 'Szelfigép-értesítések mentve', '', ''); }
	return 'Szelfigép-értesítések mentve.';
}

/* 12-10: segítségkérés a gépről (Kezelő → Áttekintés → „Segítséget kérek”) – értesítés a beállított címzetteknek és a csatornára */
add_action('rest_api_init', function () {
	register_rest_route('crazy/v1', '/booth/help', array('methods' => 'POST', 'permission_callback' => '__return_true', 'callback' => function (WP_REST_Request $r) {
		$d = function_exists('cp_booth_auth') ? cp_booth_auth() : null;
		if (!$d) { return new WP_REST_Response(array('ok' => false, 'message' => 'A gépkulcs nem érvényes.'), 403); }
		$tk = 'cp_bhelp_' . md5((string) $d['id']);
		if (get_transient($tk)) { return array('ok' => true, 'note' => 'nemrég már jelzett'); }
		set_transient($tk, 1, 2 * MINUTE_IN_SECONDS);
		$j = json_decode((string) $r->get_body(), true); if (!is_array($j)) { $j = array(); }
		$note = mb_substr(trim(sanitize_text_field((string) ($j['note'] ?? ''))), 0, 300);
		$ev = is_array($j['event'] ?? null) ? mb_substr(sanitize_text_field((string) ($j['event']['title'] ?? '')), 0, 120) : '';
		$txt = '🆘 ' . $d['name'] . ': a kezelő segítséget kér' . ($ev !== '' ? ' – ' . $ev : '') . ($note !== '' ? ' · „' . $note . '”' : '') . ' · Chrome Távoli asztal: „' . $d['name'] . '”' . (($crd = mb_substr(sanitize_text_field((string) ($j['crd'] ?? '')), 0, 60)) !== '' ? ' (' . $crd . ')' : '') . ' → ' . cp_bn_crd_link((string) $d['id'], (string) ($j['hostId'] ?? ''));
		if (function_exists('cp_bn_send')) { $dl = is_array($j['event'] ?? null) ? (int) ($j['event']['deal'] ?? 0) : 0; if ($dl && function_exists('cp_booth_gal_url') && ($gal = (string) cp_booth_gal_url($dl)) !== '') { $txt .= ' · Galéria: ' . $gal; } cp_bn_send('booth_help', $txt, $dl ? 'deals:' . $dl : 'szelfigepek', 'Crazy Booth', true); }
		if (function_exists('cp_audit_add')) { cp_audit_add('rendszer', 'booth_help', 'Segítségkérés a gépről', 'booth:' . $d['id'], $note); }
		return array('ok' => true);
	}));
});

/* 12-10: közvetlen Chrome Távoli asztal link – a gép CRD-azonosítója (host_id, a géptől, 0.20.16-tól); gépenként megjegyezzük */
function cp_bn_crd_link($dev, $hid) {
	$m = get_option('cp_booth_crd', array()); if (!is_array($m)) { $m = array(); }
	$hid = strtolower(trim($hid));
	if (preg_match('/^[0-9a-f-]{20,64}$/', $hid)) { if (($m[$dev] ?? '') !== $hid) { $m[$dev] = $hid; update_option('cp_booth_crd', $m, false); } } else { $hid = (string) ($m[$dev] ?? ''); }
	return $hid !== '' ? 'https://remotedesktop.google.com/access/session/' . $hid : 'https://remotedesktop.google.com/access';
}

/* 12-11: expozíció- / fehéregyensúly-őr jelzése a gépről */
add_action('rest_api_init', function () {
	register_rest_route('crazy/v1', '/booth/expo', array('methods' => 'POST', 'permission_callback' => '__return_true', 'callback' => function (WP_REST_Request $r) {
		$d = function_exists('cp_booth_auth') ? cp_booth_auth() : null;
		if (!$d) { return new WP_REST_Response(array('ok' => false, 'message' => 'A gépkulcs nem érvényes.'), 403); }
		$j = json_decode((string) $r->get_body(), true); if (!is_array($j)) { $j = array(); }
		$kind = ($j['kind'] ?? '') === 'wb' ? 'wb' : 'expo';
		/* 12-11: régi UI-s gépek téves jelzései – színt nem jelzünk, sötétséget csak 60% fölött (mint az új UI) */
		if ($kind === 'wb' || (preg_match('/(\d+)%-kal/u', (string) ($j['txt'] ?? ''), $pm) && (int) $pm[1] < 60)) { return array('ok' => true, 'note' => 'szünetel'); }
		$tk = 'cp_bexpo_' . $kind . '_' . md5((string) $d['id']);
		if (get_transient($tk)) { return array('ok' => true, 'note' => 'nemrég már jelzett'); }
		set_transient($tk, 1, HOUR_IN_SECONDS);
		$txt = mb_substr(sanitize_text_field((string) ($j['txt'] ?? '')), 0, 300);
		$ev = is_array($j['event'] ?? null) ? mb_substr(sanitize_text_field((string) ($j['event']['title'] ?? '')), 0, 120) : '';
		$dl = is_array($j['event'] ?? null) ? (int) ($j['event']['deal'] ?? 0) : 0;
		$gal = $dl && function_exists('cp_booth_gal_url') ? (string) cp_booth_gal_url($dl) : '';
		$msg = '📷 ' . $d['name'] . ($ev !== '' ? ' – ' . $ev : '') . ': ' . $txt . (empty($j['auto']) ? ' (automatikus korrekció kikapcsolva)' : '') . ($gal !== '' ? ' · Galéria: ' . $gal : '') . ' · Távoli asztal: ' . cp_bn_crd_link((string) $d['id'], '');
		if (function_exists('cp_bn_send')) { cp_bn_send('booth_expo', $msg, $dl ? 'deals:' . $dl : 'szelfigepek', 'Crazy Booth', true); }
		if (function_exists('cp_audit_add')) { cp_audit_add('rendszer', 'booth_expo', 'Expozíció-őr: ' . $kind, 'booth:' . $d['id'], $txt); }
		return array('ok' => true);
	}));
});
