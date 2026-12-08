<?php
/* Ideiglenes pótlás (2026-12-08): a tárhely éjjel kikapcsolta a PHP mbstring bővítményét – a panel ékezetes szövegkezelése
   (mb_strtolower stb.) emiatt leállt. Csak akkor lép be, ha a függvény hiányzik; ha a tárhely visszakapcsolja, hatástalan.
   (mb_substr és mb_strlen pótlását a WordPress maga adja.) */
if (!defined('ABSPATH')) { exit; }

function cp_mbp_chars($s) { $a = preg_split('//u', (string) $s, -1, PREG_SPLIT_NO_EMPTY); return is_array($a) ? $a : str_split((string) $s); }
function cp_mbp_ord($c) {
	$b = array_values(unpack('C*', $c)); $n = count($b);
	if ($n === 1) { return $b[0]; }
	if ($n === 2) { return (($b[0] & 0x1F) << 6) | ($b[1] & 0x3F); }
	if ($n === 3) { return (($b[0] & 0x0F) << 12) | (($b[1] & 0x3F) << 6) | ($b[2] & 0x3F); }
	return (($b[0] & 0x07) << 18) | (($b[1] & 0x3F) << 12) | (($b[2] & 0x3F) << 6) | ($b[3] & 0x3F);
}
function cp_mbp_chr($c) {
	$c = (int) $c;
	if ($c < 0x80) { return chr($c); }
	if ($c < 0x800) { return chr(0xC0 | ($c >> 6)) . chr(0x80 | ($c & 0x3F)); }
	if ($c < 0x10000) { return chr(0xE0 | ($c >> 12)) . chr(0x80 | (($c >> 6) & 0x3F)) . chr(0x80 | ($c & 0x3F)); }
	return chr(0xF0 | ($c >> 18)) . chr(0x80 | (($c >> 12) & 0x3F)) . chr(0x80 | (($c >> 6) & 0x3F)) . chr(0x80 | ($c & 0x3F));
}
/* kis/nagybetű: ASCII, Latin-1 (À–Þ), Latin Extended-A (Ā–ž, benne ő/ű), görög és cirill alap */
function cp_mbp_case($s, $up) {
	$o = '';
	foreach (cp_mbp_chars($s) as $ch) {
		$c = strlen($ch) === 1 ? ord($ch) : cp_mbp_ord($ch); $r = $c;
		if ($c < 0x80) { $o .= $up ? strtoupper($ch) : strtolower($ch); continue; }
		if (!$up && $c >= 0xC0 && $c <= 0xDE && $c !== 0xD7) { $r = $c + 32; }
		elseif ($up && $c >= 0xE0 && $c <= 0xFE && $c !== 0xF7) { $r = $c - 32; }
		elseif ($c >= 0x100 && $c <= 0x17F && $c !== 0x130 && $c !== 0x131 && $c !== 0x138 && $c !== 0x149 && $c !== 0x17F) {
			$odd = ($c >= 0x139 && $c <= 0x148) || ($c >= 0x179 && $c <= 0x17E) ? 0 : 1; /* ezekben a sávokban a páratlan a nagybetű */
			$isUp = ($c % 2) !== $odd;
			if (!$up && $isUp) { $r = $c + 1; } elseif ($up && !$isUp) { $r = $c - 1; }
		}
		elseif (!$up && $c >= 0x391 && $c <= 0x3A9) { $r = $c + 32; } elseif ($up && $c >= 0x3B1 && $c <= 0x3C9 && $c !== 0x3C2) { $r = $c - 32; }
		elseif (!$up && $c >= 0x410 && $c <= 0x42F) { $r = $c + 32; } elseif ($up && $c >= 0x430 && $c <= 0x44F) { $r = $c - 32; }
		elseif (!$up && $c >= 0x400 && $c <= 0x40F) { $r = $c + 80; } elseif ($up && $c >= 0x450 && $c <= 0x45F) { $r = $c - 80; }
		$o .= $r === $c ? $ch : cp_mbp_chr($r);
	}
	return $o;
}
if (!function_exists('mb_strtolower')) { function mb_strtolower($s, $enc = null) { return cp_mbp_case($s, false); } }
if (!function_exists('mb_strtoupper')) { function mb_strtoupper($s, $enc = null) { return cp_mbp_case($s, true); } }
if (!function_exists('mb_strpos')) {
	function mb_strpos($h, $n, $off = 0, $enc = null) {
		$h = (string) $h; $n = (string) $n;
		$bo = 0; if ($off) { $pre = cp_mbp_chars($h); $bo = strlen(implode('', array_slice($pre, 0, $off < 0 ? max(0, count($pre) + $off) : $off))); }
		$p = strpos($h, $n, $bo); if ($p === false) { return false; }
		return count(cp_mbp_chars(substr($h, 0, $p)));
	}
}
if (!function_exists('mb_stripos')) { function mb_stripos($h, $n, $off = 0, $enc = null) { return mb_strpos(cp_mbp_case($h, false), cp_mbp_case($n, false), $off); } }
if (!function_exists('mb_check_encoding')) { function mb_check_encoding($v = null, $enc = null) { return $v === null ? true : (is_string($v) && preg_match('//u', $v) === 1); } }
if (!function_exists('mb_chr')) { function mb_chr($c, $enc = null) { return cp_mbp_chr($c); } }
if (!function_exists('mb_convert_encoding')) {
	function mb_convert_encoding($s, $to, $from = null) {
		if (is_array($from)) { $from = reset($from); }
		$from = $from ? (string) $from : 'UTF-8';
		if (strcasecmp($from, $to) === 0) { return $s; }
		if (function_exists('iconv') && stripos($from, 'UTF7-IMAP') === false) { $r = @iconv($from, $to . '//TRANSLIT', (string) $s); if ($r !== false) { return $r; } }
		return $s;
	}
}
