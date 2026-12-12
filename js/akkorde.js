// Akkorde: lesen (ChordPro-Schreibweise, deutsch oder international), transponieren, deutsch anzeigen (H, B = Hb),
// dazu die Akkord-Ereignisse aus Yamaha-XF-Dateien (Meta FF 7F 43 7B 01).

const KREUZ = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'H'];
const BE = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'B', 'H'];
const GEMISCHT = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'B', 'H'];
const STAMM = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, H: 11 };

const tonName = (pc, vorz) => (vorz > 0 ? KREUZ : vorz < 0 ? BE : GEMISCHT)[((pc % 12) + 12) % 12];

/** „Fis“, „Bb“, „Es“, „C#“ … -> { pc, vorz } (vorz: 1 Kreuz, -1 Be, 0 ohne); deutsch: B allein = Hb */
function leseTon(s, deutsch) {
  const m = /^([A-H])(is|es|s(?!us)|#|b)?/.exec(s);
  if (!m) return null;
  let pc, vorz = 0;
  if (m[1] === 'B') { pc = deutsch && !m[2] ? 10 : 11; if (pc === 10) vorz = -1; } else pc = STAMM[m[1]];
  if (m[2] === '#' || m[2] === 'is') { pc++; vorz = 1; }
  if (m[2] === 'b' || m[2] === 'es' || m[2] === 's') { pc--; vorz = -1; }
  return { pc: (pc + 12) % 12, vorz, laenge: m[0].length };
}

/** Akkordname -> { pc, vorz, rest, bass } oder null (dann bleibt der Name, wie er ist, z. B. „N.C.“) */
export function leseAkkord(name, deutsch = false) {
  const [kopf, bassTeil] = name.split('/');
  const ton = leseTon(kopf, deutsch);
  if (!ton) return null;
  const rest = kopf.slice(ton.laenge);
  if (!/^[0-9#b+()\-,°øΔ]*$/.test(rest.replace(/maj|Maj|min|sus|add|dim|aug|omit|no|M|m/g, ''))) return null; // „[Bridge]“ ist kein B-Akkord
  const bass = bassTeil ? leseTon(bassTeil, deutsch) : null;
  if (bassTeil && (!bass || bass.laenge !== bassTeil.length)) return null;
  return { pc: ton.pc, vorz: ton.vorz, rest, bass };
}

/** Akkord (aus leseAkkord oder xfAkkord) um halbtoene verschoben, in deutscher Schreibweise */
export function akkordText(a, halbtoene = 0) {
  if (!a) return '';
  if (a.roh !== undefined) return a.roh;
  const name = tonName(a.pc + halbtoene, a.vorz) + a.rest;
  return a.bass && a.bass.pc !== a.pc ? `${name}/${tonName(a.bass.pc + halbtoene, a.bass.vorz)}` : name;
}

/** ChordPro-Text: Zeilen mit [Akkorden] auftrennen; deutsch, wenn irgendwo ein H-Akkord steht */
export function istDeutsch(text) {
  return /\[H/.test(text);
}

/**
 * Eine ChordPro-Zeile. Ergebnis: { art: 'zeile', text, akkorde: [{ pos, a }] } | { art: 'titel', text } | null (weglassen)
 * Abschnittsangaben wie {c: Refrain} werden zur Überschrift; andere {Angaben} und #Kommentare fallen weg.
 */
export function leseZeile(z, deutsch) {
  const t = z.trim();
  if (t.startsWith('#')) return null;
  const angabe = /^\{\s*([a-z_]+)\s*(?::\s*(.*?))?\s*\}$/i.exec(t);
  if (angabe) {
    const [, was, wert] = angabe;
    if (/^(c|comment|ci|comment_italic|cb|comment_box|highlight)$/i.test(was) && wert) return { art: 'titel', text: wert };
    if (/^(soc|start_of_chorus)$/i.test(was)) return { art: 'titel', text: wert || 'Refrain' };
    if (/^(sov|start_of_verse|sob|start_of_bridge)$/i.test(was) && wert) return { art: 'titel', text: wert };
    return null;
  }
  const akkorde = [];
  let text = '';
  for (const teil of z.split(/(\[[^\]]*\])/)) {
    const m = /^\[([^\]]*)\]$/.exec(teil);
    if (m) {
      const name = m[1].trim();
      if (name) akkorde.push({ pos: text.length, a: leseAkkord(name, deutsch) ?? { roh: name } });
    } else text += teil;
  }
  return { art: 'zeile', text, akkorde };
}

// XF: Grundton = Vorzeichen (obere 4 Bit, 3 = ohne) und Stufe (untere 4 Bit, 1 = C … 7 = H)
const XF_STUFE = [null, 0, 2, 4, 5, 7, 9, 11];
const XF_TYP = ['', '6', 'maj7', 'maj7(#11)', 'add9', 'maj9', '6/9', '+', 'm', 'm6', 'm7', 'm7b5', 'm(add9)', 'm9', 'm11',
  'm(maj7)', 'm(maj9)', 'dim', 'dim7', '7', '7sus4', '7b5', '9', '7(#11)', '13', '7(b9)', '7(b13)', '7(#9)', 'maj7#5',
  '7#5', '', '5', 'sus4', 'sus2'];

function xfTon(b) {
  const stufe = XF_STUFE[b & 15];
  if (stufe === undefined || stufe === null) return null;
  const vorz = (b >> 4) - 3;
  return { pc: (stufe + vorz + 24) % 12, vorz: Math.sign(vorz) };
}

/** Daten eines XF-Akkord-Ereignisses (ohne FF 7F Länge) -> Akkord, { roh: 'N.C.' } oder null */
export function xfAkkord(d) {
  if (d.length < 6 || d[0] !== 0x43 || d[1] !== 0x7b || d[2] !== 0x01) return null;
  if (d[4] === 34) return { roh: 'N.C.' };
  const ton = xfTon(d[3]);
  if (!ton || d[4] >= XF_TYP.length) return null;
  const bass = d[5] !== 0x7f ? xfTon(d[5]) : null;
  return { ...ton, rest: XF_TYP[d[4]], bass };
}
