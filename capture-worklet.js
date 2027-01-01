// Runs on the audio thread. Gathers microphone sound and passes it on with the exact time it was heard.
class Capture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buffer = new Float32Array(2048);
    this.used = 0;
    this.port.onmessage = () => { this.flush(); this.port.postMessage({ done: true }); };
  }
  flush() {
    if (!this.used) return;
    const samples = this.buffer.slice(0, this.used);
    this.port.postMessage({ samples, frame: this.start }, [samples.buffer]);
    this.used = 0;
  }
  process([input]) {
    const channel = input[0];
    if (channel) {
      if (!this.used) this.start = currentFrame;
      this.buffer.set(channel, this.used);
      this.used += channel.length;
      if (this.used >= this.buffer.length) this.flush();
    } else this.flush();
    return true;
  }
}
registerProcessor('capture', Capture);
