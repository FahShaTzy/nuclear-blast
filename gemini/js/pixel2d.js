// Authentic Low-Res 2D Pixel-Art Renderer for Versions 1 to 4:
// - V1 (18x32): Grey Squares
// - V2 (27x48): + COLOR
// - V3 (48x85): + A DESERT
// - V4 (108x192): + PIXEL ART (with 4x4 Bayer ordered dithering, sagging power cables & detailed sprite work)
(function () {
  'use strict';

  const BAYER4 = [
    [0,  8,  2, 10],
    [12, 4, 14,  6],
    [3, 11,  1,  9],
    [15, 7, 13,  5]
  ];

  function hash2(x, y) {
    let n = Math.imul(x, 374761393) + Math.imul(y, 668265263);
    n = (n ^ (n >>> 13)) * 1274126177;
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  }

  function bayerThreshold(x, y) {
    return (BAYER4[y & 3][x & 3] + 0.5) / 16.0;
  }

  class Pixel2DRenderer {
    constructor() {
      this.canvas = document.createElement('canvas');
      this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
    }

    render(versionId, blastProgress, aspectRatio) {
      // Base vertical resolution from config, widened gracefully if user toggles 16:9 widescreen
      const cfg = window.NBConfig.VERSIONS[versionId - 1];
      const baseH = cfg.res[1];
      const baseW = Math.max(16, Math.round(baseH * aspectRatio));

      if (this.canvas.width !== baseW || this.canvas.height !== baseH) {
        this.canvas.width = baseW;
        this.canvas.height = baseH;
      }

      const img = this.ctx.createImageData(baseW, baseH);
      const data = img.data;

      // Helper to frame coordinates consistently regardless of 9:16 vs 16:9
      // u in [-0.5 * aspect / (9/16) .. +0.5 * aspect / (9/16)], centered at 0.5
      const refAspect = 9 / 16;
      const scaleU = aspectRatio / refAspect;
      const toScreenX = (normRefX) => Math.round((0.5 + (normRefX - 0.5) / scaleU) * baseW);

      const setPx = (x, y, r, g, b) => {
        if (x < 0 || x >= baseW || y < 0 || y >= baseH) return;
        const idx = (y * baseW + x) * 4;
        data[idx] = r;
        data[idx + 1] = g;
        data[idx + 2] = b;
        data[idx + 3] = 255;
      };

      const fillRect = (x0, y0, w, h, r, g, b) => {
        const ix0 = Math.max(0, Math.round(x0));
        const iy0 = Math.max(0, Math.round(y0));
        const ix1 = Math.min(baseW, Math.round(x0 + w));
        const iy1 = Math.min(baseH, Math.round(y0 + h));
        for (let y = iy0; y < iy1; y++) {
          for (let x = ix0; x < ix1; x++) {
            setPx(x, y, r, g, b);
          }
        }
      };

      const drawLine = (x0, y0, x1, y1, r, g, b) => {
        let ix0 = Math.round(x0), iy0 = Math.round(y0);
        const ix1 = Math.round(x1), iy1 = Math.round(y1);
        const dx = Math.abs(ix1 - ix0), sx = ix0 < ix1 ? 1 : -1;
        const dy = -Math.abs(iy1 - iy0), sy = iy0 < iy1 ? 1 : -1;
        let err = dx + dy;
        while (true) {
          setPx(ix0, iy0, r, g, b);
          if (ix0 === ix1 && iy0 === iy1) break;
          const e2 = 2 * err;
          if (e2 >= dy) { err += dy; ix0 += sx; }
          if (e2 <= dx) { err += dx; iy0 += sy; }
        }
      };

      const horizonY = Math.round(baseH * 0.62);
      const t = Math.max(0, Math.min(1.35, blastProgress));

      if (versionId === 1) {
        this._renderV1GreySquares(baseW, baseH, horizonY, t, toScreenX, setPx, fillRect);
      } else if (versionId === 2) {
        this._renderV2Color(baseW, baseH, horizonY, t, toScreenX, setPx, fillRect);
      } else if (versionId === 3) {
        this._renderV3Desert(baseW, baseH, horizonY, t, toScreenX, setPx, fillRect);
      } else {
        this._renderV4PixelArt(baseW, baseH, horizonY, t, toScreenX, setPx, fillRect, drawLine);
      }

      this.ctx.putImageData(img, 0, 0);
      return this.canvas;
    }

    _renderV1GreySquares(W, H, horizonY, t, toX, setPx, fillRect) {
      // Sky & Ground
      fillRect(0, 0, W, horizonY, 202, 203, 205);
      fillRect(0, horizonY, W, Math.max(1, Math.round(H * 0.04)), 144, 146, 149);
      fillRect(0, horizonY + Math.max(1, Math.round(H * 0.04)), W, H - horizonY, 162, 164, 167);

      // Grey Mushroom Cloud rising from horizon
      this._drawPixelMushroom(W, H, horizonY, t, toX, setPx, 1, false);

      // Left grey pole + shack block
      const poleX = toX(0.24);
      fillRect(poleX, Math.round(H * 0.45), Math.max(1, Math.round(W * 0.055)), Math.round(H * 0.30), 126, 128, 130);
      fillRect(toX(0.12), horizonY + 1, toX(0.34) - toX(0.12), Math.max(2, Math.round(H * 0.08)), 134, 136, 138);

      // Right grey truck rectangle
      fillRect(toX(0.71), Math.round(H * 0.71), toX(0.88) - toX(0.71), Math.max(1, Math.round(H * 0.045)), 108, 110, 112);
    }

    _renderV2Color(W, H, horizonY, t, toX, setPx, fillRect) {
      // Bright blue sky, pale cream horizon band, sandy yellow desert
      fillRect(0, 0, W, horizonY, 55, 168, 255);
      const bandH = Math.max(2, Math.round(H * 0.055));
      fillRect(0, horizonY - 1, W, bandH, 253, 240, 184);
      fillRect(0, horizonY + bandH - 1, W, H - horizonY, 236, 194, 108);

      // Brown tapering road
      for (let y = horizonY + bandH - 1; y < H; y++) {
        const p = (y - (horizonY + bandH - 1)) / Math.max(1, H - (horizonY + bandH - 1));
        const halfW = (0.02 + p * 0.14) * (toX(1) - toX(0));
        const cx = toX(0.5);
        fillRect(cx - halfW, y, halfW * 2, 1, 184, 131, 66);
      }

      // Color Mushroom Cloud
      this._drawPixelMushroom(W, H, horizonY, t, toX, setPx, 2, false);

      // Shack (white body + red roof) & green bushes & cyan truck
      const shX = toX(0.11), shW = Math.max(3, toX(0.30) - shX);
      fillRect(shX, horizonY + 1, shW, Math.max(1, Math.round(H * 0.03)), 226, 56, 44);
      fillRect(shX, horizonY + 1 + Math.max(1, Math.round(H * 0.03)), shW, Math.max(2, Math.round(H * 0.05)), 245, 245, 245);

      // Green bush pixels
      fillRect(toX(0.07), Math.round(H * 0.72), Math.max(2, Math.round(W * 0.07)), Math.max(1, Math.round(H * 0.025)), 48, 178, 68);
      fillRect(toX(0.84), Math.round(H * 0.71), Math.max(2, Math.round(W * 0.08)), Math.max(1, Math.round(H * 0.03)), 48, 178, 68);

      // Cyan truck
      fillRect(toX(0.70), Math.round(H * 0.68), Math.max(4, toX(0.88) - toX(0.70)), Math.max(2, Math.round(H * 0.045)), 28, 154, 182);

      // Utility pole with crossarm
      const px = toX(0.235);
      fillRect(px, Math.round(H * 0.45), Math.max(1, Math.round(W * 0.04)), Math.round(H * 0.29), 126, 78, 28);
      fillRect(px - 1, Math.round(H * 0.48), Math.max(3, Math.round(W * 0.11)), 1, 126, 78, 28);
    }

    _renderV3Desert(W, H, horizonY, t, toX, setPx, fillRect) {
      // Two-band desert sky
      const skySplit = Math.round(horizonY * 0.80);
      fillRect(0, 0, W, skySplit, 53, 162, 250);
      fillRect(0, skySplit, W, horizonY - skySplit, 92, 184, 255);

      // Sun & blocky white clouds
      const sunX = toX(0.82), sunY = Math.round(H * 0.18), sunR = Math.max(2, Math.round(H * 0.035));
      for (let y = sunY - sunR; y <= sunY + sunR; y++) {
        for (let x = sunX - sunR; x <= sunX + sunR; x++) {
          if ((x - sunX) * (x - sunX) + (y - sunY) * (y - sunY) <= sunR * sunR + 1) {
            setPx(x, y, 255, 245, 178);
          }
        }
      }
      fillRect(toX(0.06), Math.round(H * 0.21), toX(0.31) - toX(0.06), Math.max(2, Math.round(H * 0.035)), 245, 250, 255);
      fillRect(toX(0.12), Math.round(H * 0.19), toX(0.25) - toX(0.12), Math.max(2, Math.round(H * 0.03)), 245, 250, 255);
      fillRect(toX(0.73), Math.round(H * 0.27), toX(0.99) - toX(0.73), Math.max(2, Math.round(H * 0.035)), 245, 250, 255);

      // Distant reddish-brown mesas on left & right horizon
      for (let x = 0; x < W; x++) {
        const refX = 0.5 + ((x / W) - 0.5) * ((W / H) / (9 / 16));
        let mesaH = 0;
        if (refX < 0.24) mesaH = Math.round((0.24 - refX) * H * 0.22);
        else if (refX > 0.78) mesaH = Math.round((refX - 0.78) * H * 0.24);
        if (mesaH > 0) fillRect(x, horizonY - mesaH, 1, mesaH, 168, 92, 68);
      }

      // Pale distant sand strip & speckled desert ground
      const stripH = Math.max(2, Math.round(H * 0.035));
      fillRect(0, horizonY, W, stripH, 247, 233, 182);
      for (let y = horizonY + stripH; y < H; y++) {
        for (let x = 0; x < W; x++) {
          const h = hash2(x, y);
          if (h < 0.16) setPx(x, y, 206, 162, 92);
          else if (h > 0.88) setPx(x, y, 242, 206, 134);
          else setPx(x, y, 228, 188, 114);
        }
      }

      // Rutted dirt road
      const cx = toX(0.5);
      for (let y = horizonY + 1; y < H; y++) {
        const p = (y - horizonY) / Math.max(1, H - horizonY);
        const halfW = (0.015 + p * 0.18) * (toX(1) - toX(0));
        for (let x = Math.round(cx - halfW); x <= Math.round(cx + halfW); x++) {
          const rel = Math.abs(x - cx) / Math.max(1, halfW);
          if (rel > 0.36 && rel < 0.68) setPx(x, y, 152, 108, 56);
          else setPx(x, y, 186, 138, 76);
        }
      }

      // Multi-shade desert mushroom cloud
      this._drawPixelMushroom(W, H, horizonY, t, toX, setPx, 3, false);

      // Distant utility pole
      const p2x = toX(0.455);
      fillRect(p2x, Math.round(H * 0.57), 1, Math.round(H * 0.11), 112, 70, 28);
      fillRect(p2x - 1, Math.round(H * 0.585), 3, 1, 112, 70, 28);

      // Red & white radio tower
      const twX = toX(0.735);
      for (let y = Math.round(H * 0.54); y < Math.round(H * 0.68); y++) {
        const red = (y % 3) !== 0;
        setPx(twX, y, red ? 228 : 246, red ? 54 : 246, red ? 46 : 246);
      }

      // Shack with roof, blue window, red/white DANGER sign & barrel
      const sx = toX(0.09), sw = Math.max(6, toX(0.35) - sx), sy = Math.round(H * 0.635);
      fillRect(sx, sy, sw, Math.max(2, Math.round(H * 0.025)), 176, 74, 48);
      fillRect(sx + 1, sy + Math.max(2, Math.round(H * 0.025)), sw - 2, Math.max(3, Math.round(H * 0.055)), 238, 226, 198);
      fillRect(sx + 3, sy + Math.max(3, Math.round(H * 0.038)), Math.max(2, Math.round(W * 0.05)), Math.max(2, Math.round(H * 0.024)), 58, 134, 198);

      // Sign & barrel
      fillRect(toX(0.24), Math.round(H * 0.69), Math.max(3, toX(0.33) - toX(0.24)), 1, 224, 46, 38);
      fillRect(toX(0.24), Math.round(H * 0.69) + 1, Math.max(3, toX(0.33) - toX(0.24)), Math.max(2, Math.round(H * 0.025)), 248, 248, 248);

      // Blue truck & desert bushes
      fillRect(toX(0.71), Math.round(H * 0.675), Math.max(5, toX(0.88) - toX(0.71)), Math.max(3, Math.round(H * 0.04)), 42, 162, 196);
      fillRect(toX(0.82), Math.round(H * 0.65), Math.max(4, toX(0.98) - toX(0.82)), Math.max(3, Math.round(H * 0.05)), 48, 146, 62);
      fillRect(toX(0.76), Math.round(H * 0.715), Math.max(4, toX(0.94) - toX(0.76)), Math.max(2, Math.round(H * 0.035)), 62, 166, 72);

      // Foreground cross utility pole
      const px = toX(0.228);
      fillRect(px, Math.round(H * 0.42), Math.max(1, Math.round(W * 0.03)), Math.round(H * 0.34), 118, 72, 28);
      fillRect(px - Math.round(W * 0.08), Math.round(H * 0.45), Math.max(4, Math.round(W * 0.19)), 1, 118, 72, 28);
    }

    _renderV4PixelArt(W, H, horizonY, t, toX, setPx, fillRect, drawLine) {
      // Bayer-dithered multi-stop 16-bit sky gradient!
      const stops = [
        [34, 128, 232],
        [56, 156, 248],
        [92, 184, 254],
        [146, 214, 255]
      ];
      for (let y = 0; y < horizonY; y++) {
        const fy = (y / horizonY) * (stops.length - 1);
        const idx = Math.min(stops.length - 2, Math.floor(fy));
        const frac = fy - idx;
        const c0 = stops[idx], c1 = stops[idx + 1];
        for (let x = 0; x < W; x++) {
          const pick = frac > bayerThreshold(x, y) ? c1 : c0;
          setPx(x, y, pick[0], pick[1], pick[2]);
        }
      }

      // Dithered pixel sun + shaded pixel-art clouds
      const sunX = toX(0.81), sunY = Math.round(H * 0.185), sunR = Math.round(H * 0.042);
      for (let y = sunY - sunR - 3; y <= sunY + sunR + 3; y++) {
        for (let x = sunX - sunR - 3; x <= sunX + sunR + 3; x++) {
          const d = Math.hypot(x - sunX, y - sunY);
          if (d <= sunR) setPx(x, y, 255, 244, 168);
          else if (d <= sunR + 2.6 && bayerThreshold(x, y) > (d - sunR) / 2.6) setPx(x, y, 255, 236, 146);
        }
      }

      const drawCloud = (cx, cy, rx, ry) => {
        for (let y = cy - ry; y <= cy + ry; y++) {
          for (let x = cx - rx; x <= cx + rx; x++) {
            const nx = (x - cx) / rx, ny = (y - cy) / ry;
            const lobe = nx * nx + ny * ny - 0.18 * Math.sin(nx * 5.0);
            if (lobe < 0.95) {
              if (ny > 0.42) setPx(x, y, 214, 232, 248);
              else setPx(x, y, 250, 253, 255);
            }
          }
        }
      };
      drawCloud(toX(0.18), Math.round(H * 0.21), Math.round(H * 0.09), Math.round(H * 0.025));
      drawCloud(toX(0.87), Math.round(H * 0.28), Math.round(H * 0.10), Math.round(H * 0.024));

      //Shaded distant mesas along horizon
      for (let x = 0; x < W; x++) {
        const refX = 0.5 + ((x / W) - 0.5) * ((W / H) / (9 / 16));
        let mh = 0;
        if (refX < 0.28) mh = Math.round((0.28 - refX) * H * 0.21 + Math.sin(refX * 42) * 2);
        else if (refX > 0.72) mh = Math.round((refX - 0.72) * H * 0.22 + Math.cos(refX * 37) * 2);
        for (let dy = 1; dy <= mh; dy++) {
          const shade = dy > mh * 0.6 ? [178, 98, 72] : [142, 74, 56];
          setPx(x, horizonY - dy, shade[0], shade[1], shade[2]);
        }
      }

      // Dithered desert sand floor + horizon dust ridge
      fillRect(0, horizonY, W, 3, 248, 236, 192);
      for (let y = horizonY + 3; y < H; y++) {
        const depth = (y - horizonY) / (H - horizonY);
        for (let x = 0; x < W; x++) {
          const n = hash2(x, y);
          const dth = bayerThreshold(x, y);
          if (n < 0.09) setPx(x, y, 184, 140, 78);
          else if (depth + (dth - 0.5) * 0.25 > 0.55) setPx(x, y, 218, 174, 102);
          else setPx(x, y, 232, 192, 120);
        }
      }

      // Detailed perspective dirt road with dual wheel ruts
      const cx = toX(0.5);
      for (let y = horizonY + 2; y < H; y++) {
        const p = (y - horizonY) / (H - horizonY);
        const halfW = (0.012 + p * 0.21) * (toX(1) - toX(0));
        for (let x = Math.round(cx - halfW); x <= Math.round(cx + halfW); x++) {
          const rel = Math.abs(x - cx) / Math.max(1, halfW);
          const n = bayerThreshold(x, y);
          if (rel > 0.34 && rel < 0.70) {
            setPx(x, y, n > 0.45 ? 142 : 128, n > 0.45 ? 98 : 86, n > 0.45 ? 50 : 42);
          } else if (rel > 0.88) {
            setPx(x, y, 198, 154, 88);
          } else {
            setPx(x, y, n > 0.5 ? 176 : 164, n > 0.5 ? 128 : 118, n > 0.5 ? 68 : 60);
          }
        }
      }

      // Dithered 16-bit Billowing Mushroom Cloud!
      this._drawPixelMushroom(W, H, horizonY, t, toX, setPx, 4, true);

      // Distant utility poles
      const p2x = toX(0.452), p3x = toX(0.482);
      fillRect(p3x, Math.round(H * 0.595), 1, Math.round(H * 0.06), 96, 62, 28);
      fillRect(p2x, Math.round(H * 0.555), 2, Math.round(H * 0.125), 108, 68, 30);
      fillRect(p2x - 3, Math.round(H * 0.57), 8, 1, 108, 68, 30);

      // Detailed red-and-white lattice radio tower
      const twX = toX(0.735);
      for (let y = Math.round(H * 0.525); y < Math.round(H * 0.675); y++) {
        const red = Math.floor((y - H * 0.525) / 3) % 2 === 0;
        const c = red ? [224, 48, 38] : [248, 248, 248];
        setPx(twX - 1, y, c[0], c[1], c[2]);
        setPx(twX + 1, y, c[0], c[1], c[2]);
        if (y % 2 === 0) setPx(twX, y, c[0], c[1], c[2]);
      }

      // Detailed Shack with shingled roof, windows, red barrels & pixel warning sign
      const sx = toX(0.08), sw = Math.max(14, toX(0.34) - sx), sy = Math.round(H * 0.635);
      const roofH = Math.round(H * 0.032), wallH = Math.round(H * 0.055);
      for (let ry = 0; ry < roofH; ry++) {
        const inset = Math.round((roofH - ry) * 0.6);
        for (let rx = inset; rx < sw - inset; rx++) {
          const dark = ((rx + ry) % 3 === 0);
          setPx(sx + rx, sy + ry, dark ? 144 : 178, dark ? 56 : 74, dark ? 36 : 48);
        }
      }
      fillRect(sx + 2, sy + roofH, sw - 4, wallH, 236, 222, 194);
      fillRect(sx + 2, sy + roofH, sw - 4, 1, 178, 158, 128);
      // Window + door
      fillRect(sx + 5, sy + roofH + 3, 5, 4, 52, 124, 184);
      fillRect(sx + sw - 9, sy + roofH + 3, 4, wallH - 3, 118, 76, 42);
      // Red barrel
      fillRect(sx + sw, sy + roofH + 4, 4, 6, 212, 48, 38);

      // Pixel warning sign (black border, red top, white board with skull/dots)
      const sgX = toX(0.225), sgY = Math.round(H * 0.692), sgW = 10, sgH = 7;
      fillRect(sgX + 2, sgY + sgH, 1, 5, 92, 58, 26);
      fillRect(sgX + sgW - 3, sgY + sgH, 1, 5, 92, 58, 26);
      fillRect(sgX, sgY, sgW, sgH, 20, 20, 22);
      fillRect(sgX + 1, sgY + 1, sgW - 2, 2, 224, 46, 38);
      fillRect(sgX + 1, sgY + 3, sgW - 2, sgH - 4, 248, 248, 248);
      setPx(sgX + 3, sgY + 4, 24, 24, 24);
      setPx(sgX + 6, sgY + 4, 24, 24, 24);

      // Pickup truck + wooden fence + desert trees on right
      const trX = toX(0.71), trY = Math.round(H * 0.68);
      fillRect(trX + 3, trY - 3, 8, 3, 74, 186, 216);
      fillRect(trX + 4, trY - 2, 6, 2, 196, 236, 252);
      fillRect(trX, trY, 15, 4, 44, 158, 192);
      fillRect(trX + 2, trY + 4, 3, 2, 34, 36, 38);
      fillRect(trX + 10, trY + 4, 3, 2, 34, 36, 38);

      // Wooden fence posts along right road edge
      for (let i = 0; i < 4; i++) {
        const fx = toX(0.62 + i * 0.045);
        const fy = Math.round(H * (0.68 + i * 0.018));
        fillRect(fx, fy, 2, 6, 114, 74, 34);
      }
      // Desert bushes & trees
      drawCloud(toX(0.91), Math.round(H * 0.665), 7, 3);
      for (let by = -3; by <= 3; by++) {
        for (let bx = -8; bx <= 8; bx++) {
          if (bx * bx / 64 + by * by / 9 <= 1) {
            setPx(toX(0.91) + bx, Math.round(H * 0.665) + by, by > 0 ? 38 : 58, by > 0 ? 124 : 158, 52);
            setPx(toX(0.83) + bx, Math.round(H * 0.735) + by, by > 0 ? 44 : 68, by > 0 ? 132 : 168, 56);
          }
        }
      }
      fillRect(toX(0.91), Math.round(H * 0.68), 2, 5, 108, 70, 34);

      // Foreground Utility Pole + Transformer + Sagging Pixel Power Lines!
      const px = toX(0.222), pyTop = Math.round(H * 0.425);
      fillRect(px, pyTop, 3, Math.round(H * 0.35), 112, 68, 30);
      fillRect(px + 2, pyTop, 1, Math.round(H * 0.35), 82, 48, 20);
      fillRect(px - 8, pyTop + 5, 19, 2, 118, 74, 34);
      fillRect(px - 3, pyTop + 10, 2, 5, 148, 154, 162);

      // Sagging catenary cables from upper-left frame -> foreground pole -> distant pole
      const drawCable = (xA, yA, xB, yB, sag) => {
        const steps = Math.max(12, Math.abs(xB - xA) + Math.abs(yB - yA));
        let prevX = xA, prevY = yA;
        for (let i = 1; i <= steps; i++) {
          const u = i / steps;
          const cx0 = xA + (xB - xA) * u;
          const cy0 = yA + (yB - yA) * u + Math.sin(u * Math.PI) * sag;
          drawLine(prevX, prevY, cx0, cy0, 48, 46, 50);
          prevX = cx0; prevY = cy0;
        }
      };
      drawCable(toX(0.0), Math.round(H * 0.14), px - 7, pyTop + 5, 4.5);
      drawCable(toX(0.04), Math.round(H * 0.10), px + 9, pyTop + 5, 5.0);
      drawCable(px - 7, pyTop + 5, p2x - 2, Math.round(H * 0.57), 3.2);
      drawCable(px + 9, pyTop + 5, p2x + 3, Math.round(H * 0.57), 3.2);
    }

    _drawPixelMushroom(W, H, horizonY, t, toX, setPx, style, dither) {
      const cx = toX(0.50);
      const rise = Math.pow(Math.min(1.25, t), 0.72);
      const capCY = horizonY - H * (0.07 + rise * 0.21);
      const capRX = H * (0.10 + rise * 0.115);
      const capRY = H * (0.075 + rise * 0.082);
      const stemTop = capCY + capRY * 0.45;
      const stemW = H * (0.038 + rise * 0.032);

      // Base dust skirt (V3, V4)
      if (style >= 3) {
        const skirtW = capRX * (0.9 + rise * 0.45);
        const skirtH = H * 0.035;
        for (let y = Math.round(horizonY - skirtH); y <= horizonY + 1; y++) {
          for (let x = Math.round(cx - skirtW); x <= Math.round(cx + skirtW); x++) {
            const nx = (x - cx) / skirtW;
            const ny = (horizonY - y) / skirtH;
            const wave = 0.7 + 0.3 * Math.cos(nx * 9.0);
            if (Math.abs(nx) < 1.0 && ny <= wave) {
              const br = dither && bayerThreshold(x, y) > ny ? [246, 226, 178] : [224, 194, 142];
              setPx(x, y, br[0], br[1], br[2]);
            }
          }
        }
      }

      // Stem column
      for (let y = Math.round(stemTop); y <= horizonY; y++) {
        const v = (y - stemTop) / Math.max(1, horizonY - stemTop);
        const curW = stemW * (0.85 + 0.45 * Math.pow(v, 1.6));
        for (let x = Math.round(cx - curW); x <= Math.round(cx + curW); x++) {
          const u = (x - cx) / Math.max(1, curW);
          if (style === 1) {
            setPx(x, y, u > 0.25 ? 118 : 136, u > 0.25 ? 120 : 138, u > 0.25 ? 122 : 140);
          } else if (style === 2) {
            const core = Math.abs(u) < 0.3 && v > 0.55;
            setPx(x, y, core ? 255 : 214, core ? 226 : 154, core ? 96 : 88);
          } else {
            const shade = (1 - Math.abs(u)) * 0.65 + (1 - v) * 0.35;
            const dth = dither ? (bayerThreshold(x, y) - 0.5) * 0.28 : 0;
            const s = shade + dth;
            if (s > 0.72) setPx(x, y, 238, 196, 136);
            else if (s > 0.42) setPx(x, y, 206, 154, 98);
            else setPx(x, y, 168, 116, 70);
          }
        }
      }

      // Billowing Mushroom Cap
      const yMin = Math.max(0, Math.round(capCY - capRY * 1.25));
      const yMax = Math.min(H - 1, Math.round(capCY + capRY * 1.15));
      const xMin = Math.max(0, Math.round(cx - capRX * 1.25));
      const xMax = Math.min(W - 1, Math.round(cx + capRX * 1.25));

      for (let y = yMin; y <= yMax; y++) {
        for (let x = xMin; x <= xMax; x++) {
          const nx = (x - cx) / capRX;
          const ny = (y - capCY) / capRY;
          const angle = Math.atan2(ny, nx);
          const bumps = style === 1 ? 0.08 * Math.sin(angle * 4)
            : (0.12 * Math.sin(angle * 5 + t * 2.2) + 0.07 * Math.cos(angle * 9 - t * 3.0));
          // Mushroom cap silhouette (wider top, tucked under-rim)
          const widthMod = ny > 0.25 ? (1.0 - (ny - 0.25) * 0.45) : 1.05;
          const dist = Math.hypot(nx / widthMod, ny) - bumps;

          if (dist <= 1.0) {
            if (style === 1) {
              if (ny < -0.25) setPx(x, y, 146, 148, 150);
              else if (ny < 0.25) setPx(x, y, 124, 126, 128);
              else setPx(x, y, 86, 88, 90);
            } else if (style === 2) {
              if (ny < -0.05 - nx * 0.15) setPx(x, y, 255, 228, 68);
              else setPx(x, y, 255, 124, 22);
            } else {
              // Rich multi-lobed lit fireball shading (lit from top-left / hot inner core)
              const cell = 0.16 * Math.sin(nx * 7.5 + t * 1.5) * Math.cos(ny * 7.5 - t * 2.0);
              const heat = (0.55 - ny * 0.52 - nx * 0.14) + cell - dist * 0.22;
              const dth = dither ? (bayerThreshold(x, y) - 0.5) * 0.22 : 0;
              const hVal = heat + dth;

              if (dither && dist > 0.91) {
                // Crisp pixel-art dark outline on mushroom rim in V4!
                setPx(x, y, 92, 44, 22);
              } else if (hVal > 0.78) {
                setPx(x, y, 255, 248, 156);
              } else if (hVal > 0.54) {
                setPx(x, y, 255, 214, 58);
              } else if (hVal > 0.30) {
                setPx(x, y, 255, 152, 28);
              } else if (hVal > 0.08) {
                setPx(x, y, 234, 96, 24);
              } else {
                setPx(x, y, 168, 66, 28);
              }
            }
          }
        }
      }
    }
  }

  window.NBPixel2D = new Pixel2DRenderer();
})();
