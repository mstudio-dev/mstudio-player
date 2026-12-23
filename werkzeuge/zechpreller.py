#!/usr/bin/env python3
"""Baut den kompletten Webordner für player.website-testdomain.de (All-Inkl) in paket/zechpreller/.

Aufruf:  python3 werkzeuge/zechpreller.py <Pfad zum Repo zechpreller-evs>      (Windows: py statt python3)

- App wie im Projekt, mit dem Namen der Band in Titel, Manifest und Anleitung
- mappe/: alle Titel aus midi-evs/, dazu aus lrc/ je Titel eine .cho (Text mit Akkorden) und eine .lrc (Zeilenzeiten).
  Beides ist nötig: Der Player übernimmt aus .lrc nur Text und Zeiten, die Akkorde in eckigen Klammern nicht
- aufnahmen/: EVS-Aufnahmen aus audio/mp3/komplett/, im Player je Titel als „MP3“ wählbar (keine eigene Seite, keine
  Übungs-MP3s mit Klick: die Band hat keinen Live-Schlagzeuger)
- Programme aus setlisten/*.txt (z. B. Weinfest.txt): im Player wählbar, Titel nach Sets gegliedert
"""
import json, os, re, shutil, subprocess, sys, urllib.parse
from pathlib import Path

BAND = 'Zechpreller'
APP = Path(__file__).resolve().parent.parent
ZIEL = APP / 'paket' / 'zechpreller'
# Auf der obersten Ebene einer Domain belegt Apache /icons/ selbst (404), darum heißt der Ordner hier anders
SYMBOLE = 'symbole'
# Anzeigenamen, wo der Dateiname Umlaute oder Apostrophe umschreibt
NAMEN = {
    'Boehmischer Traum': 'Böhmischer Traum', 'Cordula Gruen': 'Cordula Grün', 'Der alte Jaeger': 'Der alte Jäger',
    'Fuerstenfeld': 'Fürstenfeld', 'Grossvater': 'Großvater', 'Himbeereis zum Fruestueck': 'Himbeereis zum Frühstück',
    'Ich lass fuer dich das Licht an': 'Ich lass für dich das Licht an',
    'Vue schoener is des Gfuehl': 'Vü schöner is des Gfühl', 'Aber dich gibts nur einmal': "Aber dich gibt's nur einmal",
    'Dont stop believing': "Don't stop believing", 'Its a real good feeling': "It's a real good feeling",
    'Youre the one that i want': "You're the one that I want", 'One Moment in Time_Eb': 'One Moment in Time (Es)',
    'One moment in time_Bb': 'One Moment in Time (B)', 'Follow Me G': 'Follow Me (G)',
}
STEMPEL = re.compile(r'\[\d+:\d+(?:[.:]\d+)?\]')


def ersetze(text, alt, neu):
    if alt not in text:
        sys.exit(f'Abbruch: „{alt}“ nicht gefunden, Vorlage hat sich geändert')
    return text.replace(alt, neu)


def schreibe(pfad, text):
    pfad.parent.mkdir(parents=True, exist_ok=True)
    pfad.write_text(text, encoding='utf-8', newline='\n')


def schluessel(s):
    """wie schluessel() in js/app.js: so ordnet der Player Texte den Titeln zu"""
    s = re.sub(r'^\d+[\s._-]+', '', s).lower()
    for a, b in (('ä', 'ae'), ('ö', 'oe'), ('ü', 'ue'), ('ß', 'ss')):
        s = s.replace(a, b)
    return re.sub(r'[^a-z0-9]', '', s)


# Die Yamaha-Lyrics schreiben Umlaute meist um (fuer, schoen); im Player stehen sie wie bei der Schlagerparty als ä, ö, ü.
# Kein Umlaut: ue nach e, a oder q (Feuer, Frauen, Queen) und diese fremdsprachigen und deutschen Wörter
KEIN_UMLAUT = {'aeroplano', 'blue', 'blues', 'does', 'due', 'dues', 'goes', 'guess', 'heroes', 'joe', 'paella', 'poesie',
               'shoes', 'soeben', 'statue', 'true', 'zuerst'}


def umlaute(text):
    """fuer → für, Gefuehl → Gefühl, Akkorde in [ ] und Zeitstempel bleiben unberührt"""
    def teil(w):
        w = re.sub(r'(?<![eaqEAQ])ue', 'ü', w)
        for a, b in (('Ue', 'Ü'), ('ae', 'ä'), ('Ae', 'Ä'), ('oe', 'ö'), ('Oe', 'Ö')):
            w = w.replace(a, b)
        return w

    def wort(m):                                        # ein Wort, auch wenn Akkorde darin stehen (Pael[G]la)
        w = m.group(0)
        if w[0] == '[' or re.sub(r'\[[^\]]*\]', '', w).lower() in KEIN_UMLAUT:
            return w
        return re.sub(r'\[[^\]]*\]|[^\[]+', lambda t: t.group(0) if t.group(0)[0] == '[' else teil(t.group(0)), w)
    return re.sub(r'\[[^\]\n]*\]|[A-Za-zÄÖÜäöüß]+(?:(?:\[[^\]\n]*\])+[A-Za-zÄÖÜäöüß]+)*', wort, text)


def teile_lrc(text):
    """LRC mit Akkorden -> (ChordPro-Text, LRC nur mit Textzeilen). Beide haben gleich viele Textzeilen."""
    cho, lrc = [], []
    for z in text.splitlines():
        m = STEMPEL.match(z)
        if not m:
            continue                                    # Kopfzeile [ti:…]
        inhalt = STEMPEL.sub('', z).strip()
        cho.append(inhalt)
        nur_text = re.sub(r'\[[^\]]*\]', '', inhalt).strip()
        if nur_text:
            lrc.append(m[0] + nur_text)
    return '\n'.join(cho).strip() + '\n', '\n'.join(lrc) + '\n'


def baue_app():
    for name in ('app.css', 'sw.js', 'favicon.ico', 'band.php'):
        shutil.copy2(APP / name, ZIEL / name)
    for name in ('js', 'vendor'):
        shutil.copytree(APP / name, ZIEL / name)
    shutil.copytree(APP / 'icons', ZIEL / SYMBOLE)
    seite = (APP / 'index.html').read_text(encoding='utf-8')
    seite = ersetze(seite, '<title>MSTUDiO-Player</title>', f'<title>{BAND} – MSTUDiO-Player</title>')
    seite = ersetze(seite, 'apple-mobile-web-app-title" content="MSTUDiO"', f'apple-mobile-web-app-title" content="{BAND}"')
    schreibe(ZIEL / 'index.html', seite)
    manifest = json.loads((APP / 'manifest.webmanifest').read_text(encoding='utf-8'))
    manifest.update(name=f'{BAND} – MSTUDiO-Player', short_name=BAND)
    schreibe(ZIEL / 'manifest.webmanifest', json.dumps(manifest, ensure_ascii=False, indent=2) + '\n')
    subprocess.run([sys.executable, '-X', 'utf8', 'werkzeuge/anleitung.py', str(ZIEL / 'anleitung.html'), BAND], cwd=APP, check=True)
    for name in ('index.html', 'manifest.webmanifest', 'sw.js', 'anleitung.html'):
        schreibe(ZIEL / name, ersetze((ZIEL / name).read_text(encoding='utf-8'), 'icons/', f'{SYMBOLE}/'))


def baue_mappe(repo):
    mappe = ZIEL / 'mappe'
    mappe.mkdir()
    titel = sorted((repo / 'midi-evs').glob('*.mid'), key=lambda p: schluessel(NAMEN.get(p.stem, p.stem)))
    if not titel:
        sys.exit('Abbruch: keine Titel in midi-evs/')
    doppelt = {schluessel(p.stem) for p in titel}
    if len(doppelt) != len(titel):
        sys.exit('Abbruch: zwei Titel haben für den Player denselben Namen, Texte würden vertauscht')
    texte, ohne = [], []
    for p in titel:
        shutil.copy2(p, mappe / p.name)
        quelle = repo / 'lrc' / f'{p.stem}.lrc'
        if not quelle.exists():
            ohne.append(p.stem)
            continue
        cho, lrc = teile_lrc(umlaute(quelle.read_text(encoding='utf-8-sig')))
        if not lrc.strip():                             # Instrumental: nur Akkorde, die zeigt die Leiste „jetzt / dann“ aus der MIDI-Datei
            ohne.append(p.stem)
            continue
        schreibe(mappe / f'{p.stem}.cho', cho)
        schreibe(mappe / f'{p.stem}.lrc', lrc)
        texte += [f'{p.stem}.cho', f'{p.stem}.lrc']
    # Aufnahme je Titel: im Player wählbar (MIDI/MP3), wird erst beim Antippen geladen; ?v= mit dem Dateistand für neue Fassungen
    aufnahmen = {}
    for p in titel:
        mp3 = repo / 'audio' / 'mp3' / 'komplett' / f'{p.stem}.mp3'
        if mp3.exists():
            aufnahmen[p.name] = f'aufnahmen/{urllib.parse.quote(mp3.name)}?v={int(mp3.stat().st_mtime)}'
    schreibe(mappe / 'mappe.json', json.dumps({
        'name': f'{BAND}-Titel', 'dateien': [p.name for p in titel] + texte,
        'namen': {p.name: NAMEN[p.stem] for p in titel if p.stem in NAMEN},
        'aufnahmen': aufnahmen, 'programme': lies_programme(repo, titel)}, ensure_ascii=False, indent=1))
    print(f'mappe: {len(titel)} Titel, {len(texte) // 2} Texte' + (f', ohne Text: {", ".join(ohne)}' if ohne else ''))
    return titel


def lies_programme(repo, titel):
    """setlisten/<Programm>.txt: "## Set-Name", darunter Titel (Anzeigename oder Dateiname), "# …" ist eine Anmerkung"""
    nach_name = {}
    for p in titel:
        nach_name[schluessel(p.stem)] = p.name
        nach_name[schluessel(NAMEN.get(p.stem, p.stem))] = p.name
    programme, fehler = [], []
    for datei in sorted((repo / 'setlisten').glob('*.txt')):
        sets = []
        for nr, zeile in enumerate(datei.read_text(encoding='utf-8-sig').splitlines(), 1):
            zeile = zeile.strip()
            if zeile.startswith('##'):
                sets.append({'name': zeile.lstrip('#').strip(), 'dateien': []})
            elif zeile and not zeile.startswith('#'):
                mid = nach_name.get(schluessel(zeile))
                if not mid:
                    fehler.append(f'{datei.name} Zeile {nr}: „{zeile}“ gibt es nicht in midi-evs/')
                elif not sets:
                    fehler.append(f'{datei.name} Zeile {nr}: Titel vor der ersten Set-Überschrift (## …)')
                else:
                    sets[-1]['dateien'].append(mid)
        sets = [x for x in sets if x['dateien']]
        if sets:
            programme.append({'name': datei.stem, 'sets': sets})
            print(f'programm {datei.stem}: {len(sets)} Sets, {sum(len(x["dateien"]) for x in sets)} Titel')
    if fehler:
        sys.exit('Abbruch, Setliste prüfen:\n' + '\n'.join(fehler))
    return programme


def baue_aufnahmen(repo, titel):
    ordner = ZIEL / 'aufnahmen'
    ordner.mkdir()
    anzahl, fehlt = 0, []
    for p in titel:
        mp3 = repo / 'audio' / 'mp3' / 'komplett' / f'{p.stem}.mp3'
        if not mp3.exists():
            fehlt.append(p.stem)
            continue
        try:
            os.link(mp3, ordner / mp3.name)             # spart 600 MB; geht nur auf demselben Laufwerk
        except OSError:
            shutil.copy2(mp3, ordner / mp3.name)
        anzahl += 1
    print(f'aufnahmen: {anzahl} MP3' + (f', fehlt: {", ".join(fehlt)}' if fehlt else ''))


if __name__ == '__main__':
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    repo = Path(sys.argv[1]).resolve()
    if not (repo / 'midi-evs').is_dir():
        sys.exit(f'Abbruch: {repo} enthält kein midi-evs/')
    if ZIEL.exists():
        shutil.rmtree(ZIEL)
    ZIEL.mkdir(parents=True)
    baue_app()
    baue_aufnahmen(repo, baue_mappe(repo))
    print(f'Fertig: {ZIEL}')
