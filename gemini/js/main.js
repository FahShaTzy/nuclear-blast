// Main Application Controller:
// - Synchronizes 20-Version Timeline, Authentic Reel HUD Overlays, Procedural Audio & Interactive Controls
(function () {
  'use strict';

  const cfg = window.NBConfig;
  const T20 = cfg.V20_TIMING;

  // DOM Elements
  const stageFrame = document.getElementById('stage-frame');
  const canvas = document.getElementById('gl-canvas');
  const startOverlay = document.getElementById('start-overlay');
  const btnLaunch = document.getElementById('btn-launch');

  const hudTop = document.getElementById('hud-top');
  const introHeadline = document.getElementById('intro-headline');
  const pillBar = document.getElementById('pill-bar');
  const versionTag = document.getElementById('version-tag');
  const countdownEl = document.getElementById('countdown-number');
  const soundWaitPanel = document.getElementById('sound-wait-panel');
  const distanceReadout = document.getElementById('distance-readout');
  const finaleCredits = document.getElementById('finale-credits');
  const creditsLine2 = document.getElementById('credits-line2');

  const btnPlayPause = document.getElementById('btn-play-pause');
  const btnRestart = document.getElementById('btn-restart');
  const btnLock = document.getElementById('btn-lock');
  const btnAspect = document.getElementById('btn-aspect');
  const btnMute = document.getElementById('btn-mute');
  const ctrlVNum = document.getElementById('ctrl-v-num');
  const ctrlVName = document.getElementById('ctrl-v-name');

  // Build 20 Interactive Pills
  const pillEls = [];
  for (let i = 0; i < 20; i++) {
    const vInfo = cfg.VERSIONS[i];
    const pill = document.createElement('div');
    pill.className = 'v-pill';
    pill.title = `Version ${vInfo.id}: ${vInfo.name}`;
    pill.addEventListener('click', (e) => {
      e.stopPropagation();
      jumpToVersion(vInfo.id);
    });
    pillBar.appendChild(pill);
    pillEls.push(pill);
  }

  // Initialize WebGL2 Engine
  const engine = new window.NuclearBlastEngine(canvas);

  function handleResize() {
    const rect = stageFrame.getBoundingClientRect();
    engine.resize(rect.width, rect.height);
  }
  window.addEventListener('resize', handleResize);
  handleResize();

  // Playback State
  let started = false;
  let isPlaying = false;
  let lockCurrentVersion = false;
  let isWide = false;
  let timelineTime = 0.0;       // 0 .. TOTAL_TIMELINE_SECONDS (28.6s)
  let previewClock = 0.0;       // Used before user clicks START
  let manualJumpSuppressPortal = false;
  let lastDisplayedVersion = -1;
  let lastCountdownVal = '';

  // Parse URL params for instant deep-linking / automated testing (?v=16, ?autostart=1, ?lock=1, ?wide=1)
  const params = new URLSearchParams(window.location.search);
  if (params.get('wide') === '1') {
    toggleAspect(true);
  }
  if (params.get('lock') === '1') {
    setLockMode(true);
  }
  if (params.has('v')) {
    const vParam = Math.max(1, Math.min(20, parseInt(params.get('v'), 10) || 1));
    started = true;
    isPlaying = params.get('pause') !== '1';
    startOverlay.classList.add('dismissed');
    const tOffset = params.has('t') ? parseFloat(params.get('t')) : 0.48;
    timelineTime = cfg.VERSIONS[vParam - 1].start + tOffset;
    manualJumpSuppressPortal = (params.get('portal') !== '1' && tOffset >= 0.42);
  } else if (params.get('autostart') === '1') {
    started = true;
    isPlaying = true;
    startOverlay.classList.add('dismissed');
  }

  function getActiveVersionAt(t) {
    for (let i = cfg.VERSIONS.length - 1; i >= 0; i--) {
      const v = cfg.VERSIONS[i];
      if (t >= v.start) {
        return { version: v, localTime: t - v.start };
      }
    }
    return { version: cfg.VERSIONS[0], localTime: 0 };
  }

  function startExperience() {
    window.NBAudio.init();
    window.NBAudio.resetState();
    started = true;
    isPlaying = true;
    timelineTime = 0.0;
    lastDisplayedVersion = -1;
    manualJumpSuppressPortal = false;
    startOverlay.classList.add('dismissed');
    updatePlayButtonUI();
  }

  function jumpToVersion(versionId) {
    window.NBAudio.init();
    window.NBAudio.resetState();
    if (!started) {
      started = true;
      isPlaying = true;
      startOverlay.classList.add('dismissed');
    }
    const target = cfg.VERSIONS[versionId - 1];
    timelineTime = target.start;
    manualJumpSuppressPortal = true;
    lastDisplayedVersion = -1;
    updatePlayButtonUI();
  }

  function setLockMode(flag) {
    lockCurrentVersion = flag;
    btnLock.textContent = flag ? 'LOCK' : 'AUTO';
    btnLock.classList.toggle('active-lock', flag);
  }

  function toggleAspect(forceWide) {
    isWide = typeof forceWide === 'boolean' ? forceWide : !isWide;
    stageFrame.classList.toggle('aspect-reel', !isWide);
    stageFrame.classList.toggle('aspect-wide', isWide);
    btnAspect.textContent = isWide ? '16:9' : '9:16';
    setTimeout(handleResize, 20);
    handleResize();
  }

  function updatePlayButtonUI() {
    btnPlayPause.innerHTML = isPlaying ? '&#10074;&#10074;' : '&#9654;';
  }

  // Event Listeners
  btnLaunch.addEventListener('click', startExperience);

  canvas.addEventListener('click', () => {
    if (!started) return;
    isPlaying = !isPlaying;
    updatePlayButtonUI();
  });

  btnPlayPause.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!started) {
      startExperience();
      return;
    }
    window.NBAudio.init();
    isPlaying = !isPlaying;
    updatePlayButtonUI();
  });

  btnRestart.addEventListener('click', (e) => {
    e.stopPropagation();
    startExperience();
  });

  btnLock.addEventListener('click', (e) => {
    e.stopPropagation();
    setLockMode(!lockCurrentVersion);
  });

  btnAspect.addEventListener('click', (e) => {
    e.stopPropagation();
    toggleAspect();
  });

  btnMute.addEventListener('click', (e) => {
    e.stopPropagation();
    window.NBAudio.init();
    const nextMute = !window.NBAudio.muted;
    window.NBAudio.setMuted(nextMute);
    btnMute.innerHTML = nextMute ? '&#128263;' : '&#128266;';
  });

  window.addEventListener('keydown', (e) => {
    if (e.code === 'Space') {
      e.preventDefault();
      btnPlayPause.click();
    } else if (e.code === 'KeyR') {
      startExperience();
    } else if (e.code === 'KeyL') {
      setLockMode(!lockCurrentVersion);
    } else if (e.code === 'KeyF') {
      toggleAspect();
    } else if (e.code === 'KeyM') {
      btnMute.click();
    } else if (e.code === 'ArrowRight') {
      const cur = getActiveVersionAt(timelineTime).version.id;
      jumpToVersion(cur < 20 ? cur + 1 : 1);
    } else if (e.code === 'ArrowLeft') {
      const cur = getActiveVersionAt(timelineTime).version.id;
      jumpToVersion(cur > 1 ? cur - 1 : 20);
    }
  });

  // Synchronize HUD Typography, 20-Pill Progress Bar, Countdown, Distance Meter & Credits
  function updateHUD(vObj, localTime) {
    const vId = vObj.id;

    // Control dock readout
    ctrlVNum.textContent = `V${vId}/20`;
    ctrlVName.textContent = vObj.name;

    // Top "Every second makes this nuclear blast more real." headline visible on V1..V5, collapses at V6!
    const showIntro = (vId <= 5);
    introHeadline.classList.toggle('hidden-collapse', !showIntro);
    hudTop.classList.toggle('compact-top', !showIntro);

    // 20-Pill Progress Bar visibility (hides at V20 detonation flash!)
    const hidePills = (vId === 20 && localTime >= T20.detonation);
    pillBar.classList.toggle('hidden', hidePills);

    if (!hidePills) {
      for (let i = 0; i < 20; i++) {
        const idx = i + 1;
        const el = pillEls[i];
        el.className = 'v-pill';
        if (vId === 20) {
          if (idx < 20) el.classList.add('done');
          else el.classList.add('final-red');
        } else if (idx < vId) {
          el.classList.add('done');
        } else if (idx === vId) {
          el.classList.add('active');
        }
      }
    }

    // "+ FEATURE" Subtitle Tag (V2..V19)
    if (vId >= 2 && vId <= 19) {
      versionTag.classList.remove('hidden');
      if (lastDisplayedVersion !== vId) {
        versionTag.textContent = vObj.tag;
        versionTag.classList.remove('pop');
        void versionTag.offsetWidth; // trigger reflow for punchy pop animation
        versionTag.classList.add('pop');
      }
    } else {
      versionTag.classList.add('hidden');
    }

    // === VERSION 20 FINALE HUD ===
    if (vId !== 20) {
      countdownEl.classList.add('hidden');
      soundWaitPanel.classList.add('hidden');
      finaleCredits.classList.add('hidden');
      creditsLine2.classList.add('hidden');
    } else {
      // Phase 1: Countdown "3", "2", "1" (0.0 .. 1.5s)
      if (localTime < T20.detonation) {
        const num = String(Math.max(1, 3 - Math.floor(localTime / 0.5)));
        countdownEl.classList.remove('hidden');
        if (num !== lastCountdownVal) {
          lastCountdownVal = num;
          countdownEl.textContent = num;
          countdownEl.classList.remove('tick-pop');
          void countdownEl.offsetWidth;
          countdownEl.classList.add('tick-pop');
        }
      } else {
        countdownEl.classList.add('hidden');
        lastCountdownVal = '';
      }

      // Phase 2: "Wait for the sound." + live distance meter (2.25s .. 6.40s)
      if (localTime >= T20.waitTextStart && localTime < T20.shockArrival) {
        soundWaitPanel.classList.remove('hidden');
        // Show "Wait for the sound." first, then meter kicks in 0.3s later
        if (localTime < T20.waitTextStart + 0.30) {
          distanceReadout.style.visibility = 'hidden';
        } else {
          distanceReadout.style.visibility = 'visible';
          const span = T20.shockArrival - (T20.waitTextStart + 0.30);
          const remFrac = Math.max(0, 1.0 - (localTime - (T20.waitTextStart + 0.30)) / span);
          // Supersonic shockwave decelerates slightly toward Mach 1.1: non-linear dramatic approach
          const meters = Math.max(1, Math.round(Math.pow(remFrac, 1.18) * 1120));
          distanceReadout.textContent = meters.toLocaleString('en-US') + ' m';
          distanceReadout.classList.toggle('danger-zone', meters <= 340);
        }
      } else {
        soundWaitPanel.classList.add('hidden');
      }

      // Phase 3: Finale Credits ("20 versions. All code." -> "Made by Gemini.")
      if (localTime >= T20.credits1Time && localTime < T20.mosaicStart + 0.25) {
        finaleCredits.classList.remove('hidden');
        if (localTime >= T20.credits2Time) {
          creditsLine2.classList.remove('hidden');
        } else {
          creditsLine2.classList.add('hidden');
        }
      } else {
        finaleCredits.classList.add('hidden');
        creditsLine2.classList.add('hidden');
      }
    }

    lastDisplayedVersion = vId;
  }

  // Expose diagnostic helper for inspection / testing
  window.NBSim = {
    jumpToVersion,
    startExperience,
    setLockMode,
    toggleAspect,
    getState: () => ({
      started,
      isPlaying,
      timelineTime,
      active: getActiveVersionAt(timelineTime)
    })
  };

  // Main 60 FPS Animation Loop
  let prevTimestamp = performance.now();
  function frame(now) {
    requestAnimationFrame(frame);

    const rawDt = (now - prevTimestamp) * 0.001;
    prevTimestamp = now;
    const dt = Math.min(0.05, Math.max(0.0, rawDt));

    handleResize();

    if (!started) {
      // Dramatic live animated background preview (V16 + WATER) behind the Start Card!
      previewClock += dt;
      const previewLocal = 0.55 + 0.25 * Math.sin(previewClock * 0.8);
      engine.renderFrame(16, previewLocal, previewClock, false);
      return;
    }

    if (isPlaying) {
      const curBefore = getActiveVersionAt(timelineTime);
      timelineTime += dt;

      if (lockCurrentVersion) {
        const v = curBefore.version;
        if (timelineTime >= v.start + v.dur) {
          timelineTime = v.start;
          manualJumpSuppressPortal = true;
          window.NBAudio.resetState();
        }
      } else if (timelineTime >= cfg.TOTAL_TIMELINE_SECONDS) {
        timelineTime = timelineTime % cfg.TOTAL_TIMELINE_SECONDS;
        manualJumpSuppressPortal = true;
        window.NBAudio.resetState();
      }
    }

    const active = getActiveVersionAt(timelineTime);
    const vObj = active.version;
    const localTime = active.localTime;

    if (localTime > 0.45) {
      manualJumpSuppressPortal = false;
    }

    updateHUD(vObj, localTime);
    window.NBAudio.update(timelineTime, vObj.id, localTime, isPlaying, lockCurrentVersion);

    const allowPortal = !lockCurrentVersion && !manualJumpSuppressPortal;
    engine.renderFrame(vObj.id, localTime, timelineTime, allowPortal);
  }

  requestAnimationFrame(frame);
})();
