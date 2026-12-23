#!/usr/bin/env bash
# Setzt das gemeinsame Passwort der Band (Benutzer band) neu und lädt es hoch. Ziel wie bei zechpreller_hochladen.sh.
set -euo pipefail
cd "$(dirname "$0")/.."
source "${ZIEL:-deploy-zechpreller-kas.env}"
echo "Neues Passwort für die Band, zweimal eingeben (beim Tippen ist nichts zu sehen):"
hash=$(openssl passwd -apr1 | tr -d '\r')
[[ $hash == '$apr1$'* ]] || { echo "Abbruch: kein Passwort gesetzt, das alte gilt weiter"; exit 1; }
echo "band:$hash" > .htpasswd-zechpreller
ssh -i "$KEY" -o IdentitiesOnly=yes -o BatchMode=yes -o ConnectTimeout=15 -p "$PORT" "$REMOTE" "cat > '$DEST/.htpasswd' && chmod 644 '$DEST/.htpasswd'" < .htpasswd-zechpreller
echo "Fertig, das neue Passwort gilt ab sofort. Benutzer: band"
