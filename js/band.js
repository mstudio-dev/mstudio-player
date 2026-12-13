// Band-Modus: ein Gerät spielt (Master), bis zu drei weitere lesen mit (Text, Akkorde, Liedteile), ohne Ton.
// Die Geräte reden direkt im WLAN miteinander (WebRTC-Datenkanal, keine fremden Server). Zum Finden:
// - mit Internet: Raumcode, die Verbindungsdaten laufen einmal über band.php auf dem eigenen Server
// - ohne Internet: QR-Code-Tausch (Master zeigt, Mitleser scannt und zeigt seine Antwort, Master scannt)

export const MAX_MITLESER = 3;
const KONFIG = { iceServers: [] }; // nur das eigene Netz: kein STUN/TURN-Dienst
/** Netzadressen aus einer Verbindungsbeschreibung, für die Fehlermeldung */
const adressen = (sdp) => [...new Set([...(sdp ?? '').matchAll(/^a=candidate:\S+ \d+ (udp|tcp) \d+ (\S+) \d+ typ (\w+)/gim)]
  .map(([, proto, adr, typ]) => `${adr.endsWith('.local') ? 'Deckname' : adr}${typ === 'host' ? '' : ` (${typ})`}${proto.toLowerCase() === 'tcp' ? ' tcp' : ''}`))].join(', ') || 'keine';
const warte = (ms) => new Promise((ok) => setTimeout(ok, ms));
const zufall = () => Math.random().toString(36).slice(2, 10);

/** Ohne Trickle-ICE: warten, bis alle Netzadressen in der Beschreibung stehen (im WLAN dauert das Millisekunden). */
async function gesammelt(pc) {
  if (pc.iceGatheringState === 'complete') return;
  await new Promise((ok) => {
    const uhr = setTimeout(ok, 2500);
    pc.addEventListener('icegatheringstatechange', () => {
      if (pc.iceGatheringState === 'complete') { clearTimeout(uhr); ok(); }
    });
  });
}

/**
 * Browser verstecken ihre Adresse im WLAN hinter einem Decknamen („…local“), den die Gegenseite per Multicast auflösen
 * muss. Android-Handys verwerfen Multicast im WLAN aber oft (Akku sparen): Dann finden sich die Geräte nicht. Mit
 * Kamera- oder Mikrofon-Freigabe nennen Chrome, Safari und Firefox die echte Adresse; eine Seite reicht. Die Kamera
 * läuft dabei nur, solange die Adressen gesammelt werden, und das Bild wird nicht benutzt.
 */
export async function mitEchterAdresse(fn) {
  let strom = null;
  for (const art of [{ video: true }, { audio: true }]) {
    try { strom = await navigator.mediaDevices?.getUserMedia(art); break; } catch { /* nicht erlaubt oder nicht vorhanden */ }
  }
  try { return await fn(); } finally { strom?.getTracks().forEach((t) => t.stop()); }
}

// --- Briefkasten auf dem Server (band.php) -------------------------------------------------------------------

async function sende(raum, an, nachricht) {
  const r = await fetch(`band.php?raum=${raum}&an=${an}`, { method: 'POST', body: JSON.stringify(nachricht), cache: 'no-store' });
  if (!r.ok) throw new Error('Der Server ist nicht erreichbar.');
}

async function hole(raum, fuer) {
  const r = await fetch(`band.php?raum=${raum}&fuer=${fuer}`, { cache: 'no-store' });
  if (!r.ok) throw new Error('Der Server ist nicht erreichbar.');
  return r.json();
}

// --- QR-Inhalt: nur das Nötigste, damit der Code klein und gut scannbar bleibt ---------------------------------
// (Zugangsdaten, Fingerabdruck des Schlüssels, Netzadressen; die übrige Beschreibung ist beim Datenkanal immer gleich)

const hexZuB64 = (hex) => btoa(String.fromCharCode(...hex.split(':').map((h) => parseInt(h, 16))));
const b64ZuHex = (b) => [...atob(b)].map((c) => c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')).join(':');

function kurz(sdp) {
  const feld = (n) => sdp.match(new RegExp(`^a=${n}:(.*)$`, 'm'))?.[1].trim();
  const fp = feld('fingerprint')?.split(' ');
  if (fp?.[0].toLowerCase() !== 'sha-256') throw new Error('Unerwartete Verbindungsdaten.');
  const k = [...sdp.matchAll(/^a=candidate:\S+ 1 udp \d+ (\S+) (\d+) typ host/gm)].map((m) => [m[1], Number(m[2])]);
  if (!k.length) throw new Error('Dieses Gerät hat keine Netzadresse. Ist es im WLAN?');
  return { u: feld('ice-ufrag'), p: feld('ice-pwd'), f: hexZuB64(fp[1]), s: feld('setup'), m: feld('mid') ?? '0', k };
}

function lang({ u, p, f, s, m, k }) {
  return ['v=0', 'o=- 1 2 IN IP4 127.0.0.1', 's=-', 't=0 0', `a=group:BUNDLE ${m}`,
    'm=application 9 UDP/DTLS/SCTP webrtc-datachannel', 'c=IN IP4 0.0.0.0',
    ...k.map(([adr, port], i) => `a=candidate:${i + 1} 1 udp ${2122260223 - i} ${adr} ${port} typ host generation 0`),
    `a=ice-ufrag:${u}`, `a=ice-pwd:${p}`, `a=fingerprint:sha-256 ${b64ZuHex(f)}`, `a=setup:${s}`, `a=mid:${m}`,
    'a=sctp-port:5000', 'a=max-message-size:262144', ''].join('\r\n');
}

export const packe = (id, sdp) => `MS2${JSON.stringify({ i: id, ...kurz(sdp) })}`;

export function entpacke(text) {
  if (!text?.startsWith('MS2')) throw new Error('Das ist kein Code vom MSTUDiO-Player.');
  const o = JSON.parse(text.slice(3));
  return { id: o.i, sdp: lang(o) };
}

// --- Master -----------------------------------------------------------------------------------------------------

export class Master {
  constructor({ raum, beiAenderung }) {
    this.beiAenderung = beiAenderung; // Zahl der Verbundenen oder Erreichbarkeit hat sich geändert
    this.peers = new Map();           // id -> {pc, dc}
    // gleicher Code nach Neuladen: die Mitleser finden den Master dann von selbst wieder
    this.raum = /^\d{4}$/.test(raum ?? '') ? raum : String(Math.floor(1000 + Math.random() * 9000));
    this.online = null;               // null: noch unbekannt
    this.laeuft = true;
    this.horche();
  }

  get anzahl() { return [...this.peers.values()].filter((p) => p.dc.readyState === 'open').length; }

  async horche() {
    while (this.laeuft) {
      try {
        const post = await hole(this.raum, 'master');
        if (this.online !== true) { this.online = true; this.beiAenderung(); }
        for (const n of post) await this.nachricht(n).catch(console.warn);
      } catch {
        if (this.online !== false) { this.online = false; this.beiAenderung(); }
      }
      await warte(this.online ? 1000 : 4000);
    }
  }

  async nachricht(n) {
    if (n.typ === 'hallo' && /^[a-z0-9]{1,24}$/.test(n.von)) {
      if (this.anzahl >= MAX_MITLESER) { await sende(this.raum, n.von, { typ: 'voll' }); return; }
      await sende(this.raum, n.von, { typ: 'angebot', sdp: await this.angebot(n.von) });
    }
    if (n.typ === 'antwort') await this.peers.get(n.von)?.pc.setRemoteDescription({ type: 'answer', sdp: n.sdp });
  }

  async angebot(id) {
    this.peers.get(id)?.pc.close();
    const pc = new RTCPeerConnection(KONFIG);
    const dc = pc.createDataChannel('band', { ordered: true });
    const peer = { pc, dc };
    this.peers.set(id, peer);
    const weg = () => { if (this.peers.get(id) === peer) { this.peers.delete(id); pc.close(); this.beiAenderung(); } };
    dc.onopen = () => this.beiAenderung(true);
    dc.onclose = weg;
    pc.onconnectionstatechange = () => { if (['failed', 'closed'].includes(pc.connectionState)) weg(); };
    dc.onmessage = (e) => { // Uhrabgleich: der Mitleser fragt, der Master nennt seine Uhrzeit
      const m = JSON.parse(e.data);
      if (m.typ === 'ping' && dc.readyState === 'open') dc.send(JSON.stringify({ typ: 'pong', t1: m.t1, tm: performance.now() }));
    };
    setTimeout(() => { if (this.peers.get(id) === peer && dc.readyState !== 'open') weg(); }, 120000); // nie beantwortet
    await pc.setLocalDescription(await pc.createOffer());
    await gesammelt(pc);
    return pc.localDescription.sdp;
  }

  /** Ohne Internet, Schritt 1: Inhalt für den QR-Code, den der Mitleser scannt */
  async qrAngebot() {
    const id = `q${zufall()}`;
    return packe(id, await mitEchterAdresse(() => this.angebot(id))); // die Kamera braucht der Master gleich ohnehin
  }

  /** Ohne Internet, Schritt 2: die gescannte Antwort des Mitlesers */
  async qrAntwort(text) {
    const { id, sdp } = entpacke(text);
    const peer = this.peers.get(id);
    if (!peer || !sdp) throw new Error('Dieser Code passt nicht zum gezeigten Code. Bitte noch einmal von vorn.');
    await peer.pc.setRemoteDescription({ type: 'answer', sdp });
  }

  sende(obj) {
    const s = JSON.stringify(obj);
    for (const p of this.peers.values()) if (p.dc.readyState === 'open') p.dc.send(s);
  }

  beende() {
    this.laeuft = false;
    for (const p of this.peers.values()) p.pc.close();
    this.peers.clear();
  }
}

// --- Mitleser ---------------------------------------------------------------------------------------------------

export class Mitleser {
  constructor({ beiZustand, beiStatus }) {
    this.beiZustand = beiZustand; // Zustand des Masters: {datei, name, tonart, tempo, dauer, spielt, pos, seit}
    this.beiStatus = beiStatus;   // 'verbunden' | 'getrennt'
    this.versatz = 0;             // Uhr des Masters minus eigene Uhr (ms)
    this.proben = [];
    this.laeuft = true;
  }

  /** Uhrzeit des Masters in Sekunden */
  jetzt() { return (performance.now() + this.versatz) / 1000; }

  get verbunden() { return this.dc?.readyState === 'open'; }

  async verbindeMitRaum(raum) {
    if (!/^\d{4}$/.test(raum)) throw new Error('Der Code hat vier Ziffern.');
    this.raum = raum;
    this.id = `m${zufall()}`;
    await sende(raum, 'master', { typ: 'hallo', von: this.id });
    let angebot;
    for (let i = 0; i < 12 && !angebot && this.laeuft; i++) {
      await warte(i ? 1000 : 400);
      for (const n of await hole(raum, this.id)) {
        if (n.typ === 'voll') throw new Error(`Es lesen schon ${MAX_MITLESER} Geräte mit.`);
        if (n.typ === 'angebot') angebot = n.sdp;
      }
    }
    if (!this.laeuft) return;
    if (!angebot) throw new Error('Kein spielendes Gerät mit diesem Code gefunden.');
    await sende(raum, 'master', { typ: 'antwort', von: this.id, sdp: await this.antworte(angebot) });
    await this.offen();
  }

  /** Ohne Internet: gescannter Code des Masters -> Inhalt für den eigenen QR-Code */
  async qrAntwort(text) {
    const { id, sdp } = entpacke(text);
    if (!id || !sdp) throw new Error('Das ist kein Code vom spielenden Gerät.');
    this.raum = null;
    return packe(id, await this.antworte(sdp));
  }

  async antworte(angebot) {
    return mitEchterAdresse(() => this.erzeugeAntwort(angebot));
  }

  async erzeugeAntwort(angebot) {
    this.pc?.close();
    const pc = this.pc = new RTCPeerConnection(KONFIG);
    pc.ondatachannel = (e) => this.nimm(e.channel);
    pc.onconnectionstatechange = () => { if (pc === this.pc && ['failed', 'closed'].includes(pc.connectionState)) this.getrennt(); };
    await pc.setRemoteDescription({ type: 'offer', sdp: angebot });
    await pc.setLocalDescription(await pc.createAnswer());
    await gesammelt(pc);
    this.diagnose = `spielendes Gerät: ${adressen(angebot)}; dieses Gerät: ${adressen(pc.localDescription.sdp)}`;
    return pc.localDescription.sdp;
  }

  /** wartet, bis der Datenkanal steht */
  offen(ms = 20000) {
    if (this.verbunden) return Promise.resolve();
    return new Promise((ok, nein) => {
      const uhr = setTimeout(() => nein(new Error('Die Geräte erreichen sich nicht. Sind beide im selben WLAN (nicht im Gastnetz)? '
        + 'Auf diesem Gerät die Kamera-Freigabe erlauben. Android: Chrome braucht außerdem den Zugriff aufs lokale Netzwerk '
        + '(Einstellungen → Apps → Chrome → Berechtigungen → Lokales Netzwerk bzw. Geräte in der Nähe).'
        + `\n[${this.diagnose ?? 'keine Adressen'}; `
        + `Stand: ${this.pc?.iceConnectionState ?? '–'}/${this.pc?.connectionState ?? '–'}]`)), ms);
      this.beiOffen = () => { clearTimeout(uhr); ok(); };
    });
  }

  nimm(dc) {
    this.dc = dc;
    dc.onopen = () => this.geoeffnet();
    dc.onclose = () => { if (dc === this.dc) this.getrennt(); };
    dc.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.typ === 'pong') this.probe(m);
      else if (m.typ === 'zustand') this.beiZustand(m);
    };
    if (dc.readyState === 'open') this.geoeffnet();
  }

  geoeffnet() {
    this.proben = [];
    clearInterval(this.pinger);
    let n = 0;
    const ping = () => { if (this.verbunden) this.dc.send(JSON.stringify({ typ: 'ping', t1: performance.now() })); };
    ping();
    this.pinger = setInterval(() => { if (++n < 10 || n % 10 === 0) ping(); }, 250); // erst dicht, dann alle 2,5 s
    this.beiStatus('verbunden');
    this.beiOffen?.();
  }

  /** NTP-artig: die Probe mit der kürzesten Laufzeit ist die genaueste */
  probe({ t1, tm }) {
    const t2 = performance.now();
    this.proben.push({ rtt: t2 - t1, versatz: tm - (t1 + t2) / 2 });
    if (this.proben.length > 12) this.proben.shift();
    this.versatz = this.proben.reduce((a, b) => (b.rtt < a.rtt ? b : a)).versatz;
  }

  getrennt() {
    clearInterval(this.pinger);
    if (!this.laeuft) return;
    this.beiStatus('getrennt');
    if (this.raum && !this.neuVersuch) { // mit Raumcode: von selbst wieder verbinden
      this.neuVersuch = (async () => {
        while (this.laeuft && !this.verbunden) {
          await warte(3000);
          if (!this.laeuft) break;
          try { await this.verbindeMitRaum(this.raum); } catch { /* weiter versuchen */ }
        }
        this.neuVersuch = null;
      })();
    }
  }

  beende() {
    this.laeuft = false;
    clearInterval(this.pinger);
    this.pc?.close();
  }
}
