<?php
// Vermittlung für den Band-Modus des MSTUDiO-Players: kleine Briefkästen je Raumcode, nur für den Verbindungsaufbau
// (Verbindungsdaten der Geräte, wenige Kilobyte). Danach reden die Geräte direkt im WLAN miteinander.
// Liegt hinter dem Band-Passwort (.htaccess); keine Datenbank, Briefkästen verfallen nach 10 Minuten.
//   POST band.php?raum=1234&an=master   Nachricht (JSON) einwerfen
//   GET  band.php?raum=1234&fuer=master  Nachrichten abholen (danach leer)
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

function ende($code, $inhalt = '[]') { http_response_code($code); exit($inhalt); }

$raum = $_GET['raum'] ?? '';
$wer = $_SERVER['REQUEST_METHOD'] === 'POST' ? ($_GET['an'] ?? '') : ($_GET['fuer'] ?? '');
if (!preg_match('/^\d{4}$/', $raum) || !preg_match('/^[a-z0-9]{1,24}$/', $wer)) ende(400);

$ordner = sys_get_temp_dir() . '/mstudio-band';
if (!is_dir($ordner) && !@mkdir($ordner, 0700) && !is_dir($ordner)) ende(500);
foreach (glob("$ordner/*.json") ?: [] as $alt) if (filemtime($alt) < time() - 600) @unlink($alt);

$datei = "$ordner/$raum-$wer.json";
$fp = fopen($datei, 'c+');
if (!$fp || !flock($fp, LOCK_EX)) ende(500);
$post = json_decode(stream_get_contents($fp) ?: '[]', true) ?: [];

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
  $nachricht = json_decode(file_get_contents('php://input', false, null, 0, 32768), true);
  if (!is_array($nachricht)) { flock($fp, LOCK_UN); ende(400); }
  $post = array_slice(array_merge($post, [$nachricht]), -20);
  $antwort = '[]';
} else {
  $antwort = json_encode($post);
  $post = [];
}
ftruncate($fp, 0);
rewind($fp);
fwrite($fp, json_encode($post));
fflush($fp);
flock($fp, LOCK_UN);
fclose($fp);
echo $antwort;
