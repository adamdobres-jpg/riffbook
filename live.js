// The sound in the mixer. The finished sound of a song is worked out as a whole, which takes a moment, so while the mixer is open the
// song is played by live-worklet.js instead, from Play to Stop, and changes as the dials do.
export class Live {
  constructor(context) { this.context = context; this.port = null; this.on = false; this.place = { at: 0, time: 0 }; }
  ready() {
    return this.starting ||= (async () => {
      await this.context.audioWorklet.addModule('live-worklet.js');
      this.node = new AudioWorkletNode(this.context, 'live', { numberOfInputs: 0, numberOfOutputs: 2, outputChannelCount: [2, 1] });
      this.seen = new AnalyserNode(this.context, { fftSize: 8192 });
      this.node.port.onmessage = ({ data }) => { if (data.at !== undefined) this.place = data; else if (data.started && this.on) { this.sounding = true; this.onStart?.(); } };
      this.node.connect(this.seen, 0).connect(this.context.destination);
      // Only looked at, never heard.
      const silent = new GainNode(this.context, { gain: 0 });
      this.own = new AnalyserNode(this.context, { fftSize: 8192 });
      this.node.connect(this.own, 1).connect(silent).connect(this.context.destination);
      this.port = this.node.port;
    })();
  }
  get time() { return this.place.at + Math.max(0, this.context.currentTime - this.place.time); }
  // The sounds are handed over rather than copied, as taking in a whole song would hold up the audio. So give it ones of its own.
  send(message) { const own = [message.rest, message.channel, ...message.parts || []].flatMap(s => s?.samples.length ? [s.samples.buffer] : []); this.port?.postMessage(message, own); }
  // lead: how long until it should get there, in seconds.
  start(at, lead = 0) { this.on = true; this.sounding = false; this.place = { at, time: this.context.currentTime + lead }; this.send({ at, time: this.place.time }); }
  stop() { if (this.on) { this.on = this.sounding = false; this.send({ stop: true }); } }
  // What is sounding now, in the form the RTA takes it. own: only the channel being worked on.
  heard(own) { const samples = new Float32Array(8192); (own ? this.own : this.seen).getFloatTimeDomainData(samples); for (let i = 0; i < samples.length; i++) samples[i] *= 32768; return { samples, rate: this.context.sampleRate, at: 4096 / this.context.sampleRate }; }
  close() { this.on = false; this.send({ end: true }); if (this.context.state !== 'closed') this.context.close().catch(() => {}); }
}
