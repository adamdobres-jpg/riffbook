// Makes a small MP3 to send to people. The encoder is lamejs (LGPL-3.0, see vendor/lamejs-LICENSE.txt).
importScripts('vendor/lamejs.js');
onmessage = ({ data: { samples, right, sampleRate } }) => {
  try {
    const encoder = new lamejs.Mp3Encoder(right ? 2 : 1, sampleRate, right ? 224 : 160), parts = [];
    for (let i = 0; i < samples.length; i += 1152) { const part = encoder.encodeBuffer(samples.subarray(i, i + 1152), right?.subarray(i, i + 1152)); if (part.length) parts.push(new Uint8Array(part)); }
    parts.push(new Uint8Array(encoder.flush()));
    postMessage({ parts });
  } catch (error) { postMessage({ error: String(error) }); }
};
