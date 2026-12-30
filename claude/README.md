# 20 Versions of a Nuclear Blast — All Code

**Built 100% procedurally by Claude Opus 5.5 (High)** — zero external images, 3D models, textures, or audio files. Everything is generated in real time using Three.js (WebGL), procedural canvas textures, custom GLSL shaders, and the Web Audio API.

## Overview

Every version (V1 to V20) upgrades the fidelity of a desert nuclear detonation sequence:

| Version | Feature Added | Engine |
| :--- | :--- | :--- |
| **V1** | Grey Squares (monochrome pixel grid) | Pixelated render |
| **V2** | + Color | Pixelated render |
| **V3** | + A Desert (terrain, horizon) | Pixelated render |
| **V4** | + 3D | Three.js |
| **V5** | + Sunlight | Three.js |
| **V6** | + Textures | Three.js |
| **V7** | + Real Shapes | Three.js |
| **V8** | + Flash | Three.js |
| **V9** | + Real Smoke | Three.js |
| **V10** | + Dawn | Three.js |
| **V11** | + Inner Fire | Three.js |
| **V12** | + Firelight | Three.js |
| **V13** | + Water | Three.js |
| **V14** | + Dust | Three.js |
| **V15** | + Shockwave | Three.js |
| **V16** | + A Real Camera | Three.js + post-processing |
| **V17** | + Heat Haze | Three.js + post-processing |
| **V18** | + Debris | Three.js + post-processing |
| **V19** | + Sound | Three.js + Web Audio |
| **V20** | **Wait for the sound.** (Countdown `3-2-1`, flash, distance counter, shockwave, debris & synthesized audio) | Three.js + Web Audio |

> Urutan label di tabel mengikuti progres fitur; detail pasti tiap versi ada di `index.html`.

## Controls & Deep Links

- **Previous / Next version:** `←` / `→`
- **Play / Pause:** `Space`
- **Detonate now:** `D` or `Enter`
- **Mute / Unmute:** `M`
- **Restart:** `R`
- **Jump to any version:** click the version dots, or use the URL hash, e.g. `#12`

## Running Locally

Serve `claude/` over any static HTTP server (e.g., `python -m http.server 8765`) and open `http://127.0.0.1:8765/` in a WebGL-capable browser. Internet is needed once to load Three.js (v0.160.0) from the jsDelivr CDN.
