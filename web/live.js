// The sound while a dial is moving. The finished sound of a song is worked out as a whole, which takes a moment, so until it
// is ready the song is played by live-worklet.js, which changes as the dial does.
export class Live {
  constructor(context) { this.context = context; this.port = null; this.on = false; this.place = { at: 0, time: 0 }; }
  ready() {
    return this.starting ||= (async () => {
      await this.context.audioWorklet.addModule('live-worklet.js');
      this.node = new AudioWorkletNode(this.context, 'live', { numberOfInputs: 0, outputChannelCount: [2] });
      this.seen = new AnalyserNode(this.context, { fftSize: 8192 });
      this.node.port.onmessage = ({ data }) => { if (data.at !== undefined) this.place = data; else if (data.started && this.on) this.onStart?.(); };
      this.node.connect(this.seen).connect(this.context.destination);
      this.port = this.node.port;
    })();
  }
  get time() { return this.place.at + Math.max(0, this.context.currentTime - this.place.time); }
  send(message) { this.port?.postMessage(message); }
  start(at) { this.on = true; this.place = { at, time: this.context.currentTime }; this.send({ at, time: this.place.time }); }
  stop() { if (this.on) { this.on = false; this.send({ stop: true }); } }
  // What is sounding now, in the form the RTA takes it.
  heard() { const samples = new Float32Array(8192); this.seen.getFloatTimeDomainData(samples); for (let i = 0; i < samples.length; i++) samples[i] *= 32768; return { samples, rate: this.context.sampleRate, at: 4096 / this.context.sampleRate }; }
  close() { this.on = false; this.send({ end: true }); if (this.context.state !== 'closed') this.context.close().catch(() => {}); }
}
