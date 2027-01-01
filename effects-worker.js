import { applyEffects } from './effects.js';
onmessage = ({ data: { samples, rate, fx, job } }) => {
  try { const sound = applyEffects(samples, rate, fx); postMessage({ job, sound }, [sound.buffer]); } catch (error) { postMessage({ job, error: String(error) }); }
};
