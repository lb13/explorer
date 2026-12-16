# Restore index.html

The main `index.html` was accidentally overwritten. Restore it in under a minute:

## Option A — copy from last good commit (recommended)

1. Open this raw file:
   https://raw.githubusercontent.com/lb13/explorer/ffc3e3b4c6fb05c9f7f75cd1bac841e7fb6a1e86/index.html
2. Select all → copy
3. Go to https://github.com/lb13/explorer/edit/main/index.html
4. Select all → paste → Commit changes

## Option B — GitHub UI history

1. https://github.com/lb13/explorer/commits/main
2. Open commit `ffc3e3b` (your restored version)
3. Open `index.html` → Raw → copy → paste into main branch edit

## After restore

`audio.js` and the expanded `tree-assets.js` are already on the repo. Tell Grok the file is restored and the ambient audio wiring can be re-applied in small, careful patches.
