# Explorer

A browser-based, first-person open-world exploration prototype. The current environment is a roughly 3.2 km temperate wilderness of wooded ridges, open meadows, rocky outcrops, a living river, and roaming wildlife.

The direction is naturalistic scale and atmosphere inspired by classic open-world immersion (quiet exploration, changing light, living landscape) rather than combat or objectives.

## Features

- Procedural rolling terrain with mountain ranges, valleys and seven biomes, rendered at ~2 m detail around the player
- A river carved into the land along its whole course, with banks and a gorge where it crosses the northern range
- An eastern coast whose beach shelves into the sea, with surf along the waterline
- Physically placed sun and moon driven by your device's clock **and date**: day length changes with the seasons, the moon shows its real phase, and the stars wheel around the pole
- Gradient sky, sun disk and halo, and height-based aerial haze shared by every surface, so distant ridges fade into the horizon and valleys hold mist
- Dense wind-blown grass around the player, coloured by the land beneath it
- Instanced woodland (oak, birch, pine, broadleaf), shrubs, ferns, rocks and biome plants, with soft canopy shading and backlit leaves
- Water that reflects the sky and glints in the sun
- Biome-aware wildlife (deer, foxes, hares, birds)
- Smoothed walking with momentum, slope and wading resistance, stride-matched head-bob and landing dip
- Stamina-based sprinting, compass, time-of-day HUD, torch, procedural ambient audio
- Desktop (WASD + mouse) and touch controls; device-aware rendering for mobile

## Code layout

| File | Purpose |
| --- | --- |
| `index.html` | World generation (terrain, river, coast, vegetation placement), player, HUD, main loop |
| `atmosphere.js` | Sun/moon/star positions, sky dome, shared fog and scattering, light colour script |
| `terrain-detail.js` | ~2 m terrain around the player (wrap-around height texture), blended into the coarse 13 m terrain |
| `grass-field.js` | GPU grass that follows the player, placed from baked terrain textures |
| `render-utils.js` | Spatial chunking and draw-distance culling for instanced meshes; foliage shading |
| `tree-assets.js`, `biome-assets.js`, `environment-assets.js` | Instanced vegetation and props |
| `wildlife.js`, `audio.js` | Animals and procedural sound |

The world is seeded: generation uses a fixed random sequence and the original analytic terrain height, so every tree and rock stays in the same place between visits. After generation, objects are settled onto the rendered ground.

Add `?debug` to the URL to expose `window.__explorer` (scene, camera, renderer and height functions) in the browser console; set `window.__explorer.flyHeight = 100` to hover above the ground.

## Run locally

Open `index.html` through a local static web server. The page imports Three.js as an ES module from jsDelivr, so an internet connection is required.

## Publish with GitHub Pages

1. Open the repository's **Settings**.
2. Select **Pages** in the left-hand sidebar.
3. Under **Build and deployment**, choose **Deploy from a branch**.
4. Select branch **main** and folder **/(root)**, then save.
5. After GitHub finishes publishing, the game should be available at:

   https://lb13.github.io/explorer/

## Controls

- **Desktop:** WASD / arrow keys to move, mouse to look, Shift to run (uses stamina), Space to jump. Click the start button to capture the mouse; press Escape to release it.
- **Touchscreen:** left joystick to move, drag on the right side to look, RUN and JUMP buttons.

## Project direction

The repository is named `explorer` so additional environments and biomes can be added over time. The intended visual direction is naturalistic scale and proportions with simplified, stylised 3D rendering and a strong sense of place and light.

## Notes

- This is still an early prototype, not a finished game.
- The scene is generated procedurally in the browser.
- Performance and controls may vary by device.
