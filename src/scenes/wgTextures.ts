import { CanvasTexture, RepeatWrapping, SRGBColorSpace } from 'three';

function makeCanvas(
  width: number,
  height: number,
): {
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
} {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not acquire 2D canvas context for procedural texture');
  }
  return { canvas, ctx };
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  repeatX = 1,
  repeatY = 1,
): CanvasTexture {
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  if (repeatX !== 1 || repeatY !== 1) {
    texture.wrapS = RepeatWrapping;
    texture.wrapT = RepeatWrapping;
    texture.repeat.set(repeatX, repeatY);
  }
  return texture;
}

function pseudoRandom(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

/** Laminate oak parquet common in German WG apartments (512x512). */
export function createParquetTexture(): CanvasTexture {
  const size = 512;
  const { canvas, ctx } = makeCanvas(size, size);

  ctx.fillStyle = '#a47c52';
  ctx.fillRect(0, 0, size, size);

  const plankRows = 8;
  const plankHeight = size / plankRows;
  const tones = ['#b58b61', '#a67b52', '#be956b', '#9d744b', '#ad8358'];

  for (let row = 0; row < plankRows; row += 1) {
    const y = row * plankHeight;
    const offset = row % 2 === 0 ? 0 : size / 4;
    const cols = 2;
    const plankWidth = size / cols;

    for (let col = -1; col <= cols; col += 1) {
      const x = col * plankWidth + offset;
      const toneIndex = Math.floor(pseudoRandom(row * 17 + col * 31) * tones.length);
      ctx.fillStyle = tones[toneIndex] ?? '#ad8358';
      ctx.fillRect(x, y, plankWidth, plankHeight);

      // Subtle wood grain lines
      for (let g = 0; g < 6; g += 1) {
        const gy = y + ((g + 0.5) / 6) * plankHeight;
        ctx.strokeStyle =
          g % 2 === 0 ? 'rgba(84, 52, 26, 0.12)' : 'rgba(255, 232, 198, 0.10)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(x, gy);
        ctx.bezierCurveTo(
          x + plankWidth * 0.3,
          gy + (pseudoRandom(row * 7 + g) - 0.5) * 4,
          x + plankWidth * 0.7,
          gy + (pseudoRandom(col * 11 + g) - 0.5) * 4,
          x + plankWidth,
          gy,
        );
        ctx.stroke();
      }

      ctx.strokeStyle = 'rgba(72, 46, 24, 0.42)';
      ctx.lineWidth = 2;
      ctx.strokeRect(x, y, plankWidth, plankHeight);
    }
  }

  return finalizeTexture(canvas, 3.2, 2.8);
}

/** Classic German Raufasertapete warm off-white plaster texture (512x512). */
export function createRaufaserWallTexture(): CanvasTexture {
  const size = 512;
  const { canvas, ctx } = makeCanvas(size, size);

  ctx.fillStyle = '#ebe5da';
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 4200; i += 1) {
    const x = pseudoRandom(i * 1.13) * size;
    const y = pseudoRandom(i * 2.71) * size;
    const r = 0.8 + pseudoRandom(i * 3.37) * 1.8;
    const light = i % 2 === 0;
    ctx.fillStyle = light ? 'rgba(255, 255, 255, 0.25)' : 'rgba(155, 142, 124, 0.14)';
    ctx.fillRect(x, y, r, r);
  }

  return finalizeTexture(canvas, 2.5, 1.5);
}

/** Pale German winter daylight sky and distant rooftops seen through the Kipp window. */
export function createWinterOutsideTexture(): CanvasTexture {
  const width = 512;
  const height = 512;
  const { canvas, ctx } = makeCanvas(width, height);

  const sky = ctx.createLinearGradient(0, 0, 0, height);
  sky.addColorStop(0, '#9db9d6');
  sky.addColorStop(0.45, '#cfe0f0');
  sky.addColorStop(0.75, '#e8eef5');
  sky.addColorStop(1, '#d3dce6');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, width, height);

  // Soft winter sun glow
  const glow = ctx.createRadialGradient(340, 120, 10, 340, 120, 170);
  glow.addColorStop(0, 'rgba(255, 252, 240, 0.85)');
  glow.addColorStop(1, 'rgba(255, 252, 240, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);

  // Soft overcast bands
  ctx.fillStyle = 'rgba(255, 255, 255, 0.32)';
  ctx.fillRect(20, 68, 220, 26);
  ctx.fillRect(250, 140, 210, 22);
  ctx.fillRect(70, 200, 180, 18);

  // Distant German apartment block silhouettes
  const buildings = [
    { x: 0, w: 120, h: 170, c: '#8b95a3' },
    { x: 112, w: 108, h: 145, c: '#7d8898' },
    { x: 215, w: 135, h: 190, c: '#949fae' },
    { x: 342, w: 170, h: 158, c: '#838e9c' },
  ];
  for (const b of buildings) {
    const topY = height - b.h;
    ctx.fillStyle = b.c;
    ctx.fillRect(b.x, topY, b.w, b.h);

    // Pitched roof hint
    ctx.fillStyle = '#5c6675';
    ctx.beginPath();
    ctx.moveTo(b.x - 4, topY);
    ctx.lineTo(b.x + b.w / 2, topY - 26);
    ctx.lineTo(b.x + b.w + 4, topY);
    ctx.closePath();
    ctx.fill();

    // Small muted apartment windows
    ctx.fillStyle = '#bfd0e2';
    for (let wy = topY + 22; wy < height - 28; wy += 34) {
      for (let wx = b.x + 14; wx < b.x + b.w - 18; wx += 28) {
        ctx.fillRect(wx, wy, 14, 20);
      }
    }
  }

  return finalizeTexture(canvas);
}

/** Framed minimal German tech poster on the North wall. */
export function createPosterTexture(): CanvasTexture {
  const width = 256;
  const height = 384;
  const { canvas, ctx } = makeCanvas(width, height);

  ctx.fillStyle = '#182433';
  ctx.fillRect(0, 0, width, height);

  // Subtle geometric accent bands
  ctx.fillStyle = '#2563eb';
  ctx.fillRect(24, 34, 208, 12);
  ctx.fillStyle = '#e2a732';
  ctx.fillRect(24, 52, 136, 8);
  ctx.fillStyle = '#e11d48';
  ctx.fillRect(24, 66, 88, 6);

  // Minimal schematic circuit motif
  ctx.strokeStyle = 'rgba(148, 197, 255, 0.55)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(48, 130);
  ctx.lineTo(128, 130);
  ctx.lineTo(128, 210);
  ctx.lineTo(208, 210);
  ctx.moveTo(64, 240);
  ctx.lineTo(188, 240);
  ctx.moveTo(128, 130);
  ctx.lineTo(188, 130);
  ctx.stroke();

  ctx.fillStyle = '#38bdf8';
  const nodes: readonly (readonly [number, number])[] = [
    [48, 130],
    [128, 130],
    [188, 130],
    [128, 210],
    [208, 210],
    [64, 240],
    [188, 240],
  ];
  for (const [nx, ny] of nodes) {
    ctx.beginPath();
    ctx.arc(nx, ny, 6, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 28px sans-serif';
  ctx.fillText('IT · DE', 28, 304);

  ctx.fillStyle = '#94a3b8';
  ctx.font = '16px sans-serif';
  ctx.fillText('AUSBILDUNG', 28, 332);
  ctx.fillText('FACHINFORMATIKER', 28, 354);

  return finalizeTexture(canvas);
}

/** Anti-static ESD repair mat grid on the PC workbench slot. */
export function createEsdMatTexture(): CanvasTexture {
  const width = 512;
  const height = 384;
  const { canvas, ctx } = makeCanvas(width, height);

  ctx.fillStyle = '#1f536e';
  ctx.fillRect(0, 0, width, height);

  ctx.strokeStyle = 'rgba(186, 230, 253, 0.25)';
  ctx.lineWidth = 2;
  const step = 32;
  for (let x = step; x < width; x += step) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.stroke();
  }
  for (let y = step; y < height; y += step) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }

  // Border & corner brackets signaling PC placement slot
  ctx.strokeStyle = 'rgba(125, 211, 252, 0.72)';
  ctx.lineWidth = 6;
  ctx.strokeRect(18, 18, width - 36, height - 36);

  ctx.fillStyle = 'rgba(224, 242, 254, 0.8)';
  ctx.font = 'bold 22px monospace';
  ctx.fillText('ESD MAT · PC SLOT', 34, height - 34);

  return finalizeTexture(canvas);
}

/** Laptop screen texture displaying a dark crisp Ausbildung/system dashboard. */
export function createLaptopScreenTexture(): CanvasTexture {
  const width = 512;
  const height = 288;
  const { canvas, ctx } = makeCanvas(width, height);

  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, width, height);

  // Header bar
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(0, 0, width, 34);
  ctx.fillStyle = '#38bdf8';
  ctx.fillRect(16, 11, 12, 12);
  ctx.fillStyle = '#e2e8f0';
  ctx.font = 'bold 16px monospace';
  ctx.fillText('MeinWeg OS — Workbench', 38, 22);

  // Status cards
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(18, 52, 152, 74);
  ctx.fillRect(184, 52, 152, 74);
  ctx.fillRect(350, 52, 144, 74);

  ctx.fillStyle = '#4ade80';
  ctx.font = 'bold 24px monospace';
  ctx.fillText('280 €', 34, 98);
  ctx.fillStyle = '#94a3b8';
  ctx.font = '13px monospace';
  ctx.fillText('BUDGET', 34, 72);

  ctx.fillStyle = '#fbbf24';
  ctx.font = 'bold 22px monospace';
  ctx.fillText('TAG 1', 200, 98);
  ctx.fillStyle = '#94a3b8';
  ctx.font = '13px monospace';
  ctx.fillText('PROBEZEIT', 200, 72);

  ctx.fillStyle = '#38bdf8';
  ctx.font = 'bold 22px monospace';
  ctx.fillText('DHL', 366, 98);
  ctx.fillStyle = '#94a3b8';
  ctx.font = '13px monospace';
  ctx.fillText('PARTS SHOP', 366, 72);

  // Terminal lines
  ctx.fillStyle = '#09111f';
  ctx.fillRect(18, 146, width - 36, 122);
  ctx.fillStyle = '#7dd3fc';
  ctx.font = '14px monospace';
  ctx.fillText('> status --wg-room', 32, 174);
  ctx.fillStyle = '#86efac';
  ctx.fillText('[OK] workbench ready for repair', 32, 200);
  ctx.fillStyle = '#cbd5e1';
  ctx.fillText('[..] awaiting next PC intake', 32, 224);
  ctx.fillText('[..] GEZ / Miete check: pending', 32, 248);

  return finalizeTexture(canvas);
}

/** Woven muted beige-slate rug pattern (256x256). */
export function createRugTexture(): CanvasTexture {
  const size = 256;
  const { canvas, ctx } = makeCanvas(size, size);

  ctx.fillStyle = '#737d87';
  ctx.fillRect(0, 0, size, size);

  // Subtle woven stripes
  for (let y = 0; y < size; y += 8) {
    ctx.fillStyle = y % 16 === 0 ? 'rgba(235, 228, 214, 0.20)' : 'rgba(42, 50, 58, 0.14)';
    ctx.fillRect(0, y, size, 4);
  }

  // Border frame
  ctx.strokeStyle = '#d7d1c5';
  ctx.lineWidth = 10;
  ctx.strokeRect(18, 18, size - 36, size - 36);

  return finalizeTexture(canvas);
}

/** Minimal German wall clock dial (256x256). */
export function createClockTexture(): CanvasTexture {
  const size = 256;
  const { canvas, ctx } = makeCanvas(size, size);
  const c = size / 2;

  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.arc(c, c, c - 10, 0, Math.PI * 2);
  ctx.stroke();

  for (let i = 0; i < 12; i += 1) {
    const angle = (i / 12) * Math.PI * 2;
    const inner = i % 3 === 0 ? c - 36 : c - 26;
    ctx.lineWidth = i % 3 === 0 ? 5 : 3;
    ctx.beginPath();
    ctx.moveTo(c + Math.sin(angle) * inner, c - Math.cos(angle) * inner);
    ctx.lineTo(c + Math.sin(angle) * (c - 18), c - Math.cos(angle) * (c - 18));
    ctx.stroke();
  }

  // 08:15 morning hands
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 7;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(c, c);
  ctx.lineTo(c - 48, c + 16);
  ctx.stroke();

  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(c, c);
  ctx.lineTo(c + 72, c - 2);
  ctx.stroke();

  ctx.fillStyle = '#dc2626';
  ctx.beginPath();
  ctx.arc(c, c, 7, 0, Math.PI * 2);
  ctx.fill();

  return finalizeTexture(canvas);
}
