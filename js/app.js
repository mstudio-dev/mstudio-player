import { leseMidi, baueGM, GM, GM_GRUPPEN } from './midi.js';
import { Player } from './player.js';
import { akkordText, leseZeile, istDeutsch } from './akkorde.js';
import * as store from './store.js';
import { Master, Mitleser, MAX_MITLESER } from './band.js';
import { midiMoeglich, midiZugriff } from './midiaus.js';
import { MidiMonitor } from './midimonitor.js';

const $ = (id) => document.getElementById(id);
const el = (tag, eig = {}, ...kinder) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(eig)) {
    if (k in n && k !== 'list') n[k] = v; else n.setAttribute(k, v);
  }
  n.append(...kinder);
  return n;
};
const uhr = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const fein = (s) => `${uhr(s)},${Math.floor((s % 1) * 10)}`;
const gedrueckt = (n, an) => n.setAttribute('aria-pressed', String(an));

let titel = [];
let akt = null;        // gewählter Titel
let midi = null;       // gelesene MIDI-Datei
let schleife = {};     // {a, b} in Sekunden
let zieht = false;     // Positionsregler wird bewegt
let wahlNr = 0;
// Programme (z. B. Weinfest) aus mappe.json: Titel nach Sets gegliedert; offline aus dem letzten Stand
let programme = (() => { try { return JSON.parse(localStorage.programme || '[]'); } catch { return []; } })();
let programm = localStorage.programm || '';  // '' = alle Titel
let stelle = -1;                              // Platz des gewählten Titels in der Ansicht (ein Titel kann zweimal vorkommen)

const player = new Player({
  beiEnde() {
    zeigePlay();
    zeigeZeit();
    const a = titelFolge(), i = aktStelle();
    const naechster = a[i + 1];
    if ($('weiter').checked && naechster && naechster.set === a[i].set) wechsle(1, true);
    else {
      gibBildschirmFrei();
      if ($('weiter').checked && naechster) { // Set zu Ende: den ersten Titel des nächsten Sets bereitlegen, nicht starten
        melde(`${a[i].set} ist zu Ende. Als Nächstes: ${naechster.set}`);
        wechsle(1);
      }
    }
  },
  beiStatus(text) { $('t-status').textContent = text; },
});

// --- Meldungen und Speichern ---------------------------------------------------

let meldeUhr;
function melde(text) {
  const ziel = $('d-band').open ? $('db-meldung') : $('d-ausgabe').open ? $('da-meldung') : $('meldung'); // über einem offenen Dialog wäre die Meldung verdeckt
  ziel.textContent = text;
  clearTimeout(meldeUhr);
  meldeUhr = setTimeout(() => { ziel.textContent = ''; }, ziel.id === 'meldung' ? 6000 : 60000); // im Dialog in Ruhe lesen
}
function fehler(e, text) {
  console.error(e);
  melde(text ?? e.message);
}

const wartend = new Map();
function merke(t = akt) { // gebündelt, damit Regler nicht bei jedem Ruck speichern
  clearTimeout(wartend.get(t.id));
  wartend.set(t.id, setTimeout(() => {
    wartend.delete(t.id);
    if (titel.includes(t)) store.speichere(t).catch((e) => fehler(e, 'Die Einstellung konnte nicht gespeichert werden.'));
  }, 300));
}

// --- Dateien aufnehmen -----------------------------------------------------------

const MIDI_ENDUNG = /\.(mid|midi|kar|rmi)$/i;
const AUDIO_ENDUNG = /\.(mp3|wav|m4a|aac|ogg|oga|opus|flac|aif|aiff)$/i;
const TEXT_ENDUNG = /\.(txt|lrc|cho|crd|chopro|chordpro)$/i;
// Reihenfolge beim Übernehmen: erst Text, dann ChordPro (ersetzt den Text), zuletzt LRC (bringt die Zeiten)
const textRang = (name) => (/\.lrc$/i.test(name) ? 2 : /\.txt$/i.test(name) ? 0 : 1);

const gleich = (a, b) => {
  if (a.byteLength !== b.byteLength) return false;
  const x = new Uint8Array(a), y = new Uint8Array(b);
  return x.every((v, i) => v === y[i]);
};

// „15 Ueber den Wolken.txt“ gehört zu „Ueber den Wolken“: Nummern, Umlaute und Satzzeichen zählen nicht
const schluessel = (s) => s.replace(/\.[^.]+$/, '').replace(/^\d+[\s._-]+/, '').toLowerCase()
  .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[^a-z0-9]/g, '');

/** mappe: { dateien, namen } aus mappe/mappe.json – dann ohne Rückfrage ersetzen, Namen und Reihenfolge übernehmen */
async function nimmAuf(dateien, mappe = null) {
  let neu = 0, ersetzt = 0, texte = 0;
  const nein = [];
  const textDateien = dateien.filter((f) => TEXT_ENDUNG.test(f.name)).sort((a, b) => textRang(a.name) - textRang(b.name));
  for (const f of dateien.filter((x) => !textDateien.includes(x))) {
    const art = MIDI_ENDUNG.test(f.name) ? 'midi' : AUDIO_ENDUNG.test(f.name) ? 'audio' : null;
    if (!art) { nein.push(`${f.name}: weder MIDI, Audio noch Text`); continue; }
    try {
      const daten = await f.arrayBuffer();
      const herkunft = art === 'midi' ? leseMidi(daten).herkunft : undefined; // wirft bei kaputten Dateien
      const da = titel.find((t) => t.datei === f.name);
      if (da) {
        if (gleich(await store.ladeDatei(da.id), daten)) { if (!mappe) nein.push(`${f.name}: ist schon in der Liste`); continue; }
        if (mappe || confirm(`„${f.name}“ gibt es schon, der Inhalt ist aber anders.\n\nOK: neue Fassung übernehmen, Einstellungen behalten\nAbbrechen: alte Fassung behalten`)) {
          da.typ = f.type;
          da.herkunft = herkunft;
          await store.speichereMitDatei(da, daten);
          ersetzt++;
          if (da === akt) await waehle(da);
        }
        continue;
      }
      const t = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, datei: f.name, art, typ: f.type, herkunft,
        name: standardName(f.name),
        platz: (titel.at(-1)?.platz ?? -1) + 1, text: '', ...grundeinstellung(),
      };
      await store.speichereMitDatei(t, daten);
      titel.push(t);
      neu++;
    } catch (e) {
      console.error(e);
      nein.push(`${f.name}: ${e.name === 'QuotaExceededError' ? 'Speicher voll' : e.message}`);
    }
  }
  for (const f of textDateien) {
    const k = schluessel(f.name);
    const passend = titel.filter((t) => schluessel(t.name) === k || schluessel(t.datei) === k);
    if (!passend.length) { nein.push(`${f.name}: kein Titel mit diesem Namen`); continue; }
    const inhalt = (await f.text()).replace(/\r\n?/g, '\n').trim();
    if (/\.lrc$/i.test(f.name)) {
      // LRC: Zeiten zum vorhandenen Text, wenn die Zeilenzahl passt; sonst wird der LRC-Text zum Text
      const lrc = leseLrc(inhalt);
      if (!lrc.length) { nein.push(`${f.name}: keine Zeitstempel gefunden`); continue; }
      for (const t of passend) {
        if (!t.text || zeilenZahl(t.text) !== lrc.length) t.text = lrc.map((z) => z.text).join('\n');
        t.zeiten = lrc.map((z) => z.t);
        t.textAnsicht = 'eigen';
        await store.speichere(t);
      }
    } else {
      for (const t of passend) {
        if (t.zeiten && zeilenZahl(inhalt) !== zeilenZahl(t.text)) delete t.zeiten;
        t.text = inhalt;
        await store.speichere(t);
      }
    }
    texte++;
    if (passend.includes(akt)) zeigeText();
  }
  if (mappe) await ordneNachMappe(mappe);
  zeigeListe();
  if (!akt && titel.length) waehle(titel[0]);
  const teile = [];
  if (neu) teile.push(neu === 1 ? '1 Titel hinzugefügt' : `${neu} Titel hinzugefügt`);
  const wort = mappe ? 'aktualisiert' : 'ersetzt';
  if (ersetzt) teile.push(`${ersetzt} Titel ${wort}`);
  if (texte && !(mappe && !neu && !ersetzt)) teile.push(texte === 1 ? '1 Text übernommen' : `${texte} Texte übernommen`);
  if (mappe && !neu && !ersetzt && !nein.length) teile.push('Alles schon auf dem neuesten Stand');
  teile.push(...nein.slice(0, 4));
  if (nein.length > 4) teile.push(`… und ${nein.length - 4} weitere`);
  if (teile.length) melde(teile.join('\n'));
  if (neu) navigator.storage?.persist?.().catch(() => {});
}

const standardName = (datei) => datei.replace(/\.[^.]+$/, '').replace(/_/g, ' ');

/** Adresse der Aufnahme (MP3) zu jedem Titel der Mappe; liefert die geänderten Titel */
function verknuepfeAufnahmen(mappe) {
  const anders = titel.filter((t) => mappe.dateien.includes(t.datei) && t.mp3 !== mappe.aufnahmen?.[t.datei]);
  for (const t of anders) { if (mappe.aufnahmen?.[t.datei]) t.mp3 = mappe.aufnahmen[t.datei]; else delete t.mp3; }
  return anders;
}

/** Titel aus der Mappe: schöne Namen (sofern nicht selbst umbenannt) und Reihenfolge der Setlist, eigene Titel dahinter */
async function ordneNachMappe(mappe) {
  const reihe = mappe.dateien.filter((d) => !TEXT_ENDUNG.test(d));
  for (const t of titel) {
    const name = mappe.namen?.[t.datei];
    if (name && reihe.includes(t.datei) && t.name === standardName(t.datei)) t.name = name;
  }
  verknuepfeAufnahmen(mappe);
  const platz = (t) => { const i = reihe.indexOf(t.datei); return i < 0 ? reihe.length + t.platz : i; };
  titel.sort((a, b) => platz(a) - platz(b));
  for (const [i, t] of titel.entries()) { t.platz = i; await store.speichere(t); }
}

// --- MIDI oder Aufnahme (MP3) je Titel: mappe.json nennt unter „aufnahmen“ zur MIDI-Datei die Adresse der MP3 ---------

/** Spielt der Titel gerade als Aufnahme? Mitleser zeigen immer, was der Master spielt. */
const alsMp3 = (t = akt) => !!t?.mp3 && t.quelle === 'mp3' && !folgt();
/** Transposition, die gerade klingt (eine Aufnahme hat ihre feste Tonart) */
const tonart = () => (alsMp3() ? 0 : akt.tonart);

/** MP3 vom Gerät, beim ersten Mal (oder bei neuer Fassung) vom Server; danach geht sie ohne Internet */
async function holeMp3(t) {
  const da = t.mp3Da ? await store.ladeMp3(t.id) : null;
  if (da && t.mp3Da === t.mp3) return da;
  $('t-status').textContent = 'Aufnahme wird geladen …';
  try {
    const url = t.mp3, r = await fetch(url);
    if (!r.ok) throw new Error(`${url}: ${r.status}`);
    const daten = await r.arrayBuffer();
    t.mp3Da = url;
    await store.speichereMp3(t, daten).catch((e) => { delete t.mp3Da; console.warn(e); }); // Speicher voll: trotzdem spielen
    return daten;
  } catch (e) {
    if (da) return da;
    throw e;
  } finally { $('t-status').textContent = ''; }
}

function meldeStart(e) {
  if (e.name === 'AbortError') return;
  fehler(e, e.name === 'NotAllowedError' ? 'Bereit. Bitte noch einmal auf Abspielen tippen.'
    : e.name === 'NotSupportedError' ? 'Dieses Audioformat kann der Browser nicht abspielen.' : undefined);
}

/** MIDI oder MP3: beim laufenden Titel an derselben Stelle umschalten, sonst den Titel auswählen (ohne Start) */
async function waehleQuelle(t, quelle) {
  if (folgt()) { melde(LESEN); return; }
  if (t === akt && (t.quelle ?? 'midi') === quelle) return;
  if (klopfen) beendeKlopfen(false);
  t.quelle = quelle;
  merke(t);
  if (t !== akt) { await waehle(t).catch(fehler); return; }
  const stelle = player.zeit(), lief = player.spielt;
  if (lief) player.weckeTon().catch(console.warn);
  try {
    await waehle(t);
    player.pos = stelle; // springe() ginge bei der Aufnahme erst, wenn ihre Länge bekannt ist
    if (lief) { await player.play(); nachStart(); }
    zeigeZeit();
  } catch (e) { meldeStart(e); }
}

const grundeinstellung = () => ({ tempo: 100, tonart: 0, stumm: [], solo: [], laut: {}, klang: {} });

// --- Titelliste --------------------------------------------------------------------

/** Titel in der Reihenfolge der Ansicht: alle Titel oder das gewählte Programm ({t, set}) */
function titelFolge() {
  const p = programm && programme.find((x) => x.name === programm);
  if (!p) return titel.map((t) => ({ t, set: '' }));
  return p.sets.flatMap((x) => x.dateien.map((d) => ({ t: titel.find((t) => t.datei === d), set: x.name })).filter((x) => x.t));
}

function aktStelle() {
  const a = titelFolge();
  if (a[stelle]?.t !== akt) stelle = a.findIndex((x) => x.t === akt);
  return stelle;
}

function zeigeProgramme() {
  if (programm && !programme.some((x) => x.name === programm)) programm = '';
  $('programm').hidden = !programme.length || !titel.length;
  $('programm').replaceChildren(el('option', { value: '', textContent: 'Alle Titel' }),
    ...programme.map((x) => el('option', { value: x.name, textContent: x.name })));
  $('programm').value = programm;
}

function zeigeListe() {
  zeigeProgramme();
  const ordnen = !programm && $('b-ordnen').getAttribute('aria-pressed') === 'true' && titel.length > 0; // Programme kommen fertig vom Server
  gedrueckt($('b-ordnen'), ordnen);
  $('b-ordnen').textContent = ordnen ? 'Fertig' : 'Liste bearbeiten';
  $('b-ordnen').hidden = !titel.length || !!programm;
  $('leer').hidden = titel.length > 0;
  const a = titelFolge(), hier = aktStelle();
  $('liste').replaceChildren(...a.flatMap(({ t, set }, i) => {
    const b = el('button', { type: 'button', className: 'titel', onclick: () => { if (folgt()) { melde(LESEN); return; } stelle = i; waehle(t).catch(fehler); } }, // nur auswählen, gestartet wird mit Abspielen
      el('span', { textContent: t.name }), t.mp3 ? '' : el('small', { textContent: t.art === 'midi' ? `MIDI ${t.herkunft ?? ''}`.trim() : 'Audio',
        title: { GM: 'reines General MIDI', GS: 'Roland GS: passt am besten zu den eingebauten Klängen', Yamaha: 'Yamaha: Klänge werden auf GM umgesetzt', EVS: 'EVS-Mischung: Klänge werden auf GM umgesetzt' }[t.herkunft] ?? '' }));
    b.setAttribute('aria-current', String(i === hier));
    const li = el('li', {}, b);
    if (t.mp3) {
      li.className = 'mit-mp3';
      li.append(el('div', { className: 'quelle', role: 'group', 'aria-label': `${t.name}: MIDI oder Aufnahme` },
        ...[['midi', 'MIDI', 'MIDI: Instrumente, Tempo und Tonhöhe einstellbar'], ['mp3', 'MP3', 'Aufnahme (Stereo)']].map(([q, text, hilfe]) => {
          const k = el('button', { type: 'button', textContent: text, title: hilfe, onclick: () => waehleQuelle(t, q) });
          gedrueckt(k, (t.quelle ?? 'midi') === q);
          return k;
        })));
    }
    if (ordnen) {
      const knopf = (text, fn, aus = false) => el('button', { type: 'button', textContent: text, 'aria-label': `${t.name}: ${text}`, disabled: aus, onclick: fn });
      li.append(el('div', { className: 'knoepfe werkzeug' },
        knopf('Nach oben', () => tausche(i, i - 1, 'Nach oben'), i === 0),
        knopf('Nach unten', () => tausche(i, i + 1, 'Nach unten'), i === titel.length - 1),
        knopf('Umbenennen', () => benenneUm(t)),
        knopf('Entfernen', () => entferne(t))));
    }
    return set && set !== a[i - 1]?.set ? [el('li', { className: 'set-kopf', textContent: set }), li] : [li];
  }));
  zeigeKnoepfe();
}

async function tausche(i, j, welcher) {
  [titel[i], titel[j]] = [titel[j], titel[i]];
  titel.forEach((t, n) => { t.platz = n; });
  zeigeListe();
  const reihe = $('liste').children[j];
  const knoepfe = [...reihe.querySelectorAll('.werkzeug button')];
  (knoepfe.find((b) => b.textContent === welcher && !b.disabled) ?? knoepfe.find((b) => !b.disabled))?.focus();
  reihe.scrollIntoView({ block: 'nearest' });
  await store.speichere(...titel).catch(fehler);
}

function benenneUm(t) {
  $('dn-feld').value = t.name;
  frage($('d-name'), () => {
    t.name = $('dn-feld').value.trim() || t.name;
    merke(t);
    zeigeListe();
    if (t === akt) $('t-name').textContent = t.name;
  });
}

async function entferne(t) {
  if (!confirm(`„${t.name}“ aus der Liste entfernen?\n\nDie Originaldatei auf deinem Gerät bleibt erhalten.`)) return;
  await store.loesche(t.id);
  titel = titel.filter((x) => x !== t);
  if (t === akt) {
    player.stopp();
    if (titel.length) await waehle(titel[0]);
    else location.reload();
  }
  zeigeListe();
}

function frage(dialog, beiOk) {
  dialog.returnValue = '';
  dialog.onclose = () => { if (dialog.returnValue === 'ok') beiOk(); };
  dialog.showModal();
}

// --- Titel wählen -------------------------------------------------------------------

async function waehle(t) {
  const nr = ++wahlNr;
  player.stopp();
  zeigePlay();
  const daten = await store.ladeDatei(t.id);
  let mp3 = null;
  if (alsMp3(t)) {
    mp3 = await holeMp3(t).catch((e) => {
      console.error(e);
      if (nr !== wahlNr) return null;
      t.quelle = 'midi';
      merke(t);
      melde('Die Aufnahme konnte nicht geladen werden (beim ersten Mal braucht es Internet). Es spielt die MIDI-Fassung.');
      return null;
    });
  }
  if (nr !== wahlNr) return new Promise(() => {}); // inzwischen wurde etwas anderes gewählt
  midi = t.art === 'midi' ? leseMidi(daten) : null;
  if (midi && t.herkunft !== midi.herkunft) { t.herkunft = midi.herkunft; merke(t); }
  akt = t;
  schleife = {};
  player.tempo = mp3 ? 1 : t.tempo / 100;
  if (mp3) player.lade('audio', { blob: new Blob([mp3], { type: 'audio/mpeg' }) }); // Text, Akkorde und Songteile kommen weiter aus der MIDI-Datei
  else if (midi) {
    const gm = baueGM(midi, { transpose: t.tonart, klang: t.klang });
    player.lade('midi', { daten: gm, dauer: leseMidi(gm).dauer, roh: midi, transpose: t.tonart });
  }
  else player.lade('audio', { blob: new Blob([daten], { type: t.typ || 'audio/mpeg' }) });
  $('t-name').textContent = t.name;
  zeigeListe();
  zeigeText();
  zeigeUeben();
  zeigeZeit();
}

/** Nächster/voriger Titel; startet nur von selbst bei „Danach weiterspielen“ */
async function wechsle(schritt, spielen = false) {
  if (folgt()) return;
  const i = aktStelle() + schritt, t = titelFolge()[i]?.t;
  if (!t) return;
  stelle = i;
  try {
    await waehle(t);
    if (spielen) { await player.play(); nachStart(); }
  } catch (e) { meldeStart(e); }
}

// --- Wiedergabe ------------------------------------------------------------------------

async function playPause() {
  if (!akt || folgt()) return;
  if (player.spielt) { player.pause(); gibBildschirmFrei(); zeigePlay(); return; }
  try { await player.play(); nachStart(); } catch (e) { meldeStart(e); }
}

function nachStart() {
  zeigePlay();
  if (player.spielt) haltBildschirmWach();
}

function zeigePlay() {
  $('b-play').className = player.spielt ? 'i-pause' : 'i-play';
  $('b-play').setAttribute('aria-label', player.spielt ? 'Pause' : 'Abspielen');
}

function zeigeKnoepfe() {
  const i = aktStelle();
  for (const id of ['b-play', 'b-stopp', 'pos', 'b-text', 'b-reset']) $(id).disabled = !akt || folgt();
  $('b-zurueck').disabled = (i <= 0 && !akt) || folgt();
  $('b-vor').disabled = i < 0 || i >= titelFolge().length - 1 || folgt();
}

let textZeile = -1;
function zeigeZeit() {
  const t = player.zeit(), d = player.dauer;
  if (!zieht) {
    $('pos').max = d || 1;
    $('pos').value = t;
  }
  const s = zieht ? Number($('pos').value) : t;
  $('t-zeit').textContent = uhr(s);
  $('t-rest').textContent = `−${uhr(Math.max(0, d - s))}`;
  $('pos').setAttribute('aria-valuetext', `${uhr(s)} von ${uhr(d)}`);
  zeigeTextLauf(t);
}

setInterval(() => {
  bandTakt();
  if (!player.spielt) return;
  if (schleife.b && !zieht && player.zeit() >= schleife.b) player.springe(schleife.a ?? 0);
  zeigeZeit();
}, 40);

let sperre;
async function haltBildschirmWach() {
  try { sperre ??= await navigator.wakeLock?.request('screen'); sperre?.addEventListener('release', () => { sperre = null; }, { once: true }); } catch { /* nicht möglich: egal */ }
}
function gibBildschirmFrei() { if (band) return; sperre?.release(); sperre = null; } // im Band-Modus bleibt der Bildschirm an
document.addEventListener('visibilitychange', () => { if (!document.hidden && (player.spielt || band)) haltBildschirmWach(); });

// --- Liedtext ------------------------------------------------------------------------------

// Ansichten: 'karaoke' (Silben aus der MIDI-Datei), 'zeilen' (eigener Text mit Zeiten: geklopft oder .lrc),
// 'scroll' (eigener Text ohne Zeiten, läuft gleichmäßig mit), 'leer'
let textArt = 'leer', eigen = [], handZeit = 0, klopfen = null;
const VORLAUF = 0.3; // Zeile etwas früher zeigen, damit man sie vor dem Einsatz liest

/**
 * Eigener Text als Zeilen, auch im ChordPro-Format ([Akkorde] im Text, {c: Refrain}). Nur Textzeilen bekommen eine
 * Zeit (Reihenfolge = t.zeiten); Leerzeilen, Abschnittsnamen und reine Akkordzeilen nicht.
 */
function eigeneZeilen(text, zeiten = []) {
  let n = 0;
  const deutsch = istDeutsch(text), out = [];
  for (const roh of text.split('\n')) {
    if (!roh.trim()) { out.push({ art: 'leer', text: '', nr: -1 }); continue; }
    const z = leseZeile(roh, deutsch);
    if (!z) continue;
    if (z.art === 'titel') out.push({ art: 'titel', text: z.text, nr: -1 });
    else if (!z.text.trim()) out.push({ art: 'akk', text: '', akkorde: z.akkorde, nr: -1 });
    else out.push({ art: 'zeile', text: z.text, akkorde: z.akkorde, nr: n, t: zeiten[n++] });
  }
  return out;
}
const zeilenZahl = (text) => eigeneZeilen(text).filter((z) => z.nr >= 0).length;
const hatAkkorde = (text) => eigeneZeilen(text ?? '').some((z) => z.akkorde?.length);
let akkordeAn = localStorage.akkorde !== 'aus';

/** Zeileninhalt: Akkorde über der Silbe, an der sie stehen (transponiert mit der Tonart des Titels) */
function zeilenInhalt(z) {
  if (!akkordeAn || !z.akkorde?.length) return [document.createTextNode(z.text)];
  const teile = [], a = z.akkorde;
  if (a[0].pos > 0) teile.push(el('span', { className: 'seg' }, el('span', { className: 'akk', textContent: '\u00a0' }), z.text.slice(0, a[0].pos)));
  a.forEach((x, i) => {
    const stueck = z.text.slice(x.pos, a[i + 1]?.pos ?? z.text.length);
    teile.push(el('span', { className: 'seg' }, el('span', { className: 'akk', textContent: akkordText(x.a, tonart()) }), stueck || '\u00a0'));
  });
  return teile;
}
const hatZeiten = (t) => !!t.text && t.zeiten?.length > 0 && t.zeiten.length <= zeilenZahl(t.text);

function waehleTextArt() {
  const karaoke = !!midi?.zeilen.length;
  if (klopfen) return 'zeilen';
  if (!akt.text) return karaoke ? 'karaoke' : 'leer';
  if (karaoke && akt.textAnsicht === 'karaoke') return 'karaoke';
  if (hatZeiten(akt)) return 'zeilen';
  if (karaoke && akt.textAnsicht !== 'eigen' && !hatAkkorde(akt.text)) return 'karaoke'; // ChordPro geht vor
  return 'scroll';
}

function zeigeText() {
  textZeile = -1;
  const ziel = $('text');
  ziel.scrollTop = 0;
  const marken = midi?.marken ?? [];
  $('marken').hidden = !marken.length;
  $('marken').replaceChildren(...marken.map((m) => el('button', { type: 'button', textContent: m.name, onclick: () => springeZu(m.t) })));
  textArt = waehleTextArt();
  ziel.classList.toggle('scrollt', textArt === 'scroll');
  if (textArt === 'karaoke') {
    ziel.replaceChildren(...midi.zeilen.map((z) => el('button', { type: 'button', className: 'zeile', onclick: () => springeZu(z.t) },
      ...z.teile.map((p) => el('span', { textContent: p.text })))));
  } else if (textArt === 'zeilen' || textArt === 'scroll') {
    eigen = eigeneZeilen(akt.text, klopfen ? klopfen.zeiten : akt.zeiten);
    ziel.replaceChildren(...eigen.map((z) => {
      if (z.art === 'leer') return el('div', { className: 'leerzeile' });
      if (z.art === 'titel') return el('div', { className: 'abschnitt', textContent: z.text });
      if (z.art === 'akk') return akkordeAn ? el('div', { className: 'zeile nur-akk' }, ...zeilenInhalt(z)) : el('div', { className: 'leerzeile' });
      const art = z.t !== undefined && !klopfen ? 'button' : 'div';
      return el(art, { className: z.akkorde?.length && akkordeAn ? 'zeile mit-akk' : 'zeile', ...(art === 'button' ? { type: 'button', onclick: () => springeZu(z.t) } : {}) },
        ...zeilenInhalt(z));
    }));
  } else {
    ziel.replaceChildren(el('p', { className: 'hinweis', textContent: midi
      ? 'In dieser MIDI-Datei steckt kein Text. Über „Text bearbeiten“ kannst du einen eintragen.'
      : 'Über „Text bearbeiten“ kannst du einen Text oder Spickzettel eintragen.' }));
  }
  // Umschalter, wenn es beides gibt
  const beides = !!midi?.zeilen.length && !!akt.text && !klopfen;
  $('b-ansicht').hidden = !beides;
  $('b-ansicht').textContent = textArt === 'karaoke' ? 'Eigenen Text zeigen' : 'Karaoke aus MIDI zeigen';
  $('b-klopfen').hidden = !akt.text || !!klopfen;
  $('b-klopfen').textContent = hatZeiten(akt) ? 'Zeiten neu klopfen' : 'Zeiten mitklopfen';
  $('b-lrc').hidden = !hatZeiten(akt) || !!klopfen;
  // Akkorde: aus dem ChordPro-Text über den Zeilen, sonst aus der MIDI-Datei als Leiste „jetzt / gleich“
  const choAkk = hatAkkorde(akt.text) && textArt !== 'karaoke';
  akkListe = [];
  for (const x of midi?.akkorde ?? []) {
    const name = akkordText(x.a, tonart());
    if (name !== akkListe.at(-1)?.name) akkListe.push({ t: x.t, name });
  }
  $('b-akkorde').hidden = !choAkk && !akkListe.length;
  $('b-akkorde').textContent = akkordeAn ? 'Akkorde ausblenden' : 'Akkorde zeigen';
  if (choAkk || !akkordeAn) akkListe = [];
  $('akkordleiste').hidden = !akkListe.length;
  akkNr = -2;
  if (klopfen) zeigeKlopfen();
  zeigeTextLauf(player.zeit(), true);
}

function springeZu(t) { if (folgt()) return; player.springe(t); zeigeZeit(); }

const letzter = (liste, t) => { let i = -1; while (i + 1 < liste.length && liste[i + 1].t <= t + 0.05) i++; return i; };

function rolleZu(n, sofort) {
  if (!n || Date.now() - handZeit < 4000) return;
  const ruhig = sofort || matchMedia('(prefers-reduced-motion: reduce)').matches;
  $('text').scrollTo({ top: n.offsetTop - $('text').clientHeight * 0.3, behavior: ruhig ? 'auto' : 'smooth' });
}

let akkListe = [], akkNr = -2;
function zeigeAkkordLauf(t) {
  if (!akkListe.length) return;
  const i = letzter(akkListe, t + 0.1);
  if (i === akkNr) return;
  akkNr = i;
  $('akk-jetzt').textContent = akkListe[i]?.name ?? '–';
  const dann = akkListe[i + 1];
  $('akk-dann').textContent = dann ? `dann ${dann.name}` : '';
}

function zeigeTextLauf(t, sofort = false) {
  zeigeAkkordLauf(t);
  if (midi?.marken.length) {
    const m = letzter(midi.marken, t);
    [...$('marken').children].forEach((b, i) => b.classList.toggle('jetzt', i === m));
  }
  const knoten = $('text').children;
  if (textArt === 'karaoke') {
    const i = letzter(midi.zeilen, t);
    if (i !== textZeile) {
      knoten[textZeile]?.classList.remove('jetzt');
      textZeile = i;
      knoten[i]?.classList.add('jetzt');
      rolleZu(knoten[i], sofort);
    }
    if (i >= 0) midi.zeilen[i].teile.forEach((p, n) => knoten[i].children[n].classList.toggle('gesungen', p.t <= t + 0.05));
  } else if (textArt === 'zeilen') {
    if (klopfen) return; // beim Klopfen bestimmt das Klopfen die Anzeige
    let i = -1;
    eigen.forEach((z, n) => { if (z.t !== undefined && z.t <= t + VORLAUF) i = n; });
    if (i !== textZeile) {
      knoten[textZeile]?.classList.remove('jetzt');
      textZeile = i;
      knoten[i]?.classList.add('jetzt');
      rolleZu(knoten[i], sofort);
    }
  } else if (textArt === 'scroll') {
    // ohne Zeiten: gleichmäßig vom ersten bis zum letzten Zwanzigstel des Titels
    const d = player.dauer, ziel = $('text');
    if (!d || Date.now() - handZeit < 4000 || (!player.spielt && !sofort)) return;
    const anteil = Math.min(1, Math.max(0, (t - d * 0.05) / (d * 0.9)));
    const letzte = ziel.lastElementChild;
    const hoehe = letzte ? letzte.offsetTop + letzte.offsetHeight : 0;
    ziel.scrollTop = Math.max(0, anteil * hoehe - ziel.clientHeight * 0.3);
  }
}

// Wer selbst im Text scrollt, behält für 4 Sekunden die Hand am Text
for (const art of ['wheel', 'touchstart', 'pointerdown', 'keydown']) $('text').addEventListener(art, () => { handZeit = Date.now(); }, { passive: true });

$('b-akkorde').onclick = () => {
  akkordeAn = !akkordeAn;
  localStorage.akkorde = akkordeAn ? 'an' : 'aus';
  zeigeText();
};

$('b-ansicht').onclick = () => {
  akt.textAnsicht = textArt === 'karaoke' ? 'eigen' : 'karaoke';
  merke(akt);
  handZeit = 0;
  zeigeText();
};

// --- Zeiten mitklopfen: bei jedem Zeilenanfang tippen, ergibt Zeilen-Karaoke für den eigenen Text ---------------

function zeigeKlopfen() {
  const k = klopfen, n = zeilenZahl(akt.text);
  $('klopfleiste').hidden = false;
  const knoten = $('text').children;
  eigen.forEach((z, i) => {
    knoten[i].classList.toggle('jetzt', z.nr >= 0 && z.nr === k.zeiten.length - 1);
    knoten[i].classList.toggle('naechste', z.nr >= 0 && z.nr === k.zeiten.length);
  });
  const naechste = eigen.find((z) => z.nr === k.zeiten.length);
  $('klopf-info').textContent = naechste
    ? `Zeile ${k.zeiten.length + 1} von ${n}: Tippe, wenn „${naechste.text.trim().slice(0, 40)}“ beginnt. (Taste: Eingabe oder J)`
    : 'Alle Zeilen haben eine Zeit. Mit „Fertig“ speichern.';
  $('b-tipp').disabled = !naechste;
  $('b-tipp-zurueck').disabled = !k.zeiten.length;
  const ziel = eigen.findIndex((z) => z.nr === k.zeiten.length);
  if (ziel >= 0) rolleZu(knoten[ziel]);
}

function tippe() {
  if (!klopfen || klopfen.zeiten.length >= zeilenZahl(akt.text)) return;
  klopfen.zeiten.push(Math.max(0, Math.round((player.zeit() - 0.1) * 100) / 100)); // kleine Reaktionszeit abziehen
  zeigeKlopfen();
}

function beendeKlopfen(speichern) {
  if (speichern && klopfen.zeiten.length) {
    akt.zeiten = klopfen.zeiten;
    akt.textAnsicht = 'eigen';
    merke(akt);
    melde(`${klopfen.zeiten.length} Zeilenzeiten gespeichert.`);
  }
  klopfen = null;
  $('klopfleiste').hidden = true;
  zeigeText();
}

$('b-klopfen').onclick = () => {
  if (hatZeiten(akt) && !confirm('Die vorhandenen Zeiten werden ersetzt. Neu klopfen?')) return;
  klopfen = { zeiten: [] };
  handZeit = 0;
  zeigeText();
  player.springe(0);
  if (!player.spielt) playPause();
  $('b-tipp').focus();
};
$('b-tipp').onclick = tippe;
$('b-tipp-zurueck').onclick = () => {
  klopfen.zeiten.pop();
  player.springe(Math.max(0, (klopfen.zeiten.at(-1) ?? 0) - 1));
  zeigeKlopfen();
};
$('b-tipp-fertig').onclick = () => beendeKlopfen(true);
$('b-tipp-abbruch').onclick = () => beendeKlopfen(false);

// --- LRC: Zeilen mit Zeitstempel [mm:ss.xx] --------------------------------------------------------------

const lrcZeit = (t) => `[${String(Math.floor(t / 60)).padStart(2, '0')}:${(t % 60).toFixed(2).padStart(5, '0')}]`;

function leseLrc(inhalt) {
  const zeilen = [];
  for (const z of inhalt.replace(/\r\n?/g, '\n').split('\n')) {
    const stempel = [...z.matchAll(/\[(\d+):(\d+(?:[.:]\d+)?)\]/g)];
    if (!stempel.length) continue; // Kopfzeilen wie [ar:…] haben keinen Zeitstempel
    const text = z.replace(/\[[^\]]*\]/g, '').replace(/<\d+:\d+(?:\.\d+)?>/g, '').trim();
    if (!text) continue;
    for (const [, m, sek] of stempel) zeilen.push({ t: Number(m) * 60 + Number(sek.replace(':', '.')), text });
  }
  return zeilen.sort((a, b) => a.t - b.t);
}

$('b-lrc').onclick = () => {
  const zeilen = eigeneZeilen(akt.text, akt.zeiten).filter((z) => z.t !== undefined);
  const inhalt = `[ti:${akt.name}]\n${zeilen.map((z) => `${lrcZeit(z.t)}${z.text.trim()}`).join('\n')}\n`;
  const a = el('a', { href: URL.createObjectURL(new Blob([inhalt], { type: 'text/plain' })), download: `${standardName(akt.datei)}.lrc` });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};

// --- Üben: Tempo, Tonhöhe, Schleife, Instrumente ------------------------------------------------

function zeigeUeben() {
  // Aufnahme: kein Üben-Bereich, der Text bekommt den Platz
  document.body.classList.toggle('mp3', alsMp3());
  if (alsMp3() && document.body.dataset.ansicht === 'ueben') ansicht('text');
  $('ueben-leer').hidden = true;
  $('ueben-inhalt').hidden = false;
  $('feld-tonart').hidden = !midi;
  $('mischpult').hidden = !midi;
  $('audio-hinweis').hidden = !!midi;
  $('tempo').value = akt.tempo;
  $('tonart').value = akt.tonart;
  zeigeWerte();
  zeigeSchleife();
  if (midi) { zeigeKanaele(); wendeMixAn(); }
}

function zeigeWerte() {
  $('o-tempo').textContent = akt.tempo === 100 ? 'Original' : `${akt.tempo} %`;
  const h = akt.tonart;
  $('o-tonart').textContent = h === 0 ? 'Original' : `${h > 0 ? '+' : '−'}${Math.abs(h)} ${Math.abs(h) === 1 ? 'Halbton' : 'Halbtöne'}`;
}

function zeigeSchleife() {
  const { a, b } = schleife;
  $('o-schleife').textContent = b ? `${fein(a ?? 0)} bis ${fein(b)}` : a !== undefined ? `ab ${fein(a)}` : 'aus';
  $('b-ab').disabled = a === undefined && b === undefined;
  $('ab').hidden = !b;
  if (b && player.dauer) {
    $('ab').style.left = `${(a ?? 0) / player.dauer * 100}%`;
    $('ab').style.width = `${(b - (a ?? 0)) / player.dauer * 100}%`;
  }
}

const progVon = (c) => akt.klang[c.k] ?? c.prog;
const istStill = (k) => akt.stumm.includes(k) || (akt.solo.length > 0 && !akt.solo.includes(k));

function zeigeKanaele() {
  $('kanaele').replaceChildren(...midi.kanaele.map((c) => {
    const name = c.drum ? 'Schlagzeug' : GM[progVon(c)];
    const was = `${name}, Kanal ${c.k + 1}`;
    let klang;
    if (c.drum) klang = el('strong', { textContent: 'Schlagzeug' });
    else {
      klang = el('select', { 'aria-label': `Klang von ${was}`, onchange: () => {
        const p = Number(klang.value);
        if (p === c.prog) delete akt.klang[c.k]; else akt.klang[c.k] = p;
        merke();
        neueFassung();
      } }, ...GM_GRUPPEN.map((g, i) => el('optgroup', { label: g },
        ...GM.slice(i * 8, i * 8 + 8).map((n, j) => el('option', { value: i * 8 + j, textContent: n })))));
      klang.value = progVon(c);
      if (player.mout) { klang.disabled = true; klang.title = 'Am MIDI-Gerät spielt der Klang aus der Datei.'; }
    }
    const schalter = (text, liste) => {
      const b = el('button', { type: 'button', className: text.toLowerCase(), textContent: text, 'aria-label': `${text}: ${was}`, onclick: () => {
        const l = akt[liste], i = l.indexOf(c.k);
        if (i < 0) l.push(c.k); else l.splice(i, 1);
        merke();
        wendeMixAn();
      } });
      return b;
    };
    // Regler zeigt die Kanallautstärke (CC 7, 0–127): Startwert aus der Datei mal eigenem Anteil.
    // Gespeichert wird weiter der Anteil in Prozent; ändert die Datei die Lautstärke im Lied, zieht er mit
    const vol = c.vol ?? 100, datei = Math.max(1, vol);
    const wert = el('output', { className: 'wert' });
    const zeige = () => {
      wert.value = regler.value;
      regler.setAttribute('aria-valuetext', `${regler.value}${Number(regler.value) === vol ? ', wie in der Datei' : `, in der Datei ${vol}`}`);
      wert.title = `In der Datei: ${vol}`;
      wert.classList.toggle('geaendert', Number(regler.value) !== vol);
    };
    const regler = el('input', { type: 'range', min: 0, max: 127, 'aria-label': `Lautstärke von ${was}`, oninput: () => {
      const v = Number(regler.value);
      if (v === vol) delete akt.laut[c.k]; else akt.laut[c.k] = v / datei * 100;
      zeige();
      merke();
      wendeMixAn();
    } });
    regler.value = Math.min(127, Math.round(datei * (akt.laut[c.k] ?? 100) / 100));
    zeige();
    const li = el('li', {}, el('div', { className: 'klang' }, el('small', { textContent: `K ${c.k + 1}`, title: `MIDI-Kanal ${c.k + 1}` }), klang),
      schalter('Stumm', 'stumm'), schalter('Solo', 'solo'), el('div', { className: 'pegel' }, regler, wert));
    li.dataset.k = c.k;
    return li;
  }));
}

function wendeMixAn() {
  for (const li of $('kanaele').children) {
    const k = Number(li.dataset.k);
    li.classList.toggle('still', istStill(k));
    gedrueckt(li.querySelector('.stumm'), akt.stumm.includes(k));
    gedrueckt(li.querySelector('.solo'), akt.solo.includes(k));
  }
  player.setzeMix(midi.kanaele.map((c) => ({ k: c.k, stumm: istStill(c.k), laut: (akt.laut[c.k] ?? 100) / 100 })));
}

let fassungUhr;
function neueFassung() {
  clearTimeout(fassungUhr);
  const t = akt;
  fassungUhr = setTimeout(() => {
    if (t === akt && midi && !alsMp3()) player.ersetzeMidi(baueGM(midi, { transpose: t.tonart, klang: t.klang }), t.tonart).catch(fehler);
  }, 200);
}

// --- Bedienung ---------------------------------------------------------------------------------------

function ansicht(name) {
  document.body.dataset.ansicht = name;
  const gezeigt = name === 'titel' && matchMedia('(min-width: 760px)').matches ? 'text' : name;
  for (const b of $('reiter').children) b.setAttribute('aria-current', String(b.dataset.zu === gezeigt));
}
for (const b of $('reiter').children) b.onclick = () => ansicht(b.dataset.zu);
ansicht('titel');

$('b-dateien').onclick = () => $('dateien').click();
$('dateien').onchange = async (e) => { const f = [...e.target.files]; e.target.value = ''; await nimmAuf(f); };
$('b-ordnen').onclick = () => { gedrueckt($('b-ordnen'), $('b-ordnen').getAttribute('aria-pressed') !== 'true'); zeigeListe(); };

$('b-play').onclick = playPause;
$('b-stopp').onclick = () => { if (folgt()) return; player.stopp(); gibBildschirmFrei(); zeigePlay(); zeigeZeit(); };
$('b-vor').onclick = () => wechsle(1);
// Wie am CD-Spieler: erst an den Titelanfang (angehalten), erst von dort zum vorigen Titel
$('b-zurueck').onclick = () => {
  if (folgt()) return;
  if (akt && (player.spielt || player.zeit() > 1)) {
    player.stopp(); gibBildschirmFrei(); zeigePlay(); zeigeZeit(); zeigeKnoepfe();
  } else wechsle(-1);
};

$('pos').oninput = () => { zieht = true; zeigeZeit(); };
$('pos').onchange = () => { zieht = false; springeZu(Number($('pos').value)); };
player.audio.addEventListener('loadedmetadata', () => { zeigeZeit(); if (akt) zeigeSchleife(); });
player.audio.addEventListener('error', () => { if (player.art === 'audio') melde('Diese Audiodatei kann der Browser nicht abspielen.'); });

$('laut').oninput = () => { player.setzeLautstaerke((Number($('laut').value) / 100) ** 2); localStorage.laut = $('laut').value; };
$('programm').onchange = () => {
  programm = $('programm').value;
  localStorage.programm = programm;
  stelle = -1;
  zeigeListe();
  $('liste').querySelector('[aria-current=true]')?.scrollIntoView({ block: 'nearest' });
};
$('weiter').onchange = () => { localStorage.weiter = $('weiter').checked ? '1' : ''; };
$('laut').value = localStorage.laut ?? 100;
player.setzeLautstaerke((Number($('laut').value) / 100) ** 2);
$('weiter').checked = localStorage.weiter === '1';

$('tempo').oninput = () => { akt.tempo = Number($('tempo').value); player.setzeTempo(akt.tempo / 100); zeigeWerte(); merke(); };
$('tonart').oninput = () => { akt.tonart = Number($('tonart').value); zeigeWerte(); merke(); neueFassung(); zeigeText(); };
$('b-a').onclick = () => { schleife.a = player.zeit(); if (schleife.b <= schleife.a + 0.3) delete schleife.b; zeigeSchleife(); };
$('b-b').onclick = () => {
  const t = player.zeit();
  if (t <= (schleife.a ?? 0) + 0.3) { melde('Das Ende der Schleife muss nach dem Anfang liegen.'); return; }
  schleife.b = t;
  zeigeSchleife();
};
$('b-ab').onclick = () => { schleife = {}; zeigeSchleife(); };
$('b-alle').onclick = () => { akt.stumm = []; akt.solo = []; merke(); wendeMixAn(); };
$('b-rhythmus').onclick = () => {
  akt.stumm = [];
  akt.solo = midi.kanaele.filter((c) => c.drum || progVon(c) >> 3 === 4).map((c) => c.k);
  if (!akt.solo.length) melde('In dieser Datei habe ich weder Bass noch Schlagzeug gefunden.');
  merke();
  wendeMixAn();
};
$('b-reset').onclick = () => {
  Object.assign(akt, grundeinstellung());
  schleife = {};
  player.setzeTempo(1);
  merke();
  zeigeUeben();
  zeigeText();
  if (midi) neueFassung();
};

$('b-text').onclick = () => {
  $('dt-feld').value = akt.text;
  const t = akt;
  frage($('d-text'), () => {
    const neu = $('dt-feld').value.trim();
    if (t.zeiten && zeilenZahl(neu) !== zeilenZahl(t.text)) { delete t.zeiten; melde('Die Zahl der Zeilen hat sich geändert: die geklopften Zeiten sind gelöscht.'); }
    t.text = neu; merke(t); if (t === akt) zeigeText();
  });
};

document.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || !akt || document.querySelector('dialog[open]')) return;
  // Mitklopfen: J überall, Eingabe auch auf dem Klopfknopf (sonst bedient Eingabe den fokussierten Knopf)
  if (klopfen && (e.code === 'KeyJ' || (e.code === 'Enter' && (!e.target.closest('button') || e.target.id === 'b-tipp')))) {
    e.preventDefault(); tippe(); return;
  }
  if (e.target.closest('input, select, textarea, button')) return;
  if (e.code === 'Space') { e.preventDefault(); playPause(); }
  if (e.code === 'ArrowLeft') springeZu(player.zeit() - 5);
  if (e.code === 'ArrowRight') springeZu(player.zeit() + 5);
});

let ziehTiefe = 0;
const mitDateien = (e) => e.dataTransfer?.types.includes('Files');
addEventListener('dragenter', (e) => { if (mitDateien(e)) { ziehTiefe++; document.body.classList.add('zieht'); } });
addEventListener('dragleave', (e) => { if (mitDateien(e) && --ziehTiefe <= 0) { ziehTiefe = 0; document.body.classList.remove('zieht'); } });
addEventListener('dragover', (e) => { if (mitDateien(e)) e.preventDefault(); });
addEventListener('drop', (e) => {
  if (!mitDateien(e)) return;
  e.preventDefault();
  ziehTiefe = 0;
  document.body.classList.remove('zieht');
  nimmAuf([...e.dataTransfer.files]);
});

// --- Band-Modus: ein Gerät spielt, bis zu drei lesen mit (Verbindung in js/band.js) ----------------------

let band = null; // Master oder Mitleser
const folgt = () => band instanceof Mitleser;
const LESEN = 'Dieses Gerät liest mit: Titel und Stelle kommen vom spielenden Gerät.';

// Master: Zustand an die Mitleser, sobald sich etwas ändert (Titel, Start, Sprung, Tempo, Tonart), sonst jede Sekunde
let gesendet = null;
function bandTakt() {
  if (!(band instanceof Master) || !band.anzahl || !akt) return;
  const seit = performance.now() / 1000, pos = player.zeit(), g = gesendet;
  const z = { typ: 'zustand', datei: akt.datei, name: akt.name, tonart: tonart(), tempo: player.tempo, dauer: player.dauer, spielt: player.spielt, pos, seit };
  const erwartet = g && (g.spielt ? g.pos + (seit - g.seit) * g.tempo : g.pos);
  const anders = !g || g.datei !== z.datei || g.tonart !== z.tonart || g.tempo !== z.tempo || g.spielt !== z.spielt
    || g.dauer !== z.dauer || Math.abs(pos - erwartet) > 0.15;
  if (anders || seit - g.seit > 1) { band.sende(z); gesendet = z; }
}

// Mitleser: immer nur den neuesten Zustand anwenden, einen nach dem anderen
let neuester = null, wendetAn = false, fehltGemeldet = null;
async function folge(z) {
  neuester = z;
  if (wendetAn) return;
  wendetAn = true;
  try {
    while (neuester) { const m = neuester; neuester = null; await wendeZustandAn(m); }
  } catch (e) { fehler(e); } finally { wendetAn = false; }
}

async function wendeZustandAn(z) {
  const b = band;
  if (!(b instanceof Mitleser)) return;
  if (z.datei !== akt?.datei) {
    const t = titel.find((x) => x.datei === z.datei) ?? titel.find((x) => schluessel(x.datei) === schluessel(z.datei));
    if (!t) {
      player.fern = { pos: 0, seit: 0, tempo: 1, spielt: false, jetzt: () => 0 };
      $('t-name').textContent = `„${z.name}“ fehlt auf diesem Gerät`;
      if (fehltGemeldet !== z.datei) melde(`„${z.name}“ fehlt auf diesem Gerät. Bitte die Titel laden (Knopf oben links).`);
      fehltGemeldet = z.datei;
      zeigeZeit();
      return;
    }
    await waehle(t);
  }
  fehltGemeldet = null;
  if (akt.tonart !== z.tonart) { akt.tonart = z.tonart; zeigeText(); } // nur angezeigt, nicht gespeichert
  if (z.dauer) player.dauer = z.dauer;
  player.fern = { pos: z.pos, seit: z.seit, tempo: z.tempo, spielt: z.spielt, jetzt: () => b.jetzt() };
  zeigePlay();
  zeigeZeit();
}

function zeigeBand() {
  const b = $('b-band'), leitet = band instanceof Master;
  document.body.classList.toggle('folgt', folgt());
  b.textContent = !band ? 'Band' : leitet ? `Band: spielt (${band.anzahl} lesen mit)` : band.verbunden ? 'Band: liest mit' : 'Band: getrennt …';
  gedrueckt(b, !!band);
  $('db-start').hidden = !!band;
  $('db-leitet').hidden = !leitet;
  $('db-liest').hidden = !folgt();
  $('db-beenden').hidden = !band;
  if (leitet) {
    $('db-raum').textContent = band.online ? band.raum : '';
    $('db-raum').hidden = !band.online;
    $('db-online').textContent = band.online === false
      ? 'Kein Internet: die anderen Geräte mit „Gerät per QR-Code verbinden“ dazuholen.'
      : band.online ? 'Code für die anderen Geräte (dort unter „Band“ eingeben):' : 'Server wird gesucht …';
    $('db-anzahl').textContent = `${band.anzahl} von ${MAX_MITLESER} Geräten lesen mit.`;
  }
  // Mitleser auf dem Handy sieht meist nur den Text: Abbruch auch in der Wiedergabezeile melden
  $('t-status').textContent = folgt() && !band.verbunden ? 'Verbindung zum spielenden Gerät unterbrochen …' : '';
  if (folgt()) {
    $('db-liest-text').textContent = band.verbunden
      ? 'Verbunden. Text, Akkorde und Liedteile folgen dem spielenden Gerät, ohne Ton.'
      : `Verbindung unterbrochen. ${band.raum ? 'Sie wird von selbst neu aufgebaut.' : 'Bitte „Band-Modus beenden“ und neu verbinden.'}`;
  }
  zeigeKnoepfe();
}

function starteMaster() {
  band = new Master({ raum: localStorage.bandRaum, beiAenderung(neu) { if (neu) gesendet = null; zeigeBand(); } });
  localStorage.bandRaum = band.raum;
  localStorage.band = 'master'; // nach Neuladen von selbst wieder
  gesendet = null;
  haltBildschirmWach();
  zeigeBand();
}

function starteMitleser() {
  player.stopp();
  const m = band = new Mitleser({
    beiZustand: folge,
    beiStatus(s) {
      if (band !== m) return;
      if (s === 'getrennt') { player.fern = player.fern && { ...player.fern, spielt: false, pos: player.zeit() }; zeigePlay(); }
      zeigeBand();
    },
  });
  player.fern = { pos: 0, seit: 0, tempo: 1, spielt: false, jetzt: () => 0 };
  haltBildschirmWach();
  ansicht('text');
  zeigeBand();
  if (akt) zeigeText(); // Akkorde in der Tonart des Titels, auch wenn hier die Aufnahme gewählt war
  return m;
}

async function beendeBand() {
  const war = band;
  band = null;
  delete localStorage.band;
  war?.beende();
  stoppeScan();
  if (war instanceof Mitleser) {
    player.fern = null;
    player.pos = 0;
    titel = await store.alleTitel(); // Tonart des Masters war nur geliehen
    const t = titel.find((x) => x.datei === akt?.datei) ?? titel[0];
    akt = null;
    if (t) await waehle(t);
    zeigeListe();
  }
  if (!player.spielt) { sperre?.release(); sperre = null; }
  zeigeBand();
}

// QR-Codes zeigen und scannen (Bibliotheken erst bei Bedarf laden)
async function zeigeQr(schritt, inhalt, weiterText, weiter) {
  const { qrcode } = await import('../vendor/qrcode.js');
  const q = qrcode(0, 'L');
  q.addData(inhalt, 'Byte');
  q.make();
  stoppeScan();
  $('db-qr').hidden = false;
  $('db-qr-schritt').textContent = schritt;
  $('db-qr-bild').innerHTML = q.createSvgTag({ cellSize: 4, margin: 4, scalable: true });
  $('db-qr-bild').firstElementChild.setAttribute('role', 'img');
  $('db-qr-bild').firstElementChild.setAttribute('aria-label', 'QR-Code');
  $('db-qr-bild').hidden = false;
  $('db-qr-weiter').hidden = !weiter;
  $('db-qr-weiter').textContent = weiterText ?? '';
  $('db-qr-weiter').onclick = weiter && (() => weiter().catch(fehler));
}

let stoppeScan = () => {};
async function scanne(schritt) {
  const { jsQR } = await import('../vendor/jsqr.js');
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('Dieses Gerät kann hier keine Kamera benutzen.');
  stoppeScan();
  $('db-qr').hidden = false;
  $('db-qr-schritt').textContent = schritt;
  $('db-qr-bild').hidden = true;
  $('db-qr-weiter').hidden = true;
  let strom;
  try { strom = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false }); }
  catch { throw new Error('Die Kamera ist nicht freigegeben. Bitte in den Einstellungen des Browsers erlauben.'); }
  const v = $('db-kamera');
  v.srcObject = strom;
  v.hidden = false;
  await v.play().catch(() => {});
  const c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true });
  return new Promise((ok, nein) => {
    let aus = false;
    stoppeScan = (grund) => {
      if (aus) return;
      aus = true;
      strom.getTracks().forEach((t) => t.stop());
      v.srcObject = null;
      v.hidden = true;
      stoppeScan = () => {};
      if (grund) nein(grund);
    };
    const runde = () => {
      if (aus) return;
      if (v.videoWidth) {
        const f = Math.min(1, 800 / v.videoWidth);
        c.width = Math.round(v.videoWidth * f);
        c.height = Math.round(v.videoHeight * f);
        g.drawImage(v, 0, 0, c.width, c.height);
        const bild = g.getImageData(0, 0, c.width, c.height);
        const r = jsQR(bild.data, bild.width, bild.height, { inversionAttempts: 'dontInvert' });
        if (r?.data?.startsWith('MS2')) { stoppeScan(); ok(r.data); return; }
      }
      setTimeout(runde, 150);
    };
    runde();
  });
}

function schliesseQr() {
  stoppeScan();
  $('db-qr').hidden = true;
  $('db-qr-bild').replaceChildren();
}

const abgebrochen = (e) => e?.name === 'AbortError';

$('b-band').onclick = () => { zeigeBand(); $('d-band').showModal(); };
$('d-band').addEventListener('close', () => { stoppeScan(Object.assign(new Error('abgebrochen'), { name: 'AbortError' })); schliesseQr(); });
$('db-schliessen').onclick = () => $('d-band').close();
$('db-beenden').onclick = () => { schliesseQr(); beendeBand().catch(fehler); };
$('db-master').onclick = () => { starteMaster(); };

$('db-code').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('db-folgen').click(); } });
$('db-folgen').onclick = async () => {
  const code = $('db-code').value.trim();
  if (!/^\d{4}$/.test(code)) { melde('Bitte den vierstelligen Code vom spielenden Gerät eingeben.'); $('db-code').focus(); return; }
  const m = starteMitleser();
  $('db-liest-text').textContent = 'Verbinde …';
  try {
    await m.verbindeMitRaum(code);
    localStorage.band = `mitlesen:${code}`;
    if (band === m) $('d-band').close();
  } catch (e) {
    if (band === m) await beendeBand();
    fehler(e, e.message === 'Failed to fetch' ? 'Der Server ist nicht erreichbar. Ohne Internet bitte per QR-Code verbinden.' : undefined);
  }
};

$('db-qr-master').onclick = async () => {
  if (!(band instanceof Master)) return;
  try {
    const angebot = await band.qrAngebot();
    await zeigeQr('1. Auf dem anderen Gerät unter „Band“ „Ohne Internet: QR-Code scannen“ wählen und diesen Code scannen.', angebot,
      'Weiter: Antwort scannen', async () => {
        try {
          const antwort = await scanne('2. Jetzt den QR-Code scannen, den das andere Gerät zeigt.');
          await band.qrAntwort(antwort);
          schliesseQr();
          melde('Verbindung wird aufgebaut …');
        } catch (e) { if (!abgebrochen(e)) throw e; }
      });
  } catch (e) { fehler(e); }
};

$('db-qr-folgen').onclick = async () => {
  const m = starteMitleser();
  try {
    const angebot = await scanne('Den QR-Code auf dem spielenden Gerät scannen (dort unter „Band“: „Gerät per QR-Code verbinden“).');
    const antwort = await m.qrAntwort(angebot);
    await zeigeQr('Jetzt auf dem spielenden Gerät „Weiter: Antwort scannen“ tippen und diesen Code scannen.', antwort);
    await m.offen(180000);
    schliesseQr();
    if (band === m) $('d-band').close();
  } catch (e) {
    if (band === m) await beendeBand();
    if (!abgebrochen(e)) fehler(e);
  }
};

// --- Klangausgabe: eingebaute Klänge oder MIDI-Gerät (z. B. EVS per USB) -------------------------------------

let midiGeraete = null;
// Geräte melden mehrere Anschlüsse oft unter gleichem Namen (EVS: zweimal „Ketron Evs“): gemerkt wird „Name#Nummer“
function ausgaenge() {
  const zahl = {}, alle = midiGeraete ? [...midiGeraete.outputs.values()] : [];
  return alle.map((o) => {
    const nr = (zahl[o.name] = (zahl[o.name] ?? 0) + 1);
    const doppelt = alle.filter((x) => x.name === o.name).length > 1;
    const herst = o.manufacturer && !o.name.toLowerCase().includes(o.manufacturer.toLowerCase()) ? `, ${o.manufacturer}` : '';
    return { o, schluessel: `${o.name}#${nr}`, text: o.name + (doppelt ? ` – Anschluss ${nr}` : '') + herst };
  });
}
const gemerkt = () => localStorage.ausgang && (localStorage.ausgang.includes('#') ? localStorage.ausgang : `${localStorage.ausgang}#1`);
const gemerkterName = () => gemerkt()?.replace(/#(\d+)$/, (_, n) => n === '1' ? '' : ` – Anschluss ${n}`);

function zeigeAusgabe() {
  const wahlAn = player.mout ? gemerkt() : null;
  const liste = ausgaenge();
  const gewaehlt = liste.find((a) => a.schluessel === wahlAn);
  $('b-ausgabe').textContent = wahlAn ? `Klang: ${gewaehlt?.text ?? gemerkterName()}` : 'Klang: eingebaut';
  gedrueckt($('b-ausgabe'), !!wahlAn);
  const wahl = (wert, text, an) => el('label', { className: 'wahl' },
    el('input', { type: 'radio', name: 'ausgabe', value: wert, checked: an, onchange: () => waehleAusgabe(wert) }), ` ${text}`);
  $('da-liste').replaceChildren(wahl('', 'Eingebaute Klänge (General MIDI, auf diesem Gerät)', !wahlAn),
    ...liste.map((a) => wahl(a.schluessel, `MIDI: ${a.text}`, a.schluessel === wahlAn)));
  $('da-hinweis').textContent = !midiMoeglich()
    ? 'Dieser Browser kann kein MIDI senden (iPhone und iPad können das nicht). Für ein MIDI-Gerät bitte Chrome auf Laptop oder Android nutzen.'
    : !midiGeraete ? 'Gerät per USB anschließen, dann „MIDI-Geräte suchen“.'
      : liste.length ? 'Über das MIDI-Gerät spielt die Originaldatei mit dessen eigenen Klängen (EVS-Dateien also mit den EVS-Klängen). Tempo, Tonhöhe, Stumm/Solo und Lautstärke wirken mit. EVS: am einfachsten per USB-C-Kabel an „USB TO HOST“. An der DIN-Buchse MIDI IN muss im EVS-Editor unter Preferences „5-pin MIDI: GM“ stehen. Empfangskanäle dort auf „All“.'
        : 'Kein MIDI-Gerät gefunden. Ist es per USB angeschlossen und eingeschaltet?';
  $('da-suchen').hidden = $('da-monitor').hidden = !midiMoeglich();
  if (midi) zeigeKanaele(), wendeMixAn();
}

async function sucheMidi() {
  midiGeraete = await midiZugriff();
  midiGeraete.onstatechange = (e) => {
    if (e.port.type === 'output' && e.port.state === 'disconnected' && player.mout && player.mout.aus.id === e.port.id) {
      melde(`MIDI-Gerät „${e.port.name}“ getrennt. Es spielen wieder die eingebauten Klänge.`);
      player.setzeAusgang(null);
      zeigePlay();
    }
    zeigeAusgabe();
  };
}

function waehleAusgabe(schluessel) {
  const aus = schluessel ? ausgaenge().find((a) => a.schluessel === schluessel)?.o : null;
  if (schluessel && !aus) { melde('MIDI-Gerät nicht gefunden.'); return; }
  player.setzeAusgang(aus);
  if (schluessel) localStorage.ausgang = schluessel; else delete localStorage.ausgang;
  zeigePlay();
  zeigeAusgabe();
}

$('b-ausgabe').onclick = () => { zeigeAusgabe(); $('d-ausgabe').showModal(); };
$('da-schliessen').onclick = () => $('d-ausgabe').close();
$('da-suchen').onclick = async () => {
  try { await sucheMidi(); } catch (e) { fehler(e, e.name === 'SecurityError' || e.name === 'NotAllowedError' ? 'MIDI ist für diese Seite nicht erlaubt. Bitte in den Einstellungen des Browsers freigeben.' : undefined); }
  zeigeAusgabe();
};
// MIDI-Monitor: zeigt eingehende Meldungen (Fußschalter einrichten), der Player reagiert noch nicht darauf
let monitor = null;
const MONITOR_ZEILEN = 200;
$('da-monitor').onclick = async () => {
  try { if (!midiGeraete) await sucheMidi(); } catch (e) { fehler(e, e.name === 'SecurityError' || e.name === 'NotAllowedError' ? 'MIDI ist für diese Seite nicht erlaubt. Bitte in den Einstellungen des Browsers freigeben.' : undefined); return; }
  zeigeAusgabe();
  $('dm-liste').replaceChildren();
  monitor?.stopp();
  const mon = monitor = new MidiMonitor(midiGeraete, {
    geraete: (namen) => { $('dm-geraete').textContent = namen.length ? `Eingänge: ${namen.join(', ')}` : 'Kein MIDI-Eingang gefunden. Ist das Gerät angeschlossen bzw. gekoppelt?'; },
    zeile: ({ zeit, abstand, geraet, text, roh }) => {
      const ms = abstand === null ? '' : abstand < 1000 ? `${Math.round(abstand)} ms` : `${(abstand / 1000).toFixed(1)} s`;
      const z = el('tr', { className: abstand === null || abstand > 500 ? 'neu' : abstand < 100 ? 'kurz' : '' },
        el('td', {}, `${zeit.toFixed(2)} s`), el('td', {}, ms), el('td', {}, mon.hoert.size > 1 ? `${geraet}: ${text}` : text), el('td', {}, roh));
      const liste = $('dm-liste'), rahmen = $('dm-rahmen');
      const unten = rahmen.scrollTop + rahmen.clientHeight >= rahmen.scrollHeight - 4;
      liste.append(z);
      while (liste.children.length > MONITOR_ZEILEN) liste.firstChild.remove();
      if (unten) rahmen.scrollTop = rahmen.scrollHeight;
    },
  });
  monitor.start();
  $('d-monitor').showModal();
};
$('dm-leeren').onclick = () => { $('dm-liste').replaceChildren(); if (monitor) monitor.letzte = null; };
const monitorAus = () => { monitor?.stopp(); monitor = null; };
$('dm-schliessen').onclick = () => { monitorAus(); $('d-monitor').close(); };
$('d-monitor').addEventListener('close', () => { if (!$('d-monitor').open) monitorAus(); }); // auch Esc

// gewähltes Gerät beim Start wieder nehmen (ohne Nachfrage, wenn der Browser MIDI schon erlaubt hat)
if (localStorage.ausgang && midiMoeglich()) {
  (async () => {
    try {
      await sucheMidi();
      const aus = ausgaenge().find((a) => a.schluessel === gemerkt())?.o;
      if (aus) player.setzeAusgang(aus);
      else melde(`MIDI-Gerät „${gemerkterName()}“ ist nicht angeschlossen. Es spielen die eingebauten Klänge.`);
    } catch { /* nicht erlaubt: eingebaute Klänge */ }
    zeigeAusgabe();
  })();
}

// --- Probentitel vom Server (Ordner mappe/ neben der App, siehe deploy.sh) ----------------------

async function pruefeMappe() {
  try {
    const r = await fetch('mappe/mappe.json', { cache: 'no-cache' });
    if (!r.ok) return;
    const mappe = await r.json();
    if (!mappe.dateien?.length) return;
    const b = $('b-mappe');
    const anzahl = mappe.dateien.filter((d) => !TEXT_ENDUNG.test(d)).length;
    b.textContent = `${mappe.name ?? 'Probentitel'} laden (${anzahl})`;
    b.hidden = false;
    if (mappe.textheft) {
      $('b-textheft').href = `mappe/${mappe.textheft.split('?').map((x, i) => (i ? x : encodeURIComponent(x))).join('?')}`;
      $('b-textheft').hidden = false;
    }
    programme = mappe.programme ?? [];
    localStorage.programme = JSON.stringify(programme);
    zeigeListe();
    // Schon geladene Titel: MP3-Wahl ohne erneutes Laden der Mappe auf den neuesten Stand bringen
    await titelGeladen;
    const anders = verknuepfeAufnahmen(mappe);
    if (anders.length) {
      await store.speichere(...anders).catch(console.warn);
      zeigeListe();
      if (anders.includes(akt) && akt.quelle === 'mp3' && !player.spielt) await waehle(akt).catch(fehler);
    }
    // Wer die Probentitel hat, wählt seltener selbst Dateien: dann tritt dieser Knopf zurück
    $('b-dateien').classList.toggle('haupt', false);
    b.onclick = async () => {
      b.disabled = true;
      const alt = b.textContent;
      b.textContent = 'Wird geladen …';
      try {
        const dateien = await Promise.all(mappe.dateien.map(async (d) => {
          const a = await fetch(`mappe/${encodeURIComponent(d)}`, { cache: 'no-cache' });
          if (!a.ok) throw new Error(`${d} konnte nicht geladen werden.`);
          return new File([await a.blob()], d);
        }));
        await nimmAuf(dateien, mappe);
      } catch (e) { fehler(e); }
      b.textContent = alt;
      b.disabled = false;
    };
  } catch { /* keine Mappe: nur eigene Dateien */ }
}

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(console.warn);

let titelDa;
const titelGeladen = new Promise((ok) => { titelDa = ok; });
pruefeMappe();
try {
  titel = await store.alleTitel();
  titelDa();
  zeigeListe();
  if (titel.length) await waehle(titel[0]);
} catch (e) { fehler(e, 'Die gespeicherten Titel konnten nicht geladen werden.'); }
titelDa(); // auch nach einem Fehler: die Mappe bleibt ladbar

// Band-Modus nach Neuladen fortsetzen (Mitleser nur mit Raumcode; per QR muss neu verbunden werden)
if (localStorage.band === 'master') starteMaster();
else if (localStorage.band?.startsWith('mitlesen:')) {
  const m = starteMitleser();
  m.raum = localStorage.band.slice(9);
  m.getrennt(); // baut die Verbindung im Hintergrund auf und versucht es weiter
}
