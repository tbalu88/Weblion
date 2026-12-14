<?php
/* =====================================================================
 * Slotok és beosztás (v2.9.115, 1. lépés) – a Kapacitás fül napjaira.
 * Slot = egy gép egy napra egy rendezvényhez (a Kapacitás ugyanígy számol: szelfigép / spinner; „both” = 2 slot).
 * Szabályok (a felhasználó döntése, 2026-11-10):
 *  – Budapesten kívül (vidék) mindig Kezelő kell (autóval, önállóan épít és bont); Budapesten Host/hostess is mehet.
 *  – Spinnerre csak Kezelő, aki a Kezelők fülön „Spinner” tudással rendelkezik; Sebestyén Ákos az elsődleges.
 *  – A gép-tudás a Kezelők fülről (Selfie, Tükör, Robot…) – akinek nincs meg, azt nem javasolja (kézzel meghívható).
 *  – Meghívni a szerződött / „Szerződés kiküldve” rendezvényre lehet; a karácsonyi időszakban (beállítható) már ajánlatkérés után is.
 * Folyamat: meghívva (iroda) → elfogadta / nem ér rá (telefonon rögzítve, később linkről) → véglegesítve (Ákos vagy admin).
 * v2.9.298 – NAPI ALAPÚ BEOSZTÁS (a felhasználó döntése, 2026-11-17): a kezelőket egy NAPRA hívjuk meg (sor: deal_id = 0, skey = '':
 *  meghívva / ráér / nem ér rá / nem kell), így kialakul a nap elérhető köre. Minden rendezvény gépenként 1 slotot igényel (+ fő léptető).
 *  A rendezvény közeledtével Ákos / admin a kör tagjait a slotokhoz rendeli (sor a deal + skey-jel, 'final', a megszokott levéllel).
 *  A régi, rendezvényre szóló, még nem véglegesített meghívások egyszer napi meghívássá alakulnak (cp_slot_pool_migrate).
 * ===================================================================== */
if (!defined('ABSPATH')) { exit; }

define('CP_SLOT_DB_VER', '2'); /* 2: sent_at, ans_at, inv_uid, fin_mail_at – meghívó levél és válaszlink (v2.9.117) */
function cp_slot_t() { global $wpdb; return $wpdb->prefix . 'crazy_slot_asg'; }
function cp_slot_db_ok() { return get_option('cp_slot_db_ver') === CP_SLOT_DB_VER; }

add_action('init', function () {
	if (cp_slot_db_ok() || wp_doing_ajax()) { return; }
	global $wpdb;
	require_once ABSPATH . 'wp-admin/includes/upgrade.php';
	dbDelta('CREATE TABLE ' . cp_slot_t() . " (
  id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  deal_id bigint(20) unsigned NOT NULL,
  day date NOT NULL,
  skey varchar(12) NOT NULL DEFAULT '',
  kz_id bigint(20) unsigned NOT NULL,
  status varchar(12) NOT NULL DEFAULT 'invited',
  note varchar(255) NOT NULL DEFAULT '',
  tok char(24) NOT NULL DEFAULT '',
  by_name varchar(100) NOT NULL DEFAULT '',
  inv_uid int(11) NOT NULL DEFAULT 0,
  sent_at datetime NULL,
  ans_at datetime NULL,
  fin_mail_at datetime NULL,
  created_at datetime NULL,
  updated_at datetime NULL,
  PRIMARY KEY  (id),
  KEY dayk (day),
  KEY kz (kz_id, day),
  KEY slot (deal_id, day, skey)
) " . $wpdb->get_charset_collate() . ';');
	update_option('cp_slot_db_ver', CP_SLOT_DB_VER, true);
});

/* v2.9.298: egyszeri átalakítás – a még nem véglegesített, rendezvényre szóló meghívások napi meghívássá válnak (deal_id = 0).
   Ha ugyanarra a napra ugyanannak az embernek több ilyen van, egy marad (a legerősebb állapottal: ráér > meghívva > nem ér rá).
   A korábban kiküldött naptárbejegyzés azonosítója megmarad (cp_slot_uidmap), így a frissítés / lemondás ugyanarra hat; a válaszlink is él. */
function cp_slot_pool_migrate() {
	if (get_option('cp_slot_pool_v1') || !cp_slot_db_ok()) { return; }
	if (!add_option('cp_slot_pool_lock', time(), '', 'no')) { return; }
	global $wpdb; $T = cp_slot_t(); $rank = array('accepted' => 3, 'invited' => 2, 'declined' => 1);
	$rows = (array) $wpdb->get_results("SELECT * FROM $T WHERE deal_id > 0 AND status IN ('invited','accepted','declined') ORDER BY day, kz_id, id", ARRAY_A);
	$n = 0; $merged = 0;
	foreach ($rows as $r) {
		$uid = cp_slot_ics_uid($r); $sent = cp_slot_ics_sent((int) $r['id']);
		$p = $wpdb->get_row($wpdb->prepare("SELECT * FROM $T WHERE deal_id = 0 AND day = %s AND kz_id = %d AND status <> 'dropped' LIMIT 1", $r['day'], (int) $r['kz_id']), ARRAY_A);
		if (!$p) {
			$wpdb->update($T, array('deal_id' => 0, 'skey' => ''), array('id' => (int) $r['id']));
			if ($sent) { cp_slot_uid_link((int) $r['id'], $uid); }
			$n++; continue;
		}
		/* már van napi sora: a legerősebb állapot marad, ez a sor megszűnik (a naptárbejegyzése, ha volt, átkerül) */
		$up = array(); if (($rank[$r['status']] ?? 0) > ($rank[$p['status']] ?? 0)) { $up['status'] = $r['status']; $up['ans_at'] = $r['ans_at']; $up['note'] = $r['note']; }
		if ($sent && !cp_slot_ics_sent((int) $p['id'])) { cp_slot_uid_link((int) $p['id'], $uid); cp_slot_ics_sent((int) $p['id'], true); }
		if ($up) { $wpdb->update($T, $up, array('id' => (int) $p['id'])); }
		cp_slot_ics_sent((int) $r['id'], false); $wpdb->delete($T, array('id' => (int) $r['id'])); $merged++;
	}
	update_option('cp_slot_pool_v1', array('at' => gmdate('Y-m-d H:i:s'), 'n' => $n, 'merged' => $merged), false);
	delete_option('cp_slot_pool_lock');
	if (function_exists('cp_audit_add') && ($n || $merged)) { cp_audit_add('rendszer', 'slot_pool_migrate', 'Beosztás: napi meghívásra átállás', '', $n . ' meghívás napira alakítva, ' . $merged . ' összevonva'); }
}
add_action('init', function () { if (cp_slot_db_ok() && !get_option('cp_slot_pool_v1')) { cp_slot_pool_migrate(); } }, 20);

/* v2.9.300: közvetlen rendezvény-meghívás elfogadásakor az ember a nap körébe is bekerül (ráér) – ugyanazzal a naptárbejegyzéssel */
function cp_slot_pool_join($aid) {
	global $wpdb; $T = cp_slot_t();
	$r = $wpdb->get_row($wpdb->prepare("SELECT * FROM $T WHERE id = %d", (int) $aid), ARRAY_A);
	if (!$r || (int) $r['deal_id'] === 0) { return; }
	$p = $wpdb->get_row($wpdb->prepare("SELECT * FROM $T WHERE deal_id = 0 AND day = %s AND kz_id = %d AND status <> 'dropped' LIMIT 1", $r['day'], (int) $r['kz_id']), ARRAY_A);
	$now = gmdate('Y-m-d H:i:s');
	if ($p) { if ($p['status'] !== 'accepted') { $wpdb->update($T, array('status' => 'accepted', 'updated_at' => $now), array('id' => (int) $p['id'])); } return; }
	$wpdb->insert($T, array('deal_id' => 0, 'day' => $r['day'], 'skey' => '', 'kz_id' => (int) $r['kz_id'], 'status' => 'accepted', 'tok' => substr(bin2hex(random_bytes(12)), 0, 24), 'note' => 'rendezvény-meghívásból', 'by_name' => (string) $r['by_name'], 'inv_uid' => (int) $r['inv_uid'], 'ans_at' => $r['ans_at'], 'created_at' => $now, 'updated_at' => $now));
	$pid = (int) $wpdb->insert_id;
	if ($pid && cp_slot_ics_sent((int) $r['id'])) { cp_slot_uid_link($pid, cp_slot_ics_uid($r)); cp_slot_ics_sent($pid, true); }
}

/* v2.9.349: a deal gépei slotokra bontva – gépenként egy slot. Kulcsok (a régiekkel azonosak az 1. gépnél):
   szelfigép: s1, s2, …; spinner: p1 (csak spinner) / p2 (szelfi + spinner), majd egyesével tovább. Visszatérés: [[skey, kind, n, of], …] */
/* v2.9.375: a nem gépes szolgáltatások saját slotja (a felhasználó döntése, 2026-11-26: gépes fotós szolgáltatások, hostos aktivitások,
   csak kiszállítást igénylők; a külső szakemberek – DJ, élőzene, fotós / videós, karikaturista, Crazy Beauty – nem): szolgáltatás => [kulcs, tudás, címke] */
function cp_slot_svc_map() {
	return array(
		'Selfie Tükör' => array('xtuk', 'tukor', 'Selfie Tükör'), 'SzelfiRobot' => array('xrob', 'robot', 'SzelfiRobot'), 'SelfieLight' => array('xsl', 'stand', 'SelfieLight'),
		'AI fotózás' => array('xaif', '', 'AI fotózás'), 'AI Karikatúra' => array('xaik', '', 'AI karikatúra'), 'Greenbox' => array('xgb', '', 'Greenbox'),
		'Hashtag Printing' => array('xhp', '', 'Hashtag Printing'), 'TattooPrinting' => array('xtp', '', 'Tattoo Printing'),
		'VR Élmény' => array('xvr', 'vr', 'VR élmény'), 'Mindflex' => array('xmf', '', 'Mindflex'), 'CrazyCatch' => array('xcc', 'catchit', 'CrazyCatch'), 'CrazyLight' => array('xcl', '', 'CrazyLight'),
		'Karaoke' => array('xkar', '', 'Karaoke'), 'LED Tánctér' => array('xled', '', 'LED tánctér'),
		'Csocsó / Foosball' => array('xcso', '', 'Csocsó'), 'XXL csocsó / XXL Foosball' => array('xxxl', '', 'XXL csocsó'), 'Ülőfoci / Seated Football' => array('xulo', '', 'Ülőfoci'),
	);
}
function cp_slot_svc_of($e) {
	$out = array(); $M = cp_slot_svc_map();
	foreach (array_map('trim', explode(',', (string) ($e['svcl'] ?? ''))) as $v) { if ($v !== '' && isset($M[$v])) { $out[$M[$v][0]] = $M[$v]; } }
	return array_values($out);
}
function cp_slot_units($e) {
	$kind = (string) ($e['kind'] ?? 'selfie'); $deal = (int) ($e['deal'] ?? $e['id']);
	if (isset($e['ns'])) { $ns = (int) $e['ns']; $np = (int) $e['np']; } elseif (function_exists('cp_dmach_n')) { list($ns, $np) = cp_dmach_n($deal, $kind); } else { $ns = in_array($kind, array('selfie', 'both'), true) ? 1 : 0; $np = in_array($kind, array('spin', 'both'), true) ? 1 : 0; }
	$sv = cp_slot_svc_of($e);
	/* csak szolgáltatás (pl. AI karikatúra, LED tánctér) – a szolgáltatáslistában nincs szelfigép / hibrid (a csomagmezőt az űrlap gyakran kitölti, az nem számít): nem nyit szelfigép-slotot (kivéve, ha kézzel beállították a gépszámot) */
	if ($sv && $kind === 'selfie' && !preg_match('/(^|,\s*)(szelfigép|hibrid)/iu', (string) ($e['svcl'] ?? ''))) {
		$ex = function_exists('cp_dmach_many') ? (cp_dmach_many(array($deal))[$deal] ?? array(null, null)) : array(null, null);
		if ($ex[0] === null) { $ns = 0; } /* az $e['ns'] mindig ki van töltve (alapérték is), ezért csak a kézi beállítás számít */
	}
	$u = array();
	for ($j = 1; $j <= $ns; $j++) { $u[] = array('s' . $j, 'selfie', $j, $ns); }
	$p0 = $kind === 'both' || ($ns > 0 && $kind !== 'spin') ? 2 : 1;
	for ($j = 1; $j <= $np; $j++) { $u[] = array('p' . ($p0 + $j - 1), 'spin', $j, $np); }
	foreach ($sv as $x) { $u[] = array($x[0], 'svc', 1, 1, $x[2], $x[1]); }
	return $u;
}
function cp_slot_states() { return array('invited' => 'Meghívva', 'accepted' => 'Ráér', 'declined' => 'Nem ér rá', 'final' => 'Véglegesítve', 'dropped' => 'Nem rá esett'); }
/* a karácsonyi időszak (ilyenkor már ajánlatkérés után is meghívható) – HH-NN tól-ig, beállítható */
function cp_slot_opts() { $o = get_option('cp_slot_opts', array()); return array_merge(array('xmas_from' => '11-15', 'xmas_to' => '12-31'), is_array($o) ? $o : array()); }
function cp_slot_xmas($day) { $o = cp_slot_opts(); $md = substr((string) $day, 5); return $md >= $o['xmas_from'] && $md <= $o['xmas_to']; }
/* véglegesíteni Ákos (a munkanapló gazdája) vagy admin tud */
function cp_slot_can_final() {
	if (function_exists('cp_panel_is_admin') && cp_panel_is_admin()) { return true; }
	$me = function_exists('cp_pu_current_id') ? (int) cp_pu_current_id() : 0;
	if ($me && function_exists('cp_wl_owners')) { foreach (cp_wl_owners() as $u) { if ((int) $u['id'] === $me) { return true; } } }
	return false;
}
/* Budapest-e a helyszín (irányítószám 1xxx, „Budapest”, „Bp”, „XI. ker.”) – üres helyszín: ismeretlen */
function cp_slot_bp($loc) {
	$l = trim((string) $loc);
	if ($l === '') { return null; }
	if (preg_match('/budapest|\bbp\.?(?=\W|$)|\b1\d{3}\b|\b[ivxl]{1,6}\.\s*ker|óbuda|újpest|kőbánya|csepel|zugló|budafok|rákospalota|pesterzsébet|kispest|angyalföld/iu', $l)) { return true; }
	/* vidék csak egyértelmű jelre: Budapesten kívüli irányítószám (2xxx–9xxx), vagy ismert település; különben ismeretlen */
	if (preg_match('/(^|[^\d])[2-9]\d{3}(?!\d)/u', $l)) { return false; }
	if (preg_match('/debrecen|szeged|győr|pécs|miskolc|kecskemét|székesfehérvár|szolnok|veszprém|eger\b|siófok|balaton|tata|gödöllő|budaörs|érd\b|szentendre|vác\b|szombathely|nyíregyháza|sopron|zalaegerszeg|kaposvár|tatabánya|esztergom|visegrád|dunakeszi|törökbálint|herceghalom|zsámbék|zsambék|velence|hévíz|keszthely|tihany/iu', $l)) { return false; }
	/* v2.9.264: ha a szövegből nem derül ki (pl. „Gárdony”), a Logisztika fül helykeresője dönt (gyorsítótárból; kérésenként legfeljebb 2 új keresés) */
	if (function_exists('cp_logi_geo') && function_exists('cp_logi_t')) {
		static $budget = 2;
		$g = cp_logi_geo($l, $budget);
		if (is_array($g)) { return $g[0] >= 47.34 && $g[0] <= 47.62 && $g[1] >= 18.92 && $g[1] <= 19.34; }
	}
	return null;
}
/* a gép tudás-kulcsa a szolgáltatás szövegéből (a Kezelők fül tudás-listájához) */
function cp_slot_skill($kind, $txt) {
	if ($kind === 'spin') { return 'spinner'; }
	$t = mb_strtolower((string) $txt);
	foreach (array('tukor' => 'tükör|tukor|mirror', 'robot' => 'robot', 'vr' => '\bvr\b', 'overhead' => 'overhead|felülnézet', 'vip' => '\bvip\b', 'catchit' => 'catch', 'stand' => 'stand') as $k => $re) {
		if (preg_match('/' . $re . '/iu', $t)) { return $k; }
	}
	return 'selfie';
}

/* v2.9.316: furgon kell-e a rendezvényre (a szolgáltatás alapján: spinner / VIP spinner, csocsó, selfie tükör, CatchIt, LED dance floor) */
function cp_slot_van($e) {
	$t = (string) ($e['title'] ?? '') . ' ' . (string) ($e['selfie'] ?? '') . ' ' . (string) ($e['spin'] ?? '') . ' ' . (string) ($e['svcl'] ?? '');
	foreach ((array) ($e['extra'] ?? array()) as $x) { $t .= ' ' . (is_array($x) ? (string) ($x[1] ?? '') : (string) $x); }
	return (bool) preg_match('/spinner|\b360\b|csocs|tükör|tukor|mirror|catch|\bled\b|dance\s*floor|táncparkett|tánctér/iu', $t);
}
/* egy nap slotjai a Kapacitás adataiból + a beosztások */
/* v2.9.264: létszám slotonként (hány ember kell) – alapból 1; kulcs: deal|nap|slot */
function cp_slot_cnt_all() { $c = get_option('cp_slot_cnt', array()); return is_array($c) ? $c : array(); }
function cp_slot_cnt($deal, $day, $skey) { $c = cp_slot_cnt_all(); return max(1, min(20, (int) ($c[$deal . '|' . $day . '|' . $skey] ?? 1))); }
function cp_slot_day($day) {
	global $wpdb;
	$evs = function_exists('cp_cap_month') ? (array) cp_cap_month(substr($day, 0, 7)) : array();
	$need_o = get_option('cp_slot_need', array()); if (!is_array($need_o)) { $need_o = array(); }
	$slots = array();
	foreach ($evs as $e) {
		if (($e['date'] ?? '') !== $day) { continue; }
		$deal = (int) ($e['deal'] ?? $e['id']);
		if ($deal <= 0) { continue; }
		$bp = cp_slot_bp($e['loc'] ?? '');
		$stage = (string) ($e['stage'] ?? '');
		$contract = ($e['state'] ?? '') === 'booked' || preg_match('/szerz/iu', $stage);
		/* 12-14: telepítő / bontó – dealenként bekapcsolható külön hely (Beosztás → ＋ Telepítő / ＋ Bontó) */
		$uu = cp_slot_units($e); $tbo = cp_slot_tb_all()[$deal . '|' . $day] ?? array();
		foreach (array('tel' => 'Telepítő', 'bon' => 'Bontó') as $tk => $tl) { if (!empty($tbo[$tk])) { $uu[] = array($tk, 'tb', 1, 1, $tl, ''); } }
		foreach ($uu as $un) {
			list($skey, $k, $mn, $mof) = $un;
			$need = $k === 'spin' || $bp === false ? 'kezelo' : 'host';
			$nk = $deal . '|' . $day . '|' . $skey;
			if (isset($need_o[$nk])) { $need = $need_o[$nk] === 'kezelo' ? 'kezelo' : 'host'; }
			$slots[] = array('deal' => $deal, 'skey' => $skey, 'kind' => $k, 'lbl' => (string) ($un[4] ?? ''), 'skill' => $k === 'svc' || $k === 'tb' ? (string) ($un[5] ?? '') : cp_slot_skill($k, $k === 'spin' ? ($e['spin'] ?? '') : ($e['selfie'] ?? '')),
				'need' => $need, 'need_set' => isset($need_o[$nk]) ? 1 : 0, 'cnt' => cp_slot_cnt($deal, $day, $skey), 'bp' => $bp === null ? -1 : ($bp ? 1 : 0),
				'title' => (string) ($e['title'] ?? ''), 'stage' => $stage, 'booked' => ($e['state'] ?? '') === 'booked' ? 1 : 0,
				'time' => (string) ($e['time'] ?? '') !== '' && is_array($e['win'] ?? null) && isset($e['win'][1]) ? (string) $e['time'] . '–' . sprintf('%02d:%02d', intdiv((int) $e['win'][1], 60) % 24, (int) $e['win'][1] % 60) : (string) ($e['time'] ?? ''), 'loc' => (string) ($e['loc'] ?? ''), 'svc' => (string) ($k === 'spin' ? ($e['spin'] ?? '') : ($e['selfie'] ?? '')),
				'can_inv' => ($contract || cp_slot_xmas($day)) ? 1 : 0, 'van' => cp_slot_van($e) ? 1 : 0, 'mn' => $mn, 'mof' => $mof, 'asg' => array());
		}
	}
	/* beosztások */
	$kz = array();
	if (function_exists('cp_kz_t')) { foreach ((array) $wpdb->get_results('SELECT id, name, kind, phone, email, has_car, car, skills, active' . (get_option('cp_kz_db_ver') === '3' ? ', avail' : '') . ' FROM ' . cp_kz_t(), ARRAY_A) as $r) { $kz[(int) $r['id']] = $r; } }
	$rows = cp_slot_db_ok() ? (array) $wpdb->get_results($wpdb->prepare('SELECT * FROM ' . cp_slot_t() . " WHERE day = %s ORDER BY id", $day), ARRAY_A) : array();
	$busy = array(); /* aznap kinek van már (nem elutasított) beosztása: kz_id => [slot-kulcsok] */
	$poolr = array(); $finby = array(); /* v2.9.298: napi kör (deal_id = 0) és ki hova van beosztva */
	foreach ($rows as $r) {
		if ((int) $r['deal_id'] === 0) { $poolr[] = $r; continue; }
		if ($r['status'] === 'final') { $finby[(int) $r['kz_id']][] = $r['deal_id'] . '|' . $r['skey']; }
		if (!in_array($r['status'], array('declined', 'dropped'), true)) { $busy[(int) $r['kz_id']][] = $r['deal_id'] . '|' . $r['skey']; }
		foreach ($slots as &$s) {
			if ((int) $r['deal_id'] === $s['deal'] && $r['skey'] === $s['skey']) {
				$k = $kz[(int) $r['kz_id']] ?? null;
				$s['asg'][] = array('id' => (int) $r['id'], 'kz' => (int) $r['kz_id'], 'n' => $k ? (string) $k['name'] : '#' . $r['kz_id'], 'ph' => $k ? (string) $k['phone'] : '', 'kind' => $k ? (string) $k['kind'] : '', 'st' => (string) $r['status'], 'note' => (string) $r['note'], 'em' => $k && is_email($k['email']) ? 1 : 0, 'sent' => $r['sent_at'] ? cp_crm_local((string) $r['sent_at']) : '', 'ans' => $r['ans_at'] ? cp_crm_local((string) $r['ans_at']) : '', 'fm' => $r['fin_mail_at'] ? 1 : 0, 'by' => (string) $r['by_name'], 'at' => function_exists('cp_crm_local') ? cp_crm_local((string) $r['updated_at']) : (string) $r['updated_at']);
			}
		}
		unset($s);
	}
	/* v2.9.308: a rendezvény csak „Szerződés kiküldve”-től felfelé igényel embert; a függő ajánlat slotja csak akkor marad, ha már van rá beosztás */
	$slots = array_values(array_filter($slots, function ($s) { if ($s['booked']) { return true; } foreach ($s['asg'] as $a) { if (!in_array($a['st'], array('declined', 'dropped'), true)) { return true; } } return false; }));
	/* v2.9.298: a nap köre – a napi meghívások + akit (régebben) közvetlenül egy rendezvényre osztottak be */
	$ttl = array(); foreach ($slots as $s0) { $ttl[$s0['deal'] . '|' . $s0['skey']] = ($s0['title'] !== '' ? $s0['title'] : 'Deal #' . $s0['deal']) . ($s0['kind'] === 'spin' ? ' (spinner)' : ($s0['lbl'] !== '' ? ' (' . $s0['lbl'] . ')' : '')); }
	$pool = array(); $inpool = array();
	foreach ($poolr as $r) {
		$kid = (int) $r['kz_id']; $k = $kz[$kid] ?? null; $inpool[$kid] = 1;
		$pool[] = array('id' => (int) $r['id'], 'kz' => $kid, 'n' => $k ? (string) $k['name'] : '#' . $kid, 'ph' => $k ? (string) $k['phone'] : '', 'kind' => $k ? (string) $k['kind'] : '', 'car' => $k ? (int) $k['has_car'] : 0,
			'sk' => $k && $k['skills'] !== '' ? explode(',', $k['skills']) : array(), 'st' => (string) $r['status'], 'note' => (string) $r['note'], 'em' => $k && is_email($k['email']) ? 1 : 0,
			'sent' => $r['sent_at'] ? cp_crm_local((string) $r['sent_at']) : '', 'ans' => $r['ans_at'] ? cp_crm_local((string) $r['ans_at']) : '',
			'asg' => array_values(array_map(function ($q) use ($ttl) { return $ttl[$q] ?? '?'; }, $finby[$kid] ?? array())));
	}
	foreach ($finby as $kid => $L) { if (isset($inpool[$kid])) { continue; } $k = $kz[$kid] ?? null;
		$pool[] = array('id' => 0, 'kz' => $kid, 'n' => $k ? (string) $k['name'] : '#' . $kid, 'ph' => $k ? (string) $k['phone'] : '', 'kind' => $k ? (string) $k['kind'] : '', 'car' => $k ? (int) $k['has_car'] : 0, 'sk' => $k && $k['skills'] !== '' ? explode(',', $k['skills']) : array(),
			'st' => 'accepted', 'note' => '', 'em' => $k && is_email($k['email']) ? 1 : 0, 'sent' => '', 'ans' => '', 'asg' => array_values(array_map(function ($q) use ($ttl) { return $ttl[$q] ?? '?'; }, $L)), 'direct' => 1); }
	$ord = array('accepted' => 0, 'invited' => 1, 'declined' => 2, 'dropped' => 3);
	usort($pool, function ($a, $b) use ($ord) { return ($ord[$a['st']] ?? 9) - ($ord[$b['st']] ?? 9) ?: strcmp($a['n'], $b['n']); });
	/* jelöltek: aktív Kezelő és Host/hostess; tudás, autó, aznapi foglaltság */
	$cands = array();
	foreach ($kz as $id => $k) {
		if (empty($k['active']) || !in_array($k['kind'], array('kezelo', 'host'), true)) { continue; }
		$cands[] = array('id' => $id, 'n' => (string) $k['name'], 'kind' => (string) $k['kind'], 'ph' => (string) $k['phone'], 'car' => (int) $k['has_car'], 'van' => ($k['car'] ?? '') === 'teher' ? 1 : 0, 'sk' => $k['skills'] === '' ? array() : explode(',', $k['skills']), 'busy' => $busy[$id] ?? array(), 'na' => function_exists('cp_kz_avail_na') && isset($k['avail']) ? cp_kz_avail_na(cp_kz_avail_get($k), $day) : ''); /* v2.9.151: elérhetőség */
	}
	/* sorrend: Kezelők elöl, Ákos legelöl (spinner-elsőbbség), majd név */
	usort($cands, function ($a, $b) { $pa = preg_match('/ákos/iu', $a['n']) ? 0 : 1; $pb = preg_match('/ákos/iu', $b['n']) ? 0 : 1; return ($a['kind'] === 'kezelo' ? 0 : 1) - ($b['kind'] === 'kezelo' ? 0 : 1) ?: $pa - $pb ?: strcmp($a['n'], $b['n']); });
	/* 12-10: a szolgáltatás-sorhoz választott gép(ek) (Beosztás → Gép) */
	$dv_o = get_option('cp_slot_dev', array()); if (!is_array($dv_o)) { $dv_o = array(); }
	foreach ($slots as $si => $sx) { $slots[$si]['dev'] = array_values((array) ($dv_o[$sx['deal'] . '|' . $day . '|' . $sx['skey']] ?? array())); }
	return array('day' => $day, 'slots' => $slots, 'cands' => $cands, 'pool' => $pool, 'devs' => cp_slot_dev_list(), 'xmas' => cp_slot_xmas($day) ? 1 : 0, 'can_final' => cp_slot_can_final() ? 1 : 0, 'states' => cp_slot_states(), 'skills' => function_exists('cp_kz_skills') ? cp_kz_skills() : array());
}

/* havi összesítő a naptár celláihoz: nap => [slot, véglegesített, meghívott (még nem végleges)] (2.9.115-ös forma)
   v2.9.116: + 'x' (részletes): k/h = Kezelő- / Host-igényű slot, u = ismeretlen helyszín, fk/fh = véglegesített, ik/ih = meghívás folyamatban,
   sp = szerződött (biztos) slotok, b = aznap már véglegesített emberek száma; a fejlécben az aktív kezelők és hostok száma */
function cp_slot_month($m, $full = false) {
	global $wpdb;
	$out = array(); $x = array();
	$need_o = get_option('cp_slot_need', array()); if (!is_array($need_o)) { $need_o = array(); }
	$slotNeed = array(); $pend = array();
	foreach ((array) (function_exists('cp_cap_month') ? cp_cap_month($m) : array()) as $e) {
		$d = (string) ($e['date'] ?? ''); if ($d === '') { continue; }
		if (!isset($out[$d])) { $out[$d] = array(0, 0, 0); $x[$d] = array('k' => 0, 'h' => 0, 'u' => 0, 'fk' => 0, 'fh' => 0, 'ik' => 0, 'ih' => 0, 'sp' => 0, 'b' => 0); }
		$deal = (int) ($e['deal'] ?? $e['id']);
		$bp = cp_slot_bp($e['loc'] ?? '');
		foreach (cp_slot_units($e) as $un) {
			list($skey, $k) = $un;
			$need = $k === 'spin' || $bp === false ? 'kezelo' : 'host';
			$nk = $deal . '|' . $d . '|' . $skey;
			if (isset($need_o[$nk])) { $need = $need_o[$nk] === 'kezelo' ? 'kezelo' : 'host'; }
			/* v2.9.308: létszámigény csak „Szerződés kiküldve”-től felfelé (booked); a függő ajánlat csak akkor számít, ha már van rá beosztás */
			if (($e['state'] ?? '') !== 'booked') { $pend[$nk] = array($d, $need); continue; }
			$out[$d][0]++;
			$x[$d][$need === 'kezelo' ? 'k' : 'h']++;
			if ($bp === null && !isset($need_o[$nk])) { $x[$d]['u']++; }
			if (($e['state'] ?? '') === 'booked') { $x[$d]['sp']++; }
			$slotNeed[$deal . '|' . $d . '|' . $skey] = $need;
		}
	}
	if (cp_slot_db_ok()) {
		foreach ((array) $wpdb->get_results($wpdb->prepare('SELECT day, deal_id, skey, SUM(status = %s) f, MAX(status IN (%s, %s)) i FROM ' . cp_slot_t() . ' WHERE day BETWEEN %s AND %s GROUP BY day, deal_id, skey', 'final', 'invited', 'accepted', $m . '-01', $m . '-31'), ARRAY_A) as $r) {
			if (!isset($out[$r['day']])) { continue; }
			$pk = $r['deal_id'] . '|' . $r['day'] . '|' . $r['skey'];
			if (isset($pend[$pk]) && ((int) $r['i'] || (int) $r['f'])) { $slotNeed[$pk] = $pend[$pk][1]; $out[$r['day']][0]++; $x[$r['day']][$pend[$pk][1] === 'kezelo' ? 'k' : 'h']++; unset($pend[$pk]); }
			$nd = $slotNeed[$pk] ?? null;
			if ($nd === null) { continue; }
			if ((int) $r['f'] >= cp_slot_cnt((int) $r['deal_id'], $r['day'], $r['skey'])) { $out[$r['day']][1]++; $x[$r['day']][$nd === 'kezelo' ? 'fk' : 'fh']++; }
			elseif ((int) $r['i'] || (int) $r['f']) { $out[$r['day']][2]++; $x[$r['day']][$nd === 'kezelo' ? 'ik' : 'ih']++; }
		}
		foreach ((array) $wpdb->get_results($wpdb->prepare('SELECT day, COUNT(DISTINCT kz_id) n FROM ' . cp_slot_t() . " WHERE status = 'final' AND day BETWEEN %s AND %s GROUP BY day", $m . '-01', $m . '-31'), ARRAY_A) as $r) { if (isset($x[$r['day']])) { $x[$r['day']]['b'] = (int) $r['n']; } }
		/* v2.9.298: a nap köre – ráér (pa) és válaszra vár (pi) */
		foreach ((array) $wpdb->get_results($wpdb->prepare('SELECT day, SUM(status = %s) a, SUM(status = %s) i FROM ' . cp_slot_t() . ' WHERE deal_id = 0 AND day BETWEEN %s AND %s GROUP BY day', 'accepted', 'invited', $m . '-01', $m . '-31'), ARRAY_A) as $r) {
			if (!isset($out[$r['day']])) { continue; } $out[$r['day']][3] = (int) $r['a']; $out[$r['day']][4] = (int) $r['i']; $x[$r['day']]['pa'] = (int) $r['a']; $x[$r['day']]['pi'] = (int) $r['i'];
		}
		/* v2.9.332: a napra már ráérő, de még rendezvényre nem véglegesített emberek (pfk = kezelő, pfh = host) – ők a hiányt csökkentik, csak be kell osztani őket */
		$KZ = function_exists('cp_kz_t') ? cp_kz_t() : ''; $T = cp_slot_t();
		if ($KZ !== '') {
			foreach ((array) $wpdb->get_results($wpdb->prepare("SELECT p.day, k.kind, COUNT(DISTINCT p.kz_id) n FROM $T p JOIN $KZ k ON k.id = p.kz_id WHERE p.deal_id = 0 AND p.status = 'accepted' AND p.day BETWEEN %s AND %s AND NOT EXISTS (SELECT 1 FROM $T f WHERE f.day = p.day AND f.kz_id = p.kz_id AND f.status = 'final') GROUP BY p.day, k.kind", $m . '-01', $m . '-31'), ARRAY_A) as $r) {
				if (!isset($x[$r['day']])) { continue; } $x[$r['day']][$r['kind'] === 'host' ? 'pfh' : 'pfk'] = ($x[$r['day']][$r['kind'] === 'host' ? 'pfh' : 'pfk'] ?? 0) + (int) $r['n'];
			}
		}
	}
	if (!$full) { return $out; }
	/* v2.9.371: a véglegesített (beosztott) emberek rendezvényenként – a heti rács csempéin látszik; csak a deal mostani gépsoraihoz tartozók */
	$who = array();
	if (cp_slot_db_ok() && function_exists('cp_kz_t')) {
		$valid = $slotNeed + $pend;
		foreach ((array) $wpdb->get_results($wpdb->prepare('SELECT p.day, p.deal_id, p.skey, k.name FROM ' . cp_slot_t() . ' p JOIN ' . cp_kz_t() . " k ON k.id = p.kz_id WHERE p.status = 'final' AND p.deal_id > 0 AND p.day BETWEEN %s AND %s ORDER BY p.skey, k.name", $m . '-01', $m . '-31'), ARRAY_A) as $r) {
			if (!isset($valid[$r['deal_id'] . '|' . $r['day'] . '|' . $r['skey']])) { continue; }
			$wk = $r['deal_id'] . '|' . $r['day'];
			if (!isset($who[$wk])) { $who[$wk] = array(); }
			if (!in_array($r['name'], $who[$wk], true)) { $who[$wk][] = (string) $r['name']; }
		}
	}
	$tk = 0; $th = 0;
	if (function_exists('cp_kz_t')) { foreach ((array) $wpdb->get_results('SELECT kind, COUNT(*) n FROM ' . cp_kz_t() . " WHERE active = 1 AND kind IN ('kezelo','host') GROUP BY kind", ARRAY_A) as $r) { if ($r['kind'] === 'kezelo') { $tk = (int) $r['n']; } else { $th = (int) $r['n']; } } }
	return array('d' => $out, 'x' => $x, 'tk' => $tk, 'th' => $th, 'w' => (object) $who);
}

function cp_slot_auth() {
	cp_el_auth();
	cp_tab_need(array('naptar'));
	if (!cp_slot_db_ok()) { cp_el_err('A beosztás adatbázisa készül – töltsd újra az oldalt.', 503); }
}
add_action('wp_ajax_nopriv_cp_slot_day', 'cp_slot_ajax_day'); add_action('wp_ajax_cp_slot_day', 'cp_slot_ajax_day');
function cp_slot_ajax_day() {
	cp_slot_auth();
	$day = (string) ($_REQUEST['day'] ?? '');
	if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $day)) { cp_el_err('Hibás nap.'); }
	wp_send_json_success(cp_slot_day($day));
}
add_action('wp_ajax_nopriv_cp_slot_month', 'cp_slot_ajax_month'); add_action('wp_ajax_cp_slot_month', 'cp_slot_ajax_month');
function cp_slot_ajax_month() {
	cp_slot_auth();
	$m = (string) ($_REQUEST['m'] ?? '');
	if (!preg_match('/^\d{4}-\d{2}$/', $m)) { cp_el_err('Hibás hónap.'); }
	wp_send_json_success(array('m' => $m) + cp_slot_month($m, true));
}
/* műveletek: invite (több kezelő egyszerre), st (elfogadta / nem ér rá – telefonos rögzítés), final, del, need (Kezelő / Host felülírása) */
add_action('wp_ajax_nopriv_cp_slot_act', 'cp_slot_ajax_act'); add_action('wp_ajax_cp_slot_act', 'cp_slot_ajax_act');
function cp_slot_ajax_act() {
	cp_slot_auth();
	if ($_SERVER['REQUEST_METHOD'] !== 'POST') { cp_el_err('Hibás kérés.'); }
	global $wpdb;
	$T = cp_slot_t();
	$op = sanitize_key($_POST['op'] ?? '');
	$day = (string) ($_POST['day'] ?? '');
	if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $day)) { cp_el_err('Hibás nap.'); }
	$deal = (int) ($_POST['deal'] ?? 0); $skey = preg_replace('/[^a-z0-9]/', '', (string) ($_POST['skey'] ?? ''));
	$who = function_exists('cp_panel_who') ? mb_substr((string) cp_panel_who(), 0, 100) : '';
	$now = gmdate('Y-m-d H:i:s');
	$x = cp_slot_day($day);
	$slot = null; foreach ($x['slots'] as $s) { if ($s['deal'] === $deal && $s['skey'] === $skey) { $slot = $s; } }
	$log = '';
	if ($op === 'invite') {
		if (!$slot) { cp_el_err('Ez a slot már nincs meg (a deal változott) – frissítsd a napot.'); }
		/* v2.9.121: véglegesített slotra nem lehet újabb embert meghívni (előbb a véglegesítést kell visszavonni) */
		$nf0 = count(array_filter($slot['asg'], function ($a0) { return $a0['st'] === 'final'; }));
		if ($nf0 >= $slot['cnt']) { cp_el_err('Ez a slot már betelt (' . $nf0 . ' / ' . $slot['cnt'] . ' fő véglegesítve). Új embert a létszám növelése vagy egy véglegesítés visszavonása (×) után lehet meghívni.'); }
		if (!$slot['can_inv'] && empty($_POST['force'])) { cp_el_err('Erre a rendezvényre még nem lehet meghívni (nincs kiküldött szerződés, és nem karácsonyi időszak).'); }
		$ids = array_slice(array_unique(array_filter(array_map('intval', explode(',', (string) ($_POST['kz'] ?? ''))))), 0, 10);
		if (!$ids) { cp_el_err('Válassz legalább egy kezelőt.'); }
		$n = 0;
		foreach ($ids as $kid) {
			$ex = $wpdb->get_var($wpdb->prepare("SELECT id FROM $T WHERE deal_id = %d AND day = %s AND skey = %s AND kz_id = %d AND status NOT IN ('declined','dropped')", $deal, $day, $skey, $kid));
			if ($ex) { continue; }
			$wpdb->insert($T, array('deal_id' => $deal, 'day' => $day, 'skey' => $skey, 'kz_id' => $kid, 'status' => 'invited', 'tok' => substr(bin2hex(random_bytes(12)), 0, 24), 'by_name' => $who, 'inv_uid' => function_exists('cp_pu_current_id') ? (int) cp_pu_current_id() : 0, 'created_at' => $now, 'updated_at' => $now));
			$n++;
		}
		$log = $n . ' meghívás';
	} elseif ($op === 'st' || $op === 'final' || $op === 'del') {
		$id = (int) ($_POST['id'] ?? 0);
		$r = $wpdb->get_row($wpdb->prepare("SELECT * FROM $T WHERE id = %d", $id), ARRAY_A);
		if (!$r || $r['day'] !== $day) { cp_el_err('Nincs ilyen meghívás.', 404); }
		if ($op === 'del') {
			if ($r['status'] === 'final' && !cp_slot_can_final()) { cp_el_err('Véglegesített beosztást csak Ákos vagy admin vonhat vissza.', 403); }
			/* v2.9.298: a napi körből csak az vehető ki, akit aznap nem rendeltünk rendezvényhez */
			if ((int) $r['deal_id'] === 0 && $wpdb->get_var($wpdb->prepare("SELECT id FROM $T WHERE kz_id = %d AND day = %s AND deal_id > 0 AND status = 'final' LIMIT 1", (int) $r['kz_id'], $day))) { cp_el_err('Őt erre a napra már rendezvényhez rendelted – előbb vedd le onnan (×).'); }
			$pid = (int) $r['deal_id'] > 0 ? (int) $wpdb->get_var($wpdb->prepare("SELECT id FROM $T WHERE kz_id = %d AND day = %s AND deal_id = 0 AND status IN ('accepted','invited') LIMIT 1", (int) $r['kz_id'], $day)) : 0;
			$shared = cp_slot_uid_shared($id) || ($pid && (cp_slot_uid_map()[$pid] ?? '') === cp_slot_ics_uid($r)); /* v2.9.300: a nap köre a rendezvény-meghívás bejegyzését vette át */
			if ($pid && $shared) {
				/* a naptárbejegyzés közös a napi körrel: nem lemondás, hanem visszaáll „foglalt nap”-ra, és levél, hogy a beosztás módosult */
				cp_slot_mail($pid, 'back'); cp_slot_ics_sent($id, false);
			} else { cp_slot_ics_cancel($id); } /* v2.9.162: ha kapott naptárbejegyzést, lemondás */
			$wpdb->delete($T, array('id' => $id)); $log = (int) $r['deal_id'] > 0 ? 'levéve a rendezvényről' . ($pid ? ' (vissza a napi körbe)' : '') : 'kivéve a napi körből';
		} elseif ($op === 'final') {
			if (!cp_slot_can_final()) { cp_el_err('Véglegesíteni Ákos vagy admin tud.', 403); }
			$busy = $wpdb->get_var($wpdb->prepare("SELECT COUNT(*) FROM $T WHERE kz_id = %d AND day = %s AND status = 'final' AND id <> %d", (int) $r['kz_id'], $day, $id));
			if ($busy && empty($_POST['force'])) { wp_send_json_error(array('code' => 'busy', 'msg' => 'Ő erre a napra már be van osztva egy másik rendezvényre. Így is véglegesíted?')); }
			/* v2.9.121: egy slotra egy véglegesített ember – a korábbit leváltja (rákérdezés után) */
			/* v2.9.264: a létszámig több ember is véglegesíthető; csak betelt slotnál kérdez rá a leváltásra */
			$cnt = cp_slot_cnt((int) $r['deal_id'], $day, $r['skey']);
			$nfin = (int) $wpdb->get_var($wpdb->prepare("SELECT COUNT(*) FROM $T WHERE deal_id = %d AND day = %s AND skey = %s AND status = 'final' AND id <> %d", (int) $r['deal_id'], $day, $r['skey'], $id));
			$prev = $nfin >= $cnt ? $wpdb->get_var($wpdb->prepare("SELECT k.name FROM $T a LEFT JOIN " . cp_kz_t() . " k ON k.id = a.kz_id WHERE a.deal_id = %d AND a.day = %s AND a.skey = %s AND a.status = 'final' AND a.id <> %d ORDER BY a.updated_at DESC LIMIT 1", (int) $r['deal_id'], $day, $r['skey'], $id)) : null;
			if ($prev !== null && empty($_POST['force'])) { wp_send_json_error(array('code' => 'busy', 'msg' => 'Ez a slot már betelt (' . $nfin . ' / ' . $cnt . ' fő). Leváltod ' . ($prev ?: 'a legutóbb véglegesítettet') . '? (Ha több ember kell, előbb növeld a létszámot.)')); }
			if ($prev !== null) { $pids = $wpdb->get_col($wpdb->prepare("SELECT id FROM $T WHERE deal_id = %d AND day = %s AND skey = %s AND status = 'final' AND id <> %d ORDER BY updated_at DESC LIMIT %d", (int) $r['deal_id'], $day, $r['skey'], $id, $nfin - $cnt + 1)); if ($pids) { $wpdb->query("UPDATE $T SET status = 'dropped', updated_at = '" . esc_sql($now) . "' WHERE id IN (" . implode(',', array_map('intval', $pids)) . ')'); foreach ($pids as $pid) { cp_slot_ics_cancel((int) $pid); } } }
			$wpdb->update($T, array('status' => 'final', 'by_name' => $who, 'updated_at' => $now), array('id' => $id));
			/* v2.9.117: megerősítő levél a kezelőnek (ha van e-mail-címe) */
			$fm = cp_slot_mail((int) $id, 'final');
			if ($fm === true) { $wpdb->update($T, array('fin_mail_at' => $now), array('id' => $id)); }
			/* a slot többi jelöltje: „nem rá esett” – v2.9.264: csak ha a létszám betelt (v2.9.162: akinek ment naptárbejegyzés, az lemondást kap) */
			$full = (int) $wpdb->get_var($wpdb->prepare("SELECT COUNT(*) FROM $T WHERE deal_id = %d AND day = %s AND skey = %s AND status = 'final'", (int) $r['deal_id'], $day, $r['skey'])) >= $cnt;
			$oids = !$full ? array() : $wpdb->get_col($wpdb->prepare("SELECT id FROM $T WHERE deal_id = %d AND day = %s AND skey = %s AND id <> %d AND status IN ('invited','accepted')", (int) $r['deal_id'], $day, $r['skey'], $id));
			if ($full) { $wpdb->query($wpdb->prepare("UPDATE $T SET status = 'dropped', updated_at = %s WHERE deal_id = %d AND day = %s AND skey = %s AND id <> %d AND status IN ('invited','accepted')", $now, (int) $r['deal_id'], $day, $r['skey'], $id)); }
			foreach ($oids as $oid) { cp_slot_ics_cancel((int) $oid); }
			$log = 'véglegesítve' . ($cnt > 1 ? ' (' . min($cnt, $nfin + 1) . ' / ' . $cnt . ' fő)' : '');
		} else {
			$st = sanitize_key($_POST['st'] ?? '');
			if (!in_array($st, array('invited', 'accepted', 'declined'), true)) { cp_el_err('Hibás állapot.'); }
			if ($r['status'] === 'final' && !cp_slot_can_final()) { cp_el_err('Véglegesített beosztást csak Ákos vagy admin módosíthat.', 403); }
			if ((int) $r['deal_id'] === 0 && $st !== 'accepted' && $wpdb->get_var($wpdb->prepare("SELECT id FROM $T WHERE kz_id = %d AND day = %s AND deal_id > 0 AND status = 'final' LIMIT 1", (int) $r['kz_id'], $day))) { cp_el_err('Őt erre a napra már rendezvényhez rendelted – előbb vedd le onnan (×).'); }
			$note = mb_substr(sanitize_text_field(wp_unslash($_POST['note'] ?? '')), 0, 255);
			$wpdb->update($T, array('status' => $st, 'note' => $note !== '' ? $note : $r['note'], 'by_name' => $who, 'updated_at' => $now), array('id' => $id));
			$log = cp_slot_states()[$st];
			/* v2.9.162: „Ráér” → naptárbejegyzés a kezelőnek; ha visszavonják, lemondás */
			if ($st === 'accepted' && $r['status'] !== 'accepted') { $cm = cp_slot_mail($id, 'accepted'); if ($cm === true) { $log .= ' (naptárbejegyzés elküldve)'; } if ((int) $r['deal_id'] > 0) { cp_slot_pool_join($id); } }
			elseif ($st !== 'accepted' && in_array($r['status'], array('accepted', 'final'), true)) { cp_slot_ics_cancel($id); }
		}
		$deal = (int) $r['deal_id'];
	} elseif ($op === 'dinv') {
		/* v2.9.298: napi meghívás – a nap körébe (deal_id = 0) */
		$ids = array_slice(array_unique(array_filter(array_map('intval', explode(',', (string) ($_POST['kz'] ?? ''))))), 0, 30);
		if (!$ids) { cp_el_err('Válassz legalább egy embert.'); }
		$n = 0;
		foreach ($ids as $kid) {
			if ($wpdb->get_var($wpdb->prepare("SELECT id FROM $T WHERE deal_id = 0 AND day = %s AND kz_id = %d AND status <> 'dropped'", $day, $kid))) { continue; }
			$wpdb->insert($T, array('deal_id' => 0, 'day' => $day, 'skey' => '', 'kz_id' => $kid, 'status' => 'invited', 'tok' => substr(bin2hex(random_bytes(12)), 0, 24), 'by_name' => $who, 'inv_uid' => function_exists('cp_pu_current_id') ? (int) cp_pu_current_id() : 0, 'created_at' => $now, 'updated_at' => $now));
			$n++;
		}
		$log = $n . ' napi meghívás';
	} elseif ($op === 'assign') {
		/* v2.9.298: a nap körének egy tagja egy rendezvény slotjára (= véglegesítés, a megszokott levéllel és naptárbejegyzéssel) */
		if (!cp_slot_can_final()) { cp_el_err('Rendezvényhez rendelni Ákos vagy admin tud.', 403); }
		if (!$slot) { cp_el_err('Ez a slot már nincs meg (a deal változott) – frissítsd a napot.'); }
		$kid = (int) ($_POST['kz'] ?? 0); if ($kid <= 0) { cp_el_err('Válassz embert.'); }
		if ($wpdb->get_var($wpdb->prepare("SELECT id FROM $T WHERE deal_id = %d AND day = %s AND skey = %s AND kz_id = %d AND status = 'final'", $deal, $day, $skey, $kid))) { cp_el_err('Ő már ezen a rendezvényen van.'); }
		$nfin = count(array_filter($slot['asg'], function ($a0) { return $a0['st'] === 'final'; }));
		if ($nfin >= $slot['cnt']) { cp_el_err('Ez a slot már betelt (' . $nfin . ' / ' . $slot['cnt'] . ' fő). Ha több ember kell, növeld a létszámot (+), vagy vedd le valakit (×).'); }
		$other = $wpdb->get_var($wpdb->prepare("SELECT id FROM $T WHERE kz_id = %d AND day = %s AND deal_id > 0 AND status = 'final' LIMIT 1", $kid, $day));
		if ($other && empty($_POST['force'])) { wp_send_json_error(array('code' => 'busy', 'msg' => 'Ő erre a napra már egy másik rendezvényre is be van osztva. Így is hozzárendeled?')); }
		$pool = $wpdb->get_row($wpdb->prepare("SELECT * FROM $T WHERE deal_id = 0 AND day = %s AND kz_id = %d AND status <> 'dropped' ORDER BY id DESC LIMIT 1", $day, $kid), ARRAY_A);
		if ($pool && $pool['status'] === 'declined' && empty($_POST['force'])) { wp_send_json_error(array('code' => 'busy', 'msg' => 'Ő erre a napra azt jelezte, hogy nem ér rá. Így is hozzárendeled?')); }
		if (!$pool) { /* kézzel, a napi kör nélkül: bekerül a körbe is (ráér) */
			$wpdb->insert($T, array('deal_id' => 0, 'day' => $day, 'skey' => '', 'kz_id' => $kid, 'status' => 'accepted', 'tok' => substr(bin2hex(random_bytes(12)), 0, 24), 'by_name' => $who, 'note' => 'kézzel rendezvényhez rendelve', 'created_at' => $now, 'updated_at' => $now));
		} elseif ($pool['status'] !== 'accepted') { $wpdb->update($T, array('status' => 'accepted', 'by_name' => $who, 'updated_at' => $now), array('id' => (int) $pool['id'])); }
		$wpdb->insert($T, array('deal_id' => $deal, 'day' => $day, 'skey' => $skey, 'kz_id' => $kid, 'status' => 'final', 'tok' => substr(bin2hex(random_bytes(12)), 0, 24), 'by_name' => $who, 'inv_uid' => function_exists('cp_pu_current_id') ? (int) cp_pu_current_id() : 0, 'created_at' => $now, 'updated_at' => $now));
		$nid = (int) $wpdb->insert_id;
		/* a napi „foglalt nap” naptárbejegyzés frissül a rendezvény adataival (ugyanaz a bejegyzés, nem új) */
		if ($pool && cp_slot_ics_sent((int) $pool['id'])) { cp_slot_uid_link($nid, cp_slot_ics_uid($pool)); cp_slot_ics_sent((int) $pool['id'], false); }
		if (cp_slot_mail($nid, 'final') === true) { $wpdb->update($T, array('fin_mail_at' => $now), array('id' => $nid)); }
		$log = 'hozzárendelve' . ($slot['cnt'] > 1 ? ' (' . ($nfin + 1) . ' / ' . $slot['cnt'] . ' fő)' : '');
	} elseif ($op === 'droprest') {
		/* v2.9.298: értesítés azoknak, akik ráértek, de nem kaptak rendezvényt („aznap nem lesz rád szükség”) */
		if (!cp_slot_can_final()) { cp_el_err('Ezt Ákos vagy admin teheti meg.', 403); }
		$rows = (array) $wpdb->get_results($wpdb->prepare("SELECT p.id FROM $T p WHERE p.deal_id = 0 AND p.day = %s AND p.status = 'accepted' AND NOT EXISTS (SELECT 1 FROM $T f WHERE f.kz_id = p.kz_id AND f.day = p.day AND f.deal_id > 0 AND f.status = 'final')", $day), ARRAY_A);
		$ok = 0; $miss = 0;
		foreach ($rows as $q) {
			$res = cp_slot_mail((int) $q['id'], 'cancel');
			cp_slot_ics_sent((int) $q['id'], false);
			$wpdb->update($T, array('status' => 'dropped', 'by_name' => $who, 'updated_at' => $now), array('id' => (int) $q['id']));
			if ($res === true) { $ok++; } else { $miss++; }
		}
		$log = count($rows) . ' ember értesítve, hogy nem lesz rá szükség' . ($miss ? ' (' . $miss . ' levél nem ment el – nincs e-mail-cím)' : '');
		$x = cp_slot_day($day); $x['msg'] = ucfirst($log) . '.'; if (function_exists('cp_audit_add')) { cp_audit_add('rendszer', 'slot_droprest', 'Beosztás', '', $day . ' · ' . $log); } wp_send_json_success($x);
	} elseif ($op === 'cnt') {
		/* v2.9.264: létszám (hány ember kell erre a slotra) */
		if (!$slot) { cp_el_err('Ez a slot már nincs meg – frissítsd a napot.'); }
		$v = max(1, min(20, (int) ($_POST['v'] ?? 1)));
		$c = cp_slot_cnt_all(); $k = $deal . '|' . $day . '|' . $skey;
		if ($v === 1) { unset($c[$k]); } else { $c[$k] = $v; }
		update_option('cp_slot_cnt', $c, false);
		$log = 'létszám: ' . $v . ' fő';
	} elseif ($op === 'swap') {
		/* v2.9.126: csere a deal adatlapjáról – a régi ember helyére az új (véglegesítettnél csak Ákos / admin, és az új is véglegesített lesz) */
		$id = (int) ($_POST['id'] ?? 0); $nk = (int) ($_POST['kz'] ?? 0);
		$r = $wpdb->get_row($wpdb->prepare("SELECT * FROM $T WHERE id = %d", $id), ARRAY_A);
		if (!$r || $r['day'] !== $day) { cp_el_err('Nincs ilyen beosztás.', 404); }
		if ($nk <= 0 || $nk === (int) $r['kz_id']) { cp_el_err('Válassz másik embert.'); }
		$fin = $r['status'] === 'final';
		if ($fin && !cp_slot_can_final()) { cp_el_err('Véglegesített beosztást csak Ákos vagy admin cserélhet.', 403); }
		$wpdb->update($T, array('status' => 'dropped', 'updated_at' => $now), array('id' => $id));
		cp_slot_ics_cancel($id); /* v2.9.162 */
		$wpdb->insert($T, array('deal_id' => (int) $r['deal_id'], 'day' => $day, 'skey' => $r['skey'], 'kz_id' => $nk, 'status' => $fin ? 'final' : 'invited', 'tok' => substr(bin2hex(random_bytes(12)), 0, 24), 'by_name' => $who, 'inv_uid' => function_exists('cp_pu_current_id') ? (int) cp_pu_current_id() : 0, 'created_at' => $now, 'updated_at' => $now));
		if ($fin) { $nid = (int) $wpdb->insert_id; if (cp_slot_mail($nid, 'final') === true) { $wpdb->update($T, array('fin_mail_at' => $now), array('id' => $nid)); } }
		$deal = (int) $r['deal_id']; $skey = $r['skey'];
		$log = 'csere' . ($fin ? ' (véglegesítve)' : '');
	} elseif ($op === 'send') {
		/* v2.9.117: meghívó levelek kiküldése (a még el nem küldött meghívásokra) */
		$ids = array_slice(array_filter(array_map('intval', explode(',', (string) ($_POST['ids'] ?? '')))), 0, 40);
		$ok = 0; $miss = array(); $err = '';
		foreach ($ids as $aid) {
			$r = $wpdb->get_row($wpdb->prepare("SELECT * FROM $T WHERE id = %d AND day = %s", $aid, $day), ARRAY_A);
			if (!$r || $r['status'] !== 'invited') { continue; }
			$res = cp_slot_mail($aid, 'invite');
			if ($res === true) { $wpdb->update($T, array('sent_at' => $now), array('id' => $aid)); $ok++; }
			elseif ($res === 'noemail') { $miss[] = $aid; }
			else { $err = (string) $res; }
		}
		if (!$ok && $err !== '') { cp_el_err('A meghívó nem ment el: ' . $err, 502); }
		$log = $ok . ' meghívó elküldve' . ($miss ? ', ' . count($miss) . ' embernek nincs e-mail-címe' : '');
		$x = cp_slot_day($day); $x['msg'] = $log . '.'; wp_send_json_success($x);
	} elseif ($op === 'dev') {
		if (!cp_slot_can_final()) { cp_el_err('A gépet Ákos (véglegesítési joggal) állíthatja be.', 403); }
		$ok = cp_slot_dev_list(); $okl = array(); foreach ($ok as $o0) { $okl[cp_panel_lc($o0)] = $o0; }
		$v = array(); foreach (explode(',', sanitize_text_field(wp_unslash((string) ($_POST['v'] ?? '')))) as $x0) { $x0 = cp_panel_lc(trim($x0)); if (isset($okl[$x0])) { $v[] = $okl[$x0]; } }
		$v = array_values(array_unique($v));
		$no = get_option('cp_slot_dev', array()); if (!is_array($no)) { $no = array(); }
		$k = $deal . '|' . $day . '|' . $skey;
		if (!$v) { unset($no[$k]); } else { $no[$k] = $v; }
		update_option('cp_slot_dev', $no, false);
		$log = 'gép: ' . ($v ? implode(', ', $v) : '–');
	} elseif ($op === 'tb') {
		/* 12-14: telepítő / bontó hely be / ki a dealnél */
		if (!in_array($skey, array('tel', 'bon'), true) || $deal <= 0) { cp_el_err('Hibás kérés.'); }
		$on = !empty($_POST['on']);
		if (!$on && $wpdb->get_var($wpdb->prepare("SELECT COUNT(*) FROM $T WHERE deal_id = %d AND day = %s AND skey = %s AND status NOT IN ('declined','dropped')", $deal, $day, $skey))) { cp_el_err('Ehhez a helyhez már van meghívott vagy kiosztott ember – előbb vedd le.'); }
		$no = cp_slot_tb_all(); $k = $deal . '|' . $day;
		if ($on) { $no[$k][$skey] = 1; } else { unset($no[$k][$skey]); if (empty($no[$k])) { unset($no[$k]); } }
		update_option('cp_slot_tb', $no, false);
		$log = cp_slot_lbl($skey) . ($on ? ' hozzáadva' : ' eltávolítva');
	} elseif ($op === 'need') {
		$v = ($_POST['v'] ?? '') === 'kezelo' ? 'kezelo' : (($_POST['v'] ?? '') === 'host' ? 'host' : '');
		$no = get_option('cp_slot_need', array()); if (!is_array($no)) { $no = array(); }
		$k = $deal . '|' . $day . '|' . $skey;
		if ($v === '') { unset($no[$k]); } else { $no[$k] = $v; }
		update_option('cp_slot_need', $no, false);
		$log = 'igény: ' . ($v ?: 'automatikus');
	} else { cp_el_err('Hibás kérés.'); }
	if (function_exists('cp_audit_add')) { cp_audit_add('rendszer', 'slot_' . $op, 'Beosztás', 'deal:' . $deal, $day . ' · ' . $skey . ' · ' . $log); }
	wp_send_json_success(cp_slot_day($day));
}

/* ------------------------------------------------------------ v2.9.117: meghívó / megerősítő levél és a válaszoldal */
function cp_slot_hu_day($d) {
	$hm = array('január', 'február', 'március', 'április', 'május', 'június', 'július', 'augusztus', 'szeptember', 'október', 'november', 'december');
	$dn = array('vasárnap', 'hétfő', 'kedd', 'szerda', 'csütörtök', 'péntek', 'szombat');
	$t = strtotime($d . ' 12:00:00');
	return gmdate('Y', $t) . '. ' . $hm[(int) gmdate('n', $t) - 1] . ' ' . (int) gmdate('j', $t) . '. (' . $dn[(int) gmdate('w', $t)] . ')';
}
/* a meghívás adatai (az ügyfél neve nélkül – a kezelő a véglegesítés után a munkalapon kap részleteket) */
function cp_slot_info($aid) {
	global $wpdb;
	$r = $wpdb->get_row($wpdb->prepare('SELECT * FROM ' . cp_slot_t() . ' WHERE id = %d', (int) $aid), ARRAY_A);
	if (!$r) { return null; }
	$k = function_exists('cp_kz_t') ? $wpdb->get_row($wpdb->prepare('SELECT name, email, kind FROM ' . cp_kz_t() . ' WHERE id = %d', (int) $r['kz_id']), ARRAY_A) : null;
	$slot = null;
	foreach (cp_slot_day($r['day'])['slots'] as $s) { if ($s['deal'] === (int) $r['deal_id'] && $s['skey'] === $r['skey']) { $slot = $s; } }
	$sk = function_exists('cp_kz_skills') ? cp_kz_skills() : array();
	/* v2.9.166: az időpont és a helyszín ugyanonnan, ahonnan a naptárbejegyzés (deal + ügyfél-adatlap) – a napi kapacitás-adat elavult lehet */
	$tm = $slot ? (string) $slot['time'] : ''; $lc = $slot ? (string) $slot['loc'] : '';
	if ((int) $r['deal_id'] > 0 && function_exists('cp_gcal_plan')) { $pl = cp_gcal_plan((int) $r['deal_id'], (string) $r['day']); if ($pl) { if ($pl['start'] !== '') { $tm = $pl['start'] . ($pl['end'] !== '' ? '–' . ($pl['end'] === '24:00' ? '24:00' : $pl['end']) : ''); } if (trim((string) $pl['loc']) !== '') { $lc = (string) $pl['loc']; } } }
	return array('r' => $r, 'k' => $k, 'day' => cp_slot_hu_day($r['day']), 'time' => $tm, 'loc' => $lc, 'daylvl' => (int) $r['deal_id'] === 0 ? 1 : 0,
		'gep' => $slot ? ($slot['kind'] === 'spin' ? '360 Spinner' : ($sk[$slot['skill']] ?? 'Szelfigép')) : '', 'need' => $slot ? $slot['need'] : '', 'url' => home_url('/?cp_slot=' . $r['tok']));
}
/* ------------------------------------------------------------ v2.9.162: naptárbejegyzés a kezelőnek / hostnak
 * Elfogadáskor egész napos „foglalt nap” bejegyzés, véglegesítéskor ugyanazzal az azonosítóval (UID) frissítés a megszokott
 * rendezvény-naptárbejegyzés tartalmával (cp_gcal_plan), ha mégsem ő megy: lemondás. Csak e-mailben megy (iCalendar) –
 * a cégnaptárba nem kerül. Kiküldött bejegyzések: cp_slot_ics opció (meghívás-azonosító => 1). */
/* v2.9.298: egy beosztás naptárbejegyzése átveheti a napi meghívásét (ugyanaz a bejegyzés frissül, nem jön létre második) */
function cp_slot_uid_map() { $m = get_option('cp_slot_uidmap', array()); return is_array($m) ? $m : array(); }
function cp_slot_uid_link($aid, $uid) { $m = cp_slot_uid_map(); $m[(int) $aid] = (string) $uid; if (count($m) > 3000) { $m = array_slice($m, -2000, null, true); } update_option('cp_slot_uidmap', $m, false); }
function cp_slot_uid_shared($aid) { return isset(cp_slot_uid_map()[(int) $aid]); }
function cp_slot_ics_uid($r) { if (!empty($r['id'])) { $m = cp_slot_uid_map(); if (isset($m[(int) $r['id']])) { return $m[(int) $r['id']]; } } return 'cpslot-' . (int) $r['deal_id'] . '-' . str_replace('-', '', (string) $r['day']) . '-' . (int) $r['kz_id'] . '@eventcrazy.hu'; }
function cp_slot_ics_esc($v) { return str_replace(array('\\', ';', ',', "\r\n", "\n", "\r"), array('\\\\', '\\;', '\\,', '\\n', '\\n', ''), (string) $v); }
function cp_slot_ics_fold($l) { $o = ''; while (strlen($l) > 74) { $cut = 74; while ($cut > 0 && (ord($l[$cut]) & 0xC0) === 0x80) { $cut--; } $o .= substr($l, 0, $cut) . "\r\n "; $l = substr($l, $cut); } return $o . $l; }
/* $kind: early (foglalt nap), final (részletekkel), cancel */
function cp_slot_ics($x, $kind) {
	$r = $x['r']; $day = (string) $r['day']; $tz = wp_timezone();
	$org = function_exists('cp_imp_opts') ? (string) (cp_imp_opts()['user'] ?? '') : ''; if (!is_email($org)) { $org = 'info@eventcrazy.hu'; } /* a levél feladója */
	$em = (string) $x['k']['email'];
	$sum = !empty($x['daylvl']) ? 'EventCrazy – foglalt nap (rendezvény)' : 'EventCrazy rendezvény – ' . $x['gep'] . ' (foglalt nap)'; $desc = "Jelezted, hogy erre a napra ráérsz. Ez még nem végleges beosztás – a véglegesítéskor ez a bejegyzés frissül a pontos részletekkel.\n\n" . $x['url'];
	$loc = (string) $x['loc']; $start = ''; $end = '';
	if ($kind === 'final' && function_exists('cp_gcal_plan')) {
		$p = cp_gcal_plan((int) $r['deal_id'], $day);
		if ($p) {
			$sum = (string) $p['title'] . ' – ' . $x['gep'];
			$desc = trim(html_entity_decode(wp_strip_all_tags(preg_replace('#<br\s*/?>#i', "\n", (string) $p['desc'])), ENT_QUOTES, 'UTF-8')) . "\n\n" . $x['url'];
			$loc = (string) $p['loc']; $start = (string) $p['start']; $end = (string) $p['end'];
		} else { $sum = 'EventCrazy rendezvény – ' . $x['gep']; }
	}
	if ($start !== '') {
		$s = new DateTime($day . ' ' . $start, $tz); $e = clone $s;
		if ($end === '24:00') { $e = new DateTime($day . ' 00:00', $tz); $e->modify('+1 day'); } elseif ($end !== '') { $e = new DateTime($day . ' ' . $end, $tz); if ($e <= $s) { $e->modify('+1 day'); } } else { $e->modify('+4 hours'); }
		$s->setTimezone(new DateTimeZone('UTC')); $e->setTimezone(new DateTimeZone('UTC'));
		$dt = array('DTSTART:' . $s->format('Ymd\THis\Z'), 'DTEND:' . $e->format('Ymd\THis\Z'));
	} else {
		$dt = array('DTSTART;VALUE=DATE:' . str_replace('-', '', $day), 'DTEND;VALUE=DATE:' . gmdate('Ymd', strtotime($day . ' 00:00:00 UTC') + DAY_IN_SECONDS));
	}
	$method = $kind === 'cancel' ? 'CANCEL' : 'REQUEST';
	$L = array('BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//EventCrazy//Crazy panel//HU', 'CALSCALE:GREGORIAN', 'METHOD:' . $method, 'BEGIN:VEVENT',
		'UID:' . cp_slot_ics_uid($r), 'SEQUENCE:' . max(1, (int) floor((time() - 1700000000) / 60)), 'DTSTAMP:' . gmdate('Ymd\THis\Z')) ;
	$L = array_merge($L, $dt, array('SUMMARY:' . cp_slot_ics_esc($sum), 'DESCRIPTION:' . cp_slot_ics_esc($desc)));
	if ($loc !== '') { $L[] = 'LOCATION:' . cp_slot_ics_esc($loc); }
	$L[] = 'ORGANIZER;CN=EventCrazy:mailto:' . $org;
	$L[] = 'ATTENDEE;CN="' . str_replace(array('"', "\r", "\n"), '', (string) $x['k']['name']) . '";ROLE=REQ-PARTICIPANT;PARTSTAT=ACCEPTED;RSVP=FALSE:mailto:' . $em;
	$L[] = 'STATUS:' . ($kind === 'cancel' ? 'CANCELLED' : 'CONFIRMED'); $L[] = 'TRANSP:OPAQUE';
	$L[] = 'END:VEVENT'; $L[] = 'END:VCALENDAR';
	return array('ics' => implode("\r\n", array_map('cp_slot_ics_fold', $L)) . "\r\n", 'method' => $method, 'sum' => $sum, 'start' => $start, 'loc' => $loc, 'desc' => $desc);
}
function cp_slot_ics_sent($aid, $on = null) {
	$m = get_option('cp_slot_ics', array()); if (!is_array($m)) { $m = array(); }
	if ($on === null) { return !empty($m[(int) $aid]); }
	if ($on) { $m[(int) $aid] = 1; } else { unset($m[(int) $aid]); }
	update_option('cp_slot_ics', $m, false); return $on;
}
/* Google Naptár „hozzáadás” link (egész napos vagy időponttal) */
function cp_slot_gcal_link($x, $c) {
	$day = str_replace('-', '', (string) $x['r']['day']);
	$dates = $day . '/' . gmdate('Ymd', strtotime($x['r']['day'] . ' 00:00:00 UTC') + DAY_IN_SECONDS);
	return 'https://calendar.google.com/calendar/render?' . http_build_query(array('action' => 'TEMPLATE', 'text' => $c['sum'], 'dates' => $dates, 'details' => $c['desc'], 'location' => $c['loc']));
}
/* lemondás: ha korábban ment neki bejegyzés */
function cp_slot_ics_cancel($aid) {
	if (!cp_slot_ics_sent($aid)) { return; }
	$r = cp_slot_mail((int) $aid, 'cancel');
	cp_slot_ics_sent($aid, false);
	return $r;
}
/* IDEIGLENES (a felhasználó döntése, 2026-12-07, januárig – az iroda még nem áll át minden funkcióra):
 *  – „Ráér” után nincs köszönő levél, csak a „foglalt nap” naptármeghívó;
 *  – véglegesítéskor / rendezvényhez rendeléskor nem megy semmi (se levél, se naptárbejegyzés): a „foglalt nap” bejegyzés MARAD
 *    (2026-12-07: a törlésnél a Gmail „Esemény lemondva” jelzést mutatott – félreérthető volt), a rendezvény naptárbejegyzésére
 *    az iroda vagy Ákos hívja meg a kezelőt kézzel.
 * Lejárat után magától visszaáll a teljes működés. */
function cp_slot_lite() { return wp_date('Y-m-d') < '2027-01-01'; }
function cp_slot_mail($aid, $what) {
	$x = cp_slot_info($aid);
	if (!$x || !$x['k']) { return 'nincs ilyen meghívás'; }
	if ($what === 'final' && cp_slot_lite()) { return 'lite'; }
	$em = (string) $x['k']['email'];
	if (!is_email($em)) { return 'noemail'; }
	if (!function_exists('cp_send_mailer')) { return 'a levélküldés nincs bekötve'; }
	$e = function ($v) { return esc_html((string) $v); };
	$rows = '<tr><td style="padding:4px 12px 4px 0;color:#666">Nap</td><td><b>' . $e($x['day']) . '</b></td></tr>' .
		'<tr><td style="padding:4px 12px 4px 0;color:#666">Időpont</td><td>' . ($x['time'] !== '' ? $e($x['time']) : 'még egyeztetés alatt – amint tudjuk, jelezzük') . '</td></tr>' .
		'<tr><td style="padding:4px 12px 4px 0;color:#666">Helyszín</td><td>' . ($x['loc'] !== '' ? $e($x['loc']) : 'még egyeztetés alatt') . '</td></tr>' .
		'<tr><td style="padding:4px 12px 4px 0;color:#666">Gép</td><td>' . $e($x['gep']) . '</td></tr>';
	/* v2.9.298: napi meghívásnál csak a nap – a rendezvény adatait a beosztáskor küldjük */
	if (!empty($x['daylvl'])) { $rows = '<tr><td style="padding:4px 12px 4px 0;color:#666">Nap</td><td><b>' . $e($x['day']) . '</b></td></tr>'; }
	$hi = 'Szia ' . $e(trim((string) preg_replace('/^\S+\s+/u', '', (string) $x['k']['name'])) ?: $x['k']['name']) . '!';
	$cal = in_array($what, array('accepted', 'final', 'cancel', 'storno'), true) ? cp_slot_ics($x, $what === 'accepted' ? 'early' : ($what === 'storno' ? 'cancel' : $what)) : null;
	$calBtns = $cal && $what !== 'cancel' && $what !== 'storno' ? '<p style="margin:18px 0"><a href="' . esc_url(cp_slot_gcal_link($x, $cal)) . '" style="background:#1A73E8;color:#fff;text-decoration:none;padding:10px 16px;border-radius:8px;font-weight:bold;margin-right:8px;display:inline-block">📅 Hozzáadás a Google Naptárhoz</a> <a href="' . esc_url($x['url'] . '&ics=1') . '" style="color:#1A73E8;font-weight:bold;display:inline-block;padding:10px 4px">Letöltés (Apple / Outlook naptár)</a></p><p style="color:#666;font-size:13px">A legtöbb levelezőprogram (Gmail, Outlook, iPhone) a levélben lévő meghívóból magától is felajánlja a naptárba tételt.' . ($what === 'final' ? ' Ha korábban már betetted a naptáradba, az a bejegyzés most frissül a pontos részletekkel.' : ' A véglegesítéskor ez a bejegyzés frissül a pontos részletekkel.') . '</p>' : '';
	if ($what === 'back') { /* v2.9.298: levették a rendezvényről, de a napi körben marad */
		$cal = cp_slot_ics($x, 'early');
		$subj = 'Módosult a beosztásod – ' . $x['day'];
		$body = '<p>' . $hi . '</p><p>Az erre a napra szóló rendezvény-beosztásod <b>módosult</b>: most nem erre a rendezvényre mész. Továbbra is számítunk rá, hogy aznap ráérsz – hamarosan jelentkezünk a végleges beosztással. A naptárbejegyzésed visszaáll „foglalt nap”-ra.</p><table style="border-collapse:collapse;font-size:14px">' . $rows . '</table>';
	} elseif ($what === 'accepted' && cp_slot_lite()) {
		$subj = 'Foglalt nap: ' . $x['day'] . ' – EventCrazy';
		$body = '<p>' . $hi . '</p><p>Naptárbejegyzés: <b>' . $e($x['day']) . '</b> – foglalt nap. Ez még nem végleges beosztás.</p>' . $calBtns;
	} elseif ($what === 'accepted') {
		$subj = 'Köszönjük, hogy ráérsz – ' . $x['day'];
		$body = '<p>' . $hi . '</p><p>Jeleztük, hogy <b>ráérsz</b> erre a napra – tedd be a naptáradba, hogy ne foglald le másra:</p><table style="border-collapse:collapse;font-size:14px">' . $rows . '</table>' . $calBtns .
			'<p style="color:#666;font-size:13px">Ez még nem végleges beosztás – a beosztást Ákos véglegesíti, arról külön levelet kapsz.</p>';
	} elseif ($what === 'storno') { /* v2.9.188: a rendezvény elmarad (a deal elveszett / törölve) */
		$subj = 'Elmarad a rendezvény – ' . $x['day'];
		$body = '<p>' . $hi . '</p><p>Az alábbi rendezvény <b>elmarad</b>, ezért a beosztásod erre a napra törlődött. A naptáradból a bejegyzés törlődik (ha a leveleződ nem törli magától, nyugodtan töröld ki).</p><table style="border-collapse:collapse;font-size:14px">' . $rows . '</table><p>Köszönjük, és bocsánat a változásért!</p>';
	} elseif ($what === 'cancel' && !empty($x['daylvl'])) {
		$subj = 'Erre a napra nem lesz rád szükség – ' . $x['day'];
		$body = '<p>' . $hi . '</p><p>Köszönjük, hogy jelezted, hogy ráérsz! Erre a napra végül <b>nem lesz rád szükség</b> – a beosztás elkészült. A naptáradból a bejegyzés törlődik (ha a leveleződ nem törli magától, nyugodtan töröld ki).</p><table style="border-collapse:collapse;font-size:14px">' . $rows . '</table>';
	} elseif ($what === 'cancel') {
		$subj = 'Mégsem kell jönnöd – ' . $x['day'];
		$body = '<p>' . $hi . '</p><p>Erre a napra mégsem rád esett a beosztás – köszönjük, hogy jelezted, hogy ráérsz! A naptáradból a bejegyzés törlődik (ha a leveleződ nem törli magától, nyugodtan töröld ki).</p><table style="border-collapse:collapse;font-size:14px">' . $rows . '</table>';
	} elseif ($what === 'invite') {
		$subj = !empty($x['daylvl']) ? 'Ráérsz ' . $x['day'] . '?' : 'Ráérsz? Rendezvény ' . $x['day'];
		$body = '<p>' . $hi . '</p><p>' . (!empty($x['daylvl']) ? 'Erre a napra keresünk kezelőt rendezvény(ek)re – ráérnél? A rendezvény részleteit (helyszín, időpont, gép) a beosztáskor küldjük.' : 'Erre a napra keresünk embert egy rendezvényre – ráérnél?') . '</p><table style="border-collapse:collapse;font-size:14px">' . $rows . '</table>' .
			'<p style="margin:22px 0"><a href="' . esc_url($x['url'] . '&v=igen') . '" style="background:#17663A;color:#fff;text-decoration:none;padding:11px 20px;border-radius:8px;font-weight:bold;margin-right:8px">Ráérek</a> <a href="' . esc_url($x['url'] . '&v=nem') . '" style="background:#fff;color:#B42318;border:1.5px solid #B42318;text-decoration:none;padding:10px 18px;border-radius:8px;font-weight:bold">Nem érek rá</a></p>' .
			'<p style="color:#666;font-size:13px">A válaszod még nem végleges beosztás – a beosztást Ákos véglegesíti, arról külön levelet kapsz.</p>';
	} else {
		$subj = 'Beosztás véglegesítve: ' . $x['day'];
		$body = '<p>' . $hi . '</p><p><b>Be vagy osztva</b> erre a rendezvényre:</p><table style="border-collapse:collapse;font-size:14px">' . $rows . '</table>' .
			'<p style="color:#666;font-size:13px">A pontos részleteket (cím, kapcsolattartó, bepakolás) a nap közeledtével küldjük. Ha mégsem tudsz menni, minél előbb szólj Ákosnak.</p>' . $calBtns .
			'<p><a href="' . esc_url($x['url']) . '">A beosztásod megtekintése</a></p>';
	}
	$doc = '<!doctype html><html><head><meta charset="utf-8"></head><body style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#1A1F2B">' . $body . '<p style="color:#999;font-size:12px">EventCrazy · Crazy panel</p></body></html>';
	try {
		$m = cp_send_mailer();
		$m->addAddress($em, (string) $x['k']['name']);
		$m->Subject = $subj;
		$m->isHTML(true);
		$m->Body = $doc;
		$m->AltBody = trim(html_entity_decode(wp_strip_all_tags(preg_replace('#<\s*(br|/p|/tr)\b[^>]*>#i', "\n", $body)), ENT_QUOTES, 'UTF-8')) . "\n\n" . $x['url'];
		$m->XMailer = 'Crazy panel';
		/* v2.9.162: naptárbejegyzés – a levelezők felismerik (Gmail, Outlook, iPhone), és csatolmányként is megy */
		if ($cal) { $m->Ical = $cal['ics']; $m->addStringAttachment($cal['ics'], $what === 'cancel' ? 'lemondas.ics' : 'rendezveny.ics', 'base64', 'text/calendar; charset=utf-8; method=' . $cal['method']); }
		$m->send();
	} catch (\Throwable $ex) { return mb_substr($ex->getMessage(), 0, 160); }
	if ($cal && $what !== 'cancel' && $what !== 'storno') { cp_slot_ics_sent($aid, true); }
	return true;
}

/* a válaszoldal: https://eventcrazy.hu/?cp_slot=<jel>[&v=igen|nem] – belépés nélkül, csak a saját meghívás látszik */
add_action('init', function () {
	if (!isset($_GET['cp_slot'])) { return; }
	$tok = preg_replace('/[^a-f0-9]/', '', (string) $_GET['cp_slot']);
	nocache_headers();
	header('X-Robots-Tag: noindex, nofollow');
	global $wpdb;
	$r = strlen($tok) === 24 && cp_slot_db_ok() ? $wpdb->get_row($wpdb->prepare('SELECT id FROM ' . cp_slot_t() . ' WHERE tok = %s', $tok), ARRAY_A) : null;
	$x = $r ? cp_slot_info((int) $r['id']) : null;
	/* v2.9.162: naptárfájl letöltése (Apple / Outlook): ?cp_slot=<jel>&ics=1 – elfogadott vagy véglegesített meghívásnál */
	if ($x && isset($_GET['ics']) && $x['k'] && in_array($x['r']['status'], array('accepted', 'final'), true)) {
		$c = cp_slot_ics($x, $x['r']['status'] === 'final' ? 'final' : 'early');
		header('Content-Type: text/calendar; charset=utf-8'); header('Content-Disposition: attachment; filename="rendezveny-' . $x['r']['day'] . '.ics"');
		echo str_replace('METHOD:REQUEST', 'METHOD:PUBLISH', $c['ics']); exit;
	}
	$msg = '';
	if ($x && $_SERVER['REQUEST_METHOD'] === 'POST' && in_array($_POST['v'] ?? '', array('igen', 'nem'), true)) {
		$st = $x['r']['status'];
		if (in_array($st, array('invited', 'accepted', 'declined'), true)) {
			$ns = $_POST['v'] === 'igen' ? 'accepted' : 'declined';
			$note = mb_substr(sanitize_text_field(wp_unslash($_POST['note'] ?? '')), 0, 255);
			$wpdb->update(cp_slot_t(), array('status' => $ns, 'note' => $note, 'ans_at' => gmdate('Y-m-d H:i:s'), 'updated_at' => gmdate('Y-m-d H:i:s')), array('id' => (int) $x['r']['id']));
			/* v2.9.162: elfogadáskor naptárbejegyzés e-mailben; ha visszavonja, lemondás */
			if ($ns === 'accepted' && $st !== 'accepted') { cp_slot_mail((int) $x['r']['id'], 'accepted'); if ((int) $x['r']['deal_id'] > 0) { cp_slot_pool_join((int) $x['r']['id']); } }
			elseif ($ns === 'declined' && $st === 'accepted') { cp_slot_ics_cancel((int) $x['r']['id']); }
			/* értesítés: aki meghívta + Ákos */
			if (function_exists('cp_notify')) {
				$to = array((int) $x['r']['inv_uid']);
				if (function_exists('cp_wl_owners')) { foreach (cp_wl_owners() as $u) { $to[] = (int) $u['id']; } }
				foreach (array_unique(array_filter($to)) as $u) { cp_notify($u, 'slot_ans', ($ns === 'accepted' ? 'ráér' : 'nem ér rá') . ' – ' . $x['day'] . ($x['loc'] !== '' ? ', ' . $x['loc'] : '') . ($note !== '' ? ' („' . $note . '”)' : ''), 'naptar', (string) $x['k']['name']); }
			}
			$x = cp_slot_info((int) $x['r']['id']);
			$msg = $ns === 'accepted' ? 'Köszönjük! Jeleztük, hogy ráérsz. A végleges beosztásról külön levelet kapsz.' : 'Köszönjük, hogy szóltál! Jeleztük, hogy erre a napra nem érsz rá.';
		} else { $msg = 'Erre a meghívásra már nem lehet válaszolni (a beosztás közben véglegesítve lett).'; }
	}
	$e = function ($v) { return esc_html((string) $v); };
	$stl = array('invited' => array('Válaszra vár', '#EEF0F3', '#3A3F4B'), 'accepted' => array('Jelezted: ráérsz', '#E3F4E9', '#17663A'), 'declined' => array('Jelezted: nem érsz rá', '#FDECEA', '#B42318'), 'final' => array('Be vagy osztva ✓', '#17663A', '#fff'), 'dropped' => array('Erre a napra máshogy alakult a beosztás – köszönjük!', '#EEF0F3', '#3A3F4B'));
	echo '<!doctype html><html lang="hu"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Beosztás – EventCrazy</title>' .
		'<style>body{margin:0;background:#F5F3EF;font:16px/1.5 -apple-system,Segoe UI,Arial,sans-serif;color:#141C33}.w{max-width:480px;margin:0 auto;padding:28px 18px}.c{background:#fff;border:1px solid #E6E3DE;border-radius:16px;padding:22px}h1{font-size:21px;margin:0 0 14px}dl{display:grid;grid-template-columns:auto 1fr;gap:6px 14px;margin:0 0 18px}dt{color:#656973}dd{margin:0;font-weight:600}.st{display:inline-block;border-radius:999px;padding:4px 12px;font-weight:700;font-size:14px;margin-bottom:14px}.b{display:flex;gap:10px;flex-wrap:wrap}button{flex:1;min-width:140px;font:700 16px inherit;padding:13px 16px;border-radius:10px;cursor:pointer;border:1.5px solid #17663A;background:#17663A;color:#fff}button.no{background:#fff;color:#B42318;border-color:#B42318}input{width:100%;box-sizing:border-box;border:1px solid #E6E3DE;border-radius:10px;padding:11px 12px;font:15px inherit;margin:0 0 12px}.m{background:#E3F4E9;color:#17663A;border-radius:10px;padding:10px 12px;margin:0 0 14px;font-weight:600}.f{color:#888;font-size:13px;margin-top:14px;text-align:center}</style></head><body><div class="w"><div class="c">';
	if (!$x) {
		echo '<h1>Ez a link már nem érvényes</h1><p>Lehet, hogy a meghívást közben visszavonták. Ha kérdésed van, szólj az irodának.</p>';
	} else {
		$st = $stl[$x['r']['status']] ?? $stl['invited'];
		echo '<h1>' . ($x['r']['status'] === 'final' ? 'A beosztásod' : (!empty($x['daylvl']) ? 'Ráérsz erre a napra?' : 'Meghívás rendezvényre')) . '</h1>' . ($msg !== '' ? '<p class="m">' . $e($msg) . '</p>' : '') .
			'<span class="st" style="background:' . $st[1] . ';color:' . $st[2] . '">' . $e($st[0]) . '</span>' .
			(!empty($x['daylvl']) ? '<dl><dt>Nap</dt><dd>' . $e($x['day']) . '</dd></dl><p class="f">A rendezvény részleteit (helyszín, időpont, gép) a beosztáskor e-mailben küldjük.</p>'
				: '<dl><dt>Nap</dt><dd>' . $e($x['day']) . '</dd><dt>Időpont</dt><dd>' . ($x['time'] !== '' ? $e($x['time']) : 'még egyeztetés alatt') . '</dd><dt>Helyszín</dt><dd>' . ($x['loc'] !== '' ? $e($x['loc']) : 'még egyeztetés alatt') . '</dd><dt>Gép</dt><dd>' . $e($x['gep']) . '</dd></dl>');
		/* v2.9.162: naptárba tétel a válaszoldalról is */
		if (in_array($x['r']['status'], array('accepted', 'final'), true) && $x['k']) {
			$c = cp_slot_ics($x, $x['r']['status'] === 'final' ? 'final' : 'early');
			echo '<p class="b" style="flex-wrap:wrap"><a href="' . esc_url(cp_slot_gcal_link($x, $c)) . '" style="background:#1A73E8;color:#fff;text-decoration:none;padding:10px 14px;border-radius:10px;font-weight:600">📅 Google Naptár</a> <a href="' . esc_url($x['url'] . '&ics=1') . '" style="color:#1A73E8;font-weight:600;padding:10px 4px">Apple / Outlook naptár</a></p>';
		}
		if (in_array($x['r']['status'], array('invited', 'accepted', 'declined'), true)) {
			$pre = isset($_GET['v']) && in_array($_GET['v'], array('igen', 'nem'), true) && $msg === '' ? (string) $_GET['v'] : '';
			echo '<form method="post">' . ($pre === 'nem' ? '<input type="text" name="note" maxlength="200" placeholder="Megjegyzés (nem kötelező)">' : '<input type="text" name="note" maxlength="200" placeholder="Megjegyzés (nem kötelező)">') .
				'<div class="b"><button type="submit" name="v" value="igen"' . ($pre === 'nem' ? ' style="order:2"' : '') . '>Ráérek</button><button type="submit" name="v" value="nem" class="no">Nem érek rá</button></div></form>' .
				($pre !== '' ? '<p class="f">' . ($pre === 'igen' ? 'Kattints a „Ráérek” gombra a megerősítéshez.' : 'Kattints a „Nem érek rá” gombra a megerősítéshez.') . '</p>' : '');
		}
	}
	echo '<p class="f">EventCrazy · Crazy panel</p></div></div></body></html>';
	exit;
}, 1);

/* ------------------------------------------------------------ v2.9.117: a beosztás a dealen és a kezelő adatlapján */
function cp_slot_tb_all() { $o = get_option('cp_slot_tb', array()); return is_array($o) ? $o : array(); }
function cp_slot_lbl($skey) {
	if ($skey === 'tel') { return 'Telepítő'; } if ($skey === 'bon') { return 'Bontó'; }
	if ($skey !== '' && $skey[0] === 'x') { foreach (cp_slot_svc_map() as $x) { if ($x[0] === $skey) { return $x[2]; } } }
	return $skey !== '' && $skey[0] === 'p' ? '360 Spinner' : 'Szelfigép';
}
function cp_slot_for_deal($deal) {
	if (!cp_slot_db_ok() || !function_exists('cp_kz_t')) { return array(); }
	global $wpdb;
	$st = cp_slot_states(); $out = array();
	foreach ((array) $wpdb->get_results($wpdb->prepare('SELECT a.id, a.kz_id, a.day, a.skey, a.status, k.name, k.kind FROM ' . cp_slot_t() . ' a LEFT JOIN ' . cp_kz_t() . " k ON k.id = a.kz_id WHERE a.deal_id = %d AND a.status <> 'dropped' ORDER BY a.day, a.skey, FIELD(a.status, 'final', 'accepted', 'invited', 'declined')", (int) $deal), ARRAY_A) as $r) {
		$out[] = array('id' => (int) $r['id'], 'kz' => (int) $r['kz_id'], 'sk' => (string) $r['skey'], 'd' => $r['day'], 'g' => cp_slot_lbl($r['skey']), 'n' => (string) $r['name'], 'k' => (string) $r['kind'], 'st' => (string) $r['status'], 'sl' => $st[$r['status']] ?? $r['status']);
	}
	return $out;
}
function cp_slot_for_kz($kid) {
	if (!cp_slot_db_ok()) { return array(); }
	global $wpdb;
	static $all = null;
	if ($all === null) {
		$all = array(); $st = cp_slot_states();
		$D = function_exists('cp_crm_t') ? cp_crm_t('deals') : '';
		foreach ((array) $wpdb->get_results($wpdb->prepare('SELECT a.kz_id, a.day, a.skey, a.status, a.deal_id' . ($D ? ', d.title, d.venue' : '') . ' FROM ' . cp_slot_t() . ' a' . ($D ? " LEFT JOIN $D d ON d.id = a.deal_id" : '') . " WHERE a.day >= %s AND a.status IN ('invited','accepted','final') ORDER BY a.day", wp_date('Y-m-d')), ARRAY_A) as $r) {
			$all[(int) $r['kz_id']][] = array('d' => $r['day'], 'g' => (int) $r['deal_id'] === 0 ? 'napi meghívás (rendezvény még nincs hozzárendelve)' : cp_slot_lbl($r['skey']), 'deal' => (int) $r['deal_id'], 't' => (string) ($r['title'] ?? ''), 'v' => (string) ($r['venue'] ?? ''), 'st' => (string) $r['status'], 'sl' => $st[$r['status']] ?? $r['status']);
		}
	}
	return $all[(int) $kid] ?? array();
}

/* ------------------------------------------------------------ v2.9.188: elveszett / törölt deal beosztásai
 * A panel az elvesztettre állítás után (törlésnél előtte) megkérdezi, lemondja-e a deal aktív beosztásait; lemondáskor a
 * kezelő „Elmarad a rendezvény” levelet kap (naptár-lemondással), a beosztás törlődik. Magától nem mond le semmit. */
function cp_slot_deal_active($deal) {
	global $wpdb;
	$rows = (array) $wpdb->get_results($wpdb->prepare('SELECT id, day, kz_id, status FROM ' . cp_slot_t() . " WHERE deal_id = %d AND status IN ('invited','accepted','final') ORDER BY day, id", (int) $deal), ARRAY_A);
	$out = array();
	foreach ($rows as $r) {
		$k = function_exists('cp_kz_t') ? $wpdb->get_row($wpdb->prepare('SELECT name, email FROM ' . cp_kz_t() . ' WHERE id = %d', (int) $r['kz_id']), ARRAY_A) : null;
		$out[] = array('id' => (int) $r['id'], 'day' => $r['day'], 'st' => $r['status'], 'n' => $k ? (string) $k['name'] : '?', 'mail' => $k && is_email((string) $k['email']) ? 1 : 0);
	}
	return $out;
}
add_action('wp_ajax_nopriv_cp_slot_deal_active', 'cp_slot_ajax_deal_active'); add_action('wp_ajax_cp_slot_deal_active', 'cp_slot_ajax_deal_active');
function cp_slot_ajax_deal_active() {
	cp_crm_ajax_guard(array('deals'));
	wp_send_json_success(array('rows' => cp_slot_deal_active((int) ($_POST['deal'] ?? 0))));
}
add_action('wp_ajax_nopriv_cp_slot_deal_storno', 'cp_slot_ajax_deal_storno'); add_action('wp_ajax_cp_slot_deal_storno', 'cp_slot_ajax_deal_storno');
function cp_slot_ajax_deal_storno() {
	cp_crm_ajax_guard(array('deals'));
	if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') { cp_el_err('Hibás kérés.'); }
	global $wpdb;
	$deal = (int) ($_POST['deal'] ?? 0);
	$rows = cp_slot_deal_active($deal);
	if (!$rows) { wp_send_json_success(array('done' => 0, 'mailed' => 0, 'err' => array())); }
	if (array_filter($rows, function ($r) { return $r['st'] === 'final'; }) && function_exists('cp_slot_can_final') && !cp_slot_can_final()) { cp_el_err('Véglegesített beosztást csak Ákos vagy admin mondhat le.', 403); }
	$done = 0; $mailed = 0; $err = array();
	foreach ($rows as $r) {
		$m = $r['mail'] ? cp_slot_mail($r['id'], 'storno') : 'noemail'; /* a levél a törlés előtt (a beosztás adataiból készül) */
		if ($m === true || $m === null || $m === '' || $m === 'ok') { $mailed++; } elseif (is_string($m)) { $err[] = $r['n'] . ': ' . $m; }
		if (function_exists('cp_slot_ics_sent')) { cp_slot_ics_sent($r['id'], false); }
		if ($wpdb->delete(cp_slot_t(), array('id' => $r['id']))) { $done++; }
	}
	if (function_exists('cp_audit_add')) { cp_audit_add('naptar', 'slot_storno', 'Beosztás lemondva (elmaradó rendezvény)', 'deal:' . $deal, $done . ' beosztás, ' . $mailed . ' levél'); }
	wp_send_json_success(array('done' => $done, 'mailed' => $mailed, 'err' => $err));
}


/* 12-10: a Beosztás „Gép” választójának listája = a kezelői adatlap gépei, greenbox / AI fotózás / AI karikatúra nélkül (a felhasználó kérése) */
function cp_slot_dev_list() {
	if (!function_exists('cp_el_opts')) { return array(); }
	return array_values(array_filter(cp_panel_lines(cp_el_opts()['devices']), function ($x) { return !preg_match('/green|ai\s*fot|ai\s*karik/iu', (string) $x); }));
}

/* a kezelő (el-azonosító) gépei egy deal adott napjára – a kezelői adatlap előtöltéséhez; ha a dealnek egyetlen gépbeállítása van, mindenkinek az */
function cp_slot_dev_for($deal, $day) {
	global $wpdb;
	$dv_o = get_option('cp_slot_dev', array()); if (!is_array($dv_o) || !$dv_o) { return array('by' => array(), 'one' => ''); }
	$sets = array(); $pre = (int) $deal . '|' . $day . '|';
	foreach ($dv_o as $k => $v) { if (strpos((string) $k, $pre) === 0 && $v) { $sets[substr((string) $k, strlen($pre))] = implode(', ', (array) $v); } }
	if (!$sets) { return array('by' => array(), 'one' => ''); }
	$by = array();
	if (function_exists('cp_kz_t') && cp_slot_db_ok()) {
		foreach ((array) $wpdb->get_results($wpdb->prepare('SELECT s.skey, k.el_id, k.id kid FROM ' . cp_slot_t() . ' s JOIN ' . cp_kz_t() . " k ON k.id = s.kz_id WHERE s.status = 'final' AND s.deal_id = %d AND s.day = %s", (int) $deal, $day), ARRAY_A) as $r) {
			if (!isset($sets[$r['skey']])) { continue; }
			$eid = (string) $r['el_id'] !== '' ? (string) $r['el_id'] : 'kz' . (int) $r['kid'];
			$by[$eid] = isset($by[$eid]) ? $by[$eid] . ', ' . $sets[$r['skey']] : $sets[$r['skey']];
		}
	}
	return array('by' => $by, 'one' => count($sets) === 1 ? reset($sets) : '');
}
