// MIDI-Ausgang: spielt die Originaldatei (z. B. EVS-Fassung) über ein MIDI-Gerät statt über die eingebauten Klänge.
// Die Ereignisse gehen mit Zeitstempel etwas im Voraus an Web MIDI, das Betriebssystem sendet sie dann pünktlich
// (kein Schwanken durch die Oberfläche). Beim Springen und Pausieren gehen alle Noten aus; beim Start mitten im Titel
// werden Klänge, Regler und SysEx bis zu dieser Stelle nachgeschickt. Nach einem Reset wartet das Nachschicken,
// sonst verliert das Gerät die Einstellungen (Ketron EVS: stumm gezogene Spuren klangen mit voller Lautstärke).

const VORLAUF = 0.12;      // Sekunden, die im Voraus übergeben werden
const TAKT = 20;           // ms zwischen zwei Planungsrunden
const NACH_OEFFNEN = 300; // ms nach dem Öffnen des Anschlusses, bevor der Titel beginnt
const NACH_RESET = 250;    // ms Pause nach einem Reset (in den EVS-Dateien: Einstellungen 250 ms nach dem GS-Reset)
const NOCHMAL = 300;      // ms nach dem Nachschicken, dann Bank und Programm ein zweites Mal
const DATENREGLER = new Set([6, 38, 96, 97, 98, 99, 100, 101]); // RPN/NRPN: Reihenfolge zählt, nichts zusammenfassen

/** GM-/GM2-, GS- oder XG-Reset (SysEx ohne das F0) */
const istReset = ({ sysex, d }) => sysex && (
  (d[0] === 0x7e && d[2] === 0x09 && (d[3] === 0x01 || d[3] === 0x03)) ||
  (d[0] === 0x41 && d[2] === 0x42 && d[3] === 0x12 && d[4] === 0x40 && d[5] === 0x00 && d[6] === 0x7f) ||
  (d[0] === 0x43 && (d[1] & 0xf0) === 0x10 && d[2] === 0x4c && d[3] === 0 && d[4] === 0 && d[5] === 0x7e));

export const midiMoeglich = () => typeof navigator.requestMIDIAccess === 'function';

let zugriff = null;
/** Zugriff auf die MIDI-Geräte (fragt beim ersten Mal; SysEx für Reset und Einstellungen der Datei) */
export async function midiZugriff() {
  if (!midiMoeglich()) throw new Error('Dieser Browser kann kein MIDI senden. iPhone und iPad können das nicht; bitte Chrome auf Laptop oder Android nutzen.');
  zugriff ??= navigator.requestMIDIAccess({ sysex: true }).catch((e) => { zugriff = null; throw e; });
  return zugriff;
}

export class MidiAus {
  constructor(ausgang, { beiEnde }) {
    this.aus = ausgang;
    this.beiEnde = beiEnde;
    this.ev = [];
    this.laeuft = false;
    this.transpose = 0;
    this.mix = new Map();   // Kanal -> {stumm, laut}
    this.gesamt = 1;        // Lautstärke-Regler des Players
    this.cc7 = new Array(16).fill(100);
    this.klingt = new Map(); // k * 128 + Note -> Zeitstempel des Anschlags
  }

  /** Öffnet den Anschluss, falls noch zu. Sonst öffnet ihn der Browser erst bei der ersten Meldung und schickt alles bis
   *  dahin Gesammelte auf einmal: Reset, Bank und Programm ohne Pause, das EVS verlor dabei die Bank (erster Titel nach
   *  dem Öffnen der Seite: Honky-Tonk statt E-Piano in „Baila Morena“). */
  async bereit() {
    if (this.aus.connection === 'open') return;
    try {
      await this.aus.open();
      await new Promise((ok) => setTimeout(ok, NACH_OEFFNEN));
    } catch (e) { console.warn('MIDI öffnen', e); }
  }

  /** m: gelesene Originaldatei (leseMidi) */
  lade(m, transpose = 0) {
    this.halt();
    this.m = m;
    this.transpose = transpose;
    this.ev = m.events.filter((e) => e.art || (e.sysex && e.d.length && e.d[e.d.length - 1] === 0xf7)).map((e) => ({ e, t: m.sek(e.tick) }));
    this.klaengeNochmal();
    this.ende = this.ev.length ? this.ev[this.ev.length - 1].t : 0;
  }

  /** Bank und Programm jedes Kanals kurz vor seiner ersten Note noch einmal. Das Ketron EVS verlor beim ersten Laden eines
   *  Klangs manchmal die Bank (CC0), der Programmwechsel kam an: Honky-Tonk statt E-Piano in „Baila Morena“ und
   *  „Beautiful Body“, Slap- statt Fusion-Bass in „Aber bitte mit Sahne“; nach einem Neustart stimmte es. */
  klaengeNochmal() {
    // je Kanal vor dessen eigener erster Note: Klänge, die erst nach dem Einzähler gewählt werden, fehlten sonst
    // („Himbeereis“: Philarmonic auf K13 kommt bei 2,0 s, der Einzähler beginnt bei 1,9 s -> Solo-Violine)
    const bank = new Map(), prg = new Map(), neu = [], fertig = new Set();
    for (const { e, t } of this.ev) {
      if (e.sysex || fertig.has(e.k)) continue;
      if (e.art === 11 && e.a === 0) bank.set(e.k, e);
      else if (e.art === 12) prg.set(e.k, { e, t });
      else if (e.art === 9 && e.v > 0) {
        fertig.add(e.k);
        const p = prg.get(e.k);
        if (!p) continue;
        const z = Math.max(p.t + 0.3, t - 0.25);
        if (z > t - 0.05) continue; // kein Platz vor der ersten Note
        if (bank.has(e.k)) neu.push({ e: bank.get(e.k), t: z });
        neu.push({ e: p.e, t: z });
      }
    }
    if (!neu.length) return;
    this.ev.push(...neu);
    this.ev.sort((x, y) => x.t - y.t); // stabil; die Kopien liegen mindestens 50 ms vor der Note ihres Kanals
  }

  /** Stelle im Titel (Sekunden der Originaldatei) */
  zeit() {
    if (!this.laeuft) return this.pos0 ?? 0;
    return Math.max(0, this.pos0 + (performance.now() - this.t0) / 1000 * this.rate);
  }

  start(pos, rate) {
    this.halt();
    this.rate = rate;
    // Zustand bis zur Startstelle nachschicken, Noten erst danach. Resets im Abstand wie in der Datei, danach eine Pause
    const vorher = this.zustandBis(pos);
    const jetzt = performance.now();
    let t = jetzt, reset0 = null;
    for (const { e, t: et } of vorher) {
      if (istReset(e)) {
        reset0 ??= et;
        const z = jetzt + (et - reset0) * 1000;
        this.sende(e, z);
        t = Math.max(t, z + NACH_RESET);
      } else { this.sende(e, t); t += 1; } // nicht alles auf einen Zeitpunkt: im Schwall verlor das EVS die Bank
    }
    // Bank und Programm nach dem Schwall noch einmal (wie klaengeNochmal beim Start von vorn): „Himbeereis“, Streicher
    // nach einem Sprung in den Titel mit falschem Klang
    const bank = new Map(), prg = new Map();
    for (const { e } of vorher) {
      if (e.art === 11 && e.a === 0) bank.set(e.k, e);
      else if (e.art === 12) prg.set(e.k, e);
    }
    if (prg.size) {
      t += NOCHMAL;
      for (const [k, p] of prg) {
        if (bank.has(k)) { this.sende(bank.get(k), t); t += 1; }
        this.sende(p, t); t += 1;
      }
    }
    this.pos0 = pos;
    this.t0 = t + 40;
    let i = 0;
    while (i < this.ev.length && this.ev[i].t < pos) i++;
    this.i = i;
    this.bisGeplant = pos;
    this.laeuft = true;
    this.plane();
    this.uhr = setInterval(() => this.plane(), TAKT);
  }

  plane() {
    const bis = Math.max(this.bisGeplant, this.zeit() + VORLAUF * this.rate);
    this.bisGeplant = bis;
    while (this.i < this.ev.length && this.ev[this.i].t <= bis) {
      const { e, t } = this.ev[this.i++];
      this.sende(e, this.t0 + (t - this.pos0) / this.rate * 1000);
    }
    if (this.i >= this.ev.length && this.zeit() > this.ende + 0.3) {
      this.halt();
      this.beiEnde?.();
    }
  }

  halt() {
    if (this.laeuft) this.pos0 = this.zeit();
    clearInterval(this.uhr);
    this.laeuft = false;
    this.aus.clear?.(); // noch nicht gesendete Ereignisse verwerfen (wo der Browser das kann)
    this.alleAus();
    // was schon im Voraus übergeben war, kommt evtl. noch: danach sicherheitshalber noch einmal alles aus
    setTimeout(() => { if (!this.laeuft) this.alleAus(); }, VORLAUF * 1000 + 30);
  }

  alleAus() {
    try {
      for (const [n, z] of this.klingt) this.noteAus(n, z);
      this.klingt.clear();
      for (let k = 0; k < 16; k++) { this.aus.send([0xb0 | k, 64, 0]); this.aus.send([0xb0 | k, 123, 0]); }
    } catch { /* Gerät getrennt */ }
  }

  setzeTempo(rate) {
    if (this.laeuft) { // nahtlos: ab der Stelle, bis zu der schon gesendet ist, im neuen Tempo weiter
      this.t0 += (this.bisGeplant - this.pos0) / this.rate * 1000;
      this.pos0 = this.bisGeplant;
    }
    this.rate = rate;
  }

  /** mix: [{k, stumm, laut}], gesamt: Lautstärke des Players (0–1) */
  setzeMix(mix, gesamt = this.gesamt) {
    this.mix = new Map(mix.map((x) => [x.k, x]));
    this.gesamt = gesamt;
    if (!this.laeuft) return;
    try {
      for (let k = 0; k < 16; k++) this.aus.send([0xb0 | k, 7, this.lautVon(k, this.cc7[k])]);
      for (const [n, z] of [...this.klingt]) if (this.mix.get(n >> 7)?.stumm) { this.noteAus(n, z); this.klingt.delete(n); }
    } catch { /* Gerät getrennt */ }
  }

  /** Note sofort aus. War ihr Anschlag schon im Voraus übergeben, aber noch nicht gesendet, kommt er erst danach an
   *  (Chrome kann Geplantes nicht zurückholen, clear() fehlt): dann ein zweites Aus direkt hinter den Anschlag, sonst
   *  hängt die Note (Springen während des Spielens, „Wolke 7“). */
  noteAus(n, z) {
    const msg = [0x80 | (n >> 7), n & 127, 0];
    this.aus.send(msg);
    if (z > performance.now()) this.aus.send(msg, z + 1);
  }

  lautVon(k, wert) { return Math.max(0, Math.min(127, Math.round(wert * (this.mix.get(k)?.laut ?? 1) * this.gesamt))); }

  sende(e, zeit) {
    let msg;
    if (e.sysex) msg = [0xf0, ...e.d];
    else {
      const st = (e.art << 4) | e.k;
      if (e.art === 12 || e.art === 13) msg = [st, e.a];
      else {
        let a = e.a, v = e.v;
        if ((e.art === 8 || e.art === 9 || e.art === 10) && !this.m.drums.has(e.k)) {
          a += this.transpose;
          if (a < 0 || a > 127) return;
        }
        if (e.art === 9 && v > 0) {
          if (this.mix.get(e.k)?.stumm) return;
          this.klingt.set(e.k * 128 + a, zeit ?? 0);
        } else if (e.art === 8 || e.art === 9) this.klingt.delete(e.k * 128 + a);
        if (e.art === 11 && a === 7) { this.cc7[e.k] = v; v = this.lautVon(e.k, v); }
        msg = [st, a, v];
      }
    }
    try { this.aus.send(msg, zeit); } catch (f) { console.warn('MIDI', f); }
  }

  /** Was bis zur Stelle pos eingestellt wurde ({e, t}), ohne Noten: SysEx, Bank/Programm, letzte Reglerwerte, Pitch Bend */
  zustandBis(pos) {
    const behalten = [], letzte = new Map();
    for (let i = 0; i < this.ev.length && this.ev[i].t < pos; i++) {
      const { e } = this.ev[i];
      if (e.sysex) behalten.push(i);
      else if (e.art === 11) {
        if (DATENREGLER.has(e.a)) behalten.push(i);
        else if (e.a !== 64 && e.a !== 123 && e.a !== 120) letzte.set(`c${e.k}:${e.a}`, i); // kein Haltepedal mitten im Titel
      } else if (e.art === 12) letzte.set(`p${e.k}`, i);
      else if (e.art === 14) letzte.set(`b${e.k}`, i);
    }
    return [...behalten, ...letzte.values()].sort((x, y) => x - y).map((i) => this.ev[i]);
  }
}
