# Paper Sky

Fold one sheet of paper, then let go and watch.

- **Fly it:** fold a Paper Dart, a Long Glider, a Nakamura Lock, a Bulldog Dart, a Hammerhead, a Loop Stunt or anything you like (each classic has its own guided folds and finishing touches, and flies the way its shape makes it fly), then fold it in half and fold the wings down right on the desk (where you put the wing crease is the keel), set the finishing touches (keel, wing angle, tail bend), pick the weather and throw it from a 52 m city tower, the Eiffel Tower (115 m deck), the Empire State Building (320 m) or the Burj Khalifa (452 m). Third-person chase, side and tower cameras, plus a wide camera close behind the craft that shows its body and any motor taped on.
- **Float it:** fold a Paper Boat (or anything else) and set it down on the city canal, Amsterdam's canals, Milan's Navigli or a park pond. Paper soaks, water seeps in, waves and gusts rock it, and sooner or later it sinks.
- **Your garage:** after a test, save the design by name. The garage lists every saved design with a little top view and its best result: fly or float it again, copy it to change it and save it under a new name, rename or delete it. Designs are kept on the device (localStorage) as the list of folds, so loading one folds a fresh sheet the same way.
- **Launch spots:** each spot is its own stylized low-poly scene with its own height, wind (higher decks are windier and the air thinner), current and water, and keeps its own best results.
- **Arabic first, English too:** new players start in Arabic; a language switch on the home screen and in Settings, and a saved choice wins. Arabic turns the whole interface right to left.
- **Straight folds by hand:** while you drag, the point you drop the paper on settles on the nearest 5% of the sheet's width and height (50% is the centre). Near the paper's edges, corners and earlier creases those win over the 5% steps, so a corner lays exactly along an edge. The wing crease on every 5% of the width. Faint pencil marks around the sheet show the steps while you drag.
- **Motor (optional):** tape a tiny DC motor with a propeller (6 mm, 31 mm prop, about 7 g of push on a fresh cell) and a LiPo battery (20, 50 or 100 mAh) to the plane or the boat: one or two motors, on the nose, middle or tail. The kit adds weight and moves the balance point; push falls as the craft speeds up and as the battery runs down, so the battery size sets how long it runs. Two motors spin opposite ways so their twist cancels; one motor rolls the craft a little. Light (60 g/m²), printer (80) or card (160) paper changes the weight and how fast it soaks.
- **Tape holds it on:** each part is held by 1 to 3 strips of tape. Thick folds under the tape hold better than a single layer; the motor's shaking, its pull and every knock loosen it, and a part that comes loose falls off (the plane gets lighter and its balance shifts). A tractor prop snaps if the plane hits a wall nose first. On the water, splashes, rain and water inside the hull wet the tape and the parts: a wet motor fizzles out and a wet battery shorts, and you hear it. The prep screen says if the tape looks too weak.
- **People in the city:** walkers stroll the pavements and quays. When a plane flies close they look round and shout; if it hits one it bounces off and they shout louder. People by the water watch a boat go past, point and jump. A few friends stand with you at the launch spot, cheer the throw and the landing, and the Friends camera keeps them in the picture. Ibises wander by the water and rabbits on the grass.
- **Nature:** hills, mountains or desert dunes on the horizon, bushes and grass on the lawns, reeds, rocks and mixed trees round the pond.
- **No control after the throw.** How it flies or floats comes only from your folds and the environment: wind speed and direction, gusts, gravity (Earth, Mars, Moon), air, canal current and rain.

Built the same way as Dust Rally: Vite + TypeScript + three.js, the city procedural, music and sounds made live with Web Audio, installable as a PWA. The people, animals and nature are low-poly models from Gobkit's free packs (CC0, public domain; see `public/models/LICENSE.txt`), trimmed for phones: a place loads five characters (about 250 KB each) and one 52 KB nature file, on demand and cached for offline play.

## How it works

| Folder | What |
|---|---|
| `src/fold/` | Flat-fold paper engine: each piece keeps its original polygon and a 2D transform; a fold brings point A onto point B and flips every layer on A's side over the crease, on top (or, with "Fold: top flap", only the flap you grabbed and whatever lies on it). `wings.ts` folds the sheet in half and the wings down in 3D. Recipes are lists of A→B folds; a drag near the guided fold snaps to it. |
| `src/sim/plane.ts` | The folded sheet becomes a plane (centre fold, wing folds at the keel, dihedral, tail bend). Each patch of paper is a flat plate with lift and drag; a 6-DOF rigid body is stepped every millisecond. Nose-heavy, tail-heavy or lopsided folds fly the way they are folded. |
| `src/sim/boat.ts` | How close the fold is to a paper boat sets the hull and how fast it leaks; the paper soaks over time, rolls on waves, drifts with wind and current and bumps the canal walls. |
| `src/sim/motor.ts` | The motor kit: part weights, battery run time, push against speed and charge, tape grip (strips, layers, paper, wetness) and the part states (running, loose, prop broken, wet, battery flat). |
| `src/sim/env.ts` | Weather presets and the lab: wind, direction, gusts (seeded, so the same throw gives the same flight), gravity, air density, current, rain. |
| `src/world/`, `src/render/` | The city (towers, avenue, side streets, canal with bridges), day / dusk / night looks, the folding desk and paper meshes. |
| `src/world/crowd.ts`, `src/render/people.ts` | The crowd: where people walk, how they react to the plane or boat (pure and tested), and drawing them with the rigged models and their animations (box stand-ins until a model loads). `src/world/nature.ts` and `src/render/nature.ts` place and draw the nature models. |
| `src/core/` | Music (4 generated tunes), sound effects, settings and best results (localStorage), the garage (`garage.ts`), and the languages (`i18n.ts`, Arabic in `lang-ar.ts`: English text is the key, and a test checks every on-screen text has its Arabic). |

## Develop

```bash
npm install          # once, at the repository root
cd paper-sky
npm run dev          # http://localhost:5173
npm test             # fold engine and physics tests
npm run build        # type-check + production build into dist/
```
