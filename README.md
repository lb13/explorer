# Explorer

A browser-based, first-person open-world exploration prototype with a roughly 1.8 km square woodland environment. The first environment is a temperate woodland landscape with rolling ground, a winding animated river, dense trees, shrubs and shoreline stones. The player collides with tree trunks and rocks.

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

- **Desktop:** WASD / arrow keys to move, mouse to look, Shift to run, Space to jump. Click the start button to capture the mouse; press Escape to release it.
- **Touchscreen:** left joystick to move, drag on the right side to look, RUN and JUMP buttons.

## Project direction

The repository is named `explorer` so additional environments and biomes can be added over time. The intended visual direction is naturalistic scale and proportions with simplified, stylised 3D rendering.

## Notes

- This is an early prototype, not a finished game.
- The scene is generated procedurally in the browser.
- Performance and controls may vary by device.
