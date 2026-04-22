/**
 * Tạo icon PNG cho Threads UID — gradient tím/ink + ký hiệu @ (khác Facebook xanh + f).
 * Chạy: node generate-icons.js
 */
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

function roundRectPath(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/** Viền sáng góc (hint “sợi thread”) */
function drawCornerAccent(ctx, size) {
  if (size < 48) return;
  const t = size * 0.03;
  ctx.save();
  ctx.strokeStyle = "rgba(196, 181, 253, 0.45)";
  ctx.lineWidth = Math.max(1, t);
  ctx.beginPath();
  ctx.moveTo(size * 0.08, size * 0.28);
  ctx.bezierCurveTo(
    size * 0.02,
    size * 0.5,
    size * 0.06,
    size * 0.72,
    size * 0.22,
    size * 0.88
  );
  ctx.stroke();
  ctx.restore();
}

function drawIconWithCanvas(size) {
  const { createCanvas } = require("canvas");
  const canvas = createCanvas(size, size);
  const ctx = canvas.getContext("2d");
  const r = size * 0.2;

  const g = ctx.createLinearGradient(0, 0, size, size);
  g.addColorStop(0, "#1e0b3d");
  g.addColorStop(0.4, "#4c1d95");
  g.addColorStop(0.75, "#5b21b6");
  g.addColorStop(1, "#0a0614");

  ctx.save();
  roundRectPath(ctx, 0, 0, size, size, r);
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = "rgba(196, 181, 253, 0.25)";
  ctx.lineWidth = Math.max(1, size * 0.018);
  ctx.stroke();
  ctx.restore();

  drawCornerAccent(ctx, size);

  const fontPx = Math.max(9, Math.floor(size * (size <= 24 ? 0.4 : 0.42)));
  ctx.font = `800 ${fontPx}px "Segoe UI", "Helvetica Neue", Arial, sans-serif`;
  ctx.fillStyle = "#faf5ff";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.shadowColor = "rgba(0, 0, 0, 0.4)";
  ctx.shadowBlur = size * 0.04;
  ctx.shadowOffsetY = size * 0.012;
  ctx.fillText("@", size / 2, size / 2 + size * 0.02);
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;

  if (size >= 48) {
    const pr = size * 0.11;
    const cx = size - pr - size * 0.08;
    const cy = size * 0.2 + pr * 0.2;
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, pr, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(15, 8, 25, 0.92)";
    ctx.fill();
    ctx.strokeStyle = "rgba(167, 139, 250, 0.65)";
    ctx.lineWidth = Math.max(1, size * 0.018);
    ctx.stroke();
    const tf = Math.max(5, Math.floor(size * 0.13));
    ctx.font = `700 ${tf}px "Segoe UI", system-ui, sans-serif`;
    ctx.fillStyle = "#e9d5ff";
    ctx.textBaseline = "middle";
    ctx.fillText("ID", cx, cy + size * 0.004);
    ctx.restore();
  }

  return canvas.toBuffer("image/png");
}

function createPNG(width, height, r, g, b) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const rowSize = 1 + width * 3;
  const raw = Buffer.alloc(height * rowSize);
  for (let y = 0; y < height; y++) {
    const base = y * rowSize;
    raw[base] = 0;
    for (let x = 0; x < width; x++) {
      const px = base + 1 + x * 3;
      raw[px] = r;
      raw[px + 1] = g;
      raw[px + 2] = b;
    }
  }
  const compressed = zlib.deflateSync(raw);
  function chunk(type, data) {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const typeB = Buffer.from(type, "ascii");
    const body = Buffer.concat([typeB, data]);
    const c = crc32(body);
    const crcB = Buffer.alloc(4);
    crcB.writeInt32BE(c);
    return Buffer.concat([len, body, crcB]);
  }
  return Buffer.concat([sig, chunk("IHDR", ihdr), chunk("IDAT", compressed), chunk("IEND", Buffer.alloc(0))]);
}

const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[i] = c;
  }
  return t;
})();

function crc32(buf) {
  let c = -1;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return c ^ -1;
}

const sizes = [16, 32, 48, 128];
const outDir = path.join(__dirname, "icons");

let useCanvas = true;
try {
  require("canvas");
} catch {
  useCanvas = false;
  console.warn("Gói 'canvas' chưa có — dùng màu phẳng tím. Chạy: npm install (thư mục này).");
}

for (const s of sizes) {
  let png;
  if (useCanvas) {
    try {
      png = drawIconWithCanvas(s);
    } catch (e) {
      console.warn(`Canvas lỗi (${s}px):`, e.message, "— màu phẳng.");
      png = createPNG(s, s, 91, 33, 182);
    }
  } else {
    png = createPNG(s, s, 91, 33, 182);
  }
  const p = path.join(outDir, `icon${s}.png`);
  fs.writeFileSync(p, png);
  console.log(`ok icons/icon${s}.png (${png.length} B)`);
}
console.log("Done.");
