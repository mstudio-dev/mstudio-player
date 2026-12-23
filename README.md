# MSTUDiO-Player

Web-App zum Abspielen und Üben von MIDI- und Audiodateien. Läuft im Browser auf Laptop, Tablet und Handy, lässt sich als App installieren und funktioniert danach ohne Internet. Die Dateien bleiben auf dem jeweiligen Gerät (IndexedDB), nichts wird hochgeladen.

## Starten

    ./start.sh        # dann http://localhost:8123 öffnen

Für andere Geräte (Mitmusiker, iPad) muss die App per HTTPS auf einem Webspace liegen, sonst gehen Installation und Offline-Betrieb nicht. Hochladen mit `./deploy.sh` (Probelauf) bzw. `./deploy.sh --live`: erzeugt `mappe/mappe.json` und `uebung/index.html` und schiebt App, Probentitel (`mappe/`) und Übungs-MP3s (`uebung/`) per rsync auf den Webspace aus `deploy.env` (Vorlage `deploy.env.beispiel`). Alles liegt hinter einer Anmeldeseite (`server/anmelden.php`, Benutzer `band`; ein Cookie hält das Gerät ein Jahr angemeldet, Apache prüft es über `server/htaccess-anmeldung`; ohne Anmeldung 302 statt 401/403, weil fail2ban auf dem InterNetX-Server sonst die Band aussperrt; neues Passwort meldet alle ab. Testordner daneben: `./deploy.sh --test`. Zechpreller nutzt noch Basic Auth, `server/htaccess`; Passwort-Hash in `.htpasswd-schlagerparty`, für Zechpreller getrennt in `.htpasswd-zechpreller`; das Klartext-Passwort steht nicht im Projekt). `mappe/`, `uebung/` und `.htpasswd-*` sind nicht im Git-Repo: `mappe/` füllt `python3 werkzeuge/mappe_fuellen.py <Schlagerparty-Repo>`: alle Titel der `setlist.csv` aus `hoervergleich/mfo/` (sonst `midi-vsti/`), Texte aus `texte/` (mit Akkorden aus `chordpro/`, Zeiten aus `lrc/`), das Textheft `texte/Schlagerparty_Texte.pdf` (im Player als Link „Textheft (PDF)“, `deploy.sh` hängt den Dateistand als `?v=` an), Reihenfolge und Namen in `mappe/reihenfolge.json`. `uebung/` füllt `node werkzeuge/uebung_klick.mjs [Teil des Titels …]` (einmalig `npm install`; nimmt `mappe/`): je Titel `NN Titel.mp3` für den Schlagzeuger, links das Arrangement ohne Schlagzeug (Mono), rechts ein Klick aus Tempo- und Taktart-Spur (Eins betont, außer in `OHNE_EINS`, z. B. Griechischer Wein mit Taktwechseln, die nicht in der Datei stehen), Klänge wie im Player. Alle Titel links auf dieselbe Lautheit `ZIEL_LUFS` (−22 LUFS nach EBU R128, `werkzeuge/lautheit.mjs`), Spitzen höchstens −1 dBFS: Das Arrangement geht beim Schlagzeuger zum Master. Fehlen die MP3s, bricht `deploy.sh` ab.

### Zechpreller (player.website-testdomain.de, All-Inkl)

`python3 werkzeuge/zechpreller.py <Pfad zu zechpreller-evs>` baut den kompletten Webordner in `paket/zechpreller/` (nicht im Git-Repo): App mit dem Namen der Band, `mappe/` mit allen Titeln aus `midi-evs/` samt Texten, Akkorden und Zeilenzeiten aus `lrc/`, `aufnahmen/` mit den EVS-Aufnahmen aus `audio/mp3/komplett/`. `mappe.json` nennt unter `aufnahmen` je MIDI-Datei die Adresse der MP3: Dann stehen in der Titelliste die Knöpfe „MIDI“ und „MP3“. Bei MP3 entfällt der Üben-Bereich, Text, Akkorde (in Originaltonart) und Songteile laufen weiter mit; Umschalten geht mitten im Lied. Die MP3 wird beim ersten Antippen geladen und bleibt auf dem Gerät. Lokal ansehen: `python3 -m http.server 8124 --bind 127.0.0.1 -d paket/zechpreller`. Die Schlagerparty-Seite (`deploy.sh`, `mappe/`, `uebung/`) ist davon unabhängig.

## Was sie kann

- MIDI (`.mid .midi .kar .rmi`) und Audio (`.mp3 .wav .m4a .aac .ogg .opus .flac .aif`)
- **Alles klingt in General MIDI**, mit eigenen Klängen (GeneralUser GS, 8 MB). Kein Keyboard nötig.
  - Yamaha-Dateien (Tyros, Genos, PSR): Sonderklänge werden über `js/yamaha.js` auf GM umgesetzt, MegaVoice-Geräusche weggefiltert, XG-Zusatz-Drumnoten auf GM gelegt
  - Roland-GS-Dateien behalten ihre Klangvarianten und GS-Einstellungen
  - Die Liste zeigt die Herkunft: `MIDI GM`, `MIDI GS`, `MIDI Yamaha`, `MIDI EVS` (Dateien fürs EVS mit EVS-Bänken, Klänge über `js/evs.js` auf GM)
- Liedtext: Karaoke mit Silben aus der MIDI-Datei, Songteile als Sprungmarken, eigener Text/Spickzettel je Titel (`.txt` mit gleichem Namen). Gibt es beides, schaltet „Eigenen Text zeigen“ / „Karaoke aus MIDI zeigen“ um
  - Eigener Text ohne Zeiten scrollt gleichmäßig mit (Pause nach eigenem Scrollen: 4 s)
  - **Zeiten mitklopfen:** Titel läuft von vorn, bei jedem Zeilenanfang „Zeile beginnt“ tippen (Taste J oder Eingabe). Danach läuft der eigene Text zeilenweise mit. „Als LRC speichern“ lädt die Zeiten als `.lrc` herunter; eine `.lrc` mit gleichem Namen bringt sie beim Import mit (passt die Zeilenzahl, bleibt der eigene Text, sonst gilt der LRC-Text). Für die Mappe: `.lrc` nach `lrc/` im Schlagerparty-Repo
- Akkorde:
  - **Aus der MIDI-Datei:** Yamaha-XF-Akkordspur (bei 17 der 28 Schlagerparty-Titel) als große Leiste „jetzt / dann“ über dem Text
  - **ChordPro:** Akkorde in eckigen Klammern vor der Silbe (`[D]Wind Nord-Ost, Start[G]bahn`), Abschnitte mit `{c: Refrain}`, andere `{Angaben}` und `#`-Zeilen werden ausgeblendet. Als `.cho` mit gleichem Namen importieren oder direkt in „Text bearbeiten“ tippen. Steht ein ChordPro-Text da, zeigt der Player ihn statt Karaoke, und die Leiste entfällt. Für die Mappe: `.cho` nach `chordpro/` im Schlagerparty-Repo (ersetzt die `.txt`)
  - Beide transponieren mit der Tonhöhe. Anzeige deutsch (H, B = Hb). Beim Lesen gilt B als Hb, sobald irgendwo im Text ein H-Akkord steht, sonst international (B = H, Bb = B); `Fis`, `Es`, `As` gehen auch
  - Abschnittsnamen und reine Akkordzeilen zählen beim Mitklopfen nicht als Zeile. „Akkorde ausblenden“ gilt fürs Gerät
- Üben: Tempo 50–130 % (Audio ohne Tonhöhenänderung), Tonhöhe ±12 Halbtöne (nur MIDI), Schleife A–B
- Instrumente (nur MIDI): Stumm, Solo, Lautstärke und Klang je Kanal, „Nur Bass + Schlagzeug“. Der Lautstärke-Regler zeigt die Kanallautstärke aus der Datei (CC 7 beim ersten Ton, 0–127, ohne Angabe 100); verstellte Werte stehen farbig. Gespeichert wird der Anteil am Dateiwert, Lautstärkeänderungen der Datei im Lied ziehen also mit
- Einstellungen werden je Titel gespeichert. Gleicher Dateiname mit neuem Inhalt → neue Fassung, Einstellungen bleiben
- **Klangausgabe** (Knopf „Klang: …“): eingebaute Klänge oder ein MIDI-Gerät (z. B. das EVS) per USB-Kabel oder USB-MIDI-Interface an MIDI IN. Dann geht die Originaldatei unverändert ans Gerät (EVS-Dateien mit EVS-Bänken klingen also mit den EVS-Klängen), `js/midiaus.js` plant die Ereignisse 120 ms voraus mit Zeitstempel (Test über ALSA „Midi Through“: Abweichung unter 2 ms, alle Noten richtig). Beim Springen werden SysEx, Bank/Programm, Regler und Pitch Bend bis zur Stelle nachgeschickt. Tonhöhe (ohne Schlagzeugkanal 10), Tempo, Stumm/Solo und Lautstärke (über CC 7) wirken mit, der Klang je Kanal nicht. Laut EVS-Handbuch: USB-C-Buchse „USB TO HOST“ (USB-MIDI mit zwei Anschlüssen; unter Android heißen beide „Ketron Evs“, die Liste zählt gleichnamige als „Anschluss 1/2“ durch und merkt sich die Wahl als `Name#Nummer`, dazu den Hersteller, wenn er nicht im Namen steht; Anschluss 1 spielt) oder DIN MIDI IN; die DIN-Buchse muss im EVS-Editor (Windows/macOS) unter Preferences auf „5-pin MIDI: GM“ stehen (sonst Keyboard-Betrieb), „5-pin MIDI Rx Channel“ bzw. „USB Host Rx Channel“ auf „All“. Geht über Web MIDI: Chrome/Edge auf Laptop und Android, **nicht auf iPhone/iPad**. Die Wahl bleibt gespeichert; wird das Gerät abgezogen, spielt der Player eingebaut weiter
- Titel antippen (auch „Nächster Titel“ und MIDI/MP3 bei einem anderen Titel) wählt nur aus, gestartet wird mit „Abspielen“. Nur „Danach weiterspielen“ startet den nächsten Titel von selbst. Der Zurück-Knopf springt immer an den Anfang des Titels, nie zum vorigen. Ein laufender Titel spielt von vorn weiter, ein angehaltener bleibt angehalten
- Tasten: Leertaste Start/Pause, Pfeil links/rechts 5 Sekunden
- **Band-Modus** (Knopf „Band“, Anleitung für die Band: [BAND-MODUS.md](BAND-MODUS.md); `deploy.sh` macht daraus `anleitung.html`, im Band-Dialog als „Anleitung“ verlinkt): ein Gerät spielt, bis zu drei weitere zeigen Titel, Text, Akkorde (mit derselben Transposition) und Liedteile synchron dazu, ohne Ton. Die Mitleser lassen sich nicht bedienen (kein Start, kein Sprung, kein Üben), „Eigenen Text zeigen“ und „Akkorde ausblenden“ gehen weiter. Alle Geräte im selben WLAN, die Titel auf jedem Gerät geladen (Abgleich über den Dateinamen)
  - **Mit Internet:** Der Master zeigt einen vierstelligen Code, die Mitleser geben ihn ein. Die Verbindungsdaten laufen einmal über `band.php` (Briefkasten im Temp-Ordner des Servers, hinter dem Band-Passwort, verfällt nach 10 Minuten), danach direkt im WLAN (WebRTC-Datenkanal, ohne STUN/TURN). Code und Rolle bleiben gespeichert: Nach Neuladen oder Abbruch finden sich die Geräte von selbst wieder
  - **Ohne Internet:** QR-Code-Tausch. Master: „Gerät per QR-Code verbinden“, Mitleser scannt, zeigt seine Antwort, Master scannt sie („Weiter: Antwort scannen“). Der Code enthält nur Zugangsdaten, Schlüssel-Fingerabdruck und Netzadressen; nach Abbruch neu verbinden
  - Gleichlauf: Der Master schickt bei jeder Änderung (Titel, Start, Sprung, Schleife, Tempo, Tonart) und sonst jede Sekunde Stelle und Uhrzeit, die Mitleser rechnen mit abgeglichener Uhr selbst weiter (im Test unter 50 ms Abstand). Bildschirm bleibt im Band-Modus an
  - Klingen sollte nur der Master: mehrere Geräte mit Ton wären hörbar versetzt
  - Kamera-Freigabe: Browser verstecken ihre WLAN-Adresse hinter einem `….local`-Namen, den die Gegenseite per Multicast auflösen muss; Android verwirft Multicast im WLAN oft (Pixel 8 + Fritzbox: „Geräte erreichen sich nicht“). Mit Kamera- oder Mikrofon-Freigabe nennt der Browser die echte Adresse, eine Seite reicht. Darum holt sich der Mitleser beim Verbinden kurz die Freigabe (`mitEchterAdresse` in `js/band.js`, Kamera bleibt aus), der Master nur beim QR-Weg
  - Android (neuere Versionen): Chrome braucht die Berechtigung fürs lokale Netzwerk („Lokales Netzwerk“ bzw. „Geräte in der Nähe“), sonst darf es keine Geräte im WLAN ansprechen (Pixel 8: erst danach verbunden). Die Fehlermeldung nennt das und zeigt die Adressen beider Seiten samt Verbindungsstand

## Aufbau

    index.html, app.css    Oberfläche
    js/app.js              Bedienung
    js/player.js           Wiedergabe (MIDI über den Synthesizer, Audio über <audio>)
    js/midi.js             MIDI lesen, auf GM bringen, Liedtext, Songteile und XF-Akkorde auslesen
    js/akkorde.js          Akkorde lesen (ChordPro, XF), transponieren, deutsch schreiben
    js/yamaha.js           erzeugt: Yamaha-Voice -> GM-Programm
    js/evs.js              erzeugt: EVS-Bank/Programm -> GM-Programm (Dateien aus midi-evs/ und hoervergleich/mfo/)
    js/store.js            Speicher im Browser
    js/midiaus.js          MIDI-Ausgang an ein Gerät (Web MIDI, vorausgeplant, Nachholen beim Springen)
    js/band.js             Band-Modus: Verbindung (WebRTC, Raumcode über band.php oder QR-Code), Uhrabgleich
    band.php               Vermittlung für den Raumcode (nur Verbindungsaufbau)
    sw.js                  Offline-Betrieb
    vendor/                spessasynth (Apache-2.0), GeneralUser GS (frei nutzbar), qrcode-generator (MIT) und jsQR (Apache-2.0)
                           für den Band-Modus ohne Internet, Lizenzen liegen bei
    werkzeuge/             yamaha_tabelle.py (yamaha.js + evs.js), mappe_fuellen.py, uebung_klick.mjs (Übungs-MP3s),
                           zechpreller.py (Webordner für Zechpreller), anleitung.py (anleitung.html aus BAND-MODUS.md)
    package.json           nur für uebung_klick.mjs (spessasynth_core, lamejs)

`js/yamaha.js` und `js/evs.js` neu erzeugen, wenn die Zuordnung im Zechpreller- oder Schlagerparty-Repo wächst (EVS-Klänge, die nur von Hand im MFO gewählt werden, stehen in `EVS_HAND` im Skript):

    python3 werkzeuge/yamaha_tabelle.py ~/Musikprojekte/schlagerparty/tabellen/EVS_Mapping_Voices.csv

Ändert sich eine Datei in `vendor/`, die Versionsnummer `VENDOR` in `sw.js` hochzählen (neue Dateien lädt der Service Worker auch so nach; Hochzählen lädt auf jedem Gerät die 8 MB Klänge neu). App-Dateien kommen ohne Versionswechsel an (zuerst Netz).

## Noch nicht drin

Test des MIDI-Ausgangs am echten EVS, Fußschalter, mehrere Setlists.
