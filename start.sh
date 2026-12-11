#!/usr/bin/env bash
# Startet den MSTUDiO-Player lokal: http://localhost:8123
cd "$(dirname "$0")" && exec python3 -m http.server 8123 --bind 127.0.0.1
