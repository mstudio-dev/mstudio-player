#!/usr/bin/env python3
"""Erzeugt js/yamaha.js aus EVS_Mapping_Voices.csv (Repo zechpreller-evs oder schlagerparty).

Aufruf:  python3 werkzeuge/yamaha_tabelle.py <Pfad zu EVS_Mapping_Voices.csv>

Für jede Yamaha-Voice außerhalb der GM-Bank wird ein GM-Programm gesucht:
1. Zeigt die gehörte EVS-Zuordnung auf Bank A, ist das schon ein GM-Klang (Programm 1–128).
2. Sonst über den Namen der EVS-Voice (EVS_NAMEN), dann über den Yamaha-Namen, dann über die Gruppe.
Dazu kommt die Notengrenze für MegaVoices (darüber liegen Artikulationsgeräusche, siehe EVS_Noten_filter.csv).
"""
import csv, json, re, sys
from pathlib import Path

EVS_NAMEN = {'Fusion': 33, 'Warmbass': 33, 'Jazz Acoustic': 32, 'Octastrings': 48, 'Dark Strings': 48, 'Slow Strings': 49,
             'Symphony': 48, 'Soft Trumpet': 56, 'Stereo Brass': 61, 'Tuba Bariton': 58, 'Lounge Tenor': 66,
             'Girl Doo': 53, 'Men Doo': 52, 'Tuuh': 53, 'Fortissimo': 0, 'Rock Piano': 1, 'Suitcase': 4, 'Real Mark': 4,
             '888 Fast': 16, 'Oberkrain': 21, 'Pop Strat': 27, 'Polysynth1': 90, 'Polysynth3': 90, 'Warm': 89,
             'Lead1': 80, 'Lead5': 82, 'Clarinet': 71}
NAMEN = [(r'Fretless', 35), (r'AcousticBass', 32), (r'Pulse|SynBass', 38), (r'Bass.*Pick', 34), (r'Bass', 33),
         (r'Nylon', 24), (r'Steel|12String|HiString|Folk|Zither', 25), (r'Jazz(Guitar|Gt)', 26), (r'Mute', 28),
         (r'Distortion|Heavy|RockLegend|HalfDrive', 30), (r'Overdrive', 29), (r'Guitar|Gt|Coil|Ace|Hero|Bluesy|Combo|Semi', 27),
         (r'Trumpet', 56), (r'Tuba', 58), (r'Horn', 60), (r'Brass', 61), (r'Clarinet', 71), (r'Sax', 66),
         (r'Tremolo', 44), (r'String|Kino|Seattle', 48), (r'Ooh|Doo|Humming', 53), (r'Choir|Ahh|Daa|Haa|Baa|Vocal|Voice', 52),
         (r'Grand|Piano', 0), (r'Suitcase|EP|Meditation', 4), (r'Clavi', 7), (r'Rotary|AllBars|Organ', 16),
         (r'Accordion|Harmonika', 21), (r'Marimba', 12), (r'Bell', 88), (r'Pad', 89), (r'Lead|Saw|Synth|Sequence|Comp', 81)]
GRUPPEN = {'Bass': 33, 'Strings': 48, 'A.Guitar': 25, 'E.Guitar': 27, 'Guitar': 25, 'Piano': 0, 'E.Piano': 4, 'Piano&E.Piano': 0,
           'Organ': 16, 'Organ&Accordion': 16, 'Accordion': 21, 'Brass': 61, 'Woodwind': 66, 'Reed': 66, 'Pipe': 73,
           'Choir': 52, 'Choir&Pad': 52, 'Ensemble': 48, 'Pad': 89, 'Synth.Pad': 89, 'Synth': 81, 'Synth.Lead': 81,
           'ChromaticPerc': 11, 'Ethnic': 105}

def gm_fuer(z):
    if z['EVS Bank'] == 'A' and z['EVS Prog'].isdigit():
        return int(z['EVS Prog']) - 1
    if z['EVS Voice (Vorschlag)'] in EVS_NAMEN:
        return EVS_NAMEN[z['EVS Voice (Vorschlag)']]
    for muster, gm in NAMEN:
        if re.search(muster, z['Yamaha Voice'], re.I):
            return gm
    return GRUPPEN.get(z['Gruppe'])

def grenze_fuer(z):
    if not z['Yamaha Voice'].startswith('MegaVoice'):
        return None
    if z['Gruppe'] == 'Bass':
        return 47
    return 93 if 'Trumpet' in z['Yamaha Voice'] else 84

tabelle, offen = {}, []
for z in csv.DictReader(open(sys.argv[1], encoding='utf-8-sig'), delimiter=';'):
    msb = int(z['Yamaha MSB'])
    if msb in (0, 121, 126, 127):  # GM-/XG-Varianten folgen GM, Schlagzeug gesondert
        continue
    gm = gm_fuer(z)
    if gm is None:
        offen.append(z['Yamaha Voice'])
        continue
    eintrag = [gm] if grenze_fuer(z) is None else [gm, grenze_fuer(z)]
    tabelle[f"{msb}:{z['Yamaha LSB']}:{int(z['Yamaha Prog']) - 1}"] = eintrag

ziel = Path(__file__).resolve().parent.parent / 'js' / 'yamaha.js'
ziel.write_text('// Erzeugt von werkzeuge/yamaha_tabelle.py – nicht von Hand ändern.\n'
                '// "MSB:LSB:Programm(0–127)" -> [GM-Programm, Notengrenze für MegaVoice-Geräusche]\n'
                f'export const YAMAHA = {json.dumps(tabelle, separators=(",", ":"))};\n', encoding='utf-8')
print(f'{len(tabelle)} Yamaha-Voices -> {ziel}')
if offen:
    print('Ohne Zuordnung:', ', '.join(offen))
