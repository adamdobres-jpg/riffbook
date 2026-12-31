import { toInt16 } from './music.js';
import { putAudio } from './db.js';

// The phone's call processing squashes music, so all of it is turned off unless someone asks for it.
const mic = natural => ({ audio: { echoCancellation: !natural, noiseSuppression: !natural, autoGainControl: !natural, channelCount: 1 } });

export function micProblem(error) {
  if (!navigator.mediaDevices) return 'This browser can’t use the microphone. Open Riffbook in Safari.';
  if (error?.name === 'NotAllowedError') return 'Riffbook isn’t allowed to use the microphone. Allow it in Settings, Apps, Safari, Microphone, then try again.';
  if (error?.name === 'NotFoundError') return 'No microphone was found.';
  return 'The microphone couldn’t start. ' + (error?.message || '');
}

// Call from a tap: iPhones only allow sound to start that way.
export async function openMic(natural = true) {
  const context = new (window.AudioContext || window.webkitAudioContext)();
  const resumed = context.resume();
  try {
    const stream = await navigator.mediaDevices.getUserMedia(mic(natural));
    await resumed;
    return { context, stream, source: context.createMediaStreamSource(stream), close() { stream.getTracks().forEach(t => t.stop()); context.close(); } };
  } catch (error) {
    context.close();
    throw error;
  }
}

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
  // audioId: where the sound is stored. click: { bpm, beats, bars, keepGoing } or null. backing: a WAV blob to play along to.
  constructor(audioId, click, onEnd, backing, { volume = 1, natural = true } = {}) {
    Object.assign(this, { audioId, click, onEnd, backing, volume, natural, frames: 0, peaks: [], level: 0, writes: [], pending: [], pendingFrames: 0, piece: 0, peak: 0, peakFrames: 0 });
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
      player.start(this.downbeat);
    }
    // The downbeat reaches your ears a little after it is played.
    const late = this.click || backing ? (context.outputLatency || context.baseLatency || 0) : 0;
    this.firstFrame = Math.round((this.downbeat + late) * this.sampleRate);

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

// Hearing the tape as it is turned by hand. Call from a tap, for the same reason as above.
export async function openScrub() {
  // Without this an iPhone switched to silent plays nothing here. It has to be put back before the microphone is used.
  const session = navigator.audioSession, context = new (window.AudioContext || window.webkitAudioContext)();
  if (session) session.type = 'playback';
  const close = () => { if (session) session.type = 'auto'; context.close().catch(() => {}); };
  try {
    context.resume();
    await context.audioWorklet.addModule('scrub-worklet.js');
    const node = new AudioWorkletNode(context, 'scrub', { numberOfInputs: 0, outputChannelCount: [1] });
    node.connect(context.destination);
    let rate = 1;
    return { close, wake: () => context.resume(),
      load(sound, sampleRate) { rate = sampleRate; const samples = Float32Array.from(sound, v => v / 32768); node.port.postMessage({ samples, ratio: rate / context.sampleRate }, [samples.buffer]); },
      start: time => node.port.postMessage({ at: time * rate }), pull: time => node.port.postMessage({ to: time * rate }) };
  } catch (error) { close(); throw error; }
}
