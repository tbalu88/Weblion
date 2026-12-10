<?php
/* Ügyfélportál – háttérválasztás
 * A lista a panel háttérlistája (cp_panel_bg_list: a weboldal „Választható hátterek” oldala képekkel + kiegészítő darabszámok).
 * Az ügyfél csak az adott napon szabad hátteret látja. Foglaltnak a panel „Foglalt szakaszok” listáján lévő
 * (alapból „Szerződés kiküldve”-től), illetve megnyert deal háttere számít – ugyanúgy, mint a panel Hátterek fülén.
 * Kétoldalas (pillowcase) háttérnél a pár másik oldalának foglalása is foglaltnak számít (cp_panel_bg_pairs).
 * A portálon tett választás KÉRÉS: a Salesmate háttér mezőjébe kerül (ha a panelben be van kapcsolva a háttér
 * visszaírása), és a deal szerződés-kiküldésével válik foglalássá. */

if (!defined('ABSPATH')) { exit; }

/* a csak 360 Spinneres rendezvénynél nincs háttér.
 * v2.9.435: elsőként a deal szolgáltatásai döntenek (a csomag mező spinneres dealen is gyakran ki van töltve) – háttér csak
 * szelfigépes / fotós szolgáltatásnál; ha a szolgáltatás nincs megadva, a régi szabály (csomag / spinner mező) */
function cp_portal_bg_enabled($portal) {
	$sm = $portal->sm;
	$pkg = isset($sm['package']) ? trim((string) $sm['package']) : '';
	/* 12-10 (a felhasználó kérése): háttér csak szelfigépes szolgáltatásnál – greenbox, karikatúra, AI nem (a Hibrid nevében benne a Szelfigép) */
	if ($pkg !== '') { return (bool) preg_match('/szelfi|selfie/iu', $pkg); }
	$selfie = isset($sm['selfie']) ? trim((string) $sm['selfie']) : '';
	$spin = isset($sm['spin']) ? trim((string) $sm['spin']) : '';
	return !($spin !== '' && $selfie === '');
}

/* az adott nap foglalt hátterei: kisbetűs név => darab (foglalt szakaszú / megnyert dealek, a saját deal nélkül); null, ha a Salesmate nem érhető el
   v2.9.232: $win = a saját rendezvény időablaka (cp_bgw_*): ha megadott, az a foglalás nem számít, amelyik legalább 2 órával elválik tőle */
function cp_portal_bg_taken($date, $except_deal = '', $win = null) {
	if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', (string) $date)) { return array(); }
	$p = cp_panel_opts();
	if ($p['f_bg'] === '') { return array(); }
	$ck = 'cp_portal_bgday_w' . md5($date . '|' . $p['f_bg'] . '|' . $p['booked_stages'] . '|' . implode(',', function_exists('cp_bgw_fields') ? cp_bgw_fields() : array()));
	$rows = get_transient($ck);
	if (!is_array($rows)) {
		$info = null;
		$flds = array('deal.id', 'deal.stage', 'deal.status', 'deal.pipeline', 'deal.' . $p['f_date'], 'deal.' . $p['f_bg']);
		if ($p['f_time'] !== '') { $flds[] = 'deal.' . $p['f_time']; }
		if (function_exists('cp_bgw_fields')) { $flds = array_merge($flds, cp_bgw_fields()); }
		$raw = cp_sm_fetch_range($date, $date, $info, $flds);
		if (is_wp_error($raw)) { return null; }
		$booked = array_map('cp_panel_lc', cp_panel_lines($p['booked_stages']));  // a panel háttér-foglaltságával azonos (Szerződés kiküldve-től)
		$pipeline = cp_panel_lc($p['pipeline']);
		$rows = array();
		foreach ($raw as $r) {
			$id = cp_panel_str(cp_panel_get($r, 'id'));
			if ($id === '' || cp_panel_norm_date(cp_panel_get($r, $p['f_date'])) !== $date) { continue; }
			$pl = cp_panel_lc(cp_panel_str(cp_panel_get($r, 'pipeline')));
			if ($pipeline !== '' && $pl !== '' && $pl !== $pipeline) { continue; }
			$status = cp_panel_lc(cp_panel_str(cp_panel_get($r, 'status')));
			$st = cp_panel_lc(cp_panel_str(cp_panel_get($r, 'stage')));
			/* v2.9.352: a „Biztos foglalás”-nak jelölt függő ajánlat háttere is foglalt */
			$sure_ = !in_array($st, $booked, true) && function_exists('cp_dsure_stage_ok') && cp_dsure_stage_ok($st) && function_exists('cp_dsure_get') && cp_dsure_get((int) (function_exists('cp_mday_base') ? cp_mday_base($id) : $id));
			if ($status === 'lost' || !($status === 'won' || in_array($st, $booked, true) || $sure_)) { continue; }
			$bg = cp_panel_lc(cp_panel_str(cp_panel_get($r, $p['f_bg'])));
			if ($bg !== '') { $rows[$id] = array('bg' => $bg, 'w' => function_exists('cp_bgw_row') ? cp_bgw_row($r) : null); }
		}
		set_transient($ck, $rows, 5 * MINUTE_IN_SECONDS);
	}
	/* kétoldalas háttér: a pár egyik oldalának foglalása a másikat is foglalja */
	$out = array();
	$pmap = ($win !== null && function_exists('cp_bgw_portal_map')) ? cp_bgw_portal_map(array_keys($rows)) : array();
	foreach ($rows as $id => $x) {
		if ((function_exists('cp_mday_base') ? cp_mday_base($id) : (string) $id) === (string) $except_deal) { continue; } /* v2.9.70: a saját deal napi kulccsal is */
		$bg = $x['bg'];
		if ($win !== null && cp_bgw_fits($win, cp_bgw_pick($id, $x['w'], $pmap))) { continue; } /* v2.9.232: legalább 2 óra különbség → nem ütközik */
		$out[$bg] = (isset($out[$bg]) ? $out[$bg] : 0) + 1;
		$pk = function_exists('cp_panel_bg_partner') ? cp_panel_lc(cp_panel_bg_partner($bg)) : '';
		if ($pk !== '') { $out[$pk] = (isset($out[$pk]) ? $out[$pk] : 0) + 1; }
	}
	return $out;
}

/* v2.9.71: többnapos rendezvény – a választott (a dealre szóló) háttér minden olyan napon kell, amelyiknek nincs saját háttere:
   a háttér akkor szabad, ha mindegyik ilyen napon szabad (napi foglaltság közül a legnagyobb); null, ha valamelyik nap nem ellenőrizhető */
function cp_portal_bg_taken_all($portal) {
	$days = array((string) $portal->event_date);
	if (function_exists('cp_mday_get') && !empty($portal->event_date)) {
		$md = cp_mday_align(cp_mday_get((int) $portal->deal_id), (string) $portal->event_date);
		if ($md) { $days = array(); foreach ($md as $x) { if ($x['bg'] === '') { $days[] = $x['day']; } } }
	}
	$out = array();
	foreach ($days as $d) {
		$t = cp_portal_bg_taken($d, $portal->deal_id, cp_portal_bg_win($portal, $d));
		if ($t === null) { return null; }
		foreach ($t as $k => $n) { $out[$k] = max($out[$k] ?? 0, $n); }
	}
	return $out;
}

/* v2.9.232: a portál saját rendezvényének időablaka egy adott napon: a kitöltött menetrend (a rendezvény napján),
   különben a deal kezdése + óraszáma (többnapos rendezvénynél a nap saját értékei); array(0, 0) helyett null, ha nincs adat */
function cp_portal_bg_win($portal, $day) {
	if (!function_exists('cp_bgw_make')) { return null; }
	if ($day === (string) $portal->event_date) {
		$a = cp_portal_answers($portal->id);
		$w = cp_bgw_sched(isset($a['schedule']) ? $a['schedule'] : null);
		if ($w) { return $w; }
	}
	$sm = $portal->sm;
	if (!empty($sm['days']) && is_array($sm['days'])) {
		foreach ($sm['days'] as $x) { if (isset($x['d']) && $x['d'] === $day) { return cp_bgw_make((string) ($x['start'] ?? ''), $x['hours'] ?? 0); } }
	}
	return cp_bgw_make(isset($sm['start']) ? (string) $sm['start'] : '', isset($sm['hours']) ? $sm['hours'] : 0);
}

/* a panel háttérlistája a portálon nem választható hátterek nélkül (beállítás: bg_exclude, alapból Fehér, Zöld) */
function cp_portal_bg_list() {
	$o = cp_portal_opts();
	$skip = array_flip(array_map('cp_panel_lc', cp_panel_lines($o['bg_exclude'])));
	return array_values(array_filter(cp_panel_bg_list(), function ($b) use ($skip) { return !isset($skip[cp_panel_lc($b['name'])]); }));
}

/* választható hátterek a portálon: array(name, img, free) – csak a szabadok (+ a jelenlegi választás, ha közben foglalt lett) */
function cp_portal_bg_options($portal, $current = '') {
	$taken = cp_portal_bg_taken_all($portal); /* v2.9.71: minden napra */
	$unknown = $taken === null;
	$out = array();
	foreach (cp_portal_bg_list() as $b) {
		$k = cp_panel_lc($b['name']);
		$free = $unknown || !isset($taken[$k]) || $taken[$k] < (int) $b['qty'];
		$cur = $current !== '' && cp_panel_lc($current) === $k;
		if (!$free && !$cur) { continue; }
		$out[] = array('name' => $b['name'], 'img' => (string) $b['img'], 'free' => $free, 'cur' => $cur);
	}
	return array('list' => $out, 'unknown' => $unknown);
}

/* mentés előtti ellenőrzés: létező és aznap szabad háttér; a lista szerinti pontos nevet adja vissza */
function cp_portal_bg_check($portal, $name) {
	if (!cp_portal_bg_enabled($portal)) { return new WP_Error('invalid', 'Ehhez a szolgáltatáshoz nem tartozik háttér.'); }
	$k = cp_panel_lc($name);
	foreach (cp_portal_bg_list() as $b) {
		if (cp_panel_lc($b['name']) !== $k) { continue; }
		$taken = cp_portal_bg_taken_all($portal); /* v2.9.71: minden napra */
		if (is_array($taken) && isset($taken[$k]) && $taken[$k] >= (int) $b['qty']) {
			return new WP_Error('invalid', 'Ez a háttér a rendezvény (egyik) napjára már foglalt – válassz másikat.');
		}
		return $b['name'];
	}
	return new WP_Error('invalid', 'Ismeretlen háttér.');
}
