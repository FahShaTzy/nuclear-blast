// Exact Configuration of All 20 Versions & Timeline Timing
(function () {
  'use strict';

  // Versions 1..19 run 1.0s each (0.0s .. 19.0s), Version 20 runs 19.0s .. 28.5s (9.5s epic finale)
  const VERSIONS = [
    { id: 1,  tag: '',                name: 'GREY SQUARES',   start: 0.0,  dur: 1.0, mode: 'pixel2d', res: [18, 32],  portalStyle: 0 },
    { id: 2,  tag: '+ COLOR',         name: '+ COLOR',        start: 1.0,  dur: 1.0, mode: 'pixel2d', res: [27, 48],  portalStyle: 1 },
    { id: 3,  tag: '+ A DESERT',      name: '+ A DESERT',     start: 2.0,  dur: 1.0, mode: 'pixel2d', res: [48, 85],  portalStyle: 1 },
    { id: 4,  tag: '+ PIXEL ART',     name: '+ PIXEL ART',    start: 3.0,  dur: 1.0, mode: 'pixel2d', res: [108, 192], portalStyle: 1 },
    { id: 5,  tag: '+ 3D',            name: '+ 3D',           start: 4.0,  dur: 1.0, mode: 'voxel3d',                 portalStyle: 1 },
    { id: 6,  tag: '+ SUNLIGHT',      name: '+ SUNLIGHT',     start: 5.0,  dur: 1.0, mode: 'lowpoly', textured: false, portalStyle: 2 },
    { id: 7,  tag: '+ TEXTURES',      name: '+ TEXTURES',     start: 6.0,  dur: 1.0, mode: 'lowpoly', textured: true,  portalStyle: 2 },
    { id: 8,  tag: '+ REAL SHAPES',   name: '+ REAL SHAPES',  start: 7.0,  dur: 1.0, mode: 'real3d',                   portalStyle: 3 },
    { id: 9,  tag: '+ DETAILS',       name: '+ DETAILS',      start: 8.0,  dur: 1.0, mode: 'real3d',                   portalStyle: 3 },
    { id: 10, tag: '+ MATERIALS',     name: '+ MATERIALS',    start: 9.0,  dur: 1.0, mode: 'real3d',                   portalStyle: 3 },
    { id: 11, tag: '+ REAL SMOKE',    name: '+ REAL SMOKE',   start: 10.0, dur: 1.0, mode: 'real3d',                   portalStyle: 3 },
    { id: 12, tag: '+ DAWN',          name: '+ DAWN',         start: 11.0, dur: 1.0, mode: 'real3d',                   portalStyle: 3 },
    { id: 13, tag: '+ INNER FIRE',    name: '+ INNER FIRE',   start: 12.0, dur: 1.0, mode: 'real3d',                   portalStyle: 3 },
    { id: 14, tag: '+ FIRELIGHT',     name: '+ FIRELIGHT',    start: 13.0, dur: 1.0, mode: 'real3d',                   portalStyle: 3 },
    { id: 15, tag: '+ CLOUDS',        name: '+ CLOUDS',       start: 14.0, dur: 1.0, mode: 'real3d',                   portalStyle: 3 },
    { id: 16, tag: '+ WATER',         name: '+ WATER',        start: 15.0, dur: 1.0, mode: 'real3d',                   portalStyle: 3 },
    { id: 17, tag: '+ DUST',          name: '+ DUST',         start: 16.0, dur: 1.0, mode: 'real3d',                   portalStyle: 3 },
    { id: 18, tag: '+ SHOCKWAVE',     name: '+ SHOCKWAVE',    start: 17.0, dur: 1.0, mode: 'real3d',                   portalStyle: 3 },
    { id: 19, tag: '+ A REAL CAMERA', name: '+ A REAL CAMERA',start: 18.0, dur: 1.0, mode: 'real3d',                   portalStyle: 3 },
    { id: 20, tag: 'FINAL BLAST',     name: 'FULL DETONATION',start: 19.0, dur: 9.6, mode: 'real3d',                   portalStyle: 0 }
  ];

  // V20 internal sub-phases (relative to V20 start = 19.0s, so local t in [0..9.6]):
  // 0.0 .. 1.5s : Pre-dawn starry night countdown "3" (0.0-0.5), "2" (0.5-1.0), "1" (1.0-1.5)
  // 1.5s        : DETONATION FLASH! Silent blinding thermal flash
  // 2.2 .. 6.4s : "Wait for the sound." + distance 1,180 m -> 1 m (shockwave arrives at local t = 6.4s, global 25.4s)
  // 5.3s        : Distant radio tower buckles & collapses as shockwave passes z=-105!
  // 6.4s        : SHOCKWAVE IMPACT AT CAMERA! Shack shatters into flying planks/tin, truck rocks up, dust storm engulfs!
  // 7.1s        : "20 versions. All code."
  // 7.7s        : "Made by Gemini."
  // 9.1 .. 9.6s : Pixel mosaic transition back to Version 1!
  const V20_TIMING = {
    countdownEnd: 1.5,
    detonation: 1.5,
    waitTextStart: 2.25,
    towerHitTime: 5.35,
    shockArrival: 6.4,
    credits1Time: 7.15,
    credits2Time: 7.75,
    mosaicStart: 9.15,
    totalDur: 9.6,
    initialDistanceMeters: 1200
  };

  const TOTAL_TIMELINE_SECONDS = 19.0 + V20_TIMING.totalDur;

  // Derived feature flags for any version id (1..20)
  function getFeatureFlags(versionId) {
    return {
      version: versionId,
      is2D: versionId <= 4,
      isVoxel: versionId === 5,
      isLowPoly: versionId === 6 || versionId === 7,
      hasSunlight: versionId >= 6,
      hasTextures: versionId >= 7,
      hasRealShapes: versionId >= 8,
      hasDetails: versionId >= 9,
      hasMaterials: versionId >= 10,
      hasVolumetricSmoke: versionId >= 11,
      isDawn: versionId >= 12,
      hasInnerFire: versionId >= 13,
      hasFirelight: versionId >= 14,
      hasClouds: versionId >= 15,
      hasWater: versionId >= 16,
      hasDust: versionId >= 17,
      hasShockwave: versionId >= 18,
      hasRealCamera: versionId >= 19,
      isFinale: versionId === 20
    };
  }

  window.NBConfig = {
    VERSIONS,
    V20_TIMING,
    TOTAL_TIMELINE_SECONDS,
    GROUND_ZERO_Z: -175.0,
    CAMERA_POS: [0.0, 2.05, 11.5],
    CAMERA_TARGET: [0.0, 10.65, -60.0],
    getFeatureFlags
  };
})();
