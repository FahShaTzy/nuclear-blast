// 100% Procedural Web Audio Engine:
// - Era 1 (V1-V5): 8-bit NES Chiptune + Bitcrushed Blast Transitions
// - Era 2 (V6-V10): 16-bit Synthwave Arpeggio, Bass & Punchy Drums
// - Era 3 (V11-V19): Cinematic Orchestral Brass/Strings Riser + Taiko Pulse
// - Era 4 (V20): Desert Night Wind -> Countdown Ticks -> Silent Flash & Heartbeat -> Supersonic Shockwave Boom & Shattering Debris
(function () {
  'use strict';

  class ProceduralAudioEngine {
    constructor() {
      this.ctx = null;
      this.master = null;
      this.musicGain = null;
      this.sfxGain = null;
      this.compressor = null;
      this.noiseBuffer = null;
      this.brownNoiseBuffer = null;
      this.bitcrushBuffer = null;

      this.muted = false;
      this.unlocked = false;

      // Continuous ambience / riser nodes
      this.windGain = null;
      this.riserGain = null;
      this.riserFilter = null;

      // State tracking for frame-accurate triggers
      this.lastVersion = -1;
      this.lastStepIndex = -1;
      this.lastCountdownTick = -1;
      this.lastHeartbeatTime = -999;
      this.flashTriggered = false;
      this.towerCollapseTriggered = false;
      this.shockwaveTriggered = false;
      this.braamTriggered = false;
    }

    init() {
      if (this.ctx) {
        if (this.ctx.state === 'suspended') this.ctx.resume();
        this.unlocked = true;
        return;
      }

      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;

      this.ctx = new AudioCtx();
      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -10;
      this.compressor.knee.value = 12;
      this.compressor.ratio.value = 6;
      this.compressor.attack.value = 0.002;
      this.compressor.release.value = 0.18;

      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.85;

      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = 0.55;

      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = 0.95;

      this.musicGain.connect(this.compressor);
      this.sfxGain.connect(this.compressor);
      this.compressor.connect(this.master);
      this.master.connect(this.ctx.destination);

      this._buildNoiseBuffers();
      this._setupContinuousNodes();
      this.unlocked = true;
    }

    _buildNoiseBuffers() {
      const sr = this.ctx.sampleRate;
      const len = sr * 3;

      // White noise
      this.noiseBuffer = this.ctx.createBuffer(1, len, sr);
      const white = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < len; i++) {
        white[i] = Math.random() * 2 - 1;
      }

      // Brown / deep rumble noise
      this.brownNoiseBuffer = this.ctx.createBuffer(1, len, sr);
      const brown = this.brownNoiseBuffer.getChannelData(0);
      let lastOut = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        lastOut = (lastOut + 0.025 * w) / 1.025;
        brown[i] = lastOut * 3.4;
      }

      // 8-bit LFSR stepped noise
      this.bitcrushBuffer = this.ctx.createBuffer(1, sr * 1.5, sr);
      const crush = this.bitcrushBuffer.getChannelData(0);
      let hold = 0;
      for (let i = 0; i < crush.length; i++) {
        if (i % 22 === 0) hold = Math.round((Math.random() * 2 - 1) * 4) / 4;
        crush[i] = hold;
      }
    }

    _setupContinuousNodes() {
      const ctx = this.ctx;

      // Pre-dawn desert wind loop
      const windSrc = ctx.createBufferSource();
      windSrc.buffer = this.brownNoiseBuffer;
      windSrc.loop = true;

      const windFilter = ctx.createBiquadFilter();
      windFilter.type = 'bandpass';
      windFilter.frequency.value = 340;
      windFilter.Q.value = 1.4;

      this.windGain = ctx.createGain();
      this.windGain.gain.value = 0.0;

      windSrc.connect(windFilter);
      windFilter.connect(this.windGain);
      this.windGain.connect(this.sfxGain);
      windSrc.start();

      // Cinematic sub/tension riser for V11..V19
      const osc1 = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      osc1.type = 'sawtooth';
      osc2.type = 'sawtooth';
      osc1.frequency.value = 73.42; // D2
      osc2.frequency.value = 73.85; // slightly detuned D2

      this.riserFilter = ctx.createBiquadFilter();
      this.riserFilter.type = 'lowpass';
      this.riserFilter.frequency.value = 160;
      this.riserFilter.Q.value = 2.0;

      this.riserGain = ctx.createGain();
      this.riserGain.gain.value = 0.0;

      osc1.connect(this.riserFilter);
      osc2.connect(this.riserFilter);
      this.riserFilter.connect(this.riserGain);
      this.riserGain.connect(this.musicGain);
      osc1.start();
      osc2.start();
    }

    setMuted(flag) {
      this.muted = flag;
      if (this.master && this.ctx) {
        this.master.gain.setTargetAtTime(flag ? 0 : 0.85, this.ctx.currentTime, 0.03);
      }
    }

    resetState() {
      this.lastVersion = -1;
      this.lastStepIndex = -1;
      this.lastCountdownTick = -1;
      this.lastHeartbeatTime = -999;
      this.flashTriggered = false;
      this.towerCollapseTriggered = false;
      this.shockwaveTriggered = false;
      this.braamTriggered = false;
      if (this.windGain && this.ctx) {
        this.windGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
      }
      if (this.riserGain && this.ctx) {
        this.riserGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
      }
    }

    silenceContinuous() {
      if (!this.ctx) return;
      const now = this.ctx.currentTime;
      if (this.windGain) this.windGain.gain.setTargetAtTime(0, now, 0.05);
      if (this.riserGain) this.riserGain.gain.setTargetAtTime(0, now, 0.05);
    }

    update(globalTime, versionId, localTime, isPlaying, isLocked) {
      if (!this.unlocked || !this.ctx) return;
      if (!isPlaying) {
        this.silenceContinuous();
        return;
      }

      const now = this.ctx.currentTime;

      // Detect rewind/loop wrap
      if (versionId < this.lastVersion && !(this.lastVersion === 20 && versionId === 1)) {
        this.resetState();
      }
      if (this.lastVersion === 20 && versionId === 1) {
        this.resetState();
      }

      // Trigger version transition portal sound
      if (versionId !== this.lastVersion) {
        this.lastVersion = versionId;
        if (versionId <= 19) {
          this._triggerTransitionBlast(versionId);
        }
      }

      // Continuous ambience & riser modulation
      if (versionId >= 11 && versionId <= 19) {
        const progress = ((versionId - 11) + Math.min(localTime, 1.0)) / 9.0;
        this.riserGain.gain.setTargetAtTime(0.16 + progress * 0.22, now, 0.06);
        this.riserFilter.frequency.setTargetAtTime(180 + progress * 1400, now, 0.06);
        this.windGain.gain.setTargetAtTime(0.03, now, 0.1);
      } else if (versionId === 20) {
        this.riserGain.gain.setTargetAtTime(0.0, now, 0.04);
      } else {
        this.riserGain.gain.setTargetAtTime(0.0, now, 0.05);
        this.windGain.gain.setTargetAtTime(0.0, now, 0.05);
      }

      // Rhythmic step sequencer for V1..V19 (8 steps per second = 120 BPM 16th notes)
      if (versionId <= 19) {
        const stepIdx = Math.floor(globalTime * 8.0);
        if (stepIdx !== this.lastStepIndex) {
          this.lastStepIndex = stepIdx;
          this._triggerMusicStep(versionId, stepIdx);
        }
        return;
      }

      // === VERSION 20 FINALE AUDIO TIMELINE ===
      const T = window.NBConfig.V20_TIMING;

      // 1. Pre-dawn countdown (0.0 .. 1.5s)
      if (localTime < T.detonation) {
        this.windGain.gain.setTargetAtTime(0.14, now, 0.08);
        const tick = Math.floor(localTime / 0.5); // 0, 1, 2 -> "3", "2", "1"
        if (tick !== this.lastCountdownTick && tick >= 0 && tick <= 2) {
          this.lastCountdownTick = tick;
          this._playCountdownTick(tick);
        }
      }
      // 2. Detonation flash -> eerie vacuum silence + accelerating heartbeat (1.5 .. 6.4s)
      else if (localTime < T.shockArrival) {
        if (!this.flashTriggered) {
          this.flashTriggered = true;
          // Drop wind almost completely for dramatic vacuum contrast!
          this.windGain.gain.setTargetAtTime(0.025, now, 0.03);
          this._playSilentThermalFlashHum();
        }

        // Distant tower buckle rumble slightly muffled before main shockwave
        if (localTime >= T.towerHitTime && !this.towerCollapseTriggered) {
          this.towerCollapseTriggered = true;
          this._playPreShockGroundTremor();
        }

        // Accelerating heartbeat ("Wait for the sound.")
        const approachFrac = (localTime - T.detonation) / (T.shockArrival - T.detonation);
        const beatInterval = 0.82 - approachFrac * 0.44; // accelerates from 0.82s to 0.38s
        if (localTime - this.lastHeartbeatTime >= beatInterval && localTime > T.detonation + 0.35) {
          this.lastHeartbeatTime = localTime;
          this._playHeartbeat(0.35 + approachFrac * 0.55);
        }
      }
      // 3. SUPERSONIC SHOCKWAVE ARRIVAL AT 0 METERS! (localTime >= 6.4s)
      else {
        if (!this.shockwaveTriggered) {
          this.shockwaveTriggered = true;
          this.windGain.gain.setTargetAtTime(0.45, now, 0.02);
          this._playColossalNuclearShockwave();
        }
        if (localTime >= T.credits1Time && !this.braamTriggered) {
          this.braamTriggered = true;
          this._playFinaleBraam();
        }
        if (localTime >= T.mosaicStart) {
          this.windGain.gain.setTargetAtTime(0.04, now, 0.12);
        }
      }
    }

    _midiToFreq(midi) {
      return 440 * Math.pow(2, (midi - 69) / 12);
    }

    _triggerMusicStep(versionId, stepIdx) {
      const ctx = this.ctx;
      const now = ctx.currentTime;
      const s = ((stepIdx % 16) + 16) % 16;

      // D minor energetic arp pattern
      const arpNotes = [62, 65, 69, 74, 72, 69, 67, 65, 60, 64, 67, 72, 69, 65, 64, 62];
      const bassNotes = [38, 38, 38, 38, 34, 34, 36, 36, 38, 38, 41, 41, 33, 33, 36, 33];

      if (versionId <= 5) {
        // ERA 1: 8-bit NES Chiptune
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'square';
        osc.frequency.setValueAtTime(this._midiToFreq(arpNotes[s] + (versionId >= 4 ? 12 : 0)), now);
        gain.gain.setValueAtTime(0.11, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
        osc.connect(gain);
        gain.connect(this.musicGain);
        osc.start(now);
        osc.stop(now + 0.12);

        // Triangle bass on eighth notes
        if (s % 2 === 0 && versionId >= 2) {
          const bOsc = ctx.createOscillator();
          const bGain = ctx.createGain();
          bOsc.type = 'triangle';
          bOsc.frequency.setValueAtTime(this._midiToFreq(bassNotes[s] + 12), now);
          bGain.gain.setValueAtTime(0.18, now);
          bGain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
          bOsc.connect(bGain);
          bGain.connect(this.musicGain);
          bOsc.start(now);
          bOsc.stop(now + 0.19);
        }

        // Bitcrushed snare on beats 4 & 12
        if (s % 4 === 2) {
          this._playBitNoiseHit(0.13, 0.09);
        }
      } else if (versionId <= 10) {
        // ERA 2: 16-Bit Synthwave
        const osc1 = ctx.createOscillator();
        const osc2 = ctx.createOscillator();
        const filt = ctx.createBiquadFilter();
        const gain = ctx.createGain();

        osc1.type = 'sawtooth';
        osc2.type = 'sawtooth';
        const f = this._midiToFreq(arpNotes[s]);
        osc1.frequency.setValueAtTime(f, now);
        osc2.frequency.setValueAtTime(f * 1.006, now);

        filt.type = 'lowpass';
        filt.frequency.setValueAtTime(900 + (versionId - 5) * 320, now);
        filt.frequency.exponentialRampToValueAtTime(350, now + 0.13);

        gain.gain.setValueAtTime(0.13, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);

        osc1.connect(filt);
        osc2.connect(filt);
        filt.connect(gain);
        gain.connect(this.musicGain);
        osc1.start(now);
        osc2.start(now);
        osc1.stop(now + 0.15);
        osc2.stop(now + 0.15);

        // Synthwave punchy kick & snare
        if (s % 4 === 0) this._playKick(130, 42, 0.16, 0.28);
        if (s % 8 === 4) this._playSnare(0.18);
      } else {
        // ERA 3: Cinematic Orchestral Tension (V11..V19)
        const intensity = (versionId - 10) / 9.0;
        // Driving ostinato strings spiccato
        const strOsc = ctx.createOscillator();
        const strFilt = ctx.createBiquadFilter();
        const strGain = ctx.createGain();
        strOsc.type = 'sawtooth';
        const ostinato = [62, 62, 65, 62, 69, 62, 70, 69, 62, 62, 65, 62, 72, 69, 67, 65];
        strOsc.frequency.setValueAtTime(this._midiToFreq(ostinato[s] + (versionId >= 16 ? 12 : 0)), now);

        strFilt.type = 'bandpass';
        strFilt.frequency.setValueAtTime(1100 + intensity * 1200, now);
        strFilt.Q.value = 1.2;

        strGain.gain.setValueAtTime(0.09 + intensity * 0.08, now);
        strGain.gain.exponentialRampToValueAtTime(0.002, now + 0.13);

        strOsc.connect(strFilt);
        strFilt.connect(strGain);
        strGain.connect(this.musicGain);
        strOsc.start(now);
        strOsc.stop(now + 0.14);

        // Taiko war drums
        if (s % 4 === 0 || (versionId >= 16 && s === 14)) {
          this._playKick(92, 31, 0.28, 0.32 + intensity * 0.18);
        }
        // Brass swell on bar downbeat
        if (s === 0 || s === 8) {
          const chordRoot = s === 0 ? 50 : (versionId % 2 === 0 ? 46 : 45);
          this._playBrassSwell(this._midiToFreq(chordRoot), 0.12 + intensity * 0.1, 0.48);
        }
      }
    }

    _triggerTransitionBlast(versionId) {
      const ctx = this.ctx;
      const now = ctx.currentTime;

      if (versionId <= 5) {
        // 8-bit chiptune explosion burst
        this._playBitNoiseHit(0.26, 0.22);
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'square';
        osc.frequency.setValueAtTime(220, now);
        osc.frequency.exponentialRampToValueAtTime(38, now + 0.22);
        g.gain.setValueAtTime(0.18, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.23);
        osc.connect(g);
        g.connect(this.sfxGain);
        osc.start(now);
        osc.stop(now + 0.24);
      } else if (versionId <= 10) {
        // 16-bit synth portal sweep
        this._playKick(150, 36, 0.25, 0.32);
        const src = ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        const filt = ctx.createBiquadFilter();
        filt.type = 'bandpass';
        filt.frequency.setValueAtTime(1400, now);
        filt.frequency.exponentialRampToValueAtTime(180, now + 0.3);
        filt.Q.value = 2.5;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.22, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
        src.connect(filt);
        filt.connect(g);
        g.connect(this.sfxGain);
        src.start(now);
        src.stop(now + 0.34);
      } else {
        // Deep cinematic shock-portal whoosh & sub thump
        this._playKick(85, 27, 0.38, 0.38);
        const src = ctx.createBufferSource();
        src.buffer = this.brownNoiseBuffer;
        const filt = ctx.createBiquadFilter();
        filt.type = 'lowpass';
        filt.frequency.setValueAtTime(950, now);
        filt.frequency.exponentialRampToValueAtTime(110, now + 0.42);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.32, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
        src.connect(filt);
        filt.connect(g);
        g.connect(this.sfxGain);
        src.start(now);
        src.stop(now + 0.46);
      }
    }

    _playBitNoiseHit(vol, dur) {
      const ctx = this.ctx;
      const now = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = this.bitcrushBuffer;
      const g = ctx.createGain();
      g.gain.setValueAtTime(vol, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + dur);
      src.connect(g);
      g.connect(this.sfxGain);
      src.start(now);
      src.stop(now + dur + 0.02);
    }

    _playKick(fStart, fEnd, dur, vol) {
      const ctx = this.ctx;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(fStart, now);
      osc.frequency.exponentialRampToValueAtTime(fEnd, now + dur);
      g.gain.setValueAtTime(vol, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + dur);
      osc.connect(g);
      g.connect(this.musicGain);
      osc.start(now);
      osc.stop(now + dur + 0.02);
    }

    _playSnare(vol) {
      const ctx = this.ctx;
      const now = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filt = ctx.createBiquadFilter();
      filt.type = 'highpass';
      filt.frequency.value = 900;
      const g = ctx.createGain();
      g.gain.setValueAtTime(vol, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      src.connect(filt);
      filt.connect(g);
      g.connect(this.musicGain);
      src.start(now);
      src.stop(now + 0.18);
    }

    _playBrassSwell(freq, vol, dur) {
      const ctx = this.ctx;
      const now = ctx.currentTime;
      [1, 1.5, 2.003].forEach((mult, idx) => {
        const osc = ctx.createOscillator();
        const filt = ctx.createBiquadFilter();
        const g = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(freq * mult, now);
        filt.type = 'lowpass';
        filt.frequency.setValueAtTime(300, now);
        filt.frequency.linearRampToValueAtTime(1400, now + dur * 0.5);
        filt.frequency.linearRampToValueAtTime(400, now + dur);
        g.gain.setValueAtTime(0.001, now);
        g.gain.linearRampToValueAtTime(vol * (idx === 0 ? 1 : 0.55), now + dur * 0.35);
        g.gain.exponentialRampToValueAtTime(0.001, now + dur);
        osc.connect(filt);
        filt.connect(g);
        g.connect(this.musicGain);
        osc.start(now);
        osc.stop(now + dur + 0.03);
      });
    }

    _playCountdownTick(tickIdx) {
      const ctx = this.ctx;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(tickIdx === 2 ? 987.77 : 783.99, now);
      g.gain.setValueAtTime(0.24, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.2);
    }

    _playSilentThermalFlashHum() {
      // Nearly silent eerie radiation flash shimmer + sub pressure drop
      const ctx = this.ctx;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(44, now);
      osc.frequency.exponentialRampToValueAtTime(26, now + 1.1);
      g.gain.setValueAtTime(0.14, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 1.2);
      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 1.25);
    }

    _playHeartbeat(vol) {
      const ctx = this.ctx;
      const now = ctx.currentTime;
      // "Lub"
      const lub = ctx.createOscillator();
      const lubG = ctx.createGain();
      lub.type = 'sine';
      lub.frequency.setValueAtTime(62, now);
      lub.frequency.exponentialRampToValueAtTime(34, now + 0.11);
      lubG.gain.setValueAtTime(vol * 0.65, now);
      lubG.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
      lub.connect(lubG);
      lubG.connect(this.sfxGain);
      lub.start(now);
      lub.stop(now + 0.14);

      // "Dub" 0.15s later
      const dub = ctx.createOscillator();
      const dubG = ctx.createGain();
      dub.type = 'sine';
      dub.frequency.setValueAtTime(54, now + 0.15);
      dub.frequency.exponentialRampToValueAtTime(30, now + 0.28);
      dubG.gain.setValueAtTime(0.0001, now);
      dubG.gain.setValueAtTime(vol * 0.82, now + 0.15);
      dubG.gain.exponentialRampToValueAtTime(0.001, now + 0.30);
      dub.connect(dubG);
      dubG.connect(this.sfxGain);
      dub.start(now + 0.15);
      dub.stop(now + 0.32);
    }

    _playPreShockGroundTremor() {
      // Ground seismic wave travels faster through rock than air! Subtle low rumble 1s before air blast
      const ctx = this.ctx;
      const now = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = this.brownNoiseBuffer;
      const filt = ctx.createBiquadFilter();
      filt.type = 'lowpass';
      filt.frequency.setValueAtTime(65, now);
      filt.frequency.linearRampToValueAtTime(140, now + 1.0);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.01, now);
      g.gain.linearRampToValueAtTime(0.24, now + 0.95);
      g.gain.exponentialRampToValueAtTime(0.001, now + 1.25);
      src.connect(filt);
      filt.connect(g);
      g.connect(this.sfxGain);
      src.start(now);
      src.stop(now + 1.3);
    }

    _playColossalNuclearShockwave() {
      const ctx = this.ctx;
      const now = ctx.currentTime;

      // Saturation waveshaper for realistic N-wave acoustic overpressure snap
      const shaper = ctx.createWaveShaper();
      const curve = new Float32Array(1024);
      for (let i = 0; i < 1024; i++) {
        const x = (i / 512) - 1;
        curve[i] = Math.tanh(x * 3.8);
      }
      shaper.curve = curve;
      shaper.connect(this.sfxGain);

      // 1. Supersonic Mach Crack (0.001s instant transient!)
      const crackSrc = ctx.createBufferSource();
      crackSrc.buffer = this.noiseBuffer;
      const crackFilt = ctx.createBiquadFilter();
      crackFilt.type = 'bandpass';
      crackFilt.frequency.setValueAtTime(2400, now);
      crackFilt.frequency.exponentialRampToValueAtTime(220, now + 0.25);
      crackFilt.Q.value = 0.7;
      const crackG = ctx.createGain();
      crackG.gain.setValueAtTime(1.25, now);
      crackG.gain.exponentialRampToValueAtTime(0.01, now + 0.28);
      crackSrc.connect(crackFilt);
      crackFilt.connect(crackG);
      crackG.connect(shaper);
      crackSrc.start(now);
      crackSrc.stop(now + 0.3);

      // 2. Massive Sub-Bass Overpressure Wave (110 Hz -> 22 Hz over 2.8s)
      const subOsc = ctx.createOscillator();
      const subG = ctx.createGain();
      subOsc.type = 'sine';
      subOsc.frequency.setValueAtTime(115, now);
      subOsc.frequency.exponentialRampToValueAtTime(34, now + 0.38);
      subOsc.frequency.exponentialRampToValueAtTime(21, now + 2.8);
      subG.gain.setValueAtTime(1.15, now);
      subG.gain.setValueAtTime(0.95, now + 0.35);
      subG.gain.exponentialRampToValueAtTime(0.001, now + 3.0);
      subOsc.connect(subG);
      subG.connect(shaper);
      subOsc.start(now);
      subOsc.stop(now + 3.05);

      // 3. Roaring Hurricane Blast Wind & Dust Storm (3.1s envelope)
      const roarSrc = ctx.createBufferSource();
      roarSrc.buffer = this.brownNoiseBuffer;
      const roarFilt = ctx.createBiquadFilter();
      roarFilt.type = 'lowpass';
      roarFilt.frequency.setValueAtTime(2800, now);
      roarFilt.frequency.exponentialRampToValueAtTime(680, now + 1.1);
      roarFilt.frequency.exponentialRampToValueAtTime(190, now + 3.0);
      const roarG = ctx.createGain();
      roarG.gain.setValueAtTime(1.05, now);
      roarG.gain.linearRampToValueAtTime(0.75, now + 0.8);
      roarG.gain.exponentialRampToValueAtTime(0.002, now + 3.1);
      roarSrc.connect(roarFilt);
      roarFilt.connect(roarG);
      roarG.connect(shaper);
      roarSrc.start(now);
      roarSrc.stop(now + 3.15);

      // 4. Shattering Shack Wood Planks & Clanging Corrugated Metal Debris
      for (let i = 0; i < 16; i++) {
        const delay = 0.03 + Math.random() * 1.45;
        const isMetal = i % 3 === 0;
        const hitSrc = ctx.createBufferSource();
        hitSrc.buffer = this.noiseBuffer;
        const hitFilt = ctx.createBiquadFilter();
        hitFilt.type = 'bandpass';
        hitFilt.frequency.setValueAtTime(isMetal ? (1100 + Math.random() * 1600) : (320 + Math.random() * 550), now + delay);
        hitFilt.Q.value = isMetal ? 9.0 : 3.5;
        const hitG = ctx.createGain();
        const dur = isMetal ? 0.24 : 0.09;
        hitG.gain.setValueAtTime(0.0001, now);
        hitG.gain.setValueAtTime(0.26 + Math.random() * 0.22, now + delay);
        hitG.gain.exponentialRampToValueAtTime(0.001, now + delay + dur);
        hitSrc.connect(hitFilt);
        hitFilt.connect(hitG);
        hitG.connect(this.sfxGain);
        hitSrc.start(now + delay);
        hitSrc.stop(now + delay + dur + 0.02);
      }
    }

    _playFinaleBraam() {
      const ctx = this.ctx;
      const now = ctx.currentTime;
      // Low D1 + D2 + A2 dark brass braam under "20 versions. All code. Made by Gemini."
      [36.71, 73.42, 110.0].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const filt = ctx.createBiquadFilter();
        const g = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(freq, now);
        filt.type = 'lowpass';
        filt.frequency.setValueAtTime(620, now);
        filt.frequency.exponentialRampToValueAtTime(170, now + 2.1);
        g.gain.setValueAtTime(0.001, now);
        g.gain.linearRampToValueAtTime(i === 0 ? 0.34 : 0.22, now + 0.14);
        g.gain.exponentialRampToValueAtTime(0.001, now + 2.2);
        osc.connect(filt);
        filt.connect(g);
        g.connect(this.musicGain);
        osc.start(now);
        osc.stop(now + 2.25);
      });
    }
  }

  window.NBAudio = new ProceduralAudioEngine();
})();
