import { beatsOf } from './rounds.js';
import { toInt16 } from './music.js';
import { putAudio } from './db.js';
import { Drummer } from './drums.js';

// The phone's call processing squashes music, so all of it is turned off unless someone asks for it.
const mic = natural => ({ audio: { echoCancellation: !natural, noiseSuppression: !natural, autoGainControl: !natural, channelCount: 1 } });

export function micProblem(error) {
  if (!navigator.mediaDevices) return 'This browser can’t use the microphone. Open Songreel in Safari.';
  if (error?.name === 'NotAllowedError') return 'Songreel isn’t allowed to use the microphone. Allow it in Settings, Apps, Safari, Microphone, then try again.';
  if (error?.name === 'NotFoundError') return 'No microphone was found.';
  return 'The microphone couldn’t start. ' + (error?.message || '');
}

// Which microphone to use, by name, since its id can change. Empty: whichever one the phone picks.
let wanted = '', wantedId = '';
export const useMic = name => { wanted = name || ''; wantedId = ''; };
export const micName = stream => stream.getAudioTracks()[0]?.label || '';
export const isWanted = stream => !wanted || micName(stream) === wanted;
export const micsSeen = async () => [...new Set((await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput' && d.label && !/^(default|communications)$/.test(d.deviceId)).map(d => d.label))];
// A microphone is always asked for by its id if one was picked. Without that the phone feels free to change to another.
async function streamFrom(natural) {
  const ask = id => { const { audio } = mic(natural); return navigator.mediaDevices.getUserMedia({ audio: id ? { ...audio, deviceId: { exact: id } } : audio }); };
  const drop = stream => stream.getTracks().forEach(t => t.stop());
  if (!wanted) return ask();
  if (wantedId) try { const stream = await ask(wantedId); if (isWanted(stream)) return stream; drop(stream); } catch (error) { console.error(error); }
  // The names are only told once a microphone is on, so the one that was asked for can only be found now.
  const first = await ask(), found = (await navigator.mediaDevices.enumerateDevices().catch(() => [])).find(d => d.kind === 'audioinput' && d.label === wanted);
  wantedId = found?.deviceId || '';
  if (!wantedId) return first;
  drop(first);
  try { return await ask(wantedId); } catch (error) { console.error(error); return ask(); }
}

// iPhones turn playback down while they think a microphone is in use, so they are told as soon as it isn't.
const route = type => { try { if (navigator.audioSession) navigator.audioSession.type = type; } catch {} };

// Call from a tap: iPhones only allow sound to start that way.
export async function openMic(natural = true) {
  // An iPhone told that the app only plays sound keeps the microphone off.
  route('play-and-record');
  const context = new (window.AudioContext || window.webkitAudioContext)();
  const resumed = context.resume();
  try {
    const stream = await streamFrom(natural);
    await resumed;
    const open = { context, stream, source: context.createMediaStreamSource(stream), closed: false,
      close() { open.closed = true; open.stream.getTracks().forEach(t => t.stop()); if (context.state !== 'closed') context.close(); route('playback'); },
      // Sends the sound to a node. Phones may change to another microphone when something starts to play, so until `till`, in
      // the context's time, this keeps looking and goes back to the one that was picked. changed: called after going back.
      async feed(node, till, changed) {
        open.source.connect(node);
        if (wantedId && context.currentTime < till) {
          // Far too quiet to hear, but it is something playing, so the phone changes now and not once the music has begun.
          const hum = context.createOscillator(), level = context.createGain();
          hum.frequency.value = 200; level.gain.value = 0.0005;
          hum.connect(level).connect(context.destination);
          hum.start(); hum.stop(till);
        }
        for (let tries = 0; tries < 4 && !open.closed && context.currentTime < till;) {
          await new Promise(r => setTimeout(r, 120));
          if (open.closed || !wantedId || isWanted(open.stream)) continue;
          tries++;
          open.source.disconnect();
          open.stream.getTracks().forEach(t => { t.onended = null; t.stop(); });
          try { open.stream = await streamFrom(natural); } catch (error) { console.error(error); if (!open.closed) changed?.(error); return; }
          if (open.closed) return open.stream.getTracks().forEach(t => t.stop());
          open.source = context.createMediaStreamSource(open.stream);
          open.source.connect(node);
          changed?.();
        }
      } };
    return open;
  } catch (error) {
    context.close();
    route('playback');
    throw error;
  }
}

// An instrument on the screen, in the shape of a microphone. Its context carries on afterwards, so that it can still be played.
const playedBy = ({ context, out }) => {
  let to = null;
  const open = { context, source: out, closed: false, stream: { getTracks: () => [] }, feed(node) { out.connect(to = node); }, close() { open.closed = true; if (to) out.disconnect(to); to = null; } };
  return open;
};
export function openPlayer(sampleRate) {
  route('playback');
  const Context = window.AudioContext || window.webkitAudioContext;
  let context;
  try { context = new Context({ latencyHint: 'interactive', ...(sampleRate && { sampleRate }) }); } catch { context = new Context({ latencyHint: 'interactive' }); }
  context.resume();
  return context;
}

// What the phone says about how late sound comes out. It doesn't count the way back in through the microphone.
export const reportedDelay = context => (context.outputLatency || 0) + (context.baseLatency || 0);
// A fair guess at the rest, until the sound check has measured it. And how long the limiter holds sound back.
export const USUAL_LAG = 0.012;
const LIMITER = 0.006;

function clickAt(context, time, accent, out) {
  const tone = context.createOscillator(), level = context.createGain();
  tone.frequency.value = accent ? 1760 : 1175;
  level.gain.setValueAtTime(accent ? 0.7 : 0.45, time);
  level.gain.exponentialRampToValueAtTime(0.001, time + 0.04);
  tone.connect(level).connect(out);
  tone.start(time);
  tone.stop(time + 0.05);
}

export class Recording {
  // lag: how much later sound comes back than the phone reports, in seconds, if it has been measured.
  // audioId: where the sound is stored. click: { bpm, beats, bars, keepGoing } or null, with the feel and the kit if a drummer plays in place of the click. backing: a WAV blob to play along to.
  // loop: [from, to], the part of the backing that goes round and round, in seconds. round is then how long each time takes.
  // played: an instrument on the screen to record, { context, out }, in place of the microphone.
  constructor(audioId, click, onEnd, backing, { volume = 1, natural = true, lag = USUAL_LAG, played = null, loop = null } = {}) {
    Object.assign(this, { loop, played, audioId, click, onEnd, backing, volume, natural, lag, frames: 0, peaks: [], level: 0, writes: [], pending: [], pendingFrames: 0, piece: 0, peak: 0, peakFrames: 0 });
  }

  async start() {
    this.mic = this.played ? playedBy(this.played) : await openMic(this.natural);
    const { context } = this.mic;
    await context.audioWorklet.addModule('capture-worklet.js');
    this.sampleRate = context.sampleRate;
    this.node = new AudioWorkletNode(context, 'capture', { channelCount: 1, channelCountMode: 'explicit' });
    this.node.port.onmessage = ({ data }) => data.done ? this.flushed?.() : this.receive(data);

    // Everything heard but not recorded goes through here, so that it can be cut off at once.
    const heard = this.heard = context.createGain();
    heard.connect(context.destination);
    let backing = this.backing && await context.decodeAudioData(await this.backing.arrayBuffer());
    if (backing && this.loop) {
      const whole = backing, rate = context.sampleRate, from = Math.round(this.loop[0] * rate), size = Math.round((this.loop[1] - this.loop[0]) * rate);
      backing = context.createBuffer(whole.numberOfChannels, size, rate);
      for (let c = 0; c < whole.numberOfChannels; c++) backing.copyToChannel(whole.getChannelData(c).subarray(from, from + size), c);
      this.round = size / rate;
    }
    this.downbeat = context.currentTime + (backing ? 1.5 : 0);
    if (this.click) {
      const first = context.currentTime + 0.3, beat = 60 / this.click.bpm, count = this.click.beats * this.click.bars;
      this.downbeat = first + count * beat;
      const drummer = this.click.kit && new Drummer(context, heard, this.click.kit);
      for (let i = 0; i < count; i++) drummer ? drummer.count(first + i * beat, i % this.click.beats === 0) : clickAt(context, first + i * beat, i % this.click.beats === 0, heard);
      if (drummer && this.click.keepGoing) {
        const carryOn = () => drummer.play(this.click.feel, this.downbeat, beat, context.currentTime + 0.8);
        this.clicker = setInterval(carryOn, 100);
      } else if (this.click.keepGoing && this.round) {
        const beats = beatsOf(this.loop[0], this.round, beat);
        let [at, n] = beats.next().value;
        this.clicker = setInterval(() => { while (this.downbeat + at < context.currentTime + 0.5) { clickAt(context, this.downbeat + at, n % this.click.beats === 0, heard); [at, n] = beats.next().value; } }, 100);
      } else if (this.click.keepGoing) {
        let next = 0;
        this.clicker = setInterval(() => {
          while (this.downbeat + next * beat < context.currentTime + 0.5) clickAt(context, this.downbeat + next * beat, next++ % this.click.beats === 0, heard);
        }, 100);
      }
    }
    if (backing) {
      const player = context.createBufferSource();
      player.buffer = backing;
      player.loop = !!this.round;
      // Phones turn themselves down while the microphone is on, so the backing can be turned up past
      // full. The limiter stops that from distorting. None of this touches what is saved.
      this.backingLevel = context.createGain();
      this.backingLevel.gain.value = this.volume;
      const limiter = context.createDynamicsCompressor();
      Object.entries({ threshold: -3, knee: 0, ratio: 20, attack: 0.002, release: 0.1 }).forEach(([k, v]) => { limiter[k].value = v; });
      player.connect(this.backingLevel).connect(limiter).connect(heard);
      player.start(this.downbeat - LIMITER);
    }
    // The downbeat reaches your ears a little after it is played, and what you play takes a little longer to come back.
    // The phone's figure can settle as the sound starts, so it is read until the downbeat.
    // An instrument on the screen is heard just as late as the music it is played to, so it is in time already.
    this.aim = () => { this.late = !this.played && (this.click || backing) ? Math.max(0, reportedDelay(context) + this.lag) : 0; this.firstFrame = Math.round((this.downbeat + this.late) * this.sampleRate); };
    this.aim();

    // The silent path to the output is what keeps the capture node running.
    const silence = context.createGain();
    silence.gain.value = 0;
    this.node.connect(silence).connect(heard);
    const gone = () => this.onEnd('The microphone was taken away, so the take was stopped and saved.'), watch = error => error ? gone() : this.mic.stream.getTracks().forEach(t => { t.onended = gone; });
    watch();
    this.mic.feed(this.node, this.downbeat + (this.click || backing ? 1 : 0), watch);
    context.onstatechange = () => { if (!this.stopping && context.state !== 'running') this.onEnd('Recording was interrupted, so the take was stopped and saved.'); };
  }

  setBacking(volume) { this.volume = volume; if (this.backingLevel) this.backingLevel.gain.value = volume; }
  get seconds() { return this.frames / (this.sampleRate || 1); }
  get now() { return this.mic?.context.currentTime ?? 0; }

  receive({ samples, frame }) {
    if (this.finished) return;
    if (!this.frames && frame < this.downbeat * this.sampleRate) this.aim();
    // With nothing to keep time with, a take begins with the first sound there is.
    if (!this.frames && !this.click && !this.backing) this.firstFrame = Math.max(frame, this.firstFrame);
    const skip = Math.max(0, this.firstFrame - frame);
    if (skip >= samples.length) return;
    let kept = skip ? samples.slice(skip) : samples;
    // While the microphone is being changed nothing arrives. Silence takes its place, so that what follows is still on time.
    const missing = Math.min(frame + skip - this.firstFrame - this.frames, this.sampleRate * 10);
    if (missing > 0) { const padded = new Float32Array(missing + kept.length); padded.set(kept, missing); kept = padded; }
    this.level = 0;
    for (const s of kept) {
      const size = Math.abs(s);
      if (size > this.level) this.level = size;
      if (size > this.peak) this.peak = size;
      if (++this.peakFrames >= this.sampleRate / 20) { this.peaks.push(this.peak); this.peak = this.peakFrames = 0; }
    }
    this.frames += kept.length;
    this.pending.push(toInt16(kept));
    this.pendingFrames += kept.length;
    if (this.pendingFrames >= this.sampleRate) this.write();
  }

  write() {
    if (!this.pendingFrames) return;
    const piece = new Int16Array(this.pendingFrames);
    let at = 0;
    for (const part of this.pending) { piece.set(part, at); at += part.length; }
    this.pending = [];
    this.pendingFrames = 0;
    this.writes.push(putAudio(this.audioId, this.piece++, piece.buffer).catch(error => {
      this.failure = error;
      if (!this.stopping) this.onEnd('Your phone couldn’t save any more sound. It may be out of storage.');
    }));
  }

  async stop() {
    if (this.stopping) return;
    this.stopping = true;
    clearInterval(this.clicker);
    if (this.node && this.mic.context.state === 'running') {
      // Collect what the audio thread is still holding, but don't wait on one that has died.
      await Promise.race([new Promise(done => { this.flushed = done; this.node.port.postMessage('flush'); }), new Promise(done => setTimeout(done, 1500))]);
    }
    if (this.played && this.mic) this.mic.context.onstatechange = null;
    this.mic?.close();
    this.heard?.disconnect();
    // Anything that turns up after this is too late to be saved, so it isn't counted either.
    this.finished = true;
    this.write();
    await Promise.all(this.writes);
  }
}
