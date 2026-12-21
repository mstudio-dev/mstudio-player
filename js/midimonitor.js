// MIDI-Monitor: zeigt, was angeschlossene Geräte senden (Fußschalter wie der M-VAVE Chocolate), als Grundlage für eine
// spätere Pedalbelegung. Nur lesen, der Player reagiert noch auf nichts davon.

const NOTEN = ['C', 'Cis', 'D', 'Dis', 'E', 'F', 'Fis', 'G', 'Gis', 'A', 'B', 'H'];
const note = (n) => `${NOTEN[n % 12]}${Math.floor(n / 12) - 1}`;
export const hex = (d) => [...d].map((b) => b.toString(16).toUpperCase().padStart(2, '0')).join(' ');

/** Lesbare Beschreibung einer Meldung; null für Taktsignal und Active Sensing (laufen ständig, verdecken alles) */
export function beschreibe(d) {
  const s = d[0], t = s & 0xf0, k = `Kanal ${(s & 15) + 1}`;
  if (s === 0xf8 || s === 0xfe) return null;
  if (s === 0xf0) return `SysEx, ${d.length} Byte`;
  if (s >= 0xf0) return `Systemmeldung ${hex([s])}`;
  switch (t) {
    case 0x80: return `${k} · Note aus ${note(d[1])} (${d[1]})`;
    case 0x90: return d[2] ? `${k} · Note an ${note(d[1])} (${d[1]}), Anschlag ${d[2]}` : `${k} · Note aus ${note(d[1])} (${d[1]})`;
    case 0xa0: return `${k} · Druck auf Note ${d[1]} = ${d[2]}`;
    case 0xb0: return `${k} · CC ${d[1]} = ${d[2]}`;
    case 0xc0: return `${k} · Programmwechsel ${d[1] + 1} (Wert ${d[1]})`;
    case 0xd0: return `${k} · Kanaldruck ${d[1]}`;
    case 0xe0: return `${k} · Pitch Bend ${((d[2] << 7) | d[1]) - 8192}`;
  }
  return `unbekannt ${hex(d)}`;
}

export class MidiMonitor {
  /** zugriff: MIDIAccess; zeile(text): eine Meldung anzeigen; geraete(namen): Liste der Eingänge anzeigen */
  constructor(zugriff, { zeile, geraete }) {
    Object.assign(this, { zugriff, zeile, geraete });
    this.hoert = new Map(); // Eingang -> Handler
    this.beiStatus = () => this.verbinde();
    this.letzte = null;
  }

  start() {
    this.start0 = performance.now();
    this.letzte = null;
    this.zugriff.addEventListener('statechange', this.beiStatus);
    this.verbinde();
  }

  stopp() {
    this.zugriff.removeEventListener('statechange', this.beiStatus);
    for (const [ein, h] of this.hoert) ein.removeEventListener('midimessage', h);
    this.hoert.clear();
  }

  verbinde() {
    const da = [...this.zugriff.inputs.values()].filter((e) => e.state === 'connected');
    for (const [ein, h] of this.hoert) if (!da.includes(ein)) { ein.removeEventListener('midimessage', h); this.hoert.delete(ein); }
    for (const ein of da) {
      if (this.hoert.has(ein)) continue;
      const h = (e) => this.empfange(ein, e);
      ein.addEventListener('midimessage', h);
      this.hoert.set(ein, h);
    }
    this.geraete(da.map((e) => e.name));
  }

  empfange(ein, e) {
    const text = beschreibe(e.data);
    if (!text) return;
    const t = e.timeStamp || performance.now();
    const abstand = this.letzte === null ? null : t - this.letzte;
    this.letzte = t;
    this.zeile({ zeit: (t - this.start0) / 1000, abstand, geraet: ein.name, text, roh: hex(e.data) });
  }
}
