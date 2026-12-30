# Music Teachers Helper

A web app for guitar teachers: the week's lessons, notes, homework, songs, payments and chord diagrams. Plain HTML, CSS and JavaScript with no build step. Separate from Riffbook: it shares no code or saved data with it.

- Run: `python3 -m http.server -d music-teachers-helper`, then open http://localhost:8000
- Test: `node --test music-teachers-helper/tests/core.test.mjs`

Everything is saved in the browser on one device. There is no account and no server, so backups are made by hand in Settings.

- `core.js`: dates, lessons, money, chord names, backups. No page or storage.
- `app.js`: the screens and saving.
- `sw.js`: offline use. Add new files to its list.
