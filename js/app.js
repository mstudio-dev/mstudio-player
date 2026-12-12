import { leseMidi, baueGM, GM, GM_GRUPPEN } from './midi.js';
import { Player } from './player.js';
import * as store from './store.js';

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

const player = new Player({
  beiEnde() {
    zeigePlay();
    zeigeZeit();
    const i = titel.indexOf(akt);
    if ($('weiter').checked && i < titel.length - 1) wechsle(1, true);
    else gibBildschirmFrei();
  },
  beiStatus(text) { $('t-status').textContent = text; },
});

// --- Meldungen und Speichern ---------------------------------------------------

let meldeUhr;
function melde(text) {
  $('meldung').textContent = text;
  clearTimeout(meldeUhr);
  meldeUhr = setTimeout(() => { $('meldung').textContent = ''; }, 6000);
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
  const textDateien = dateien.filter((f) => /\.txt$/i.test(f.name));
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
    const text = (await f.text()).replace(/\r\n?/g, '\n').trim();
    for (const t of passend) { t.text = text; await store.speichere(t); }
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

/** Titel aus der Mappe: schöne Namen (sofern nicht selbst umbenannt) und Reihenfolge der Setlist, eigene Titel dahinter */
async function ordneNachMappe(mappe) {
  const reihe = mappe.dateien.filter((d) => !/\.txt$/i.test(d));
  for (const t of titel) {
    const name = mappe.namen?.[t.datei];
    if (name && reihe.includes(t.datei) && t.name === standardName(t.datei)) t.name = name;
  }
  const platz = (t) => { const i = reihe.indexOf(t.datei); return i < 0 ? reihe.length + t.platz : i; };
  titel.sort((a, b) => platz(a) - platz(b));
  for (const [i, t] of titel.entries()) { t.platz = i; await store.speichere(t); }
}

const grundeinstellung = () => ({ tempo: 100, tonart: 0, stumm: [], solo: [], laut: {}, klang: {} });

// --- Titelliste --------------------------------------------------------------------

function zeigeListe() {
  const ordnen = $('b-ordnen').getAttribute('aria-pressed') === 'true' && titel.length > 0;
  gedrueckt($('b-ordnen'), ordnen);
  $('b-ordnen').textContent = ordnen ? 'Fertig' : 'Liste bearbeiten';
  $('b-ordnen').hidden = !titel.length;
  $('leer').hidden = titel.length > 0;
  $('liste').replaceChildren(...titel.map((t, i) => {
    const b = el('button', { type: 'button', className: 'titel', onclick: () => waehle(t).then(() => player.play()).then(nachStart).catch(fehler) },
      el('span', { textContent: t.name }), el('small', { textContent: t.art === 'midi' ? `MIDI ${t.herkunft ?? ''}`.trim() : 'Audio',
        title: { GM: 'reines General MIDI', GS: 'Roland GS: passt am besten zu den eingebauten Klängen', Yamaha: 'Yamaha: Klänge werden auf GM umgesetzt', EVS: 'EVS-Mischung: Klänge werden auf GM umgesetzt' }[t.herkunft] ?? '' }));
    b.setAttribute('aria-current', String(t === akt));
    const li = el('li', {}, b);
    if (ordnen) {
      const knopf = (text, fn, aus = false) => el('button', { type: 'button', textContent: text, 'aria-label': `${t.name}: ${text}`, disabled: aus, onclick: fn });
      li.append(el('div', { className: 'knoepfe werkzeug' },
        knopf('Nach oben', () => tausche(i, i - 1, 'Nach oben'), i === 0),
        knopf('Nach unten', () => tausche(i, i + 1, 'Nach unten'), i === titel.length - 1),
        knopf('Umbenennen', () => benenneUm(t)),
        knopf('Entfernen', () => entferne(t))));
    }
    return li;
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
  if (nr !== wahlNr) return new Promise(() => {}); // inzwischen wurde etwas anderes gewählt
  midi = t.art === 'midi' ? leseMidi(daten) : null;
  if (midi && t.herkunft !== midi.herkunft) { t.herkunft = midi.herkunft; merke(t); }
  akt = t;
  schleife = {};
  player.tempo = t.tempo / 100;
  if (midi) {
    const gm = baueGM(midi, { transpose: t.tonart, klang: t.klang });
    player.lade('midi', { daten: gm, dauer: leseMidi(gm).dauer });
  }
  else player.lade('audio', { blob: new Blob([daten], { type: t.typ || 'audio/mpeg' }) });
  $('t-name').textContent = t.name;
  zeigeListe();
  zeigeText();
  zeigeUeben();
  zeigeZeit();
}

async function wechsle(schritt, spielen = player.spielt) {
  const t = titel[titel.indexOf(akt) + schritt];
  if (!t) return;
  try {
    await waehle(t);
    if (spielen) { await player.play(); nachStart(); }
  } catch (e) { fehler(e); }
}

// --- Wiedergabe ------------------------------------------------------------------------

async function playPause() {
  if (!akt) return;
  if (player.spielt) { player.pause(); gibBildschirmFrei(); zeigePlay(); return; }
  try { await player.play(); nachStart(); } catch (e) {
    if (e.name !== 'AbortError') fehler(e, e.name === 'NotSupportedError' ? 'Dieses Audioformat kann der Browser nicht abspielen.' : undefined);
  }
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
  const i = titel.indexOf(akt);
  for (const id of ['b-play', 'b-stopp', 'pos', 'b-text', 'b-reset']) $(id).disabled = !akt;
  $('b-zurueck').disabled = i <= 0;
  $('b-vor').disabled = i < 0 || i >= titel.length - 1;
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
  if (midi) zeigeSilben(t);
}

setInterval(() => {
  if (!player.spielt) return;
  if (schleife.b && !zieht && player.zeit() >= schleife.b) player.springe(schleife.a ?? 0);
  zeigeZeit();
}, 40);

let sperre;
async function haltBildschirmWach() {
  try { sperre ??= await navigator.wakeLock?.request('screen'); sperre?.addEventListener('release', () => { sperre = null; }, { once: true }); } catch { /* nicht möglich: egal */ }
}
function gibBildschirmFrei() { sperre?.release(); sperre = null; }
document.addEventListener('visibilitychange', () => { if (!document.hidden && player.spielt) haltBildschirmWach(); });

// --- Liedtext ------------------------------------------------------------------------------

function zeigeText() {
  textZeile = -1;
  const ziel = $('text');
  ziel.scrollTop = 0;
  const marken = midi?.marken ?? [];
  $('marken').hidden = !marken.length;
  $('marken').replaceChildren(...marken.map((m) => el('button', { type: 'button', textContent: m.name, onclick: () => springeZu(m.t) })));
  if (akt.text) ziel.replaceChildren(el('div', { className: 'eigen', textContent: akt.text }));
  else if (midi?.zeilen.length) {
    ziel.replaceChildren(...midi.zeilen.map((z) => el('button', { type: 'button', className: 'zeile', onclick: () => springeZu(z.t) },
      ...z.teile.map((p) => el('span', { textContent: p.text })))));
  } else {
    ziel.replaceChildren(el('p', { className: 'hinweis', textContent: midi
      ? 'In dieser MIDI-Datei steckt kein Text. Über „Text bearbeiten“ kannst du einen eintragen.'
      : 'Über „Text bearbeiten“ kannst du einen Text oder Spickzettel eintragen.' }));
  }
}

function springeZu(t) { player.springe(t); zeigeZeit(); }

const letzter = (liste, t) => { let i = -1; while (i + 1 < liste.length && liste[i + 1].t <= t + 0.05) i++; return i; };

function zeigeSilben(t) {
  if (midi.marken.length) {
    const m = letzter(midi.marken, t);
    [...$('marken').children].forEach((b, i) => b.classList.toggle('jetzt', i === m));
  }
  if (akt.text || !midi.zeilen.length) return;
  const i = letzter(midi.zeilen, t);
  const knoten = $('text').children;
  if (i !== textZeile) {
    knoten[textZeile]?.classList.remove('jetzt');
    textZeile = i;
    const n = knoten[i];
    if (n) {
      n.classList.add('jetzt');
      const ruhig = matchMedia('(prefers-reduced-motion: reduce)').matches;
      $('text').scrollTo({ top: n.offsetTop - $('text').clientHeight * 0.3, behavior: ruhig ? 'auto' : 'smooth' });
    }
  }
  if (i >= 0) midi.zeilen[i].teile.forEach((p, n) => knoten[i].children[n].classList.toggle('gesungen', p.t <= t + 0.05));
}

// --- Üben: Tempo, Tonhöhe, Schleife, Instrumente ------------------------------------------------

function zeigeUeben() {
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
    const regler = el('input', { type: 'range', min: 0, max: 150, 'aria-label': `Lautstärke von ${was}`, oninput: () => {
      akt.laut[c.k] = Number(regler.value);
      merke();
      wendeMixAn();
    } });
    regler.value = akt.laut[c.k] ?? 100;
    const li = el('li', {}, el('div', { className: 'klang' }, el('small', { textContent: `K ${c.k + 1}`, title: `MIDI-Kanal ${c.k + 1}` }), klang),
      schalter('Stumm', 'stumm'), schalter('Solo', 'solo'), regler);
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
    if (t === akt && midi) player.ersetzeMidi(baueGM(midi, { transpose: t.tonart, klang: t.klang })).catch(fehler);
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
$('b-stopp').onclick = () => { player.stopp(); gibBildschirmFrei(); zeigePlay(); zeigeZeit(); };
$('b-vor').onclick = () => wechsle(1);
$('b-zurueck').onclick = () => wechsle(-1);

$('pos').oninput = () => { zieht = true; zeigeZeit(); };
$('pos').onchange = () => { zieht = false; springeZu(Number($('pos').value)); };
player.audio.addEventListener('loadedmetadata', () => { zeigeZeit(); if (akt) zeigeSchleife(); });
player.audio.addEventListener('error', () => { if (akt?.art === 'audio') melde('Diese Audiodatei kann der Browser nicht abspielen.'); });

$('laut').oninput = () => { player.setzeLautstaerke((Number($('laut').value) / 100) ** 2); localStorage.laut = $('laut').value; };
$('weiter').onchange = () => { localStorage.weiter = $('weiter').checked ? '1' : ''; };
$('laut').value = localStorage.laut ?? 100;
player.setzeLautstaerke((Number($('laut').value) / 100) ** 2);
$('weiter').checked = localStorage.weiter === '1';

$('tempo').oninput = () => { akt.tempo = Number($('tempo').value); player.setzeTempo(akt.tempo / 100); zeigeWerte(); merke(); };
$('tonart').oninput = () => { akt.tonart = Number($('tonart').value); zeigeWerte(); merke(); neueFassung(); };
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
  if (midi) neueFassung();
};

$('b-text').onclick = () => {
  $('dt-feld').value = akt.text;
  const t = akt;
  frage($('d-text'), () => { t.text = $('dt-feld').value.trim(); merke(t); if (t === akt) zeigeText(); });
};

document.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || !akt || document.querySelector('dialog[open]')) return;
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

// --- Probentitel vom Server (Ordner mappe/ neben der App, siehe deploy.sh) ----------------------

async function pruefeMappe() {
  try {
    const r = await fetch('mappe/mappe.json', { cache: 'no-cache' });
    if (!r.ok) return;
    const mappe = await r.json();
    if (!mappe.dateien?.length) return;
    const b = $('b-mappe');
    const anzahl = mappe.dateien.filter((d) => !/\.txt$/i.test(d)).length;
    b.textContent = `${mappe.name ?? 'Probentitel'} laden (${anzahl})`;
    b.hidden = false;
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

pruefeMappe();
try {
  titel = await store.alleTitel();
  zeigeListe();
  if (titel.length) await waehle(titel[0]);
} catch (e) { fehler(e, 'Die gespeicherten Titel konnten nicht geladen werden.'); }
