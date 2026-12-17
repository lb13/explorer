# Audio asset library and contribution workflow

This project currently generates its ambience with Web Audio in `audio.js`. This document defines how to add recorded sounds without turning the public repository into a redistributable sound-effects pack.

## Non-negotiable rules

1. **No audio enters the game until its exact file, source, licence and intended use are recorded.** "Royalty free" is not a licence by itself.
2. Keep original downloads and licence evidence in the asset owner's private/local source archive. Do not commit Sonniss bundle WAVs, ZIPs, or extracted source files to this public repository.
3. Never send Sonniss-licensed source audio to an AI system for analysis, transcription, classification, generation, or training. The GDC Bundle licence expressly prohibits AI/ML use. Claude can work from this document, approved metadata, and code; a human must listen to and select those recordings.
4. Sonniss GDC sounds may be used in a finished game when synchronised with the game, but may not be supplied as standalone sound effects or as a sound library/asset pack. Do not expose a raw sound file as a download or build a soundboard/sample service.
5. Do not assume that a clip is appropriate because its filename sounds right. Listen to the complete recording, check for speech/music/artefacts, choose a usable in/out range, and test it in the game mix.
6. Preserve the exact licence version and download date. If a licence changes, do not silently apply the new terms to older downloads or vice versa.

## Current game audio direction

The existing `audio.js` is a procedural Web Audio soundscape. Its synthetic birds and owl are placeholders, and earlier procedural footsteps were removed because they sounded clap-like. Recorded clips should replace only the weak elements; retain the existing procedural weather/wind/water layers until recorded replacements are approved.

Priority order:

- **Campfire:** one seamless low-level bed of small wood crackles; a second quieter ember/coal texture; sparse one-shot pops and occasional log shifts. Avoid a constant loud roar. Campfire audio must be local to the fire, not global.
- **Footsteps:** separate, varied single-step or short-sequence clips for grass, leaf litter, mud, gravel, rock, sand and shallow water. Use stride timing from player movement; never play a continuous loop of steps.
- **Wildlife:** natural owl calls (species-appropriate, not a tonal beep), varied woodland birds, distant crow/raven, woodpecker; later fox/deer vocalisations only if authentic and useful.
- **Biome ambience:** woodland, heath/moor, wetland, alpine wind, river, coast/surf, rain on foliage, insects. Use longer seamless beds with slow crossfades and avoid stacking competing full-range recordings.
- **Foley extras:** branches/leaf movement, clothing/gear rustle, firewood handling, water edge and wading details.

## Sonniss GDC 2026: first-pass shortlist

Official bundle: https://gdc.sonniss.com/  
Track list: https://docs.google.com/spreadsheets/d/1MkoGwA6FfgNXhye9wLnY0gNLvjEp4H2iYXM1YxMI6Qs/edit?usp=sharing  
Licence: https://sonniss.com/gdc-bundle-license/

The public track-list rows inspected so far identify these candidates:

| Candidate | Listed file / library | Intended evaluation | Status |
| --- | --- | --- | --- |
| Fire crackle | `FIRECrkl_Fire Crackling, Popping, Witch's Cauldron_344 Audio_Haunting Ambiences Vol 5.wav` — 344 Audio, *Haunting Ambiences Vol. 5* | Listen for a believable small wood fire. "Witch's Cauldron" in the filename may indicate a designed/fantasy treatment; do not assume it suits a natural campfire. | Candidate only; human audition required |
| Woodland bed | `AMBSubn_Ambience, Forest Crickets, Birds, Connecticut 02_344 Audio_East Coast America.wav` — 344 Audio, *East Coast America Vol. 1* | Evaluate as a distant forest ambience layer; check regional character, bird species, loop seam and whether it clashes with the game's existing dawn chorus. | Candidate only; human audition required |

The track-list page is a large spreadsheet and the browser-visible portion is incomplete. I have **not** verified the full bundle for footsteps, owl calls, water, or further fire recordings. Treat those as search targets, not as confirmed included assets. Do not invent filenames or infer that an asset exists from a category.

### Bundle licence summary (GDC Bundle EULA v2.0, effective 27 Aug 2026)

The licence grants worldwide, non-exclusive, royalty-free use in personal and commercial projects, without attribution. It permits editing and synchronised reproduction in games and interactive projects. It prohibits selling or supplying the sounds as standalone files, including as a sound-effects library, asset pack, SDK or project template. It also expressly prohibits AI/ML training and use.

The licence says team members working on the licensee's project may share the sounds within that team. It does **not** give blanket permission to publish the source files in a public repository. Because this repository is public, keep the Sonniss source files out of Git and keep Claude's work limited to code and human-approved metadata; do not upload the recordings to Claude. The game must use the sounds only as synchronised game audio, not expose them as a separate download/library. If that boundary is unclear for the intended web deployment, obtain written clarification from Sonniss before shipping.

This is a practical summary, not legal advice. The downloaded licence and the version in force on the actual download date control.

## Adding an asset: request-to-release pipeline

### 1. Request

Create an issue using the **Audio asset request** template. Include the gameplay context, sound role, desired realism, biome/time/weather/campfire conditions, whether it loops or is a one-shot, and any reference description. Do not attach copyrighted audio unless its licence expressly permits sharing with the project team and the recipient/tool.

### 2. Source and rights check

A human curator finds candidate recordings and records:
- exact original filename and library/creator;
- source URL and download date;
- licence name, version, URL and a saved local copy or evidence;
- allowed commercial use, modification, attribution and team-sharing terms;
- any AI-use restrictions;
- whether the asset may be bundled in the public web game and whether direct file access would breach the licence.

Reject unclear, non-commercial-only, no-derivatives, or incompatible assets. Prefer CC0 or a clear commercial game licence. For CC-BY, preserve the required attribution. Never assume "free download" means free commercial use.

### 3. Human audition and edit

A human listens to the original and selects the best take/range. Record the chosen in/out points and any processing. Avoid aggressive noise reduction or pitch shifting that damages realism. Make seamless loops only where the source supports it; crossfade loop points and test for repeated patterns.

Recommended delivery formats:
- source/master: WAV, preserve original sample rate and bit depth;
- web delivery: OGG Vorbis for compact ambience/foley; optionally MP3 fallback only if browser testing shows it is needed;
- mono for point-like positional sounds where appropriate; stereo for environmental beds;
- normalize sensibly, but do not peak-normalize every layer to the same loudness.

Do not convert or process Sonniss assets in an AI service. Human-operated local tools are the safe route under the stated AI prohibition.

### 4. Register before integration

Add an entry to `assets/audio/manifest.json` only after the licence and human audition are complete. Required fields:
- stable `id`, `category`, `description`;
- `file` (project-relative runtime path), `kind` (`loop` or `oneShot`);
- `source`, `creator`, `originalFilename`, `downloadedAt`;
- `license`, `licenseVersion`, `licenseUrl`, `attribution`;
- `humanAuditioned`, `approvedForGame`, `notes`.

For any licence that forbids AI use, set `aiToolAccess` to `"prohibited"`; do not pass the recording to Claude. The manifest is metadata, not a substitute for the licence.

### 5. Integrate

Claude may:
- implement the audio loader/mixer and call sites;
- use the manifest metadata and stable IDs;
- add spatial attenuation, distance filtering, biome/time/weather selection, random variation, cooldowns and crossfades;
- add tests and update documentation.

Claude must not:
- invent source filenames, licences or approval status;
- claim to have listened to recordings it has not heard;
- use AI-prohibited audio as input;
- add a sound before `approvedForGame` is true;
- expose licensed files through a download button or separate asset browser.

For campfires, use a positional source at the fire's world coordinates. Attenuate with distance, low-pass at range, and avoid identical in-phase loops on every fire. A small number of one-shot pops should be scheduled with random gaps and a per-fire cooldown. Stop/fade the source when the fire is extinguished or unloaded.

For footsteps, trigger from actual travelled distance/stride phase, not frame rate. Select the surface from the ground material/biome, randomise among approved variants, and scale playback rate/volume modestly with walk/run speed.

### 6. Review and release

A human checks:
- the clip is genuinely the described sound and fits the world;
- licence evidence and attribution are complete;
- no loop clicks, harsh peaks, obvious repeats or excessive loudness;
- mobile Safari unlock/playback works;
- audio respects mute, pause, distance and entity lifecycle;
- the public game is not functioning as a standalone sound-effects distributor.

Only then mark `approvedForGame: true` and merge.

## Request status vocabulary

Use exactly one of:
- `requested` — need described, no source checked;
- `sourcing` — candidates being found;
- `rights-cleared` — licence reviewed, not yet auditioned;
- `auditioned` — human listened, not yet integrated;
- `integrated` — code uses it, awaiting in-game review;
- `approved` — human approved for release;
- `rejected` — unsuitable or rights unclear.

Never treat a status as implied by the presence of a file.
