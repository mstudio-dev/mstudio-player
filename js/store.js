// Titel und Dateien im Browser speichern (IndexedDB). Nichts verlässt das Gerät.
let db;

function oeffne() {
  db ??= new Promise((ok, fehler) => {
    const r = indexedDB.open('allround-abspieler', 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore('titel', { keyPath: 'id' });
      r.result.createObjectStore('dateien');
    };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => fehler(r.error);
  });
  return db;
}

async function tx(modus, fn) {
  const d = await oeffne();
  return new Promise((ok, fehler) => {
    const t = d.transaction(['titel', 'dateien'], modus);
    const r = fn(t.objectStore('titel'), t.objectStore('dateien'));
    t.oncomplete = () => ok(r?.result);
    t.onerror = t.onabort = () => fehler(t.error);
  });
}

export const alleTitel = async () => (await tx('readonly', (t) => t.getAll())).sort((a, b) => a.platz - b.platz);
export const speichere = (...titel) => tx('readwrite', (t) => { titel.forEach((x) => t.put(x)); });
export const speichereMitDatei = (titel, daten) => tx('readwrite', (t, d) => { t.put(titel); d.put(daten, titel.id); });
export const ladeDatei = (id) => tx('readonly', (_, d) => d.get(id));
export const loesche = (id) => tx('readwrite', (t, d) => { t.delete(id); d.delete(id); d.delete(`${id}:mp3`); });
// Aufnahme (MP3) zu einem MIDI-Titel, liegt neben der MIDI-Datei
export const ladeMp3 = (id) => ladeDatei(`${id}:mp3`);
export const speichereMp3 = (titel, daten) => tx('readwrite', (t, d) => { t.put(titel); d.put(daten, `${titel.id}:mp3`); });
