// MIDI-Dateien lesen, auf General MIDI bringen und wieder schreiben.

import { YAMAHA } from './yamaha.js';
import { EVS, EVS_KITS } from './evs.js';
import { xfAkkord } from './akkorde.js';

export const GM = ['Flügel', 'Klavier hell', 'E-Flügel', 'Honky-Tonk', 'E-Piano 1', 'E-Piano 2', 'Cembalo', 'Clavinet',
  'Celesta', 'Glockenspiel', 'Spieluhr', 'Vibraphon', 'Marimba', 'Xylophon', 'Röhrenglocken', 'Hackbrett',
  'Hammondorgel', 'Orgel perkussiv', 'Rockorgel', 'Kirchenorgel', 'Harmonium', 'Akkordeon', 'Mundharmonika', 'Bandoneon',
  'Gitarre Nylon', 'Gitarre Stahl', 'Jazzgitarre', 'E-Gitarre clean', 'E-Gitarre gedämpft', 'E-Gitarre Overdrive', 'E-Gitarre verzerrt', 'Gitarren-Obertöne',
  'Kontrabass', 'E-Bass Finger', 'E-Bass Plektrum', 'Bass bundlos', 'Slap-Bass 1', 'Slap-Bass 2', 'Synth-Bass 1', 'Synth-Bass 2',
  'Geige', 'Bratsche', 'Cello', 'Streichbass', 'Streicher Tremolo', 'Streicher Pizzicato', 'Harfe', 'Pauken',
  'Streicher 1', 'Streicher 2', 'Synth-Streicher 1', 'Synth-Streicher 2', 'Chor Aah', 'Chor Ooh', 'Synth-Stimme', 'Orchester-Hit',
  'Trompete', 'Posaune', 'Tuba', 'Trompete gedämpft', 'Waldhorn', 'Bläsersatz', 'Synth-Bläser 1', 'Synth-Bläser 2',
  'Sopransax', 'Altsax', 'Tenorsax', 'Baritonsax', 'Oboe', 'Englischhorn', 'Fagott', 'Klarinette',
  'Piccolo', 'Querflöte', 'Blockflöte', 'Panflöte', 'Flaschenhals', 'Shakuhachi', 'Pfeifen', 'Okarina',
  'Synth Rechteck', 'Synth Sägezahn', 'Synth Calliope', 'Synth Chiff', 'Synth Charang', 'Synth Stimme', 'Synth Quinten', 'Synth Bass+Lead',
  'Fläche New Age', 'Fläche warm', 'Fläche Polysynth', 'Fläche Chor', 'Fläche Streicher', 'Fläche Metall', 'Fläche Halo', 'Fläche Sweep',
  'Effekt Regen', 'Effekt Soundtrack', 'Effekt Kristall', 'Effekt Atmosphäre', 'Effekt Helligkeit', 'Effekt Kobolde', 'Effekt Echo', 'Effekt Sci-Fi',
  'Sitar', 'Banjo', 'Shamisen', 'Koto', 'Kalimba', 'Dudelsack', 'Fidel', 'Shanai',
  'Klingel', 'Agogo', 'Steeldrum', 'Woodblock', 'Taiko', 'Melodic Tom', 'Synth-Drum', 'Becken rückwärts',
  'Griffgeräusch', 'Atem', 'Meer', 'Vogel', 'Telefon', 'Hubschrauber', 'Applaus', 'Schuss'];

export const GM_GRUPPEN = ['Klavier', 'Glocken', 'Orgel & Akkordeon', 'Gitarre', 'Bass', 'Streicher', 'Ensemble & Chor', 'Blech',
  'Holz', 'Flöten', 'Synth solo', 'Synth-Flächen', 'Synth-Effekte', 'Folklore', 'Percussion', 'Geräusche'];

// Yamahas XG-Zusatznoten -> GM-Noten. Quelle: EVS_Drumnoten_Mapping.csv (am EVS gehört und bestätigt).
const XG_DRUMS = { 13: 51, 16: 69, 17: 69, 18: 69, 19: 39, 27: 38, 28: 38, 29: 38, 30: 75, 31: 38, 32: 37, 33: 36, 34: 38, 82: 69, 84: 81 };
const GM_KITS = new Set([0, 8, 16, 24, 25, 32, 40, 48]);

// Für Dateien ohne Klangangaben (z. B. midi-vsti): Klang aus dem Spurnamen ableiten.
// Die Namen enthalten oft die Yamaha-Voice („05 Orgel/Akk. - Regular BluesHarmonica“), deshalb Genaues vor Allgemeinem.
const NAMEN = [[/harmonica|mundharm/i, 22], [/accordion|akkordeon|harmonika/i, 21], [/viola|bratsche/i, 41], [/cello/i, 42],
  [/violin|geige|fiddle/i, 40], [/tremolo/i, 44], [/pizz/i, 45], [/synth ?strings/i, 50], [/halo/i, 94], [/pad|fläche|flaeche/i, 89],
  [/(electric ?piano|e-?piano) ?2|dx|fm ?piano/i, 5], [/electric ?piano|e-?piano|rhodes|suitcase/i, 4], [/clavi/i, 7], [/fretless/i, 35], [/slap/i, 36], [/synth ?bass/i, 38], [/bass/i, 33],
  [/rock ?organ/i, 18], [/organ|orgel/i, 16], [/bright ?piano/i, 1], [/grand|piano|klavier|flügel/i, 0], [/nylon/i, 24], [/steel|folk|12 ?string/i, 25],
  [/jazz ?g/i, 26], [/mute/i, 28], [/overdrive/i, 29], [/distortion/i, 30], [/guitar|gitarre|git/i, 27],
  [/trumpet|trompete/i, 56], [/trombone|posaune/i, 57], [/tuba/i, 58], [/horn/i, 60], [/brass|bläser|blaeser|blech/i, 61],
  [/alto ?sax/i, 65], [/sax/i, 66], [/clarinet|klarinette/i, 71], [/flute|flöte|floete/i, 73], [/pan ?flute|panflöte/i, 75],
  [/ooh/i, 53], [/choir|chor|aah/i, 52], [/strings|streicher|ensemble/i, 48], [/synth|lead/i, 81],
  [/glock/i, 9], [/vibra/i, 11], [/marimba/i, 12]];

function leseText(bytes) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return new TextDecoder('windows-1252').decode(bytes); }
}

export function leseMidi(buffer) {
  let b = new Uint8Array(buffer);
  const id = (i) => String.fromCharCode(b[i], b[i + 1], b[i + 2], b[i + 3]);
  if (id(0) === 'RIFF' && id(8) === 'RMID') b = b.subarray(20);
  if (b.length < 14 || id(0) !== 'MThd') throw new Error('Das ist keine gültige MIDI-Datei.');
  const u32 = (i) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
  const ppq = (b[12] << 8) | b[13];
  if (ppq & 0x8000 || !ppq) throw new Error('Diese MIDI-Datei nutzt ein Zeitformat, das der Player nicht kennt.');

  const events = [];
  let pos = 8 + u32(4), spur = 0, folge = 0;
  const vl = () => { let v = 0, c; do { c = b[pos++]; v = (v << 7) | (c & 127); } while (c & 128); return v; };

  while (pos + 8 <= b.length) {
    const istSpur = id(pos) === 'MTrk';
    const ende = Math.min(pos + 8 + u32(pos + 4), b.length);
    pos += 8;
    if (istSpur) {
      let tick = 0, lauf = 0;
      while (pos < ende) {
        tick += vl();
        let st = b[pos];
        if (st & 128) pos++; else st = lauf;
        if (st === 0xff) {
          const typ = b[pos++], n = vl();
          events.push({ tick, spur, folge: folge++, meta: typ, d: b.slice(pos, pos + n) });
          pos += n;
          if (typ === 0x2f) break;
        } else if (st === 0xf0 || st === 0xf7) {
          const n = vl();
          events.push({ tick, spur, folge: folge++, sysex: true, d: b.slice(pos, pos + n) });
          pos += n;
        } else if (st >= 0x80 && st < 0xf0) {
          lauf = st;
          const art = st >> 4, kurz = art === 12 || art === 13;
          events.push({ tick, spur, folge: folge++, art, k: st & 15, a: b[pos], v: kurz ? 0 : b[pos + 1] });
          pos += kurz ? 1 : 2;
        } else break; // beschädigt: Rest der Spur überspringen
      }
      spur++;
    }
    pos = ende;
  }
  events.sort((x, y) => x.tick - y.tick || x.folge - y.folge);

  // Ticks -> Sekunden
  const tempi = [{ tick: 0, s: 0, uspq: 500000 }];
  let letzterTick = 0; // letzte Note: so misst auch der Sequencer die Länge
  for (const e of events) {
    if (e.art === 8 || e.art === 9) letzterTick = e.tick;
    if (e.meta === 0x51 && e.d.length >= 3) {
      const t = tempi[tempi.length - 1];
      tempi.push({ tick: e.tick, s: t.s + (e.tick - t.tick) * t.uspq / ppq / 1e6, uspq: (e.d[0] << 16) | (e.d[1] << 8) | e.d[2] });
    }
  }
  const sek = (tick) => {
    let lo = 0, hi = tempi.length - 1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (tempi[m].tick <= tick) lo = m; else hi = m - 1; }
    return tempi[lo].s + (tick - tempi[lo].tick) * tempi[lo].uspq / ppq / 1e6;
  };

  const midi = { ppq, events, sek, dauer: sek(letzterTick) };
  analysiere(midi);
  return midi;
}

/**
 * Datei fürs EVS (Schlagerparty/Zechpreller-Pipeline)? Erkennbar an EVS-Bänken (CC0 10, 11, 72–74) oder an
 * GM- und GS-Reset am Anfang zusammen mit Bank B (CC0 1). XF-Texte aus dem Yamaha-Original bleiben oft stehen,
 * Yamaha-SysEx dagegen nicht: der schließt es aus.
 */
function istEVS(events) {
  let gmReset = false, gsReset = false, bankB = false;
  for (const e of events) {
    if (e.sysex) {
      if (e.d[0] === 0x43) return false;
      if (e.d[0] === 0x7e && e.d[2] === 0x09) gmReset = true;
      if (e.d[0] === 0x41 && e.d[2] === 0x42 && e.d[4] === 0x40 && e.d[5] === 0 && e.d[6] === 0x7f) gsReset = true;
    } else if (e.art === 11 && e.a === 0) {
      if ([10, 11, 72, 73, 74].includes(e.v)) return true;
      if (e.v === 1) bankB = true;
    }
  }
  return gmReset && gsReset && bankB;
}

function analysiere(m) {
  const kan = new Map(), prog = {}, vol = {}, msb = {}, lsb = {}, grenze = {}, spurName = {}, spurKanal = {};
  const drums = new Set([9]);
  let xg = false, gs = false, yamaha = false;
  const silben = [], texte = [], marken = [], akkorde = [];
  const evs = istEVS(m.events);

  for (const e of m.events) {
    if (e.sysex) {
      const d = e.d;
      if (d[0] === 0x43) yamaha = true;
      if (d[0] === 0x43 && d[2] === 0x4c) xg = true;
      if (d[0] === 0x41 && d[2] === 0x42) gs = true;
      // Roland GS: „Use for rhythm part“
      if (d[0] === 0x41 && d[2] === 0x42 && d[4] === 0x40 && (d[5] & 0xf0) === 0x10 && d[6] === 0x15 && d[7]) {
        const p = d[5] & 15;
        drums.add(p === 0 ? 9 : p <= 9 ? p - 1 : p);
      }
    } else if (e.meta !== undefined) {
      if (e.meta === 3) spurName[e.spur] ??= leseText(e.d).trim();
      if (e.meta === 5) silben.push([m.sek(e.tick), leseText(e.d)]);
      if (e.meta === 1 && /^XF/.test(leseText(e.d))) yamaha = true;
      if (e.meta === 1 && e.tick > 0) texte.push([m.sek(e.tick), leseText(e.d)]);
      if (e.meta === 0x7f) {
        const a = xfAkkord(e.d); // Yamaha-XF-Akkordspur
        if (a) akkorde.push({ t: m.sek(e.tick), a });
      }
      if (e.meta === 6) {
        // "Bridge: ..." (Wiederholung im Original) -> "Bridge"; Yamaha-Sprungpunkte "SPJ-01" ohne Liedteil-Namen weglassen
        const name = leseText(e.d).replace(/^\d+@/, '').replace(/\s*:[\s.…]*$/, '').trim();
        if (name && !/^SPJ-?\d*$/i.test(name)) marken.push({ t: m.sek(e.tick), name });
      }
    } else if (e.art === 11 && e.a === 0) {
      msb[e.k] = e.v;
      if (e.v >= 126) { drums.add(e.k); xg = true; }
    } else if (e.art === 11 && e.a === 32) {
      lsb[e.k] = e.v;
    } else if (e.art === 11 && e.a === 7) {
      vol[e.k] = e.v;
    } else if (e.art === 12 && evs) {
      // Dateien fürs EVS: CC0 ist die EVS-Bank, Programm die EVS-Nummer - 1
      e.gm = drums.has(e.k) ? EVS_KITS[e.a] ?? 0 : (msb[e.k] ? EVS[`${msb[e.k]}:${e.a}`] ?? e.a : e.a);
      prog[e.k] = e.gm;
    } else if (e.art === 12) {
      // Yamahas Sonderbänke (MegaVoice, S.Art …) folgen nicht GM: Klang über die Tabelle umsetzen
      if (msb[e.k] && msb[e.k] < 126 && ![1, 2, 3, 4, 5, 6, 7, 8, 9, 16, 24, 32, 40, 48, 56].includes(msb[e.k])) yamaha = true;
      const y = YAMAHA[`${msb[e.k] ?? 0}:${lsb[e.k] ?? 0}:${e.a}`];
      if (y) yamaha = true;
      e.gm = y?.[0] ?? e.a;
      grenze[e.k] = y?.[1];
      prog[e.k] = e.gm;
    } else if (e.art === 9 && e.v > 0) {
      // Lautstärke (CC 7) beim ersten Ton gilt als Wert aus der Datei, ohne Angabe GM-Grundwert 100
      const c = kan.get(e.k) ?? kan.set(e.k, { k: e.k, noten: 0, p: new Map(), spur: e.spur, vol: vol[e.k] ?? 100 }).get(e.k);
      c.noten++;
      c.p.set(prog[e.k], (c.p.get(prog[e.k]) ?? 0) + 1);
      (spurKanal[e.spur] ??= new Set()).add(e.k);
      // MegaVoices legen Artikulationsgeräusche in Extremlagen; auf GM würden daraus echte Töne
      if (grenze[e.k] !== undefined && e.a > grenze[e.k] && !drums.has(e.k)) e.geist = true;
    }
  }

  m.xg = xg;
  // Roland-GS-Dateien sind für diese Klangwelt gemacht: Klangvarianten und GS-Einstellungen bleiben drin
  m.gs = gs && !xg && !yamaha && !evs;
  m.evs = evs;
  m.herkunft = evs ? 'EVS' : m.gs ? 'GS' : yamaha || xg ? 'Yamaha' : 'GM';
  m.drums = drums;
  m.kanaele = [...kan.values()].sort((x, y) => x.k - y.k).map((c) => {
    const haupt = [...c.p].sort((x, y) => y[1] - x[1])[0][0];
    const einzeln = spurKanal[c.spur].size === 1 ? spurName[c.spur] ?? '' : '';
    let p = haupt, geraten = false;
    if (p === undefined) {
      p = NAMEN.find(([re]) => re.test(einzeln))?.[1] ?? 0;
      geraten = true;
    }
    return { k: c.k, noten: c.noten, drum: drums.has(c.k), prog: p, geraten, name: einzeln, vol: c.vol };
  });
  m.marken = marken;
  m.akkorde = akkorde;
  // .kar-Dateien tragen den Liedtext als Text- statt als Lyric-Ereignis
  m.zeilen = baueZeilen(silben.length > 5 ? silben : texte.filter(([, t]) => !/^@|^XF/.test(t)));
  if (silben.length <= 5 && m.zeilen.length < 3) m.zeilen = [];
}

function baueZeilen(silben) {
  const zeilen = [];
  let z = null;
  const neu = () => { if (z?.teile.length) zeilen.push(z); z = null; };
  for (const [t, roh] of silben) {
    for (const st of roh.split(/([\r\n\/\\<]+)/)) {
      if (!st) continue;
      if (/^[\r\n\/\\<]+$/.test(st)) { neu(); continue; }
      const text = st.replace(/\^/g, ' ').replace(/>/g, '  ').replace(/-{3,}/g, '♪');
      z ??= { t, teile: [] };
      z.teile.push({ t, text });
    }
  }
  neu();
  // Instrumentalstellen („---- ---- ----“) zu einer einzigen Notenzeile zusammenfassen
  const out = [];
  for (const x of zeilen) {
    const text = x.teile.map((p) => p.text).join('');
    if (!text.trim()) continue;
    if (/^[♪\s]+$/.test(text)) {
      if (out.at(-1)?.pause) continue;
      out.push({ t: x.t, teile: [{ t: x.t, text: '♪' }], pause: true });
    } else out.push(x);
  }
  return out;
}

/** Baut aus den gelesenen Ereignissen eine reine General-MIDI-Datei. */
export function baueGM(m, { transpose = 0, klang = {} } = {}) {
  const out = [];
  const push = (tick, bytes) => out.push([tick, bytes]);
  const meta = (tick, typ, d) => push(tick, [0xff, typ, ...laenge(d.length), ...d]);

  for (const c of m.kanaele) {
    if (c.drum && c.k !== 9) { // weiterer Schlagzeugkanal: „Use for rhythm part“
      const d = [0x40, 0x10 | (c.k < 9 ? c.k + 1 : c.k), 0x15, 1];
      const summe = (128 - (d.reduce((x, y) => x + y) % 128)) % 128;
      const sx = [0x41, 0x10, 0x42, 0x12, ...d, summe, 0xf7];
      push(0, [0xf0, ...laenge(sx.length), ...sx]);
    }
    if (!c.drum && (klang[c.k] !== undefined || c.geraten)) push(0, [0xc0 | c.k, klang[c.k] ?? c.prog]);
  }

  const rpn = {};
  const offen = new Map(); // klingende Noten: Kanal*128+Note -> gesendete Note
  for (const e of m.events) {
    if (e.sysex) {
      if (m.gs && e.d[0] === 0x41) push(e.tick, [0xf0, ...laenge(e.d.length), ...e.d]);
      continue;
    }
    if (e.meta !== undefined) {
      if (e.meta === 0x51 || e.meta === 0x58) meta(e.tick, e.meta, e.d);
      continue;
    }
    const drum = m.drums.has(e.k);
    if (e.art === 8 || e.art === 9) {
      const key = e.k * 128 + e.a;
      if (e.art === 9 && e.v > 0) {
        if (e.geist) continue;
        const n = drum ? (m.xg ? XG_DRUMS[e.a] ?? e.a : e.a) : e.a + transpose;
        if (n < 0 || n > 127) continue;
        offen.set(key, n);
        push(e.tick, [0x90 | e.k, n, e.v]);
      } else if (offen.has(key)) {
        push(e.tick, [0x80 | e.k, offen.get(key), 64]);
        offen.delete(key);
      }
    } else if (e.art === 12) {
      if (drum) push(e.tick, [0xc0 | e.k, m.evs ? e.gm : GM_KITS.has(e.a) ? e.a : 0]);
      else if (klang[e.k] === undefined) push(e.tick, [0xc0 | e.k, e.gm]);
    } else if (e.art === 11) {
      const cc = e.a;
      if ((cc === 0 || cc === 32) && m.gs && !drum) { push(e.tick, [0xb0 | e.k, cc, e.v]); continue; }
      if (cc === 0 || cc === 32 || (cc >= 71 && cc <= 79) || cc === 92 || cc === 94) continue; // Bank und Herstellereigenes
      if (cc === 98 || cc === 99) { rpn[e.k] = false; continue; } // NRPN
      if (cc === 100 || cc === 101) rpn[e.k] = true;
      if ((cc === 6 || cc === 38 || cc === 96 || cc === 97) && !rpn[e.k]) continue;
      push(e.tick, [0xb0 | e.k, cc, e.v]);
    } else if (e.art === 13) push(e.tick, [0xd0 | e.k, e.a]);
    else if (e.art === 14) push(e.tick, [0xe0 | e.k, e.a, e.v]);
    // Polyphoner Aftertouch (10) wird nicht gebraucht
  }
  const ende = m.events.at(-1)?.tick ?? 0;
  for (const [key, n] of offen) push(ende, [0x80 | (key >> 7), n, 64]); // hängende Noten
  meta(ende, 0x2f, []);

  const spur = [];
  let vorher = 0;
  for (const [tick, bytes] of out) {
    for (const x of laenge(tick - vorher)) spur.push(x);
    for (const x of bytes) spur.push(x);
    vorher = tick;
  }
  const n = spur.length;
  return new Uint8Array([0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, m.ppq >> 8, m.ppq & 255,
    0x4d, 0x54, 0x72, 0x6b, (n >> 24) & 255, (n >> 16) & 255, (n >> 8) & 255, n & 255].concat(spur)).buffer;
}

function laenge(v) {
  const r = [v & 127];
  while ((v >>= 7)) r.unshift((v & 127) | 128);
  return r;
}
