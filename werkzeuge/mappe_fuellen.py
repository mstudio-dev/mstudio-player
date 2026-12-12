#!/usr/bin/env python3
"""Füllt mappe/ mit allen Titeln der Setlist aus dem Schlagerparty-Repo.

Aufruf:  python3 werkzeuge/mappe_fuellen.py <Pfad zum Schlagerparty-Repo>

MIDI aus hoervergleich/mfo/ (die Mischung des Nutzers fürs EVS; der Player setzt sie auf GM um),
sonst aus midi-vsti/. Texte aus texte/ ("05 Und es war Sommer.txt" -> "Und es war Sommer.txt"), geklopfte Zeilenzeiten aus lrc/
("Und es war Sommer.lrc", im Player mit „Zeiten mitklopfen“ erzeugt und „Als LRC speichern“ heruntergeladen).
Textheft texte/Schlagerparty_Texte.pdf (Link im Player). Texte mit Akkorden aus chordpro/ ("Und es war Sommer.cho" oder "05 Und es war Sommer.cho"); gibt es eine, ersetzt sie die .txt.
Reihenfolge und Anzeigenamen nach setlist.csv in mappe/reihenfolge.json (liest deploy.sh).
"""
import csv, json, re, shutil, sys
from pathlib import Path

UMLAUTE = {'Ueber den Wolken': 'Über den Wolken', 'Traenen luegen nicht': 'Tränen lügen nicht',
           'Rote Lippen soll man kuessen': 'Rote Lippen soll man küssen'}

repo = Path(sys.argv[1])
ziel = Path(__file__).resolve().parent.parent / 'mappe'
ziel.mkdir(exist_ok=True)
for alt in ziel.glob('*'):
    if alt.suffix.lower() in ('.mid', '.midi', '.txt', '.cho', '.lrc', '.json', '.pdf'):
        alt.unlink()

texte = {p.stem.split(' ', 1)[1]: p for p in (repo / 'texte').glob('[0-9][0-9] *.txt')}
cho = {re.sub(r'^\d+ ', '', p.stem): p for p in (repo / 'chordpro').glob('*.cho')}
reihe, fehlt = [], []
for z in csv.DictReader(open(repo / 'setlist.csv', encoding='utf-8-sig'), delimiter=';'):
    datei = Path(z['Datei']).name
    quelle = next((q for q in (repo / 'hoervergleich' / 'mfo' / datei, repo / 'midi-vsti' / datei) if q.exists()), None)
    if not quelle:
        fehlt.append(datei)
        continue
    shutil.copy2(quelle, ziel / datei)
    titel = Path(datei).stem
    if titel in cho:
        shutil.copy2(cho[titel], ziel / f'{titel}.cho')
    elif titel in texte:
        shutil.copy2(texte[titel], ziel / f'{titel}.txt')
    else:
        fehlt.append(f'Text zu {titel}')
    lrc = repo / 'lrc' / f'{titel}.lrc'
    if lrc.exists():
        shutil.copy2(lrc, ziel / lrc.name)
    reihe.append([datei, UMLAUTE.get(z['Titel'], z['Titel'])])
    print(f"{z['Nr']:>2} {datei:38} {quelle.parent.name:8} {'Akk.' if titel in cho else 'Text' if titel in texte else '-':5} {'LRC' if lrc.exists() else ''}")

heft = repo / 'texte' / 'Schlagerparty_Texte.pdf'
if heft.exists():
    shutil.copy2(heft, ziel / heft.name)
    print(f'Textheft: {heft.name}')
else:
    fehlt.append('Textheft (texte/Schlagerparty_Texte.pdf)')
(ziel / 'reihenfolge.json').write_text(json.dumps(reihe, ensure_ascii=False, indent=1), encoding='utf-8')
print(f'{len(reihe)} Titel -> mappe/')
if fehlt:
    print('Fehlt:', ', '.join(fehlt))
