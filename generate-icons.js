const fs = require('fs');
const zlib = require('zlib');
const path = require('path');

function createPNG(size) {
  // Simple PNG generation with pure Node.js (RGBA)
  const width = size;
  const height = size;

  const rawData = Buffer.alloc(height * (1 + width * 4));
  let pos = 0;

  for (let y = 0; y < height; y++) {
    rawData[pos++] = 0; // Filter type: None
    for (let x = 0; x < width; x++) {
      // Draw a rounded gradient box with a checkmark
      const cx = width / 2;
      const cy = height / 2;
      const distFromCenter = Math.sqrt((x - cx) ** 2 + (y - cy) ** 2);
      const radius = size * 0.44;

      if (distFromCenter <= radius) {
        // Gradient from indigo (#4F46E5) to violet (#7C3AED)
        const t = (x + y) / (width + height);
        const r = Math.round(79 + t * (124 - 79));
        const g = Math.round(70 + t * (58 - 70));
        const b = Math.round(229 + t * (237 - 229));

        // Checkmark pattern in white
        const nx = (x - cx) / radius;
        const ny = (y - cy) / radius;

        // Draw checkmark stroke
        let isCheck = false;
        // Segment 1: (-0.4, 0.05) to (-0.05, 0.4)
        // Segment 2: (-0.05, 0.4) to (0.45, -0.3)
        const d1 = distToSegment(nx, ny, -0.4, 0.05, -0.05, 0.4);
        const d2 = distToSegment(nx, ny, -0.05, 0.4, 0.45, -0.3);
        const thickness = 0.12;

        if (d1 < thickness || d2 < thickness) {
          isCheck = true;
        }

        if (isCheck) {
          rawData[pos++] = 255;
          rawData[pos++] = 255;
          rawData[pos++] = 255;
          rawData[pos++] = 255;
        } else {
          rawData[pos++] = r;
          rawData[pos++] = g;
          rawData[pos++] = b;
          rawData[pos++] = 255;
        }
      } else {
        // Transparent outside
        rawData[pos++] = 0;
        rawData[pos++] = 0;
        rawData[pos++] = 0;
        rawData[pos++] = 0;
      }
    }
  }

  function distToSegment(px, py, x1, y1, x2, y2) {
    const l2 = (x2 - x1) ** 2 + (y2 - y1) ** 2;
    if (l2 === 0) return Math.hypot(px - x1, py - y1);
    let t = ((px - x1) * (x2 - x1) + (py - y1) * (y2 - y1)) / l2;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(px - (x1 + t * (x2 - x1)), py - (y1 + t * (y2 - y1)));
  }

  const compressed = zlib.deflateSync(rawData);

  function createChunk(type, data) {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);

    const typeAndData = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = crc32(typeAndData);

    const crcBuf = Buffer.alloc(4);
    crcBuf.writeUInt32BE(crc, 0);

    return Buffer.concat([len, typeAndData, crcBuf]);
  }

  // CRC32 table
  const crcTable = [];
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    crcTable[n] = c;
  }

  function crc32(buf) {
    let crc = 0 ^ (-1);
    for (let i = 0; i < buf.length; i++) {
      crc = (crc >>> 8) ^ crcTable[(crc ^ buf[i]) & 0xff];
    }
    return (crc ^ (-1)) >>> 0;
  }

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  // IHDR chunk
  const ihdrData = Buffer.alloc(13);
  ihdrData.writeUInt32BE(width, 0);
  ihdrData.writeUInt32BE(height, 4);
  ihdrData[8] = 8; // bit depth
  ihdrData[9] = 6; // color type: RGBA
  ihdrData[10] = 0; // compression
  ihdrData[11] = 0; // filter
  ihdrData[12] = 0; // interlace
  const ihdrChunk = createChunk('IHDR', ihdrData);

  // IDAT chunk
  const idatChunk = createChunk('IDAT', compressed);

  // IEND chunk
  const iendChunk = createChunk('IEND', Buffer.alloc(0));

  return Buffer.concat([signature, ihdrChunk, idatChunk, iendChunk]);
}

const iconsDir = path.join(__dirname, 'icons');

[16, 48, 128].forEach(size => {
  const png = createPNG(size);
  console.log(`ICON_${size}:` + png.toString('base64'));
});
