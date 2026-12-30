// WebGL2 GLSL ES 3.00 Shader Suite:
// 1. Shadow Depth Pass (with GPU rigid-body transform texture lookup)
// 2. 3D Scene Uber-Shader (V5 Voxels, V6-V7 Low-Poly, V8-V20 PBR + Cracked Desert + Wet Road Puddle Fireball Reflections)
// 3. Depth-Integrated Sky, Twinkling Stars, Firelit Clouds, Volumetric Pyroclastic Nuclear Mushroom Cloud & Shockwave Raymarcher
// 4. Dual-FBO Shockwave Portal Transition & Physical Cinema Camera Post-Processor (HDR Bloom, Auto-Exposure, ACES, Chromatic Aberration)
(function () {
  'use strict';

  const RIGID_BODY_GLSL = `
    uniform sampler2D uPartTex;
    uniform int uUseParts;

    vec3 rotateAxisAngle(vec3 v, vec3 axis, float angle) {
      float s = sin(angle);
      float c = cos(angle);
      return v * c + cross(axis, v) * s + axis * dot(axis, v) * (1.0 - c);
    }

    void applyPartTransform(int partId, inout vec3 pos, inout vec3 norm) {
      if (uUseParts == 1 && partId >= 0) {
        vec4 row0 = texelFetch(uPartTex, ivec2(partId, 0), 0); // xyz = offset, w = angle
        vec4 row1 = texelFetch(uPartTex, ivec2(partId, 1), 0); // xyz = pivot,  w = packed axis/scale
        vec4 row2 = texelFetch(uPartTex, ivec2(partId, 2), 0); // xyz = unit rot axis, w = scale
        vec3 local = (pos - row1.xyz) * row2.w;
        if (abs(row0.w) > 0.0001) {
          local = rotateAxisAngle(local, row2.xyz, row0.w);
          norm  = rotateAxisAngle(norm,  row2.xyz, row0.w);
        }
        pos = row1.xyz + local + row0.xyz;
      }
    }
  `;

  // =========================================================================
  // 1. DIRECTIONAL SHADOW MAP PASS
  // =========================================================================
  const SHADOW_VS = `#version 300 es
    precision highp float;
    layout(location = 0) in vec3 aPos;
    layout(location = 1) in vec3 aNormal;
    layout(location = 5) in float aPartId;

    uniform mat4 uLightVP;
    uniform mat4 uModel;
    ${RIGID_BODY_GLSL}

    void main() {
      vec3 p = aPos;
      vec3 n = aNormal;
      applyPartTransform(int(aPartId + 0.5 * sign(aPartId)), p, n);
      vec4 wp = uModel * vec4(p, 1.0);
      gl_Position = uLightVP * wp;
    }
  `;

  const SHADOW_FS = `#version 300 es
    precision highp float;
    void main() {}
  `;

  // =========================================================================
  // 2. 3D SCENE UBER-SHADER (V5..V20)
  // =========================================================================
  const SCENE_VS = `#version 300 es
    precision highp float;
    layout(location = 0) in vec3 aPos;
    layout(location = 1) in vec3 aNormal;
    layout(location = 2) in vec3 aColor;
    layout(location = 3) in vec2 aUV;
    layout(location = 4) in float aMatId;
    layout(location = 5) in float aPartId;

    uniform mat4 uViewProj;
    uniform mat4 uLightVP;
    uniform mat4 uModel;
    uniform float uTime;
    uniform float uWindStrength;
    ${RIGID_BODY_GLSL}

    out vec3 vWorldPos;
    out vec3 vNormal;
    out vec3 vColor;
    out vec2 vUV;
    flat out int vMatId;
    out vec4 vShadowCoord;

    void main() {
      vec3 p = aPos;
      vec3 n = aNormal;
      int pid = aPartId < -0.5 ? -1 : int(aPartId + 0.5);
      applyPartTransform(pid, p, n);

      int matId = int(aMatId + 0.5);
      // Whip power lines & scrub bushes dynamically when blast wind hits!
      if (matId == 12 && uWindStrength > 0.01) {
        float sagFactor = fract(sin(p.z * 0.37) * 43758.5);
        p.x += sin(uTime * 28.0 + p.z * 0.5) * 0.42 * uWindStrength;
        p.y += cos(uTime * 23.0 + p.z * 0.7 + sagFactor) * 0.25 * uWindStrength;
      } else if (matId == 7 && uWindStrength > 0.01 && p.y > 0.15) {
        p.z += uWindStrength * p.y * 0.45;
        p.x += sin(uTime * 20.0 + p.x * 3.0) * 0.14 * uWindStrength * p.y;
      }

      vec4 wp = uModel * vec4(p, 1.0);
      vWorldPos = wp.xyz;
      vNormal = normalize(mat3(uModel) * n);
      vColor = aColor;
      vUV = aUV;
      vMatId = matId;
      vShadowCoord = uLightVP * wp;
      gl_Position = uViewProj * wp;
    }
  `;

  const SCENE_FS = `#version 300 es
    precision highp float;

    in vec3 vWorldPos;
    in vec3 vNormal;
    in vec3 vColor;
    in vec2 vUV;
    flat in int vMatId;
    in vec4 vShadowCoord;

    uniform int uVersion;
    uniform float uTime;
    uniform float uBlastProgress;
    uniform vec3 uCamPos;
    uniform vec3 uSunDir;
    uniform vec3 uFireballPos;
    uniform float uFirelightPower;
    uniform float uDawnFactor;      // 0 = daytime, 1 = pre-dawn night
    uniform float uDustStorm;       // 0..1 engulfing sandstorm at V20 impact
    uniform float uShockZ;          // Z position of approaching shockwave front
    uniform sampler2D uShadowMap;
    uniform sampler2D uSignTex;

    out vec4 fragColor;

    // Fast procedural hashes & 2D/3D noise
    float hash12(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    float noise2(vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      vec2 u = f * f * (3.0 - 2.0 * f);
      return mix(
        mix(hash12(i + vec2(0.0, 0.0)), hash12(i + vec2(1.0, 0.0)), u.x),
        mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x),
        u.y
      );
    }

    float fbm2(vec2 p) {
      float v = 0.0, a = 0.5;
      mat2 rot = mat2(0.8, -0.6, 0.6, 0.8);
      for (int i = 0; i < 4; i++) {
        v += a * noise2(p);
        p = rot * p * 2.05;
        a *= 0.5;
      }
      return v;
    }

    // Voronoi cellular distance for cracked desert mud playa!
    float voronoiCracks(vec2 p) {
      vec2 n = floor(p);
      vec2 f = fract(p);
      float md1 = 8.0, md2 = 8.0;
      for (int j = -1; j <= 1; j++) {
        for (int i = -1; i <= 1; i++) {
          vec2 g = vec2(float(i), float(j));
          vec2 o = vec2(hash12(n + g), hash12(n + g + 17.3));
          vec2 r = g + o - f;
          float d = dot(r, r);
          if (d < md1) { md2 = md1; md1 = d; }
          else if (d < md2) { md2 = d; }
        }
      }
      return sqrt(md2) - sqrt(md1);
    }

    float sampleShadow(vec4 sc, float bias) {
      vec3 proj = sc.xyz / max(sc.w, 0.0001);
      proj = proj * 0.5 + 0.5;
      if (proj.x < 0.0 || proj.x > 1.0 || proj.y < 0.0 || proj.y > 1.0 || proj.z > 1.0) return 1.0;
      float sum = 0.0;
      vec2 texel = 1.0 / vec2(textureSize(uShadowMap, 0));
      for (int y = -1; y <= 1; y++) {
        for (int x = -1; x <= 1; x++) {
          float d = texture(uShadowMap, proj.xy + vec2(float(x), float(y)) * texel).r;
          sum += (proj.z - bias <= d) ? 1.0 : 0.0;
        }
      }
      return sum / 9.0;
    }

    // Analytic + turbulent procedural reflection of the sky & blazing mushroom cloud in wet road puddles!
    vec3 evalPuddleReflection(vec3 worldPos, vec3 reflDir) {
      vec3 rd = normalize(vec3(reflDir.x, max(0.015, reflDir.y), reflDir.z));

      // Base sky color reflected in puddle
      vec3 daySky = mix(vec3(0.55, 0.76, 0.96), vec3(0.18, 0.48, 0.88), clamp(rd.y * 2.2, 0.0, 1.0));
      vec3 nightSky = mix(vec3(0.05, 0.06, 0.13), vec3(0.02, 0.03, 0.08), clamp(rd.y * 2.0, 0.0, 1.0));
      vec3 sky = mix(daySky, nightSky, uDawnFactor);

      // Firelight scatter in reflected sky & under-lit clouds
      vec3 toFire = normalize(vec3(uFireballPos.x - worldPos.x, 0.0, uFireballPos.z - worldPos.z));
      float azim = max(0.0, dot(normalize(vec3(rd.x, 0.0, rd.z)), toFire));
      float fireGlow = pow(azim, 4.0) * exp(-rd.y * 3.8) * uFirelightPower;
      sky += vec3(1.0, 0.46, 0.12) * fireGlow * 0.65;

      if (uVersion >= 15) {
        vec2 cloudUV = rd.xz / (rd.y + 0.12) * 0.35 + vec2(uTime * 0.01, 0.0);
        float cl = smoothstep(0.46, 0.78, fbm2(cloudUV * 2.4));
        vec3 clCol = mix(vec3(0.06, 0.07, 0.12), vec3(1.0, 0.48, 0.14) * (0.4 + 0.9 * uFirelightPower), pow(azim, 2.0));
        sky = mix(sky, clCol, cl * 0.72 * smoothstep(0.02, 0.25, rd.y));
      }

      // Intersect reflected ray with plane z = uFireballPos.z (-175) to mirror the blazing nuclear mushroom cloud!
      if (rd.z < -0.05 && uFirelightPower > 0.02) {
        float tHit = (uFireballPos.z - worldPos.z) / rd.z;
        if (tHit > 0.0) {
          vec3 hit = worldPos + rd * tHit;
          float rise = clamp(uBlastProgress, 0.0, 1.4);
          float capY = 14.0 + rise * 35.0;
          float capRX = 18.0 + rise * 19.0;
          float capRY = 13.0 + rise * 13.0;

          vec2 qCap = vec2(hit.x / capRX, (hit.y - capY) / capRY);
          float turb = fbm2(hit.xy * 0.09 - vec2(0.0, uTime * 0.65)) * 0.38;
          float dCap = length(qCap) - turb;

          float stemW = 7.5 + rise * 5.5;
          float inStem = (hit.y > 0.0 && hit.y < capY)
            ? smoothstep(1.0, 0.35, abs(hit.x) / (stemW * (1.25 - 0.35 * hit.y / max(capY, 1.0))) - turb * 0.5)
            : 0.0;
          float inCap = smoothstep(1.05, 0.45, dCap);
          float mask = max(inCap, inStem * 0.85);

          if (mask > 0.01) {
            float coreHeat = clamp(1.18 - length(qCap) * 0.85 + turb * 0.7, 0.0, 1.0);
            vec3 fireCol = mix(vec3(0.45, 0.14, 0.04), vec3(1.0, 0.48, 0.08), smoothstep(0.0, 0.55, coreHeat));
            fireCol = mix(fireCol, vec3(1.0, 0.94, 0.68) * 3.8, smoothstep(0.45, 0.95, coreHeat));
            sky = mix(sky, fireCol * (0.6 + 0.95 * uFirelightPower), mask);
          }
        }
      }
      return sky;
    }

    void main() {
      // === VERSION 5 (+ 3D VOXELS): Crisp blocky 3D voxel look ===
      if (uVersion == 5) {
        vec3 fn = normalize(cross(dFdx(vWorldPos), dFdy(vWorldPos)));
        if (vMatId == 11) {
          // Animated voxel mushroom cloud cubes
          fragColor = vec4(vColor, 1.0);
          return;
        }
        float faceShade = 0.84 + 0.16 * max(0.0, dot(fn, normalize(vec3(-0.4, 0.85, 0.35))));
        fragColor = vec4(vColor * faceShade, 1.0);
        return;
      }

      // Compute normal: flat-faceted for V6 & V7 low-poly, smooth/perturbed for V8..V20!
      vec3 N = (uVersion <= 7)
        ? normalize(cross(dFdx(vWorldPos), dFdy(vWorldPos)))
        : normalize(vNormal);

      vec3 V = normalize(uCamPos - vWorldPos);
      float distCam = length(uCamPos - vWorldPos);

      // Solid fireball mesh rendering for V6..V10 (before V11 switches to GPU Volumetric Raymarching!)
      if (vMatId == 11) {
        vec3 baseC = vColor;
        if (uVersion == 7) {
          // V7 (+ TEXTURES): Cellular pixelated fire texture on low-poly cloud
          vec2 puv = floor(vWorldPos.xy * 0.65) / 0.65;
          float cell = noise2(puv * 0.25 + vec2(0.0, -uTime * 0.5));
          baseC = mix(vec3(0.92, 0.40, 0.12), vec3(1.0, 0.95, 0.45), smoothstep(0.25, 0.82, cell + (vWorldPos.y - 18.0) * 0.012));
        } else if (uVersion >= 8) {
          // V8..V10: Smooth pyroclastic displaced mesh with warm inner crevices & sunlit lobes
          float n1 = fbm2(vWorldPos.xy * 0.12 - vec2(0.0, uTime * 0.35));
          float sunLit = 0.5 + 0.5 * dot(N, uSunDir);
          float heightGrad = clamp((vWorldPos.y - 6.0) / 48.0, 0.0, 1.0);
          vec3 dustSmoke = vec3(0.86, 0.72, 0.52) * (0.65 + 0.45 * sunLit);
          vec3 hotGold = mix(vec3(0.92, 0.34, 0.09), vec3(1.0, 0.93, 0.42), clamp(sunLit * 0.65 + n1 * 0.55, 0.0, 1.0));
          if (uVersion == 10) {
            // V10 (+ MATERIALS): Richer subsurface scattering & smoky contrast
            hotGold = mix(vec3(0.62, 0.22, 0.09), vec3(1.0, 0.88, 0.35) * 1.22, pow(clamp(sunLit * 0.55 + n1 * 0.65, 0.0, 1.0), 1.2));
          }
          baseC = mix(dustSmoke, hotGold, smoothstep(0.18, 0.58, heightGrad));
        } else {
          // V6 (+ SUNLIGHT): Crisp flat-faceted solar shading on low-poly cloud
          float nl = max(0.0, dot(N, uSunDir));
          baseC *= (0.72 + 0.38 * nl);
        }
        fragColor = vec4(baseC, 1.0);
        return;
      }

      // === ALBEDO, ROUGHNESS, METALLIC & MICRO-NORMALS ACROSS V6..V20 ===
      vec3 albedo = vColor;
      float roughness = 0.85;
      float metallic = 0.0;
      float puddleMask = 0.0;

      // V7 (+ TEXTURES): Pixelated procedural textures on low-poly ground, road & house
      if (uVersion == 7) {
        vec2 qXZ = floor(vWorldPos.xz * 2.5) / 2.5;
        float texN = hash12(qXZ);
        if (vMatId == 0 || vMatId == 1) {
          albedo *= (0.86 + 0.24 * texN);
        } else if (vMatId == 3 || vMatId == 4) {
          vec2 qXY = floor(vWorldPos.xy * 4.0) / 4.0;
          albedo *= (0.90 + 0.16 * hash12(qXY + vWorldPos.z));
        }
      }

      // V8+ Sign Texture ("DANGER / BLAST AREA / KEEP OUT")
      if (vMatId == 6 && uVersion >= 8) {
        albedo = texture(uSignTex, vUV).rgb;
        roughness = 0.65;
      }

      // V8..V9 Pickup Truck is retro turquoise-blue; V10+ (+ MATERIALS) upgrades to weathered dusty cream-white/patina!
      if (vMatId == 9) {
        if (uVersion < 10) {
          albedo = vec3(0.20, 0.66, 0.80);
          roughness = 0.55;
        } else {
          float dustLine = smoothstep(1.05, 0.35, vWorldPos.y) * 0.42;
          float wear = fbm2(vWorldPos.xz * 2.4 + vWorldPos.y * 3.1);
          albedo = mix(vec3(0.76, 0.78, 0.77), vec3(0.56, 0.46, 0.36), dustLine + smoothstep(0.62, 0.88, wear) * 0.35);
          roughness = mix(0.26, 0.78, dustLine);
          metallic = 0.15;
        }
      }

      // V9+ (+ DETAILS): Cracked desert playa clay on shoulders & wood plank grain
      if (uVersion >= 9) {
        if (vMatId == 0 || vMatId == 1) {
          float grain = fbm2(vWorldPos.xz * 3.5);
          albedo *= (0.86 + 0.26 * grain);

          // Cracked desert clay polygons on right/left shoulders (clearly visible in 00:08-00:25!)
          float shoulderMask = smoothstep(1.5, 2.5, abs(vWorldPos.x)) * smoothstep(9.0, 3.2, abs(vWorldPos.x)) * smoothstep(-32.0, 2.0, vWorldPos.z);
          if (shoulderMask > 0.01) {
            float crack = voronoiCracks(vWorldPos.xz * 2.35);
            float crackLine = 1.0 - smoothstep(0.02, 0.085, crack);
            albedo = mix(albedo, albedo * 0.38, crackLine * shoulderMask * 0.85);
            N = normalize(N + vec3((crack - 0.1) * 0.25 * shoulderMask, 0.0, 0.0));
          }
        }
      }

      // V10+ (+ MATERIALS): Full PBR weathering, rusted corrugated tin roof, peeling shack paint, chrome & glass!
      if (uVersion >= 10) {
        if (vMatId == 0 || vMatId == 1) {
          // Fine sand/gravel micro-normal perturbation
          float e = 0.04;
          float h0 = fbm2(vWorldPos.xz * 7.5);
          float hx = fbm2((vWorldPos.xz + vec2(e, 0.0)) * 7.5);
          float hz = fbm2((vWorldPos.xz + vec2(0.0, e)) * 7.5);
          N = normalize(N + vec3(h0 - hx, 0.0, h0 - hz) * 2.4);
          roughness = 0.90;
          // Darker tire-track dirt ruts on road
          if (vMatId == 1) {
            float rut = exp(-pow((abs(vWorldPos.x) - 0.76) / 0.42, 2.0));
            albedo = mix(albedo, albedo * 0.74, rut * 0.75);
          }
        } else if (vMatId == 3) {
          // Peeling white paint over aged grey-brown desert wood planks
          float peel = fbm2(vec2(vWorldPos.x * 2.2 + vWorldPos.z * 2.2, vWorldPos.y * 6.5));
          vec3 bareWood = vec3(0.38, 0.30, 0.22);
          albedo = mix(albedo, bareWood, smoothstep(0.56, 0.74, peel) * 0.75);
          roughness = 0.82;
        } else if (vMatId == 4) {
          // Corrugated tin roof ridges + heavy orange-brown desert rust patches!
          float ridge = sin((vWorldPos.z * 22.0) + (vWorldPos.x * 3.0));
          N = normalize(N + vec3(0.0, 0.0, cos(vWorldPos.z * 22.0)) * 0.32);
          float rustNoise = fbm2(vWorldPos.xz * 1.9);
          vec3 rustCol = vec3(0.46, 0.19, 0.09);
          vec3 tinSteel = vec3(0.58, 0.60, 0.62) * (0.92 + 0.08 * ridge);
          float isRust = smoothstep(0.40, 0.64, rustNoise);
          albedo = mix(tinSteel, rustCol, isRust);
          metallic = mix(0.78, 0.08, isRust);
          roughness = mix(0.34, 0.86, isRust);
        } else if (vMatId == 5) {
          // Metallic chrome / steel / barrels / transformer
          metallic = 0.82;
          roughness = 0.26;
        } else if (vMatId == 10) {
          // Glass windows & truck windshield
          metallic = 0.1;
          roughness = 0.06;
        } else if (vMatId == 8) {
          roughness = 0.88;
        }
      }

      // === VERSION 16+ (+ WATER): Rainwater Puddles in the Road Wheel Ruts! ===
      if (uVersion >= 16 && (vMatId == 1 || vMatId == 0) && abs(vWorldPos.x) < 1.85 && vWorldPos.z > -135.0) {
        float rutDist = abs(abs(vWorldPos.x) - 0.74);
        float poolNoise = fbm2(vec2(vWorldPos.x * 1.7, vWorldPos.z * 0.32));
        float waterLevel = (0.44 - rutDist) + (poolNoise - 0.46) * 0.52;
        puddleMask = smoothstep(0.0, 0.06, waterLevel);
        float wetBorder = smoothstep(-0.14, 0.02, waterLevel);

        // Darken damp mud surrounding puddles
        albedo = mix(albedo, albedo * 0.42, wetBorder);
        roughness = mix(roughness, 0.32, wetBorder * 0.65);

        if (puddleMask > 0.01) {
          // Subtle breeze & shockwave ripples on water surface!
          float shockRipple = exp(-abs(vWorldPos.z - uShockZ) * 0.15) * 0.15 + uDustStorm * 0.22;
          float ripAmp = 0.014 + shockRipple;
          float r1 = sin(vWorldPos.z * 14.0 + uTime * 3.2 + vWorldPos.x * 9.0);
          float r2 = cos(vWorldPos.z * 23.0 - uTime * 4.1 - vWorldPos.x * 15.0);
          vec3 waterN = normalize(vec3((r1 - r2) * ripAmp, 1.0, (r1 + r2) * ripAmp));
          N = normalize(mix(N, waterN, puddleMask));
          roughness = mix(roughness, 0.035, puddleMask);
          albedo = mix(albedo, vec3(0.05, 0.04, 0.035), puddleMask * 0.82);
        }
      }

      // === LIGHTING: DAYLIGHT / PRE-DAWN STARLIGHT + SHADOW MAP + DYNAMIC NUCLEAR FIRELIGHT ===
      float shadow = sampleShadow(vShadowCoord, 0.0025);

      // Daytime sun & sky light (fades out at V12 + DAWN)
      float dayWeight = 1.0 - uDawnFactor;
      float NdotSun = max(0.0, dot(N, uSunDir));
      vec3 sunLight = vec3(1.0, 0.95, 0.86) * (1.35 * dayWeight) * NdotSun * shadow;
      vec3 skyAmbDay = mix(vec3(0.38, 0.30, 0.22), vec3(0.36, 0.50, 0.72), N.y * 0.5 + 0.5) * (0.58 * dayWeight);

      // Pre-dawn starry night ambient (active V12..V20)
      vec3 skyAmbNight = mix(vec3(0.018, 0.020, 0.035), vec3(0.042, 0.062, 0.135), N.y * 0.5 + 0.5) * uDawnFactor;
      float rimStar = max(0.0, dot(N, normalize(vec3(0.2, 0.8, -0.5)))) * 0.035 * uDawnFactor;

      // Nuclear Fireball Dynamic Area + Sky/Sand Bounce Hemisphere Illumination (unlocked at V14 + FIRELIGHT & V20!)
      vec3 fireDiff = vec3(0.0);
      vec3 fireSpec = vec3(0.0);
      if (uFirelightPower > 0.001) {
        vec3 toFireVec = uFireballPos - vWorldPos;
        float fireDist = length(toFireVec);
        vec3 Lf = toFireVec / max(fireDist, 0.001);
        float NdotF = clamp((dot(N, Lf) + 0.30) / 1.30, 0.0, 1.0);
        float atten = 230.0 / (85.0 + fireDist * 0.80 + fireDist * fireDist * 0.0030);
        vec3 fireColor = mix(vec3(1.0, 0.48, 0.13), vec3(1.0, 0.76, 0.40), clamp(uFirelightPower * 0.35, 0.0, 1.0));
        float fireShadow = mix(0.32, 1.0, shadow);

        // Broad atmospheric sky-scatter & glowing desert sand bounce so +Z front faces (DANGER sign, shack front, pickup grille) glow warmly!
        float hemiSky = 0.52 + 0.28 * N.y + 0.20 * max(0.0, N.z);
        float rimBack = pow(1.0 - max(0.0, dot(N, V)), 2.6) * 0.55;
        vec3 bounceFill = vec3(1.0, 0.52, 0.18) * (uFirelightPower * 0.58 * hemiSky * atten);

        fireDiff = fireColor * (uFirelightPower * (2.25 * NdotF * fireShadow + rimBack) * atten) + bounceFill;

        // GGX-inspired Specular Highlight from Fireball
        vec3 Hf = normalize(Lf + V);
        float NdotH = max(0.0, dot(N, Hf));
        float alpha = max(0.02, roughness * roughness);
        float alpha2 = alpha * alpha;
        float denom = (NdotH * NdotH * (alpha2 - 1.0) + 1.0);
        float D = alpha2 / max(3.14159 * denom * denom, 0.0001);
        vec3 F0 = mix(vec3(0.04), albedo, metallic);
        float VdotH = max(0.0, dot(V, Hf));
        vec3 F = F0 + (1.0 - F0) * pow(1.0 - VdotH, 5.0);
        fireSpec = F * min(D, 18.0) * 0.25 * fireColor * uFirelightPower * atten * fireShadow;
      }

      // Sun specular for PBR materials in daytime (V10..V11)
      vec3 sunSpec = vec3(0.0);
      if (uVersion >= 10 && dayWeight > 0.01) {
        vec3 Hs = normalize(uSunDir + V);
        float specPow = exp2(10.0 * (1.0 - roughness));
        vec3 F0 = mix(vec3(0.04), albedo, metallic);
        sunSpec = F0 * pow(max(0.0, dot(N, Hs)), specPow) * (0.35 + 0.65 * (1.0 - roughness)) * shadow * dayWeight;
      }

      vec3 diffuseAlbedo = albedo * (1.0 - metallic * 0.82);
      vec3 color = diffuseAlbedo * (sunLight + skyAmbDay + skyAmbNight + rimStar + fireDiff) + sunSpec + fireSpec;

      // Glass & Chrome Environment Reflections (V10+)
      if (uVersion >= 10 && (vMatId == 10 || metallic > 0.5)) {
        vec3 R = reflect(-V, N);
        vec3 envRefl = evalPuddleReflection(vWorldPos, R);
        float fres = 0.08 + 0.92 * pow(1.0 - max(0.0, dot(N, V)), 4.0);
        float reflWeight = (vMatId == 10) ? (0.45 + 0.50 * fres) : (metallic * (1.0 - roughness) * 0.55);
        color = mix(color, envRefl, clamp(reflWeight, 0.0, 0.92));
      }

      // Dim bounce fill on airborne debris during V20 dust storm so flying planks silhouette dramatically against the glowing dust & fireball!
      if (uDustStorm > 0.05 && vMatId >= 2 && vWorldPos.y > 0.15) {
        color *= mix(1.0, 0.18, uDustStorm);
      }

      // Wet Road Puddle Fresnel Mirror Reflection (V16+ + WATER)!
      if (puddleMask > 0.01) {
        vec3 R = reflect(-V, N);
        vec3 puddleRefl = evalPuddleReflection(vWorldPos, R);
        float fresnel = 0.04 + 0.96 * pow(1.0 - max(0.0, dot(N, V)), 4.2);
        color = mix(color, puddleRefl, clamp(puddleMask * (0.35 + 0.65 * fresnel), 0.0, 0.97));
      }

      // Distance Atmospheric Haze & Depth-Aware V20 Sandstorm (keeps flying foreground planks sharp!)
      float fogDist = 1.0 - exp(-max(0.0, distCam - 9.5) * (0.0036 + uDustStorm * 0.022));
      vec3 dayFog = vec3(0.66, 0.80, 0.95);
      vec3 nightFog = vec3(0.04, 0.05, 0.10) + vec3(0.95, 0.42, 0.12) * (uFirelightPower * 0.24);
      vec3 stormFog = vec3(0.42, 0.22, 0.10) * (0.35 + 0.75 * uFirelightPower);
      vec3 fogCol = mix(mix(dayFog, nightFog, uDawnFactor), stormFog, uDustStorm);
      color = mix(color, fogCol, clamp(fogDist, 0.0, 0.92));

      fragColor = vec4(max(color, vec3(0.0)), 1.0);
    }
  `;

  // =========================================================================
  // 3. FULLSCREEN QUAD VERTEX SHADER (shared by Volumetric & Composite passes)
  // =========================================================================
  const QUAD_VS = `#version 300 es
    precision highp float;
    out vec2 vUV;
    void main() {
      vec2 pos = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
      vUV = pos;
      gl_Position = vec4(pos * 2.0 - 1.0, 0.0, 1.0);
    }
  `;

  // =========================================================================
  // 4. DEPTH-INTEGRATED SKY + VOLUMETRIC PYROCLASTIC MUSHROOM CLOUD RAYMARCHER
  // =========================================================================
  const VOLUMETRIC_FS = `#version 300 es
    precision highp float;
    in vec2 vUV;

    uniform sampler2D uSceneColor;
    uniform sampler2D uSceneDepth;
    uniform mat4 uInvViewProj;
    uniform vec3 uCamPos;
    uniform int uVersion;
    uniform float uTime;
    uniform float uBlastProgress;
    uniform float uDawnFactor;
    uniform float uFirelightPower;
    uniform vec3 uSunDir;
    uniform vec3 uGroundZero;      // (0, 0, -175)
    uniform float uShockRadius;    // Expanding hemispherical shockwave radius (m)
    uniform float uBaseSurgeRadius;// Expanding ground dust surge radius (m)
    uniform float uDustStorm;      // V20 foreground dust hurricane

    out vec4 fragColor;

    // Fast high-quality 3D hash & gradient/value noise for pyroclastic cloud advection
    float hash13(vec3 p3) {
      p3 = fract(p3 * 0.1031);
      p3 += dot(p3, p3.zyx + 31.32);
      return fract((p3.x + p3.y) * p3.z);
    }

    float noise3(vec3 x) {
      vec3 i = floor(x);
      vec3 f = fract(x);
      f = f * f * (3.0 - 2.0 * f);
      return mix(
        mix(mix(hash13(i + vec3(0,0,0)), hash13(i + vec3(1,0,0)), f.x),
            mix(hash13(i + vec3(0,1,0)), hash13(i + vec3(1,1,0)), f.x), f.y),
        mix(mix(hash13(i + vec3(0,0,1)), hash13(i + vec3(1,0,1)), f.x),
            mix(hash13(i + vec3(0,1,1)), hash13(i + vec3(1,1,1)), f.x), f.y),
        f.z
      );
    }

    // Pyroclastic cauliflower billow FBM: 5 crisp octaves for detailed rounded cumulus lobes & deep smoky crevices!
    float pyroFBM(vec3 p) {
      float sum = 0.0;
      float amp = 0.52;
      for (int i = 0; i < 5; i++) {
        float n = noise3(p);
        float billow = 1.0 - abs(n * 2.0 - 1.0);
        sum += amp * mix(n, billow, 0.72);
        p = p * 2.12 + vec3(13.1, -7.7, 5.3);
        amp *= 0.49;
      }
      return sum;
    }

    // Crisp anti-aliased procedural starfield for V12..V20 (+ DAWN)
    vec3 renderStarfield(vec3 rd) {
      if (rd.y < -0.02) return vec3(0.0);
      vec3 stars = vec3(0.0);
      // Project onto dual dome grids to avoid polar distortion
      vec2 sp = rd.xy / (rd.z * -1.0 + 1.35);
      for (int layer = 0; layer < 3; layer++) {
        float scale = 58.0 + float(layer) * 46.0;
        vec2 gv = sp * scale + float(layer) * 31.7;
        vec2 id = floor(gv);
        vec2 f = fract(gv) - 0.5;
        float h = hash13(vec3(id, float(layer) * 9.1));
        if (h > 0.78) {
          vec2 offset = vec2(fract(h * 17.3), fract(h * 43.9)) - 0.5;
          float d = length(f - offset * 0.68);
          float twinkle = 0.75 + 0.25 * sin(uTime * (2.5 + fract(h * 91.0) * 4.0) + h * 60.0);
          float bright = smoothstep(0.11, 0.012, d) * pow((h - 0.78) / 0.22, 1.8) * twinkle;
          vec3 starTint = mix(vec3(0.75, 0.85, 1.0), vec3(1.0, 0.92, 0.80), fract(h * 29.1));
          stars += starTint * bright * (1.35 - float(layer) * 0.28);
        }
      }
      return stars * smoothstep(0.0, 0.16, rd.y);
    }

    // Sky background + V15 firelit atmospheric altocumulus clouds
    vec3 renderSky(vec3 ro, vec3 rd) {
      if (uVersion == 5) {
        return mix(vec3(0.45, 0.76, 0.98), vec3(0.24, 0.62, 0.96), clamp(rd.y * 1.8, 0.0, 1.0));
      }

      // Daytime clear Mojave sky
      vec3 dayZenith = vec3(0.15, 0.44, 0.84);
      vec3 dayHorizon = vec3(0.64, 0.80, 0.95);
      vec3 daySky = mix(dayHorizon, dayZenith, pow(clamp(rd.y, 0.0, 1.0), 0.62));
      float sunAmt = max(0.0, dot(rd, uSunDir));
      daySky += vec3(1.0, 0.94, 0.78) * pow(sunAmt, 64.0) * 0.55;

      // Pre-dawn twilight indigo sky + stars
      vec3 nightZenith = vec3(0.022, 0.035, 0.088);
      vec3 nightHorizon = vec3(0.058, 0.078, 0.165);
      vec3 nightSky = mix(nightHorizon, nightZenith, pow(clamp(rd.y, 0.0, 1.0), 0.68));
      if (uDawnFactor > 0.01) {
        nightSky += renderStarfield(rd) * uDawnFactor * clamp(1.0 - uFirelightPower * 0.48, 0.18, 1.0);
      }

      vec3 sky = mix(daySky, nightSky, uDawnFactor);

      // Nuclear Firelight Atmospheric Scatter Glow (V14+ & V20): fiery amber horizon -> deep violet/indigo zenith!
      vec3 dirToGZ = normalize(uGroundZero + vec3(0.0, 26.0, 0.0) - ro);
      float fireAlign = max(0.0, dot(rd, dirToGZ));
      if (uFirelightPower > 0.001) {
        vec3 lowScatter = mix(vec3(0.75, 0.24, 0.09), vec3(1.0, 0.62, 0.22), pow(fireAlign, 3.5));
        vec3 midViolet  = vec3(0.28, 0.14, 0.22);
        float horizonBand = exp(-max(0.0, rd.y) * 5.8) * (0.40 + 0.60 * pow(fireAlign, 2.0));
        float radialCone  = pow(fireAlign, 9.0) * 0.52;
        float duskTint    = exp(-max(0.0, rd.y - 0.12) * 3.8) * 0.32;
        sky += lowScatter * uFirelightPower * (horizonBand * 0.72 + radialCone) + midViolet * min(1.2, uFirelightPower) * duskTint;
      }

      // V15+ (+ CLOUDS): Volumetric Pre-Dawn Altocumulus Clouds Under-Lit in Copper & Violet by the Fireball!
      if (uVersion >= 15 && rd.y > 0.015) {
        float tCloud = (82.0 - ro.y) / rd.y;
        if (tCloud > 0.0 && tCloud < 1400.0) {
          vec3 cp = ro + rd * tCloud;
          vec3 pSample = vec3(cp.x * 0.011 + uTime * 0.012, 0.5, cp.z * 0.011);
          float cVal = pyroFBM(pSample * 1.6);
          float cDetail = noise3(pSample * 5.2);
          float cDensity = smoothstep(0.47, 0.79, cVal * 0.82 + cDetail * 0.24) * smoothstep(0.015, 0.15, rd.y);

          if (cDensity > 0.005) {
            vec3 toFire = uGroundZero + vec3(0.0, 36.0, 0.0) - cp;
            float dFire = length(toFire);
            float underLit = clamp(150.0 / (65.0 + dFire * 0.65), 0.0, 1.35) * uFirelightPower;
            float edgeLit = clamp(1.18 - cDensity * 0.85, 0.18, 1.0);
            vec3 ambientCloud = vec3(0.06, 0.05, 0.11);
            vec3 fireCloud = mix(vec3(0.45, 0.16, 0.14), vec3(1.0, 0.58, 0.20), edgeLit) * underLit * 1.15;
            sky = mix(sky, ambientCloud + fireCloud, cDensity * 0.84);
          }
        }
      }

      return sky;
    }

    // Ray-Cylinder intersection around Ground Zero for ultra-fast volumetric skipping
    vec2 intersectCylinderXZ(vec3 ro, vec3 rd, vec2 centerXZ, float rad) {
      vec2 oc = ro.xz - centerXZ;
      float a = dot(rd.xz, rd.xz);
      if (a < 1e-6) return vec2(-1.0);
      float b = dot(oc, rd.xz);
      float c = dot(oc, oc) - rad * rad;
      float h = b * b - a * c;
      if (h < 0.0) return vec2(-1.0);
      h = sqrt(h);
      return vec2((-b - h) / a, (-b + h) / a);
    }

    // Ray-Sphere intersection for V18+ Hemispherical Shockwave Dome
    vec2 intersectSphere(vec3 ro, vec3 rd, vec3 center, float rad) {
      vec3 oc = ro - center;
      float b = dot(oc, rd);
      float c = dot(oc, oc) - rad * rad;
      float h = b * b - c;
      if (h < 0.0) return vec2(-1.0);
      h = sqrt(h);
      return vec2(-b - h, -b + h);
    }

    // =====================================================================
    // 3D PYROCLASTIC NUCLEAR MUSHROOM CLOUD + BASE-SURGE DUST DENSITY FIELD
    // Outputs: x = smoke/dust density, y = internal temperature (0..1.5), z = dustMask (0=firecloud, 1=desert dust)
    // =====================================================================
    vec3 sampleNuclearVolume(vec3 p, float rise) {
      vec3 lp = p - uGroundZero; // local to ground zero (0, 0, -175)
      if (lp.y < -0.5 || lp.y > 96.0) return vec3(0.0);

      float rXZ = length(lp.xz);
      float grow = pow(clamp(rise, 0.02, 1.45), 0.70);

      // Mushroom Cap Kinematics
      float capY = 12.0 + grow * 36.0;
      float capR = 16.5 + grow * 17.5;
      float capH = 12.0 + grow * 12.5;

      // 1. Toroidal Vortex Cap Coordinates (curls upward inside, rolls outward & tucks under rim!)
      float dyCap = (lp.y - capY) / capH;
      float rimProfile = capR * (1.06 - 0.24 * dyCap - 0.36 * max(0.0, -dyCap - 0.15));
      vec2 torusQ = vec2(rXZ - capR * 0.50, (lp.y - capY) * 1.12);
      float vortexAngle = atan(torusQ.y, torusQ.x) - uTime * 0.55 - grow * 1.4;
      float vortexR = length(torusQ);

      // Advected 3D noise coordinates for realistic rolling pyroclastic cauliflower boil!
      vec3 capNoisePos = vec3(
        lp.x * 0.095 + cos(vortexAngle) * 0.62,
        lp.y * 0.095 + sin(vortexAngle) * 0.62 - uTime * 0.28,
        lp.z * 0.095
      );
      float fbmCap = pyroFBM(capNoisePos);
      float fbmFine = noise3(capNoisePos * 3.6 + vec3(0.0, -uTime * 0.55, 0.0));
      float billowLobe = 1.0 - abs(noise3(capNoisePos * 1.85) * 2.0 - 1.0);

      // Dome envelope + rolled toroidal underside cavity with sharp cauliflower boundary
      float capDist = length(vec2(rXZ / max(rimProfile, 1.0), dyCap));
      float underCavity = smoothstep(capR * 0.50, capR * 0.12, rXZ) * smoothstep(capY - capH * 0.10, capY - capH * 0.85, lp.y);
      float capBase = 1.0 - capDist - underCavity * 0.44;
      float capField = capBase + (fbmCap - 0.52) * 0.76 + (billowLobe - 0.5) * 0.28 + (fbmFine - 0.5) * 0.18;
      float capDensity = smoothstep(0.0, 0.24, capField);

      // 2. Turbulent Updraft Mach Stem
      float stemDensity = 0.0;
      float fbmStem = 0.5;
      if (lp.y < capY + capH * 0.22) {
        float hFrac = clamp(lp.y / max(capY, 1.0), 0.0, 1.0);
        float flare = 1.0 + 0.90 * exp(-hFrac * 4.5) + 0.42 * pow(hFrac, 3.0);
        float stemRad = (5.2 + grow * 4.2) * flare;
        vec3 stemNoiseP = vec3(lp.x * 0.135, lp.y * 0.11 - uTime * 0.95, lp.z * 0.135);
        fbmStem = pyroFBM(stemNoiseP);
        float stemField = 1.0 - (rXZ / stemRad) + (fbmStem - 0.50) * 0.68;
        stemDensity = smoothstep(0.0, 0.26, stemField) * smoothstep(capY + capH * 0.22, capY - capH * 0.25, lp.y);
      }

      // 3. Base-Surge Ground Dust Wall (V17+ & V20 supersonic dust front!)
      float dustDensity = 0.0;
      float baseSkirtR = (uVersion >= 17) ? max(30.0 + grow * 28.0, uBaseSurgeRadius) : (18.0 + grow * 11.0);
      float dustMaxH = (uVersion >= 17) ? (10.5 + clamp(uBaseSurgeRadius * 0.045, 0.0, 8.5)) : 5.5;
      if (lp.y < dustMaxH * 1.45 && rXZ < baseSkirtR + 14.0) {
        float ringCenter = baseSkirtR * 0.84;
        // Hollow out interior behind the supersonic front when baseSkirtR > 120m so the glowing mushroom cloud stays visible through the dust storm!
        float innerClear = (baseSkirtR > 120.0)
          ? mix(0.22, 1.0, exp(-pow((rXZ - baseSkirtR * 0.88) / 26.0, 2.0)))
          : 1.0;
        float radialEnv = smoothstep(baseSkirtR + 10.0, baseSkirtR - 8.0, rXZ) * smoothstep(3.0, 14.0, rXZ) * smoothstep(165.0, 115.0, rXZ) * innerClear;
        float frontRoll = exp(-pow((rXZ - ringCenter) / 14.0, 2.0)) * 0.58;
        float heightEnv = 1.0 - clamp(lp.y / (dustMaxH * (0.65 + 0.55 * frontRoll)), 0.0, 1.2);
        vec3 dustNoiseP = vec3(lp.x * 0.11, lp.y * 0.16 - uTime * 0.35, lp.z * 0.11 - uTime * 0.38);
        float fbmDust = pyroFBM(dustNoiseP);
        dustDensity = clamp((radialEnv * heightEnv + (fbmDust - 0.52) * 0.45 * radialEnv) * 2.4, 0.0, 1.0) * innerClear;
      }

      float cloudD = max(capDensity, stemDensity * 0.94);
      float totalD = max(cloudD, dustDensity);
      if (totalD <= 0.001) return vec3(0.0);

      float dustRatio = clamp(dustDensity / max(totalD, 0.001), 0.0, 1.0) * (1.0 - cloudD * 0.82);

      // Internal Blackbody Temperature Field:
      // Vibrant incandescent white-gold cauliflower lobes with rich roasted-amber & dark smoky folds!
      float coreDepth = clamp(1.16 - capDist * 0.82, 0.0, 1.0);
      float stemCore = clamp(1.02 - rXZ / (7.5 + grow * 4.5), 0.0, 1.0) * smoothstep(0.5, 10.0, lp.y) * (1.05 - fbmStem * 0.42);
      float earlyFlash = exp(-max(0.0, rise - 0.08) * 3.8) * 0.62;
      float creviceHeat = pow(clamp(1.22 - fbmCap * 1.18, 0.0, 1.0), 1.15) * 0.95 + (1.0 - billowLobe) * 0.36;
      float outerShellCool = smoothstep(0.20, 0.0, capField) * 0.20;
      float temp = clamp(max(coreDepth * 0.82 + creviceHeat * 0.72, stemCore * 1.02) + earlyFlash - outerShellCool - dustRatio * 0.95, 0.0, 1.45);

      return vec3(totalD, temp, dustRatio);
    }

    // Blackbody Planck-inspired Thermal Emission Curve
    vec3 blackbodyFire(float temp) {
      vec3 darkSoot  = vec3(0.03, 0.02, 0.02);
      vec3 deepRed   = vec3(0.68, 0.10, 0.02);
      vec3 moltenOrg = vec3(1.00, 0.42, 0.05) * 3.4;
      vec3 brightYel = vec3(1.00, 0.84, 0.28) * 7.8;
      vec3 whiteCore = vec3(1.00, 0.98, 0.84) * 15.5;

      vec3 c = mix(darkSoot, deepRed, smoothstep(0.18, 0.42, temp));
      c = mix(c, moltenOrg, smoothstep(0.38, 0.68, temp));
      c = mix(c, brightYel, smoothstep(0.64, 0.94, temp));
      c = mix(c, whiteCore, smoothstep(0.90, 1.28, temp));
      return c;
    }

    void main() {
      vec3 solidCol = texture(uSceneColor, vUV).rgb;
      float depth = texture(uSceneDepth, vUV).r;

      // Reconstruct world-space camera ray
      vec4 ndcNear = vec4(vUV * 2.0 - 1.0, -1.0, 1.0);
      vec4 ndcFar  = vec4(vUV * 2.0 - 1.0,  1.0, 1.0);
      vec4 wNear = uInvViewProj * ndcNear; wNear /= wNear.w;
      vec4 wFar  = uInvViewProj * ndcFar;  wFar  /= wFar.w;
      vec3 ro = uCamPos;
      vec3 rd = normalize(wFar.xyz - wNear.xyz);

      float maxDist = 650.0;
      bool hitGeometry = (depth < 0.99995);
      if (hitGeometry) {
        vec4 ndcHit = vec4(vUV * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
        vec4 wHit = uInvViewProj * ndcHit;
        wHit /= wHit.w;
        maxDist = length(wHit.xyz - ro);
      }

      // Base color: solid 3D geometry or procedural Sky
      vec3 bgCol = hitGeometry ? solidCol : renderSky(ro, rd);

      // For V5..V10, mushroom cloud is rendered via voxel/mesh in SCENE_FS — no volumetric raymarch needed
      if (uVersion < 11) {
        fragColor = vec4(bgCol, 1.0);
        return;
      }

      // === VOLUMETRIC RAYMARCHING FOR V11..V20 ===
      float outerRad = max(72.0, uBaseSurgeRadius + 16.0);
      vec2 tCyl = intersectCylinderXZ(ro, rd, uGroundZero.xz, outerRad);

      vec3 accumLight = vec3(0.0);
      float transmittance = 1.0;

      if (tCyl.y > 0.0 && tCyl.x < maxDist) {
        float tStart = max(0.2, tCyl.x);
        float tEnd   = min(maxDist, tCyl.y);

        // Clip ray vertically to [y = -0.5 .. y = 96.0] so sky rays don't waste steps!
        if (abs(rd.y) > 0.0005) {
          float ty0 = (-0.5 - ro.y) / rd.y;
          float ty1 = (96.0 - ro.y) / rd.y;
          float tyMin = min(ty0, ty1);
          float tyMax = max(ty0, ty1);
          tStart = max(tStart, tyMin);
          tEnd   = min(tEnd, tyMax);
        }

        if (tEnd > tStart) {
          const int STEPS = 54;
          float span = tEnd - tStart;
          float dt = max(0.85, span / float(STEPS));
          // Blue-noise style screen jitter to eliminate any slice banding!
          float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
          float t = tStart + jitter * dt;

          float dayWeight = 1.0 - uDawnFactor;
          bool hasInnerFire = (uVersion >= 13);

          for (int i = 0; i < STEPS; i++) {
            if (t >= tEnd || transmittance < 0.012) break;
            vec3 pos = ro + rd * t;
            vec3 vol = sampleNuclearVolume(pos, uBlastProgress);
            float dens = vol.x;

            if (dens > 0.004) {
              float temp = vol.y;
              float dustMask = vol.z;

              // Directional shadow tap toward sun (daytime V11) or inner fireball core (V12+)
              vec3 lightDir = (dayWeight > 0.5)
                ? uSunDir
                : normalize((uGroundZero + vec3(0.0, 28.0 + uBlastProgress * 22.0, 0.0)) - pos);
              vec3 shadowSample = sampleNuclearVolume(pos + lightDir * 5.5, uBlastProgress);
              float selfShadow = exp(-shadowSample.x * 3.1);

              // Crisp high-contrast Smoke & Subsurface Fire-Lit Scattering Albedo
              vec3 daySmokeCol = mix(vec3(0.24, 0.16, 0.11), vec3(0.95, 0.76, 0.54), selfShadow) * 1.15;
              vec3 dawnBaseSmoke = hasInnerFire
                ? mix(vec3(0.08, 0.04, 0.03), vec3(0.88, 0.42, 0.10), selfShadow)
                : mix(vec3(0.03, 0.025, 0.04), vec3(0.26, 0.13, 0.07), selfShadow);
              vec3 smokeAlbedo = mix(daySmokeCol, dawnBaseSmoke, uDawnFactor);

              // Warm firelight scattering through rolling ground dust & outer smoke folds!
              vec3 fireCorePos = uGroundZero + vec3(0.0, 26.0 + uBlastProgress * 24.0, 0.0);
              float dCore = length(pos - fireCorePos);
              float coreScatter = (130.0 / (50.0 + dCore * 1.25)) * (hasInnerFire ? max(0.32, uFirelightPower) : 0.12);
              vec3 dustScatter = vec3(1.0, 0.44, 0.13) * coreScatter * (0.22 + 0.78 * selfShadow);

              // Volumetric Blackbody Inner Fire Emission
              vec3 emission = vec3(0.0);
              if (hasInnerFire) {
                emission = blackbodyFire(temp) * (1.0 - dustMask * 0.88);
              } else if (uVersion == 12) {
                emission = vec3(1.0, 0.36, 0.07) * smoothstep(0.55, 1.05, temp) * 1.65;
              } else {
                emission = vec3(1.0, 0.48, 0.14) * smoothstep(0.66, 1.12, temp) * 0.65;
              }

              vec3 voxelRadiance = mix(smokeAlbedo + dustScatter * 0.35, vec3(0.46, 0.26, 0.13) + dustScatter * 0.88, dustMask) + emission;

              // High optical extinction for crisp, solid-looking billowing cauliflower clouds!
              float sigmaE = dens * (0.46 + dustMask * 0.12);
              float stepTrans = exp(-sigmaE * dt);
              accumLight += transmittance * voxelRadiance * (1.0 - stepTrans);
              transmittance *= stepTrans;
            }

            t += dt;
          }
        }
      }

      vec3 outCol = bgCol * transmittance + accumLight;

      // === VERSION 18+ (+ SHOCKWAVE): Hemispherical Supersonic Wilson Condensation Shell ===
      if (uVersion >= 18 && uShockRadius > 5.0 && uShockRadius < 260.0) {
        vec2 tSh = intersectSphere(ro, rd, uGroundZero, uShockRadius);
        if (tSh.y > 0.0) {
          float hitT = (tSh.x > 0.0) ? tSh.x : tSh.y;
          if (hitT < maxDist) {
            vec3 hp = ro + rd * hitT;
            if (hp.y > 0.0) {
              vec3 sn = normalize(hp - uGroundZero);
              float rim = pow(1.0 - abs(dot(sn, rd)), 3.6);
              float fade = smoothstep(255.0, 75.0, uShockRadius) * smoothstep(0.0, 6.0, hp.y);
              vec3 shockGlow = mix(vec3(1.0, 0.72, 0.42), vec3(0.95, 0.96, 1.0), 0.45);
              outCol += shockGlow * rim * fade * 0.52;
            }
          }
        }
      }

      // === VERSION 20 DEPTH-AWARE BLAST DUST HURRICANE (flying foreground planks stay sharp in front, glowing fireball looms in center!) ===
      if (uDustStorm > 0.01) {
        vec3 windUV = vec3(vUV.x * 3.8 + uTime * 2.6, vUV.y * 3.4 + uTime * 0.5, uTime * 2.0);
        float swirl = pyroFBM(windUV);
        vec3 dustWall = mix(vec3(0.16, 0.08, 0.04), vec3(0.55, 0.26, 0.10), swirl * 0.75 + 0.15) * (0.38 + 0.48 * uFirelightPower);
        // Foreground flying planks (maxDist < 18m) sit IN FRONT of the dust wall so they silhouette sharply!
        float depthFogMask = smoothstep(4.5, 28.0, maxDist);
        // Let the incandescent nuclear mushroom cap glow dramatically through the upper-center of the swirling dust storm!
        float capGlowBreak = exp(-length((vUV - vec2(0.5, 0.53)) * vec2(1.6, 2.0)) * 1.35) * 0.72;
        float stormAlpha = clamp(uDustStorm * (0.64 + 0.26 * swirl - capGlowBreak) * depthFogMask, 0.0, 0.76);
        outCol = mix(outCol, dustWall, stormAlpha);
      }

      fragColor = vec4(max(outCol, vec3(0.0)), 1.0);
    }
  `;

  // =========================================================================
  // 5. DUAL-FBO SHOCKWAVE PORTAL TRANSITION & REAL CAMERA POST-PROCESSOR
  // =========================================================================
  const COMPOSITE_FS = `#version 300 es
    precision highp float;
    in vec2 vUV;

    uniform sampler2D uCurrTex;
    uniform sampler2D uPrevTex;
    uniform vec2 uResolution;
    uniform float uTransition;      // 0..1 (< 1 means expanding portal transition active; >= 1 means 100% uCurrTex)
    uniform int uPortalStyle;       // 1 = pixel blocks (V2-V5), 2 = faceted low-poly ring (V6-V7), 3 = plasma & ground dust dome (V8-V19)
    uniform vec2 uPortalOrigin;     // UV of ground zero on horizon (~0.5, 0.37)
    uniform int uCurrIsHDR;
    uniform int uPrevIsHDR;
    uniform int uRealCamera;        // 1 for V19 & V20
    uniform float uExposure;        // Auto-exposure + blinding flash multiplier
    uniform float uFlashWhiteout;   // 0..1 instant thermal flash veil at V20 detonation
    uniform float uShockShake;      // 0..1 radial chromatic aberration & motion blur at V20 impact
    uniform float uMosaicLoop;      // 0..1 end-of-V20 pixel mosaic wipe
    uniform float uTime;

    out vec4 fragColor;

    float hash12(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    float noise2(vec2 p) {
      vec2 i = floor(p), f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash12(i), hash12(i + vec2(1,0)), f.x),
                 mix(hash12(i + vec2(0,1)), hash12(i + vec2(1,1)), f.x), f.y);
    }

    // ACES Filmic Tone Mapping Curve (Narkowicz fit)
    vec3 acesFilm(vec3 x) {
      const float a = 2.51;
      const float b = 0.03;
      const float c = 2.43;
      const float d = 0.59;
      const float e = 0.14;
      return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
    }

    vec3 sampleStageTex(sampler2D tex, vec2 uv, int modeCode, float exposure) {
      vec3 c = texture(tex, clamp(uv, 0.001, 0.999)).rgb;
      if (modeCode == 2) {
        return acesFilm(c * exposure * 1.18);
      }
      return clamp(c, 0.0, 1.0);
    }

    // Multi-ring Kawase-style HDR Bloom tap around bright nuclear fireball & puddle highlights
    vec3 computeBloom(sampler2D tex, vec2 uv) {
      vec3 sum = vec3(0.0);
      vec2 aspect = vec2(uResolution.y / max(uResolution.x, 1.0), 1.0);
      const float radii[3] = float[3](0.008, 0.022, 0.052);
      const float weights[3] = float[3](0.45, 0.35, 0.20);
      for (int r = 0; r < 3; r++) {
        float rad = radii[r];
        vec3 ring = vec3(0.0);
        for (int a = 0; a < 8; a++) {
          float ang = float(a) * 0.785398;
          vec2 off = vec2(cos(ang), sin(ang)) * aspect * rad;
          vec3 s = texture(tex, clamp(uv + off, 0.001, 0.999)).rgb;
          float lum = dot(s, vec3(0.2126, 0.7152, 0.0722));
          ring += s * smoothstep(0.85, 2.2, lum);
        }
        sum += (ring / 8.0) * weights[r];
      }
      return sum;
    }

    void main() {
      vec2 uv = vUV;

      // End-of-V20 pixel mosaic transition looping seamlessly back to Version 1!
      if (uMosaicLoop > 0.001) {
        float gridH = mix(240.0, 22.0, smoothstep(0.0, 1.0, uMosaicLoop));
        float gridW = max(12.0, round(gridH * (uResolution.x / max(uResolution.y, 1.0))));
        uv = (floor(uv * vec2(gridW, gridH)) + 0.5) / vec2(gridW, gridH);
      }

      // V20 Shockwave radial camera distortion & RGB chromatic aberration!
      vec2 centered = uv - uPortalOrigin;
      vec2 currUV = uv;
      if (uShockShake > 0.005) {
        currUV += centered * (sin(uTime * 55.0) * 0.016 * uShockShake);
      }

      // Add HDR Fireball Bloom & Warm Halation BEFORE tone mapping (strongest in V19 + A REAL CAMERA & V20, subtle glow V13..V18)
      vec3 bloom = (uCurrIsHDR == 2) ? computeBloom(uCurrTex, currUV) * vec3(1.05, 0.88, 0.72) * ((uRealCamera == 1) ? 0.48 : 0.20) : vec3(0.0);

      // Sample Current Scene (with optional Radial Motion Blur & Chromatic Aberration during V20 Shockwave!)
      vec3 currCol;
      if (uRealCamera == 1 && (uShockShake > 0.01 || uCurrIsHDR == 2)) {
        float ca = (0.0020 + uShockShake * 0.014) * length(uv - 0.5);
        vec2 dir = normalize(uv - 0.5 + 1e-5);
        float r = sampleStageTex(uCurrTex, currUV + dir * ca, uCurrIsHDR, uExposure).r;
        float g = sampleStageTex(uCurrTex, currUV, uCurrIsHDR, uExposure).g;
        float b = sampleStageTex(uCurrTex, currUV - dir * ca, uCurrIsHDR, uExposure).b;
        currCol = vec3(r, g, b);

        // Radial shockwave zoom-blur punch when blast wave slams lens!
        if (uShockShake > 0.03) {
          vec3 blurAcc = currCol;
          for (int k = 1; k <= 5; k++) {
            float s = 1.0 - float(k) * 0.016 * uShockShake;
            blurAcc += sampleStageTex(uCurrTex, uPortalOrigin + (currUV - uPortalOrigin) * s, uCurrIsHDR, uExposure);
          }
          currCol = blurAcc / 6.0;
        }
      } else {
        currCol = sampleStageTex(uCurrTex, currUV, uCurrIsHDR, uExposure);
      }

      currCol = clamp(currCol + bloom * 0.42, 0.0, 1.0);
      vec3 linearCol = currCol;

      // === EXPANDING SHOCKWAVE PORTAL TRANSITION BETWEEN VERSION N-1 AND VERSION N ===
      if (uTransition < 0.999 && uPortalStyle > 0) {
        float aspect = uResolution.x / max(uResolution.y, 1.0);
        vec2 pVec = (uv - uPortalOrigin) * vec2(aspect, 1.0);
        // Max radius needed to clear all four corners of screen
        float maxRad = length(vec2(max(uPortalOrigin.x, 1.0 - uPortalOrigin.x) * aspect, max(uPortalOrigin.y, 1.0 - uPortalOrigin.y))) * 1.16;
        float portalR = pow(uTransition, 0.78) * maxRad;

        if (uPortalStyle == 1) {
          // Pixelated dithered shockwave portal (V2..V5)!
          float pixGrid = 56.0;
          vec2 qUV = floor(uv * vec2(pixGrid * aspect, pixGrid)) / vec2(pixGrid * aspect, pixGrid);
          float qDist = length((qUV - uPortalOrigin) * vec2(aspect, 1.0));
          float rnd = hash12(qUV * 413.7);
          float edgeBand = abs(qDist - portalR);
          vec3 prevCol = sampleStageTex(uPrevTex, uv, uPrevIsHDR, 1.0);

          if (qDist > portalR + 0.032) {
            linearCol = prevCol;
          } else if (edgeBand < 0.048) {
            if (rnd > 0.55) {
              // Crisp white/gold/cyan pixel rim blocks matching 00:00.667 - 00:03.667!
              vec3 rimC = (rnd > 0.82) ? vec3(1.0, 0.78, 0.12) : ((rnd > 0.68) ? vec3(0.22, 0.68, 1.0) : vec3(1.0));
              linearCol = rimC;
            } else {
              linearCol = (qDist < portalR) ? currCol : prevCol;
            }
          }
        } else if (uPortalStyle == 2) {
          // Low-poly faceted golden-white polygonal ring (V6..V7)!
          float ang = atan(pVec.y, pVec.x);
          float sides = 14.0;
          float sector = 6.2831853 / sides;
          float polyMod = cos(floor(0.5 + ang / sector) * sector - ang);
          float polyDist = length(pVec) * polyMod;
          vec3 prevCol = sampleStageTex(uPrevTex, uv, uPrevIsHDR, 1.0);

          float ringW = 0.042;
          if (polyDist > portalR + ringW) {
            linearCol = prevCol;
          } else if (polyDist > portalR - ringW * 0.45) {
            float facetShade = 0.75 + 0.25 * sin(floor(ang / sector) * 2.3);
            linearCol = clamp(vec3(1.0, 0.90, 0.58) * facetShade, 0.0, 1.0);
          }
        } else {
          // Realistic Refractive Shockwave Dome + Ground Dust Ring (V8..V19)!
          float dist = length(pVec);
          float ringW = 0.036;
          // Refractive warp on outer previous scene right ahead of shock front
          vec2 refractOff = normalize(pVec + 1e-5) * exp(-abs(dist - portalR) * 32.0) * 0.024;
          vec3 prevCol = sampleStageTex(uPrevTex, uv - refractOff, uPrevIsHDR, 1.0);

          float insideMask = 1.0 - smoothstep(portalR - 0.014, portalR + 0.014, dist);
          linearCol = mix(prevCol, currCol, insideMask);

          // Glowing white-blue/gold refractive shockwave shell rim
          float shell = exp(-pow((dist - portalR) / ringW, 2.0));
          linearCol = clamp(linearCol + mix(vec3(0.82, 0.92, 1.0), vec3(1.0, 0.82, 0.48), 0.45) * shell * 0.68, 0.0, 1.0);

          // Rolling desert ground dust puff hugging the bottom arc of the expanding portal!
          if (uv.y < uPortalOrigin.y + 0.05) {
            float groundArc = smoothstep(uPortalOrigin.y + 0.05, uPortalOrigin.y - 0.14, uv.y);
            float nDust = noise2(uv * 24.0 + vec2(0.0, uTime * 3.0)) * 0.6 + noise2(uv * 52.0) * 0.4;
            float dustBand = exp(-pow((dist - portalR * 0.94) / (0.065 + nDust * 0.045), 2.0)) * groundArc;
            vec3 dustCol = vec3(0.82, 0.66, 0.46) * (0.65 + 0.45 * nDust);
            linearCol = mix(linearCol, dustCol, clamp(dustBand * 0.82, 0.0, 0.88));
          }
        }
      }

      // === FLASH WHITEOUT, VIGNETTE & FILM GRAIN ===
      vec3 finalSRGB = clamp(linearCol, 0.0, 1.0);
      if (uFlashWhiteout > 0.001) {
        finalSRGB = mix(finalSRGB, vec3(1.0, 0.97, 0.86), clamp(uFlashWhiteout * 1.15, 0.0, 1.0));
      }
      if (uRealCamera == 1) {
        float r2 = dot(uv - 0.5, uv - 0.5);
        finalSRGB *= clamp(1.0 - r2 * 0.55, 0.52, 1.0);
        float grain = (hash12(uv * uResolution + fract(uTime) * 937.1) - 0.5) * 0.025;
        finalSRGB = clamp(finalSRGB + grain, 0.0, 1.0);
      }

      fragColor = vec4(finalSRGB, 1.0);
    }
  `;

  window.NBShaders = {
    SHADOW_VS,
    SHADOW_FS,
    SCENE_VS,
    SCENE_FS,
    QUAD_VS,
    VOLUMETRIC_FS,
    COMPOSITE_FS
  };
})();
