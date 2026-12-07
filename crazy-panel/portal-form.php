<?php
/* Ügyfélportál – adatlap: mentés mezőnként, állapot, zárolás, szerződéses lépcső
 *   a) szerződéshez szükséges adatok – azonnal kötelező; „Mehet a szerződés” jelzés a panelen + Pumble
 *   b) a rendezvény részletei – a határidőig (rendezvény − 5 nap; késői szerződésnél a meglévő szabály)
 *   c) háttér és fotósablon – nem kötelező, a határidőig módosítható */

if (!defined('ABSPATH')) { exit; }

/* v1 = a szerződés aláírása után automatikusan jött létre; v2 = kézzel kiküldve, a szerződés előtt */
function cp_portal_flow($portal) {
	return isset($portal->flow) && $portal->flow === 'v2' ? 'v2' : 'v1';
}

/* le van-e zárva az ügyfél előtt (határidő után, vagy lezárt portál) */
function cp_portal_lock_ts($portal) { $ev = (string) $portal->event_date; return preg_match('/^\d{4}-\d{2}-\d{2}$/', $ev) ? cp_portal_local_ts(cp_portal_ymd_add($ev, 1), '00:00') : PHP_INT_MAX; }
function cp_portal_locked($portal) {
	$di = cp_portal_deadline_info($portal);
	if (!$di) { return false; }
	/* 2026-11-28 (a felhasználó kérése): a határidő után is kitölthető (last minute megrendelés) – csak a rendezvény napja után zárul;
	   a határidő utáni változás továbbra is „módosítva” jelölést kap (changed_late_at) */
	return time() >= cp_portal_lock_ts($portal) || $portal->status !== 'aktiv';
}

function cp_portal_status_of($done, $total, $changed_late) {
	if ($changed_late) { return 'modositva'; }
	return $done >= $total ? 'kesz' : 'hianyos';
}

function cp_portal_status_label($st) {
	$l = array('hianyos' => 'Hiányos', 'kesz' => 'Kész', 'modositva' => 'Módosítva');
	return isset($l[$st]) ? $l[$st] : $st;
}

/* az állapot újraszámolása; ha változott, Salesmate-visszaírás a sorba */
function cp_portal_recompute($portal, $extra = array()) {
	$flow = cp_portal_flow($portal);
	$answers = cp_portal_answers($portal->id);
	$total = cp_portal_required_total(null, $flow);
	$done = $total - count(cp_portal_missing($answers, null, $flow, $portal));
	$ctotal = cp_portal_required_total('a', $flow);
	$cdone = $ctotal - count(cp_portal_missing($answers, 'a', $flow, $portal));
	$st = cp_portal_state($portal->id);
	$changed_late = !empty($extra['changed_late_at']) || !empty($st->changed_late_at);
	$status = cp_portal_status_of($done, $total, $changed_late);
	$data = array_merge(array('required_done' => $done, 'status' => $status, 'contract_done' => $cdone), $extra);
	cp_portal_state_put($portal->id, $data);
	if ($status !== $st->status) {
		cp_portal_sm_queue($portal->deal_id, 'status', $status);
	}
	return array('required_done' => $done, 'required_total' => $total, 'status' => $status, 'contract_done' => $cdone, 'contract_total' => $ctotal);
}

/* Egy mező mentése. $by: ugyfel | iroda | rendszer
 * Visszatér: array(value, required_done, required_total, status, saved_at) vagy WP_Error. */
function cp_portal_save_field($portal, $key, $raw, $by) {
	$rows = cp_portal_answer_rows($portal->id);
	$answers = array();
	foreach ($rows as $k => $r) { $answers[$k] = $r['value']; }
	$v = cp_portal_validate($key, $raw, $answers);
	if (is_wp_error($v)) { return $v; }
	$new = $v['value'];
	if ($by === 'ugyfel' && cp_portal_locked($portal)) {
		return new WP_Error('locked', 'A rendezvény már lezajlott, az adatlap nem módosítható. Változás esetén írj nekünk.', array('status' => 423));
	}
	$old = isset($answers[$key]) ? $answers[$key] : null;
	if ($key === 'retention_consent' && $old !== null && $new !== null && !empty($old['given']) === !empty($new['given'])) {
		$new = $old; // a hozzájárulás időpontja csak tényleges változáskor frissül
	}
	if ($key === 'background' && $new !== null && $new !== $old) {
		$chk = cp_portal_bg_check($portal, $new);
		if (is_wp_error($chk)) { return $chk; }
		$new = $chk;
	}
	$saved_at = time();
	if (wp_json_encode($old) === wp_json_encode($new)) {
		$st = cp_portal_state($portal->id);
		return array('value' => $new, 'required_done' => (int) $st->required_done, 'required_total' => cp_portal_required_total(null, cp_portal_flow($portal)), 'status' => $st->status, 'saved_at' => $saved_at, 'unchanged' => true);
	}
	if ($key === 'event_days' && is_array($new)) {
		/* v2.9.78: csak a portál (a deal) napjai – a dátumot az iroda adja, az ügyfél nem vehet fel újat */
		$md = cp_portal_mdays($portal);
		if (!$md) { return new WP_Error('invalid', 'Ennél a rendezvénynél nincsenek külön napok – a menetrendet a fenti mezőben add meg.'); }
		$new = array_intersect_key($new, array_flip(array_column($md, 'd')));
		if (!$new) { $new = null; }
		if (wp_json_encode($old) === wp_json_encode($new)) { $st = cp_portal_state($portal->id); return array('value' => $new, 'required_done' => (int) $st->required_done, 'required_total' => cp_portal_required_total(null, cp_portal_flow($portal)), 'status' => $st->status, 'saved_at' => $saved_at, 'unchanged' => true); }
	}
	cp_portal_answer_put($portal->id, $key, $new, $by);
	$log_id = cp_portal_log_add($portal->id, $key, $old, $new, $by);
	/* v2.9.78: az 1. nap menetrendje a „menetrend” (és a dátum) válasza is – az egynapos logika (szerződés, érkezés, időtartam) erre épül */
	if ($key === 'event_days' && is_array($new) && ($md = cp_portal_mdays($portal))) {
		$d1 = $md[0]['d'];
		if (!empty($new[$d1]['start']) && !empty($new[$d1]['end'])) { cp_portal_save_field($portal, 'schedule', array('start' => $new[$d1]['start'], 'end' => $new[$d1]['end']), $by); }
		$ans = cp_portal_answers($portal->id);
		if (empty($ans['event_date'])) { cp_portal_save_field($portal, 'event_date', $d1, $by); }
	}

	$fields = cp_portal_fields();
	$extra = array();
	$di = cp_portal_deadline_info($portal);
	if ($di && time() >= $di['deadline'] && $key !== 'retention_consent') {
		// határidő utáni módosítás → „módosítva” állapot, MÓDOSÍTVA címke, late_change Pumble a következő futáskor
		$extra['changed_late_at'] = cp_portal_db_now();
	}
	$st = cp_portal_state($portal->id);
	if ($fields[$key]['stage'] === 'a' && !empty($st->contract_ready_at)) {
		// a „mehet a szerződés” jelzés után módosult szerződéses adat
		$extra['contract_changed_at'] = cp_portal_db_now();
	}
	$res = cp_portal_recompute($portal, $extra);

	/* 2026-12-07: ha az ügyfél ide-oda kattintgat („egyedi” ↔ más), a Pumble-jelzés portálonként 24 órán belül csak egyszer megy */
	if ($key === 'template_mode' && $new === 'custom' && $old !== 'custom' && $by === 'ugyfel' && !get_transient('cp_pt_ctpl_' . (int) $portal->id)) {
		set_transient('cp_pt_ctpl_' . (int) $portal->id, 1, DAY_IN_SECONDS);
		$pp = $portal;
		cp_portal_defer(function () use ($pp) { cp_portal_pumble_custom_tpl($pp); });
	}
	if ($key === 'guests_type_dress') {
		$og = is_array($old) && isset($old['guests']) ? (int) $old['guests'] : 0;
		$gi = cp_portal_guests_info($portal, cp_portal_answers($portal->id));
		if ($by === 'ugyfel' && $gi['diff'] && $gi['chosen'] !== $og) {
			$pp = $portal;
			cp_portal_defer(function () use ($pp, $gi) { cp_portal_pumble_guests($pp, $gi); });
		}
	}
	if ($key === 'venue_address' || $key === 'venue_room') {
		cp_portal_sm_queue($portal->deal_id, 'venue', cp_portal_venue_text(cp_portal_answers($portal->id)));
	}
	if ($key === 'background') {
		/* v1.92: ha a dealen már van (a kollégák által rögzített) háttér, az ügyfél választása – a „Később döntök” is – nem írja felül:
		   eltérésnél a kollégák jelzést kapnak, és ők döntenek. Az iroda (panel) módosítása továbbra is beíródik. */
		$dbg = cp_portal_deal_bg($portal);
		if ($by === 'ugyfel' && $dbg !== '') {
			if ($new !== null && (string) $new !== '' && cp_panel_lc((string) $new) !== cp_panel_lc($dbg)) {
				$pp = $portal; $nv = (string) $new;
				cp_portal_defer(function () use ($pp, $dbg, $nv) { cp_portal_pumble_bg_diff($pp, $dbg, $nv); });
			}
		} elseif ($by === 'ugyfel' && $new !== null && (string) $new !== '' && function_exists('cp_portal_bg_taken') && cp_portal_bg_taken($portal->event_date, $portal->deal_id) === null) {
			/* v1.99.1: a foglaltság most nem ellenőrizhető → nem írjuk a dealre (dupla foglalás veszélye), a kollégák egyeztetik */
			$pp = $portal; $nv = (string) $new;
			cp_portal_defer(function () use ($pp, $nv) { if (function_exists('cp_portal_pumble')) { cp_portal_pumble('🎨 ' . cp_portal_pumble_head($pp) . ': az ügyfél a(z) „' . $nv . '” hátteret választotta, de a foglaltságot most nem lehetett ellenőrizni – nézzétek meg, szabad-e, és rögzítsétek a dealen.'); } });
		} else {
			cp_portal_sm_queue($portal->deal_id, 'bg', (string) $new);
		}
	}
	return array_merge($res, array('value' => $new, 'saved_at' => $saved_at, 'log_id' => $log_id));
}

/* „Mehet a szerződés”: a szerződéshez szükséges adatok beküldése (ügyfél gombja, vagy az óránkénti tartalék).
 * Első alkalommal, illetve ha a jelzés óta módosult valami, Pumble-értesítés megy a portál webhookjára. */
function cp_portal_contract_submit($portal, $by = 'ugyfel') {
	$flow = cp_portal_flow($portal);
	$answers = cp_portal_answers($portal->id);
	$miss = cp_portal_missing($answers, 'a', $flow === 'v1' ? 'v2' : $flow);
	if ($miss) { return array('ok' => false, 'missing' => $miss); }
	$st = cp_portal_state($portal->id);
	$first = empty($st->contract_ready_at);
	$changed = !$first && !empty($st->contract_changed_at);
	if ($first || $changed) {
		cp_portal_state_put($portal->id, array('contract_ready_at' => cp_portal_db_now(), 'contract_changed_at' => null));
		$type = $first ? 'contract_ready' : 'contract_update:' . time();
		cp_portal_notify_once($portal, $type, 'pumble', function () use ($portal, $first) { return cp_portal_pumble_contract($portal, $first); });
	}
	$res = cp_portal_recompute($portal);
	return array_merge($res, array('ok' => true, 'first' => $first, 'changed' => $changed));
}

/* „Kész” gomb: csak akkor sikeres, ha minden kötelező megvan */
function cp_portal_complete($portal) {
	$flow = cp_portal_flow($portal);
	$answers = cp_portal_answers($portal->id);
	$miss = cp_portal_missing($answers, null, $flow, $portal);
	if ($miss) { return array('ok' => false, 'missing' => $miss); }
	$st = cp_portal_state($portal->id);
	if ($flow === 'v2' && empty($st->contract_ready_at)) { cp_portal_contract_submit($portal); }
	$first = empty($st->completed_at);
	$res = cp_portal_recompute($portal, array('completed_at' => cp_portal_db_now()));
	if ($first) {
		cp_portal_notify_once($portal, 'completed', 'email', function () use ($portal) { return cp_portal_send_client_mail($portal, 'completed'); });
		cp_portal_sm_queue($portal->deal_id, 'note', 'Adatlap kitöltve (ügyfélportál)');
		$did = (int) $portal->deal_id; if (function_exists('cp_portal_defer')) { cp_portal_defer(function () use ($did) { cp_af_move($did); }); } else { cp_af_move($did); }
	}
	return array_merge($res, array('ok' => true, 'first' => $first));
}

/* „Név, cím – terem” a Salesmate „Rendezvény helyszíne” mezőbe */
function cp_portal_venue_text($answers) {
	$v = isset($answers['venue_address']) && is_array($answers['venue_address']) ? $answers['venue_address'] : array();
	$parts = array_filter(array(isset($v['name']) ? $v['name'] : '', isset($v['address']) ? $v['address'] : ''));
	$s = implode(', ', $parts);
	if (!empty($answers['venue_room']) && is_string($answers['venue_room'])) { $s .= ($s !== '' ? ' – ' : '') . $answers['venue_room']; }
	return $s;
}

/* a /form válasz (és az oldalba ágyazott kezdőadat) */
function cp_portal_form_payload($portal) {
	$flow = cp_portal_flow($portal);
	$rows = cp_portal_answer_rows($portal->id);
	$answers = array();
	$meta = array();
	foreach ($rows as $k => $r) { $answers[$k] = $r['value']; $meta[$k] = array('by' => $r['by'], 'at' => $r['at']); }
	$st = cp_portal_state($portal->id);
	$di = cp_portal_deadline_info($portal);
	return array(
		'answers' => (object) $answers,
		'meta' => (object) $meta,
		'prefill' => cp_portal_prefill($portal),
		'missing' => (object) cp_portal_missing($answers, null, $flow, $portal),
		'flow' => $flow,
		'state' => array(
			'required_done' => (int) $st->required_done, 'required_total' => cp_portal_required_total(null, $flow), 'status' => $st->status, 'completed_at' => cp_portal_db_ts($st->completed_at),
			'contract_done' => (int) $st->contract_done, 'contract_total' => cp_portal_required_total('a', $flow), 'contract_ready_at' => cp_portal_db_ts($st->contract_ready_at), 'contract_changed_at' => cp_portal_db_ts($st->contract_changed_at),
		),
		'deadline' => $di ? array('ts' => $di['deadline'], 'text' => $di['text'], 'late' => $di['late']) : null,
		'locked' => cp_portal_locked($portal),
	);
}

/* előtöltés a Salesmate-ből (a mentéssel válik válasszá): dátum, kezdés és vége, szolgáltatás, a kapcsolattartó adatai */
function cp_portal_prefill($portal) {
	$sm = $portal->sm;
	$out = array();
	$start = isset($sm['start']) ? (string) $sm['start'] : '';
	if (cp_portal_time_ok($start)) {
		$sch = array('start' => $start);
		$h = isset($sm['hours']) ? (float) $sm['hours'] : 0;
		if ($h > 0) {
			$e = (cp_portal_minutes($start) + (int) round($h * 60)) % 1440;
			$sch['end'] = sprintf('%02d:%02d', floor($e / 60), $e % 60);
		}
		$out['schedule'] = $sch;
	}
	if (!empty($portal->event_date)) { $out['event_date'] = (string) $portal->event_date; }
	$name = isset($sm['name']) ? (string) $sm['name'] : '';
	$email = isset($sm['email']) ? (string) $sm['email'] : '';
	$phone = isset($sm['phone']) ? (string) $sm['phone'] : '';
	if ($name !== '' || $email !== '' || $phone !== '') {
		$out['client_private'] = array_filter(array('name' => $name, 'email' => $email, 'phone' => $phone));
		$out['client_company'] = array_filter(array('contact_name' => $name, 'contact_email' => $email, 'contact_phone' => $phone, 'billing_email' => $email));
	}
	$gu = cp_portal_orig_guests($portal);
	if ($gu > 0) { $out['guests_type_dress'] = array('guests' => $gu); }
	/* v1.92: a dealen már rögzített háttér és helyszín – az ügyfelet ne kérdezzük újra */
	$bg = cp_portal_bg_real(isset($sm['bg']) ? (string) $sm['bg'] : '');
	if ($bg !== '') { $out['background'] = $bg; }
	$ven = isset($sm['venue']) ? trim((string) $sm['venue']) : '';
	if ($ven !== '') { $out['venue_address'] = cp_portal_venue_split($ven); }
	return (object) $out;
}
/* v2.9.78: többnapos rendezvény napjai a portálhoz – csak ha az iroda a panelben napokat adott a dealhez (≥ 2 nap), különben üres
   (az egynapos portál semmit nem változik). Napok: d, start, end (a nap saját kezdése / óraszáma, különben a foglalásé), venue, guests (a nap felülírása). */
function cp_portal_mdays($portal) {
	if (empty($portal->deal_id) || empty($portal->event_date) || !function_exists('cp_mday_get') || !function_exists('cp_mday_align')) { return array(); }
	static $mem = array();
	$k = (int) $portal->deal_id . '|' . $portal->event_date;
	if (isset($mem[$k])) { return $mem[$k]; }
	$sm = is_array($portal->sm ?? null) ? $portal->sm : (array) ($portal->sm ?? array());
	$st = isset($sm['start']) && cp_portal_time_ok((string) $sm['start']) ? (string) $sm['start'] : '';
	$hr = isset($sm['hours']) ? (float) $sm['hours'] : 0;
	$out = array();
	foreach (cp_mday_align(cp_mday_get((int) $portal->deal_id), (string) $portal->event_date) as $x) {
		$s = $x['start_t'] !== '' ? $x['start_t'] : $st;
		$h = $x['hours'] !== null ? (float) $x['hours'] : $hr;
		$e = $s !== '' && $h > 0 ? sprintf('%02d:%02d', intdiv((cp_portal_minutes($s) + (int) round($h * 60)) % 1440, 60), (cp_portal_minutes($s) + (int) round($h * 60)) % 60) : '';
		$out[] = array('d' => $x['day'], 'start' => $s, 'end' => $e, 'hours' => $h, 'venue' => (string) $x['venue'], 'guests' => $x['guests'] !== null ? (int) $x['guests'] : '');
	}
	return $mem[$k] = $out;
}

/* a deal egysoros helyszíne → portál „név” + „pontos cím” (ha az első tag nem cím, az a név) */
function cp_portal_venue_split($v) {
	$v = trim(preg_replace('/\s+/u', ' ', (string) $v));
	$parts = array_map('trim', explode(',', $v, 2));
	if (count($parts) === 2 && $parts[0] !== '' && $parts[1] !== '' && !preg_match('/\d/', $parts[0])) { return array('name' => mb_substr($parts[0], 0, 200), 'address' => mb_substr($parts[1], 0, 200)); }
	return array('address' => mb_substr($v, 0, 200));
}
/* v1.92: a dealen rögzített háttér (a portál pillanatképe szerint) – csak ha valódi, a háttérlistában szereplő háttér
   (a Salesmate „Még nem tudom” és hasonló helykitöltő értékei nem számítanak rögzítettnek) */
function cp_portal_deal_bg($portal) {
	$sm = is_array($portal->sm ?? null) ? $portal->sm : (array) ($portal->sm ?? array());
	return cp_portal_bg_real(isset($sm['bg']) ? (string) $sm['bg'] : '');
}
/* a háttérlista szerinti pontos név, vagy '' ha nem valódi háttér */
function cp_portal_bg_real($name) {
	$name = trim((string) $name);
	if ($name === '' || !function_exists('cp_portal_bg_list')) { return ''; }
	$k = cp_panel_lc($name);
	foreach (cp_portal_bg_list() as $b) { if (cp_panel_lc($b['name']) === $k) { return (string) $b['name']; } }
	return '';
}

/* ------------------------------------------------------------ létszám: az ajánlatkérésben (Salesmate) szereplő vs. a megadott */

function cp_portal_orig_guests($portal) {
	$g = isset($portal->sm['guests']) ? preg_replace('/[^0-9]/', '', (string) $portal->sm['guests']) : '';
	$g = (int) $g;
	return $g > 0 && $g <= 5000 ? $g : 0;
}

/* nyomtatós szolgáltatás-e (szelfigép, selfie stand, AI fotózás, AI karikatúra, greenbox) – csak ezeknél számít a létszám.
 * Ha a Salesmate-ből semmi nem derül ki a szolgáltatásról, igennek vesszük. */
function cp_portal_has_print($portal) {
	$sm = $portal->sm;
	if (isset($sm['selfie']) && trim((string) $sm['selfie']) !== '') { return true; }
	$pkg = isset($sm['package']) ? (string) $sm['package'] : '';
	if (preg_match('/szelfi|selfie|green|fotobox|karikat|(^|[^\p{L}])ai([^\p{L}]|$)/iu', $pkg)) { return true; }
	return $pkg === '' && (!isset($sm['spin']) || trim((string) $sm['spin']) === '');
}

/* diff: 0 nincs eltérés, 1 több, -1 kevesebb; nem nyomtatós szolgáltatásnál nincs összevetés */
function cp_portal_guests_info($portal, $answers) {
	$orig = cp_portal_has_print($portal) ? cp_portal_orig_guests($portal) : 0;
	$chosen = isset($answers['guests_type_dress']['guests']) ? (int) $answers['guests_type_dress']['guests'] : 0;
	$diff = $orig > 0 && $chosen > 0 && $chosen !== $orig ? ($chosen > $orig ? 1 : -1) : 0;
	return array('orig' => $orig, 'chosen' => $chosen, 'diff' => $diff);
}

/* ------------------------------------------------------------ időtartam: a foglalt csomag óraszáma vs. a megadott menetrend */

/* a menetrend hossza órában (éjfélen átnyúló zárással), vagy 0 */
function cp_portal_schedule_hours($sch) {
	if (!is_array($sch) || empty($sch['start']) || empty($sch['end']) || !cp_portal_time_ok($sch['start']) || !cp_portal_time_ok($sch['end'])) { return 0; }
	$s = cp_portal_minutes($sch['start']);
	$e = cp_portal_minutes($sch['end']);
	if ($e <= $s) { $e += 1440; }
	return round(($e - $s) / 60, 2);
}

function cp_portal_hours_text($h) {
	return rtrim(rtrim(number_format((float) $h, 2, ',', ''), '0'), ',') . ' óra';
}

/* melléknévként: „4 órás” */
function cp_portal_hours_adj($h) {
	return rtrim(rtrim(number_format((float) $h, 2, ',', ''), '0'), ',') . ' órás';
}

/* array(pkg => a foglalás szerinti óra (0 = nem ismert), chosen => a megadott óra (0 = nincs), diff => eltér-e) */
function cp_portal_duration_info($portal, $answers) {
	$pkg = isset($portal->sm['hours']) ? (float) $portal->sm['hours'] : 0;
	$chosen = cp_portal_schedule_hours(isset($answers['schedule']) ? $answers['schedule'] : null);
	return array('pkg' => $pkg, 'chosen' => $chosen, 'diff' => $pkg > 0 && $chosen > 0 && abs($chosen - $pkg) >= 0.25);
}

/* ------------------------------------------------------------ v2.9.313: „Adatlap kitöltve” szakasz
 * Ha az ügyfél kitöltötte az adatlapot, és a deal az „Adatlap kiküldve” szakaszban áll, átlép az „Adatlap kitöltve” szakaszba
 * (Salesmate-ben is). Későbbi szakaszból soha nem lép vissza. Kapcsoló: cp_af_on = '1' (bekapcsolás, amikor a szakasz a
 * Salesmate-pipeline-ban is létezik). Negyedóránként pótló kör is fut (pl. ha a Salesmate épp nem volt elérhető). */
function cp_af_from() { return 'Adatlap kiküldve'; }
function cp_af_to() { return 'Adatlap kitöltve'; }
function cp_af_move($deal_id) {
	if (get_option('cp_af_on') !== '1' || !function_exists('cp_sm_put_deal')) { return false; }
	global $wpdb; $deal_id = (int) $deal_id; if ($deal_id <= 0) { return false; }
	$D = cp_crm_t('deals');
	$d = $wpdb->get_row($wpdb->prepare("SELECT id, stage, status, pipeline FROM $D WHERE id = %d AND deleted_at IS NULL", $deal_id), ARRAY_A);
	if (!$d || $d['status'] !== 'Open' || cp_panel_lc($d['stage']) !== cp_panel_lc(cp_af_from())) { return false; }
	$body = array('stage' => cp_af_to()); if ((string) $d['pipeline'] !== '') { $body['pipeline'] = (string) $d['pipeline']; }
	$put = cp_sm_put_deal($deal_id, $body);
	if (is_wp_error($put)) { if (function_exists('cp_portal_error_add')) { cp_portal_error_add($deal_id, 'szakaszváltás (Adatlap kitöltve)', $put->get_error_message()); } return false; }
	$wpdb->update($D, array('stage' => cp_af_to()), array('id' => $deal_id));
	if (function_exists('cp_panel_flush_cache')) { cp_panel_flush_cache(); }
	if (function_exists('cp_audit_add')) { cp_audit_add('deal', 'af_move', 'Automatikus szakaszváltás: Adatlap kitöltve', 'deal:' . $deal_id, cp_af_from() . ' → ' . cp_af_to()); }
	return true;
}
function cp_af_sweep($limit = 20) {
	if (get_option('cp_af_on') !== '1') { return 0; }
	global $wpdb; $p = $wpdb->prefix;
	$ids = $wpdb->get_col($wpdb->prepare("SELECT DISTINCT d.id FROM {$p}crazy_portal_portals pp JOIN {$p}crazy_portal_form_state fs ON fs.portal_id = pp.id JOIN " . cp_crm_t('deals') . " d ON d.id = pp.deal_id WHERE fs.completed_at IS NOT NULL AND d.deleted_at IS NULL AND d.status = 'Open' AND d.stage = %s LIMIT %d", cp_af_from(), (int) $limit));
	$n = 0; foreach ((array) $ids as $id) { if (cp_af_move((int) $id)) { $n++; } }
	return $n;
}
add_action('cp_blog_tick', function () {
	if (get_option('cp_af_on') !== '1' || get_transient('cp_af_sweep')) { return; }
	set_transient('cp_af_sweep', 1, 15 * MINUTE_IN_SECONDS);
	cp_af_sweep();
});

