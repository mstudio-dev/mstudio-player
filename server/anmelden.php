<?php
// Anmeldeseite der Band (statt des grauen Browser-Fensters): normales Formular, damit Safari und andere das Passwort speichern.
// Zugangsdaten wie bisher in .htpasswd. Wer angemeldet ist, hat ein Cookie mit einem Schlüssel, der aus .htpasswd abgeleitet
// ist; Apache prüft es bei jeder Datei (server/htaccess-anmeldung). Neues Passwort = neuer Schlüssel = alle abgemeldet.
// Antwortet auch bei falschem Passwort mit 200, nicht 401/403: Der Server sperrt Adressen nach wenigen Fehlern (fail2ban).
const COOKIE = '__Secure-schlagerparty';
const DAUER = 31536000; // 1 Jahr; jeder Besuch verlängert (Set-Cookie in server/htaccess-anmeldung)
const VERSUCHE = 10;    // falsche Passwörter je Anschluss in 15 Minuten

header('Cache-Control: no-store');
header('X-Robots-Tag: noindex, nofollow');
header('X-Frame-Options: DENY');
header('Referrer-Policy: same-origin');

$basis = rtrim(dirname($_SERVER['SCRIPT_NAME']), '/') . '/';
$zugang = trim((string) @file_get_contents(__DIR__ . '/.htpasswd'));
if (strpos($zugang, ':') === false) { http_response_code(500); exit('Zugang ist nicht eingerichtet.'); }
$schluessel = hash('sha256', "mstudio-anmeldung\n$zugang"); // gleiche Rechnung in deploy.sh

/** Apache-MD5 ($apr1$, so schreibt es openssl passwd -apr1); PHP kann das nicht von Haus aus */
function apr1($pw, $salz) {
  $len = strlen($pw);
  $text = $pw . '$apr1$' . $salz;
  $bin = md5($pw . $salz . $pw, true);
  for ($i = $len; $i > 0; $i -= 16) $text .= substr($bin, 0, min(16, $i));
  for ($i = $len; $i > 0; $i >>= 1) $text .= ($i & 1) ? "\0" : $pw[0];
  $bin = md5($text, true);
  for ($i = 0; $i < 1000; $i++) {
    $neu = ($i & 1) ? $pw : $bin;
    if ($i % 3) $neu .= $salz;
    if ($i % 7) $neu .= $pw;
    $neu .= ($i & 1) ? $bin : $pw;
    $bin = md5($neu, true);
  }
  $abc = './0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
  $aus = '';
  $teil = function ($wert, $n) use ($abc, &$aus) { while ($n-- > 0) { $aus .= $abc[$wert & 63]; $wert >>= 6; } };
  foreach ([[0, 6, 12], [1, 7, 13], [2, 8, 14], [3, 9, 15], [4, 10, 5]] as [$a, $b, $c]) $teil(ord($bin[$a]) << 16 | ord($bin[$b]) << 8 | ord($bin[$c]), 4);
  $teil(ord($bin[11]), 2);
  return '$apr1$' . $salz . '$' . $aus;
}

function stimmt($benutzer, $pw, $zugang) {
  if ($pw === '' || strlen($pw) > 200) return false;
  $ok = false;
  foreach (preg_split('/\R/', $zugang) as $zeile) {
    [$name, $hash] = explode(':', $zeile, 2) + ['', ''];
    $passt = strpos($hash, '$apr1$') === 0 ? hash_equals($hash, apr1($pw, explode('$', $hash)[2])) : password_verify($pw, $hash);
    if ($passt && $name !== '' && strcasecmp($name, $benutzer) === 0) $ok = true;
  }
  return $ok;
}

/** Fehlversuche je Anschluss (nur als Prüfsumme, verfällt nach 15 Minuten) */
function fehlversuche($neu = false) {
  $ordner = sys_get_temp_dir() . '/mstudio-anmeldung';
  if (!is_dir($ordner)) @mkdir($ordner, 0700);
  foreach (glob("$ordner/*") ?: [] as $alt) if (@filemtime($alt) < time() - 900) @unlink($alt);
  $datei = "$ordner/" . hash('sha256', __DIR__ . ($_SERVER['REMOTE_ADDR'] ?? ''));
  if ($neu) @file_put_contents($datei, '.', FILE_APPEND | LOCK_EX);
  clearstatcache();
  return is_file($datei) ? (int) filesize($datei) : 0;
}

/** Nur Adressen innerhalb des Players, sonst zur Startseite */
function innen($adresse, $basis) {
  $ok = preg_match('#^' . preg_quote($basis, '#') . '[A-Za-z0-9_.%?=&/-]*$#D', $adresse) && !preg_match('#\.\.|//|anmelden\.php#', $adresse);
  return $ok ? $adresse : $basis;
}

$zurueck = innen((string) ($_POST['zurueck'] ?? $_GET['zurueck'] ?? ''), $basis);
$benutzer = 'band';
$fehler = '';

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
  $benutzer = trim((string) ($_POST['benutzer'] ?? ''));
  if (fehlversuche() >= VERSUCHE) {
    $fehler = 'Zu viele Versuche. Bitte warte 15 Minuten und probiere es dann noch einmal.';
  } elseif (stimmt($benutzer, (string) ($_POST['passwort'] ?? ''), $zugang)) {
    setcookie(COOKIE, $schluessel, ['expires' => time() + DAUER, 'path' => $basis, 'secure' => true, 'httponly' => true, 'samesite' => 'Lax']);
    header("Location: $zurueck", true, 303);
    exit;
  } else {
    fehlversuche(true);
    $fehler = 'Benutzer oder Passwort stimmt nicht. Achte auf Groß- und Kleinschreibung.';
  }
} elseif (hash_equals($schluessel, (string) ($_COOKIE[COOKIE] ?? ''))) {
  header("Location: $basis", true, 303);
  exit;
}
$h = fn($s) => htmlspecialchars($s, ENT_QUOTES, 'UTF-8');
?>
<!DOCTYPE html>
<html lang="de">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <meta name="theme-color" content="#14201c">
  <meta name="robots" content="noindex, nofollow">
  <meta name="apple-mobile-web-app-capable" content="yes">
  <meta name="apple-mobile-web-app-title" content="MSTUDiO">
  <title><?= $fehler ? 'Fehler: ' : '' ?>Anmelden – Schlagerparty</title>
  <link rel="icon" type="image/svg+xml" href="<?= $h($basis) ?>icons/icon.svg">
  <link rel="apple-touch-icon" href="<?= $h($basis) ?>icons/apple-touch-icon.png">
  <style>
    * { box-sizing: border-box; margin: 0; }
    html { -webkit-text-size-adjust: 100%; color-scheme: dark; }
    body { min-height: 100dvh; background: #14201c; color: #f4efe3; font: 18px/1.45 system-ui, -apple-system, "Segoe UI", sans-serif;
      padding: max(32px, env(safe-area-inset-top)) 24px 32px; }
    main { max-width: 400px; margin: 0 auto; padding-top: 6vh; }
    h1 { font-size: clamp(2.3rem, 12vw, 3.2rem); line-height: 1.05; letter-spacing: -.02em; }
    .player { display: flex; align-items: center; gap: 8px; margin-bottom: 14px; color: #b3c2ba; }
    .player img { height: 20px; width: auto; }
    .dazu { margin: 10px 0 28px; color: #b3c2ba; }
    label { display: block; margin-bottom: 6px; font-weight: 650; }
    input:not([type=checkbox]) { width: 100%; min-height: 52px; margin-bottom: 18px; padding: 10px 12px; font: inherit; color: inherit;
      background: #1d2d27; border: 1px solid #6f887d; border-radius: 8px; }
    [hidden] { display: none !important; }
    .zeigen { display: flex; align-items: center; gap: 10px; min-height: 44px; margin: -8px 0 14px; font-weight: 400; }
    .zeigen input { width: 22px; height: 22px; accent-color: #f2b33d; }
    button { width: 100%; min-height: 56px; font: inherit; font-weight: 650; color: #14201c; background: #f2b33d; border: 0; border-radius: 8px; cursor: pointer; }
    button:hover { background: #ffc85f; }
    :focus-visible { outline: 3px solid #f2b33d; outline-offset: 2px; }
    button:focus-visible { outline-color: #f4efe3; }
    .fehler { margin-bottom: 20px; padding: 12px 14px; border-left: 4px solid #f08a7c; background: #1d2d27; }
  </style>
</head>
<body>
<main>
  <p class="player"><img src="<?= $h($basis) ?>icons/logo-mstudio.png" alt="MSTUDiO" width="500" height="117"> Player</p>
  <h1>Schlagerparty</h1>
  <p class="dazu">Nur für die Band. Dieses Gerät bleibt angemeldet.</p>
  <?php if ($fehler): ?><p class="fehler" role="alert" id="fehler"><?= $h($fehler) ?></p><?php endif ?>
  <form method="post" action="<?= $h($basis) ?>anmelden.php">
    <input type="hidden" name="zurueck" value="<?= $h($zurueck) ?>">
    <label for="benutzer">Benutzer</label>
    <input type="text" id="benutzer" name="benutzer" value="<?= $h($benutzer) ?>" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" required>
    <label for="passwort">Passwort</label>
    <input type="password" id="passwort" name="passwort" autocomplete="current-password" required<?= $fehler ? ' aria-describedby="fehler" autofocus' : '' ?>>
    <label class="zeigen" id="zeigen" hidden><input type="checkbox"> Passwort anzeigen</label>
    <button type="submit">Anmelden</button>
  </form>
</main>
<script>
  const z = document.getElementById('zeigen'), p = document.getElementById('passwort');
  z.hidden = false;
  z.firstChild.onchange = (e) => { p.type = e.target.checked ? 'text' : 'password'; };
  p.form.onsubmit = () => { p.type = 'password'; }; // sonst speichern manche Browser es nicht
</script>
</body>
</html>
