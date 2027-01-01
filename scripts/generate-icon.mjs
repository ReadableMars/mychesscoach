import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..');
const BUILD_DIR = path.join(PROJECT_ROOT, 'build');
const ICO_PATH = path.join(BUILD_DIR, 'icon.ico');
const PNG_PATH = path.join(BUILD_DIR, 'icon.png');

// ---------------------------------------------------------------------------
// Minimal zero-dependency CRC32 + PNG + Multi-Size Windows ICO encoder
// ---------------------------------------------------------------------------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePng(rgba, width, height) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const rowOff = y * (stride + 1);
    raw[rowOff] = 0; // filter None
    rgba.copy(raw, rowOff + 1, y * stride, (y + 1) * stride);
  }
  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function encodeBmpDibForIco(rgba, size) {
  const header = Buffer.alloc(40);
  const pixelBytes = size * size * 4;
  const andRowStride = Math.ceil(size / 32) * 4;
  const andMaskBytes = andRowStride * size;

  header.writeUInt32LE(40, 0); // biSize
  header.writeInt32LE(size, 4); // biWidth
  header.writeInt32LE(size * 2, 8); // biHeight (XOR + AND)
  header.writeUInt16LE(1, 12); // biPlanes
  header.writeUInt16LE(32, 14); // biBitCount
  header.writeUInt32LE(0, 16); // biCompression = BI_RGB
  header.writeUInt32LE(pixelBytes + andMaskBytes, 20); // biSizeImage

  const xorBuf = Buffer.alloc(pixelBytes);
  const andBuf = Buffer.alloc(andMaskBytes);

  for (let y = 0; y < size; y += 1) {
    const srcY = size - 1 - y; // bottom-up DIB
    for (let x = 0; x < size; x += 1) {
      const si = (srcY * size + x) * 4;
      const di = (y * size + x) * 4;
      const r = rgba[si];
      const g = rgba[si + 1];
      const b = rgba[si + 2];
      const a = rgba[si + 3];
      xorBuf[di] = b;
      xorBuf[di + 1] = g;
      xorBuf[di + 2] = r;
      xorBuf[di + 3] = a;

      if (a < 32) {
        const byteIdx = y * andRowStride + (x >> 3);
        andBuf[byteIdx] |= 0x80 >> (x & 7);
      }
    }
  }

  return Buffer.concat([header, xorBuf, andBuf]);
}

function encodeMultiSizeIco(frames) {
  const count = frames.length;
  const dir = Buffer.alloc(6);
  dir.writeUInt16LE(0, 0); // reserved
  dir.writeUInt16LE(1, 2); // type = 1 (ICO)
  dir.writeUInt16LE(count, 4);

  const entries = Buffer.alloc(16 * count);
  let offset = 6 + 16 * count;

  for (let i = 0; i < count; i += 1) {
    const { size, data } = frames[i];
    const base = i * 16;
    entries[base] = size >= 256 ? 0 : size;
    entries[base + 1] = size >= 256 ? 0 : size;
    entries[base + 2] = 0;
    entries[base + 3] = 0;
    entries.writeUInt16LE(1, base + 4);
    entries.writeUInt16LE(32, base + 6);
    entries.writeUInt32LE(data.length, base + 8);
    entries.writeUInt32LE(offset, base + 12);
    offset += data.length;
  }

  return Buffer.concat([dir, entries, ...frames.map((f) => f.data)]);
}

// ---------------------------------------------------------------------------
// 2D Geometry & Liquid Glass Chess Knight Renderer
// ---------------------------------------------------------------------------
function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function mix(a, b, t) {
  return a + (b - a) * t;
}

function sdRoundedBox(px, py, bx, by, r) {
  const qx = Math.abs(px) - bx + r;
  const qy = Math.abs(py) - by + r;
  const out = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
  const inside = Math.min(Math.max(qx, qy), 0);
  return out + inside - r;
}

function pointToSegmentDist(px, py, ax, ay, bx, by) {
  const vx = bx - ax;
  const vy = by - ay;
  const lenSq = vx * vx + vy * vy || 1e-9;
  const t = clamp01(((px - ax) * vx + (py - ay) * vy) / lenSq);
  return Math.hypot(px - (ax + vx * t), py - (ay + vy * t));
}

function sdPolygon(px, py, pts) {
  let minDist = Infinity;
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i, i += 1) {
    const [xi, yi] = pts[i];
    const [xj, yj] = pts[j];
    const d = pointToSegmentDist(px, py, xi, yi, xj, yj);
    if (d < minDist) minDist = d;
    const intersect =
      yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside ? -minDist : minDist;
}

// Unmistakable classic Staunton Chess Knight head + neck silhouette (normalized 0..1)
const KNIGHT_BODY = [
  [0.27, 0.74],
  [0.31, 0.67],
  [0.39, 0.59],
  [0.44, 0.51],
  [0.41, 0.48],
  [0.34, 0.50],
  [0.26, 0.47],
  [0.22, 0.41],
  [0.25, 0.35],
  [0.32, 0.28],
  [0.38, 0.23],
  [0.41, 0.14], // front pointed ear
  [0.48, 0.20],
  [0.54, 0.15], // crown crest
  [0.62, 0.21],
  [0.69, 0.30], // arched mane upper
  [0.74, 0.42], // arched mane mid
  [0.75, 0.56], // arched mane lower
  [0.72, 0.68],
  [0.73, 0.74],
];

// Wide pedestal base for solid silhouette readability even at 16x16
const KNIGHT_BASE_TOP = [
  [0.25, 0.74],
  [0.75, 0.74],
  [0.77, 0.80],
  [0.23, 0.80],
];

const KNIGHT_BASE_BOTTOM = [
  [0.20, 0.805],
  [0.80, 0.805],
  [0.81, 0.865],
  [0.19, 0.865],
];

function sampleIconPixel(u, v) {
  const cx = u - 0.5;
  const cy = v - 0.5;

  // Rounded-square Liquid Glass emblem
  const boxDist = sdRoundedBox(cx, cy, 0.455, 0.455, 0.125);
  const alphaMask = 1 - smoothstep(-0.004, 0.004, boxDist);
  if (alphaMask <= 0.001) {
    return [0, 0, 0, 0];
  }

  // Deep obsidian-navy base gradient
  const radCenter = Math.hypot(cx * 1.05, (cy + 0.06) * 1.05);
  let r = mix(17, 6, clamp01(radCenter * 1.55));
  let g = mix(27, 10, clamp01(radCenter * 1.55));
  let b = mix(56, 22, clamp01(radCenter * 1.55));

  // Subtle ambient Liquid Glass cyan (top-left) & gold (bottom-right) radial washes
  const cyanWash = Math.exp(-Math.pow(Math.hypot(u - 0.22, v - 0.18) / 0.42, 2));
  const goldWash = Math.exp(-Math.pow(Math.hypot(u - 0.80, v - 0.82) / 0.44, 2));
  r += cyanWash * 18 + goldWash * 62;
  g += cyanWash * 95 + goldWash * 36;
  b += cyanWash * 130 + goldWash * 8;

  // Subtle geometric chessboard micro-reflection inside lower backdrop
  const gx = Math.floor(u * 8);
  const gy = Math.floor(v * 8);
  if (((gx + gy) & 1) === 0 && v > 0.52) {
    const fade = smoothstep(0.52, 0.88, v) * 0.06;
    r = mix(r, 56, fade);
    g = mix(g, 189, fade);
    b = mix(b, 248, fade);
  }

  // Glossy top-left Liquid Glass specular crescent
  const specEllipse = Math.hypot((u - 0.44) * 1.15, (v - 0.04) * 2.15);
  const specMask = (1 - smoothstep(0.32, 0.52, specEllipse)) * smoothstep(0.45, 0.05, v);
  r = mix(r, 225, specMask * 0.2);
  g = mix(g, 244, specMask * 0.24);
  b = mix(b, 255, specMask * 0.28);

  // Outer Liquid Glass cyan-to-gold rim border
  const rimWidth = 0.028;
  const rimMask =
    smoothstep(-rimWidth - 0.004, -rimWidth + 0.004, boxDist) *
    (1 - smoothstep(-0.003, 0.003, boxDist));
  const rimGrad = clamp01(u * 0.55 + v * 0.65 - 0.1);
  const rimR = mix(34, 251, rimGrad);
  const rimG = mix(211, 191, rimGrad);
  const rimB = mix(238, 36, rimGrad);
  r = mix(r, rimR, rimMask * 0.92);
  g = mix(g, rimG, rimMask * 0.92);
  b = mix(b, rimB, rimMask * 0.92);

  // Inner subtle crisp glass specular stroke
  const innerLine =
    smoothstep(-rimWidth - 0.011, -rimWidth - 0.007, boxDist) *
    (1 - smoothstep(-rimWidth - 0.005, -rimWidth - 0.001, boxDist));
  r = mix(r, 255, innerLine * 0.24);
  g = mix(g, 255, innerLine * 0.24);
  b = mix(b, 255, innerLine * 0.24);

  // Compute Knight combined SDF
  const dBody = sdPolygon(u, v, KNIGHT_BODY);
  const dBase1 = sdPolygon(u, v, KNIGHT_BASE_TOP);
  const dBase2 = sdPolygon(u, v, KNIGHT_BASE_BOTTOM);
  const dKnight = Math.min(dBody, dBase1, dBase2);

  // Soft dark drop-shadow behind knight
  const dShadow = Math.min(
    sdPolygon(u - 0.018, v - 0.022, KNIGHT_BODY),
    sdPolygon(u - 0.018, v - 0.022, KNIGHT_BASE_TOP),
    sdPolygon(u - 0.018, v - 0.022, KNIGHT_BASE_BOTTOM),
  );
  if (dShadow < 0.045) {
    const sh = (1 - smoothstep(-0.01, 0.045, dShadow)) * 0.52;
    r *= 1 - sh;
    g *= 1 - sh;
    b *= 1 - sh;
  }

  // Radiant cyan outer aura around the Knight so it pops boldly at every icon size
  if (dKnight > 0 && dKnight < 0.055) {
    const glow = Math.pow(1 - clamp01(dKnight / 0.055), 2.1) * 0.72;
    r = mix(r, 34, glow);
    g = mix(g, 211, glow);
    b = mix(b, 238, glow);
  }

  // Knight Fill: lustrous gold-ivory metallic gradient with crisp cyan rim highlight
  const knightFill = 1 - smoothstep(-0.0035, 0.0035, dKnight);
  if (knightFill > 0.001) {
    const gradT = clamp01((v - 0.14) / 0.72);
    const sideShade = clamp01((u - 0.2) / 0.58);
    // Ivory-champagne top highlight -> vibrant gold middle -> rich amber bottom
    let kr = mix(255, 218, gradT);
    let kg = mix(247, 138, gradT);
    let kb = mix(210, 22, gradT);

    // Sculpted 3D cheek/mane sheen
    const sheen = Math.exp(-Math.pow((u - 0.56) / 0.14, 2)) * (1 - gradT * 0.45);
    kr = mix(kr, 255, sheen * 0.35);
    kg = mix(kg, 250, sheen * 0.35);
    kb = mix(kb, 230, sheen * 0.35);

    // Subtle right-edge rim bounce from cyan glass
    const cyanBounce = smoothstep(0.62, 0.92, sideShade) * smoothstep(-0.04, -0.002, dKnight);
    kr = mix(kr, 125, cyanBounce * 0.55);
    kg = mix(kg, 238, cyanBounce * 0.55);
    kb = mix(kb, 255, cyanBounce * 0.55);

    // Subtle dark groove separating pedestal layers
    if (Math.abs(v - 0.742) < 0.007 || Math.abs(v - 0.802) < 0.007) {
      kr *= 0.58;
      kg *= 0.56;
      kb *= 0.55;
    }

    // Glowing cyan eye accent + dark pupil ring
    const eyeDist = Math.hypot(u - 0.395, v - 0.335);
    if (eyeDist < 0.032) {
      const ring = 1 - smoothstep(0.022, 0.032, eyeDist);
      kr = mix(kr, 10, ring * 0.9);
      kg = mix(kg, 20, ring * 0.9);
      kb = mix(kb, 42, ring * 0.9);
      const pupil = 1 - smoothstep(0.011, 0.019, eyeDist);
      kr = mix(kr, 56, pupil);
      kg = mix(kg, 232, pupil);
      kb = mix(kb, 255, pupil);
    }

    // Crisp outer rim stroke on the knight
    const edgeHi = smoothstep(-0.014, -0.002, dKnight);
    kr = mix(kr, 255, edgeHi * 0.35);
    kg = mix(kg, 252, edgeHi * 0.35);
    kb = mix(kb, 235, edgeHi * 0.35);

    r = mix(r, kr, knightFill);
    g = mix(g, kg, knightFill);
    b = mix(b, kb, knightFill);
  }

  return [
    Math.round(clamp01(r / 255) * 255),
    Math.round(clamp01(g / 255) * 255),
    Math.round(clamp01(b / 255) * 255),
    Math.round(clamp01(alphaMask) * 255),
  ];
}

function renderIconRgba(size) {
  const buf = Buffer.alloc(size * size * 4);
  const ss = size <= 64 ? 4 : 2; // 4x supersampling for small sizes, 2x for 256
  const invTotal = 1 / (ss * ss);

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let sr = 0;
      let sg = 0;
      let sb = 0;
      let sa = 0;
      for (let sy = 0; sy < ss; sy += 1) {
        for (let sx = 0; sx < ss; sx += 1) {
          const u = (x + (sx + 0.5) / ss) / size;
          const v = (y + (sy + 0.5) / ss) / size;
          const [pr, pg, pb, pa] = sampleIconPixel(u, v);
          sr += pr * pa;
          sg += pg * pa;
          sb += pb * pa;
          sa += pa;
        }
      }
      const off = (y * size + x) * 4;
      const avgA = sa * invTotal;
      if (sa > 0) {
        buf[off] = Math.round(sr / sa);
        buf[off + 1] = Math.round(sg / sa);
        buf[off + 2] = Math.round(sb / sa);
        buf[off + 3] = Math.round(avgA);
      } else {
        buf[off] = 0;
        buf[off + 1] = 0;
        buf[off + 2] = 0;
        buf[off + 3] = 0;
      }
    }
  }
  return buf;
}

function main() {
  fs.mkdirSync(BUILD_DIR, { recursive: true });

  const rgba256 = renderIconRgba(256);
  const png256 = encodePng(rgba256, 256, 256);
  fs.writeFileSync(PNG_PATH, png256);

  const icoSizes = [16, 32, 48, 64, 256];
  const frames = icoSizes.map((size) => {
    if (size === 256) {
      return { size: 256, data: png256 };
    }
    const rgba = renderIconRgba(size);
    return { size, data: encodeBmpDibForIco(rgba, size) };
  });

  const icoBuf = encodeMultiSizeIco(frames);
  fs.writeFileSync(ICO_PATH, icoBuf);

  const headerHex = Array.from(icoBuf.subarray(0, 4))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join(' ');
  console.log(`[icon] Wrote ${PNG_PATH} (${png256.length} bytes)`);
  console.log(`[icon] Wrote ${ICO_PATH} (${icoBuf.length} bytes, header: ${headerHex})`);
}

main();
