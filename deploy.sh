#!/usr/bin/env bash
# Lädt den MSTUDiO-Player per rsync/SSH auf einen Webspace (Ziel steht in deploy.env, Vorlage: deploy.env.beispiel).
#   ./deploy.sh          → Probelauf, zeigt nur, was übertragen würde
#   ./deploy.sh --live   → wirklich hochladen
# Vorher: mappe/ mit den Probentiteln (.mid/.mp3 + gleichnamige .txt/.cho/.lrc) und uebung/ mit den MP3s füllen.
# Passwort ändern: htpasswd -c .htpasswd band   (oder: printf 'band:%s\n' "$(openssl passwd -apr1)" > .htpasswd)
set -euo pipefail
cd "$(dirname "$0")"

[[ -f deploy.env ]] || { echo "Fehlt: deploy.env (Vorlage: deploy.env.beispiel)"; exit 1; }
source deploy.env

[[ -f .htpasswd ]] || { echo "Fehlt: .htpasswd (Zugang für die Band, siehe Kopf dieses Skripts)"; exit 1; }
# mappe/ und uebung/ sind nicht im Git-Repo; leer hochladen würde sie auf dem Server löschen (--delete)
for d in mappe uebung; do
  ls "$d" 2>/dev/null | grep -qiE '\.(mid|midi|kar|mp3)$' || { echo "Fehlt oder leer: $d/ (Inhalte aus dem Schlagerparty-Repo, siehe README)"; exit 1; }
done

# mappe/mappe.json: alle Titel und Texte im Ordner. Reihenfolge und Anzeigenamen aus mappe/reihenfolge.json
# (werkzeuge/mappe_fuellen.py), sonst nach Dateinamen
python3 - <<'PY'
import json, os, re
alle = sorted(f for f in os.listdir('mappe') if re.search(r'\.(mid|midi|kar|mp3|m4a|wav|txt|cho|lrc)$', f, re.I))
reihe = json.load(open('mappe/reihenfolge.json', encoding='utf-8')) if os.path.exists('mappe/reihenfolge.json') else []
vorn = [d for d, _ in reihe if d in alle]
d = vorn + [f for f in alle if f not in vorn]
mappe = {'name': 'Schlagerparty-Titel', 'dateien': d, 'namen': {d: n for d, n in reihe}}
# Textheft (PDF): Link im Player; ?v= mit dem Stand der Datei, damit kein altes Heft aus dem Browser-Cache kommt
heft = sorted(f for f in os.listdir('mappe') if f.lower().endswith('.pdf'))
if heft:
    mappe['textheft'] = f"{heft[0]}?v={int(os.path.getmtime('mappe/' + heft[0]))}"
json.dump(mappe, open('mappe/mappe.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print(f"mappe.json: {len(d)} Dateien" + (f", Textheft {heft[0]}" if heft else ''))
PY

# uebung/index.html: Seite mit allen MP3s zum Anhören und Herunterladen (aus werkzeuge/uebung_klick.mjs: „NN Titel.mp3“)
python3 - <<'PY'
import html, os, re, urllib.parse
mp3 = sorted(f for f in os.listdir('uebung') if f.lower().endswith('.mp3'))
def titel(f):
    m = re.match(r'(\d+) (.*)\.mp3$', f, re.I)
    return f'<span class="nr">{int(m[1])}</span> {html.escape(m[2])}' if m else html.escape(f[:-4])
eintraege = '\n'.join(
    f'<li><h2>{titel(f)}</h2><audio controls preload="none" src="{urllib.parse.quote(f)}"></audio>'
    f'<a href="{urllib.parse.quote(f)}" download>Herunterladen</a></li>' for f in mp3)
open('uebung/index.html', 'w', encoding='utf-8').write(f'''<!DOCTYPE html>
<html lang="de"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow"><link rel="icon" href="../icons/icon.svg"><title>Schlagerparty – Übungsaufnahmen</title>
<style>body{{font:17px/1.5 system-ui,sans-serif;background:#14201c;color:#f4efe3;margin:0 auto;max-width:640px;padding:20px}}
h1{{font-size:1.4rem}}h2{{font-size:1.05rem;margin:0 0 6px}}ul{{list-style:none;padding:0}}li{{background:#1d2d27;border-radius:10px;padding:14px;margin-bottom:12px}}
audio{{width:100%;display:block;margin-bottom:6px}}a{{color:#f2b33d}}p{{color:#b3c2ba}}.nr{{color:#f2b33d;display:inline-block;min-width:1.6em}}</style></head>
<body><h1>Schlagerparty – Übungsaufnahmen</h1>
<p>Zum Mitspielen am Schlagzeug: alle Titel der Setlist ohne Schlagzeug, mit Klick.
<strong>Links</strong> das ganze Arrangement (Bass und Begleitung, ohne Gitarren, Chor und Melodie),
<strong>rechts</strong> der Klick (Eins betont, zählt auch ein; bei Griechischer Wein alle Schläge gleich).
So lassen sich Musik und Klick am Mischpult getrennt regeln, etwa Klick auf den Monitor und Musik zum Master.
Alle Titel sind gleich laut (−22 LUFS), der Pegel muss zwischen den Titeln nicht nachgestellt werden.</p>
<p>Zum Üben mit Tempo, Tonhöhe und Schleife: <a href="../">MSTUDiO-Player öffnen</a>.</p>
<ul>
{eintraege}
</ul></body></html>
''')
print(f"uebung/index.html: {len(mp3)} Aufnahmen")
PY

# anleitung.html: BAND-MODUS.md als Seite für die Band (im Band-Dialog verlinkt). Kleiner eigener Umwandler, ohne Zusatzpakete:
# Überschriften, Absätze, Listen, **fett**, `Code`, [Links](…)
python3 - <<'PY'
import html, re
def inline(t):
    t = html.escape(t, quote=False)
    t = re.sub(r'`([^`]+)`', r'<code>\1</code>', t)
    t = re.sub(r'\*\*(.+?)\*\*', r'<strong>\1</strong>', t)
    return re.sub(r'\[([^\]]+)\]\(([^)]+)\)', lambda m: f'<a href="{html.escape(m[2])}">{m[1]}</a>', t)
aus, liste, absatz = [], None, []
def schliesse():
    global liste, absatz
    if absatz: aus.append(f'<p>{inline(" ".join(absatz))}</p>'); absatz = []
    if liste: aus.append(f'</{liste}>'); liste = None
for z in open('BAND-MODUS.md', encoding='utf-8').read().splitlines():
    m = re.match(r'(#{1,3}) (.*)', z)
    l = re.match(r'\s*(-|\d+\.) (.*)', z)
    if m:
        schliesse(); n = len(m[1]); aus.append(f'<h{n}>{inline(m[2])}</h{n}>')
    elif l:
        art = 'ul' if l[1] == '-' else 'ol'
        if absatz or liste != art: schliesse(); aus.append(f'<{art}>'); liste = art
        aus.append(f'<li>{inline(l[2])}</li>')
    elif not z.strip():
        schliesse()
    elif liste and z.startswith('  '):
        aus[-1] = aus[-1][:-5] + ' ' + inline(z.strip()) + '</li>'
    else:
        if liste: schliesse()
        absatz.append(z.strip())
schliesse()
open('anleitung.html', 'w', encoding='utf-8').write(f"""<!DOCTYPE html>
<html lang="de"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow"><link rel="icon" href="icons/icon.svg"><title>Band-Modus – Anleitung</title>
<style>body{{font:18px/1.55 system-ui,-apple-system,sans-serif;background:#14201c;color:#f4efe3;margin:0 auto;max-width:680px;padding:20px 20px 60px}}
h1{{font-size:1.5rem}}h2{{font-size:1.2rem;color:#f2b33d;margin-top:1.8em}}p,li{{color:#dfe6e1}}li{{margin:.35em 0}}a{{color:#f2b33d}}
strong{{color:#f4efe3}}code{{background:#1d2d27;padding:1px 5px;border-radius:4px}}.zurueck{{display:inline-block;margin-bottom:8px}}</style></head>
<body><a class="zurueck" href="./">← Zum Player</a>
{chr(10).join(aus)}
</body></html>
""")
print('anleitung.html aus BAND-MODUS.md')
PY

DRY="--dry-run"
[[ "${1:-}" == "--live" ]] && DRY=""

rsync -rtvz $DRY --delete --chmod=D755,F644 -e "$SSH" \
  --include='/index.html' --include='/app.css' --include='/sw.js' --include='/manifest.webmanifest' --include='/favicon.ico' \
  --include='/js/***' --include='/vendor/***' --include='/icons/***' --include='/mappe/***' --include='/uebung/***' \
  --include='/band.php' --include='/anleitung.html' --include='/.htpasswd' --exclude='*' \
  ./ "$REMOTE:$DEST/"
sed "s#@DEST@#$DEST#" server/htaccess > .htaccess.tmp
rsync -tvz $DRY --chmod=F644 -e "$SSH" .htaccess.tmp "$REMOTE:$DEST/.htaccess"
rm -f .htaccess.tmp

if [[ -n "$DRY" ]]; then echo; echo "Probelauf – nichts übertragen. Zum Hochladen: ./deploy.sh --live"; fi
