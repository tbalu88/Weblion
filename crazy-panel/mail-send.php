<?php
/* =====================================================================
 * Levélküldés a panelből – próbaüzem (v1.52)
 * Alapból KIKAPCSOLVA. A WordPressben (Beállítások → Crazy levelezés → Küldés) kapcsolható be, és csak a kijelölt
 * kollégák küldhetnek, személyes fiókkal. A levél a postafiókból megy (SMTP, ugyanazzal a fiókkal, mint a beérkezés),
 * és bekerül a postafiók Elküldött mappájába is – így a Salesmate és a levelezőprogramok ugyanúgy látják.
 * Válasznál a szálba fűzi (In-Reply-To / References). Óránként legfeljebb 30 levél fejenként.
 * ===================================================================== */

if (!defined('ABSPATH')) { exit; }

function cp_send_opts() {
	$o = get_option('cp_send_opts', array());
	return wp_parse_args(is_array($o) ? $o : array(), array('on' => 0, 'users' => array(), 'host' => '', 'port' => 465, 'secure' => 'ssl', 'from_name' => 'EventCrazy', 'sign' => '', 'append' => 1, 'sent_folder' => ''));
}
function cp_send_ready() { return function_exists('cp_imp_opts') && function_exists('cp_imp_pw') && cp_imp_pw() !== ''; }
/* küldhet-e ez a felhasználó (bekapcsolva + kijelölve + személyes fiók) */
function cp_send_can($uid = null) {
	$o = cp_send_opts();
	$uid = $uid === null ? (function_exists('cp_pu_current_id') ? (int) cp_pu_current_id() : 0) : (int) $uid;
	return !empty($o['on']) && $uid > 0 && in_array($uid, array_map('intval', (array) $o['users']), true) && cp_send_ready();
}
/* a levélíróba kerülő aláírás (HTML): a kolléga sajátja, különben a közös */
function cp_send_sig_html($uid = null) {
	$uid = $uid === null ? (function_exists('cp_pu_current_id') ? (int) cp_pu_current_id() : 0) : (int) $uid;
	$own = $uid && function_exists('cp_set_user_sig') ? cp_set_user_sig($uid) : '';
	if ($own !== '') { return cp_sig_norm_links(cp_mail_clean($own)); }
	$c = trim((string) cp_send_opts()['sign']);
	return $c !== '' ? '<p>' . nl2br(esc_html($c)) . '</p>' : '';
}
function cp_send_cfg() {
	$o = cp_send_opts();
	$me = function_exists('cp_pu_current_id') ? (int) cp_pu_current_id() : 0;
	$own = $me && function_exists('cp_set_user_sig') ? cp_set_user_sig($me) : '';
	return array('on' => cp_send_can(), 'sign' => $own !== '' || trim((string) $o['sign']) !== '', 'own_sign' => $own !== '', 'from' => function_exists('cp_imp_opts') ? cp_imp_opts()['user'] : '', 'box' => function_exists('cp_imp_opts') ? cp_imp_opts()['box'] : '');
}

function cp_send_mailer() {
	require_once ABSPATH . WPINC . '/PHPMailer/PHPMailer.php';
	require_once ABSPATH . WPINC . '/PHPMailer/SMTP.php';
	require_once ABSPATH . WPINC . '/PHPMailer/Exception.php';
	$o = cp_send_opts(); $i = cp_imp_opts();
	$m = new PHPMailer\PHPMailer\PHPMailer(true);
	$m->isSMTP();
	$m->Host = $o['host'] !== '' ? $o['host'] : $i['host'];
	$m->Port = (int) $o['port'] ?: 465;
	$m->SMTPSecure = $o['secure'] === 'tls' ? 'tls' : 'ssl';
	$m->SMTPAuth = true;
	$m->Username = $i['user'];
	$m->Password = cp_imp_pw();
	$m->CharSet = 'UTF-8';
	$m->Timeout = 25;
	$m->setFrom($i['user'], (string) $o['from_name']);
	return $m;
}

/* az Elküldött mappa neve a postafiókban (egyszer megkeresi, utána megjegyzi) */
function cp_send_sent_folder() {
	$o = cp_send_opts();
	if ($o['sent_folder'] !== '') { return $o['sent_folder']; }
	$i = cp_imp_opts();
	$ref = '{' . $i['host'] . ':' . (int) $i['port'] . '/imap/ssl}';
	$mb = @imap_open($ref, $i['user'], cp_imp_pw(), OP_HALFOPEN, 1);
	if (!$mb) { return ''; }
	$best = '';
	foreach ((array) imap_list($mb, $ref, '*') as $full) {
		$name = substr($full, strlen($ref));
		if (cp_imp_is_sent(cp_imp_utf8($name)) && ($best === '' || strlen($name) < strlen($best))) { $best = $name; }
	}
	imap_errors(); imap_close($mb);
	if ($best !== '') { $o['sent_folder'] = $best; update_option('cp_send_opts', $o, false); }
	return $best;
}
function cp_send_append($mime) {
	$f = cp_send_sent_folder();
	if ($f === '') { return 'Nem találom az Elküldött mappát.'; }
	$i = cp_imp_opts();
	$ref = '{' . $i['host'] . ':' . (int) $i['port'] . '/imap/ssl}';
	$mb = @imap_open($ref . $f, $i['user'], cp_imp_pw(), 0, 1);
	if (!$mb) { $e = imap_last_error(); imap_errors(); return 'IMAP: ' . $e; }
	$ok = @imap_append($mb, $ref . $f, $mime, '\\Seen');
	$e = $ok ? '' : (string) imap_last_error();
	imap_errors(); imap_close($mb);
	return $ok ? '' : 'Az Elküldött mappába nem sikerült menteni: ' . $e;
}

/* a válaszolt levél eredeti Message-ID-ja: a táblából, vagy (régebbi levélnél) a postafiókból kikeresve */
function cp_send_parent_id($thread) {
	global $wpdb;
	$M = cp_mail_t('messages');
	/* v2.9.58: csak a szükséges oszlopok; a msgid oszlop (v6 óta) mindig megvan – nincs SHOW COLUMNS */
	$m = $wpdb->get_row($wpdb->prepare("SELECT id, mid, msgid, sent_at, from_email FROM $M WHERE thread_id = %d AND dir = 'in' ORDER BY sent_at DESC, id DESC LIMIT 1", $thread), ARRAY_A);
	if (!$m) { return ''; }
	if (!empty($m['msgid'])) { return $m['msgid']; }
	if (empty($m['mid']) || !function_exists('cp_imp_open')) { return ''; }
	$mb = cp_imp_open('INBOX');
	if (is_wp_error($mb)) { return ''; }
	$ts = strtotime($m['sent_at'] . ' UTC') ?: time();
	$uids = (array) @imap_search($mb, 'SINCE "' . gmdate('d-M-Y', $ts - DAY_IN_SECONDS) . '" BEFORE "' . gmdate('d-M-Y', $ts + 2 * DAY_IN_SECONDS) . '" FROM "' . addcslashes($m['from_email'], '"\\') . '"', SE_UID);
	$found = '';
	foreach (array_slice(array_filter($uids), 0, 20) as $uid) {
		$h = @imap_rfc822_parse_headers((string) imap_fetchheader($mb, $uid, FT_UID));
		if ($h && !empty($h->message_id) && md5(trim($h->message_id)) === $m['mid']) { $found = trim($h->message_id); break; }
	}
	imap_errors(); imap_close($mb);
	if ($found !== '') { $wpdb->update($M, array('msgid' => $found), array('id' => (int) $m['id'])); }
	return $found;
}

function cp_send_addrs($s) {
	$out = array();
	foreach (preg_split('/[,;\s]+/', (string) $s, -1, PREG_SPLIT_NO_EMPTY) as $e) { $e = sanitize_email($e); if ($e !== '' && is_email($e) && !in_array(strtolower($e), $out, true)) { $out[] = strtolower($e); } }
	return $out;
}

add_action('wp_ajax_nopriv_cp_mail_send', 'cp_send_ajax');
add_action('wp_ajax_cp_mail_send', 'cp_send_ajax');
function cp_send_ajax() {
	cp_el_auth();
	cp_tab_need(array('mail'));
	if ($_SERVER['REQUEST_METHOD'] !== 'POST' || !cp_mail_db_ok()) { cp_el_err('Hibás kérés.'); }
	$me = function_exists('cp_pu_current_id') ? (int) cp_pu_current_id() : 0;
	if (!cp_send_can($me)) { cp_el_err('A panelből küldés neked nincs bekapcsolva (próbaüzem). Küldj a Salesmate-ből.', 403); }
	global $wpdb;
	$test = !empty($_POST['test']);
	/* v2.0.1: dupla küldés ellen – ugyanaz a küldési azonosító 30 percen belül csak egyszer */
	$sid = preg_replace('/[^a-z0-9]/', '', strtolower((string) ($_POST['sid'] ?? '')));
	$sidk = $sid !== '' ? 'cp_send_sid_' . md5($me . '|' . $sid) : '';
	if ($sidk !== '' && !$test) {
		/* v2.9.58: a küldési azonosító atomi lefoglalása – a párhuzamos / újrapróbált beküldés itt megáll (a zár a kérés végéig tart,
		   összeomláskor magától felszabadul); a foglalás után olvasott állapot már a másik kérés eredményét mutatja */
		if (!cp_mail_lock('send|' . $sidk)) { cp_el_err('Ez a levél épp most megy ki – várj pár másodpercet, és frissítsd a levélszálat.'); }
		$prev = get_transient($sidk);
		if ($prev === 'sending') { cp_el_err('Ez a levél épp most megy ki – várj pár másodpercet, és frissítsd a levélszálat.'); }
		if (is_array($prev)) { wp_send_json_success($prev + array('dup' => 1)); }
	}
	$u = function_exists('cp_pu_get') ? cp_pu_get($me) : null;
	$to = $test ? cp_send_addrs($u ? $u['e'] : '') : cp_send_addrs(wp_unslash($_POST['to'] ?? ''));
	$cc = $test ? array() : cp_send_addrs(wp_unslash($_POST['cc'] ?? ''));
	$bcc = $test ? array() : cp_send_addrs(wp_unslash($_POST['bcc'] ?? ''));
	if (!$to) { cp_el_err($test ? 'A fiókodhoz nincs e-mail-cím.' : 'Adj meg legalább egy érvényes címzettet.'); }
	/* v2.9.262: tömeges levél titkos másolatban (pl. interjú-eredmények): a rejtett címzettek külön, legfeljebb 100 */
	if (count($to) + count($cc) > 20) { cp_el_err('Legfeljebb 20 címzett lehet (Címzett + Másolat).'); }
	if (count($bcc) > 100) { cp_el_err('Titkos másolatban legfeljebb 100 címzett lehet – oszd több levélre.'); }
	/* v2.9.264: a próbaüzemi 30/óra korlát kivezetve – csak egy elszabadult küldés elleni védőháló marad (300 levél / naptári óra / kolléga);
	   a számláló órás kulcson van, így óra végén biztosan nullázódik (a régi kulcs minden küldéssel meghosszabbodott) */
	$nk = 'cp_send_n' . $me . '_' . gmdate('YmdH');
	$n = (int) get_transient($nk);
	if ($n >= 300) { cp_el_err('Ebben az órában már 300 levelet küldtél a panelből – a következő órában újra lehet.', 429); }
	$thread = (int) ($_POST['thread'] ?? 0);
	$t = $thread ? $wpdb->get_row($wpdb->prepare('SELECT * FROM ' . cp_mail_t('threads') . ' WHERE id = %d', $thread), ARRAY_A) : null;
	if ($thread && !$t) { cp_el_err('Nincs ilyen levélszál.', 404); }
	/* v2.7.13 (ütközésjelzés): ha a válaszíró megnyitása óta új levél jött a szálba (kolléga válaszolt / az ügyfél írt), előbb rákérdez */
	$known = (int) ($_POST['known'] ?? 0);
	if ($t && $known > 0 && empty($_POST['force']) && !$test) {
		$nw = $wpdb->get_row($wpdb->prepare('SELECT dir, from_name, sent_at FROM ' . cp_mail_t('messages') . ' WHERE thread_id = %d AND id > %d ORDER BY id DESC LIMIT 1', $thread, $known), ARRAY_A);
		if ($nw) {
			wp_send_json_error(array('code' => 'newer', 'dir' => $nw['dir'], 'msg' => $nw['dir'] === 'out' ? 'Amióta megnyitottad, már ment válasz ebbe a levélszálba (' . (function_exists('cp_mail_local') ? cp_mail_local($nw['sent_at']) : $nw['sent_at']) . ').' : 'Amióta megnyitottad, új levél jött az ügyféltől ebbe a szálba (' . esc_html((string) $nw['from_name']) . ').'), 409);
		}
	}
	$deal = (int) ($_POST['deal'] ?? 0) ?: ($t ? (int) $t['deal_id'] : 0);
	$vals = cp_mail_values($deal);
	/* v1.59: a {{Deal.ugyfelportal_link}} mindig friss, működő portál-link (a régi linkek nem kérhetők vissza) */
	/* v1.93: a {{portal.link}} változó is (eddig a Salesmate régi mezőjét olvasta, ami üres vagy elavult lehetett) */
	$pv = (string) wp_unslash($_POST['body'] ?? '') . (string) wp_unslash($_POST['subject'] ?? '');
	if ($deal && function_exists('cp_plk_ready') && cp_plk_ready() && (stripos($pv, 'ugyfelportal_link') !== false || stripos($pv, 'portal.link') !== false)) {
		$pp = cp_portal_get_by_deal((string) $deal);
		if ($pp) { $u = cp_portal_issue_link($pp); if (!is_wp_error($u)) { $vals['Deal.ugyfelportal_link'] = $u; $vals['portal.link'] = $u; } }
	}
	$subj = trim(cp_mail_render(sanitize_text_field(wp_unslash($_POST['subject'] ?? '')), $vals, false));
	if ($subj === '') { cp_el_err('Add meg a tárgyat.'); }
	/* v2.9.73: deal-jel a tárgy végén („… [#123]”) – a válaszok így biztosan a dealhez kerülnek; egyszer szerepel, válaszláncban sem ismétlődik */
	if ($deal && function_exists('cp_dl_subj_token')) { $subj = cp_dl_subj_token($subj, $deal); }
	$html = cp_mail_render(cp_mail_clean(wp_unslash($_POST['body'] ?? '')), $vals, true);
	if (trim(wp_strip_all_tags($html)) === '') { cp_el_err('Üres a levél.'); }
	if (preg_match('/\[KITÖLTENDŐ/u', $html . $subj)) { cp_el_err('A levélben még van kitöltendő rész ([KITÖLTENDŐ: …]).'); }
	/* v2.9.14: kitöltetlen sablon-helytartó nem mehet ki az ügyfélnek (próbalevélnél csak figyelmeztet) */
	$unf = function_exists('cp_mail_unfilled') ? cp_mail_unfilled($subj, $html) : array();
	if ($unf && !$test) { wp_send_json_error(array('code' => 'unfilled', 'miss' => $unf, 'msg' => 'A levélben kitöltetlen adat maradt: ' . implode(', ', $unf) . '. Töltsd ki a dealen (vagy írd be kézzel a sárga helyekre), és küldd újra.')); }
	$atts = function_exists('cp_att_take') ? cp_att_take(wp_unslash($_POST['att'] ?? ''), $me) : array();
	if (is_wp_error($atts)) { cp_el_err($atts->get_error_message()); }
	$o = cp_send_opts();
	/* aláírás: elsőként a kolléga saját aláírása (Beállítások → Saját beállításaim), különben a közös */
	$own = function_exists('cp_set_user_sig') ? cp_set_user_sig($me) : '';
	if (!empty($_POST['sign']) && strpos($html, 'cp-sign') === false) {
		if ($own !== '') { $html .= '<br><div class="cp-sign">' . cp_sig_norm_links(cp_mail_clean($own)) . '</div>'; }
		elseif (trim((string) $o['sign']) !== '') { $html .= '<br><div class="cp-sign">' . wp_kses_post(nl2br((string) $o['sign'])) . '</div>'; }
	}
	/* v2.9.450: a bekezdések térköze minden levelezőben 0 (mint a szerkesztőben) – a levelezők alapértéke eltér */
	$html = preg_replace('/<p(?![^>]*\bstyle=)(?=[\s>])/i', '<p style="margin:0"', $html);
	$doc = '<!doctype html><html><head><meta charset="utf-8"></head><body style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#1A1F2B">' . $html . '</body></html>';
	$i = cp_imp_opts();
	$dom = substr(strrchr($i['user'], '@'), 1) ?: 'eventcrazy.hu';
	$msgid = '<' . wp_generate_uuid4() . '@' . $dom . '>';
	/* v2.9.109: megnyitás-követő kép (csak a kimenő példányba; az Elküldött mappába és a panelbe a kép nélküli megy) */
	$px = !$test && (string) ($_POST['px'] ?? '1') !== '0' && function_exists('cp_px_new') ? cp_px_new($t ? (int) $t['id'] : 0, $deal) : null;
	try {
		$m = cp_send_mailer();
		foreach ($to as $e) { $m->addAddress($e); }
		foreach ($cc as $e) { $m->addCC($e); }
		foreach ($bcc as $e) { $m->addBCC($e); }
		$m->Subject = $test ? '[PRÓBA] ' . $subj : $subj;
		$m->isHTML(true);
		$m->Body = $px ? str_replace('</body>', $px['img'] . '</body>', $doc) : $doc;
		$m->AltBody = trim(html_entity_decode(wp_strip_all_tags(preg_replace('#<\s*(br|/p|/div|/li)\b[^>]*>#i', "\n", $html)), ENT_QUOTES, 'UTF-8'));
		$m->MessageID = $msgid;
		$m->XMailer = 'Crazy panel';
		foreach ($atts as $x) { $m->addAttachment($x['path'], $x['n'], 'base64', $x['mime']); }
		if ($t && !$test) { $pid = cp_send_parent_id((int) $t['id']); if ($pid !== '') { $m->addCustomHeader('In-Reply-To', $pid); $m->addCustomHeader('References', $pid); } }
		if ($sidk !== '' && !$test) { set_transient($sidk, 'sending', 120); }
		$m->send();
		$mime = $m->getSentMIMEMessage();
		if ($px) { try { $m->Body = $doc; $m->preSend(); $mime = $m->getSentMIMEMessage(); } catch (\Throwable $e2) { /* marad az eredeti */ } }
	} catch (\Throwable $e) {
		if ($sidk !== '') { delete_transient($sidk); }
		cp_el_err('A levél nem ment el: ' . mb_substr($e->getMessage(), 0, 200), 502);
	}
	/* elment: innentől ugyanez az azonosító nem küldhet újra (ha az Elküldött-mentés vagy a válasz elakad is) */
	if ($sidk !== '' && !$test) { set_transient($sidk, array('thread' => $t ? (int) $t['id'] : 0, 'warn' => ''), 30 * MINUTE_IN_SECONDS); }
	set_transient($nk, $n + 1, HOUR_IN_SECONDS + 300);
	$warn = !empty($o['append']) && !$test ? cp_send_append($mime) : '';
	if ($test) { wp_send_json_success(array('test' => 1, 'to' => $to[0])); }
	/* a küldött mellékletek megmaradnak (a panelből letölthetők) */
	$alist = array();
	foreach ($atts as $x) { @file_put_contents(dirname($x['path']) . '/.sent', '1'); delete_transient('cp_att_' . $x['tok']); $alist[] = array('n' => $x['n'], 'mime' => $x['mime'], 's' => (int) $x['size'], 'f' => basename(dirname($x['path'])) . '/' . basename($x['path'])); } /* v2.9.239: a valódi (kis-nagybetűs) mappanév – a sanitize_key kisbetűsítette a tokent */
	/* a levél a panel levélszálába (új levélnél új szál, a válaszok ide fűződnek) */
	$T = cp_mail_t('threads'); $now = gmdate('Y-m-d H:i:s');
	$plain = trim(preg_replace('/\s+/u', ' ', wp_strip_all_tags($html)));
	if (!$t) {
		$tkey = md5(strtolower($to[0]) . '|' . (function_exists('cp_imp_norm_subj') ? cp_imp_norm_subj($subj) : mb_strtolower($subj)));
		$t = $wpdb->get_row($wpdb->prepare("SELECT * FROM $T WHERE tkey = %s ORDER BY id DESC LIMIT 1", $tkey), ARRAY_A);
		/* v1.98: kukában / spamben lévő, 60 napnál régebbi vagy másik dealhez tartozó szálba nem fűzzük – új szál indul */
		if ($t && (in_array($t['folder'], array('trash', 'spam'), true) || ($t['last_at'] && strtotime($t['last_at'] . ' UTC') < time() - 60 * DAY_IN_SECONDS) || ($deal && $t['deal_id'] && (int) $t['deal_id'] !== (int) $deal))) { $t = null; }
		if (!$t) {
			$cn = $vals['kontakt.email'] !== '' && strtolower($vals['kontakt.email']) === strtolower($to[0]) ? (string) $vals['kontakt.nev'] : '';
			$wpdb->insert($T, array('mailbox' => $i['box'], 'subject' => mb_substr($subj, 0, 255), 'contact_name' => mb_substr($cn, 0, 190), 'contact_email' => $to[0], 'deal_id' => $deal ?: null, 'followers' => '', 'tags' => '', 'status' => 'open', 'folder' => 'sent', 'snippet' => mb_substr($plain, 0, 200), 'msg_count' => 0, 'has_attach' => 0, 'last_at' => $now, 'created_at' => $now, 'tkey' => $tkey, 'src' => 'panel', 'seen_at' => $now));
			$t = $wpdb->get_row($wpdb->prepare("SELECT * FROM $T WHERE id = %d", (int) $wpdb->insert_id), ARRAY_A);
		}
	}
	$who = function_exists('cp_panel_who') ? cp_panel_who() : '';
	$row = array('thread_id' => (int) $t['id'], 'dir' => 'out', 'from_name' => (string) $o['from_name'] . ($who !== '' ? ' (' . $who . ')' : ''), 'from_email' => $i['user'], 'to_list' => implode(', ', $to), 'cc_list' => implode(', ', $cc), 'subject' => mb_substr($subj, 0, 255), 'body' => $html, 'attachments' => wp_json_encode($alist), 'status' => 'Elküldve a panelből', 'sent_at' => $now, 'mid' => md5($msgid));
	$row['msgid'] = $msgid; /* v2.9.58: az oszlop mindig megvan (nincs SHOW COLUMNS) */
	$wpdb->insert(cp_mail_t('messages'), $row);
	if ($px && $wpdb->insert_id) { cp_px_bind($px['tok'], (int) $wpdb->insert_id, (int) $t['id'], (int) ($t['deal_id'] ?: $deal)); }
	$wpdb->query($wpdb->prepare("UPDATE $T SET msg_count = msg_count + 1 WHERE id = %d", (int) $t['id'])); /* v2.9.58: az adatbázisban nő */
	$wpdb->update($T, array('last_at' => $now, 'snippet' => mb_substr($plain, 0, 200), 'seen_at' => $now, 'deal_id' => $t['deal_id'] ?: ($deal ?: null)) + ($alist ? array('has_attach' => 1) : array()), array('id' => (int) $t['id']));
	$wpdb->insert(cp_mail_t('events'), array('thread_id' => (int) $t['id'], 'kind' => 'send', 'text' => 'Levél elküldve a panelből: ' . mb_substr(implode(', ', $to), 0, 200), 'author_uid' => $me, 'author' => $who, 'created_at' => $now));
	if ($sidk !== '') { set_transient($sidk, array('thread' => (int) $t['id'], 'warn' => $warn), 30 * MINUTE_IN_SECONDS); }
	/* v2.9: az elküldött levél piszkozata törlődik */
	$did = preg_replace('/[^a-z0-9]/', '', strtolower((string) ($_POST['draft'] ?? '')));
	if ($did !== '' && function_exists('cp_mail_drafts_get')) { $all = cp_mail_drafts_get($me); if (isset($all[$did])) { unset($all[$did]); cp_mail_drafts_put($me, $all); } }
	if ($did !== '' && $me > 0) { $gone = get_transient('cp_mail_dsent_u' . $me); $gone = is_array($gone) ? array_slice($gone, -50) : array(); $gone[] = $did; set_transient('cp_mail_dsent_u' . $me, $gone, DAY_IN_SECONDS); } /* v2.9.329: elküldött piszkozat – késve érkező mentés nem hozza vissza */
	/* v2.9.7: portál-linkes levél → „Adatlap kiküldve” szakasz */
	$pst = function_exists('cp_plk_after_send') ? cp_plk_after_send((int) ($deal ?: $t['deal_id']), $html) : '';
	wp_send_json_success(array('thread' => (int) $t['id'], 'warn' => $warn, 'pst' => $pst));
}

/* 12-23: automatikus levél egy panel-sablonból a deal kontaktjának (pl. T-2) – a közös postafiókból, a panel levélszálába rögzítve.
   Visszatér: a címzett, vagy WP_Error (nem küld, ha nincs cím, leiratkozott, vagy kitöltetlen adat maradna). */
function cp_send_auto($deal, $tpl_id, $test_to = '') {
	global $wpdb;
	if (!cp_send_ready() || !cp_mail_db_ok()) { return new WP_Error('cp_send', 'A postafiók nincs beállítva.'); }
	$t = $wpdb->get_row($wpdb->prepare('SELECT subject, body FROM ' . cp_mail_t() . ' WHERE id = %d AND deleted_at IS NULL', (int) $tpl_id), ARRAY_A);
	if (!$t) { return new WP_Error('cp_send', 'Nincs ilyen levélsablon (' . (int) $tpl_id . ').'); }
	$vals = cp_mail_values($deal);
	$to = $test_to !== '' ? $test_to : sanitize_email($vals['kontakt.email']);
	if (!is_email($to)) { return new WP_Error('cp_send', 'A kontaktnak nincs e-mail-címe.'); }
	if ($test_to === '' && (int) $wpdb->get_var($wpdb->prepare('SELECT c.email_opt_out FROM ' . cp_crm_t('deals') . ' d JOIN ' . cp_crm_t('contacts') . ' c ON c.id = d.contact_id WHERE d.id = %d', $deal))) { return new WP_Error('cp_send', 'A kontakt leiratkozott a levelekről.'); }
	$subj = trim(preg_replace('/^\s*Subject\s*:\s*/i', '', cp_mail_render((string) $t['subject'], $vals, false)));
	$html = cp_mail_render(cp_mail_clean((string) $t['body']), $vals, true);
	if (cp_mail_unfilled($subj, $html) || strpos($html, 'background:#FFF3CD') !== false) { return new WP_Error('cp_send', 'Kitöltetlen adat maradna a levélben (pl. kontakt neve, dátum).'); }
	if (function_exists('cp_dl_subj_token')) { $subj = cp_dl_subj_token($subj, $deal); }
	$doc = '<!doctype html><html><head><meta charset="utf-8"></head><body style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#1A1F2B">' . $html . '</body></html>';
	$i = cp_imp_opts();
	$msgid = '<' . wp_generate_uuid4() . '@' . (substr(strrchr($i['user'], '@'), 1) ?: 'eventcrazy.hu') . '>';
	try {
		$m = cp_send_mailer();
		$m->addAddress($to);
		$m->Subject = ($test_to !== '' ? '[PRÓBA] ' : '') . $subj;
		$m->isHTML(true); $m->Body = $doc; $m->MessageID = $msgid; $m->XMailer = 'Crazy panel';
		$m->AltBody = trim(html_entity_decode(wp_strip_all_tags(preg_replace('#<\s*(br|/p|/div|/li|/td)\b[^>]*>#i', "\n", $html)), ENT_QUOTES, 'UTF-8'));
		$m->send();
		$mime = $m->getSentMIMEMessage();
	} catch (\Throwable $e) { return new WP_Error('cp_send', 'SMTP: ' . mb_substr($e->getMessage(), 0, 200)); }
	if ($test_to !== '') { return $to; }
	if (!empty(cp_send_opts()['append'])) { cp_send_append($mime); }
	$T = cp_mail_t('threads'); $now = gmdate('Y-m-d H:i:s');
	$plain = trim(preg_replace('/\s+/u', ' ', wp_strip_all_tags($html)));
	$wpdb->insert($T, array('mailbox' => $i['box'], 'subject' => mb_substr($subj, 0, 255), 'contact_name' => mb_substr((string) $vals['kontakt.nev'], 0, 190), 'contact_email' => $to, 'deal_id' => $deal, 'followers' => '', 'tags' => '', 'status' => 'open', 'folder' => 'sent', 'last_at' => $now, 'msg_count' => 1, 'has_attach' => 0, 'snippet' => mb_substr($plain, 0, 200), 'seen_at' => $now, 'created_at' => $now, 'tkey' => md5(strtolower($to) . '|' . (function_exists('cp_imp_norm_subj') ? cp_imp_norm_subj($subj) : mb_strtolower($subj))), 'src' => 'panel'));
	$tid = (int) $wpdb->insert_id;
	if ($tid) {
		$wpdb->insert(cp_mail_t('messages'), array('thread_id' => $tid, 'dir' => 'out', 'from_name' => (string) cp_send_opts()['from_name'] . ' (automatikus)', 'from_email' => $i['user'], 'to_list' => $to, 'cc_list' => '', 'subject' => mb_substr($subj, 0, 255), 'body' => $html, 'attachments' => '[]', 'status' => 'Automatikus levél a panelből', 'sent_at' => $now, 'mid' => md5($msgid), 'msgid' => $msgid));
		$wpdb->insert(cp_mail_t('events'), array('thread_id' => $tid, 'kind' => 'send', 'text' => 'Automatikus levél a panelből: ' . $to, 'author_uid' => 0, 'author' => 'Automatizmus', 'created_at' => $now));
	}
	return $to;
}

/* ------------------------------------------------------------ beállítások: Beállítások → Crazy levelezés (a lap alján) */
add_action('admin_init', function () {
	if (empty($_POST['cp_send_do']) || !current_user_can('manage_options')) { return; }
	check_admin_referer('cp_send_do');
	$o = cp_send_opts();
	$do = sanitize_key(wp_unslash($_POST['cp_send_do']));
	if ($do === 'save') {
		$o['on'] = !empty($_POST['on']) ? 1 : 0;
		$o['users'] = array_values(array_filter(array_map('intval', (array) wp_unslash($_POST['users'] ?? array()))));
		$o['host'] = preg_replace('/[^a-z0-9.\-]/i', '', (string) wp_unslash($_POST['host'] ?? ''));
		$o['port'] = (int) ($_POST['port'] ?? 465) ?: 465;
		$o['secure'] = ($_POST['secure'] ?? 'ssl') === 'tls' ? 'tls' : 'ssl';
		$o['from_name'] = sanitize_text_field(wp_unslash($_POST['from_name'] ?? 'EventCrazy')) ?: 'EventCrazy';
		$o['sign'] = sanitize_textarea_field(wp_unslash($_POST['sign'] ?? ''));
		$o['append'] = !empty($_POST['append']) ? 1 : 0;
		$o['sent_folder'] = '';
		update_option('cp_send_opts', $o, false);
		set_transient('cp_send_msg', 'Küldési beállítások mentve.' . ($o['on'] ? ' A próbaüzem BE van kapcsolva ' . count($o['users']) . ' kollégának.' : ' A küldés ki van kapcsolva.'), 60);
	} elseif ($do === 'test') {
		try { $m = cp_send_mailer(); $ok = $m->smtpConnect(); $m->smtpClose(); $f = cp_send_sent_folder(); set_transient('cp_send_msg', ($ok ? 'Az SMTP-kapcsolat és a bejelentkezés rendben.' : 'Nem sikerült csatlakozni.') . ' Elküldött mappa: ' . ($f !== '' ? cp_imp_utf8($f) : 'nem található'), 60); }
		catch (\Throwable $e) { set_transient('cp_send_msg', 'SMTP-hiba: ' . mb_substr($e->getMessage(), 0, 200), 60); }
	}
	wp_safe_redirect(admin_url('options-general.php?page=cp-mail-import#cp-send'));
	exit;
});
add_action('cp_imp_admin_after', function () {
	$o = cp_send_opts();
	$msg = get_transient('cp_send_msg'); if ($msg) { delete_transient('cp_send_msg'); }
	echo '<h2 id="cp-send">Küldés a panelből (próbaüzem)</h2>';
	if ($msg) { echo '<div class="notice notice-info inline"><p>' . esc_html($msg) . '</p></div>'; }
	echo '<p>Bekapcsolva a kijelölt kollégák a panel Levelezés fülén is küldhetnek és válaszolhatnak. A levél a fenti postafiókból megy (ugyanazzal a jelszóval), és bekerül a postafiók <b>Elküldött</b> mappájába is – így a Salesmate és a levelezőprogramok is látják. A Salesmate-ből küldés közben is ugyanúgy működik. Csak személyes fiókkal lehet küldeni.</p>';
	if (!cp_send_ready()) { echo '<div class="notice notice-warning inline"><p>Előbb add meg fent a postafiók jelszavát.</p></div>'; }
	echo '<form method="post">' . wp_nonce_field('cp_send_do', '_wpnonce', true, false) . '<table class="form-table" style="max-width:900px">';
	echo '<tr><th>Küldés</th><td><label><input type="checkbox" name="on" value="1"' . checked(!empty($o['on']), true, false) . '> bekapcsolva a kijelölt kollégáknak</label></td></tr>';
	echo '<tr><th>Kik küldhetnek</th><td>';
	$list = function_exists('cp_pu_data') ? cp_pu_data()['list'] : array();
	if (!$list) { echo '<em>Még nincs személyes fiók (Beállítások → Panel-felhasználók).</em>'; }
	foreach ($list as $id => $u) { if (empty($u['a'])) { continue; } echo '<label style="display:block"><input type="checkbox" name="users[]" value="' . (int) $id . '"' . checked(in_array((int) $id, array_map('intval', (array) $o['users']), true), true, false) . '> ' . esc_html($u['n']) . ' <small>(' . esc_html($u['e']) . ')</small></label>'; }
	echo '<p class="description">Próbaüzemhez elég egy kolléga.</p></td></tr>';
	echo '<tr><th>Feladó neve</th><td><input type="text" name="from_name" value="' . esc_attr($o['from_name']) . '" class="regular-text"></td></tr>';
	echo '<tr><th>Aláírás</th><td><textarea name="sign" rows="5" class="large-text">' . esc_textarea($o['sign']) . '</textarea><p class="description">A levélíróban az „Aláírás hozzáadása” bepipálásával kerül a levél végére.</p></td></tr>';
	echo '<tr><th>Kimenő szerver (SMTP)</th><td><input type="text" name="host" value="' . esc_attr($o['host']) . '" placeholder="' . esc_attr(function_exists('cp_imp_opts') ? cp_imp_opts()['host'] : '') . '" class="regular-text"> port <input type="number" name="port" value="' . (int) $o['port'] . '" style="width:80px"> <select name="secure"><option value="ssl"' . selected($o['secure'], 'ssl', false) . '>SSL (465)</option><option value="tls"' . selected($o['secure'], 'tls', false) . '>STARTTLS (587)</option></select><p class="description">Üresen: ugyanaz, mint a levelezőszerver.</p></td></tr>';
	echo '<tr><th>Elküldött mappa</th><td><label><input type="checkbox" name="append" value="1"' . checked(!empty($o['append']), true, false) . '> az elküldött levél másolata a postafiók Elküldött mappájába</label>' . ($o['sent_folder'] !== '' ? ' <small>(' . esc_html(cp_imp_utf8($o['sent_folder'])) . ')</small>' : '') . '</td></tr>';
	echo '</table><p><button class="button button-primary" name="cp_send_do" value="save">Mentés</button> <button class="button" name="cp_send_do" value="test">SMTP-kapcsolat ellenőrzése (nem küld levelet)</button></p></form>';
});
