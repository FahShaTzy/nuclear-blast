// Procedural 3D Geometry, Voxels, Low-Poly, PBR Props & V20 Rigid-Body Destruction Builder
// Interleaved Vertex Layout (13 floats / 52 bytes):
//   0..2 : aPos    (x, y, z)
//   3..5 : aNormal (nx, ny, nz)
//   6..8 : aColor  (r, g, b)
//   9..10: aUV     (u, v)
//   11   : aMatId  (material class: 0=sand/ground, 1=road/puddle, 2=wood, 3=paintedShack, 4=corrugatedRoof,
//                   5=metal/chrome, 6=signTex, 7=foliage, 8=rock, 9=truckBody, 10=glass, 11=fireballMesh, 12=wire)
//   12   : aPartId (rigid-body index for V20 blast destruction; -1 = static)
(function () {
  'use strict';

  const { mulberry32, clamp, lerp, vec3 } = window.NBMath;

  class MeshBuilder {
    constructor() {
      this.verts = []; // flat array of floats (multiples of 13)
    }

    pushVert(p, n, c, uv, matId, partId = -1) {
      this.verts.push(
        p[0], p[1], p[2],
        n[0], n[1], n[2],
        c[0], c[1], c[2],
        uv[0], uv[1],
        matId,
        partId
      );
    }

    addTri(p0, p1, p2, c, uv0, uv1, uv2, matId, partId = -1, customNormals = null) {
      let n0, n1, n2;
      if (customNormals) {
        [n0, n1, n2] = customNormals;
      } else {
        const e1 = vec3.sub(p1, p0);
        const e2 = vec3.sub(p2, p0);
        n0 = n1 = n2 = vec3.norm(vec3.cross(e1, e2));
      }
      this.pushVert(p0, n0, c, uv0, matId, partId);
      this.pushVert(p1, n1, c, uv1, matId, partId);
      this.pushVert(p2, n2, c, uv2, matId, partId);
    }

    addQuad(p0, p1, p2, p3, c, matId, partId = -1, uvScale = [1, 1]) {
      const u = uvScale[0], v = uvScale[1];
      this.addTri(p0, p1, p2, c, [0, 0], [u, 0], [u, v], matId, partId);
      this.addTri(p0, p2, p3, c, [0, 0], [u, v], [0, v], matId, partId);
    }

    // Oriented box centered at cx,cy,cz with half-extents hx,hy,hz and optional Y-yaw / X-pitch / Z-roll
    addBox(center, size, color, matId, partId = -1, rot = [0, 0, 0], uvScale = [1, 1]) {
      const hx = size[0] * 0.5, hy = size[1] * 0.5, hz = size[2] * 0.5;
      const cx = Math.cos(rot[0]), sx = Math.sin(rot[0]);
      const cy = Math.cos(rot[1]), sy = Math.sin(rot[1]);
      const cz = Math.cos(rot[2]), sz = Math.sin(rot[2]);

      const xform = (lx, ly, lz) => {
        // Z -> X -> Y Euler
        let x1 = lx * cz - ly * sz, y1 = lx * sz + ly * cz, z1 = lz;
        let x2 = x1, y2 = y1 * cx - z1 * sx, z2 = y1 * sx + z1 * cx;
        let x3 = x2 * cy + z2 * sy, y3 = y2, z3 = -x2 * sy + z2 * cy;
        return [center[0] + x3, center[1] + y3, center[2] + z3];
      };

      const v = [
        xform(-hx, -hy,  hz), xform( hx, -hy,  hz), xform( hx,  hy,  hz), xform(-hx,  hy,  hz),
        xform(-hx, -hy, -hz), xform( hx, -hy, -hz), xform( hx,  hy, -hz), xform(-hx,  hy, -hz)
      ];

      this.addQuad(v[0], v[1], v[2], v[3], color, matId, partId, uvScale); // +Z
      this.addQuad(v[5], v[4], v[7], v[6], color, matId, partId, uvScale); // -Z
      this.addQuad(v[1], v[5], v[6], v[2], color, matId, partId, uvScale); // +X
      this.addQuad(v[4], v[0], v[3], v[7], color, matId, partId, uvScale); // -X
      this.addQuad(v[3], v[2], v[6], v[7], color, matId, partId, uvScale); // +Y
      this.addQuad(v[4], v[5], v[1], v[0], color, matId, partId, uvScale); // -Y
    }

    addCylinder(pBase, pTop, rBase, rTop, segs, color, matId, partId = -1, smooth = true) {
      const axis = vec3.sub(pTop, pBase);
      const len = vec3.len(axis) || 1e-5;
      const up = vec3.scale(axis, 1 / len);
      const ref = Math.abs(up[1]) < 0.92 ? [0, 1, 0] : [1, 0, 0];
      const right = vec3.norm(vec3.cross(ref, up));
      const fwd = vec3.cross(up, right);

      for (let i = 0; i < segs; i++) {
        const a0 = (i / segs) * Math.PI * 2;
        const a1 = ((i + 1) / segs) * Math.PI * 2;
        const c0 = Math.cos(a0), s0 = Math.sin(a0);
        const c1 = Math.cos(a1), s1 = Math.sin(a1);

        const d0 = vec3.add(vec3.scale(right, c0), vec3.scale(fwd, s0));
        const d1 = vec3.add(vec3.scale(right, c1), vec3.scale(fwd, s1));

        const b0 = vec3.add(pBase, vec3.scale(d0, rBase));
        const b1 = vec3.add(pBase, vec3.scale(d1, rBase));
        const t1 = vec3.add(pTop, vec3.scale(d1, rTop));
        const t0 = vec3.add(pTop, vec3.scale(d0, rTop));

        if (smooth) {
          this.addTri(b0, b1, t1, color, [i / segs, 0], [(i + 1) / segs, 0], [(i + 1) / segs, 1], matId, partId, [d0, d1, d1]);
          this.addTri(b0, t1, t0, color, [i / segs, 0], [(i + 1) / segs, 1], [i / segs, 1], matId, partId, [d0, d1, d0]);
        } else {
          this.addQuad(b0, b1, t1, t0, color, matId, partId);
        }

        // Caps
        if (rTop > 0.002) this.addTri(pTop, t0, t1, color, [0.5, 0.5], [0, 0], [1, 0], matId, partId);
        if (rBase > 0.002) this.addTri(pBase, b1, b0, color, [0.5, 0.5], [1, 0], [0, 0], matId, partId);
      }
    }

    addIcosahedron(center, radius, subdivisions, colorFn, dispFn, matId, smooth = false, partId = -1) {
      const t = (1 + Math.sqrt(5)) / 2;
      let pts = [
        [-1,  t, 0], [ 1,  t, 0], [-1, -t, 0], [ 1, -t, 0],
        [ 0, -1, t], [ 0,  1, t], [ 0, -1,-t], [ 0,  1,-t],
        [ t, 0, -1], [ t, 0,  1], [-t, 0, -1], [-t, 0,  1]
      ].map(v => vec3.norm(v));

      let tris = [
        [0,11,5],[0,5,1],[0,1,7],[0,7,10],[0,10,11],
        [1,5,9],[5,11,4],[11,10,2],[10,7,6],[7,1,8],
        [3,9,4],[3,4,2],[3,2,6],[3,6,8],[3,8,9],
        [4,9,5],[2,4,11],[6,2,10],[8,6,7],[9,8,1]
      ];

      for (let s = 0; s < subdivisions; s++) {
        const nextTris = [];
        const midCache = new Map();
        const mid = (i0, i1) => {
          const key = i0 < i1 ? `${i0}_${i1}` : `${i1}_${i0}`;
          if (midCache.has(key)) return midCache.get(key);
          const m = vec3.norm(vec3.add(pts[i0], pts[i1]));
          const idx = pts.length;
          pts.push(m);
          midCache.set(key, idx);
          return idx;
        };
        for (const [a, b, c] of tris) {
          const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a);
          nextTris.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]);
        }
        tris = nextTris;
      }

      const worldPts = pts.map(n => {
        const d = dispFn ? dispFn(n) : 1.0;
        const rx = Array.isArray(d) ? radius * d[0] : radius * d;
        const ry = Array.isArray(d) ? radius * d[1] : radius * d;
        const rz = Array.isArray(d) ? radius * d[2] : radius * d;
        return [
          center[0] + n[0] * rx,
          center[1] + n[1] * ry,
          center[2] + n[2] * rz
        ];
      });

      // Compute smooth vertex normals if requested
      let vNormals = null;
      if (smooth) {
        vNormals = pts.map(() => [0, 0, 0]);
        for (const [a, b, c] of tris) {
          const e1 = vec3.sub(worldPts[b], worldPts[a]);
          const e2 = vec3.sub(worldPts[c], worldPts[a]);
          const fn = vec3.cross(e1, e2);
          vNormals[a] = vec3.add(vNormals[a], fn);
          vNormals[b] = vec3.add(vNormals[b], fn);
          vNormals[c] = vec3.add(vNormals[c], fn);
        }
        vNormals = vNormals.map(n => vec3.norm(n));
      }

      for (const [a, b, c] of tris) {
        const p0 = worldPts[a], p1 = worldPts[b], p2 = worldPts[c];
        const avgDir = vec3.norm(vec3.add(vec3.add(pts[a], pts[b]), pts[c]));
        const col = typeof colorFn === 'function' ? colorFn(avgDir, p0) : colorFn;
        const uv0 = [0.5 + Math.atan2(pts[a][2], pts[a][0]) / (2 * Math.PI), 0.5 + pts[a][1] * 0.5];
        const uv1 = [0.5 + Math.atan2(pts[b][2], pts[b][0]) / (2 * Math.PI), 0.5 + pts[b][1] * 0.5];
        const uv2 = [0.5 + Math.atan2(pts[c][2], pts[c][0]) / (2 * Math.PI), 0.5 + pts[c][1] * 0.5];
        this.addTri(p0, p1, p2, col, uv0, uv1, uv2, matId, partId, smooth ? [vNormals[a], vNormals[b], vNormals[c]] : null);
      }
    }

    addCatenaryWire(pStart, pEnd, sag, thickness, segs, color, matId) {
      let prev = pStart;
      for (let i = 1; i <= segs; i++) {
        const u = i / segs;
        const cur = [
          lerp(pStart[0], pEnd[0], u),
          lerp(pStart[1], pEnd[1], u) - Math.sin(u * Math.PI) * sag,
          lerp(pStart[2], pEnd[2], u)
        ];
        this.addCylinder(prev, cur, thickness, thickness, 4, color, matId, -1, false);
        prev = cur;
      }
    }

    toFloat32Array() {
      return new Float32Array(this.verts);
    }

    get vertexCount() {
      return (this.verts.length / 13) | 0;
    }
  }

  // Simple 3D deterministic value noise for organic procedural shapes
  function hash3(x, y, z) {
    let n = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(z | 0, 2147483647);
    n = (n ^ (n >>> 13)) * 1274126177;
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  }

  function noise3(x, y, z) {
    const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
    const fx = x - ix, fy = y - iy, fz = z - iz;
    const ux = fx * fx * (3 - 2 * fx);
    const uy = fy * fy * (3 - 2 * fy);
    const uz = fz * fz * (3 - 2 * fz);
    const c000 = hash3(ix, iy, iz),     c100 = hash3(ix + 1, iy, iz);
    const c010 = hash3(ix, iy + 1, iz), c110 = hash3(ix + 1, iy + 1, iz);
    const c001 = hash3(ix, iy, iz + 1), c101 = hash3(ix + 1, iy, iz + 1);
    const c011 = hash3(ix, iy + 1, iz + 1), c111 = hash3(ix + 1, iy + 1, iz + 1);
    const x00 = lerp(c000, c100, ux), x10 = lerp(c010, c110, ux);
    const x01 = lerp(c001, c101, ux), x11 = lerp(c011, c111, ux);
    return lerp(lerp(x00, x10, uy), lerp(x01, x11, uy), uz);
  }

  function fbm3(x, y, z) {
    return 0.55 * noise3(x, y, z) + 0.30 * noise3(x * 2.1, y * 2.1, z * 2.1) + 0.15 * noise3(x * 4.3, y * 4.3, z * 4.3);
  }

  // Create high-resolution Canvas2D texture for "DANGER / BLAST AREA / KEEP OUT" sign!
  function createDangerSignCanvas() {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 352;
    const ctx = c.getContext('2d');

    // Weathered white background
    ctx.fillStyle = '#efeae0';
    ctx.fillRect(0, 0, c.width, c.height);

    // Subtle dirt grime speckles
    const rng = mulberry32(9001);
    for (let i = 0; i < 650; i++) {
      ctx.fillStyle = `rgba(110, 82, 54, ${0.04 + rng() * 0.12})`;
      const s = 2 + rng() * 10;
      ctx.fillRect(rng() * c.width, rng() * c.height, s, s * 0.7);
    }

    // Outer dark border
    ctx.strokeStyle = '#231c18';
    ctx.lineWidth = 10;
    ctx.strokeRect(10, 10, c.width - 20, c.height - 20);

    // Red DANGER header box
    ctx.fillStyle = '#c5281f';
    ctx.fillRect(20, 20, c.width - 40, 112);

    ctx.fillStyle = '#f8f5ef';
    ctx.font = '900 84px Impact, "Arial Black", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('DANGER', c.width / 2, 79);

    // Sub-lines: BLAST AREA / KEEP OUT
    ctx.fillStyle = '#8b2019';
    ctx.font = '900 54px "Arial Black", Impact, sans-serif';
    ctx.fillText('BLAST AREA', c.width / 2, 192);

    ctx.fillStyle = '#201a17';
    ctx.font = '900 52px "Arial Black", Impact, sans-serif';
    ctx.fillText('KEEP OUT', c.width / 2, 274);

    return c;
  }

  // =========================================================================
  // 1. VERSION 5 (+ 3D): TRUE 3D VOXEL SCENE + DYNAMIC VOXEL MUSHROOM CLOUD
  // =========================================================================
  function buildVoxelScene() {
    const mb = new MeshBuilder();
    const rng = mulberry32(105);

    // Flat sandy ground plane + voxel road tiles
    mb.addBox([0, -0.4, -85], [220, 0.8, 220], [0.90, 0.74, 0.45], 0);
    for (let z = 10; z > -150; z -= 2.2) {
      mb.addBox([0, 0.03, z], [3.6, 0.08, 2.22], [0.76, 0.56, 0.30], 1);
      mb.addBox([-0.85, 0.06, z], [0.55, 0.08, 2.22], [0.63, 0.44, 0.22], 1);
      mb.addBox([ 0.85, 0.06, z], [0.55, 0.08, 2.22], [0.63, 0.44, 0.22], 1);
    }

    // Distant horizon sand wall
    for (let x = -70; x <= 70; x += 6) {
      const h = 2.0 + Math.floor(rng() * 3) * 1.2;
      mb.addBox([x, h * 0.5, -162], [6.1, h, 4.0], [0.86, 0.72, 0.47], 0);
    }

    // Voxel utility poles
    [-3.5, -28.0, -62.0].forEach((pz) => {
      for (let y = 0; y < 6; y++) {
        mb.addBox([-2.2, 0.5 + y * 0.95, pz], [0.38, 0.96, 0.38], [0.62, 0.42, 0.22], 2);
      }
      mb.addBox([-2.2, 5.4, pz], [2.1, 0.34, 0.36], [0.66, 0.45, 0.24], 2);
      if (pz === -3.5) {
        mb.addBox([-2.55, 4.4, pz], [0.45, 0.85, 0.45], [0.76, 0.80, 0.86], 5);
      }
    });

    // Voxel DANGER sign
    mb.addBox([-2.85, 0.6, -2.2], [0.16, 1.2, 0.16], [0.56, 0.38, 0.20], 2);
    mb.addBox([-2.15, 0.6, -2.2], [0.16, 1.2, 0.16], [0.56, 0.38, 0.20], 2);
    mb.addBox([-2.50, 1.38, -2.2], [1.1, 0.26, 0.18], [0.86, 0.24, 0.19], 3);
    mb.addBox([-2.50, 1.02, -2.2], [1.1, 0.46, 0.18], [0.94, 0.92, 0.88], 3);

    // Voxel Shack & red barrel
    mb.addBox([-4.6, 1.15, -13.5], [4.0, 2.3, 4.2], [0.92, 0.88, 0.78], 3);
    mb.addBox([-4.6, 2.55, -13.5], [4.4, 0.55, 4.6], [0.82, 0.36, 0.20], 4);
    mb.addBox([-4.6, 3.05, -13.5], [3.0, 0.50, 4.4], [0.82, 0.36, 0.20], 4);
    mb.addBox([-3.6, 1.25, -11.35], [0.9, 0.75, 0.2], [0.35, 0.64, 0.86], 10);
    mb.addBox([-2.3, 0.55, -12.4], [0.65, 1.1, 0.65], [0.86, 0.22, 0.18], 5);

    // Voxel Pickup Truck + fence posts + voxel bushes/trees
    mb.addBox([3.5, 0.68, -11.0], [1.9, 0.75, 3.8], [0.22, 0.66, 0.82], 9);
    mb.addBox([3.5, 1.35, -11.2], [1.7, 0.65, 1.7], [0.32, 0.74, 0.88], 9);
    mb.addBox([3.5, 1.36, -10.3], [1.5, 0.48, 0.16], [0.78, 0.92, 0.98], 10);
    [[-0.9, -1.2], [0.9, -1.2], [-0.9, 1.2], [0.9, 1.2]].forEach(([ox, oz]) => {
      mb.addBox([3.5 + ox, 0.36, -11.0 + oz], [0.35, 0.72, 0.72], [0.20, 0.21, 0.23], 8);
    });

    // Voxel Fence posts
    [-4.2, -9.5, -16.0, -24.0].forEach(fz => {
      mb.addBox([2.15, 0.6, fz], [0.24, 1.2, 0.24], [0.62, 0.42, 0.22], 2);
    });

    // Voxel Radio Tower
    for (let y = 0; y < 14; y++) {
      const red = (y % 2) === 0;
      mb.addBox([11.5, 0.9 + y * 1.8, -95.0], [1.3, 1.8, 1.3], red ? [0.90, 0.22, 0.18] : [0.96, 0.96, 0.96], 5);
    }

    // Voxel Bushes & Desert Trees
    const bushCoords = [
      [-6.2, -7.5], [-3.8, -5.8], [5.1, -6.8], [4.6, -15.5],
      [6.5, -13.0], [5.8, -22.0], [-6.8, -21.0], [3.6, -28.0]
    ];
    bushCoords.forEach(([bx, bz], idx) => {
      mb.addBox([bx, 0.55, bz], [1.3, 1.1, 1.3], idx % 2 ? [0.34, 0.68, 0.30] : [0.42, 0.75, 0.34], 7);
      mb.addBox([bx + 0.4, 0.95, bz], [0.9, 0.8, 0.9], [0.46, 0.78, 0.36], 7);
    });

    // Unit cube mesh for instancing / drawing the animated 3D Voxel Mushroom Cloud
    const unitCube = new MeshBuilder();
    unitCube.addBox([0, 0, 0], [1, 1, 1], [1, 1, 1], 11);

    // Precompute deterministic 3D lattice offsets for the voxel mushroom cloud
    const cloudCells = [];
    for (let gx = -6; gx <= 6; gx++) {
      for (let gy = -5; gy <= 6; gy++) {
        for (let gz = -6; gz <= 6; gz++) {
          const nx = gx / 5.5, ny = gy / 4.5, nz = gz / 5.5;
          const rCap = Math.hypot(nx, ny * 1.15 - 0.35, nz);
          const rStem = Math.hypot(nx * 2.4, nz * 2.4);
          if (rCap <= 1.05 || (ny < 0.25 && ny >= -1.15 && rStem <= 0.95)) {
            const isCap = rCap <= 1.05 && ny > -0.25;
            cloudCells.push({ gx, gy, gz, ny, rCap, isCap });
          }
        }
      }
    }

    return {
      staticVerts: mb.toFloat32Array(),
      staticCount: mb.vertexCount,
      unitCubeVerts: unitCube.toFloat32Array(),
      unitCubeCount: unitCube.vertexCount,
      cloudCells
    };
  }

  // =========================================================================
  // 2. VERSIONS 6 & 7 (+ SUNLIGHT, + TEXTURES): LOW-POLY FACETED 3D SCENE
  // =========================================================================
  function buildLowPolyScene() {
    const mb = new MeshBuilder();
    const rng = mulberry32(206);

    // Faceted low-poly triangulated terrain + road strip
    const cols = 28, rows = 34;
    const xMin = -85, xMax = 85, zNear = 14, zFar = -175;
    const grid = [];
    for (let r = 0; r <= rows; r++) {
      const v = r / rows;
      const z = lerp(zNear, zFar, Math.pow(v, 1.35));
      const rowPts = [];
      for (let c = 0; c <= cols; c++) {
        const u = (c / cols) * 2 - 1;
        const x = u * lerp(22, 95, v);
        let y = 0;
        if (Math.abs(x) > 3.2) {
          y = (rng() - 0.35) * 0.45 * Math.min(1, (Math.abs(x) - 3.2) / 6.0);
        }
        // Horizon dunes
        if (z < -145) {
          y += (1 - (z + 145) / -30) * 0.2 + Math.sin(x * 0.14) * 1.8 + 2.4 * (( -145 - z ) / 30);
        }
        rowPts.push([x, y, z]);
      }
      grid.push(rowPts);
    }

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const p00 = grid[r][c], p10 = grid[r][c + 1];
        const p01 = grid[r + 1][c], p11 = grid[r + 1][c + 1];
        const cx = (p00[0] + p10[0] + p01[0] + p11[0]) * 0.25;
        const isRoad = Math.abs(cx) < 2.0 && p00[2] > -155;
        const isRut = Math.abs(Math.abs(cx) - 0.85) < 0.55 && isRoad;
        const col = isRut ? [0.64, 0.48, 0.30] : (isRoad ? [0.78, 0.62, 0.40] : [0.89, 0.75, 0.53]);
        const mat = isRoad ? 1 : 0;
        mb.addTri(p00, p10, p11, col, [p00[0] * 0.18, p00[2] * 0.18], [p10[0] * 0.18, p10[2] * 0.18], [p11[0] * 0.18, p11[2] * 0.18], mat);
        mb.addTri(p00, p11, p01, col, [p00[0] * 0.18, p00[2] * 0.18], [p11[0] * 0.18, p11[2] * 0.18], [p01[0] * 0.18, p01[2] * 0.18], mat);
      }
    }

    // Low-poly utility poles receding to horizon
    [-3.5, -28.0, -62.0, -102.0].forEach((pz) => {
      mb.addCylinder([-2.2, 0, pz], [-2.2, 6.1, pz], 0.15, 0.11, 6, [0.64, 0.43, 0.24], 2, -1, false);
      mb.addBox([-2.2, 5.5, pz], [1.9, 0.16, 0.16], [0.66, 0.45, 0.25], 2);
      if (pz === -3.5) {
        mb.addCylinder([-2.52, 4.15, pz], [-2.52, 4.95, pz], 0.22, 0.22, 7, [0.78, 0.82, 0.86], 5, -1, false);
      }
    });

    // Low-poly house, sign & barrels
    mb.addBox([-4.55, 1.15, -13.5], [4.1, 2.3, 4.4], [0.94, 0.90, 0.82], 3);
    // Gable roof prism
    const rx0 = -6.8, rx1 = -2.3, rz0 = -11.1, rz1 = -15.9, ry0 = 2.3, ryTop = 3.25, rxMid = -4.55;
    mb.addQuad([rx0, ry0, rz0], [rxMid, ryTop, rz0], [rxMid, ryTop, rz1], [rx0, ry0, rz1], [0.83, 0.42, 0.23], 4);
    mb.addQuad([rxMid, ryTop, rz0], [rx1, ry0, rz0], [rx1, ry0, rz1], [rxMid, ryTop, rz1], [0.83, 0.42, 0.23], 4);
    mb.addTri([rx0, ry0, rz0], [rx1, ry0, rz0], [rxMid, ryTop, rz0], [0.90, 0.85, 0.76], [0, 0], [1, 0], [0.5, 1], 3);
    mb.addTri([rx1, ry0, rz1], [rx0, ry0, rz1], [rxMid, ryTop, rz1], [0.90, 0.85, 0.76], [0, 0], [1, 0], [0.5, 1], 3);
    mb.addBox([-3.65, 1.25, -11.26], [0.95, 0.72, 0.12], [0.48, 0.70, 0.88], 10);
    mb.addBox([-2.25, 0.48, -12.4], [0.6, 0.96, 0.6], [0.88, 0.24, 0.18], 5);

    // Low-poly sign
    mb.addBox([-2.92, 0.68, -2.2], [0.10, 1.36, 0.10], [0.58, 0.39, 0.21], 2);
    mb.addBox([-2.18, 0.68, -2.2], [0.10, 1.36, 0.10], [0.58, 0.39, 0.21], 2);
    mb.addBox([-2.55, 1.42, -2.16], [1.05, 0.25, 0.08], [0.88, 0.24, 0.19], 3);
    mb.addBox([-2.55, 1.04, -2.16], [1.05, 0.50, 0.08], [0.95, 0.94, 0.90], 3);

    // Low-poly blue pickup car
    mb.addBox([3.45, 0.66, -11.0], [1.85, 0.66, 3.9], [0.22, 0.67, 0.84], 9, -1, [0, -0.22, 0]);
    mb.addBox([3.45, 1.26, -11.1], [1.65, 0.58, 1.65], [0.28, 0.73, 0.88], 9, -1, [0, -0.22, 0]);
    [[-0.85, -1.2], [0.85, -1.2], [-0.85, 1.2], [0.85, 1.2]].forEach(([ox, oz]) => {
      const ca = Math.cos(-0.22), sa = Math.sin(-0.22);
      const wx = 3.45 + ox * ca + oz * sa;
      const wz = -11.0 - ox * sa + oz * ca;
      mb.addCylinder([wx - 0.15, 0.34, wz], [wx + 0.15, 0.34, wz], 0.34, 0.34, 8, [0.18, 0.19, 0.21], 8, -1, false);
    });

    // Fence posts
    [-4.5, -9.5, -15.5, -23.0].forEach(fz => {
      mb.addCylinder([2.15, 0, fz], [2.15, 1.15, fz], 0.09, 0.08, 5, [0.60, 0.41, 0.23], 2, -1, false);
    });

    // Low-poly Radio Tower
    for (let y = 0; y < 12; y++) {
      const col = (y % 2 === 0) ? [0.90, 0.24, 0.19] : [0.95, 0.95, 0.96];
      mb.addBox([11.5, 1.0 + y * 2.1, -95.0], [1.1, 2.1, 1.1], col, 5);
    }

    // Faceted Low-Poly Green Bushes & Simple Y-Trees (matching 00:05.000!)
    const lpBushes = [
      [-6.5, -9.0, 1.15], [-3.6, -6.5, 0.72], [2.6, -9.2, 0.78], [5.1, -9.8, 0.92],
      [6.4, -14.0, 1.05], [4.4, -18.0, 0.85], [-6.8, -20.0, 1.1], [3.6, -26.0, 0.9]
    ];
    lpBushes.forEach(([bx, bz, br]) => {
      mb.addIcosahedron([bx, br * 0.62, bz], br, 0, [0.42, 0.72, 0.33], (n) => [1.15, 0.78, 1.05], 7, false);
    });

    const lpTrees = [[6.5, -12.5], [8.2, -18.5], [5.8, -25.0], [-8.5, -24.0]];
    lpTrees.forEach(([tx, tz]) => {
      mb.addCylinder([tx, 0, tz], [tx, 1.65, tz], 0.18, 0.13, 5, [0.52, 0.35, 0.19], 2, -1, false);
      mb.addCylinder([tx, 1.4, tz], [tx - 0.65, 2.35, tz], 0.12, 0.08, 5, [0.52, 0.35, 0.19], 2, -1, false);
      mb.addCylinder([tx, 1.45, tz], [tx + 0.65, 2.45, tz], 0.12, 0.08, 5, [0.52, 0.35, 0.19], 2, -1, false);
      mb.addIcosahedron([tx - 0.7, 2.55, tz], 0.65, 0, [0.38, 0.70, 0.30], null, 7, false);
      mb.addIcosahedron([tx + 0.7, 2.65, tz], 0.70, 0, [0.42, 0.74, 0.33], null, 7, false);
    });

    // Faceted Low-Poly Mushroom Cloud Mesh (for V6 & V7!)
    const cloudMB = new MeshBuilder();
    // Stem
    cloudMB.addCylinder([0, -2, 0], [0, 34, 0], 16.5, 11.5, 11, [0.95, 0.68, 0.32], 11, -1, false);
    // Faceted displaced cap
    cloudMB.addIcosahedron(
      [0, 44, 0],
      28.0,
      2,
      (dir) => {
        const h = clamp(dir[1] * 0.55 + 0.5, 0, 1);
        return [1.0, lerp(0.45, 0.96, h), lerp(0.10, 0.42, h * h)];
      },
      (dir) => {
        const bump = 0.88 + 0.24 * fbm3(dir[0] * 2.5 + 4, dir[1] * 2.5 + 4, dir[2] * 2.5 + 4);
        return [bump * 1.18, bump * (dir[1] < 0 ? 0.68 : 0.88), bump * 1.18];
      },
      11,
      false
    );

    return {
      sceneVerts: mb.toFloat32Array(),
      sceneCount: mb.vertexCount,
      cloudVerts: cloudMB.toFloat32Array(),
      cloudCount: cloudMB.vertexCount
    };
  }

  // =========================================================================
  // 3. VERSIONS 8 TO 20: HIGH-DETAIL REALISTIC DESERT, PBR PROPS & DESTRUCTION
  // =========================================================================
  function buildRealisticScene() {
    const baseMB = new MeshBuilder();    // Always visible V8..V20
    const detailMB = new MeshBuilder();  // Unlocked at V9 (+ DETAILS): wires, 450 rocks, extra scrub, fence wire
    const shackMB = new MeshBuilder();   // Multi-part rigid-body destructible shack, sign & barrels!
    const truckMB = new MeshBuilder();   // Detailed articulated vintage pickup truck
    const towerMB = new MeshBuilder();   // Detailed steel lattice radio tower (centered at its base pivot!)
    const solidCloudMB = new MeshBuilder(); // Smooth high-detail pyroclastic mesh for V8..V10
    const splintersMB = new MeshBuilder();  // Extra flying debris planks/shards for V20 climax!

    const rng = mulberry32(820);

    // Rigid body registry for V20 blast destruction (`partId` -> initial pivot & blast response)
    const rigidParts = [];
    const registerPart = (pivot, mass, drag, liftBias = 0.35) => {
      const id = rigidParts.length;
      rigidParts.push({
        id,
        pivot: [pivot[0], pivot[1], pivot[2]],
        mass,
        drag,
        liftBias,
        randDir: [(rng() - 0.5) * 1.2, 0.25 + rng() * 0.85, 0.7 + rng() * 0.6],
        spinAxis: [rng() * 2 - 1, rng() * 2 - 1, rng() * 2 - 1]
      });
      return id;
    };

    // --- A. Sculpted Mojave Desert Floor, Dirt Road Ruts & Horizon Mountains ---
    const cols = 72, rows = 80;
    const zNear = 15.0, zFar = -172.0;
    const terrainHeight = (x, z) => {
      const absX = Math.abs(x);
      // Road crown + dual depressed wheel ruts at x = +-0.78 m (where rainwater puddles pool in V16+!)
      const roadMask = 1.0 - clamp((absX - 1.55) / 1.2, 0, 1);
      const rutL = Math.exp(-Math.pow((x + 0.76) / 0.38, 2));
      const rutR = Math.exp(-Math.pow((x - 0.76) / 0.38, 2));
      const puddleNoise = (fbm3(x * 0.6 + 10, 0, z * 0.16 + 10) - 0.48) * 0.055;
      const roadH = 0.035 - (rutL + rutR) * 0.085 + puddleNoise * roadMask;

      // Natural undulating desert floor outside road
      const desertH = (fbm3(x * 0.08 + 31, 0, z * 0.08 + 17) - 0.45) * 0.55 * clamp((absX - 2.3) / 6.0, 0, 1);

      // Distant jagged Mojave mountain ridge near horizon (z < -138)
      let mtnH = 0;
      if (z < -138) {
        const tM = clamp((-138 - z) / 34.0, 0, 1);
        // Keep a lower pass near ground zero (x=0) so the mushroom stem base & base-surge are clearly visible!
        const valleyDip = 0.32 + 0.68 * clamp(Math.abs(x) / 32.0, 0, 1);
        const ridge = Math.pow(fbm3(x * 0.045 + 7, 1.3, z * 0.045 + 3), 1.55) * 22.0;
        const crag = Math.abs(noise3(x * 0.14, 0, z * 0.14) - 0.5) * 6.5;
        mtnH = tM * tM * (ridge + crag) * valleyDip;
      }
      return lerp(desertH, roadH, roadMask) + mtnH;
    };

    const tGrid = [];
    for (let r = 0; r <= rows; r++) {
      const vr = r / rows;
      const z = lerp(zNear, zFar, Math.pow(vr, 1.48));
      const halfSpan = lerp(20.0, 145.0, vr);
      const row = [];
      for (let c = 0; c <= cols; c++) {
        const uc = (c / cols) * 2 - 1;
        // Concentrate vertices near road & puddles (`|x| < 4m`) for crisp rut puddles!
        const shapedU = Math.sign(uc) * (0.28 * Math.abs(uc) + 0.72 * Math.pow(Math.abs(uc), 2.1));
        const x = shapedU * halfSpan;
        row.push([x, terrainHeight(x, z), z]);
      }
      tGrid.push(row);
    }

    const tNormals = tGrid.map((row, r) => row.map((p, c) => {
      const pL = tGrid[r][Math.max(0, c - 1)];
      const pR = tGrid[r][Math.min(cols, c + 1)];
      const pD = tGrid[Math.max(0, r - 1)][c];
      const pU = tGrid[Math.min(rows, r + 1)][c];
      const dx = vec3.sub(pR, pL);
      const dz = vec3.sub(pD, pU);
      return vec3.norm(vec3.cross(dz, dx));
    }));

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const p00 = tGrid[r][c], p10 = tGrid[r][c + 1];
        const p01 = tGrid[r + 1][c], p11 = tGrid[r + 1][c + 1];
        const n00 = tNormals[r][c], n10 = tNormals[r][c + 1];
        const n01 = tNormals[r + 1][c], n11 = tNormals[r + 1][c + 1];

        const cx = (p00[0] + p10[0] + p01[0] + p11[0]) * 0.25;
        const cz = (p00[2] + p10[2] + p01[2] + p11[2]) * 0.25;
        const isRoadZone = Math.abs(cx) < 2.25 && cz > -142.0;
        const isMountain = cz < -140.0 && p00[1] > 1.2;
        const col = isMountain ? [0.46, 0.34, 0.28] : (isRoadZone ? [0.72, 0.58, 0.42] : [0.80, 0.67, 0.49]);
        const mat = isMountain ? 8 : (isRoadZone ? 1 : 0);

        baseMB.addTri(p00, p10, p11, col, [p00[0], p00[2]], [p10[0], p10[2]], [p11[0], p11[2]], mat, -1, [n00, n10, n11]);
        baseMB.addTri(p00, p11, p01, col, [p00[0], p00[2]], [p11[0], p11[2]], [p01[0], p01[2]], mat, -1, [n00, n11, n01]);
      }
    }

    // --- B. Receding Wooden Utility Poles, Insulators, Transformer & Catenary Power Lines ---
    const poleZs = [-3.5, -28.0, -62.0, -105.0];
    const wireAnchors = [];
    poleZs.forEach((pz, idx) => {
      const px = -2.20;
      const baseY = terrainHeight(px, pz) - 0.15;
      const topY = baseY + 6.35;
      baseMB.addCylinder([px, baseY, pz], [px, topY, pz], 0.145, 0.105, 10, [0.42, 0.29, 0.18], 2);
      // Wooden crossarm + diagonal metal braces
      const armY = topY - 0.58;
      baseMB.addBox([px, armY, pz], [1.95, 0.12, 0.12], [0.45, 0.31, 0.19], 2);
      baseMB.addCylinder([px, armY - 0.42, pz], [px - 0.52, armY - 0.04, pz], 0.02, 0.02, 4, [0.35, 0.36, 0.38], 5);
      baseMB.addCylinder([px, armY - 0.42, pz], [px + 0.52, armY - 0.04, pz], 0.02, 0.02, 4, [0.35, 0.36, 0.38], 5);

      const pins = [px - 0.84, px - 0.32, px + 0.84];
      pins.forEach(ix => {
        baseMB.addCylinder([ix, armY + 0.06, pz], [ix, armY + 0.20, pz], 0.045, 0.032, 6, [0.76, 0.84, 0.86], 10);
      });
      wireAnchors.push(pins.map(ix => [ix, armY + 0.19, pz]));

      // Pole-mounted cylindrical electrical transformer on foreground Pole #1!
      if (idx === 0) {
        baseMB.addCylinder([px - 0.34, armY - 1.38, pz], [px - 0.34, armY - 0.48, pz], 0.23, 0.23, 14, [0.56, 0.59, 0.63], 5);
        baseMB.addCylinder([px - 0.34, armY - 0.48, pz], [px - 0.34, armY - 0.42, pz], 0.25, 0.23, 14, [0.48, 0.51, 0.55], 5);
        baseMB.addBox([px - 0.14, armY - 0.92, pz], [0.25, 0.12, 0.08], [0.36, 0.38, 0.40], 5);
      }
    });

    // Sagging Power Cables (unlocked in V9 + DETAILS!)
    const behindCamPins = [[-3.1, 7.6, 13.5], [-2.5, 7.7, 13.5], [-1.3, 7.6, 13.5]];
    for (let w = 0; w < 3; w++) {
      detailMB.addCatenaryWire(behindCamPins[w], wireAnchors[0][w], 0.42, 0.017, 14, [0.14, 0.14, 0.16], 12);
      for (let p = 0; p < wireAnchors.length - 1; p++) {
        detailMB.addCatenaryWire(wireAnchors[p][w], wireAnchors[p + 1][w], 0.58, 0.015, 12, [0.14, 0.14, 0.16], 12);
      }
    }

    // --- C. Multi-Part Destructible Weathered Shack, Barrels & DANGER Sign ---
    // Built out of real individual planks, studs & corrugated sheets so V20 shockwave rips it apart board by board!
    const shCenter = [-4.65, terrainHeight(-4.65, -13.5), -13.5];
    const shW = 4.2, shH = 2.35, shD = 4.6, shYaw = 0.09;
    const cyS = Math.cos(shYaw), syS = Math.sin(shYaw);
    const shPoint = (lx, ly, lz) => [
      shCenter[0] + lx * cyS + lz * syS,
      shCenter[1] + ly,
      shCenter[2] - lx * syS + lz * cyS
    ];

    // 4 Corner Structural Posts
    [[-shW * 0.48, -shD * 0.48], [shW * 0.48, -shD * 0.48], [-shW * 0.48, shD * 0.48], [shW * 0.48, shD * 0.48]].forEach(([lx, lz]) => {
      const p = shPoint(lx, shH * 0.5, lz);
      const pid = registerPart(p, 1.8, 0.75, 0.25);
      shackMB.addBox(p, [0.15, shH, 0.15], [0.46, 0.34, 0.22], 2, pid, [0, shYaw, 0]);
    });

    // Front (+Z) & Right (+X) & Left (-X) & Back (-Z) Wall Planks (with window & doorway cutouts!)
    const plankRows = 7;
    const plankH = shH / plankRows;
    for (let r = 0; r < plankRows; r++) {
      const ly = (r + 0.5) * plankH;
      const shade = 0.84 + (rng() - 0.5) * 0.10;
      const plankCol = [shade, shade * 0.96, shade * 0.89];

      // Front wall (+Z facing camera): window on left, doorway on right
      const frontSegs = (r >= 2 && r <= 4)
        ? [[-2.05, -1.35], [-0.45, 0.55], [1.40, 2.05]]
        : (r < 5 ? [[-2.05, 0.55], [1.40, 2.05]] : [[-2.05, 2.05]]);

      frontSegs.forEach(([x0, x1]) => {
        const cx0 = (x0 + x1) * 0.5;
        const pos = shPoint(cx0, ly, shD * 0.5);
        const pid = registerPart(pos, 0.85, 1.25, 0.45);
        shackMB.addBox(pos, [x1 - x0, plankH * 0.94, 0.08], plankCol, 3, pid, [0, shYaw, 0], [(x1 - x0) * 0.5, 0.25]);
      });

      // Right side wall (+X facing road) with side window
      const rightSegs = (r >= 2 && r <= 4) ? [[-2.25, -0.55], [0.55, 2.25]] : [[-2.25, 2.25]];
      rightSegs.forEach(([z0, z1]) => {
        const cz0 = (z0 + z1) * 0.5;
        const pos = shPoint(shW * 0.5, ly, cz0);
        const pid = registerPart(pos, 0.9, 1.2, 0.4);
        shackMB.addBox(pos, [0.08, plankH * 0.94, z1 - z0], plankCol, 3, pid, [0, shYaw, 0], [(z1 - z0) * 0.5, 0.25]);
      });

      // Back & left walls
      const backPos = shPoint(0, ly, -shD * 0.5);
      shackMB.addBox(backPos, [shW, plankH * 0.94, 0.08], plankCol, 3, registerPart(backPos, 1.1, 1.0, 0.35), [0, shYaw, 0]);
      const leftPos = shPoint(-shW * 0.5, ly, 0);
      shackMB.addBox(leftPos, [0.08, plankH * 0.94, shD], plankCol, 3, registerPart(leftPos, 1.1, 1.0, 0.35), [0, shYaw, 0]);
    }

    // Dark interior shadow core (stays low so inside shack looks dark before shattering)
    const intPos = shPoint(0, shH * 0.46, 0);
    shackMB.addBox(intPos, [shW * 0.90, shH * 0.88, shD * 0.90], [0.07, 0.06, 0.06], 2, registerPart(intPos, 3.5, 0.4, 0.1), [0, shYaw, 0]);

    // Gable peak triangular wall planks (front & back) so roof has zero gaps
    for (let g = 0; g < 3; g++) {
      const gy = shH + (g + 0.5) * 0.26;
      const gw = shW * (1.0 - (g + 0.6) / 3.4);
      const fGable = shPoint(0, gy, shD * 0.5);
      const bGable = shPoint(0, gy, -shD * 0.5);
      shackMB.addBox(fGable, [gw, 0.25, 0.08], [0.85, 0.82, 0.76], 3, registerPart(fGable, 0.7, 1.35, 0.55), [0, shYaw, 0]);
      shackMB.addBox(bGable, [gw, 0.25, 0.08], [0.85, 0.82, 0.76], 3, registerPart(bGable, 0.7, 1.35, 0.55), [0, shYaw, 0]);
    }

    // Corrugated Rusted Metal Roof Panels (16 individual flying sheets!)
    const roofPitch = 0.40;
    for (let side = -1; side <= 1; side += 2) {
      for (let s = 0; s < 4; s++) {
        for (let tier = 0; tier < 2; tier++) {
          const lz = (-1.5 + s) * (shD * 0.26);
          const distAlong = 0.58 + tier * 1.14;
          const lx = side * Math.cos(roofPitch) * distAlong;
          const ly = shH + 0.90 - Math.sin(roofPitch) * distAlong;
          const pos = shPoint(lx, ly, lz);
          const pid = registerPart(pos, 0.65, 1.65, 0.72); // lightweight tin sheets fly high & fast!
          const rustMix = rng();
          const tinCol = rustMix > 0.45
            ? [0.58 + rng() * 0.12, 0.28 + rng() * 0.08, 0.17]
            : [0.68 + rng() * 0.12, 0.66 + rng() * 0.10, 0.63];
          shackMB.addBox(pos, [1.26, 0.045, shD * 0.27], tinCol, 4, pid, [0, shYaw, -side * roofPitch], [2.0, 1.0]);
        }
      }
    }

    // Two Rusted Red 55-Gallon Steel Barrels beside Shack
    [[-2.25, -12.3, 0.0], [-2.05, -13.3, 0.18]].forEach(([bx, bz, tilt]) => {
      const by = terrainHeight(bx, bz);
      const pid = registerPart([bx, by + 0.48, bz], 1.5, 0.9, 0.28);
      shackMB.addCylinder([bx, by, bz], [bx + Math.sin(tilt) * 0.92, by + Math.cos(tilt) * 0.92, bz], 0.30, 0.30, 14, [0.72, 0.20, 0.15], 5, pid);
    });

    // DANGER / BLAST AREA / KEEP OUT Sign (foreground left)
    const sgX = -2.55, sgZ = -2.20, sgY = terrainHeight(sgX, sgZ), sgYaw = 0.16;
    const sgPid = registerPart([sgX, sgY + 1.05, sgZ], 0.75, 1.45, 0.50);
    const cs = Math.cos(sgYaw), ss = Math.sin(sgYaw);
    [-0.44, 0.44].forEach(ox => {
      shackMB.addBox([sgX + ox * cs, sgY + 0.76, sgZ - ox * ss], [0.075, 1.58, 0.075], [0.44, 0.31, 0.19], 2, sgPid, [0, sgYaw, 0]);
    });
    // Sign front textured quad (`matId = 6`) + wood backing board
    shackMB.addBox([sgX - 0.03 * ss, sgY + 1.24, sgZ - 0.03 * cs], [1.16, 0.80, 0.045], [0.48, 0.35, 0.22], 2, sgPid, [0, sgYaw, 0]);
    const hw = 0.57, hh = 0.39;
    const sp0 = [sgX - hw * cs + 0.005 * ss, sgY + 1.24 - hh, sgZ + hw * ss + 0.005 * cs];
    const sp1 = [sgX + hw * cs + 0.005 * ss, sgY + 1.24 - hh, sgZ - hw * ss + 0.005 * cs];
    const sp2 = [sgX + hw * cs + 0.005 * ss, sgY + 1.24 + hh, sgZ - hw * ss + 0.005 * cs];
    const sp3 = [sgX - hw * cs + 0.005 * ss, sgY + 1.24 + hh, sgZ + hw * ss + 0.005 * cs];
    const sNorm = [ss, 0, cs];
    shackMB.addTri(sp0, sp1, sp2, [1, 1, 1], [0, 1], [1, 1], [1, 0], 6, sgPid, [sNorm, sNorm, sNorm]);
    shackMB.addTri(sp0, sp2, sp3, [1, 1, 1], [0, 1], [1, 0], [0, 0], 6, sgPid, [sNorm, sNorm, sNorm]);

    // --- D. Detailed Vintage 1970s Desert Pickup Truck (built in local space around [0,0,0] for V20 suspension roll!) ---
    const truckPos = [3.48, terrainHeight(3.48, -11.0), -11.0];
    const truckYaw = -0.24; // angled slightly toward road/camera
    // Lower body: hood, cab lower, bed walls
    truckMB.addBox([0, 0.66, 1.15], [1.82, 0.54, 1.55], [0.76, 0.80, 0.82], 9); // hood
    truckMB.addBox([0, 0.66, -0.15], [1.84, 0.56, 1.25], [0.76, 0.80, 0.82], 9); // cab lower
    truckMB.addBox([-0.84, 0.68, -1.52], [0.16, 0.54, 1.65], [0.74, 0.78, 0.80], 9); // bed L
    truckMB.addBox([ 0.84, 0.68, -1.52], [0.16, 0.54, 1.65], [0.74, 0.78, 0.80], 9); // bed R
    truckMB.addBox([0, 0.46, -1.52], [1.62, 0.12, 1.62], [0.35, 0.33, 0.31], 5); // bed floor
    truckMB.addBox([0, 0.68, -2.30], [1.82, 0.52, 0.12], [0.74, 0.78, 0.80], 9); // tailgate
    // Cab roof & A/B pillars
    truckMB.addBox([0, 1.46, -0.20], [1.64, 0.09, 1.18], [0.84, 0.86, 0.87], 9);
    [[-0.78, 0.36, -0.18], [0.78, 0.36, -0.18], [-0.78, -0.74, 0.0], [0.78, -0.74, 0.0]].forEach(([px, pz, tilt]) => {
      truckMB.addBox([px, 1.18, pz], [0.09, 0.56, 0.09], [0.78, 0.82, 0.84], 9, -1, [tilt, 0, 0]);
    });
    // Tinted glass windshield & rear window (`matId = 10`)
    truckMB.addBox([0, 1.18, 0.37], [1.48, 0.48, 0.05], [0.62, 0.78, 0.88], 10, -1, [-0.22, 0, 0]);
    truckMB.addBox([0, 1.18, -0.75], [1.46, 0.45, 0.05], [0.55, 0.70, 0.80], 10);
    // Chrome front grille, bumper, headlights & side mirrors (`matId = 5`)
    truckMB.addBox([0, 0.65, 1.94], [1.72, 0.40, 0.08], [0.82, 0.84, 0.86], 5);
    truckMB.addBox([0, 0.40, 2.00], [1.92, 0.16, 0.14], [0.88, 0.90, 0.92], 5);
    [-0.64, 0.64].forEach(hx => {
      truckMB.addCylinder([hx, 0.67, 1.95], [hx, 0.67, 2.01], 0.13, 0.13, 12, [0.98, 0.96, 0.88], 10);
    });
    [-0.98, 0.98].forEach(mx => {
      truckMB.addBox([mx, 1.12, 0.25], [0.16, 0.20, 0.06], [0.85, 0.87, 0.89], 5);
    });
    // 4 Rubber tires + steel hubcaps
    [[-0.86, 1.22], [0.86, 1.22], [-0.86, -1.35], [0.86, -1.35]].forEach(([wx, wz]) => {
      const sign = Math.sign(wx);
      truckMB.addCylinder([wx - 0.14, 0.36, wz], [wx + 0.14, 0.36, wz], 0.36, 0.36, 16, [0.13, 0.13, 0.14], 8);
      truckMB.addCylinder([wx + sign * 0.13, 0.36, wz], [wx + sign * 0.16, 0.36, wz], 0.20, 0.20, 12, [0.76, 0.78, 0.80], 5);
    });

    // --- E. Tall Steel Lattice Radio Tower (built around base [0,0,0] for V20 buckling collapse!) ---
    const towerPos = [11.5, terrainHeight(11.5, -95.0), -95.0];
    const tiers = 14, tierH = 1.85;
    for (let t = 0; t < tiers; t++) {
      const y0 = t * tierH, y1 = (t + 1) * tierH;
      const w0 = lerp(0.95, 0.42, t / tiers);
      const w1 = lerp(0.95, 0.42, (t + 1) / tiers);
      const col = (t % 2 === 0) ? [0.86, 0.20, 0.16] : [0.92, 0.92, 0.93];
      const corners0 = [[-w0, y0, -w0], [w0, y0, -w0], [w0, y0, w0], [-w0, y0, w0]];
      const corners1 = [[-w1, y1, -w1], [w1, y1, -w1], [w1, y1, w1], [-w1, y1, w1]];
      for (let k = 0; k < 4; k++) {
        const nk = (k + 1) % 4;
        towerMB.addCylinder(corners0[k], corners1[k], 0.065, 0.06, 5, col, 5, -1, false);
        towerMB.addCylinder(corners1[k], corners1[nk], 0.045, 0.045, 4, col, 5, -1, false);
        towerMB.addCylinder(corners0[k], corners1[nk], 0.038, 0.038, 4, col, 5, -1, false);
      }
    }
    towerMB.addCylinder([0, tiers * tierH, 0], [0, tiers * tierH + 2.8, 0], 0.05, 0.02, 5, [0.95, 0.95, 0.95], 5, -1, false);

    // --- F. Wooden Fence Posts, Gnarled Mojave Joshua Trees & Sagebrush ---
    const fenceZs = [-4.2, -9.2, -15.2, -22.5, -31.5, -42.0];
    fenceZs.forEach((fz, i) => {
      const fx = 2.15 + (rng() - 0.5) * 0.08;
      const fy = terrainHeight(fx, fz);
      const lean = (rng() - 0.5) * 0.10;
      baseMB.addCylinder([fx, fy - 0.1, fz], [fx + lean, fy + 1.12, fz], 0.068, 0.058, 7, [0.44, 0.31, 0.19], 2);
      if (i < fenceZs.length - 1) {
        const nfz = fenceZs[i + 1];
        const nfy = terrainHeight(2.15, nfz);
        detailMB.addCatenaryWire([fx + lean * 0.8, fy + 0.88, fz], [2.15, nfy + 0.88, nfz], 0.08, 0.011, 6, [0.28, 0.24, 0.22], 12);
        detailMB.addCatenaryWire([fx + lean * 0.5, fy + 0.52, fz], [2.15, nfy + 0.52, nfz], 0.08, 0.011, 6, [0.28, 0.24, 0.22], 12);
      }
    });

    const addJoshuaTree = (tx, tz, scale) => {
      const ty = terrainHeight(tx, tz);
      const trunkTop = [tx + (rng() - 0.5) * 0.25, ty + 1.85 * scale, tz];
      baseMB.addCylinder([tx, ty - 0.1, tz], trunkTop, 0.19 * scale, 0.13 * scale, 7, [0.36, 0.26, 0.17], 2);
      const branches = 3 + Math.floor(rng() * 2);
      for (let b = 0; b < branches; b++) {
        const ang = (b / branches) * Math.PI * 2 + rng() * 0.7;
        const reach = (0.65 + rng() * 0.45) * scale;
        const elbow = [trunkTop[0] + Math.cos(ang) * reach * 0.7, trunkTop[1] + (0.35 + rng() * 0.35) * scale, trunkTop[2] + Math.sin(ang) * reach * 0.7];
        const tip = [elbow[0] + Math.cos(ang) * reach * 0.35, elbow[1] + (0.55 + rng() * 0.45) * scale, elbow[2] + Math.sin(ang) * reach * 0.35];
        baseMB.addCylinder(trunkTop, elbow, 0.12 * scale, 0.095 * scale, 6, [0.36, 0.26, 0.17], 2);
        baseMB.addCylinder(elbow, tip, 0.095 * scale, 0.075 * scale, 6, [0.36, 0.26, 0.17], 2);
        // Spiky yucca crown cluster
        for (let s = 0; s < 7; s++) {
          const sa = (s / 7) * Math.PI * 2, sp = -0.2 + (s % 3) * 0.45;
          const leafEnd = [tip[0] + Math.cos(sa) * Math.cos(sp) * 0.38 * scale, tip[1] + Math.sin(sp) * 0.38 * scale, tip[2] + Math.sin(sa) * Math.cos(sp) * 0.38 * scale];
          baseMB.addCylinder(tip, leafEnd, 0.06 * scale, 0.01 * scale, 4, [0.30, 0.40, 0.20], 7, -1, false);
        }
      }
    };
    addJoshuaTree(4.95, -5.6, 1.15);   // Right foreground edge Joshua tree (just like 00:08-00:19!)
    addJoshuaTree(7.4, -18.5, 1.22);
    addJoshuaTree(5.8, -32.0, 1.05);
    addJoshuaTree(-7.8, -22.0, 1.18);
    addJoshuaTree(-9.5, -42.0, 1.25);

    // Desert sagebrush & scrub tufts
    const addScrub = (targetMB, sx, sz, sc) => {
      const sy = terrainHeight(sx, sz);
      const col = [0.27 + rng() * 0.08, 0.33 + rng() * 0.08, 0.19 + rng() * 0.05];
      for (let k = 0; k < 7; k++) {
        const a = (k / 7) * Math.PI * 2 + rng() * 0.5;
        const h = (0.32 + rng() * 0.28) * sc;
        const spr = (0.28 + rng() * 0.25) * sc;
        targetMB.addCylinder([sx, sy - 0.03, sz], [sx + Math.cos(a) * spr, sy + h, sz + Math.sin(a) * spr], 0.07 * sc, 0.015 * sc, 4, col, 7, -1, false);
      }
    };
    for (let i = 0; i < 32; i++) {
      const side = (i % 2 === 0) ? -1 : 1;
      const sx = side * (2.35 + Math.pow(rng(), 1.3) * 11.0);
      const sz = 4.0 - Math.pow(rng(), 1.1) * 75.0;
      if (Math.hypot(sx + 4.65, sz + 13.5) < 3.2 || Math.hypot(sx - 3.48, sz + 11.0) < 2.6) continue;
      addScrub(baseMB, sx, sz, 0.75 + rng() * 0.75);
    }
    for (let i = 0; i < 36; i++) {
      const side = (i % 2 === 0) ? -1 : 1;
      const sx = side * (1.95 + Math.pow(rng(), 1.4) * 13.0);
      const sz = 6.0 - Math.pow(rng(), 1.1) * 65.0;
      if (Math.hypot(sx + 4.65, sz + 13.5) < 3.0 || Math.hypot(sx - 3.48, sz + 11.0) < 2.5) continue;
      addScrub(detailMB, sx, sz, 0.55 + rng() * 0.65);
    }

    // --- G. 450 Scattered Desert Rocks & Road-Shoulder Pebbles (unlocked at V9 + DETAILS!) ---
    for (let i = 0; i < 450; i++) {
      const nearShoulder = i < 240;
      const side = (rng() < 0.5) ? -1 : 1;
      const rx = nearShoulder
        ? side * (1.35 + Math.pow(rng(), 1.7) * 2.2)
        : side * (2.5 + Math.pow(rng(), 1.3) * 12.0);
      const rz = 8.2 - Math.pow(rng(), 1.45) * 68.0;
      const ry = terrainHeight(rx, rz);
      const rScale = (0.045 + Math.pow(rng(), 2.4) * 0.17) * (1.0 + Math.abs(rz) * 0.008);
      const shade = 0.42 + rng() * 0.24;
      const rCol = [shade * 1.12, shade * 0.96, shade * 0.78];
      const seedOff = i * 3.7;
      detailMB.addIcosahedron(
        [rx, ry + rScale * 0.32, rz],
        rScale,
        0,
        rCol,
        (n) => [
          (0.75 + 0.45 * hash3(n[0] * 10 + seedOff, n[1] * 10, n[2] * 10)) * 1.2,
          (0.65 + 0.35 * hash3(n[1] * 10 + seedOff, n[2] * 10, n[0] * 10)) * 0.72,
          (0.75 + 0.45 * hash3(n[2] * 10 + seedOff, n[0] * 10, n[1] * 10)) * 1.15
        ],
        8,
        false
      );
    }

    // --- H. High-Detail Displaced Pyroclastic Solid Mushroom Cloud (for V8, V9, V10 before V11 Volumetric!) ---
    // Base dust ring
    for (let k = 0; k < 14; k++) {
      const ang = (k / 14) * Math.PI * 2;
      const rad = 28.0 + (k % 2) * 5.0;
      solidCloudMB.addIcosahedron(
        [Math.cos(ang) * rad, 3.5, Math.sin(ang) * rad],
        9.5,
        2,
        [0.92, 0.78, 0.56],
        (n) => 0.82 + 0.32 * fbm3(n[0] * 3 + k, n[1] * 3, n[2] * 3),
        11,
        true
      );
    }
    // Billowing Stem Lobes
    for (let s = 0; s < 6; s++) {
      const sy = 5.0 + s * 6.2;
      const sr = lerp(16.0, 11.5, s / 5);
      solidCloudMB.addIcosahedron(
        [(s % 2 - 0.5) * 2.0, sy, 0],
        sr,
        2,
        [0.94, 0.72, 0.44],
        (n) => 0.84 + 0.28 * fbm3(n[0] * 3.5 + s * 2, n[1] * 3.5, n[2] * 3.5),
        11,
        true
      );
    }
    // Multi-lobed Cauliflower Pyroclastic Cap
    const capLobes = [
      [0, 45, 0, 27.5],
      [-14, 43, 6, 17.5], [15, 44, 5, 17.0], [0, 49, 10, 16.5],
      [-10, 48, -8, 16.0], [11, 47, -9, 16.0], [-19, 39, 2, 13.5], [19, 39, 3, 13.5]
    ];
    capLobes.forEach(([lx, ly, lz, lr], idx) => {
      solidCloudMB.addIcosahedron(
        [lx, ly, lz],
        lr,
        3,
        (dir, wPos) => {
          const nVal = fbm3(wPos[0] * 0.11 + 5, wPos[1] * 0.11, wPos[2] * 0.11);
          const h = clamp((wPos[1] - 30.0) / 30.0 + nVal * 0.45 - 0.15, 0, 1);
          return [
            lerp(0.82, 1.0, clamp(h * 1.4, 0, 1)),
            lerp(0.32, 0.94, Math.pow(h, 0.85)),
            lerp(0.10, 0.42, h * h)
          ];
        },
        (n) => {
          const b1 = fbm3(n[0] * 3.6 + idx * 3.1, n[1] * 3.6 + idx, n[2] * 3.6);
          const b2 = Math.abs(noise3(n[0] * 7.5 + idx, n[1] * 7.5, n[2] * 7.5) - 0.5);
          return 0.80 + 0.34 * b1 + 0.14 * b2;
        },
        11,
        true
      );
    });

    // --- I. 95 Extra Flying Wood Planks & Sheet-Metal Shards for V20 Blast Wave Hurricane ---
    const splinterParts = [];
    for (let i = 0; i < 95; i++) {
      // Position debris in a continuous wave corridor aimed right past the camera lens (x in [-4.5..+4.5], y in [0.4..4.2])!
      const origin = [
        -5.2 + rng() * 10.4,
        0.35 + rng() * 3.8,
        -16.0 + rng() * 8.0
      ];
      const pid = registerPart(origin, 0.45 + rng() * 0.55, 1.35 + rng() * 0.55, 0.35 + rng() * 0.35);
      rigidParts[pid].waveDelay = (i / 95) * 1.95; // Continuous stream of planks flying past lens throughout V20 finale!
      splinterParts.push(pid);
      const isBoard = i % 5 !== 0;
      const len = isBoard ? (1.15 + rng() * 1.95) : (0.65 + rng() * 1.05);
      const wid = isBoard ? (0.09 + rng() * 0.13) : (0.38 + rng() * 0.55);
      const col = isBoard ? [0.22 + rng() * 0.14, 0.15 + rng() * 0.10, 0.09] : [0.34, 0.20, 0.13];
      splintersMB.addBox(origin, [wid, 0.042, len], col, isBoard ? 2 : 4, pid, [rng() * 3, rng() * 3, rng() * 3]);
    }

    return {
      baseVerts: baseMB.toFloat32Array(),
      baseCount: baseMB.vertexCount,
      detailVerts: detailMB.toFloat32Array(),
      detailCount: detailMB.vertexCount,
      shackVerts: shackMB.toFloat32Array(),
      shackCount: shackMB.vertexCount,
      truckVerts: truckMB.toFloat32Array(),
      truckCount: truckMB.vertexCount,
      truckPos,
      truckYaw,
      towerVerts: towerMB.toFloat32Array(),
      towerCount: towerMB.vertexCount,
      towerPos,
      solidCloudVerts: solidCloudMB.toFloat32Array(),
      solidCloudCount: solidCloudMB.vertexCount,
      splintersVerts: splintersMB.toFloat32Array(),
      splintersCount: splintersMB.vertexCount,
      rigidParts,
      signCanvas: createDangerSignCanvas()
    };
  }

  window.NBGeometry = {
    buildVoxelScene,
    buildLowPolyScene,
    buildRealisticScene
  };
})();
