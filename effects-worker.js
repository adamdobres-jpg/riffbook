import { applyEffects } from './effects.js';
import { finish } from './master.js';
onmessage = ({ data: { samples, rate, fx, last, sides, job } }) => {
  try { const { sound, report } = last ? finish(samples, rate, last, sides) : { sound: applyEffects(samples, rate, fx) }; postMessage({ job, sound, report }, [sound.buffer]); } catch (error) { postMessage({ job, error: String(error) }); }
};
