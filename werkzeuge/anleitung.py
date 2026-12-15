#!/usr/bin/env python3
"""BAND-MODUS.md -> anleitung.html (im Band-Dialog verlinkt).
Aufruf im Projektordner:  python3 werkzeuge/anleitung.py [Ziel.html] [Bandname, ersetzt „Schlagerparty“]"""
import sys
import html, re
ziel = sys.argv[1] if len(sys.argv) > 1 else 'anleitung.html'
quelle = open('BAND-MODUS.md', encoding='utf-8').read()
if len(sys.argv) > 2:
    quelle = quelle.replace('Schlagerparty', sys.argv[2])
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
for z in quelle.splitlines():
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
open(ziel, 'w', encoding='utf-8').write(f"""<!DOCTYPE html>
<html lang="de"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow"><link rel="icon" href="icons/icon.svg"><title>Band-Modus – Anleitung</title>
<style>body{{font:18px/1.55 system-ui,-apple-system,sans-serif;background:#14201c;color:#f4efe3;margin:0 auto;max-width:680px;padding:20px 20px 60px}}
h1{{font-size:1.5rem}}h2{{font-size:1.2rem;color:#f2b33d;margin-top:1.8em}}p,li{{color:#dfe6e1}}li{{margin:.35em 0}}a{{color:#f2b33d}}
strong{{color:#f4efe3}}code{{background:#1d2d27;padding:1px 5px;border-radius:4px}}.zurueck{{display:inline-block;margin-bottom:8px}}</style></head>
<body><a class="zurueck" href="./">← Zum Player</a>
{chr(10).join(aus)}
</body></html>
""")
print(f'{ziel} aus BAND-MODUS.md')
