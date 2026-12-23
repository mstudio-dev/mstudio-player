#!/usr/bin/env bash
# Lädt paket/zechpreller/ (aus werkzeuge/zechpreller.py) per tar über SSH hoch. Braucht kein rsync, läuft auch in Git Bash unter Windows.
#   werkzeuge/zechpreller_hochladen.sh          → App und Titel (gut 20 MB)
#   werkzeuge/zechpreller_hochladen.sh --mp3    → dazu neue und geänderte Aufnahmen (beim ersten Mal ca. 600 MB, fortsetzbar)
# Ziel (All-Inkl) steht in deploy-zechpreller-kas.env (REMOTE, PORT, KEY, DEST, URL), anderes Ziel: ZIEL=<Datei> davorsetzen. Zugang für die Band in .htpasswd-zechpreller.
set -euo pipefail
cd "$(dirname "$0")/.."
source "${ZIEL:-deploy-zechpreller-kas.env}"
P=paket/zechpreller
[[ -f .htpasswd-zechpreller && -f $P/mappe/mappe.json ]] || { echo "Fehlt: .htpasswd-zechpreller (werkzeuge/zechpreller_passwort.sh) oder $P (werkzeuge/zechpreller.py)"; exit 1; }
fern() { ssh -i "$KEY" -o IdentitiesOnly=yes -o BatchMode=yes -o ConnectTimeout=15 -o ServerAliveInterval=15 -o LogLevel=ERROR -p "$PORT" "$REMOTE" "$@"; }
packe() { tar --mode='u=rwX,go=rX' -C "$1" -cf - "${@:2}"; }

# 1. Passwortschutz zuerst, und nur weiter, wenn er greift
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
sed -e "s#@DEST@#$DEST#" -e 's/AuthName "Schlagerparty"/AuthName "Zechpreller"/' server/htaccess | tr -d '\r' > "$tmp/.htaccess"; printf '\nDirectoryIndex index.html\n' >> "$tmp/.htaccess"
tr -d '\r' < .htpasswd-zechpreller > "$tmp/.htpasswd"
packe "$tmp" .htpasswd .htaccess | fern "tar -C '$DEST' -xf -"
for pfad in "" index.html mappe/mappe.json aufnahmen/x.mp3; do
  code=$(curl -s -o /dev/null --max-time 20 -w '%{http_code}' "$URL$pfad")
  [[ $code == 401 ]] || { echo "Abbruch: $URL$pfad antwortet mit $code statt 401, Passwortschutz greift nicht"; exit 1; }
done
echo "Passwortschutz greift"

# 2. App und Titel; Dateien, die es nicht mehr gibt, nur in mappe/ löschen
packe "$P" --exclude=./aufnahmen . | fern "tar -C '$DEST' -xf -"
(cd "$P/mappe" && find . -type f | LC_ALL=C sort) > "$tmp/hier"
fern "cd '$DEST/mappe' && find . -type f | LC_ALL=C sort" > "$tmp/dort"
[[ -s $tmp/hier ]] || { echo "Abbruch: $P/mappe ist leer"; exit 1; }
LC_ALL=C comm -13 "$tmp/hier" "$tmp/dort" > "$tmp/weg"
if [[ -s $tmp/weg ]]; then fern "cd '$DEST/mappe' && while IFS= read -r f; do rm -v -- \"\$f\"; done" < "$tmp/weg"; fi
echo "App und Titel hochgeladen"

# 3. Aufnahmen: nur, was fehlt oder sich geändert hat (Größe oder Zeit)
liste() { find . -type f -name '*.mp3' -printf '%s %Ts %p\n' | LC_ALL=C sort; }
(cd "$P/aufnahmen" && liste) > "$tmp/hier"
fern "mkdir -p '$DEST/aufnahmen' && cd '$DEST/aufnahmen' && $(declare -f liste); liste" > "$tmp/dort"
LC_ALL=C comm -23 "$tmp/hier" "$tmp/dort" | cut -d' ' -f3- > "$tmp/neu"
n=$(wc -l < "$tmp/neu")
if [[ ${1:-} == --mp3 ]]; then
  if (( n )); then tar --mode='u=rwX,go=rX' --hard-dereference -C "$P/aufnahmen" -cf - -T "$tmp/neu" | fern "tar -C '$DEST/aufnahmen' -xf -"; fi
  echo "$n Aufnahmen hochgeladen"
else
  echo "Aufnahmen: $n fehlen oder sind veraltet (hochladen mit --mp3)"
fi
