/**
 * Tạo icon PNG cho Chrome Extension — logo bo góc, gradient xanh, chữ f + dấu xuất (kích thước lớn).
 * Chạy: node generate-icons.js
 *
 * Cần: npm install (package canvas). Nếu không có canvas, dùng bản dự phòng (màu phẳng).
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

/** Vẽ mũi tên “xuất” trong hình tròn nhỏ (góc dưới-phải) — chỉ size ≥ 48 */
function drawExportBadge(ctx, size) {
  const pad = size * 0.1;
  const rad = size * 0.12;
  const cx = size - pad - rad * 0.9;
  const cy = size - pad - rad * 0.9;

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, rad, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(255, 255, 255, 0.97)";
  ctx.fill();
  ctx.strokeStyle = "rgba(13, 90, 167, 0.55)";
  ctx.lineWidth = Math.max(1, size * 0.022);
  ctx.stroke();

  // Mũi tên xuống (tam giác) — màu xanh đậm
  ctx.fillStyle = "#0d5aa7";
  const aw = rad * 0.45;
  ctx.beginPath();
  ctx.moveTo(cx - aw * 0.15, cy - aw * 0.35);
  ctx.lineTo(cx + aw * 0.15, cy - aw * 0.35);
  ctx.lineTo(cx, cy + aw * 0.55);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawIconWithCanvas(size) {
  const { createCanvas } = require("canvas");
  const canvas = createCanvas(size, size);
  const ctx = canvas.getContext("2d");

  const r = size * 0.2;
  const g = ctx.createLinearGradient(0, 0, size, size);
  g.addColorStop(0, "#1e9eff");
  g.addColorStop(0.45, "#1877f2");
  g.addColorStop(1, "#0a4a8c");

  ctx.save();
  roundRectPath(ctx, 0, 0, size, size, r);
  ctx.fillStyle = g;
  ctx.fill();

  // Viền sáng nhẹ
  ctx.strokeStyle = "rgba(255, 255, 255, 0.18)";
  ctx.lineWidth = Math.max(1, size * 0.02);
  ctx.stroke();
  ctx.restore();

  // Chữ f — căn giữa, hơi dịch xuống cho cân mắt
  const fontPx = Math.max(8, Math.floor(size * (size <= 24 ? 0.52 : 0.5)));
  ctx.font = `800 ${fontPx}px "Segoe UI", "Helvetica Neue", Arial, sans-serif`;
  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.shadowColor = "rgba(0, 0, 0, 0.22)";
  ctx.shadowBlur = size * 0.04;
  ctx.shadowOffsetY = size * 0.015;
  ctx.fillText("f", size / 2, size / 2 + size * 0.035);
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;

  if (size >= 48) {
    drawExportBadge(ctx, size);
  }

  return canvas.toBuffer("image/png");
}

/* ── Dự phòng: PNG phẳng (không cần canvas) ── */
function createPNG(width, height, bgR, bgG, bgB) {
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
      raw[px] = bgR;
      raw[px + 1] = bgG;
      raw[px + 2] = bgB;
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
  return Buffer.concat([
    sig,
    chunk("IHDR", ihdr),
    chunk("IDAT", compressed),
    chunk("IEND", Buffer.alloc(0)),
  ]);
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
  console.warn("Gói 'canvas' không khả dụng — dùng icon màu phẳng (chạy: npm install).");
}

for (const s of sizes) {
  let png;
  if (useCanvas) {
    try {
      png = drawIconWithCanvas(s);
    } catch (e) {
      console.warn(`Canvas lỗi (${s}px):`, e.message, "— dùng màu phẳng.");
      png = createPNG(s, s, 24, 119, 242);
    }
  } else {
    png = createPNG(s, s, 24, 119, 242);
  }
  const p = path.join(outDir, `icon${s}.png`);
  fs.writeFileSync(p, png);
  console.log(`Created icons/icon${s}.png (${png.length} bytes)`);
}

console.log("Done! Icons created successfully.");
