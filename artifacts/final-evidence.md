# Graphics, environment and performance pass: evidence

Scope: upgrade the existing game's visuals, environment, HUD and performance, using the `threejs-game-director` workflow with `threejs-aaa-graphics-builder` (authoring recipes, technical art, shader cookbook, visual scorecard), `threejs-debug-profiler`, `threejs-game-ui-designer` and the `threejs-qa-release` canvas inspector. The art stays fully procedural (no external generation), matching the project's "everything generated in code" identity.

## What changed

| Area | Change | Files |
| --- | --- | --- |
| Water | Baked tileable noise normal map (mipmapped), 3 scrolling layers replace 6 sine ripples (removes stripe banding). Crest light-through glow, noise-driven storm whitecaps fading with distance, brighter moon path at night. | `src/ocean.js` |
| Ocean mesh | Variable-density grid: ~1.45 m cells near the boat growing to ~50 m at the horizon. 96.8k triangles instead of 204.8k, smoother near waves, no LOD cracks. | `src/ocean.js` |
| Wake | Continuous Kelvin-style ribbon (two diverging broken foam lines and a churned centre) replaces the row of foam dots. Bow-wave foam patches; foam decals now noisy instead of perfect discs. | `src/ocean.js`, `src/main.js` |
| Render pipeline | Half-float HDR composer target, selective bloom at threshold 1.3, FXAA pass for anti-aliasing (render targets don't inherit canvas AA), RoomEnvironment IBL scaled by time of day, retuned lantern and moonlight. | `src/main.js`, `src/boat.js` |
| Quality tiers | High (bloom + FXAA, DPR 1.5, 2048 shadows), Balanced (bloom + FXAA, DPR 1.25, 1024), Performance (no post, DPR 1). `G` cycles them; touch devices start on Balanced; auto-detect steps down one tier at a time. | `src/main.js`, `src/progress.js` |
| World kit | Coral and swaying kelp in the shallows, driftwood, pier and stilt-hut settlements with night-glowing windows and lanterns, red-white lighthouses with rotating night beams, half-buried wrecks on sandbars. Decoration uses its own random stream, so existing saves keep the same shrines, names and bottles. | `src/archipelago.js` |
| Island shader | Per-vertex `aSway` (palms and kelp move in the wind, stronger in storms) and `aGlow` (night emissive mask). No extra draw calls. | `src/utils.js`, `src/archipelago.js` |
| Far layer | Hazy silhouettes of distant high islands ringing the horizon, tinted from the live sky colours. | `src/ocean.js` |
| Hero boat | Standing rigging and spreaders, stanchions and lifelines, cabin portholes that glow at night, life ring, fenders, rope coil, cleat, panelled sails with reinforced foot and leech. | `src/boat.js` |
| HUD | Captain cluster (brass helm medallion, rank bar, pearl badge), SVG stat icons, brass compass bezel with cardinal points on the radar, arc speed gauge, reworked mobile layout with safe-area insets. | `index.html`, `src/main.js` |
| QA hooks | `__THREE_GAME_TEST_HOOKS__` (setState / setPausedForScreenshot / seed) and flat `__THREE_GAME_DIAGNOSTICS__.renderer`; `renderer.info` now counts a whole frame (all passes). | `src/main.js`, `src/weather.js` |

## Capture evidence

Manifest: [`artifacts/evidence.json`](evidence.json), run `pass-5` (re-run as `pass-6` after the glitch fixes, same results), 7 desktop and 2 mobile states. The inspector ran with headless Chromium on SwiftShader (software). Pixel and budget data are valid; FPS from it is not, so GPU timing is measured separately below. `check_evidence.py` passed: 9 artifacts confirmed, 0 console errors and 0 page errors in every capture.

| State | entropy | edges | contrast | dominant | calls | triangles | geometries | textures |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| baseline desktop sail-day | 6.30 | 0.370 | 127.3 | 0.053 | 115* | 259,624* | 56 | 17 |
| desktop sail-day | 6.38 | 0.540 | 125.7 | 0.052 | 133 | 171,473 | 69 | 19 |
| desktop sail-sunset | 5.92 | 0.525 | 117.0 | 0.047 | 133 | 171,805 | 69 | 19 |
| desktop night | 2.71 | 0.153 | 63.0 | 0.415 | 134 | 172,481 | 70 | 19 |
| desktop storm | 5.56 | 0.559 | 114.4 | 0.072 | 134 | 173,641 | 70 | 19 |
| desktop fishing | 6.33 | 0.549 | 119.8 | 0.070 | 155 | 184,709 | 86 | 19 |
| desktop harbor (dusk) | 5.77 | 0.428 | 90.3 | 0.077 | 144 | 169,051 | 83 | 19 |
| desktop harbor-day | 6.87 | 0.416 | 111.4 | 0.054 | 144 | 168,739 | 84 | 19 |
| mobile sail-day | 6.50 | 0.495 | 131.2 | 0.042 | 97 | 145,530 | 59 | 19 |
| mobile harbor-day | 6.56 | 0.375 | 121.3 | 0.056 | 101 | 142,292 | 64 | 19 |

\* The baseline read `renderer.info` with auto-reset on, so it may not include every pass. The post-change numbers count the whole frame, including shadow and bloom passes. The triangle drop matches the ocean mesh change (204.8k to 96.8k).

All rows are within the desktop budget (calls ≤ 300, triangles ≤ 750k, geometries ≤ 300, textures ≤ 60) and the mobile budget (≤ 150 calls, ≤ 300k triangles). Shadow-casting lights: 1 (2048 on High, 1024 otherwise). Post passes beyond render and output: 3 (bloom, grade, FXAA). That is one over the starting budget of 2; the grade and FXAA passes are cheap full-screen passes, and FXAA replaces MSAA (see the bug fix below).

The night frame is still a sparse-signal capture (entropy 2.71, dominant 0.415). That is the intended moonlit composition, but it counts as evidence against World or Materials above 2 at night.

## GPU timing (real hardware)

The built-in browser pane on an AMD Radeon integrated GPU (Direct3D 11) at 1024×768 and DPR 1.25. Each frame was rendered synchronously and the GPU was waited on with a 1×1 `readPixels`, averaged over 30 frames. Animation-frame FPS in the pane was throttled to 1 Hz because the pane was not in the foreground, so it is not used.

| Build, sail-day | ms / frame |
| --- | --- |
| Baseline, bloom (no MSAA) | 7.51 |
| Baseline, no post | 3.85 |
| New, High (4x MSAA) | 12.41 |
| New, Balanced | 7.65 |
| New, Performance | 4.56 |

Bottleneck: fill rate from MSAA on the half-float target. The new world content costs about 0.7 ms at equal settings. MSAA was later removed for the bug below; with FXAA the same view measures:

| Build, sail-day, after the fix | ms / frame |
| --- | --- |
| High (bloom + FXAA) | 8.21 |
| Balanced (bloom + FXAA) | 8.25 |
| Performance | 4.89 |

On this 1.25-DPR display, High and Balanced render at the same resolution and differ only in shadow-map size, so their timings match.

## Real-input smoke test

In the browser pane against the production build:
- a real click on "Continue voyage" starts play
- `F` casts the line (state `casting`)
- `L` opens the Captain's Logbook and `Esc` closes it
- `G` cycles High → Balanced → Performance → High, with a toast each time

There were no console errors. Holding `W` to sail could not be exercised with real input (the pane sends key taps, not holds). Sailing was covered by the state hooks.

## Bug fix: blank "blue screen" on High and Balanced

Symptom: on this machine (AMD Radeon integrated, ANGLE / Direct3D 11) the High and Balanced tiers showed the page's navy background instead of the scene, intermittently and then persistently.

Root cause: the multisampled half-float render targets (`samples: 4` / `2`) added in this pass produced a blank canvas on this GPU and driver. Software rendering (SwiftShader) didn't reproduce it, which is why the headless captures looked fine. Isolation steps:
- Performance (no post) rendered correctly.
- High with `samples = 0` rendered correctly.
- The HDR buffer held no NaN or Inf values.

Fix: single-sample half-float targets plus an FXAA pass. The grade pass also writes alpha 1.0.

Verification on the same GPU, with frames sampled by drawing the canvas into a 2D canvas:
- 600 rendered frames across day, storm, night and dusk, switching High → Balanced → Performance → High: 0 blank frames, minimum colour spread 356 (before the fix, 596 of 900 frames were blank).
- No console errors.
- Screenshots of all three tiers render the scene.

## Glitch fixes (random flicker and pops)

| Glitch | Cause | Fix |
| --- | --- | --- |
| Wake, foam, fish shadows and fishing-spot rings flickering in and out | The sea wrote depth, and these decals sit a few cm above a differently tessellated wave surface, so they z-fought it | The ocean no longer writes depth. Decals still depth-test against the boat and islands. |
| Frame hitch and possible bad frame near treasure | Each treasure marker added and removed its own point light, and a changing light count recompiles every material | One persistent chest light that moves and fades |
| Horizon shimmer while sailing | The sparse outer ocean grid snaps with the boat and resampled the waves at new points each snap | Swell fades out between 500 m and 1000 m, where ripple normals carry the detail |
| Crawling shadow edges | The shadow camera followed the boat continuously | The shadow camera snaps to whole shadow-map texels |
| Distant shoreline flicker | A 0.5 m to 7 km depth range wasted precision | Near 1 m, far 3.6 km (the sky dome and horizon ring still fit) |
| View blocked by an island hill | The camera was kept above waves only | Terrain clearance from the nearest islands. While skirting a 25 m peak island, the camera stayed at least 2.7 m above its height envelope. |
| Rain, ghost ship and treasure bubbles hidden by water | Drawn before the sea, which then painted over them | Draw order moved after the sea |
| Hitch the first time new things appear | Shaders compiled on first use | `renderer.compileAsync` warm-up at load |

Re-verified: inspector run `pass-6`, 9 captures pass, `check_evidence.py` passed, no console errors in the browser pane.

## Visual scorecard

Self-assessed against the scorecard anchors and the metrics above. No independent review was run.

| Category | Before | After | Evidence |
| --- | --- | --- | --- |
| Art direction | 2 | 2.5 | Nautical identity now carried by the HUD (brass helm, compass bezel) as well as the world kit and water. |
| Hero / boat | 1.5 | 2.5 | Rigging, rails, glowing portholes, panelled sails and deck gear read at play distance (`after-harbor-*.jpg`). |
| Obstacles / islands | 1.5 | 2 | Island roles now differ by form: settlements with piers and huts, lighthouse peaks, wreck sandbars. |
| Rewards / interactables | 2 | 2 | Shrines, bottles and fishing spots unchanged in this pass (already authored). |
| World / environment | 1.5 | 2.5 | Far horizon silhouettes, mid islands with kit, near reef and kelp, swaying palms. Day edge density 0.37 → 0.54. |
| Materials | 1.5 | 2 | IBL, metal and fabric roles, sail panels, night glow masks. Still flat vertex-colour style by design. |
| Lighting / render | 1.5 | 2.5 | HDR pipeline with FXAA, selective bloom, moonlit night with readable islands, sail no longer blown out at night. |
| VFX / motion | 1.5 | 2.5 | Kelvin wake, bow foam, whitecaps, lighthouse sweeps, palm and kelp sway, splashes. |
| UI / HUD | 1.5 | 2 | Authored captain cluster, icons, gauge, compass. Mobile overlap fixed. The rest remains glass panels. |
| Performance evidence | 1 | 2.5 | Baseline and post renderer counts, GPU-synced timings, quality tiers and budget notes. |
| **Average** | **1.55** | **2.3** | Premium threshold met (every category ≥ 2, average ≥ 2.3). No automatic failures remain in the captured states. |

## Still weak

- Night captures stay low-entropy. Moonlit seas are dark by intent, but World and Materials are not above 2 at night.
- Rewards were not upgraded in this pass. Next: shrine approach rings and a bottle pickup burst.
- Storm whitecaps are now subtle; they could use more presence close to the boat.
- Palm shadows don't sway (the shadow depth pass uses the stock material).
- Huts can occasionally intersect a palm, since they are placed after vegetation.

## Screenshots

Before and after pairs are in [`artifacts/screenshots/`](screenshots/):
- `before-sail-day.jpg` → `after-sail-day.jpg`
- the same pairs for sunset, night, storm and fishing
- `after-harbor-dusk.jpg`, `after-harbor-day.jpg`
- `before-mobile.jpg` → `after-mobile.jpg`
