// WebGL2 Hybrid Render Engine:
// - Manages Shadow Map FBO, Opaque 3D Scene FBO, Dual Stage FBOs (Current & Previous Version for Shockwave Portal Transitions)
// - Runs Real-Time Rigid-Body Destruction Physics for V20 Shockwave Impact (shack planks, corrugated sheets, sign, barrels, truck suspension, radio tower collapse)
(function () {
  'use strict';

  const { clamp, lerp, smoothstep, vec3, mat4 } = window.NBMath;

  class NuclearBlastEngine {
    constructor(canvas) {
      this.canvas = canvas;
      const gl = canvas.getContext('webgl2', {
        antialias: false,
        alpha: false,
        depth: false,
        stencil: false,
        powerPreference: 'high-performance',
        preserveDrawingBuffer: true
      });
      if (!gl) {
        throw new Error('WebGL2 is required to run this simulation.');
      }
      this.gl = gl;

      // Enable float render targets if supported for true HDR bloom & blackbody fire
      this.hasFloatFBO = !!gl.getExtension('EXT_color_buffer_float');
      gl.getExtension('OES_texture_float_linear');

      this.width = 1;
      this.height = 1;

      this._compilePrograms();
      this._buildAllGeometry();
      this._initTexturesAndFBOs();
    }

    _compileShader(type, src) {
      const gl = this.gl;
      const sh = gl.createShader(type);
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        const log = gl.getShaderInfoLog(sh);
        gl.deleteShader(sh);
        throw new Error('Shader compile error:\n' + log);
      }
      return sh;
    }

    _linkProgram(vsSrc, fsSrc) {
      const gl = this.gl;
      const prog = gl.createProgram();
      const vs = this._compileShader(gl.VERTEX_SHADER, vsSrc);
      const fs = this._compileShader(gl.FRAGMENT_SHADER, fsSrc);
      gl.attachShader(prog, vs);
      gl.attachShader(prog, fs);
      gl.linkProgram(prog);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
        throw new Error('Program link error:\n' + gl.getProgramInfoLog(prog));
      }

      // Cache active uniforms
      const uniforms = {};
      const count = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS);
      for (let i = 0; i < count; i++) {
        const info = gl.getActiveUniform(prog, i);
        const name = info.name.replace(/\[0\]$/, '');
        uniforms[name] = gl.getUniformLocation(prog, info.name);
      }
      return { prog, u: uniforms };
    }

    _compilePrograms() {
      const S = window.NBShaders;
      this.shadowProg = this._linkProgram(S.SHADOW_VS, S.SHADOW_FS);
      this.sceneProg = this._linkProgram(S.SCENE_VS, S.SCENE_FS);
      this.volProg = this._linkProgram(S.QUAD_VS, S.VOLUMETRIC_FS);
      this.compProg = this._linkProgram(S.QUAD_VS, S.COMPOSITE_FS);
      this.emptyVAO = this.gl.createVertexArray();
    }

    _createMeshVAO(floatData) {
      const gl = this.gl;
      const vao = gl.createVertexArray();
      const vbo = gl.createBuffer();
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, floatData, gl.STATIC_DRAW);

      const stride = 13 * 4;
      // 0: aPos (vec3)
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, stride, 0);
      // 1: aNormal (vec3)
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 3, gl.FLOAT, false, stride, 3 * 4);
      // 2: aColor (vec3)
      gl.enableVertexAttribArray(2);
      gl.vertexAttribPointer(2, 3, gl.FLOAT, false, stride, 6 * 4);
      // 3: aUV (vec2)
      gl.enableVertexAttribArray(3);
      gl.vertexAttribPointer(3, 2, gl.FLOAT, false, stride, 9 * 4);
      // 4: aMatId (float)
      gl.enableVertexAttribArray(4);
      gl.vertexAttribPointer(4, 1, gl.FLOAT, false, stride, 11 * 4);
      // 5: aPartId (float)
      gl.enableVertexAttribArray(5);
      gl.vertexAttribPointer(5, 1, gl.FLOAT, false, stride, 12 * 4);

      gl.bindVertexArray(null);
      return { vao, vbo, count: (floatData.length / 13) | 0 };
    }

    _buildAllGeometry() {
      const G = window.NBGeometry;

      // V5 Voxel Scene
      const vox = G.buildVoxelScene();
      this.voxelStaticMesh = this._createMeshVAO(vox.staticVerts);
      this.voxelUnitCube = this._createMeshVAO(vox.unitCubeVerts);
      this.voxelCloudCells = vox.cloudCells;

      // Dynamic VBO for animated V5 3D voxel mushroom cloud
      this.voxelCloudDynamic = this._createDynamicVoxelCloudBuffer(vox.unitCubeVerts, vox.cloudCells.length);

      // V6 & V7 Low-Poly Scene
      const lp = G.buildLowPolyScene();
      this.lowPolySceneMesh = this._createMeshVAO(lp.sceneVerts);
      this.lowPolyCloudMesh = this._createMeshVAO(lp.cloudVerts);

      // V8..V20 High-Detail Realistic Scene + Destructible Props
      const real = G.buildRealisticScene();
      this.realBaseMesh = this._createMeshVAO(real.baseVerts);
      this.realDetailMesh = this._createMeshVAO(real.detailVerts);
      this.shackMesh = this._createMeshVAO(real.shackVerts);
      this.truckMesh = this._createMeshVAO(real.truckVerts);
      this.truckBasePos = real.truckPos;
      this.truckBaseYaw = real.truckYaw;
      this.towerMesh = this._createMeshVAO(real.towerVerts);
      this.towerBasePos = real.towerPos;
      this.solidCloudMesh = this._createMeshVAO(real.solidCloudVerts);
      this.splintersMesh = this._createMeshVAO(real.splintersVerts);
      this.rigidParts = real.rigidParts;
      this.signCanvas = real.signCanvas;

      // Record which partIds belong to extra V20 splinters (hidden prior to blast hit)
      this.splinterStartId = this.rigidParts.length - 95;
    }

    _createDynamicVoxelCloudBuffer(unitVerts, maxCubes) {
      const gl = this.gl;
      const vao = gl.createVertexArray();
      const vbo = gl.createBuffer();
      const floats = new Float32Array(unitVerts.length * maxCubes);
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, floats.byteLength, gl.DYNAMIC_DRAW);

      const stride = 13 * 4;
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, stride, 0);
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, stride, 12);
      gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 3, gl.FLOAT, false, stride, 24);
      gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 2, gl.FLOAT, false, stride, 36);
      gl.enableVertexAttribArray(4); gl.vertexAttribPointer(4, 1, gl.FLOAT, false, stride, 44);
      gl.enableVertexAttribArray(5); gl.vertexAttribPointer(5, 1, gl.FLOAT, false, stride, 48);
      gl.bindVertexArray(null);

      return { vao, vbo, data: floats, template: unitVerts, activeVerts: 0 };
    }

    _updateVoxelCloudMesh(blastProgress) {
      const dyn = this.voxelCloudDynamic;
      const tpl = dyn.template;
      const out = dyn.data;
      const rise = Math.pow(clamp(blastProgress, 0.05, 1.35), 0.72);
      const gzZ = window.NBConfig.GROUND_ZERO_Z;
      const cubeSize = 4.6 + rise * 2.2;
      const capBaseY = 14.0 + rise * 31.0;

      let ptr = 0;
      let vertCount = 0;
      for (let i = 0; i < this.voxelCloudCells.length; i++) {
        const c = this.voxelCloudCells[i];
        const wx = c.gx * cubeSize * 0.92;
        const wy = capBaseY + c.gy * cubeSize * 0.86;
        const wz = gzZ + c.gz * cubeSize * 0.92;
        if (wy < 0.5) continue;

        let cr, cg, cb;
        if (!c.isCap) {
          cr = 0.86; cg = 0.63; cb = 0.36;
        } else if (c.ny > 0.55) {
          cr = 1.00; cg = 0.96; cb = 0.58;
        } else if (c.ny > 0.05) {
          cr = 1.00; cg = 0.80; cb = 0.16;
        } else {
          cr = 0.96; cg = 0.50; cb = 0.12;
        }

        for (let v = 0; v < tpl.length; v += 13) {
          out[ptr++] = wx + tpl[v] * cubeSize;
          out[ptr++] = wy + tpl[v + 1] * cubeSize;
          out[ptr++] = wz + tpl[v + 2] * cubeSize;
          out[ptr++] = tpl[v + 3];
          out[ptr++] = tpl[v + 4];
          out[ptr++] = tpl[v + 5];
          out[ptr++] = cr;
          out[ptr++] = cg;
          out[ptr++] = cb;
          out[ptr++] = 0;
          out[ptr++] = 0;
          out[ptr++] = 11;
          out[ptr++] = -1;
          vertCount++;
        }
      }

      const gl = this.gl;
      gl.bindBuffer(gl.ARRAY_BUFFER, dyn.vbo);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, out.subarray(0, ptr));
      dyn.activeVerts = vertCount;
    }

    _initTexturesAndFBOs() {
      const gl = this.gl;

      // 1. Danger Sign Canvas Texture
      this.signTex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this.signTex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.signCanvas);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

      // 2. Crisp NEAREST 2D Pixel-Art Textures (Curr & Prev)
      this.pixelTexCurr = this._createNearestTex();
      this.pixelTexPrev = this._createNearestTex();

      // 3. 256x3 RGBA32F Rigid-Body Transform Texture (`uPartTex`)
      this.partTexWidth = 256;
      this.partTexData = new Float32Array(this.partTexWidth * 3 * 4);
      this.partTex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this.partTex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      this._updateRigidBodies(0, false);

      // 4. Directional Shadow Map FBO (1024x1024 DEPTH_COMPONENT24)
      this.shadowSize = 1024;
      this.shadowDepthTex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this.shadowDepthTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, this.shadowSize, this.shadowSize, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

      this.shadowFBO = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFBO);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.shadowDepthTex, 0);
      gl.drawBuffers([gl.NONE]);
      gl.readBuffer(gl.NONE);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);

      // Viewport-sized FBOs (created/resized in resize())
      this.opaqueFBO = null;
      this.stageCurrFBO = null;
      this.stagePrevFBO = null;
    }

    _createNearestTex() {
      const gl = this.gl;
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return tex;
    }

    _createColorFBO(w, h, withDepth) {
      const gl = this.gl;
      const fbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);

      const colorTex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, colorTex);
      const internalFmt = this.hasFloatFBO ? gl.RGBA16F : gl.RGBA8;
      const type = this.hasFloatFBO ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;
      gl.texImage2D(gl.TEXTURE_2D, 0, internalFmt, w, h, 0, gl.RGBA, type, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, colorTex, 0);

      let depthTex = null;
      if (withDepth) {
        depthTex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, depthTex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, w, h, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depthTex, 0);
      }

      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return { fbo, colorTex, depthTex, w, h };
    }

    _disposeFBO(obj) {
      if (!obj) return;
      const gl = this.gl;
      if (obj.colorTex) gl.deleteTexture(obj.colorTex);
      if (obj.depthTex) gl.deleteTexture(obj.depthTex);
      if (obj.fbo) gl.deleteFramebuffer(obj.fbo);
    }

    resize(displayW, displayH) {
      // Cap internal render resolution smartly for crispness + locked 60 FPS
      const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
      const targetH = Math.min(1280, Math.max(480, Math.round(displayH * dpr)));
      const targetW = Math.max(270, Math.round(targetH * (displayW / Math.max(1, displayH))));

      if (this.width === targetW && this.height === targetH && this.opaqueFBO) return;

      this.width = targetW;
      this.height = targetH;
      this.canvas.width = targetW;
      this.canvas.height = targetH;

      this._disposeFBO(this.opaqueFBO);
      this._disposeFBO(this.stageCurrFBO);
      this._disposeFBO(this.stagePrevFBO);

      this.opaqueFBO = this._createColorFBO(targetW, targetH, true);
      this.stageCurrFBO = this._createColorFBO(targetW, targetH, false);
      this.stagePrevFBO = this._createColorFBO(targetW, targetH, false);
    }

    // Update Rigid-Body Destruction Physics for all Shack Planks, Roof Sheets, Sign, Barrels & Flying Debris!
    _updateRigidBodies(shockElapsed, active) {
      const W = this.partTexWidth;
      const buf = this.partTexData;

      for (let i = 0; i < this.rigidParts.length; i++) {
        const p = this.rigidParts[i];
        const r0 = i * 4;
        const r1 = (W + i) * 4;
        const r2 = (2 * W + i) * 4;

        // Pivot (row 1) & normalized rotation axis (row 2)
        buf[r1 + 0] = p.pivot[0];
        buf[r1 + 1] = p.pivot[1];
        buf[r1 + 2] = p.pivot[2];
        buf[r1 + 3] = 0;

        const ax = vec3.norm(p.spinAxis);
        buf[r2 + 0] = ax[0];
        buf[r2 + 1] = ax[1];
        buf[r2 + 2] = ax[2];

        const isSplinter = i >= this.splinterStartId;
        if (!active || shockElapsed <= 0) {
          buf[r0 + 0] = 0;
          buf[r0 + 1] = 0;
          buf[r0 + 2] = 0;
          buf[r0 + 3] = 0;
          buf[r2 + 3] = isSplinter ? 0.0 : 1.0;
          continue;
        }

        // Stagger break-off slightly by Z coordinate (plus continuous waveDelay for V20 flying splinters!)
        const zDelay = p.waveDelay !== undefined ? p.waveDelay : clamp((p.pivot[2] - (-16.5)) * 0.018, 0, 0.30);
        const t = Math.max(0, shockElapsed - zDelay);
        if (t <= 0) {
          buf[r0 + 0] = 0; buf[r0 + 1] = 0; buf[r0 + 2] = 0; buf[r0 + 3] = 0;
          buf[r2 + 3] = isSplinter ? 0.0 : 1.0;
          continue;
        }

        const accelScale = (12.5 * p.drag) / Math.max(0.30, p.mass);
        // Aim flying planks & splinters across and toward the camera lens (eye = [0, 2.05, 11.5])!
        const toCamX = (0.0 - p.pivot[0]) * 0.32;
        const vx = p.randDir[0] * accelScale * 0.30 + toCamX * 1.8;
        const vy = (p.liftBias + p.randDir[1] * 0.38) * accelScale * 0.42;
        const vz = (0.95 + p.randDir[2] * 0.35) * accelScale;

        let dx = vx * t;
        let dy = vy * t - 0.5 * 7.5 * t * t;
        let dz = vz * t;

        // Ground bounce at y = 0.08
        if (p.pivot[1] + dy < 0.08) {
          dy = 0.08 - p.pivot[1] + Math.abs((p.pivot[1] + dy) - 0.08) * 0.28;
        }

        buf[r0 + 0] = dx;
        buf[r0 + 1] = dy;
        buf[r0 + 2] = dz;
        buf[r0 + 3] = t * (4.5 + p.drag * 3.8);
        buf[r2 + 3] = 1.0;
      }

      const gl = this.gl;
      gl.bindTexture(gl.TEXTURE_2D, this.partTex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, W, 3, 0, gl.RGBA, gl.FLOAT, buf);
    }

    _upload2DPixelCanvas(canvas, targetTex) {
      const gl = this.gl;
      gl.bindTexture(gl.TEXTURE_2D, targetTex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    }

    // Evaluate stage physical parameters for any Version 1..20 and local stage time
    _evalStageParams(versionId, localTime, globalTime) {
      const cfg = window.NBConfig;
      const flags = cfg.getFeatureFlags(versionId);
      const T20 = cfg.V20_TIMING;

      let blastProgress = clamp(0.14 + localTime * 0.86, 0.0, 1.4);
      let dawnFactor = flags.isDawn ? 1.0 : 0.0;
      let firelightPower = flags.hasFirelight ? (0.85 + 0.20 * Math.sin(localTime * 5.0) * Math.exp(-localTime)) : 0.0;
      let shockRadius = flags.hasShockwave ? (18.0 + localTime * 165.0) : 0.0;
      let baseSurgeRadius = flags.hasDust ? (26.0 + localTime * 24.0) : 18.0;
      let shockZ = -999.0;
      let dustStorm = 0.0;
      let exposure = 1.0;
      let flashWhiteout = 0.0;
      let shockShake = 0.0;
      let windStrength = 0.0;
      let shockElapsed = 0.0;
      let towerCollapseElapsed = 0.0;
      let mosaicLoop = 0.0;
      let hideBlast = false;

      if (versionId === 20) {
        dawnFactor = 1.0;
        if (localTime < T20.detonation) {
          // Pre-dawn starry night quiet countdown (3, 2, 1)
          hideBlast = true;
          blastProgress = 0.0;
          firelightPower = 0.0;
          shockRadius = 0.0;
          baseSurgeRadius = 0.0;
          exposure = 1.15;
        } else {
          const dtDet = localTime - T20.detonation; // 0 .. 8.1s
          blastProgress = clamp(0.06 + Math.pow(dtDet / 5.2, 0.72) * 1.18, 0.05, 1.42);

          // Blinding thermal flash -> physical camera auto-exposure recovery
          flashWhiteout = Math.exp(-dtDet * 4.8);
          exposure = 1.0 + 3.8 * Math.exp(-dtDet * 2.6);
          firelightPower = 1.45 * Math.exp(-dtDet * 0.14) + 0.72;

          // Supersonic shockwave racing from z = -175 m to camera at z = +11.5 m (186.5 m world span over 4.9s)
          const travelFrac = dtDet / (T20.shockArrival - T20.detonation);
          shockRadius = travelFrac * 186.5;
          baseSurgeRadius = Math.min(205.0, 22.0 + Math.pow(Math.max(0, travelFrac), 1.12) * 172.0);
          shockZ = cfg.GROUND_ZERO_Z + shockRadius;

          // Radio tower at z = -95 buckles right when shockwave passes!
          if (localTime >= T20.towerHitTime) {
            towerCollapseElapsed = localTime - T20.towerHitTime;
          }

          // SHOCKWAVE ARRIVES AT CAMERA (localTime >= 6.4s)!
          if (localTime >= T20.shockArrival) {
            shockElapsed = localTime - T20.shockArrival;
            shockShake = Math.exp(-shockElapsed * 1.45);
            windStrength = clamp(1.25 * Math.exp(-shockElapsed * 0.35), 0.15, 1.25);
            // Blinding wall of desert dust swells in, peaking around +1.0s then clearing slightly for credits
            const surgeIn = smoothstep(0.0, 0.48, shockElapsed);
            const settle = 1.0 - 0.30 * smoothstep(1.2, 2.8, shockElapsed);
            dustStorm = surgeIn * settle;
          }

          // Final mosaic loop back into Version 1
          if (localTime >= T20.mosaicStart) {
            mosaicLoop = clamp((localTime - T20.mosaicStart) / (T20.totalDur - T20.mosaicStart), 0.0, 1.0);
          }
        }
      }

      return {
        versionId,
        flags,
        globalTime,
        blastProgress,
        hideBlast,
        dawnFactor,
        firelightPower,
        shockRadius,
        baseSurgeRadius,
        shockZ,
        dustStorm,
        exposure,
        flashWhiteout,
        shockShake,
        windStrength,
        shockElapsed,
        towerCollapseElapsed,
        mosaicLoop
      };
    }

    _drawVAO(mesh) {
      const gl = this.gl;
      gl.bindVertexArray(mesh.vao);
      gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
    }

    // Render a complete 3D version (V5..V20) into targetStageFBO
    _render3DStage(params, targetStageFBO) {
      const gl = this.gl;
      const cfg = window.NBConfig;
      const v = params.versionId;
      const aspect = this.width / Math.max(1, this.height);

      // Update rigid bodies for V20 blast destruction (or static reset for V5..V19)
      const destructActive = (v === 20 && params.shockElapsed > 0);
      this._updateRigidBodies(params.shockElapsed, destructActive);

      // Camera Position & Target (with subtle handheld sway in V19/V20 + violent blast shake on V20 impact!)
      const eye = [cfg.CAMERA_POS[0], cfg.CAMERA_POS[1], cfg.CAMERA_POS[2]];
      const target = [cfg.CAMERA_TARGET[0], cfg.CAMERA_TARGET[1], cfg.CAMERA_TARGET[2]];

      if (v >= 19) {
        const t = params.globalTime;
        eye[0] += Math.sin(t * 1.35) * 0.025;
        eye[1] += Math.cos(t * 1.85) * 0.018;
        target[0] += Math.sin(t * 0.95 + 1.0) * 0.18;
        target[1] += Math.cos(t * 1.25 + 0.4) * 0.16;
      }
      if (params.shockShake > 0.002) {
        const t = params.globalTime;
        const sh = params.shockShake;
        eye[0] += (Math.sin(t * 67.0) * 0.22 + Math.cos(t * 43.0) * 0.14) * sh;
        eye[1] += (Math.cos(t * 79.0) * 0.18 + Math.sin(t * 51.0) * 0.12) * sh;
        eye[2] += Math.sin(t * 38.0) * 0.25 * sh;
        target[1] -= 1.4 * sh * Math.sin(params.shockElapsed * 18.0);
      }

      const fovRad = (50.0 + params.shockShake * 6.5) * Math.PI / 180.0;
      const proj = mat4.perspective(fovRad, aspect, 0.35, 700.0);
      const view = mat4.lookAt(eye, target, [0, 1, 0]);
      const viewProj = mat4.multiply(proj, view);
      const invViewProj = mat4.invert(viewProj);

      // Sun & Fireball Light Coordinates
      const sunDir = vec3.norm([-0.52, 0.72, 0.45]);
      const fireballY = 14.0 + params.blastProgress * 32.0;
      const fireballPos = [0.0, fireballY, cfg.GROUND_ZERO_Z];

      // Directional Shadow Matrix: tracks Sun in daytime (V6..V13) and Nuclear Fireball in V14..V20!
      const useFireShadow = (v >= 14 && params.firelightPower > 0.05);
      const lightDir = useFireShadow
        ? vec3.norm([0.0, fireballY - 1.0, cfg.GROUND_ZERO_Z - (-10.0)])
        : sunDir;
      const shadowCenter = [0.0, 1.0, -14.0];
      const lightEye = vec3.add(shadowCenter, vec3.scale(lightDir, 45.0));
      const lightView = mat4.lookAt(lightEye, shadowCenter, [0, 1, 0]);
      const lightProj = mat4.ortho(-22.0, 22.0, -18.0, 24.0, 1.0, 110.0);
      const lightVP = mat4.multiply(lightProj, lightView);

      const identModel = mat4.identity();

      // Articulated Truck Matrix (lurches onto right wheels & slides backward when shockwave hits!)
      let truckRoll = 0, truckPitch = 0, truckLift = 0, truckSlideZ = 0;
      if (destructActive) {
        const st = params.shockElapsed;
        const env = Math.exp(-st * 1.65);
        truckRoll = Math.max(-0.06, Math.sin(st * 7.2) * 0.30 * env + 0.08 * env);
        truckPitch = -Math.sin(st * 5.8) * 0.11 * env;
        truckLift = Math.max(0, Math.sin(st * 7.2) * 0.24 * env);
        truckSlideZ = Math.min(0.85, st * 0.55);
      }
      const truckModel = mat4.fromTRS(
        [this.truckBasePos[0], this.truckBasePos[1] + truckLift, this.truckBasePos[2] + truckSlideZ],
        [truckPitch, this.truckBaseYaw, truckRoll],
        [1, 1, 1]
      );

      // Articulated Radio Tower Matrix (buckles & collapses sideways at localTime >= 5.35s in V20!)
      let towerCollapseAngle = 0;
      if (v === 20 && params.towerCollapseElapsed > 0) {
        towerCollapseAngle = -Math.min(1.42, Math.pow(params.towerCollapseElapsed * 0.68, 1.75));
      }
      const towerModel = mat4.fromTRS(
        this.towerBasePos,
        [0.12 * Math.abs(towerCollapseAngle), 0, towerCollapseAngle],
        [1, 1, 1]
      );

      // Animated Solid Mushroom Cloud Transform (used for V6..V10)
      const cloudGrow = Math.pow(clamp(params.blastProgress, 0.05, 1.35), 0.74);
      const solidCloudModel = mat4.fromTRS(
        [0.0, -6.0 + cloudGrow * 8.0, cfg.GROUND_ZERO_Z],
        [0, params.globalTime * 0.08, 0],
        [0.52 + cloudGrow * 0.58, 0.36 + cloudGrow * 0.74, 0.52 + cloudGrow * 0.58]
      );

      // ===================================================================
      // PASS 1: DIRECTIONAL SHADOW MAP (V6..V20)
      // ===================================================================
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFBO);
      gl.viewport(0, 0, this.shadowSize, this.shadowSize);
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LESS);
      gl.depthMask(true);
      gl.clear(gl.DEPTH_BUFFER_BIT);

      if (v >= 6) {
        const sp = this.shadowProg;
        gl.useProgram(sp.prog);
        gl.uniformMatrix4fv(sp.u.uLightVP, false, lightVP);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.partTex);
        gl.uniform1i(sp.u.uPartTex, 0);

        if (v <= 7) {
          gl.uniform1i(sp.u.uUseParts, 0);
          gl.uniformMatrix4fv(sp.u.uModel, false, identModel);
          this._drawVAO(this.lowPolySceneMesh);
        } else {
          gl.uniform1i(sp.u.uUseParts, 0);
          gl.uniformMatrix4fv(sp.u.uModel, false, identModel);
          this._drawVAO(this.realBaseMesh);
          if (v >= 9) this._drawVAO(this.realDetailMesh);

          gl.uniformMatrix4fv(sp.u.uModel, false, truckModel);
          this._drawVAO(this.truckMesh);

          // Destructible shack, sign & barrels
          gl.uniform1i(sp.u.uUseParts, 1);
          gl.uniformMatrix4fv(sp.u.uModel, false, identModel);
          this._drawVAO(this.shackMesh);
          if (destructActive) {
            this._drawVAO(this.splintersMesh);
          }
        }
      }

      // ===================================================================
      // PASS 2: 3D OPAQUE GEOMETRY PASS -> opaqueFBO
      // ===================================================================
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.opaqueFBO.fbo);
      gl.viewport(0, 0, this.width, this.height);
      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(true);
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

      const mp = this.sceneProg;
      gl.useProgram(mp.prog);
      gl.uniformMatrix4fv(mp.u.uViewProj, false, viewProj);
      gl.uniformMatrix4fv(mp.u.uLightVP, false, lightVP);
      gl.uniform1i(mp.u.uVersion, v);
      gl.uniform1f(mp.u.uTime, params.globalTime);
      gl.uniform1f(mp.u.uBlastProgress, params.blastProgress);
      gl.uniform3fv(mp.u.uCamPos, eye);
      gl.uniform3fv(mp.u.uSunDir, sunDir);
      gl.uniform3fv(mp.u.uFireballPos, fireballPos);
      gl.uniform1f(mp.u.uFirelightPower, params.firelightPower);
      gl.uniform1f(mp.u.uDawnFactor, params.dawnFactor);
      gl.uniform1f(mp.u.uDustStorm, params.dustStorm);
      gl.uniform1f(mp.u.uShockZ, params.shockZ);
      gl.uniform1f(mp.u.uWindStrength, params.windStrength);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.partTex);
      gl.uniform1i(mp.u.uPartTex, 0);

      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.shadowDepthTex);
      gl.uniform1i(mp.u.uShadowMap, 1);

      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, this.signTex);
      gl.uniform1i(mp.u.uSignTex, 2);

      if (v === 5) {
        // V5 (+ 3D): True 3D Voxels!
        gl.uniform1i(mp.u.uUseParts, 0);
        gl.uniformMatrix4fv(mp.u.uModel, false, identModel);
        this._drawVAO(this.voxelStaticMesh);

        this._updateVoxelCloudMesh(params.blastProgress);
        gl.bindVertexArray(this.voxelCloudDynamic.vao);
        gl.drawArrays(gl.TRIANGLES, 0, this.voxelCloudDynamic.activeVerts);
      } else if (v <= 7) {
        // V6 (+ SUNLIGHT) & V7 (+ TEXTURES): Low-Poly Faceted 3D!
        gl.uniform1i(mp.u.uUseParts, 0);
        gl.uniformMatrix4fv(mp.u.uModel, false, identModel);
        this._drawVAO(this.lowPolySceneMesh);

        gl.uniformMatrix4fv(mp.u.uModel, false, solidCloudModel);
        this._drawVAO(this.lowPolyCloudMesh);
      } else {
        // V8..V20: Realistic Desert Terrain, Props, Articulated Vehicles & Rigid-Body Destruction!
        gl.uniform1i(mp.u.uUseParts, 0);
        gl.uniformMatrix4fv(mp.u.uModel, false, identModel);
        this._drawVAO(this.realBaseMesh);
        if (v >= 9) {
          this._drawVAO(this.realDetailMesh);
        }

        gl.uniformMatrix4fv(mp.u.uModel, false, truckModel);
        this._drawVAO(this.truckMesh);

        gl.uniformMatrix4fv(mp.u.uModel, false, towerModel);
        this._drawVAO(this.towerMesh);

        if (v <= 10) {
          // V8..V10 use the high-detail displaced pyroclastic mesh before V11 unlocks volumetric raymarching
          gl.uniformMatrix4fv(mp.u.uModel, false, solidCloudModel);
          this._drawVAO(this.solidCloudMesh);
        }

        // Destructible Shack, DANGER Sign, Barrels & Flying Debris Planks!
        gl.uniform1i(mp.u.uUseParts, 1);
        gl.uniformMatrix4fv(mp.u.uModel, false, identModel);
        this._drawVAO(this.shackMesh);
        if (destructActive) {
          this._drawVAO(this.splintersMesh);
        }
      }

      // ===================================================================
      // PASS 3: SKY, STARS, CLOUDS & VOLUMETRIC MUSHROOM RAYMARCHER -> targetStageFBO
      // ===================================================================
      gl.bindFramebuffer(gl.FRAMEBUFFER, targetStageFBO.fbo);
      gl.viewport(0, 0, this.width, this.height);
      gl.disable(gl.DEPTH_TEST);

      const vp = this.volProg;
      gl.useProgram(vp.prog);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.opaqueFBO.colorTex);
      gl.uniform1i(vp.u.uSceneColor, 0);

      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.opaqueFBO.depthTex);
      gl.uniform1i(vp.u.uSceneDepth, 1);

      gl.uniformMatrix4fv(vp.u.uInvViewProj, false, invViewProj);
      gl.uniform3fv(vp.u.uCamPos, eye);
      gl.uniform1i(vp.u.uVersion, params.hideBlast ? 12 : v); // during V20 3-2-1 countdown, render starry night sky + clouds without mushroom!
      if (params.hideBlast) {
        // Still show V15+ starry clouds during countdown, but zero mushroom density by pushing GroundZero far below
        gl.uniform1i(vp.u.uVersion, 15);
        gl.uniform3f(vp.u.uGroundZero, 0.0, -500.0, cfg.GROUND_ZERO_Z);
      } else {
        gl.uniform3f(vp.u.uGroundZero, 0.0, 0.0, cfg.GROUND_ZERO_Z);
      }
      gl.uniform1f(vp.u.uTime, params.globalTime);
      gl.uniform1f(vp.u.uBlastProgress, params.blastProgress);
      gl.uniform1f(vp.u.uDawnFactor, params.dawnFactor);
      gl.uniform1f(vp.u.uFirelightPower, params.firelightPower);
      gl.uniform3fv(vp.u.uSunDir, sunDir);
      gl.uniform1f(vp.u.uShockRadius, params.shockRadius);
      gl.uniform1f(vp.u.uBaseSurgeRadius, params.baseSurgeRadius);
      gl.uniform1f(vp.u.uDustStorm, params.dustStorm);

      gl.bindVertexArray(this.emptyVAO);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }

    // Main entry called every frame!
    renderFrame(versionId, localTime, globalTime, allowPortalTransition) {
      const gl = this.gl;
      const cfg = window.NBConfig;
      const aspect = this.width / Math.max(1, this.height);
      const vCfg = cfg.VERSIONS[versionId - 1];

      // Determine whether an expanding shockwave portal transition from (versionId - 1) is active
      const TRANSITION_DUR = 0.42;
      const inTransition = allowPortalTransition && versionId >= 2 && versionId <= 19 && localTime < TRANSITION_DUR;
      const transitionFrac = inTransition ? clamp(localTime / TRANSITION_DUR, 0.0, 1.0) : 1.0;

      // 1. Render Current Stage -> currSourceTex
      const currParams = this._evalStageParams(versionId, localTime, globalTime);
      let currTex = null;
      let currModeCode = 0; // 0 = 2D pixel sRGB, 1 = 3D non-HDR (V5-V10), 2 = 3D HDR ACES (V11-V20)

      if (versionId <= 4) {
        const c2d = window.NBPixel2D.render(versionId, currParams.blastProgress, aspect);
        this._upload2DPixelCanvas(c2d, this.pixelTexCurr);
        currTex = this.pixelTexCurr;
        currModeCode = 0;
      } else {
        this._render3DStage(currParams, this.stageCurrFBO);
        currTex = this.stageCurrFBO.colorTex;
        currModeCode = (versionId >= 11) ? 2 : 1;
      }

      // 2. If in Shockwave Portal Transition, also render Previous Stage continuing to rise!
      let prevTex = currTex;
      let prevModeCode = currModeCode;
      if (inTransition) {
        const prevId = versionId - 1;
        const prevLocalTime = 1.0 + localTime; // continues smoothly past 1.0s!
        const prevParams = this._evalStageParams(prevId, prevLocalTime, globalTime);
        if (prevId <= 4) {
          const p2d = window.NBPixel2D.render(prevId, prevParams.blastProgress, aspect);
          this._upload2DPixelCanvas(p2d, this.pixelTexPrev);
          prevTex = this.pixelTexPrev;
          prevModeCode = 0;
        } else {
          this._render3DStage(prevParams, this.stagePrevFBO);
          prevTex = this.stagePrevFBO.colorTex;
          prevModeCode = (prevId >= 11) ? 2 : 1;
        }
      }

      // 3. Final Dual-Scene Portal Transition & Real Camera Post-Processing -> Screen
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, this.width, this.height);
      gl.disable(gl.DEPTH_TEST);

      const cp = this.compProg;
      gl.useProgram(cp.prog);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, currTex);
      gl.uniform1i(cp.u.uCurrTex, 0);

      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, prevTex);
      gl.uniform1i(cp.u.uPrevTex, 1);

      gl.uniform2f(cp.u.uResolution, this.width, this.height);
      gl.uniform1f(cp.u.uTransition, transitionFrac);
      gl.uniform1i(cp.u.uPortalStyle, vCfg.portalStyle);
      gl.uniform2f(cp.u.uPortalOrigin, 0.5, 0.37); // Ground Zero horizon origin in screen UV (y=0 bottom, 0.37 = 63% from top!)
      gl.uniform1i(cp.u.uCurrIsHDR, currModeCode);
      gl.uniform1i(cp.u.uPrevIsHDR, prevModeCode);
      gl.uniform1i(cp.u.uRealCamera, currParams.flags.hasRealCamera ? 1 : 0);
      gl.uniform1f(cp.u.uExposure, currParams.exposure);
      gl.uniform1f(cp.u.uFlashWhiteout, currParams.flashWhiteout);
      gl.uniform1f(cp.u.uShockShake, currParams.shockShake);
      gl.uniform1f(cp.u.uMosaicLoop, currParams.mosaicLoop);
      gl.uniform1f(cp.u.uTime, globalTime);

      gl.bindVertexArray(this.emptyVAO);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
  }

  window.NuclearBlastEngine = NuclearBlastEngine;
})();
