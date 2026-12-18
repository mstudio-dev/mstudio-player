// Spielt MIDI (über die eingebauten GM-Klänge) und Audio mit einer gemeinsamen Bedienung.
import { WorkletSynthesizer, Sequencer } from '../vendor/spessasynth.js';
import { MidiAus } from './midiaus.js';

export class Player {
  constructor({ beiEnde, beiStatus }) {
    this.beiEnde = beiEnde;
    this.beiStatus = beiStatus;
    this.art = null;
    this.laeuft = false;
    this.fern = null; // Band-Modus, Mitleser: {pos, seit, tempo, spielt, jetzt()} vom Master, kein Ton
    this.mout = null; // MIDI-Ausgang an ein Gerät (z. B. EVS) statt eingebauter Klänge
    this.roh = null;  // gelesene Originaldatei für den MIDI-Ausgang
    this.transpose = 0;
    this.dauer = 0;
    this.tempo = 1;
    this.lautstaerke = 1;
    this.pos = 0;
    this.mix = [];
    this.auftrag = 0;
    this.audio = new Audio();
    this.audio.preservesPitch = true;
    this.audio.onended = () => { if (this.art === 'audio') this.ende(); };
    this.audio.onloadedmetadata = () => {
      if (Number.isFinite(this.audio.duration)) this.dauer = this.audio.duration;
      if (this.pos) this.audio.currentTime = this.pos;
    };
  }

  get spielt() { return this.fern ? this.fern.spielt : this.laeuft; }
  set spielt(v) { this.laeuft = v; }

  ende() {
    this.spielt = false;
    this.pos = 0;
    this.beiEnde();
  }

  // Muss in einer Berührung/einem Klick laufen, sonst sperrt der Browser den Ton
  async weckeTon() {
    if (navigator.audioSession) navigator.audioSession.type = 'playback'; // iPad: trotz Stummschalter hörbar
    if (!this.ctx) {
      this.ctx = new AudioContext({ latencyHint: 'playback' });
      this.master = this.ctx.createGain();
      this.master.gain.value = this.lautstaerke;
      this.master.connect(this.ctx.destination);
      this.ctx.createMediaElementSource(this.audio).connect(this.master);
    }
    if (this.ctx.state !== 'running') await this.ctx.resume();
  }

  bereiteKlaengeVor() {
    this.klaenge ??= (async () => {
      this.beiStatus('Klänge werden geladen …');
      const [antwort] = await Promise.all([
        fetch('vendor/GeneralUserGS.sf3'),
        this.ctx.audioWorklet.addModule('vendor/spessasynth_processor.min.js'),
      ]);
      if (!antwort.ok) throw new Error('Die Klänge konnten nicht geladen werden.');
      this.synth = new WorkletSynthesizer(this.ctx);
      await this.synth.soundBankManager.addSoundBank(await antwort.arrayBuffer(), 'gm');
      await this.synth.isReady;
      this.synth.connect(this.master);
      this.seq = new Sequencer(this.synth, { skipToFirstNoteOn: false });
      this.seq.loopCount = 0;
      this.seq.autoNextSong = false; // sonst beginnt derselbe Titel am Ende von vorn
      this.seq.eventHandler.addEvent('songEnded', 'app', () => {
        if (this.art === 'midi' && this.spielt) this.ende();
      });
      this.beiStatus('');
    })().catch((e) => { this.klaenge = null; this.beiStatus(''); throw e; });
    return this.klaenge;
  }

  get perMidi() { return !!this.mout && this.art === 'midi'; }

  /** MIDI-Gerät (Web-MIDI-Ausgang) statt eingebauter Klänge; null: wieder eingebaut */
  setzeAusgang(aus) {
    if (this.laeuft) this.pause();
    this.mout?.halt();
    this.mout = aus ? new MidiAus(aus, { beiEnde: () => { if (this.perMidi && this.laeuft) this.ende(); } }) : null;
    this.mout?.bereit(); // gleich öffnen, nicht erst beim ersten Abspielen
    if (this.mout) {
      if (this.roh) this.mout.lade(this.roh, this.transpose);
      this.mout.setzeMix(this.mix, this.lautstaerke);
    }
  }

  /** midi: {daten, dauer, roh, transpose} – audio: {blob} */
  lade(art, quelle) {
    this.stopp();
    this.auftrag++;
    this.art = art;
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = null;
    this.midi = null;
    if (art === 'midi') {
      this.audio.removeAttribute('src');
      this.midi = quelle.daten;
      this.dauer = quelle.dauer;
      this.geladen = null;
      this.roh = quelle.roh ?? null;
      this.transpose = quelle.transpose ?? 0;
      if (this.mout && this.roh) this.mout.lade(this.roh, this.transpose);
    } else {
      this.dauer = 0;
      this.url = URL.createObjectURL(quelle.blob);
      this.audio.src = this.url;
      this.audio.preservesPitch = true;
    }
    this.setzeTempo(this.tempo);
  }

  /** Neue MIDI-Fassung (Tonart, Klang) an gleicher Stelle weiterspielen */
  async ersetzeMidi(daten, transpose = this.transpose) {
    this.midi = daten;
    this.geladen = null;
    if (this.mout && this.roh) {
      const t = this.zeit(), lief = this.perMidi && this.laeuft;
      this.transpose = transpose;
      this.mout.lade(this.roh, transpose);
      if (lief) this.mout.start(t, this.tempo);
      return;
    }
    this.transpose = transpose;
    if (this.laeuft) {
      const t = this.zeit();
      this.seq.pause();
      this.pos = t;
      await this.play();
    }
  }

  async ladeInSequencer() {
    if (this.geladen === this.midi) return;
    const daten = this.midi;
    const da = new Promise((ok) => this.seq.eventHandler.addEvent('songChange', 'app', ok));
    this.seq.loadNewSongList([{ binary: daten.slice(0), fileName: 'titel.mid' }]);
    await da;
    this.seq.pause();
    this.geladen = daten;
    if (this.seq.duration > 0) this.dauer = this.seq.duration; // maßgeblich ist, was der Sequencer spielt
  }

  async play() {
    const nr = ++this.auftrag;
    if (this.fern) return;
    if (this.perMidi) {
      await this.mout.bereit();
      if (nr !== this.auftrag || !this.perMidi) return; // inzwischen anderer Auftrag
      this.mout.start(this.pos, this.tempo);
      this.spielt = true;
      return;
    }
    await this.weckeTon();
    if (this.art === 'audio') {
      this.audio.playbackRate = this.tempo;
      await this.audio.play();
    } else {
      await this.bereiteKlaengeVor();
      if (nr !== this.auftrag) return;
      await this.ladeInSequencer();
      if (nr !== this.auftrag) return;
      this.seq.playbackRate = this.tempo;
      this.wendeMixAn();
      this.seq.currentTime = this.pos;
      this.seq.play();
    }
    if (nr === this.auftrag) this.spielt = true;
  }

  pause() {
    this.auftrag++;
    if (!this.laeuft) return;
    this.pos = this.zeit();
    this.spielt = false;
    if (this.perMidi) { this.mout.halt(); return; }
    if (this.art === 'audio') this.audio.pause();
    else { this.seq.pause(); this.synth.stopAll(); }
  }

  stopp(t = 0) {
    this.pause();
    this.springe(t);
  }

  zeit() {
    if (this.fern) {
      const f = this.fern, t = f.spielt ? f.pos + (f.jetzt() - f.seit) * f.tempo : f.pos;
      return Math.max(0, Math.min(t, this.dauer || t));
    }
    if (!this.spielt) return this.pos;
    const t = this.art === 'audio' ? this.audio.currentTime : this.perMidi ? this.mout.zeit() : this.seq.currentTime;
    return Math.max(0, Math.min(t, this.dauer || t));
  }

  springe(t) {
    t = Math.max(0, Math.min(t, Math.max(0, this.dauer - 0.05)));
    this.pos = t;
    if (this.art === 'audio' && this.audio.readyState > 0) this.audio.currentTime = t;
    else if (this.perMidi) { if (this.laeuft) this.mout.start(t, this.tempo); }
    else if (this.art === 'midi' && this.laeuft) this.seq.currentTime = t;
  }

  setzeTempo(v) {
    this.tempo = v;
    this.mout?.setzeTempo(v);
    if (this.art === 'audio') this.audio.playbackRate = this.audio.defaultPlaybackRate = v;
    else if (this.seq && this.geladen) this.seq.playbackRate = v;
  }

  setzeLautstaerke(v) {
    this.lautstaerke = v;
    this.mout?.setzeMix(this.mix, v);
    this.master?.gain.setTargetAtTime(v, this.ctx.currentTime, 0.02);
  }

  /** mix: [{k, laut, stumm}] */
  setzeMix(mix) {
    this.mix = mix;
    this.mout?.setzeMix(mix, this.lautstaerke);
    this.wendeMixAn();
  }

  wendeMixAn() {
    if (!this.seq) return;
    for (let k = 0; k < 16; k++) {
      const kanal = this.synth.midiChannels[k];
      const m = this.mix.find((x) => x.k === k);
      kanal.setSystemParameter('isMuted', !!m?.stumm);
      kanal.setSystemParameter('gain', m?.laut ?? 1);
    }
  }
}
