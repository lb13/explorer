# Explorer

A browser-based, first-person open-world exploration prototype. The current environment is a roughly 3.2 km temperate wilderness of wooded ridges, open meadows, rocky outcrops, a living river, and roaming wildlife.

The direction is naturalistic scale and atmosphere inspired by classic open-world immersion (quiet exploration, changing light, living landscape) rather than combat or objectives.

## Features

- Procedural rolling terrain with multiple ridges and a valley
- Animated river with soft banks
- Dense instanced vegetation (broadleaf trees, pines, shrubs, grass, wildflowers)
- Rocks and collision with trees/rocks
- Full day/night cycle with shifting sky, fog, sun colour and intensity
- Simple wildlife (circling birds + wandering deer)
- Stamina-based sprinting, subtle head-bob, compass, and time-of-day HUD
- Desktop (WASD + mouse) and touch controls
- Device-aware rendering for reasonable mobile performance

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
