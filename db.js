// Everything lives in this phone's browser storage. Audio is kept as one-second pieces of 16-bit sound,
// written while recording, so a take survives the app being closed or crashing partway through.

const opening = new Promise((resolve, reject) => {
  const request = indexedDB.open('riffbook', 1);
  request.onupgradeneeded = () => {
    request.result.createObjectStore('songs', { keyPath: 'id' });
    request.result.createObjectStore('takes', { keyPath: 'id' });
    request.result.createObjectStore('audio'); // key: [take id, piece number]
  };
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

async function run(stores, mode, work) {
  const db = await opening;
  return new Promise((resolve, reject) => {
    const tx = db.transaction(stores, mode), request = work(tx);
    tx.oncomplete = () => resolve(request?.result);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}
const pieces = id => IDBKeyRange.bound([id, 0], [id, Infinity]);

export const all = store => run(store, 'readonly', tx => tx.objectStore(store).getAll());
export const put = (store, value) => run(store, 'readwrite', tx => tx.objectStore(store).put(value));
export const putAudio = (id, n, buffer) => run('audio', 'readwrite', tx => tx.objectStore('audio').put(buffer, [id, n]));
export const getAudio = id => run('audio', 'readonly', tx => tx.objectStore('audio').getAll(pieces(id)));
export const deleteSong = id => run('songs', 'readwrite', tx => tx.objectStore('songs').delete(id));
export const deleteAudio = id => run('audio', 'readwrite', tx => tx.objectStore('audio').delete(pieces(id)));
export const deleteTake = (id, layerIds = []) => run(['takes', 'audio'], 'readwrite', tx => {
  tx.objectStore('takes').delete(id);
  for (const audio of [id, ...layerIds]) tx.objectStore('audio').delete(pieces(audio));
});
// Takes a recording off the list but leaves its sound, in case it is wanted back.
export const shelve = id => run('takes', 'readwrite', tx => tx.objectStore('takes').delete(id));
// Puts a recording back at another level, all of it or none. take: the take that holds it, saved along with it.
export const putLevel = (take, id, parts) => run(['takes', 'audio'], 'readwrite', tx => {
  tx.objectStore('audio').delete(pieces(id));
  parts.forEach((part, n) => tx.objectStore('audio').put(part.buffer, [id, n]));
  tx.objectStore('takes').put(take);
});
// Stores an edited take with all its sound in one go. replaced: the ids of the take it stands in for and its layers.
export const storeEdit = (take, sounds, replaced) => run(['takes', 'audio'], 'readwrite', tx => {
  const audio = tx.objectStore('audio'), second = Math.round(take.sampleRate);
  for (const { id, samples } of sounds) for (let at = 0, n = 0; at < samples.length; at += second, n++) audio.put(samples.slice(at, at + second).buffer, [id, n]);
  tx.objectStore('takes').put(take);
  if (replaced) { tx.objectStore('takes').delete(replaced[0]); for (const id of replaced) audio.delete(pieces(id)); }
});
