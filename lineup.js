// The sound check: plays a few chirps into the headphones, listens for them at the microphone, and measures how long
// the trip takes. Layers are then moved by exactly that, so that they land where they were played.
import { USUAL_LAG, openMic, micProblem, reportedDelay } from './audio.js';
import { CHIRPS, LONGEST, chirp, measureDelay } from './chirp.js';

const GAP = 0.6;

// Gives back { trip, extra, old }: the whole delay, how much of it the phone doesn't own up to, and how much layers were
// moved by before there was a sound check.
async function listen(progress, stopped) {
  const mic = await openMic(true), { context } = mic;
  try {
    await context.audioWorklet.addModule('capture-worklet.js');
    const node = new AudioWorkletNode(context, 'capture', { channelCount: 1, channelCountMode: 'explicit' }), parts = [], rate = context.sampleRate;
    node.port.onmessage = ({ data }) => { if (data.samples) parts.push(data); };
    const silence = context.createGain();
    silence.gain.value = 0;
    node.connect(silence).connect(context.destination);
    mic.feed(node, context.currentTime + 1.3);
    const wave = chirp(rate), buffer = context.createBuffer(1, wave.length, rate), first = Math.ceil((context.currentTime + 1.4) * rate), sent = [];
    buffer.copyToChannel(wave, 0);
    for (let i = 0; i < CHIRPS; i++) {
      const source = context.createBufferSource(), level = context.createGain(), frame = first + Math.round(i * GAP * rate);
      source.buffer = buffer; level.gain.value = 0.6;
      source.connect(level).connect(context.destination);
      source.start(frame / rate);
      sent.push(frame);
    }
    const end = (sent.at(-1) / rate) + LONGEST + 0.15, began = context.currentTime, limit = performance.now() + 12000;
    while (context.currentTime < end) {
      if (stopped() || performance.now() > limit) return null;
      progress(Math.min(1, (context.currentTime - began) / (end - began)));
      await new Promise(r => setTimeout(r, 60));
    }
    const reported = reportedDelay(context), old = (context.outputLatency || context.baseLatency || 0) - 0.006;
    if (!parts.length) return null;
    const from = parts[0].frame, last = parts.at(-1), heard = new Float32Array(last.frame + last.samples.length - from);
    for (const { samples, frame } of parts) heard.set(samples, frame - from);
    const trip = measureDelay(heard, sent.map(f => f - from), rate);
    return trip === null ? null : { trip, extra: trip - reported, old };
  } finally { mic.close(); }
}

// prefs.lag is that extra, in seconds. after: { label, act(trip, old) }, something to go on to once it has been measured.
export function lineUp({ h, sheet, stepper, prefs, save, after }) {
  let stage = 'ready', trip = 0, old = 0, problem = '', open = true;
  const bar = h('progress', { max: 1, value: 0, 'aria-label': 'Progress' });
  const start = async () => {
    stage = 'busy'; problem = ''; bar.value = 0; draw();
    try {
      const result = await listen(v => { bar.value = v; }, () => !open);
      if (result) { ({ trip, old } = result); prefs.lag = result.extra; save(); stage = 'done'; } else { stage = 'ready'; problem = 'I couldn’t hear the chirps clearly. Turn the headphones up, hold one right against the microphone, and try again.'; }
    } catch (error) { console.error(error); stage = 'ready'; problem = micProblem(error); }
    if (open) draw();
  };
  const draw = sheet('Line up your layers', () => [
    stage === 'done' ? [h('p.measured', {}, h('b.nums', {}, `${Math.round(trip * 1000)} ms`), ' All set.'), h('p', {}, 'That’s how long sound takes to go through these headphones and back. New layers will be moved to match.'), h('p.soft', {}, 'Do this again if you change headphones, above all between wired and Bluetooth.'),
      after && h('button.primary.another', { onclick: e => { e.target.closest('dialog').close(); after.act(trip, old); } }, after.label)]
      : [h('p', {}, 'Headphones play a little late, so layers land late too. This measures by how much.'),
        h('ol.steps', {}, h('li', {}, 'Take your headphones off and turn them up about halfway.'), h('li', {}, 'Hold one earpiece right against the microphone at the bottom of your phone.'), h('li', {}, 'Tap Start and keep still for 6 seconds.')),
        problem && h('p.warn', { role: 'alert' }, problem),
        stage === 'busy' ? bar : h('button.primary.another', { onclick: start }, problem ? 'Try again' : 'Start')],
    stage !== 'busy' && h('details', {}, h('summary', {}, 'Set it by hand'), stepper('Move new layers earlier', Math.round((prefs.lag ?? USUAL_LAG) * 1000), -50, 400, 5, v => { prefs.lag = v / 1000; save(); draw(); document.querySelector('dialog details').open = true; }, v => `${v} ms`)),
  ], () => { open = false; });
}
