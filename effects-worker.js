import { applyEffects } from './effects.js';
import { finish, levelFor } from './master.js';
onmessage = ({ data: { samples, rate, fx, last, sides, aim, job } }) => {
  try { if (aim) return postMessage({ job, gain: levelFor(samples, rate, aim) }); const { sound, report } = last ? finish(samples, rate, last, sides) : { sound: applyEffects(samples, rate, fx) }; postMessage({ job, sound, report }, [sound.buffer]); } catch (error) { postMessage({ job, error: String(error) }); }
};
