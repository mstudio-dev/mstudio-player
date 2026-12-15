#!/usr/bin/env python3
"""Erzeugt js/yamaha.js und js/evs.js aus den Tabellen des Repos zechpreller-evs oder schlagerparty.

Aufruf:  python3 werkzeuge/yamaha_tabelle.py <Pfad zu EVS_Mapping_Voices.csv>
         (EVS_Mapping.csv und EVS_Drumkits.csv werden im selben Ordner gesucht)

js/evs.js: Dateien fürs EVS (midi-evs/, hoervergleich/mfo/) adressieren EVS-Klänge direkt
(CC0 = Bank: A 0, B 1, C 10, D 11, E 72, F 73, G 74; Programm = EVS-Nummer - 1). Die Tabelle setzt sie
zurück auf GM: von Hand gesetzte Klänge (EVS_HAND), Umkehrung von EVS_Mapping.csv, dann EVS_Mapping_Voices.csv.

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

# --- EVS -> GM -------------------------------------------------------------------------------
BANK = {'A': 0, 'B': 1, 'C': 10, 'D': 11, 'E': 72, 'F': 73, 'G': 74}
EVS_HAND = {  # (CC0, Programm 0-basiert): GM – Klänge, die der Nutzer im MFO von Hand wählt
    (1, 16): 16,                                    # B17 888 Fast (Orgel-Paare kommen aus orgel_leslie.py, s. u.)
    (1, 36): 33,                                    # B37 Precision (Bass in allen Titeln)
    (72, 50): 48,                                   # E51 Symphony
    (74, 84): 90,                                   # G85 Polysynth2
    (10, 2): 1,                                     # C3 Latin (Klavier-Backbeat in Hey Amigo Charly)
    (73, 50): 49,                                   # F51 Octastrings2 (Streicher in Mit 66 Jahren)
    # Zechpreller (Mischungen in EVS_Kanal_Override.csv)
    (1, 115): 81,                                   # B116 Lead2 (Runaway)
    (10, 21): 21,                                   # C22 Alpen (Steirische in Timple Boarischer)
    (11, 81): 27,                                   # D82 Chuck (Gitarre in Sonne in der Nacht)
    (11, 118): 30,                                  # D119 Power Guit (Basket Case)
    (72, 57): 39, (72, 58): 38,                     # E58 Synbass2 (Mr Vain), E59 Synbass1 (One Moment in Time)
    (74, 39): 58, (74, 40): 58,                     # G40 Tuba Long, G41 Tuba Short
    (74, 74): 81,                                   # G75 Lead12 (Mr Vain)
}
KITS_HAND = {24: 24}                                # Prg 25 House (Mr Vain, Wolke 7 …) -> GS Electronic
ordner = Path(sys.argv[1]).resolve().parent
evs = {f'{a}:{b}': g for (a, b), g in EVS_HAND.items()}
# Orgel-Paare (Leslie langsam/schnell) aus werkzeuge/orgel_leslie.py des Band-Repos: Rock-Orgel 18, sonst Drawbar 16
leslie = ordner.parent / 'werkzeuge' / 'orgel_leslie.py'
if leslie.exists():
    block = re.search(r'PAARE\s*=\s*\{(.*?)\n\}', leslie.read_text(encoding='utf-8'), re.S)
    for name, paar in re.findall(r'"([^"]+)":\s*\(((?:\(\d+,\s*\d+\),?\s*){2})\)', block.group(1) if block else ''):
        for cc0, prog in re.findall(r'\((\d+),\s*(\d+)\)', paar):   # Programm dort 1-basiert
            evs.setdefault(f'{cc0}:{int(prog) - 1}', 18 if name == 'rock' else 16)
for z in csv.DictReader(open(ordner / 'EVS_Mapping.csv', encoding='utf-8-sig'), delimiter=';'):
    if z['CC0'].isdigit() and z['EVS_PC'].isdigit() and int(z['CC0']):
        evs.setdefault(f"{z['CC0']}:{z['EVS_PC']}", int(z['GM_PC']))
for z in csv.DictReader(open(sys.argv[1], encoding='utf-8-sig'), delimiter=';'):
    if not (z['EVS CC0'].isdigit() and z['EVS Prog'].isdigit()) or not int(z['EVS CC0']):
        continue
    gm = EVS_NAMEN.get(z['EVS Voice (Vorschlag)'])
    gm = gm if gm is not None else gm_fuer(z)
    if gm is not None:
        evs.setdefault(f"{z['EVS CC0']}:{int(z['EVS Prog']) - 1}", gm)
# Schlagzeug: EVS-Kit -> GS-Kit (0 Standard, 8 Room, 16 Power, 24 Electronic, 25 TR-808, 32 Jazz, 40 Brush, 48 Orchestra)
KIT_NAMEN = [(r'Room', 8), (r'Rock', 16), (r'Electro|Techno|Sequential', 24), (r'Analog', 25), (r'Jazz', 32),
             (r'Brush', 40), (r'Orchestra', 48)]
kits = {}
for z in csv.DictReader(open(ordner / 'EVS_Drumkits.csv', encoding='utf-8-sig'), delimiter=';'):
    kits[int(z['EVS_PC'])] = next((k for m, k in KIT_NAMEN if re.search(m, z['Wunschkit'])), 0)
kits.update(KITS_HAND)
(Path(__file__).resolve().parent.parent / 'js' / 'evs.js').write_text(
    '// Erzeugt von werkzeuge/yamaha_tabelle.py – nicht von Hand ändern.\n'
    '// EVS "CC0:Programm(0–127)" -> GM-Programm; EVS_KITS: EVS-Schlagzeugprogramm -> GS-Kit\n'
    f'export const EVS = {json.dumps(evs, separators=(",", ":"))};\n'
    f'export const EVS_KITS = {json.dumps(kits, separators=(",", ":"))};\n', encoding='utf-8')
print(f'{len(evs)} EVS-Voices, {len(kits)} EVS-Kits -> js/evs.js')

ziel = Path(__file__).resolve().parent.parent / 'js' / 'yamaha.js'
ziel.write_text('// Erzeugt von werkzeuge/yamaha_tabelle.py – nicht von Hand ändern.\n'
                '// "MSB:LSB:Programm(0–127)" -> [GM-Programm, Notengrenze für MegaVoice-Geräusche]\n'
                f'export const YAMAHA = {json.dumps(tabelle, separators=(",", ":"))};\n', encoding='utf-8')
print(f'{len(tabelle)} Yamaha-Voices -> {ziel}')
if offen:
    print('Ohne Zuordnung:', ', '.join(offen))
