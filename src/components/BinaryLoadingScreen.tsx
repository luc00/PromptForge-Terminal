import React, { useEffect, useRef, useState } from 'react';
import {
  DEFAULT_SHOT_DURATION_MS,
  getCameraPose,
  incrementBinaryCounter,
  projectPoint3D,
  seededUnit,
  type CameraPose,
  type Vec3,
} from '../utils/binary-camera';

interface BinaryLoadingScreenProps {
  isOpen: boolean;
  onComplete: () => void;
  /** Optional auto-dismiss duration in ms. Omit for continuous looping mode. */
  autoDismissMs?: number;
  /** Duration of each camera angle before cutting to the next shot. */
  shotDurationMs?: number;
}

interface WallPlane {
  id: string;
  origin: Vec3;
  uAxis: Vec3;
  vAxis: Vec3;
  uSize: number;
  vSize: number;
  gridCols: number;
  gridRows: number;
  textCols: number;
  textRows: number;
  baseAlpha: number;
  seedOffset: number;
}

interface FloatingToken {
  basePos: Vec3;
  driftAmp: Vec3;
  driftSpeed: number;
  driftPhase: number;
  bits: number;
  baseValue: number;
  incrementRate: number;
  sizeFactor: number;
  brightness: number;
  isGlow: boolean;
}

interface GlyphAtlas {
  zeroDim: HTMLCanvasElement;
  oneDim: HTMLCanvasElement;
  zeroMid: HTMLCanvasElement;
  oneMid: HTMLCanvasElement;
  zeroGlow: HTMLCanvasElement;
  oneGlow: HTMLCanvasElement;
  aspect: number;
}

/**
 * Full enclosure 3D matrix room so every camera shot fills 100% of the viewport
 * edge-to-edge with perspective grid planes and incrementing binary streams.
 */
const MATRIX_WALLS: WallPlane[] = [
  // Massive left wall extending behind camera to deep vanishing corner
  {
    id: 'wall-left',
    origin: { x: -4.2, y: -3.2, z: -5.0 },
    uAxis: { x: 0, y: 0, z: 1 },
    vAxis: { x: 0, y: 1, z: 0 },
    uSize: 15.6,
    vSize: 6.4,
    gridCols: 9,
    gridRows: 5,
    textCols: 44,
    textRows: 22,
    baseAlpha: 0.88,
    seedOffset: 101,
  },
  // Massive right orthogonal wall meeting the back plane at the corner
  {
    id: 'wall-right',
    origin: { x: 4.2, y: -3.2, z: -5.0 },
    uAxis: { x: 0, y: 0, z: 1 },
    vAxis: { x: 0, y: 1, z: 0 },
    uSize: 15.6,
    vSize: 6.4,
    gridCols: 9,
    gridRows: 5,
    textCols: 44,
    textRows: 22,
    baseAlpha: 0.84,
    seedOffset: 202,
  },
  // Dense deep back wall closing the horizon corner seam
  {
    id: 'wall-back',
    origin: { x: -4.2, y: -3.2, z: 10.6 },
    uAxis: { x: 1, y: 0, z: 0 },
    vAxis: { x: 0, y: 1, z: 0 },
    uSize: 8.4,
    vSize: 6.4,
    gridCols: 6,
    gridRows: 5,
    textCols: 30,
    textRows: 22,
    baseAlpha: 0.78,
    seedOffset: 303,
  },
  // Recessed inner mid-depth binary sheet echoing multi-layered reference depth
  {
    id: 'wall-inner-left',
    origin: { x: -2.0, y: -2.9, z: -2.2 },
    uAxis: { x: 0, y: 0, z: 1 },
    vAxis: { x: 0, y: 1, z: 0 },
    uSize: 11.2,
    vSize: 5.8,
    gridCols: 6,
    gridRows: 4,
    textCols: 28,
    textRows: 16,
    baseAlpha: 0.42,
    seedOffset: 404,
  },
  // Recessed inner right sheet for rich layered parallax
  {
    id: 'wall-inner-right',
    origin: { x: 2.1, y: -2.9, z: -1.4 },
    uAxis: { x: 0, y: 0, z: 1 },
    vAxis: { x: 0, y: 1, z: 0 },
    uSize: 10.4,
    vSize: 5.8,
    gridCols: 6,
    gridRows: 4,
    textCols: 24,
    textRows: 14,
    baseAlpha: 0.34,
    seedOffset: 455,
  },
  // Floor perspective grid + sparse incrementing binary digits
  {
    id: 'plane-floor',
    origin: { x: -4.2, y: 3.2, z: -5.0 },
    uAxis: { x: 1, y: 0, z: 0 },
    vAxis: { x: 0, y: 0, z: 1 },
    uSize: 8.4,
    vSize: 15.6,
    gridCols: 6,
    gridRows: 9,
    textCols: 20,
    textRows: 18,
    baseAlpha: 0.46,
    seedOffset: 505,
  },
  // Ceiling perspective grid + sparse incrementing binary digits
  {
    id: 'plane-ceiling',
    origin: { x: -4.2, y: -3.2, z: -5.0 },
    uAxis: { x: 1, y: 0, z: 0 },
    vAxis: { x: 0, y: 0, z: 1 },
    uSize: 8.4,
    vSize: 15.6,
    gridCols: 6,
    gridRows: 9,
    textCols: 20,
    textRows: 18,
    baseAlpha: 0.46,
    seedOffset: 606,
  },
];

function buildGlyphSprite(
  char: '0' | '1',
  color: string,
  weight: number,
  glowBlur: number
): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 56;
  c.height = 76;
  const g = c.getContext('2d');
  if (!g) return c;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `${weight} 52px "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace`;
  if (glowBlur > 0) {
    g.shadowColor = 'rgba(255,255,255,0.95)';
    g.shadowBlur = glowBlur;
  }
  g.fillStyle = color;
  g.fillText(char, c.width * 0.5, c.height * 0.52);
  return c;
}

function createGlyphAtlas(): GlyphAtlas {
  return {
    zeroDim: buildGlyphSprite('0', '#a1a1aa', 500, 0),
    oneDim: buildGlyphSprite('1', '#a1a1aa', 500, 0),
    zeroMid: buildGlyphSprite('0', '#e4e4e7', 600, 0),
    oneMid: buildGlyphSprite('1', '#e4e4e7', 600, 0),
    zeroGlow: buildGlyphSprite('0', '#ffffff', 700, 10),
    oneGlow: buildGlyphSprite('1', '#ffffff', 700, 10),
    aspect: 56 / 76,
  };
}

function createScanlinePattern(ctx: CanvasRenderingContext2D): CanvasPattern | null {
  const tile = document.createElement('canvas');
  tile.width = 2;
  tile.height = 3;
  const g = tile.getContext('2d');
  if (!g) return null;
  g.fillStyle = 'rgba(0,0,0,0.22)';
  g.fillRect(0, 0, 2, 1);
  return ctx.createPattern(tile, 'repeat');
}

function createFloatingTokens(count: number): FloatingToken[] {
  const tokens: FloatingToken[] = [];
  for (let i = 0; i < count; i++) {
    const s = i * 13 + 7;
    const isHero = i % 3 === 0;
    const bitsChoice = seededUnit(s + 9);
    const bits = bitsChoice < 0.3 ? 1 : bitsChoice < 0.68 ? 2 : bitsChoice < 0.88 ? 3 : 4;

    tokens.push({
      basePos: {
        x: (seededUnit(s + 1) - 0.5) * 7.8,
        y: (seededUnit(s + 2) - 0.5) * 5.6,
        z: -3.2 + seededUnit(s + 3) * 13.0,
      },
      driftAmp: {
        x: 0.08 + seededUnit(s + 4) * 0.18,
        y: 0.05 + seededUnit(s + 5) * 0.16,
        z: 0.12 + seededUnit(s + 6) * 0.28,
      },
      driftSpeed: 0.32 + seededUnit(s + 7) * 0.5,
      driftPhase: seededUnit(s + 8) * Math.PI * 2,
      bits,
      baseValue: Math.floor(seededUnit(s + 10) * 64),
      incrementRate: 2.0 + seededUnit(s + 11) * 9.5,
      sizeFactor: isHero ? 0.28 + seededUnit(s + 12) * 0.16 : 0.14 + seededUnit(s + 12) * 0.1,
      brightness: isHero ? 1.0 : 0.62 + seededUnit(s + 13) * 0.34,
      isGlow: isHero,
    });
  }
  return tokens;
}

const FLOATING_TOKENS = createFloatingTokens(135);

function pointOnWall(wall: WallPlane, u: number, v: number): Vec3 {
  return {
    x: wall.origin.x + wall.uAxis.x * u + wall.vAxis.x * v,
    y: wall.origin.y + wall.uAxis.y * u + wall.vAxis.y * v,
    z: wall.origin.z + wall.uAxis.z * u + wall.vAxis.z * v,
  };
}

function drawWallGrid(
  ctx: CanvasRenderingContext2D,
  wall: WallPlane,
  camera: CameraPose,
  width: number,
  height: number
) {
  ctx.lineWidth = 1;

  for (let c = 0; c <= wall.gridCols; c++) {
    const u = (c / wall.gridCols) * wall.uSize;
    const isEdge = c === 0 || c === wall.gridCols;
    const isMajor = isEdge || c % 2 === 0;
    const alpha = (isEdge ? 0.34 : isMajor ? 0.18 : 0.09) * wall.baseAlpha;
    ctx.strokeStyle = `rgba(255,255,255,${alpha.toFixed(3)})`;
    ctx.beginPath();
    let started = false;
    const steps = 8;
    for (let s = 0; s <= steps; s++) {
      const v = (s / steps) * wall.vSize;
      const p = projectPoint3D(pointOnWall(wall, u, v), camera, width, height);
      if (!p.visible) {
        started = false;
        continue;
      }
      if (!started) {
        ctx.moveTo(p.sx, p.sy);
        started = true;
      } else {
        ctx.lineTo(p.sx, p.sy);
      }
    }
    ctx.stroke();
  }

  for (let r = 0; r <= wall.gridRows; r++) {
    const v = (r / wall.gridRows) * wall.vSize;
    const isEdge = r === 0 || r === wall.gridRows;
    const isMajor = isEdge || r === Math.floor(wall.gridRows / 2);
    const alpha = (isEdge ? 0.34 : isMajor ? 0.2 : 0.09) * wall.baseAlpha;
    ctx.strokeStyle = `rgba(255,255,255,${alpha.toFixed(3)})`;
    ctx.beginPath();
    let started = false;
    const steps = 10;
    for (let s = 0; s <= steps; s++) {
      const u = (s / steps) * wall.uSize;
      const p = projectPoint3D(pointOnWall(wall, u, v), camera, width, height);
      if (!p.visible) {
        started = false;
        continue;
      }
      if (!started) {
        ctx.moveTo(p.sx, p.sy);
        started = true;
      } else {
        ctx.lineTo(p.sx, p.sy);
      }
    }
    ctx.stroke();
  }
}

function drawWallBinaries(
  ctx: CanvasRenderingContext2D,
  atlas: GlyphAtlas,
  wall: WallPlane,
  camera: CameraPose,
  width: number,
  height: number,
  elapsedSec: number
) {
  const colStep = wall.uSize / wall.textCols;
  const rowStep = wall.vSize / wall.textRows;
  const chunkBits = 4;
  const chunksPerRow = Math.ceil(wall.textCols / chunkBits);
  const pulseTick = Math.floor(elapsedSec * 2.6);

  for (let r = 0; r < wall.textRows; r++) {
    const v = (r + 0.5) * rowStep;
    const rowSeed = wall.seedOffset * 31 + r * 17;
    const rowSpeed = 2.8 + seededUnit(rowSeed) * 8.6;

    for (let ch = 0; ch < chunksPerRow; ch++) {
      const chunkSeed = rowSeed + ch * 29;
      const densityRoll = seededUnit(chunkSeed + 3);
      if ((wall.id === 'wall-inner-left' || wall.id === 'wall-inner-right') && densityRoll < 0.35) continue;
      if ((wall.id === 'plane-floor' || wall.id === 'plane-ceiling') && densityRoll < 0.42) continue;

      const baseVal = Math.floor(seededUnit(chunkSeed + 5) * 16);
      const speedMod = 0.75 + seededUnit(chunkSeed + 7) * 0.9;
      const counterVal = baseVal + Math.floor(elapsedSec * rowSpeed * speedMod);
      const bitsStr = incrementBinaryCounter(counterVal, chunkBits);

      for (let b = 0; b < chunkBits; b++) {
        const c = ch * chunkBits + b;
        if (c >= wall.textCols) break;

        const u = (c + 0.5) * colStep;
        const p = projectPoint3D(pointOnWall(wall, u, v), camera, width, height);
        if (!p.visible) continue;
        if (p.sx < -48 || p.sx > width + 48 || p.sy < -48 || p.sy > height + 48) continue;

        const depthFade = Math.max(0.14, Math.min(1, 1.32 - p.depth / 15.5));
        const glyphH = Math.max(8, Math.min(54, p.scale * 0.25));
        if (glyphH < 8) continue;

        const bitChar = bitsStr[b];
        const cellSeed = chunkSeed + b * 11;
        const isBrightPulse =
          seededUnit(cellSeed + pulseTick) > 0.86 ||
          (b === chunkBits - 1 && seededUnit(chunkSeed + 19) > 0.72);

        const alpha = Math.min(
          0.98,
          wall.baseAlpha * depthFade * (isBrightPulse ? 1.15 : 0.5 + seededUnit(cellSeed) * 0.36)
        );
        if (alpha < 0.08) continue;

        const drawH = isBrightPulse ? glyphH * 1.18 : glyphH;
        const drawW = drawH * atlas.aspect;
        const sprite = isBrightPulse
          ? bitChar === '1'
            ? atlas.oneGlow
            : atlas.zeroGlow
          : depthFade > 0.5
          ? bitChar === '1'
            ? atlas.oneMid
            : atlas.zeroMid
          : bitChar === '1'
          ? atlas.oneDim
          : atlas.zeroDim;

        ctx.globalAlpha = alpha;
        ctx.drawImage(sprite, p.sx - drawW * 0.5, p.sy - drawH * 0.5, drawW, drawH);
      }
    }
  }
  ctx.globalAlpha = 1;
}

function drawFloatingTokens(
  ctx: CanvasRenderingContext2D,
  atlas: GlyphAtlas,
  camera: CameraPose,
  width: number,
  height: number,
  elapsedSec: number
) {
  const projected = FLOATING_TOKENS.map(token => {
    const pos: Vec3 = {
      x: token.basePos.x + Math.sin(elapsedSec * token.driftSpeed + token.driftPhase) * token.driftAmp.x,
      y: token.basePos.y + Math.cos(elapsedSec * token.driftSpeed * 0.8 + token.driftPhase) * token.driftAmp.y,
      z: token.basePos.z + Math.sin(elapsedSec * token.driftSpeed * 0.65 + token.driftPhase) * token.driftAmp.z,
    };
    const p = projectPoint3D(pos, camera, width, height, 0.55);
    return { token, p };
  })
    .filter(item => item.p.visible && item.p.sx > -140 && item.p.sx < width + 140 && item.p.sy > -90 && item.p.sy < height + 90)
    .sort((a, b) => b.p.depth - a.p.depth);

  for (const { token, p } of projected) {
    const depthFade = Math.max(0.2, Math.min(1, 1.38 - p.depth / 15.0));
    const drawH = Math.max(12, Math.min(96, p.scale * token.sizeFactor * 1.1));
    const drawW = drawH * atlas.aspect;
    const stepX = drawW * 0.78;
    const countValue = token.baseValue + Math.floor(elapsedSec * token.incrementRate);
    const label = incrementBinaryCounter(countValue, token.bits);
    const totalW = (label.length - 1) * stepX;

    ctx.globalAlpha = Math.min(1, depthFade * token.brightness);
    for (let i = 0; i < label.length; i++) {
      const ch = label[i];
      const sprite = token.isGlow
        ? ch === '1'
          ? atlas.oneGlow
          : atlas.zeroGlow
        : ch === '1'
        ? atlas.oneMid
        : atlas.zeroMid;
      const gx = p.sx - totalW * 0.5 + i * stepX - drawW * 0.5;
      ctx.drawImage(sprite, gx, p.sy - drawH * 0.5, drawW, drawH);
    }
  }
  ctx.globalAlpha = 1;
}

function drawScene(
  ctx: CanvasRenderingContext2D,
  atlas: GlyphAtlas,
  scanlinePattern: CanvasPattern | null,
  width: number,
  height: number,
  elapsedMs: number,
  shotDurationMs: number
): CameraPose {
  const elapsedSec = elapsedMs / 1000;
  const camera = getCameraPose(elapsedMs, shotDurationMs);

  ctx.globalAlpha = 1;
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, width, height);

  const grad = ctx.createRadialGradient(
    width * 0.56,
    height * 0.5,
    Math.min(width, height) * 0.04,
    width * 0.5,
    height * 0.5,
    Math.max(width, height) * 0.76
  );
  grad.addColorStop(0, 'rgba(255,255,255,0.11)');
  grad.addColorStop(0.5, 'rgba(255,255,255,0.035)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  for (const wall of MATRIX_WALLS) {
    drawWallGrid(ctx, wall, camera, width, height);
  }

  for (const wall of MATRIX_WALLS) {
    drawWallBinaries(ctx, atlas, wall, camera, width, height, elapsedSec);
  }

  drawFloatingTokens(ctx, atlas, camera, width, height, elapsedSec);

  if (scanlinePattern) {
    ctx.fillStyle = scanlinePattern;
    ctx.fillRect(0, 0, width, height);
  }

  const vig = ctx.createRadialGradient(
    width * 0.5,
    height * 0.5,
    Math.min(width, height) * 0.36,
    width * 0.5,
    height * 0.5,
    Math.max(width, height) * 0.78
  );
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(0,0,0,0.52)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, width, height);

  if (camera.cutFlash > 0.01) {
    ctx.fillStyle = `rgba(255,255,255,${(camera.cutFlash * 0.2).toFixed(3)})`;
    ctx.fillRect(0, 0, width, height);
  }

  return camera;
}

export const BinaryLoadingScreen: React.FC<BinaryLoadingScreenProps> = ({
  isOpen,
  onComplete,
  autoDismissMs,
  shotDurationMs = DEFAULT_SHOT_DURATION_MS,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  const [isExiting, setIsExiting] = useState(false);
  const exitingRef = useRef(false);

  useEffect(() => {
    if (!isOpen) {
      exitingRef.current = false;
      setIsExiting(false);
      return;
    }

    const triggerDismiss = () => {
      if (exitingRef.current) return;
      exitingRef.current = true;
      setIsExiting(true);
      window.setTimeout(() => {
        onCompleteRef.current();
      }, 320);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        triggerDismiss();
      }
    };

    window.addEventListener('keydown', handleKeyDown);

    let dismissTimer: number | undefined;
    if (autoDismissMs && autoDismissMs > 0) {
      dismissTimer = window.setTimeout(triggerDismiss, autoDismissMs);
    }

    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) {
      return () => {
        window.removeEventListener('keydown', handleKeyDown);
        if (dismissTimer) window.clearTimeout(dismissTimer);
      };
    }

    const atlas = createGlyphAtlas();
    const scanlinePattern = createScanlinePattern(ctx);

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = window.innerWidth;
      const h = window.innerHeight;
      canvas.width = Math.max(1, Math.floor(w * dpr));
      canvas.height = Math.max(1, Math.floor(h * dpr));
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    window.addEventListener('resize', resize);

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let rafId = 0;
    const startTime = performance.now();

    const updateDataAttrs = (pose: CameraPose) => {
      if (overlayRef.current) {
        overlayRef.current.dataset.cameraShot = pose.shotName;
        overlayRef.current.dataset.cameraIndex = String(pose.shotIndex);
      }
    };

    const renderAt = (ms: number) => {
      const pose = drawScene(ctx, atlas, scanlinePattern, window.innerWidth, window.innerHeight, ms, shotDurationMs);
      updateDataAttrs(pose);
    };

    if (prefersReducedMotion) {
      renderAt(600);
    } else {
      const frame = (now: number) => {
        renderAt(now - startTime);
        rafId = window.requestAnimationFrame(frame);
      };
      rafId = window.requestAnimationFrame(frame);
    }

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      window.removeEventListener('keydown', handleKeyDown);
      if (dismissTimer) window.clearTimeout(dismissTimer);
    };
  }, [isOpen, autoDismissMs, shotDurationMs]);

  if (!isOpen) return null;

  const handleDismiss = () => {
    if (exitingRef.current) return;
    exitingRef.current = true;
    setIsExiting(true);
    window.setTimeout(() => {
      onCompleteRef.current();
    }, 320);
  };

  return (
    <div
      ref={overlayRef}
      data-testid="binary-loading-screen"
      data-state={isExiting ? 'exiting' : 'loading'}
      data-camera-shot="corner-perspective"
      data-camera-index="0"
      className={`fixed inset-0 z-50 bg-black overflow-hidden transition-opacity duration-300 ${
        isExiting ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      <canvas
        ref={canvasRef}
        className="block w-full h-full"
        aria-hidden="true"
      />
      <button
        type="button"
        onClick={handleDismiss}
        aria-label="Binary terminal loading screen. Click or press Escape to enter terminal."
        className="fixed inset-0 w-full h-full bg-transparent border-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60 focus-visible:ring-inset"
      />
    </div>
  );
};
