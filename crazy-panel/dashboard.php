<?php
/* =====================================================================
 * Kezdőlap (v1.65) – egy pillantásra: mai teendők, új ajánlatkérések, levelek, közelgő rendezvények,
 * elakadt dealek és a hónap számai. Minden blokk csak annak jelenik meg, akinek az adott fül engedélyezett.
 * Csak a helyi (Salesmate-ből szinkronizált) táblákat olvassa – Salesmate-hívás nélkül, gyors.
 * ===================================================================== */

if (!defined('ABSPATH')) { exit; }

function cp_dash_utc($ts) { return gmdate('Y-m-d H:i:s', $ts); }

add_action('wp_ajax_nopriv_cp_dash_data', 'cp_dash_ajax_data');
add_action('wp_ajax_cp_dash_data', 'cp_dash_ajax_data');
function cp_dash_ajax_data() {
	cp_el_auth();
	if (!cp_panel_can_x('kezdolap')) { cp_el_err('A Kezdőlap nincs engedélyezve a fiókodnak.', 403); }
	global $wpdb;
	$me = function_exists('cp_pu_current') ? cp_pu_current() : null;
	$uid = function_exists('cp_pu_current_id') ? (int) cp_pu_current_id() : 0;
	$sm = $me ? (int) ($me['sm'] ?? 0) : 0;
	$tz = wp_timezone();
	$today = wp_date('Y-m-d');
	$eod = (new DateTime($today . ' 23:59:59', $tz))->getTimestamp();
	$out = array('me' => $me ? (string) $me['n'] : '', 'sm' => $sm, 'today' => $today);
	/* v2.9.101: felhasználónként elrejthetők az értékesítési dobozok (Figyelmet igényel, Új ajánlatkérések) – Saját beállítások */
	$out['nosales'] = $uid && get_option('cp_dash_nosales_' . $uid) ? 1 : 0;
	$crm = function_exists('cp_crm_panel_on') && cp_crm_panel_on() && cp_panel_can_any(array('deals', 'kapcsolatok'));
	$D = $crm ? cp_crm_t('deals') : '';
	$loc = function ($dt) { return function_exists('cp_crm_local') ? cp_crm_local($dt) : (string) $dt; };

	/* 1. teendők: Salesmate-tevékenységek (a saját felhasználómhoz rendelve) + a Feladatok kártyái (rám osztva)
	 * v1.68: a Kezdőlapról elrejtettek kimaradnak; a régi lejártak is jönnek (a felület külön csoportba teszi) */
	$todo = array();
	$hid = array_flip(cp_dash_hidden($uid));
	/* v2.9.48: felhasználónként kikapcsolható (pl. a fióktulajdonos nevén lévő régi Salesmate-tevékenységek) – a Salesmate-et nem érinti */
	if ($crm && $sm && !get_option('cp_dash_noact_' . (int) $uid)) {
		$A = cp_crm_t('activities');
		foreach ((array) $wpdb->get_results($wpdb->prepare("SELECT a.id, a.title, a.type, a.due_at, a.related_id, d.title dt FROM $A a LEFT JOIN $D d ON d.id = a.related_id AND d.deleted_at IS NULL
			WHERE a.deleted_at IS NULL" . (function_exists('cp_crm_act_hide_sql') ? cp_crm_act_hide_sql('a.') : '') . " AND (a.completed IS NULL OR a.completed = 0) AND a.owner_id = %d AND a.due_at IS NOT NULL AND a.due_at <= %s ORDER BY a.due_at DESC LIMIT 600", $sm, cp_dash_utc($eod)), ARRAY_A) as $r) {
			if (isset($hid['act:' . $r['id']])) { continue; }
			$todo[] = array('k' => 'act', 'id' => (int) $r['id'], 't' => (string) $r['title'], 'ty' => (string) $r['type'], 'due' => $loc($r['due_at']), 'deal' => (int) $r['related_id'], 'dt' => (string) $r['dt']);
		}
	}
	if ($uid && cp_panel_can_x('feladatok') && function_exists('cp_kb_db_ok') && cp_kb_db_ok()) {
		$B = cp_kb_t('boards'); $Cd = cp_kb_t('cards');
		foreach ((array) $wpdb->get_results($wpdb->prepare("SELECT c.id, c.title, c.due, b.name bn FROM $Cd c JOIN $B b ON b.id = c.board_id AND b.deleted_at IS NULL AND (b.kind <> 'personal' OR b.owner_uid = %d)
			WHERE c.archived_at IS NULL AND c.done = 0 AND FIND_IN_SET(%d, c.assignees) AND (c.due IS NULL OR c.due <= %s) ORDER BY c.due IS NULL, c.due, c.id DESC LIMIT 200", $uid, $uid, wp_date('Y-m-d', time() + 60 * DAY_IN_SECONDS)) /* v2.9.314: a későbbi határidősek is (60 napig) – „Közelgő határidők” csoport */, ARRAY_A) as $r) {
			if (isset($hid['card:' . $r['id']])) { continue; }
			$todo[] = array('k' => 'card', 'id' => (int) $r['id'], 't' => (string) $r['title'], 'due' => (string) $r['due'], 'bn' => (string) $r['bn']);
		}
	}
	$out['todo'] = $crm || cp_panel_can_x('feladatok') ? $todo : null;
	$out['todo_need_sm'] = $crm && $uid && !$sm;

	/* 2. új ajánlatkérések: az elmúlt 7 nap nyitott dealjei + a még párosítatlan webes megkeresések */
	if ($crm) {
		$rows = (array) $wpdb->get_results($wpdb->prepare("SELECT d.id, d.title, d.stage, d.owner_id, d.created_at, d.event_d, d.value FROM $D d WHERE d.deleted_at IS NULL AND d.status = 'Open' AND d.created_at >= %s ORDER BY d.created_at DESC LIMIT 25", cp_dash_utc(time() - 7 * DAY_IN_SECONDS)), ARRAY_A);
		$out['new'] = array_map(function ($r) use ($loc) { return array('id' => (int) $r['id'], 't' => (string) $r['title'], 'st' => (string) $r['stage'], 'own' => (int) $r['owner_id'], 'on' => cp_crm_user_name($r['owner_id']), 'at' => $loc($r['created_at']), 'ev' => (string) $r['event_d']); }, $rows);
		$out['leads'] = 0;
		if (function_exists('cp_lead_db_ok') && cp_lead_db_ok() && cp_panel_can_x('deals')) {
			$out['leads'] = (int) $wpdb->get_var($wpdb->prepare('SELECT COUNT(*) FROM ' . cp_lead_t() . " WHERE status <> 'spam' AND deal_id IS NULL AND created_at >= %s", cp_dash_utc(time() - 7 * DAY_IN_SECONDS)));
		}
	}

	/* 3. levelek: olvasatlan / kiosztatlan nyitott szálak és a nekem kiosztottak */
	if (cp_panel_can_x('mail') && function_exists('cp_mail_db_ok') && cp_mail_db_ok()) {
		$T = cp_mail_t('threads');
		$base = "status = 'open' AND folder = 'inbox'";
		$un = '(seen_at IS NULL OR seen_at < last_at)';
		$pick = 'SELECT id, subject, contact_name, contact_email, snippet, last_at, assignee_uid, deal_id, seen_at FROM ' . $T;
		$fmt = function ($r) use ($loc) { return array('id' => (int) $r['id'], 's' => (string) $r['subject'], 'c' => (string) ($r['contact_name'] !== '' ? $r['contact_name'] : $r['contact_email']), 'sn' => html_entity_decode((string) $r['snippet'], ENT_QUOTES | ENT_HTML5, 'UTF-8'), 'at' => $loc($r['last_at']), 'un' => empty($r['seen_at']) || $r['seen_at'] < $r['last_at'] ? 1 : 0, 'as' => (int) $r['assignee_uid']); };
		$out['mail'] = array(
			/* v2.9.58: ugyanaz a szám, mint a Levelezés-számlálóé – a közös 30 mp-es gyorsítótárból */
			'unread' => function_exists('cp_nt_mail_unread') ? cp_nt_mail_unread() : (int) $wpdb->get_var("SELECT COUNT(*) FROM $T WHERE $base AND $un"),
			'unassigned' => (int) $wpdb->get_var("SELECT COUNT(*) FROM $T WHERE $base AND assignee_uid IS NULL"),
			'mine_n' => $uid ? (int) $wpdb->get_var($wpdb->prepare("SELECT COUNT(*) FROM $T WHERE $base AND assignee_uid = %d", $uid)) : 0,
			'mine' => $uid ? array_map($fmt, (array) $wpdb->get_results($wpdb->prepare("$pick WHERE $base AND assignee_uid = %d ORDER BY $un DESC, last_at DESC LIMIT 6", $uid), ARRAY_A)) : array(),
			'waiting' => array_map($fmt, (array) $wpdb->get_results("$pick WHERE $base AND assignee_uid IS NULL ORDER BY $un DESC, last_at DESC LIMIT 6", ARRAY_A)),
		);
	}

	/* 4. közelgő rendezvények (14 nap) – az ügyfélportál kitöltöttségével; 5. elakadt dealek; 6. a hónap számai */
	if ($crm) {
		/* v2.9.71: többnapos rendezvény: minden közelgő napja külön sor, a nap saját kezdésével és helyszínével („2/3. nap”) */
		$to14 = wp_date('Y-m-d', time() + 14 * DAY_IN_SECONDS);
		$mor = function_exists('cp_mday_or_ids') ? cp_mday_or_ids($today, $to14) : '';
		$ev = (array) $wpdb->get_results($wpdb->prepare("SELECT d.id, d.title, d.event_d, d.start_at, d.venue, d.service, d.package, d.status, d.stage, d.paid, d.operator FROM $D d WHERE d.deleted_at IS NULL AND d.status IN ('Open', 'Won') AND (d.event_d BETWEEN %s AND %s", $today, $to14) . $mor . ') ORDER BY d.event_d, d.start_at LIMIT 60', ARRAY_A);
		if (function_exists('cp_mday_rows_days')) { $ev = array_slice(cp_mday_rows_days($ev, $today, $to14), 0, 40); }
		$pm = array();
		if ($ev && function_exists('cp_portal_panel_map') && function_exists('cp_portal_db_ready') && cp_portal_db_ready()) {
			$pm = (array) cp_portal_panel_map(array_map(function ($r) { return (string) $r['id']; }, $ev));
		}
		$out['events'] = array_map(function ($r) use ($pm, $loc) {
			$p = isset($pm[(string) $r['id']]) ? (array) $pm[(string) $r['id']] : null;
			return array('id' => (int) $r['id'], 't' => (string) $r['title'], 'd' => (string) ($r['day'] ?? $r['event_d']), 'tm' => isset($r['tm']) ? (string) $r['tm'] : ($r['start_at'] ? substr($loc($r['start_at']), 11, 5) : ''), 'v' => (string) $r['venue'],
				'dn' => (int) ($r['dn'] ?? 0), 'dof' => (int) ($r['dof'] ?? 0), /* v2.9.71 */
				'svc' => (string) ($r['package'] !== '' ? $r['package'] : $r['service']), 'st' => (string) $r['status'], 'stage' => (string) $r['stage'], 'paid' => (string) $r['paid'], 'op' => (string) $r['operator'],
				'p' => $p ? array('done' => (int) ($p['done'] ?? 0), 'total' => (int) ($p['total'] ?? 0), 'st' => (string) ($p['st'] ?? '')) : null);
		}, $ev);
		/* v2.9.122: rohadás a panel szabályai szerint (cp_crm_rot) – a nyitott és a megnyert, de még „Rendezvény lement”-ben álló deal-ek közül */
		$cand = (array) $wpdb->get_results("SELECT d.id, d.title, d.stage, d.status, d.owner_id, d.event_d, d.event_end_d, d.created_at, d.last_comm_at, (SELECT MAX(h.at) FROM " . cp_crm_t('history') . " h WHERE h.deal_id = d.id AND h.field = 'stage') stage_at, " . (function_exists('cp_crm_lastout_sql') ? cp_crm_lastout_sql() : 'NULL') . " last_out FROM $D d WHERE d.deleted_at IS NULL AND d.status = 'Open' LIMIT 3000", ARRAY_A);
		$nowL = wp_date('Y-m-d H:i'); $rot = array();
		foreach ($cand as $r) { list($ra, $rw) = function_exists('cp_crm_rot') ? cp_crm_rot($r) : array('', 0); if ($ra !== '' && $ra <= $nowL) { $r['_rot'] = $ra; $r['_rw'] = $rw; $rot[] = $r; } }
		usort($rot, function ($a, $b) use ($sm) { return ((int) ($b['owner_id'] == $sm) - (int) ($a['owner_id'] == $sm)) ?: strcmp($a['_rot'], $b['_rot']); });
		$out['stale_n'] = count($rot);
		$out['stale'] = array_map(function ($r) use ($loc) { return array('id' => (int) $r['id'], 't' => (string) $r['title'], 'st' => (string) $r['stage'], 'own' => (int) $r['owner_id'], 'on' => cp_crm_user_name($r['owner_id']), 'rot' => (string) $r['_rot'], 'lc' => $loc($r['last_comm_at'])); }, array_slice($rot, 0, 12));
		$m0 = (new DateTime(wp_date('Y-m-01') . ' 00:00:00', $tz))->getTimestamp();
		$k = $wpdb->get_row($wpdb->prepare("SELECT
			SUM(status = 'Open') o_n, SUM(IF(status = 'Open', value, 0)) o_v,
			SUM(status = 'Won' AND closed_at >= %s) w_n, SUM(IF(status = 'Won' AND closed_at >= %s, value, 0)) w_v,
			SUM(created_at >= %s) c_n, SUM(status = 'Lost' AND closed_at >= %s) l_n
			FROM $D WHERE deleted_at IS NULL", cp_dash_utc($m0), cp_dash_utc($m0), cp_dash_utc($m0), cp_dash_utc($m0)), ARRAY_A);
			/* a hónap rendezvényei: „Szerződés aláírva” és az utána következő szakaszok (signed_stages) + minden Megnyert deal, a kezdő nap szerint; szakaszonkénti bontással */
			$sigL = array_values(array_filter(array_map('mb_strtolower', cp_panel_lines(cp_panel_opts()['signed_stages']))));
			$k['e_n'] = 0; $k['e_v'] = 0; $k['e_kf'] = 0; $k['e_nl'] = 0; $k['e_vl'] = 0; $by = array();
			$ph = $sigL ? implode(',', array_fill(0, count($sigL), '%s')) : "''";
			$rs = (array) $wpdb->get_results($wpdb->prepare("SELECT stage, status, COUNT(*) n, COALESCE(SUM(value), 0) v, COALESCE(SUM(km_fee), 0) kf, SUM(event_d >= %s) nl, COALESCE(SUM(IF(event_d >= %s, value, 0)), 0) vl FROM $D WHERE deleted_at IS NULL AND event_d BETWEEN %s AND %s AND (status = 'Won' OR (status = 'Open' AND LOWER(stage) IN ($ph))) GROUP BY stage, status", array_merge(array(wp_date('Y-m-d'), wp_date('Y-m-d'), wp_date('Y-m-01'), wp_date('Y-m-t')), $sigL)), ARRAY_A);
			foreach ($rs as $r) {
				$st = in_array(mb_strtolower((string) $r['stage']), $sigL, true) ? (string) $r['stage'] : 'Megnyert (korábbi szakaszban lezárva)';
				if (!isset($by[$st])) { $by[$st] = array('st' => $st, 'n' => 0, 'v' => 0.0); }
				$by[$st]['n'] += (int) $r['n']; $by[$st]['v'] += (float) $r['v'];
				$k['e_n'] += (int) $r['n']; $k['e_v'] += (float) $r['v']; $k['e_kf'] += (float) $r['kf']; $k['e_nl'] += (int) $r['nl']; $k['e_vl'] += (float) $r['vl'];
			}
			$ord = array_flip(array_map('mb_strtolower', function_exists('cp_crm_stages') ? cp_crm_stages() : array()));
			uasort($by, function ($x, $y) use ($ord) { return ($ord[mb_strtolower($x['st'])] ?? 99) <=> ($ord[mb_strtolower($y['st'])] ?? 99); });
			$out['ev_by'] = array_values($by);
		$out['kpi'] = array('open_n' => (int) $k['o_n'], 'open_v' => (float) $k['o_v'], 'won_n' => (int) $k['w_n'], 'won_v' => (float) $k['w_v'], 'new_n' => (int) $k['c_n'], 'lost_n' => (int) $k['l_n'], 'ev_n' => (int) $k['e_n'], 'ev_v' => (float) $k['e_v'], 'ev_left' => (int) $k['e_nl'], 'ev_left_v' => (float) $k['e_vl'], 'ev_avg' => $k['e_n'] ? max(0, ($k['e_v'] - $k['e_kf']) / $k['e_n']) : 0);
	}
	$out['can'] = array('deals' => cp_panel_can_x('deals'), 'mail' => cp_panel_can_x('mail'), 'feladatok' => cp_panel_can_x('feladatok'), 'naptar' => cp_panel_can_x('naptar'), 'gnaptar' => function_exists('cp_gcal_ok') && cp_panel_can_x('gnaptar'));
	wp_send_json_success($out);
}

/* ------------------------------------------------------------ v1.68: teendők tömegesen (Kész / Későbbre / Elrejtés) */

/* a Kezdőlapról elrejtett teendők (felhasználónként; a Salesmate-ben és a Feladatokban megmaradnak) */
function cp_dash_hidden($uid) {
	if (!$uid) { return array(); }
	$h = get_option('cp_dash_hide_' . (int) $uid, array());
	return is_array($h) ? $h : array();
}

add_action('wp_ajax_nopriv_cp_dash_bulk', 'cp_dash_ajax_bulk');
add_action('wp_ajax_cp_dash_bulk', 'cp_dash_ajax_bulk');
function cp_dash_ajax_bulk() {
	cp_el_auth();
	if (!cp_panel_can_x('kezdolap')) { cp_el_err('A Kezdőlap nincs engedélyezve a fiókodnak.', 403); }
	if ($_SERVER['REQUEST_METHOD'] !== 'POST') { cp_el_err('Hibás kérés.'); }
	global $wpdb;
	$me = function_exists('cp_pu_current') ? cp_pu_current() : null;
	$uid = function_exists('cp_pu_current_id') ? (int) cp_pu_current_id() : 0;
	if (!$uid) { cp_el_err('Ehhez személyes fiókkal kell belépned.', 403); }
	$sm = $me ? (int) ($me['sm'] ?? 0) : 0;
	$op = sanitize_key(wp_unslash($_POST['op'] ?? ''));
	$days = max(1, min(90, (int) ($_POST['days'] ?? 1)));
	if (!in_array($op, array('done', 'later', 'hide'), true)) { cp_el_err('Hibás művelet.'); }
	$items = array_slice(array_filter(array_map('trim', explode(',', (string) wp_unslash($_POST['items'] ?? '')))), 0, 15);
	$ok = 0; $err = array();
	$hide = cp_dash_hidden($uid);
	$newd = wp_date('Y-m-d', time() + $days * DAY_IN_SECONDS);
	foreach ($items as $it) {
		if (!preg_match('/^(act|card):(\d+)$/', $it, $m)) { continue; }
		$id = (int) $m[2];
		if ($m[1] === 'act') {
			/* csak a saját (rám osztott) Salesmate-tevékenység */
			$a = $sm ? $wpdb->get_row($wpdb->prepare('SELECT id, title, type, owner_id, due_at FROM ' . cp_crm_t('activities') . ' WHERE id = %d AND owner_id = %d AND deleted_at IS NULL', $id, $sm), ARRAY_A) : null;
			if (!$a) { $err[] = $it; continue; }
			if ($op === 'hide') { $hide[] = $it; $ok++; continue; }
			$body = array('title' => $a['title'], 'type' => $a['type'] !== '' ? $a['type'] : 'Task', 'owner' => (int) $a['owner_id'], 'isCompleted' => $op === 'done');
			if ($op === 'later') {
				$tm = $a['due_at'] && function_exists('cp_crm_local') ? substr(cp_crm_local($a['due_at']), 11, 5) : '';
				$body['dueDate'] = cp_dact_due_iso($newd, $tm !== '00:00' ? $tm : '');
			}
			$r = cp_sm_request('PUT', '/apis/activity/v4/' . $id, $body);
			if (is_wp_error($r)) { $err[] = $it; continue; }
			if (!function_exists('cp_dact_refresh_act') || !cp_dact_refresh_act($id)) {
				$wpdb->update(cp_crm_t('activities'), $op === 'done' ? array('completed' => 1, 'completed_at' => gmdate('Y-m-d H:i:s')) : array('due_at' => gmdate('Y-m-d H:i:s', strtotime(str_replace(array('T', '.000Z'), array(' ', ''), $body['dueDate'])))), array('id' => $id));
			}
			$ok++;
		} else {
			/* csak a rám osztott, számomra látható kártya */
			if (!function_exists('cp_kb_t')) { $err[] = $it; continue; }
			$c = $wpdb->get_row($wpdb->prepare('SELECT c.id FROM ' . cp_kb_t('cards') . ' c JOIN ' . cp_kb_t('boards') . " b ON b.id = c.board_id AND b.deleted_at IS NULL AND (b.kind <> 'personal' OR b.owner_uid = %d) WHERE c.id = %d AND FIND_IN_SET(%d, c.assignees)", $uid, $id, $uid), ARRAY_A);
			if (!$c) { $err[] = $it; continue; }
			if ($op === 'hide') { $hide[] = $it; $ok++; continue; }
			$wpdb->update(cp_kb_t('cards'), $op === 'done' ? array('done' => 1) : array('due' => $newd), array('id' => $id));
			if (function_exists('cp_kb_log')) { cp_kb_log($id, $op === 'done' ? 'Késznek jelölte (Kezdőlap)' : 'Határidő: ' . $newd . ' (Kezdőlap, későbbre)'); }
			$ok++;
		}
	}
	if ($op === 'hide') { update_option('cp_dash_hide_' . $uid, array_slice(array_values(array_unique($hide)), -3000), false); }
	wp_send_json_success(array('ok' => $ok, 'err' => $err));
}

