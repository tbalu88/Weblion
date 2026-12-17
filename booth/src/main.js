/* Crazy Booth – főfolyamat: ablak (teljes képernyő), beállítások, kamera, mentés, nyomtatás, napló. */
const { app, BrowserWindow, ipcMain, globalShortcut, systemPreferences, session } = require('electron');
/* 0.20.13: magyar felületi nyelv a Chromiumnak – a dátummező ÉÉÉÉ. HH. NN. formában (angol Windowson is) */
app.commandLine.appendSwitch('lang', 'hu');
const fs = require('fs');
const path = require('path');

const MOCK = process.argv.includes('--mock');
const MAC = process.platform === 'darwin';
/* 0.19.9: egyszerre csak egy példány fusson – két példány egymás kamerakezelőjét állította le (kilépéskor) és indította újra;
   a második indítás az elsőt hozza előre */
/* 0.20.0: ha a futó példány lefagyott (20 mp-e nem frissítette az élőjel-fájlt), a második indítás leállítja és újraindul –
   eddig ilyenkor az ikonra kattintva „semmi nem történt” */
const ALIVE = () => path.join(app.getPath('userData'), 'alive.json');
if (!MOCK && !app.requestSingleInstanceLock()) {
  let a = null; try { a = JSON.parse(fs.readFileSync(ALIVE(), 'utf8')); } catch (e) { a = null; }
  if (a && a.pid && a.pid !== process.pid && Date.now() - Number(a.t || 0) > 20000 && process.platform === 'win32') {
    try { fs.appendFileSync(path.join(app.getPath('userData'), 'booth.log'), new Date().toISOString() + ' lefagyott példány (pid ' + a.pid + ') leállítása, újraindítás\n'); } catch (e) { /* */ }
    try { require('child_process').execFileSync('taskkill', ['/PID', String(a.pid), '/T', '/F'], { windowsHide: true, timeout: 8000 }); } catch (e) { /* */ }
    try { require('child_process').execFileSync('taskkill', ['/IM', 'cbcam.exe', '/F'], { windowsHide: true, timeout: 8000 }); } catch (e) { /* */ }
    app.relaunch();
  }
  app.exit(0);
}
const CFG_FILE = () => path.join(app.getPath('userData'), 'config.json');
const LOG_FILE = () => path.join(app.getPath('userData'), 'booth.log');
const DEF = {
  pin: '2580',
  camera: MOCK || MAC ? 'webcam' : 'dcc',   /* dcc = Nikon D5300 digiCamControllal (Windows), webcam = webkamera (Mac / PC) */
  camId: '',                          /* a választott webkamera (üres = az első) */
  camRes: '1080',                     /* 720 | 1080 | 2160 */
  mirror: true,                       /* az élőkép tükrözve (mint egy tükör); a mentett kép sosem tükrözött */
  dccUrl: 'http://127.0.0.1:5513',
  countdown: 3,                       /* mp */
  shots: 1,                           /* 1 kép vagy 3 képes csík */
  copies: 1,
  printer: '',                        /* üres = az alapértelmezett nyomtató */
  autoPrint: false,
  reviewSec: 25,                      /* ennyi mp után vissza a kezdőképernyőre */
  boothKey: '',                       /* a panelben (Beállítások → Crazy Booth gépek) kapott gépkulcs */
  event: null,                        /* a kiválasztott rendezvény: { deal, title, date, ev, template } – null = kézi */
  picRoot: '',                       /* 0.20.18: a képek mentési helye (üres = Képek\\CrazyBooth) */
  uiCanary: false,                    /* 0.20.0: próbagép – a felület próba-csatornáját követi (a panelből állítható) */
  ui: {}                              /* a felület saját beállításai (módok, időzítések…) – az online felület bővítheti új program nélkül */
};
let cfg = Object.assign({}, DEF);
let cam = null;
let win = null;
let cloud = null;
let ui = null, uiPending = false;
let lan = null;

function log(m) {
  const line = new Date().toISOString() + ' ' + String(m).replace(/\s+/g, ' ').slice(0, 2000) + '\n';
  try { fs.appendFileSync(LOG_FILE(), line); } catch (e) { /* */ }
}
function loadCfg() {
  try { cfg = Object.assign({}, DEF, JSON.parse(fs.readFileSync(CFG_FILE(), 'utf8'))); } catch (e) { cfg = Object.assign({}, DEF); }
  if (cfg.camera === 'mock') cfg.camera = 'webcam';            /* a 0.1-es próbamód neve */
  if (MOCK || (MAC && cfg.camera === 'dcc')) cfg.camera = 'webcam'; /* a digiCamControl csak Windowson fut */
}
function saveCfg() { fs.mkdirSync(path.dirname(CFG_FILE()), { recursive: true }); fs.writeFileSync(CFG_FILE(), JSON.stringify(cfg, null, 2)); }
/* 0.20.18: a képek gyökérmappája – a Kezelőben választható; ha nem írható (pl. kihúzott meghajtó), az alap Képek\\CrazyBooth */
let picBad = '';
function picRoot() {
  const def = path.join(app.getPath('pictures'), 'CrazyBooth');
  if (!cfg.picRoot) return def;
  try { fs.mkdirSync(cfg.picRoot, { recursive: true }); fs.accessSync(cfg.picRoot, fs.constants.W_OK); picBad = ''; return cfg.picRoot; }
  catch (e) { if (picBad !== cfg.picRoot) { picBad = cfg.picRoot; log('mentési hely nem elérhető (' + cfg.picRoot + ') – az alap mappába ment: ' + e.message); } return def; }
}
function dayDir() {
  const d = new Date(), p = n => String(n).padStart(2, '0');
  return path.join(picRoot(), d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()));
}
/* 0.18.0: beépített digiCamControl – DSLR-módban a program maga indítja és tartja életben (webszerverrel) */
let dccRun = null;
/* 0.18.2: a digiCamControl ablakai (betöltő, főablak, élőkép) ne kerüljenek a vendég képernyője fölé – DSLR-módban,
   teljes képernyőn a Crazy Booth ablaka mindig felül van; indulás után visszakapja a fókuszt */
let remoteUntil = 0; /* 0.20.15: segítségkérés után 2 óráig nincs „mindig felül” – a távoli segítő az egész asztalt használhatja */
function dccTop(noFocus) { try { if (!win || win.isDestroyed()) return; const on = cfg.camera === 'dcc' && (win.isFullScreen() || win.isKiosk()) && Date.now() > remoteUntil; win.setAlwaysOnTop(on, 'screen-saver'); if (on && noFocus !== true && !BrowserWindow.getAllWindows().some(w => w !== win && !w.isDestroyed() && w.isVisible() && w.getParentWindow() === win)) { win.moveTop(); win.focus(); } } catch (e) { /* */ } }
const dccHide = () => { if (dccRun) dccRun.hide(cfg.camera === 'dcc' && !(cfg.ui && cfg.ui.dccShow)); };
const dccR = () => dccRun || (dccRun = require('./dcc-run').make({ url: () => cfg.dccUrl, dataDir: app.getPath('userData'), gui: () => !!(cfg.ui && cfg.ui.dccShow), log, onStart: () => { dccTop(); setTimeout(dccTop, 3000); }, onReady: () => { dccTop(); setTimeout(dccTop, 2000); setTimeout(dccTop, 8000); } }));
function makeCam() {
  const folder = path.join(dayDir(), 'nyers');
  cam = (cfg.camera === 'dcc' ? require('./camera/dcc') : require('./camera/webcam')).make({ url: cfg.dccUrl, folder, ensure: cfg.camera === 'dcc' ? () => dccR().ensure() : null, lvShoot: () => !!(cfg.ui && cfg.ui.lvShoot) });
}
const toDataUrl = (buf, mime) => 'data:' + (mime || 'image/jpeg') + ';base64,' + buf.toString('base64');
const fromDataUrl = s => { const m = /^data:([^;]+);base64,(.*)$/s.exec(String(s || '')); if (!m) throw new Error('hibás kép'); return { mime: m[1], buf: Buffer.from(m[2], 'base64') }; };
/* az ipcMain.handle első paramétere az esemény – a felület adatai utána jönnek */
/* 0.19.9: ugyanaz a hiba 10 mp-en belül csak egyszer kerül a naplóba (az élőkép másodpercenként sokszor kér) */
let lastErr = '', lastErrT = 0;
const logErr = e => { const m = String(e && e.message || e); if (m === lastErr && Date.now() - lastErrT < 10000) return; lastErr = m; lastErrT = Date.now(); log('HIBA ' + (e && e.stack || e)); };
const wrap = fn => async (ev, ...a) => { try { return { ok: true, v: await fn(...a) }; } catch (e) { logErr(e); return { ok: false, err: String(e && e.message || e) }; } };

/* ---------- IPC */
ipcMain.handle('cfg:get', wrap(async () => Object.assign({}, cfg, { mock: MOCK, mac: MAC, version: app.getVersion() })));
ipcMain.handle('cfg:set', wrap(async c => {
  const keep = Object.keys(DEF), prevUi = cfg.ui;
  keep.forEach(k => { if (c && c[k] !== undefined) cfg[k] = c[k]; });
  const guiWas = !!(prevUi && prevUi.dccShow), guiNow = !!(cfg.ui && cfg.ui.dccShow);
  saveCfg(); makeCam(); dccTop(true); dccHide(); if (dccRun && guiWas !== guiNow) { dccRun.stop(); }
  return cfg;
}));
ipcMain.handle('cam:init', wrap(async () => { if (!cam) makeCam(); if (cfg.camera === 'dcc') { const e = await dccR().ensure(); if (e) log('digiCamControl: ' + e); } dccTop(); return cam.init(); }));
/* v0.9: DSLR-beállítások (ISO, rekesz, záridő, expozíció-korrekció, fehéregyensúly) – digiCamControl */
ipcMain.handle('cam:props', wrap(async () => { if (!cam) makeCam(); if (!cam.props) throw new Error('Ehhez a kamerához nincs beállítás (csak DSLR, digiCamControl).'); return cam.props(); }));
ipcMain.handle('cam:set', wrap(async (p, v) => { if (!cam) makeCam(); if (!cam.setProp) throw new Error('Ehhez a kamerához nincs beállítás (csak DSLR, digiCamControl).'); return cam.setProp(p, v); }));
ipcMain.handle('cam:liveStart', wrap(async () => cam.liveStart()));
ipcMain.handle('cam:liveStop', wrap(async () => cam.liveStop()));
/* 0.19.13: a beépített kamerakezelő (cbcam) folyamatos élőképének címe (MJPEG) – különben null, és a felület képkockánként kér */
ipcMain.handle('cam:liveUrl', wrap(async () => (cfg.camera === 'dcc' && dccRun && dccRun.mode() === 'cbcam') ? String(cfg.dccUrl || 'http://127.0.0.1:5513').replace(/\/+$/, '') + '/live.mjpg' : null));
ipcMain.handle('cam:liveFrame', wrap(async () => { const b = await cam.liveFrame(); return b ? toDataUrl(b) : null; }));
ipcMain.handle('cam:capture', wrap(async () => { const f = await cam.capture(); log('fotó: ' + f); return f ? toDataUrl(fs.readFileSync(f)) : null; }));
ipcMain.handle('shot:save', wrap(async dataUrl => {
  const { mime, buf } = fromDataUrl(dataUrl);
  const dir = dayDir(); fs.mkdirSync(dir, { recursive: true });
  const d = new Date(), p = n => String(n).padStart(2, '0');
  const f = path.join(dir, 'crazy_' + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds()) + '_' + Math.random().toString(36).slice(2, 6) + (mime === 'image/png' ? '.png' : '.jpg'));
  fs.writeFileSync(f, buf); log('mentve: ' + f); return f;
}));
/* v0.6: a nyomtató állapota is (Mac/CUPS: printer-state 3 tétlen, 4 nyomtat, 5 leállt; printer-state-reasons pl. media-empty, offline-report) */
ipcMain.handle('print:list', wrap(async () => (await win.webContents.getPrintersAsync()).map(p => { const op = p.options || {}; return { name: p.name, def: !!p.isDefault, status: p.status, state: op['printer-state'] || '', reasons: op['printer-state-reasons'] || '' }; })));
/* nyomtatás: 4×6" (DNP DS620); a 2×6"-os csíkvágást a nyomtató-meghajtó papírmérete adja („PR (4x6) 2inch cut”) */
/* 0.19.18: Windowson a nyomtatás a Windows saját nyomtatási rendszerén megy (System.Drawing.PrintDocument), nem a Chromiumon át:
   a DNP-meghajtóval a Chromium álló lapra tette a fekvő képet, a lap fele fekete maradt. A lapméretet és -irányt a meghajtó beállítása adja,
   a kép a lap irányához forog és kitölti (cover) vagy belefér (contain); nagyítás, eltolás mm-ben. Visszaút: ui.printEngine = 'chromium'. */
const WINPRINT_PS = [
  '$ErrorActionPreference = "Stop"',
  'Add-Type -AssemblyName System.Drawing',
  '$im = [System.Drawing.Image]::FromFile($env:CB_IMG)',
  'try {',
  '  $pd = New-Object System.Drawing.Printing.PrintDocument',
  '  if ($env:CB_PRN) { $pd.PrinterSettings.PrinterName = $env:CB_PRN }',
  '  if (-not $pd.PrinterSettings.IsValid) { throw ("nincs ilyen nyomtató: " + $env:CB_PRN) }',
  '  $script:cut = ""',
  '  if ($env:CB_CUT2) { try {',
  /* 0.20.3: DNP 2×6" csík – a meghajtó „2 inch cut” beállítása a PrintTicketen át (csík: be, normál kép: ki), csak DNP-meghajtónál */
  '    Add-Type -AssemblyName ReachFramework, System.Printing',
  '    $q = (New-Object System.Printing.LocalPrintServer).GetPrintQueue($pd.PrinterSettings.PrinterName)',
  '    $drv = [string]$q.QueueDriver.Name',
  '    if (($drv + " " + $q.Name) -match "DNP|DS-?\\s?\\d{3}|DS-?RX|QW-?410|Citizen CX") {',
  '      $rd = New-Object System.IO.StreamReader($q.GetPrintCapabilitiesAsXml()); [xml]$x = $rd.ReadToEnd(); $rd.Close()',
  '      $P = "http://schemas.microsoft.com/windows/2003/08/printing/printschemaframework"',
  '      $nm = New-Object System.Xml.XmlNamespaceManager($x.NameTable); $nm.AddNamespace("psf", $P)',
  '      $want = if ($env:CB_CUT2 -eq "1") { "2\\s*inch|2in|enable|^on$|true|yes" } else { "disable|^off$|none|false|^no$" }',
  '      $hit = $null; $all = @()',
  '      foreach ($f in $x.SelectNodes("//psf:Feature", $nm)) {',
  '        $fd = $f.SelectSingleNode("psf:Property[@name=\'psk:DisplayName\']/psf:Value", $nm); $fl = [string]$f.GetAttribute("name") + " " + $(if ($fd) { $fd.InnerText } else { "" })',
  '        if ($fl -notmatch "cut") { continue }',
  '        $all += $fl.Trim()',
  '        foreach ($o in $f.SelectNodes("psf:Option", $nm)) { $od = $o.SelectSingleNode("psf:Property[@name=\'psk:DisplayName\']/psf:Value", $nm); $on = ([string]$o.GetAttribute("name") -replace "^[^:]*:", "").Trim(); $ot = $(if ($od) { $od.InnerText.Trim() } else { "" }); if (-not $hit -and ($on -match $want -or $ot -match $want)) { $hit = @($f.GetAttribute("name"), $o.GetAttribute("name"), $fl.Trim(), ($on + " " + $ot).Trim()) } }',
  '      }',
  '      if ($hit) {',
  '        $ns = ""; foreach ($a in $x.DocumentElement.Attributes) { if ($a.Name -like "xmlns*") { $ns += " " + $a.Name + "=`"" + $a.Value + "`"" } }',
  '        $t = "<?xml version=`"1.0`"?><psf:PrintTicket version=`"1`"" + $ns + "><psf:Feature name=`"" + $hit[0] + "`"><psf:Option name=`"" + $hit[1] + "`"/></psf:Feature></psf:PrintTicket>"',
  '        $ms = New-Object System.IO.MemoryStream(,[System.Text.Encoding]::UTF8.GetBytes($t))',
  '        $base = if ($q.UserPrintTicket) { $q.UserPrintTicket } else { $q.DefaultPrintTicket }',
  '        $pt = $q.MergeAndValidatePrintTicket($base, (New-Object System.Printing.PrintTicket($ms))).ValidatedPrintTicket',
  '        $cv = New-Object System.Printing.Interop.PrintTicketConverter($q.Name, $q.ClientPrintSchemaVersion)',
  '        $dm = $cv.ConvertPrintTicketToDevMode($pt, [System.Printing.Interop.BaseDevModeType]::UserDefault)',
  '        $h = [System.Runtime.InteropServices.Marshal]::AllocHGlobal($dm.Length); [System.Runtime.InteropServices.Marshal]::Copy($dm, 0, $h, $dm.Length)',
  '        try { $pd.PrinterSettings.SetHdevmode($h); $pd.DefaultPageSettings.SetHdevmode($h) } finally { [System.Runtime.InteropServices.Marshal]::FreeHGlobal($h) }',
  '        $script:cut = "vágás: " + $hit[2] + " = " + $hit[3]',
  '      } elseif ($env:CB_CUT2 -eq "1") {',
  '        $ps2 = $pd.PrinterSettings.PaperSizes | Where-Object { $_.PaperName -match "2\\s*inch|2in" } | Select-Object -First 1',
  '        if ($ps2) { $pd.DefaultPageSettings.PaperSize = $ps2; $script:cut = "vágás: papírméret " + $ps2.PaperName } else { $script:cut = "vágás: nem találtam beállítást (" + ($all -join "; ") + ")" }',
  '      }',
  '    }',
  '  } catch { $script:cut = "vágás hiba: " + $_.Exception.Message } }',
  '  $pd.DocumentName = "Crazy Booth"',
  '  $pd.PrintController = New-Object System.Drawing.Printing.StandardPrintController',
  '  $pd.OriginAtMargins = $false',
  '  $pd.DefaultPageSettings.Margins = New-Object System.Drawing.Printing.Margins(0, 0, 0, 0)',
  '  $pd.PrinterSettings.Copies = [int16]$env:CB_COPIES',
  '  if ($env:CB_FILE) { $pd.PrinterSettings.PrintToFile = $true; $pd.PrinterSettings.PrintFileName = $env:CB_FILE }',
  '  $b = $pd.DefaultPageSettings.Bounds',
  '  if (($im.Width -gt $im.Height) -ne ($b.Width -gt $b.Height)) { $im.RotateFlip([System.Drawing.RotateFlipType]::Rotate90FlipNone) }',
  '  $script:info = ""',
  '  $pd.add_PrintPage({ param($s, $e)',
  '    $g = $e.Graphics',
  '    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic',
  '    $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality',
  '    $pb = $e.PageBounds; $W = [double]$pb.Width; $H = [double]$pb.Height',
  '    $hx = [double]$e.PageSettings.HardMarginX; $hy = [double]$e.PageSettings.HardMarginY',
  /* 0.20.21: a DNP szegély nélküli módja nagyobb lapot ad (6x4 → 615x413), a túllógó 1–2 mm levágódik – a képet a papír valódi méretére (a papírnév szerint, pl. „(6x4)”) igazítjuk, középre */
  '    $fw = $W; $fh = $H; $pn = [string]$e.PageSettings.PaperSize.PaperName',
  '    if ($pn -match "(\\d+(?:\\.\\d+)?)\\s*x\\s*(\\d+(?:\\.\\d+)?)") { $a = [double]$matches[1] * 100; $c = [double]$matches[2] * 100; if ($W -lt $H) { $pw = [Math]::Min($a, $c); $ph = [Math]::Max($a, $c) } else { $pw = [Math]::Max($a, $c); $ph = [Math]::Min($a, $c) }; if ($pw -le $W -and $ph -le $H -and ($W - $pw) -lt $W * 0.06 -and ($H - $ph) -lt $H * 0.06) { $fw = $pw; $fh = $ph } }',
  '    $k = if ($env:CB_FIT -eq "contain") { [Math]::Min($fw / $im.Width, $fh / $im.Height) } else { [Math]::Max($fw / $im.Width, $fh / $im.Height) }',
  '    $k = $k * [double]$env:CB_SCALE',
  '    $dw = $im.Width * $k; $dh = $im.Height * $k',
  '    $mm = 100 / 25.4',
  '    $x = ($W - $dw) / 2 - $hx + [double]$env:CB_DX * $mm; $y = ($H - $dh) / 2 - $hy + [double]$env:CB_DY * $mm',
  '    $g.Clear([System.Drawing.Color]::White)',
  '    $g.DrawImage($im, [single]$x, [single]$y, [single]$dw, [single]$dh)',
  '    $script:info = ("lap: " + $e.PageSettings.PaperSize.PaperName + " " + $W + "x" + $H + " (1/100 in), papír: " + $fw + "x" + $fh + ", " + $(if ($e.PageSettings.Landscape) { "fekvő" } else { "álló" }) + ", margó " + $hx + "/" + $hy)',
  '    $e.HasMorePages = $false',
  '  })',
  '  $pd.Print()',
  /* 0.20.11: ha a Windows nem hívta meg az oldal-rajzolót, nem készült nyomat – ez eddig sikernek látszott (csak „ok”) */
  '  if (-not $script:info) { throw "nem készült nyomtatási oldal (a Windows nem küldte a nyomatot)" }',
  /* 0.20.11: naplóba: megjelent-e a feladat a Windows nyomtatási sorában (csak tájékoztató) */
  '  $seen = $false; for ($i = 0; $i -lt 6 -and -not $seen; $i++) { Start-Sleep -Milliseconds 500; try { $seen = [bool](Get-PrintJob -PrinterName $pd.PrinterSettings.PrinterName -ErrorAction Stop | Where-Object { $_.DocumentName -eq "Crazy Booth" }) } catch { break } }',
  '  Write-Output ($script:info + $(if ($script:cut) { "; " + $script:cut } else { "" }) + "; sor: " + $(if ($seen) { "igen" } else { "nincs látható feladat" }))',
  '} finally { $im.Dispose() }'
].join('\r\n');
function winPrint(dataUrl, o) {
  const m = /^data:image\/[a-z]+;base64,(.*)$/s.exec(String(dataUrl || '')); if (!m) return Promise.reject(new Error('Hibás nyomtatási kép.'));
  const dir = app.getPath('userData'), ps1 = path.join(dir, 'cbprint.ps1'), img = path.join(app.getPath('temp'), 'cb-print-' + Date.now() + '.jpg');
  if (!fs.existsSync(ps1) || fs.readFileSync(ps1, 'utf8') !== '﻿' + WINPRINT_PS) fs.writeFileSync(ps1, '﻿' + WINPRINT_PS, 'utf8'); /* BOM: a PowerShell 5 így olvassa helyesen az ékezeteket */
  fs.writeFileSync(img, Buffer.from(m[1], 'base64'));
  const env = Object.assign({}, process.env, { CB_IMG: img, CB_PRN: o.printer || '', CB_COPIES: String(o.copies), CB_FIT: o.fit, CB_SCALE: String(o.sc), CB_DX: String(o.dx), CB_DY: String(o.dy), CB_CUT2: o.cut2 === undefined ? '' : (o.cut2 ? '1' : '0') });
  return new Promise(res => {
    require('child_process').execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', ps1], { env, windowsHide: true, timeout: 90000 }, (err, out, er) => {
      try { fs.unlinkSync(img); } catch (e) { /* */ }
      res(err ? { ok: false, why: (String(er || '').trim().split(/\r?\n/).slice(0, 3).join(' ') || err.message).slice(0, 300) } : { ok: true, info: String(out || '').trim() });
    });
  });
}
/* 0.20.4: a Windows nyomtatási sorában beragadt kép (a DS620-nál előfordult: csak a következő nyomtatás „lökte ki”) –
   45 mp múlva megnézzük a sort; ha a mi képünk még ott van, egyszer újraindítjuk (Restart-PrintJob), ha így is marad, szólunk a kezelőnek */
const PQ_PS = '$n = $env:CB_PRN; if (-not $n) { $n = (Get-CimInstance Win32_Printer | Where-Object Default | Select-Object -First 1).Name }; ' +
  /* 0.20.5: csak a hibás / megállt kép számít beragadtnak – a még nyomtatás alatt álló (több példány, Printing) újraindítása az egész sorozatot újranyomtatta */
  '$j = @(Get-PrintJob -PrinterName $n -ErrorAction Stop | Where-Object { $_.DocumentName -eq "Crazy Booth" -and $_.SubmittedTime -lt (Get-Date).AddSeconds(-40) -and ("" + $_.JobStatus) -match "Error|Offline|PaperOut|Paused|UserIntervention|Blocked" -and ("" + $_.JobStatus) -notmatch "Printing" }); ' +
  'if ($env:CB_KICK -eq "1") { $j | ForEach-Object { Restart-PrintJob -InputObject $_ -ErrorAction SilentlyContinue } }; ' +
  'Write-Output ("" + $j.Count + "|" + (($j | ForEach-Object { $_.JobStatus }) -join ","))';
function pqCheck(printer, kick) {
  return new Promise(res => require('child_process').execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', PQ_PS], { env: Object.assign({}, process.env, { CB_PRN: printer, CB_KICK: kick ? '1' : '' }), windowsHide: true, timeout: 30000 },
    (err, out) => { if (err) return res(null); const m = /^(\d+)\|(.*)$/m.exec(String(out || '').trim()); res(m ? { n: Number(m[1]), st: m[2] } : null); }));
}
/* 0.20.9: DNP DS620 papírszámláló a gyártó állapot-DLL-jéből (CspStat.dll – a DNP PrinterInfo / meghajtó telepíti; nem csomagoljuk).
   Külön PowerShell-folyamatban fut, a DLL bitszámának megfelelő PowerShell-lel és időkorláttal – ha elakad, a program nem fagy le.
   A felület csak DS620-nál (DS-RX1 mellett soha) és tétlen nyomtatónál hívja. */
function dnpDll() {
  const w = process.env.SystemRoot || 'C:\\Windows', pf = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', pf2 = process.env.ProgramFiles || 'C:\\Program Files';
  const names = /^(cspstat|cspstat64|cx2stat64|cx2stat)\.dll$/i, roots = ['C:\\DNPIA', 'C:\\DNPPIA', path.join(pf, 'DNP'), path.join(pf2, 'DNP'), path.join(pf, 'DNPIA'), path.join(pf2, 'DNPIA'), path.join(pf, 'DNP Photo Imaging'), path.join(pf2, 'DNP Photo Imaging')];
  const direct = [path.join(app.getPath('userData'), 'CspStat.dll'), path.join(w, 'System32', 'CspStat.dll'), path.join(w, 'SysWOW64', 'CspStat.dll')];
  const find = (d, depth) => { let L = []; try { L = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { return null; } for (const x of L) if (x.isFile() && names.test(x.name)) return path.join(d, x.name); if (depth) for (const x of L) if (x.isDirectory()) { const r = find(path.join(d, x.name), depth - 1); if (r) return r; } return null; };
  for (const r of roots) { const f = find(r, 3); if (f) return f; }
  /* 12-10: a telepített (PrinterInfo) példány az első – a kézzel átmásolt DLL-ből hiányoznak a mellette lévő fájlok */
  for (const f of direct) { try { if (fs.statSync(f).isFile()) return f; } catch (e) { /* */ } }
  return null;
}
const DNP_PS = [
  '$ErrorActionPreference = "Stop"',
  '$d = $env:CB_DNP_DLL',
  '$imp = { param($n) "[DllImport(@""$d"", CallingConvention = CallingConvention.StdCall)] public static extern int $n(int port);" }',
  /* 0.20.14: ha a DLL-ben van GetPrinterPortNum, előbb azt hívjuk (a portok felsorolása) – nélküle a számlálók -1-et adhatnak */
  '$pn = ($env:CB_DNP_PN -eq "1")',
  '$src = "using System; using System.Runtime.InteropServices; public static class CbDnp { " + (& $imp "GetMediaCounter") + " " + (& $imp "GetInitialMediaCount") + " " + (& $imp "GetStatus") + $(if ($pn) { " [DllImport(@""$d"", CallingConvention = CallingConvention.StdCall)] public static extern int GetPrinterPortNum(IntPtr buf);" } else { "" }) + " }"',
  'Add-Type -TypeDefinition $src',
  '$dg = @()',
  'if ($pn) { try { $b = [System.Runtime.InteropServices.Marshal]::AllocHGlobal(4096); for ($k = 0; $k -lt 4096; $k++) { [System.Runtime.InteropServices.Marshal]::WriteByte($b, $k, 0) }; $r = [CbDnp]::GetPrinterPortNum($b); $w = @(); for ($k = 0; $k -lt 8; $k++) { $w += [System.Runtime.InteropServices.Marshal]::ReadInt32($b, $k * 4) }; $dg += ("pn=" + $r + " [" + ($w -join ",") + "]") } catch { $dg += ("pn hiba: " + $_.Exception.Message) } }',
  '$o = @()',
  'for ($p = 0; $p -lt 10; $p++) {',
  '  $m = -99; $i = -99; $s = -99',
  '  try { $m = [CbDnp]::GetMediaCounter($p) } catch { $dg += ("p" + $p + " hiba: " + $_.Exception.Message); continue }',
  '  try { $i = [CbDnp]::GetInitialMediaCount($p) } catch {}',
  '  try { $s = [CbDnp]::GetStatus($p) } catch {}',
  '  if ($p -lt 4) { $dg += ("p" + $p + "=" + $m + "/" + $i + "/" + $s) }',
  '  if ($m -ge 0) { $o += ("{0}|{1}|{2}|{3}" -f $p, $m, $i, $s) }',
  '}',
  /* 0.20.17: ha a régi nevekkel egyik port sem válaszolt, a DLL Cv… előtagú függvényeit is kipróbáljuk */
  'if ($o.Count -eq 0 -and $env:CB_DNP_CV -eq "1") {',
  '  $src2 = "using System; using System.Runtime.InteropServices; public static class CbDnpCv { " + (& $imp "CvGetMediaCounter") + " " + (& $imp "CvGetStatus") + " }"',
  '  try { Add-Type -TypeDefinition $src2 } catch { $dg += ("cv add-type: " + $_.Exception.Message) }',
  '  for ($p = 0; $p -lt 10; $p++) {',
  '    $m = -99; $s = -99',
  '    try { $m = [CbDnpCv]::CvGetMediaCounter($p) } catch { $dg += ("cv p" + $p + " hiba: " + $_.Exception.Message); continue }',
  '    try { $s = [CbDnpCv]::CvGetStatus($p) } catch {}',
  '    if ($p -lt 4) { $dg += ("cv p" + $p + "=" + $m + "/" + $s) }',
  '    if ($m -ge 0) { $o += ("{0}|{1}|{2}|{3}" -f $p, $m, -1, $s) }',
  '  }',
  '}',
  'Write-Output ("DNPDIAG:" + ($dg -join " ; "))',
  'Write-Output ("DNP:" + ($o -join ";"))'
].join('\r\n');
/* 0.20.14: a DLL exportált függvényneveinek listája (PE export-tábla) – diagnosztikához és a GetPrinterPortNum felismeréséhez */
function peExports(f) {
  try {
    const b = fs.readFileSync(f), pe = b.readUInt32LE(0x3c), magic = b.readUInt16LE(pe + 24), dd = pe + 24 + (magic === 0x20b ? 112 : 96);
    const rva = b.readUInt32LE(dd); if (!rva) return [];
    const ns = b.readUInt16LE(pe + 6), so = pe + 24 + b.readUInt16LE(pe + 20), secs = [];
    for (let i = 0; i < ns; i++) { const o = so + i * 40; secs.push({ va: b.readUInt32LE(o + 12), sz: Math.max(b.readUInt32LE(o + 8), b.readUInt32LE(o + 16)), raw: b.readUInt32LE(o + 20) }); }
    const off = r => { const x = secs.find(q => r >= q.va && r < q.va + q.sz); return x ? r - x.va + x.raw : -1; };
    const e = off(rva); if (e < 0) return [];
    const n = b.readUInt32LE(e + 24), names = off(b.readUInt32LE(e + 32)), out = [];
    for (let i = 0; i < n && i < 200; i++) { const p = off(b.readUInt32LE(names + i * 4)); if (p < 0) continue; let j = p; while (b[j]) j++; out.push(b.toString('latin1', p, j)); }
    return out;
  } catch (e) { return []; }
}
function dnpRead() {
  if (process.platform !== 'win32') return Promise.resolve({ ok: false, why: 'csak Windowson' });
  const dll = dnpDll(); if (!dll) return Promise.resolve({ ok: false, why: 'nincs DNP állapot-DLL (CspStat.dll) a gépen' });
  let bits = 32; try { const b = fs.readFileSync(dll), o = b.readUInt32LE(0x3c); bits = b.readUInt16LE(o + 4) === 0x8664 ? 64 : 32; } catch (e) { return Promise.resolve({ ok: false, why: 'a DLL nem olvasható: ' + e.message }); }
  const w = process.env.SystemRoot || 'C:\\Windows', ps = path.join(w, bits === 32 ? 'SysWOW64' : 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const ex = peExports(dll);
  const ps1 = path.join(app.getPath('userData'), 'cbdnp.ps1');
  try { if (!fs.existsSync(ps1) || fs.readFileSync(ps1, 'utf8') !== '\ufeff' + DNP_PS) fs.writeFileSync(ps1, '\ufeff' + DNP_PS, 'utf8'); } catch (e) { return Promise.resolve({ ok: false, why: e.message }); }
  return new Promise(res => require('child_process').execFile(fs.existsSync(ps) ? ps : 'powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', ps1], { env: Object.assign({}, process.env, { CB_DNP_DLL: dll, CB_DNP_PN: ex.indexOf('GetPrinterPortNum') >= 0 ? '1' : '0', CB_DNP_CV: ex.indexOf('CvGetMediaCounter') >= 0 ? '1' : '0' }), windowsHide: true, timeout: 15000 }, (err, out, er) => {
    const m = /^DNP:(.*)$/m.exec(String(out || '')), dg = (/^DNPDIAG:(.*)$/m.exec(String(out || '')) || [])[1] || '', diag = (path.basename(dll) + ' ' + bits + ' bit · export: ' + ex.slice(0, 40).join(',') + ' · ' + dg).slice(0, 900);
    if (!m) return res({ ok: false, why: ((err && err.killed) ? 'időtúllépés' : (String(er || '').trim().split(/\r?\n/)[0] || (err && err.message) || 'nincs válasz')).slice(0, 200), dll: path.basename(dll), bits, diag });
    const ports = m[1].trim() ? m[1].trim().split(';').map(x => { const [port, left, init, st] = x.split('|').map(Number); return { port, left, init, st }; }) : [];
    res({ ok: true, ports, dll: path.basename(dll), bits, diag });
  }));
}
ipcMain.handle('prn:dnp', wrap(async () => dnpRead()));
let pqT = null;
function printWatch(printer) {
  if (process.platform !== 'win32' || MOCK) return;
  clearTimeout(pqT);
  pqT = setTimeout(async () => {
    const a = await pqCheck(printer, true); if (!a || !a.n) return;
    log('nyomtatási sor: ' + a.n + ' kép beragadt (' + a.st + ') – újraindítva');
    pqT = setTimeout(async () => { const b = await pqCheck(printer, false); if (!b || !b.n) { log('nyomtatási sor: rendben az újraindítás után'); return; }
      log('nyomtatási sor: ' + b.n + ' kép még mindig vár (' + b.st + ')'); if (win && !win.isDestroyed()) win.webContents.send('print:stuck', { printer, n: b.n, st: b.st }); }, 45000);
  }, 45000);
}
ipcMain.handle('print:do', wrap(async (dataUrl, o) => {
  o = o || {};
  /* v0.14: papírméret, kitöltés, nagyítás és eltolás a beállítások Nyomtató fülén */
  /* 0.19.17: o.land – fekvő kép fekvő lapként (Windowson a DNP-meghajtó így kezeli helyesen), elforgatás nélkül */
  const PS = { '4x6': [4, 6], '5x7': [5, 7], '6x8': [6, 8] }, sz0 = PS[o.paper] || PS['4x6'], land = !!o.land, sz = land ? [sz0[1], sz0[0]] : sz0;
  const fit = o.fit === 'contain' ? 'contain' : 'cover', sc = Math.min(110, Math.max(90, Number(o.scale) || 100)) / 100;
  const dx = Math.min(5, Math.max(-5, Number(o.dx) || 0)), dy = Math.min(5, Math.max(-5, Number(o.dy) || 0));
  const copies0 = Math.max(1, Math.min(10, Number(o.copies || cfg.copies) || 1));
  if (process.platform === 'win32' && !MOCK && o.engine !== 'chromium') {
    const r = await winPrint(dataUrl, { printer: o.printer || cfg.printer || '', copies: copies0, fit, sc, dx, dy, cut2: o.cut2 === undefined ? undefined : !!o.cut2 });
    log('nyomtatás (Windows): ' + (r.ok ? 'ok' : 'hiba ' + r.why) + ' x' + copies0 + ' (' + fit + (sc !== 1 || dx || dy ? ', ' + Math.round(sc * 100) + '%, ' + dx + '/' + dy + ' mm' : '') + (r.info ? '; ' + r.info : '') + ')');
    if (!r.ok) throw new Error('A nyomtatás nem sikerült: ' + r.why);
    printWatch(o.printer || cfg.printer || '');
    return true;
  }
  /* 0.19.16: nem offscreen ablak – Windowson az offscreen ablakból nyomtatva a lap egy része fekete / üres lehetett */
  const pw = new BrowserWindow({ show: false, width: 800, height: 1200, webPreferences: { backgroundThrottling: false } });
  const html = '<!doctype html><html><head><style>@page{size:' + sz[0] + 'in ' + sz[1] + 'in;margin:0}html,body{margin:0;padding:0;background:#fff;overflow:hidden;width:' + sz[0] + 'in;height:' + sz[1] + 'in}img{display:block;width:' + sz[0] + 'in;height:' + sz[1] + 'in;object-fit:' + fit + ';transform:translate(' + dx + 'mm,' + dy + 'mm) scale(' + sc + ');transform-origin:center}</style></head><body><img src="' + dataUrl + '"></body></html>';
  await pw.loadURL('data:text/html;base64,' + Buffer.from(html).toString('base64'));
  await pw.webContents.executeJavaScript('new Promise(r => { const i = document.images[0]; if (!i || i.complete) r(1); else { i.onload = () => r(1); i.onerror = () => r(0); } })').catch(() => {}); /* a kép biztosan betöltött */
  const copies = Math.max(1, Math.min(10, Number(o.copies || cfg.copies) || 1));
  const res = await new Promise(res => pw.webContents.print({ silent: true, printBackground: true, landscape: land, deviceName: o.printer || cfg.printer || undefined, copies, margins: { marginType: 'none' }, pageSize: { width: sz0[0] * 25400, height: sz0[1] * 25400 } }, (ok, why) => res({ ok, why })));
  pw.destroy();
  log('nyomtatás: ' + (res.ok ? 'ok' : 'hiba ' + res.why) + ' x' + copies + ' (' + sz.join('x') + (land ? ' fekvő' : '') + ', ' + fit + (sc !== 1 || dx || dy ? ', ' + Math.round(sc * 100) + '%, ' + dx + '/' + dy + ' mm' : '') + ')');
  if (!res.ok) throw new Error('A nyomtatás nem sikerült: ' + (res.why || 'ismeretlen hiba'));
  return true;
}));
/* 0.20.3: a nyomtató Windows-os „Nyomtatási beállítások” ablaka közvetlenül a menüből */
ipcMain.handle('print:prefs', wrap(async name => {
  if (process.platform !== 'win32') throw new Error('Csak Windowson érhető el.');
  const n = String(name || cfg.printer || ''); if (!n || /["\r\n]/.test(n)) throw new Error('Nincs kiválasztott nyomtató.');
  require('child_process').execFile('rundll32.exe', ['printui.dll,PrintUIEntry', '/e', '/n', n], { windowsHide: false }, () => {});
  log('nyomtató beállításai megnyitva: ' + n); return true;
}));
ipcMain.handle('log', wrap(async m => log('felület: ' + m)));
/* panel + galéria */
ipcMain.handle('cloud:events', wrap(async date => cloud.events(date)));
ipcMain.handle('cloud:template', wrap(async deal => cloud.template(deal)));
ipcMain.handle('cloud:keep', wrap(async (ev, deal, date, photo, dataUrl, meta) => cloud.keep(ev, deal, date, photo, dataUrl, meta)));
ipcMain.handle('cloud:list', wrap(async ev => cloud.list(ev)));
/* v0.11: képek törlése (gépen: Kuka; kérésre az online galériából is) */
ipcMain.handle('gal:del', wrap(async (ev, photos, both) => cloud.del(ev, photos, !!both, f => require('electron').shell.trashItem(f))));
ipcMain.handle('cloud:guest', wrap(async d => cloud.guest(d)));
ipcMain.handle('cloud:beat', wrap(async d => cloud.beat(d)));
ipcMain.handle('cloud:ai', wrap(async d => cloud.ai(d)));
ipcMain.handle('cloud:aistatus', wrap(async ev => cloud.aiStatus(ev)));
/* v0.7: AirDrop / megosztás (Mac: a rendszer megosztás-menüje); helyi Wi-Fi-s QR-szerver */
ipcMain.handle('share:mac', wrap(async f => { if (!MAC) throw new Error('Csak Macen'); const { ShareMenu } = require('electron'); if (!fs.existsSync(f)) throw new Error('A fájl nem található'); new ShareMenu({ filePaths: [f] }).popup({ window: win }); return true; }));
ipcMain.handle('lan:start', wrap(async port => lan.start(port)));
ipcMain.handle('lan:info', wrap(async () => lan.info()));
ipcMain.handle('cloud:printq', wrap(async (method, p, body) => cloud.printq(method, p, body)));
ipcMain.handle('cloud:read', wrap(async f => cloud.readImage(f)));
ipcMain.handle('cloud:qr', wrap(async url => cloud.qr(url)));
ipcMain.handle('cloud:status', wrap(async () => cloud.status()));
ipcMain.handle('cloud:tok', wrap(async n => cloud.newTok(n || 10)));
ipcMain.handle('cloud:urls', wrap(async (ev, ph) => ({ photo: ph ? cloud.photoUrl(ev, ph) : '', event: cloud.eventUrl(ev) })));
ipcMain.handle('app:quit', wrap(async () => app.quit()));
/* 0.20.20: távoli műveletek a panelből – program / Windows újraindítása, nyomtatási sor törlése, gép-terhelés */
ipcMain.handle('app:restart', wrap(async () => { log('a panel kérte: program újraindítása'); app.relaunch(); setTimeout(() => app.quit(), 300); return true; }));
ipcMain.handle('sys:reboot', wrap(async () => {
  if (process.platform !== 'win32') throw new Error('Gép-újraindítás csak Windowson');
  log('a panel kérte: Windows újraindítása 60 mp múlva');
  await new Promise((res, rej) => require('child_process').execFile('shutdown', ['/r', '/t', '60', '/c', 'Crazy Booth: újraindítás a Crazy panelből'], { windowsHide: true }, e => e ? rej(e) : res()));
  return true;
}));
ipcMain.handle('print:clear', wrap(async () => {
  if (process.platform !== 'win32') throw new Error('Csak Windowson');
  const ps = 'Get-Printer | ForEach-Object { Get-PrintJob -PrinterName $_.Name -ErrorAction SilentlyContinue | Remove-PrintJob -ErrorAction SilentlyContinue }';
  await new Promise((res, rej) => require('child_process').execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { windowsHide: true, timeout: 30000 }, e => e ? rej(e) : res()));
  log('a panel kérte: nyomtatási sorok törölve'); return true;
}));
let cpuPrev = null, tempAt = 0, tempV = null;
function cpuNow() { const t = require('os').cpus().reduce((a, c) => { const x = c.times; a.idle += x.idle; a.all += x.user + x.nice + x.sys + x.idle + x.irq; return a; }, { idle: 0, all: 0 }); const p = cpuPrev; cpuPrev = t; return p && t.all > p.all ? Math.round((1 - (t.idle - p.idle) / (t.all - p.all)) * 100) : null; }
ipcMain.handle('sys:stats', wrap(async () => {
  const os = require('os'), ram = Math.round((1 - os.freemem() / os.totalmem()) * 100);
  if (process.platform === 'win32' && Date.now() - tempAt > 5 * 60000) {   /* hőmérséklet: ha a gép engedi (WMI), 5 percenként */
    tempAt = Date.now();
    require('child_process').execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '(Get-CimInstance -Namespace root/wmi -ClassName MSAcpi_ThermalZoneTemperature -ErrorAction Stop | Measure-Object CurrentTemperature -Maximum).Maximum'], { windowsHide: true, timeout: 15000 }, (e, out) => { const k = parseFloat(String(out || '').trim()); tempV = !e && k > 2000 ? Math.round(k / 10 - 273.15) : null; });
  }
  return { cpu: cpuNow(), ram, temp: tempV, up: Math.round(os.uptime()) };
}));
/* 0.17.0: önfrissítés – csak kézzel (Beállítások → Gép → Program frissítése) */
let upd = null;
const U = () => upd || (upd = require('./self-update').make({ app, log }));
ipcMain.handle('upd:check', wrap(async () => U().check()));
ipcMain.handle('upd:download', wrap(async () => U().download(p => { if (win && !win.isDestroyed()) win.webContents.send('upd:progress', p); })));
ipcMain.handle('upd:install', wrap(async () => U().install()));
/* teljes képernyő ki / be (a kezdőképernyő sarokgombja) */
/* online felület: újratöltés, ha közben új változat érkezett (a felület hívja, amikor a kezdőképernyőn tétlen) */
ipcMain.handle('ui:reload', wrap(async () => { const e = ui.entry(); uiPending = false; log('felület betöltése: ' + e.v); await win.loadFile(e.file); return e.v; }));
ipcMain.handle('ui:info', wrap(async () => Object.assign(ui.entry(), { pending: uiPending, shell: app.getVersion() })));
ipcMain.handle('win:isFull', wrap(async () => win.isFullScreen() || win.isKiosk()));
ipcMain.handle('win:full', wrap(async on => { const f = on === undefined ? !(win.isFullScreen() || win.isKiosk()) : !!on; win.setKiosk(f); win.setFullScreen(f); setTimeout(() => dccTop(true), 300); return f; }));

/* 0.20.0: más kameraprogram (a Canont / Nikont egyszerre csak egy program foghatja) – felismerés és bezárás (csak ezek) */
const CONFLICT = [[/^luma ?booth/i, 'LumaBooth'], [/^dslr ?booth/i, 'dslrBooth'], [/^eos ?utility/i, 'EOS Utility'], [/^sparkbooth/i, 'Sparkbooth'], [/^(breeze|dslrremote)/i, 'Breeze'], [/^nx ?tether|^nikon ?camera ?control/i, 'Nikon-program'], [/^cameracontrol\.exe$/i, 'digiCamControl']];
function procsFound() {
  if (process.platform !== 'win32' || MOCK) return Promise.resolve([]);
  return new Promise(res => require('child_process').execFile('tasklist', ['/FO', 'CSV', '/NH'], { windowsHide: true, timeout: 15000 }, (e, out) => {
    const ims = [...new Set(String(out || '').split(/\r?\n/).map(l => (/^"([^"]+)"/.exec(l) || [])[1]).filter(Boolean))], found = [];
    for (const im of ims) {
      if (/^cameracontrol\.exe$/i.test(im) && !(dccRun && dccRun.mode() === 'cbcam')) continue; /* a grafikus digiCamControl most a mi kamerakezelőnk */
      const c = CONFLICT.find(x => x[0].test(im)); if (c) found.push({ im, name: c[1] });
    }
    res(found);
  }));
}
/* 0.20.15: Chrome Távoli asztal készenlét – a host szolgáltatás (chromoting) fut-e; ha áll, elindítjuk */
const scRun = args => new Promise(res => require('child_process').execFile('sc', args, { windowsHide: true, timeout: 15000 }, (e, out) => res(String(out || '') + (e && !out ? String(e.message || '') : ''))));
ipcMain.handle('sys:remote', wrap(async () => {
  if (process.platform !== 'win32') return { crd: 'csak Windowson' };
  remoteUntil = Date.now() + 2 * 3600e3; dccTop(true);
  let q = await scRun(['query', 'chromoting']);
  if (/1060|does not exist|nem létezik/i.test(q)) { log('távsegítség: a Chrome Távoli asztal nincs telepítve'); return { crd: 'nincs telepítve' }; }
  let started = false;
  if (!/RUNNING/i.test(q)) { await scRun(['start', 'chromoting']); await new Promise(r => setTimeout(r, 4000)); q = await scRun(['query', 'chromoting']); started = true; }
  const ok = /RUNNING/i.test(q);
  /* 0.20.16: a gép CRD-azonosítója (host_id) – a közvetlen csatlakozó linkhez; csak az azonosítót olvassuk ki, a kulcsot soha */
  let hostId = '';
  const pd = process.env.ProgramData || 'C:\\ProgramData';
  for (const f of ['host_unprivileged.json', 'host.json']) {
    try { const t = fs.readFileSync(path.join(pd, 'Google', 'Chrome Remote Desktop', f), 'utf8'); const m = /"host_id"\s*:\s*"([0-9a-f-]{20,64})"/i.exec(t); if (m) { hostId = m[1]; break; } } catch (e) { /* nincs vagy nem olvasható */ }
  }
  if (!hostId) log('távsegítség: a CRD-azonosító nem olvasható (host_unprivileged.json)');
  log('távsegítség: Chrome Távoli asztal ' + (ok ? (started ? 'elindítva' : 'fut') : 'nem fut (' + ((/STATE\s*:\s*\d+\s+(\w+)/i.exec(q) || [])[1] || 'ismeretlen') + ')'));
  return { crd: ok ? (started ? 'elindítva, fut' : 'fut') : 'nem fut', hostId };
}));
ipcMain.handle('sys:procs', wrap(async () => { const f = await procsFound(); return { list: [...new Set(f.map(x => x.name))] }; }));
ipcMain.handle('sys:kill', wrap(async () => {
  const f = await procsFound(); const cp = require('child_process');
  for (const x of f) await new Promise(r => cp.execFile('taskkill', ['/IM', x.im, '/T', '/F'], { windowsHide: true, timeout: 15000 }, () => r()));
  log('más kameraprogram bezárva: ' + (f.map(x => x.im).join(', ') || '–'));
  return [...new Set(f.map(x => x.name))];
}));
/* 0.20.0: önjavító kamera – a kamerakezelő (cbcam) újraindítása és újracsatlakozás (ugyanaz, ami kézzel segített) */
ipcMain.handle('cam:reset', wrap(async () => {
  if (cfg.camera !== 'dcc') { if (!cam) makeCam(); return cam.init(); }
  log('kamera-újracsatlakozás: a kamerakezelő újraindítása');
  const e = await dccR().restart(); if (e) throw new Error(e);
  makeCam(); const r = await cam.init(); log('kamera-újracsatlakozás kész: ' + (r || 'ok')); return r;
}));
/* 0.20.0: képernyőkép a panelnek (legfeljebb 1280 px széles JPEG) */
ipcMain.handle('win:shot', wrap(async () => { let im = await win.webContents.capturePage(); const sz = im.getSize(); if (sz.width > 1280) im = im.resize({ width: 1280, quality: 'good' }); return 'data:image/jpeg;base64,' + im.toJPEG(70).toString('base64'); }));
ipcMain.handle('cloud:shot', wrap(async d => cloud.shot(d)));
/* 0.20.0: felület – rendezvény alatti tilalom (hold), próba-csatorna, visszalépés az előzőre, azonnali frissítés */
const HOLD = () => path.join(app.getPath('userData'), 'ui-hold.json');
const held = () => { try { return Number(JSON.parse(fs.readFileSync(HOLD(), 'utf8')).until || 0) > Date.now(); } catch (e) { return false; } };
/* 0.20.7: tárhely (a Képek mappa meghajtója) és a régi rendezvények képeinek végleges törlése –
   a még feltöltésre váró (a sorban lévő) fájlt tartalmazó mappa kimarad */
/* 0.20.18: képek mappája – megnyitás az Intézőben / Finderben, másik mentési hely választása */
ipcMain.handle('pic:info', wrap(async () => ({ root: picRoot(), def: path.join(app.getPath('pictures'), 'CrazyBooth'), set: cfg.picRoot || '', bad: !!cfg.picRoot && picRoot() !== cfg.picRoot })));
ipcMain.handle('pic:open', wrap(async day => { const d = dayDir(), t = day && fs.existsSync(d) ? d : picRoot(); /* 0.20.19: alapból a gyökér (CrazyBooth) mappa */ fs.mkdirSync(t, { recursive: true }); const e = await require('electron').shell.openPath(t); if (e) throw new Error(e); return t; }));
ipcMain.handle('pic:pick', wrap(async reset => {
  if (reset) { cfg.picRoot = ''; saveCfg(); log('mentési hely: alap (' + picRoot() + ')'); return picRoot(); }
  const r = await require('electron').dialog.showOpenDialog(win, { title: 'Hová mentse a képeket?', defaultPath: picRoot(), properties: ['openDirectory', 'createDirectory'] });
  if (r.canceled || !r.filePaths || !r.filePaths[0]) return null;
  const dir = r.filePaths[0]; fs.mkdirSync(dir, { recursive: true }); fs.accessSync(dir, fs.constants.W_OK);
  cfg.picRoot = dir; saveCfg(); log('mentési hely: ' + dir); return dir;
}));
ipcMain.handle('sys:disk', wrap(async () => { const s = await fs.promises.statfs(picRoot()); const total = s.blocks * s.bsize, free = s.bavail * s.bsize; return { total, free, pct: total ? Math.round((1 - free / total) * 100) : 0 }; }));
function oldPics(days) {
  const root = picRoot(), lim = Date.now() - days * 864e5, q = new Set(), qd = path.join(app.getPath('userData'), 'queue');
  try { for (const f of fs.readdirSync(qd)) { try { const j = JSON.parse(fs.readFileSync(path.join(qd, f), 'utf8').replace(/^﻿/, '')); ['file', 'poster'].forEach(k => { if (j[k]) q.add(path.resolve(j[k]).toLowerCase()); }); } catch (e) { /* */ } } } catch (e) { /* */ }
  let dirs = []; try { dirs = fs.readdirSync(root, { withFileTypes: true }).filter(d => d.isDirectory()); } catch (e) { return []; }
  const out = [];
  for (const d of dirs) {
    const p = path.join(root, d.name); let newest = 0, size = 0, n = 0, busy = false;
    const walk = x => { for (const e of fs.readdirSync(x, { withFileTypes: true })) { const f = path.join(x, e.name); if (e.isDirectory()) walk(f); else { const st = fs.statSync(f); newest = Math.max(newest, st.mtimeMs); size += st.size; n++; if (q.has(path.resolve(f).toLowerCase())) busy = true; } } };
    try { walk(p); } catch (e) { continue; }
    const m = /^(\d{4}-\d{2}-\d{2})$/.exec(d.name), t = Math.max(m ? Date.parse(m[1] + 'T23:59:59') : 0, newest);
    if (t && t < lim && !busy) out.push({ dir: p, name: d.name, size, n });
  }
  return out;
}
ipcMain.handle('pics:old', wrap(async (days, del) => {
  const L = oldPics(Math.max(30, Number(days) || 30)), size = L.reduce((a, x) => a + x.size, 0);
  if (del) { L.forEach(x => fs.rmSync(x.dir, { recursive: true, force: true })); log('régi képek véglegesen törölve: ' + L.length + ' mappa, ' + Math.round(size / 1e6) + ' MB (' + L.map(x => x.name).join(', ') + ')'); }
  return { n: L.length, files: L.reduce((a, x) => a + x.n, 0), size };
}));
ipcMain.handle('ui:hold', wrap(async until => { fs.writeFileSync(HOLD(), JSON.stringify({ until: Number(until) || 0 })); return held(); }));
ipcMain.handle('ui:canary', wrap(async on => { on = !!on; if (!!cfg.uiCanary !== on) { cfg.uiCanary = on; saveCfg(); log('felület-csatorna: ' + (on ? 'próba' : 'stabil')); } return on; }));
ipcMain.handle('ui:check', wrap(async () => { if (await ui.check(20000)) { uiPending = true; win.webContents.send('ui:ready'); return true; } return false; }));
ipcMain.handle('ui:rollback', wrap(async () => { const v = ui.rollback(); if (!v) throw new Error('Nincs előző felület a gépen.'); log('felület visszaállítva az előzőre: ' + v); const e = ui.entry(); await win.loadFile(e.file); return v; }));

/* ---------- ablak */
app.on('second-instance', () => { try { if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); } } catch (e) { /* */ } });
app.whenReady().then(() => {
  loadCfg(); makeCam();
  lan = require('./lan').make({ picDir: () => picRoot(), log });
  cloud = require('./cloud').make({ dataDir: app.getPath('userData'), picDir: () => picRoot(), key: () => cfg.boothKey, log });
  log('indítás ' + app.getVersion() + ' ' + process.platform + (MOCK ? ' (próbamód)' : ''));
  setTimeout(() => { try { U().started(); } catch (e) { log('önfrissítés jelzés: ' + e.message); } }, 3000); /* az új változat visszajelez a cserélő szkriptnek */
  /* webkamera: Macen a rendszer engedélyt kér (Adatvédelem → Kamera); a felületnek a kamera / mikrofon kérését engedjük */
  if (MAC && systemPreferences.askForMediaAccess) { systemPreferences.askForMediaAccess('camera').then(ok => log('kamera-engedély: ' + ok)).catch(() => {}); }
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb) => cb(perm === 'media'));
  session.defaultSession.setPermissionCheckHandler((wc, perm) => perm === 'media');
  /* 0.21.0: Liene PixCut S1 matricanyomtató USB-n (WebUSB) – CSAK Macen; Windowson semmi nem változik */
  if (MAC) {
    const PIXCUT_VID = 0x302c, ds = session.defaultSession;
    ds.setPermissionCheckHandler((wc, perm) => perm === 'media' || perm === 'usb');
    ds.setDevicePermissionHandler(d => d.deviceType === 'usb' && !!d.device && d.device.vendorId === PIXCUT_VID);
    ds.on('select-usb-device', (e, det, cb) => { e.preventDefault(); const d = (det.deviceList || []).find(x => x.vendorId === PIXCUT_VID); cb(d ? d.deviceId : undefined); });
  }
  /* 0.17.2: a korábbi változatok által megjegyzett panel-belépés törlése (onnantól a panelablak mindig belépést kér) */
  try { const ses = require('electron').session.defaultSession; for (const o of ['https://eventcrazy.hu', 'https://tartalek.eventcrazy.hu']) ses.clearStorageData({ origin: o, storages: ['cookies', 'localstorage'] }).catch(() => {}); } catch (e) { /* */ }
  win = new BrowserWindow({
    fullscreen: !MOCK, kiosk: !MOCK, width: 1280, height: 800, backgroundColor: '#0E1220', autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false }
  });
  /* v0.9.1: a panel (pl. a sablonszerkesztő) a program fölött, keretes ablakban nyílik – bezárva vissza a programba; más címet a böngésző nyit meg */
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (!/^https:\/\/(eventcrazy\.hu|tartalek\.eventcrazy\.hu)\//.test(url)) { require('electron').shell.openExternal(url).catch(() => {}); return { action: 'deny' }; }
    /* 0.17.2: a panelablakot a program maga nyitja, saját, csak memóriában élő munkamenettel – a belépést nem jegyzi meg, bezárva elfelejti */
    const wa = require('electron').screen.getDisplayMatching(win.getBounds()).workArea;
    const child = new BrowserWindow({ parent: win, modal: false, fullscreenable: false, autoHideMenuBar: true, title: 'Crazy panel', backgroundColor: '#F5F3EF',
      x: wa.x + Math.round(wa.width * 0.03), y: wa.y + Math.round(wa.height * 0.04), width: Math.round(wa.width * 0.94), height: Math.round(wa.height * 0.92),
      webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, partition: 'cbpanel-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8) } });
    child.webContents.setWindowOpenHandler(({ url: u }) => { require('electron').shell.openExternal(u).catch(() => {}); return { action: 'deny' }; });
    child.on('closed', () => { if (!win.isDestroyed()) win.webContents.send('child:closed'); });
    child.loadURL(url).catch(e => log('panelablak: ' + e.message));
    return { action: 'deny' };
  });
  /* online felület: induláskor rövid (4 mp) frissítés-próba, utána a legfrissebb elérhető felület; 15 percenként újra */
  ui = require('./ui-update').make({ dataDir: app.getPath('userData'), bundled: path.join(__dirname, 'renderer', 'index.html'), shellVersion: app.getVersion(), log, canary: () => !!cfg.uiCanary });
  const boot = async () => { if ((!MOCK || process.argv.includes('--online')) && !held()) { try { await ui.check(4000); } catch (e) { /* */ } } else if (held()) log('felület-frissítés szünetel (rendezvény alatt)'); const e = (MOCK && !process.argv.includes('--online')) ? { file: path.join(__dirname, 'renderer', 'index.html'), v: 'helyi (fejlesztői)' } : ui.entry(); log('felület: ' + e.v); win.loadFile(e.file); };
  boot();
  setInterval(async () => { if ((MOCK && !process.argv.includes('--online')) || held()) return; if (await ui.check(15000)) { uiPending = true; win.webContents.send('ui:ready'); } }, 15 * 60 * 1000);
  dccR().watch(() => cfg.camera === 'dcc'); dccHide();
  globalShortcut.register('CommandOrControl+Shift+Q', () => app.quit());
  /* a kijelző ne aludjon el rendezvény közben */
  require('electron').powerSaveBlocker.start('prevent-display-sleep');
  /* 0.20.0: élőjel a lefagyás-észleléshez; a felület összeomlásakor / lefagyásakor újratöltés */
  const alive = () => { try { fs.writeFileSync(ALIVE(), JSON.stringify({ pid: process.pid, t: Date.now() })); } catch (e) { /* */ } };
  alive(); setInterval(alive, 5000);
  win.webContents.on('render-process-gone', (e, d) => { log('a felület összeomlott (' + (d && d.reason) + ') – újratöltés'); setTimeout(() => { try { win.loadFile(ui.entry().file); } catch (x) { /* */ } }, 1500); });
  let unr = null;
  win.on('unresponsive', () => { log('a felület nem válaszol'); clearTimeout(unr); unr = setTimeout(() => { log('a felület 30 mp-e nem válaszol – újratöltés'); try { win.webContents.forcefullyCrashRenderer(); } catch (x) { /* */ } }, 30000); });
  win.on('responsive', () => { if (unr) { clearTimeout(unr); unr = null; log('a felület újra válaszol'); } });
  /* 0.20.12: az ablak bezárása (X, Alt+F4) előtt a felület rákérdez a kezelői adatlapra; ha 2 mp-en belül nem jelez vissza
     (régi felület, lefagyás), a bezárás a megszokott módon megy. A program saját kilépése (gomb, Ctrl+Shift+Q, frissítés) nem kérdez. */
  win.on('close', e => {
    if (quitOk || MOCK) return;
    e.preventDefault();
    if (askT) return;
    askAck = false; win.webContents.send('app:askquit');
    askT = setTimeout(() => { askT = null; if (!askAck) { log('bezárás: a felület nem kérdezett – kilépés'); quitOk = true; app.quit(); } }, 2000);
  });
});
let quitOk = false, askAck = false, askT = null;
app.on('before-quit', () => { quitOk = true; });
ipcMain.handle('app:askquit:ack', wrap(async () => { askAck = true; clearTimeout(askT); askT = null; return true; }));
app.on('window-all-closed', () => app.quit());
app.on('will-quit', () => { if (dccRun) dccRun.stop(); });
process.on('uncaughtException', e => log('KRITIKUS ' + (e && e.stack || e)));
