import { deflateSync } from "node:zlib";

export type ChartPoint = {
  date: string;
  count: number;
  amount?: number;
};

export type ChartRenderOptions = {
  title: string;
  subtitle: string;
  points: ChartPoint[];
  valueKey: "count" | "amount";
  valueSuffix?: string;
  valueDivisor?: number;
};

type Color = [number, number, number, number?];

const width = 1200;
const height = 720;

const font: Record<string, string[]> = {
  "0": ["111", "101", "101", "101", "101", "101", "111"],
  "1": ["010", "110", "010", "010", "010", "010", "111"],
  "2": ["111", "001", "001", "111", "100", "100", "111"],
  "3": ["111", "001", "001", "111", "001", "001", "111"],
  "4": ["101", "101", "101", "111", "001", "001", "001"],
  "5": ["111", "100", "100", "111", "001", "001", "111"],
  "6": ["111", "100", "100", "111", "101", "101", "111"],
  "7": ["111", "001", "001", "010", "010", "010", "010"],
  "8": ["111", "101", "101", "111", "101", "101", "111"],
  "9": ["111", "101", "101", "111", "001", "001", "111"],
  A: ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
  B: ["11110", "10001", "10001", "11110", "10001", "10001", "11110"],
  C: ["01111", "10000", "10000", "10000", "10000", "10000", "01111"],
  D: ["11110", "10001", "10001", "10001", "10001", "10001", "11110"],
  E: ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
  F: ["11111", "10000", "10000", "11110", "10000", "10000", "10000"],
  G: ["01111", "10000", "10000", "10011", "10001", "10001", "01111"],
  H: ["10001", "10001", "10001", "11111", "10001", "10001", "10001"],
  I: ["111", "010", "010", "010", "010", "010", "111"],
  J: ["00111", "00010", "00010", "00010", "10010", "10010", "01100"],
  K: ["10001", "10010", "10100", "11000", "10100", "10010", "10001"],
  L: ["10000", "10000", "10000", "10000", "10000", "10000", "11111"],
  M: ["10001", "11011", "10101", "10101", "10001", "10001", "10001"],
  N: ["10001", "11001", "10101", "10011", "10001", "10001", "10001"],
  O: ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
  P: ["11110", "10001", "10001", "11110", "10000", "10000", "10000"],
  Q: ["01110", "10001", "10001", "10001", "10101", "10010", "01101"],
  R: ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
  S: ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
  T: ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
  U: ["10001", "10001", "10001", "10001", "10001", "10001", "01110"],
  V: ["10001", "10001", "10001", "10001", "10001", "01010", "00100"],
  W: ["10001", "10001", "10001", "10101", "10101", "11011", "10001"],
  X: ["10001", "10001", "01010", "00100", "01010", "10001", "10001"],
  Y: ["10001", "10001", "01010", "00100", "00100", "00100", "00100"],
  Z: ["11111", "00001", "00010", "00100", "01000", "10000", "11111"],
  "-": ["000", "000", "000", "111", "000", "000", "000"],
  ".": ["0", "0", "0", "0", "0", "0", "1"],
  ":": ["0", "1", "0", "0", "0", "1", "0"],
  "/": ["001", "001", "010", "010", "100", "100", "100"],
  " ": ["0", "0", "0", "0", "0", "0", "0"]
};

function blendPixel(pixels: Buffer, x: number, y: number, color: Color) {
  if (x < 0 || x >= width || y < 0 || y >= height) return;
  const index = (y * width + x) * 4;
  const alpha = (color[3] ?? 255) / 255;
  pixels[index] = Math.round((color[0] * alpha) + (pixels[index] * (1 - alpha)));
  pixels[index + 1] = Math.round((color[1] * alpha) + (pixels[index + 1] * (1 - alpha)));
  pixels[index + 2] = Math.round((color[2] * alpha) + (pixels[index + 2] * (1 - alpha)));
  pixels[index + 3] = 255;
}

function fillRect(pixels: Buffer, x: number, y: number, w: number, h: number, color: Color) {
  const startX = Math.max(0, Math.floor(x));
  const endX = Math.min(width, Math.ceil(x + w));
  const startY = Math.max(0, Math.floor(y));
  const endY = Math.min(height, Math.ceil(y + h));
  for (let yy = startY; yy < endY; yy += 1) {
    for (let xx = startX; xx < endX; xx += 1) {
      blendPixel(pixels, xx, yy, color);
    }
  }
}

function drawText(pixels: Buffer, text: string, x: number, y: number, scale: number, color: Color) {
  let cursor = x;
  for (const char of text.toUpperCase()) {
    const glyph = font[char] || font[" "];
    const glyphWidth = Math.max(...glyph.map((row) => row.length));
    glyph.forEach((row, rowIndex) => {
      for (let col = 0; col < row.length; col += 1) {
        if (row[col] === "1") {
          fillRect(pixels, cursor + col * scale, y + rowIndex * scale, scale, scale, color);
        }
      }
    });
    cursor += (glyphWidth + 1) * scale;
  }
}

function drawBackground(pixels: Buffer) {
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = (y * width + x) * 4;
      const nx = x / width;
      const ny = y / height;
      pixels[index] = Math.round(6 + nx * 10 + ny * 4);
      pixels[index + 1] = Math.round(16 + nx * 10 + ny * 5);
      pixels[index + 2] = Math.round(25 + nx * 30 + ny * 10);
      pixels[index + 3] = 255;
    }
  }
  fillRect(pixels, 0, 0, width, height, [34, 211, 238, 18]);
  fillRect(pixels, 720, 0, 480, height, [139, 92, 246, 18]);
  fillRect(pixels, 0, 530, width, 190, [244, 63, 94, 12]);
}

function formatValue(value: number, options: ChartRenderOptions) {
  const divisor = options.valueDivisor || 1;
  const normalized = value / divisor;
  const fixed = Math.abs(normalized) >= 100 || Number.isInteger(normalized)
    ? String(Math.round(normalized))
    : normalized.toFixed(2);
  return `${fixed}${options.valueSuffix || ""}`;
}

function crc32(buffer: Buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer) {
  const typeBuffer = Buffer.from(type, "ascii");
  const lengthBuffer = Buffer.alloc(4);
  lengthBuffer.writeUInt32BE(data.length, 0);
  const crcBuffer = Buffer.alloc(4);
  crcBuffer.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])), 0);
  return Buffer.concat([lengthBuffer, typeBuffer, data, crcBuffer]);
}

function encodePng(pixels: Buffer) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const rawOffset = y * (width * 4 + 1);
    raw[rawOffset] = 0;
    pixels.copy(raw, rawOffset + 1, y * width * 4, (y + 1) * width * 4);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", deflateSync(raw)),
    pngChunk("IEND", Buffer.alloc(0))
  ]);
}

export function renderDashboardChartPng(options: ChartRenderOptions) {
  const pixels = Buffer.alloc(width * height * 4);
  drawBackground(pixels);

  fillRect(pixels, 56, 52, width - 112, height - 104, [255, 255, 255, 13]);
  fillRect(pixels, 56, 52, width - 112, 2, [255, 255, 255, 52]);
  fillRect(pixels, 56, height - 54, width - 112, 2, [255, 255, 255, 28]);

  drawText(pixels, "SEEFACTORY ADMIN", 86, 86, 4, [34, 211, 238]);
  drawText(pixels, options.title, 86, 140, 6, [244, 251, 255]);
  drawText(pixels, options.subtitle, 88, 202, 3, [188, 209, 222, 210]);

  const points = options.points.slice(-30);
  const max = Math.max(1, ...points.map((point) => Number(point[options.valueKey] || 0)));
  const chartX = 90;
  const chartY = 260;
  const labelWidth = 150;
  const valueWidth = 150;
  const barX = chartX + labelWidth + 30;
  const barMaxWidth = width - barX - valueWidth - 100;
  const rowHeight = Math.min(38, Math.max(24, Math.floor(340 / Math.max(1, points.length))));

  if (!points.length) {
    drawText(pixels, "NO DATA", chartX, chartY + 120, 6, [188, 209, 222]);
  }

  points.forEach((point, index) => {
    const y = chartY + index * rowHeight;
    const value = Number(point[options.valueKey] || 0);
    const barWidth = Math.max(4, Math.round((value / max) * barMaxWidth));
    const date = point.date.slice(5);
    const valueLabel = formatValue(value, options);

    drawText(pixels, date, chartX, y + 5, 2, [188, 209, 222, 220]);
    fillRect(pixels, barX, y + 6, barMaxWidth, Math.max(10, rowHeight - 14), [255, 255, 255, 20]);
    fillRect(pixels, barX, y + 6, barWidth, Math.max(10, rowHeight - 14), [34, 211, 238, 220]);
    fillRect(pixels, barX + Math.max(0, barWidth - 8), y + 6, 8, Math.max(10, rowHeight - 14), [139, 92, 246, 230]);
    drawText(pixels, valueLabel, barX + barMaxWidth + 24, y + 5, 2, [244, 251, 255]);
  });

  const generatedAt = new Date().toISOString().slice(0, 19).replace("T", " ");
  drawText(pixels, `GENERATED ${generatedAt} UTC`, 86, 646, 3, [188, 209, 222, 180]);

  return encodePng(pixels);
}
