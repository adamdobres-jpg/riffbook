// Live Lyrics: writes down what is sung or spoken, using the browser's own speech recognition.
const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;

export const canListen = () => !!Recognition;
// patient: waits through any length of silence, as there is in a song.
// onLine(text): a finished line. onPartial(text): the words so far. onEnd(problem): 'unavailable', 'blocked', 'offline', 'quiet' or nothing.
export function listenForLyrics({ onLine, onPartial, onEnd, patient }) {
  if (!Recognition) { onEnd('unavailable'); return null; }
  let ended = false, stopped = false, problem = '', heard = false, restarts = 0, session, partial = '';
  const finish = reason => { ended = stopped = true; onPartial(''); onEnd(reason); };
  function begin() {
    session = new Recognition();
    session.lang = navigator.language || 'en-US';
    session.interimResults = true;
    // Android repeats itself when asked to run on, so there each phrase is a session of its own.
    session.continuous = !/Android/.test(navigator.userAgent);
    let written = 0;
    session.onresult = ({ results }) => {
      partial = '';
      for (let i = written; i < results.length; i++) {
        const text = results[i][0].transcript.trim();
        if (text) { heard = true; restarts = 0; }
        if (results[i].isFinal && i === written) { written++; if (text) onLine(text); } else partial += (partial && ' ') + text;
      }
      onPartial(partial);
    };
    session.onerror = ({ error }) => {
      if (error === 'service-not-allowed' || error === 'language-not-supported') problem = 'unavailable';
      else if (error === 'not-allowed') problem = 'blocked';
      else if (error === 'network') problem = 'offline';
      else if (error === 'audio-capture') problem = 'blocked';
    };
    session.onend = () => {
      // Safari can end without finishing its last phrase.
      if (partial) { onLine(partial); partial = ''; }
      if (problem) return finish(problem);
      if (stopped) return finish(heard ? '' : 'quiet');
      // It gives up after a silence. Carry on until told to stop, unless nothing is coming.
      if (++restarts > 4 && !patient) return finish(heard ? '' : 'quiet');
      setTimeout(() => { if (stopped) finish(heard ? '' : 'quiet'); else begin(); }, 150);
    };
    try { session.start(); } catch (error) { console.error(error); problem = 'unavailable'; finish(problem); }
  }
  begin();
  if (ended) return null;
  return { stop() { if (stopped) return; stopped = true; session.stop(); }, abandon() { stopped = true; onLine = onPartial = onEnd = () => {}; session.abort(); } };
}
