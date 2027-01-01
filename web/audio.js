import { toInt16 } from './music.js';
import { putAudio } from './db.js';

// The phone's call processing squashes music, so all of it is turned off unless someone asks for it.
const mic = natural => ({ audio: { echoCancellation: !natural, noiseSuppression: !natural, autoGainControl: !natural, channelCount: 1 } });

export function micProblem(error) {
  if (!navigator.mediaDevices) return 'This browser can’t use the microphone. Open Songreel in Safari.';
  if (error?.name === 'NotAllowedError') return 'Songreel isn’t allowed to use the microphone. Allow it in Settings, Apps, Safari, Microphone, then try again.';
  if (error?.name === 'NotFoundError') return 'No microphone was found.';
  return 'The microphone couldn’t start. ' + (error?.message || '');
}

// Which microphone to use, by name, since its id can change. Empty: whichever one the phone picks.
let wanted = '';
export const useMic = name => { wanted = name || ''; };
export const micName = stream => stream.getAudioTracks()[0]?.label || '';
export const micsSeen = async () => [...new Set((await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput' && d.label && !/^(default|communications)$/.test(d.deviceId)).map(d => d.label))];
async function streamFrom(natural) {
  const ask = more => { const { audio } = mic(natural); return navigator.mediaDevices.getUserMedia({ audio: { ...audio, ...more } }); };
  const first = await ask();
  if (!wanted || micName(first) === wanted) return first;
  // The names are only told once a microphone is on, so the one that was asked for can only be found now.
  const found = (await navigator.mediaDevices.enumerateDevices().catch(() => [])).find(d => d.kind === 'audioinput' && d.label === wanted);
  if (!found) return first;
  first.getTracks().forEach(t => t.stop());
  try { return await ask({ deviceId: { exact: found.deviceId } }); } catch (error) { console.error(error); return ask(); }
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
    return { context, stream, source: context.createMediaStreamSource(stream), close() { stream.getTracks().forEach(t => t.stop()); if (context.state !== 'closed') context.close(); route('playback'); } };
  } catch (error) {
    context.close();
    route('playback');
    throw error;
  }
}

// What the phone says about how late sound comes out. It doesn't count the way back in through the microphone.
export const reportedDelay = context => (context.outputLatency || 0) + (context.baseLatency || 0);
// A fair guess at the rest, until the sound check has measured it. And how long the limiter holds sound back.
export const USUAL_LAG = 0.012;
const LIMITER = 0.006;

function clickAt(context, time, accent) {
  const tone = context.createOscillator(), level = context.createGain();
  tone.frequency.value = accent ? 1760 : 1175;
  level.gain.setValueAtTime(accent ? 0.7 : 0.45, time);
  level.gain.exponentialRampToValueAtTime(0.001, time + 0.04);
  tone.connect(level).connect(context.destination);
  tone.start(time);
  tone.stop(time + 0.05);
}

export class Recording {
  // lag: how much later sound comes back than the phone reports, in seconds, if it has been measured.
  // audioId: where the sound is stored. click: { bpm, beats, bars, keepGoing } or null. backing: a WAV blob to play along to.
  constructor(audioId, click, onEnd, backing, { volume = 1, natural = true, lag = USUAL_LAG } = {}) {
    Object.assign(this, { audioId, click, onEnd, backing, volume, natural, lag, frames: 0, peaks: [], level: 0, writes: [], pending: [], pendingFrames: 0, piece: 0, peak: 0, peakFrames: 0 });
  }

  async start() {
    this.mic = await openMic(this.natural);
    const { context, source, stream } = this.mic;
    await context.audioWorklet.addModule('capture-worklet.js');
    this.sampleRate = context.sampleRate;
    this.node = new AudioWorkletNode(context, 'capture', { channelCount: 1, channelCountMode: 'explicit' });
    this.node.port.onmessage = ({ data }) => data.done ? this.flushed?.() : this.receive(data);

    const backing = this.backing && await context.decodeAudioData(await this.backing.arrayBuffer());
    this.downbeat = context.currentTime + (backing ? 1.5 : 0);
    if (this.click) {
      const first = context.currentTime + 0.3, beat = 60 / this.click.bpm, count = this.click.beats * this.click.bars;
      this.downbeat = first + count * beat;
      for (let i = 0; i < count; i++) clickAt(context, first + i * beat, i % this.click.beats === 0);
      if (this.click.keepGoing) {
        let next = 0;
        this.clicker = setInterval(() => {
          while (this.downbeat + next * beat < context.currentTime + 0.5) clickAt(context, this.downbeat + next * beat, next++ % this.click.beats === 0);
        }, 100);
      }
    }
    if (backing) {
      const player = context.createBufferSource();
      player.buffer = backing;
      // Phones turn themselves down while the microphone is on, so the backing can be turned up past
      // full. The limiter stops that from distorting. None of this touches what is saved.
      this.backingLevel = context.createGain();
      this.backingLevel.gain.value = this.volume;
      const limiter = context.createDynamicsCompressor();
      Object.entries({ threshold: -3, knee: 0, ratio: 20, attack: 0.002, release: 0.1 }).forEach(([k, v]) => { limiter[k].value = v; });
      player.connect(this.backingLevel).connect(limiter).connect(context.destination);
      player.start(this.downbeat - LIMITER);
    }
    // The downbeat reaches your ears a little after it is played, and what you play takes a little longer to come back.
    // The phone's figure can settle as the sound starts, so it is read until the downbeat.
    this.aim = () => { this.late = this.click || backing ? Math.max(0, reportedDelay(context) + this.lag) : 0; this.firstFrame = Math.round((this.downbeat + this.late) * this.sampleRate); };
    this.aim();

    // The silent path to the output is what keeps the capture node running.
    const silence = context.createGain();
    silence.gain.value = 0;
    source.connect(this.node).connect(silence).connect(context.destination);
    stream.getTracks()[0].onended = () => this.onEnd('The microphone was taken away, so the take was stopped and saved.');
    context.onstatechange = () => { if (!this.stopping && context.state !== 'running') this.onEnd('Recording was interrupted, so the take was stopped and saved.'); };
  }

  setBacking(volume) { this.volume = volume; if (this.backingLevel) this.backingLevel.gain.value = volume; }
  get seconds() { return this.frames / (this.sampleRate || 1); }
  get now() { return this.mic?.context.currentTime ?? 0; }

  receive({ samples, frame }) {
    if (!this.frames && frame < this.downbeat * this.sampleRate) this.aim();
    const skip = Math.max(0, this.firstFrame - frame);
    if (skip >= samples.length) return;
    const kept = skip ? samples.slice(skip) : samples;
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
      await Promise.race([new Promise(done => { this.flushed = done; this.node.port.postMessage('flush'); }), new Promise(done => setTimeout(done, 400))]);
    }
    this.mic?.close();
    this.write();
    await Promise.all(this.writes);
  }
}
