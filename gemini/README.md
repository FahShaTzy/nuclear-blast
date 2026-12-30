# 20 Versions of a Nuclear Blast — All Code

**Built 100% procedurally by Gemini 4 Carbon (High)** — zero external images, 3D models, textures, or audio files. Everything is generated in real time using HTML5 Canvas 2D, WebGL2 (GLSL ES 3.00), and the Web Audio API.

## Overview

Every second (from Version 1 to Version 20) upgrades the fidelity of a desert nuclear detonation sequence:

| Version | Feature Added | Era / Engine |
| :--- | :--- | :--- |
| **V1** | Grey Squares (`18x32` monochrome grid) | Canvas 2D Pixel |
| **V2** | + Color (`27x48` palette) | Canvas 2D Pixel |
| **V3** | + A Desert (`48x85` terrain, horizon, road) | Canvas 2D Pixel |
| **V4** | + Pixel Art (`108x192` Bayer dithering, poles, wires) | Canvas 2D Pixel |
| **V5** | + 3D Voxel Art (voxel cubes & dynamic voxel plume) | WebGL2 |
| **V6** | + Low Poly Art (faceted desert, shack, truck, radio tower) | WebGL2 |
| **V7** | + Lighting (directional sun + detonation point light) | WebGL2 |
| **V8** | + Better Shapes (smooth high-detail Mojave terrain, 450 rocks, Joshua trees) | WebGL2 |
| **V9** | + Textures (procedural cracked clay, rusted tin, painted wood, blast sign) | WebGL2 |
| **V10** | + Shadows (real-time shadow map + V10–V11 portal wipe) | WebGL2 |
| **V11** | + Realistic Sky (Rayleigh sky, horizon haze, dusk stars) | WebGL2 |
| **V12** | + Volumetric Cloud (54-step raymarched pyroclastic cloud + skirt) | WebGL2 |
| **V13** | + Volumetric Lighting (firelit inner glow & warm ground scattering) | WebGL2 |
| **V14** | + Better Ground (multi-biome cracked playa, wet puddle Fresnel reflections) | WebGL2 |
| **V15** | + Dust Storm (depth-aware blowing desert dust & debris haze) | WebGL2 |
| **V16** | + Inner Fire (blackbody thermal core radiating inside the stem & cap) | WebGL2 |
| **V17** | + Better Lighting (ACES filmic tone mapping & dynamic bloom) | WebGL2 |
| **V18** | + Real Camera (chromatic aberration, lens vignette, film grain) | WebGL2 |
| **V19** | + Shockwave (expanding Wilson condensation ring & pressure distortion) | WebGL2 |
| **V20** | **Wait for the sound.** (Countdown `3-2-1`, distance meter, Mach shockwave & rigid-body destruction) | WebGL2 + Web Audio |

## Controls & Deep Links

- **Play / Pause:** `Space` or dock button
- **Jump to any version:** Click any of the 20 pills (`1`–`20`) at the top
- **Restart:** `R`
- **Lock / Loop Version:** `L`
- **Toggle 9:16 Reel / 16:9 Widescreen:** `F`
- **Mute / Unmute:** `M`
- **URL Parameters:** `?v=1..20`, `&t=<seconds>`, `&lock=1`, `&pause=1`, `&autostart=1`, `&aspect=wide`

## Running Locally

Serve `gemini/` over any static HTTP server (e.g., `python -m http.server 8765`) and open `http://127.0.0.1:8765/` in a WebGL2-capable browser.
