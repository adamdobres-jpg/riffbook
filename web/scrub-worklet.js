// Runs on the audio thread. Plays a recording at whatever speed the finger moves it, in either direction, like tape
// pulled past the head by hand. Messages: { samples, ratio } loads the sound, { at } jumps, { to } pulls the tape there.
class Scrub extends AudioWorkletProcessor {
  constructor() {
    super();
    Object.assign(this, { samples: new Float32Array(2), ratio: 1, at: 0, to: 0, speed: 0 });
    this.port.onmessage = ({ data }) => {
      if (data.samples) Object.assign(this, { samples: data.samples, ratio: data.ratio });
      if (data.at !== undefined) { this.at = this.to = data.at; this.speed = 0; }
      if (data.to !== undefined) this.to = data.to;
    };
  }
  process(_, [[out]]) {
    const { samples, ratio } = this, reach = 0.04 * sampleRate, top = 8 * ratio;
    for (let i = 0; i < out.length; i++) {
      // The reel has some weight, so the speed glides rather than jumping with each touch event.
      const wanted = Math.max(-top, Math.min(top, (this.to - this.at) / reach));
      this.speed += (wanted - this.speed) * 0.002;
      this.at = Math.max(0, Math.min(samples.length - 2, this.at + this.speed));
      const n = Math.floor(this.at), part = this.at - n;
      // Tape that is barely moving is silent.
      out[i] = (samples[n] * (1 - part) + samples[n + 1] * part) * Math.min(1, Math.abs(this.speed / ratio) * 4);
    }
    return true;
  }
}
registerProcessor('scrub', Scrub);
