// Übungs-MP3s für den Schlagzeuger: ganzes Arrangement ohne Schlagzeug links (Mono), Klick rechts.
//
// Aufruf (im Player-Repo, einmalig `npm install`):
//   node werkzeuge/uebung_klick.mjs [Teil des Titels ...]
// Nimmt die Titel aus mappe/ (zuerst werkzeuge/mappe_fuellen.py), Reihenfolge und Namen aus mappe/reihenfolge.json,
// schreibt uebung/NN Titel.mp3 (Stereo, 192 kbit/s) und löscht dort alle übrigen MP3s, wenn alle Titel gerendert werden.
//
// Klänge wie im Player (GeneralUser GS, dieselbe GM-Umsetzung). Der Klick folgt Tempo- und Taktart-Spur der MIDI-Datei:
// betonter Schlag auf der Eins, je Zählzeit der Taktart (4/4: Viertel, 6/8: Achtel). Er läuft vom Anfang bis zum
// letzten Ton; der Vorlauf (Einzähler des gestrichenen Schlagzeugs) wird so zum Einzähler im Klick.
//
// Das Arrangement geht beim Schlagzeuger aufs Pult zum Master (Klick auf den Monitor): darum alle Titel auf
// dieselbe Lautheit ZIEL_LUFS (EBU R128, links gemessen), Spitzen höchstens -1 dBFS. Lautere Titel werden
// zurückgenommen; einer, der an der Spitzengrenze hängt, bleibt etwas leiser (wird gemeldet).
import fs from 'fs';
import path from 'path';
import { BasicMIDI, SoundBankLoader, SpessaSynthProcessor, SpessaSynthSequencer } from 'spessasynth_core';
import { Mp3Encoder } from '@breezystack/lamejs';
import { leseMidi, baueGM } from '../js/midi.js';
import { lufs } from './lautheit.mjs';

const ZIEL_LUFS = -22; // so laut wie der leiseste Titel (Über den Wolken) an der Spitzengrenze
// Titel mit Taktwechseln, die nicht in der Taktart-Spur stehen: dort jeder Klick gleich, keine betonte Eins
const OHNE_EINS = ['Griechischer Wein'];

const RATE = 44100;
const wurzel = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const sf = fs.readFileSync(path.join(wurzel, 'vendor/GeneralUserGS.sf3'));
const reihe = JSON.parse(fs.readFileSync(path.join(wurzel, 'mappe/reihenfolge.json'), 'utf-8'));
const filter = process.argv.slice(2).map((s) => s.toLowerCase());
const ziel = path.join(wurzel, 'uebung');
fs.mkdirSync(ziel, { recursive: true });

/** Zählzeiten (Sekunden, betont?) aus Taktart- und Tempo-Spur, Raster ab der ersten Taktangabe */
function zaehlzeiten(m, eins = true) {
  const takte = m.events.filter((e) => e.meta === 0x58 && e.d.length >= 2).map((e) => ({ tick: e.tick, zaehler: e.d[0], einheit: m.ppq * 4 / 2 ** e.d[1] }));
  if (!takte.length || takte[0].tick > m.ppq) takte.unshift({ tick: 0, zaehler: 4, einheit: m.ppq });
  const ende = Math.max(...m.events.filter((e) => e.art === 9 && e.v > 0).map((e) => e.tick));
  const out = [];
  let i = 0, tick = takte[0].tick, schlag = 0;
  while (tick <= ende) {
    while (takte[i + 1] && takte[i + 1].tick <= tick + 1) { i++; tick = takte[i].tick; schlag = 0; }
    const t = takte[i];
    out.push([m.sek(tick), eins && schlag === 0]);
    schlag = (schlag + 1) % t.zaehler;
    tick += t.einheit;
  }
  return out;
}

/** kurzer Sinus-Klick: Eins höher und lauter */
function klickTon(betont) {
  const f = betont ? 2000 : 1300, amp = betont ? 0.9 : 0.6, n = Math.round(RATE * 0.06);
  const a = new Float32Array(n);
  for (let i = 0; i < n; i++) a[i] = amp * Math.sin(2 * Math.PI * f * i / RATE) * Math.min(1, i / 40) * Math.exp(-i / (RATE * 0.012));
  return a;
}
const KLICK = { true: klickTon(true), false: klickTon(false) };

const fertig = [];
for (const [nr, [datei, name]] of reihe.entries()) {
  if (filter.length && !filter.some((f) => name.toLowerCase().includes(f) || datei.toLowerCase().includes(f))) continue;
  const b = fs.readFileSync(path.join(wurzel, 'mappe', datei));
  const m = leseMidi(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
  const klicks = zaehlzeiten(m, !OHNE_EINS.some((t) => datei.startsWith(t) || name.startsWith(t)));
  m.events = m.events.filter((e) => !((e.art === 8 || e.art === 9) && m.drums.has(e.k)));
  const gm = baueGM(m);

  const synth = new SpessaSynthProcessor(RATE, { eventsEnabled: false });
  synth.soundBankManager.addSoundBank(SoundBankLoader.fromArrayBuffer(sf.buffer.slice(sf.byteOffset, sf.byteOffset + sf.length)), 'main');
  await synth.ready;
  synth.setSystemParameter('autoAllocateVoices', true);
  const seq = new SpessaSynthSequencer(synth);
  seq.skipToFirstNoteOn = false;
  const midi = BasicMIDI.fromArrayBuffer(gm);
  seq.loadNewSongList([midi]);
  seq.play();
  const n = Math.ceil(RATE * (Math.max(midi.duration, klicks.at(-1)[0]) + 3));
  const L = new Float32Array(n), R = new Float32Array(n);
  for (let pos = 0; pos < n; pos += 128) { seq.processTick(); synth.process(L, R, pos, Math.min(128, n - pos)); }

  // links: Arrangement als Mono, auf ZIEL_LUFS, Spitzen höchstens -1 dBFS
  let spitze = 0;
  for (let i = 0; i < n; i++) { L[i] = (L[i] + R[i]) / 2; spitze = Math.max(spitze, Math.abs(L[i])); }
  const vorher = lufs(L, RATE);
  const faktor = Math.min(10 ** ((ZIEL_LUFS - vorher) / 20), 0.89 / spitze);
  const nachher = vorher + 20 * Math.log10(faktor);
  // rechts: Klick
  R.fill(0);
  for (const [t, betont] of klicks) {
    const k = KLICK[betont], s = Math.round(t * RATE);
    for (let j = 0; j < k.length && s + j < n; j++) R[s + j] += k[j];
  }

  const enc = new Mp3Encoder(2, RATE, 192), teile = [];
  const l16 = new Int16Array(n), r16 = new Int16Array(n);
  for (let i = 0; i < n; i++) { l16[i] = L[i] * faktor * 32767; r16[i] = Math.max(-1, Math.min(1, R[i])) * 32767; }
  for (let i = 0; i < n; i += 1152) teile.push(enc.encodeBuffer(l16.subarray(i, i + 1152), r16.subarray(i, i + 1152)));
  teile.push(enc.flush());
  const aus = `${String(nr + 1).padStart(2, '0')} ${name}.mp3`;
  fs.writeFileSync(path.join(ziel, aus), Buffer.concat(teile.map((t) => Buffer.from(t.buffer, t.byteOffset, t.byteLength))));
  fertig.push(aus);
  console.log(aus.padEnd(40), `${(n / RATE / 60).toFixed(1)} min`, `${klicks.length} Klicks${klicks.some(([, b]) => b) ? '' : ' (ohne Eins)'}`,
    `${nachher.toFixed(1)} LUFS, Spitze ${(20 * Math.log10(spitze * faktor)).toFixed(1)} dBFS${nachher < ZIEL_LUFS - 0.5 ? ' – Spitzengrenze, leiser als Ziel' : ''}`);
}

if (!filter.length) {
  for (const f of fs.readdirSync(ziel)) if (f.toLowerCase().endsWith('.mp3') && !fertig.includes(f)) { fs.unlinkSync(path.join(ziel, f)); console.log('entfernt:', f); }
}
