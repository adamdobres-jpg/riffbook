# The tape machine's pictures

The pictures in `web/art/` are rendered here in Blender and put together while the app runs, in `web/tape.js`.

Work in a copy of this folder, with a Python 3.13 environment in `v/` that has `bpy`, `shapely`, `numpy` and `pillow`. Make a `parts/` folder, then:

1. `tex.py` draws the meter's card. It also needs Jost as `jost.ttf`.
2. `runparts.sh` renders the machine's parts in each finish.
3. `icons.py part=drum` (then `stick`, `metronome` and `weight`) renders the small pictures.
4. `grade.py` warms the machine's parts and saves them to `web/art/`. The small pictures are cropped and saved the same way.

The tuner: `tunertex.py` draws its card, `runtuner.sh` renders it, and `grade.py` makes the pictures for the app.

The mixer: `parts.py part=fader` (and `tone=red` for the master), `part=pan` (each at `w=320 spp=64`) and `part=flip` (`w=204 spp=48`), then `grade.py`.
