import { useCallback, useEffect, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { assetUrl } from '../../core/assets';
import { IOSSwitchHapticOverlay } from '../../core/IOSSwitchHapticOverlay';
import type { GameProps } from '../../core/types';

/**
 * 2D Soft-Body Grid Node (for local squishy poke/squeeze deformation)
 */
interface MeshNode {
  u: number; // 0..1 normalized image UV
  v: number;
  restX: number; // -1..1 local space
  restY: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
}

/**
 * True Voronoi-clipped rigid shell plate
 */
interface ShellPlate {
  id: number;
  cx: number; // -1..1 normalized local space
  cy: number;
  poly: Array<{ x: number; y: number }>; // vertices in -1..1 local space
  /** 0 = intact seamless shell, 1 = cracked & lifted, 2 = detached falling shard */
  state: 0 | 1 | 2;
  /** Slight lift/tilt when cracked */
  liftX: number;
  liftY: number;
  liftRot: number;
  /** Falling physics when detached (screen coords) */
  fx: number;
  fy: number;
  vx: number;
  vy: number;
  rot: number;
  vrot: number;
  alpha: number;
  /** Internal spiderweb crack segments */
  subCracks: Array<{ x1: number; y1: number; x2: number; y2: number }>;
}

interface Crumb {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  rot: number;
  vrot: number;
  alpha: number;
  color: string;
}

interface GlazeTheme {
  id: string;
  label: string;
  shellTop: string;
  shellMid: string;
  shellBevel: string;
  crackGlow: string;
  swatch: string;
}

const GLAZE_THEMES: GlazeTheme[] = [
  {
    id: 'wax-cream',
    label: '奶霜脆蠟',
    shellTop: '#FCF8F2',
    shellMid: '#EFE5DA',
    shellBevel: '#D5C6B7',
    crackGlow: '#FFFFFF',
    swatch: '#F4ECE2',
  },
  {
    id: 'lavender',
    label: '薰衣草糖殼',
    shellTop: '#E4DCF4',
    shellMid: '#C7B8E4',
    shellBevel: '#9C8BC2',
    crackGlow: '#F8F4FF',
    swatch: '#C9BBE5',
  },
  {
    id: 'berry',
    label: '莓果脆皮',
    shellTop: '#F1D9E2',
    shellMid: '#DAB4C2',
    shellBevel: '#B48899',
    crackGlow: '#FFF5F8',
    swatch: '#DDB8C6',
  },
  {
    id: 'cocoa',
    label: '焦糖可可',
    shellTop: '#D9C4B4',
    shellMid: '#B99C88',
    shellBevel: '#8F715D',
    crackGlow: '#F4E6DA',
    swatch: '#BDA18D',
  },
];

const GRID_N = 6; // 6x6 quads = 72 triangles -> silky 60fps local squish

function createSoftMesh(): MeshNode[] {
  const nodes: MeshNode[] = [];
  for (let row = 0; row <= GRID_N; row++) {
    for (let col = 0; col <= GRID_N; col++) {
      const u = col / GRID_N;
      const v = row / GRID_N;
      const rx = u * 2 - 1;
      const ry = v * 2 - 1;
      nodes.push({
        u,
        v,
        restX: rx,
        restY: ry,
        x: rx,
        y: ry,
        vx: 0,
        vy: 0,
      });
    }
  }
  return nodes;
}

/**
 * Sutherland-Hodgman clip of a polygon against half-plane: (p - mid) · normal <= 0
 */
function clipPolygonHalfPlane(
  poly: Array<{ x: number; y: number }>,
  mx: number,
  my: number,
  nx: number,
  ny: number,
): Array<{ x: number; y: number }> {
  if (poly.length === 0) return [];
  const out: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < poly.length; i++) {
    const curr = poly[i];
    const next = poly[(i + 1) % poly.length];
    const dCurr = (curr.x - mx) * nx + (curr.y - my) * ny;
    const dNext = (next.x - mx) * nx + (next.y - my) * ny;
    const currIn = dCurr <= 0;
    const nextIn = dNext <= 0;

    if (currIn) out.push(curr);
    if (currIn !== nextIn) {
      const t = dCurr / (dCurr - dNext);
      out.push({
        x: curr.x + (next.x - curr.x) * t,
        y: curr.y + (next.y - curr.y) * t,
      });
    }
  }
  return out;
}

/**
 * Generates a tightly packed Voronoi mosaic covering the rounded bear-bun silhouette.
 */
function createVoronoiShell(): ShellPlate[] {
  // Base organic bear-bun outer contour (24-gon)
  const contour: Array<{ x: number; y: number }> = [];
  const steps = 28;
  for (let i = 0; i < steps; i++) {
    const a = (Math.PI * 2 * i) / steps;
    // Slight plump bear-bun shape (wider lower cheeks, subtle ear bumps at top-left/right)
    let rx = 0.86;
    let ry = 0.76;
    const sinA = Math.sin(a);
    const cosA = Math.cos(a);
    // Subtle top ear contours around -130° and -50°
    const earL = Math.exp(-Math.pow((a - Math.PI * 1.28) * 3.8, 2)) * 0.14;
    const earR = Math.exp(-Math.pow((a - Math.PI * 1.72) * 3.8, 2)) * 0.14;
    const rBoost = 1 + earL + earR;
    // Slightly flatter bottom
    if (sinA > 0.3) ry *= 0.94;
    contour.push({
      x: cosA * rx * rBoost,
      y: sinA * ry * rBoost + 0.04,
    });
  }

  // Generate 30 jittered Voronoi seeds inside the contour
  const seeds: Array<{ x: number; y: number }> = [];
  const rings = [
    { r: 0.0, n: 1 },
    { r: 0.28, n: 6 },
    { r: 0.54, n: 11 },
    { r: 0.78, n: 12 },
  ];
  for (const ring of rings) {
    for (let i = 0; i < ring.n; i++) {
      const a = (Math.PI * 2 * i) / ring.n + ring.r * 1.9 + (Math.random() - 0.5) * 0.25;
      const rr = ring.r * (0.9 + Math.random() * 0.18);
      seeds.push({
        x: Math.cos(a) * rr * 0.86,
        y: Math.sin(a) * rr * 0.76 + 0.04,
      });
    }
  }

  const plates: ShellPlate[] = [];
  for (let i = 0; i < seeds.length; i++) {
    const s = seeds[i];
    let cell = contour.map((p) => ({ ...p }));
    for (let j = 0; j < seeds.length; j++) {
      if (i === j) continue;
      const o = seeds[j];
      const mx = (s.x + o.x) * 0.5;
      const my = (s.y + o.y) * 0.5;
      const nx = o.x - s.x;
      const ny = o.y - s.y;
      cell = clipPolygonHalfPlane(cell, mx, my, nx, ny);
      if (cell.length < 3) break;
    }
    if (cell.length < 3) continue;

    // Centroid
    let cx = 0;
    let cy = 0;
    for (const p of cell) {
      cx += p.x;
      cy += p.y;
    }
    cx /= cell.length;
    cy /= cell.length;

    // Internal spiderweb cracks radiating from centroid to 2-3 edges
    const subCracks = [0, 1, 2].map((k) => {
      const target = cell[(k * 2) % cell.length];
      return {
        x1: cx + (Math.random() - 0.5) * 0.04,
        y1: cy + (Math.random() - 0.5) * 0.04,
        x2: target.x,
        y2: target.y,
      };
    });

    plates.push({
      id: i,
      cx,
      cy,
      poly: cell,
      state: 0,
      liftX: 0,
      liftY: 0,
      liftRot: 0,
      fx: 0,
      fy: 0,
      vx: 0,
      vy: 0,
      rot: 0,
      vrot: 0,
      alpha: 1,
      subCracks,
    });
  }

  return plates;
}

/**
 * Sample bilinear deformation from the soft-body mesh at local coordinates (lx, ly in -1..1)
 */
function sampleMeshPoint(
  nodes: MeshNode[],
  lx: number,
  ly: number,
  cx: number,
  cy: number,
  halfW: number,
  halfH: number,
): { x: number; y: number } {
  const gx = Math.max(0, Math.min(GRID_N - 0.001, ((lx + 1) * 0.5) * GRID_N));
  const gy = Math.max(0, Math.min(GRID_N - 0.001, ((ly + 1) * 0.5) * GRID_N));
  const c = Math.floor(gx);
  const r = Math.floor(gy);
  const tx = gx - c;
  const ty = gy - r;

  const stride = GRID_N + 1;
  const n00 = nodes[r * stride + c];
  const n10 = nodes[r * stride + c + 1];
  const n01 = nodes[(r + 1) * stride + c];
  const n11 = nodes[(r + 1) * stride + c + 1];

  const x =
    (n00.x * (1 - tx) + n10.x * tx) * (1 - ty) +
    (n01.x * (1 - tx) + n11.x * tx) * ty;
  const y =
    (n00.y * (1 - tx) + n10.y * tx) * (1 - ty) +
    (n01.y * (1 - tx) + n11.y * tx) * ty;

  return {
    x: cx + x * halfW,
    y: cy + y * halfH,
  };
}

/**
 * Affine textured triangle renderer for organic squishy sprite deformation
 */
function drawTexturedTriangle(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  u2: number,
  v2: number,
): void {
  const det = u0 * (v1 - v2) - v0 * (u1 - u2) + (u1 * v2 - u2 * v1);
  if (Math.abs(det) < 1e-5) return;

  // Tiny centroid expansion (+0.6px) eliminates sub-pixel hairline seams between mesh triangles
  const mx = (x0 + x1 + x2) / 3;
  const my = (y0 + y1 + y2) / 3;
  const expand = (x: number, y: number) => {
    const dx = x - mx;
    const dy = y - my;
    const len = Math.hypot(dx, dy) || 1;
    return [x + (dx / len) * 0.65, y + (dy / len) * 0.65];
  };
  const [ex0, ey0] = expand(x0, y0);
  const [ex1, ey1] = expand(x1, y1);
  const [ex2, ey2] = expand(x2, y2);

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(ex0, ey0);
  ctx.lineTo(ex1, ey1);
  ctx.lineTo(ex2, ey2);
  ctx.closePath();
  ctx.clip();

  const a = (x0 * (v1 - v2) - x1 * (v0 - v2) + x2 * (v0 - v1)) / det;
  const b = (y0 * (v1 - v2) - y1 * (v0 - v2) + y2 * (v0 - v1)) / det;
  const c = (x0 * (u2 - u1) + x1 * (u0 - u2) + x2 * (u1 - u0)) / det;
  const d = (y0 * (u2 - u1) + y1 * (u0 - u2) + y2 * (u1 - u0)) / det;
  const e =
    (x0 * (u1 * v2 - u2 * v1) -
      x1 * (u0 * v2 - u2 * v0) +
      x2 * (u0 * v1 - u1 * v0)) /
    det;
  const f =
    (y0 * (u1 * v2 - u2 * v1) -
      y1 * (u0 * v2 - u2 * v0) +
      y2 * (u0 * v1 - u1 * v0)) /
    det;

  ctx.transform(a, b, c, d, e, f);
  ctx.drawImage(img, 0, 0);
  ctx.restore();
}

export default function CrispySquishyGame({ audio, haptics }: GameProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [theme, setTheme] = useState<GlazeTheme>(GLAZE_THEMES[0]);
  const [intactPct, setIntactPct] = useState(100);
  const [crackCount, setCrackCount] = useState(0);

  const themeRef = useRef(theme);
  themeRef.current = theme;

  const simRef = useRef({
    mesh: createSoftMesh(),
    plates: createVoronoiShell(),
    crumbs: [] as Crumb[],
    isPointerDown: false,
    pointerLocalX: 0,
    pointerLocalY: 0,
    prevPointerLocalX: 0,
    prevPointerLocalY: 0,
    lastCrackAt: 0,
    recoatAnim: 0,
  });

  const updateProgress = useCallback(() => {
    const plates = simRef.current.plates;
    const intactWeight = plates.reduce(
      (acc, p) => acc + (p.state === 0 ? 1 : p.state === 1 ? 0.42 : 0),
      0,
    );
    setIntactPct(Math.round((intactWeight / plates.length) * 100));
  }, []);

  const handleRecoat = useCallback(() => {
    audio.unlock();
    audio.playOrbTap(3);
    haptics.trigger('medium');
    simRef.current.plates = createVoronoiShell();
    simRef.current.recoatAnim = 1;
    // Gentle bounce impulse on mesh
    for (const n of simRef.current.mesh) {
      n.vy -= 1.4;
    }
    setIntactPct(100);
  }, [audio, haptics]);

  useEffect(() => {
    const img = new Image();
    img.src = assetUrl('crispy-squishy.png');
    img.onload = () => {
      imgRef.current = img;
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let width = canvas.clientWidth;
    let height = canvas.clientHeight;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = rect.width;
      height = rect.height;
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    window.addEventListener('resize', resize);

    let lastTime = performance.now();

    const loop = (now: number) => {
      const dt = Math.min((now - lastTime) / 1000, 0.04);
      lastTime = now;
      const sim = simRef.current;
      const curTheme = themeRef.current;

      ctx.clearRect(0, 0, width, height);

      const cx = width / 2;
      const cy = height / 2 - 14;
      const baseR = Math.min(width, height) * 0.37;
      const img = imgRef.current;
      const aspect = img ? img.width / img.height : 1.18;
      const halfW = baseR * 1.16;
      const halfH = halfW / aspect;

      // 1. Update Soft-Body Mesh Spring Physics
      const mesh = sim.mesh;
      const stride = GRID_N + 1;
      const stiffness = 135;
      const damping = 7.8;

      for (let i = 0; i < mesh.length; i++) {
        const n = mesh[i];
        // Restoring force to rest pose
        let fx = (n.restX - n.x) * stiffness;
        let fy = (n.restY - n.y) * stiffness;

        // Active finger squeeze / indent / volume-preserving bulge!
        if (sim.isPointerDown) {
          const dx = n.x - sim.pointerLocalX;
          const dy = n.y - sim.pointerLocalY;
          const dist = Math.hypot(dx, dy) || 0.001;

          if (dist < 0.72) {
            // Pull directly under finger inward/downward, bulge outer ring outward
            const falloff = Math.exp(-dist * dist * 5.2);
            const dragDx = sim.pointerLocalX - sim.prevPointerLocalX;
            const dragDy = sim.pointerLocalY - sim.prevPointerLocalY;

            // Indent & knead drag
            fx += (dragDx * 55 + (dx / dist) * 0.22 * (dist > 0.25 ? 1 : -1.1)) * falloff * 18;
            fy += (dragDy * 55 + 0.34) * falloff * 18;
          } else if (dist < 1.35) {
            // Volume-preserving outward cheek bulge
            const bulge = Math.exp(-Math.pow((dist - 0.92) * 3.2, 2)) * 24;
            fx += (dx / dist) * bulge;
            fy += (dy / dist) * bulge * 0.65;
          }
        }

        n.vx = (n.vx + fx * dt) * Math.exp(-damping * dt);
        n.vy = (n.vy + fy * dt) * Math.exp(-damping * dt);
      }

      // Neighbor spring coupling (smooth gel-like propagation across the whole squishy!)
      const couple = 38 * dt;
      for (let r = 0; r <= GRID_N; r++) {
        for (let c = 0; c <= GRID_N; c++) {
          const idx = r * stride + c;
          const a = mesh[idx];
          if (c < GRID_N) {
            const b = mesh[idx + 1];
            const ex = (b.x - a.x) - (b.restX - a.restX);
            const ey = (b.y - a.y) - (b.restY - a.restY);
            a.vx += ex * couple;
            a.vy += ey * couple;
            b.vx -= ex * couple;
            b.vy -= ey * couple;
          }
          if (r < GRID_N) {
            const b = mesh[idx + stride];
            const ex = (b.x - a.x) - (b.restX - a.restX);
            const ey = (b.y - a.y) - (b.restY - a.restY);
            a.vx += ex * couple;
            a.vy += ey * couple;
            b.vx -= ex * couple;
            b.vy -= ey * couple;
          }
        }
      }

      for (const n of mesh) {
        n.x += n.vx * dt;
        n.y += n.vy * dt;
      }
      sim.prevPointerLocalX += (sim.pointerLocalX - sim.prevPointerLocalX) * 0.35;
      sim.prevPointerLocalY += (sim.pointerLocalY - sim.prevPointerLocalY) * 0.35;

      if (sim.recoatAnim > 0) {
        sim.recoatAnim = Math.max(0, sim.recoatAnim - dt * 2.5);
      }

      // 2. Floor ambient shadow
      ctx.save();
      ctx.fillStyle = 'rgba(116, 98, 158, 0.14)';
      ctx.beginPath();
      ctx.ellipse(
        cx,
        cy + halfH * 0.88,
        halfW * 0.84,
        halfH * 0.19,
        0,
        0,
        Math.PI * 2,
      );
      ctx.fill();
      ctx.restore();

      // 3. Draw Deformed Soft-Body Squishy Bear (textured mesh!)
      if (img) {
        const iw = img.width;
        const ih = img.height;
        for (let r = 0; r < GRID_N; r++) {
          for (let c = 0; c < GRID_N; c++) {
            const n00 = mesh[r * stride + c];
            const n10 = mesh[r * stride + c + 1];
            const n01 = mesh[(r + 1) * stride + c];
            const n11 = mesh[(r + 1) * stride + c + 1];

            const x00 = cx + n00.x * halfW;
            const y00 = cy + n00.y * halfH;
            const x10 = cx + n10.x * halfW;
            const y10 = cy + n10.y * halfH;
            const x01 = cx + n01.x * halfW;
            const y01 = cy + n01.y * halfH;
            const x11 = cx + n11.x * halfW;
            const y11 = cy + n11.y * halfH;

            drawTexturedTriangle(
              ctx,
              img,
              x00, y00, x10, y10, x11, y11,
              n00.u * iw, n00.v * ih, n10.u * iw, n10.v * ih, n11.u * iw, n11.v * ih,
            );
            drawTexturedTriangle(
              ctx,
              img,
              x00, y00, x11, y11, x01, y01,
              n00.u * iw, n00.v * ih, n11.u * iw, n11.v * ih, n01.u * iw, n01.v * ih,
            );
          }
        }
      }

      // 4. Draw Rigid Thick Voronoi Crispy Shell Plates bound to the deformed mesh!
      const shellOpacity = 0.94 - sim.recoatAnim * 0.35;
      for (const p of sim.plates) {
        if (p.state === 2) continue;

        const centerScreen = sampleMeshPoint(mesh, p.cx, p.cy, cx, cy, halfW, halfH);
        const shrink = p.state === 1 ? 0.91 : 1.008; // Cracked plates pull apart slightly to reveal bear inside!

        const pts = p.poly.map((v) => {
          const sp = sampleMeshPoint(mesh, v.x, v.y, cx, cy, halfW, halfH);
          const dx = (sp.x - centerScreen.x) * shrink;
          const dy = (sp.y - centerScreen.y) * shrink;
          const cosR = Math.cos(p.liftRot);
          const sinR = Math.sin(p.liftRot);
          return {
            x: centerScreen.x + p.liftX + dx * cosR - dy * sinR,
            y: centerScreen.y + p.liftY + dx * sinR + dy * cosR,
          };
        });

        ctx.save();
        ctx.globalAlpha = shellOpacity;

        // 3D shell thickness bevel (visible especially when cracked & lifted)
        const bevelOffset = p.state === 1 ? 4.5 : 2.2;
        ctx.beginPath();
        pts.forEach((pt, idx) => {
          if (idx === 0) ctx.moveTo(pt.x, pt.y + bevelOffset);
          else ctx.lineTo(pt.x, pt.y + bevelOffset);
        });
        ctx.closePath();
        ctx.fillStyle = curTheme.shellBevel;
        ctx.fill();

        // Main glossy opaque wax shell plate
        ctx.beginPath();
        pts.forEach((pt, idx) => {
          if (idx === 0) ctx.moveTo(pt.x, pt.y);
          else ctx.lineTo(pt.x, pt.y);
        });
        ctx.closePath();

        const pGrad = ctx.createLinearGradient(
          cx - halfW * 0.6,
          cy - halfH * 0.7,
          cx + halfW * 0.6,
          cy + halfH * 0.7,
        );
        pGrad.addColorStop(0, curTheme.shellTop);
        pGrad.addColorStop(0.65, curTheme.shellMid);
        pGrad.addColorStop(1, curTheme.shellBevel);
        ctx.fillStyle = pGrad;
        ctx.fill();

        if (p.state === 1) {
          // Crisp fractured edge highlight + dark fault shadow
          ctx.strokeStyle = 'rgba(70, 56, 68, 0.34)';
          ctx.lineWidth = 2.2;
          ctx.stroke();

          ctx.strokeStyle = curTheme.crackGlow;
          ctx.lineWidth = 1.2;
          ctx.stroke();

          // Internal spiderweb crack lines
          ctx.beginPath();
          for (const sc of p.subCracks) {
            const s1 = sampleMeshPoint(mesh, sc.x1, sc.y1, cx, cy, halfW, halfH);
            const s2 = sampleMeshPoint(mesh, sc.x2, sc.y2, cx, cy, halfW, halfH);
            ctx.moveTo(s1.x + p.liftX, s1.y + p.liftY);
            ctx.lineTo(s2.x + p.liftX, s2.y + p.liftY);
          }
          ctx.strokeStyle = 'rgba(70, 56, 68, 0.42)';
          ctx.lineWidth = 1.5;
          ctx.stroke();
        } else {
          // Hairline seamless wax sheen
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
          ctx.lineWidth = 0.6;
          ctx.stroke();
        }
        ctx.restore();
      }

      // Glossy top-left wax dome reflection while shell is mostly intact
      const intactRatio =
        sim.plates.filter((p) => p.state === 0).length / sim.plates.length;
      if (intactRatio > 0.2) {
        ctx.save();
        ctx.globalAlpha = intactRatio * 0.55;
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.ellipse(
          cx - halfW * 0.28,
          cy - halfH * 0.34,
          halfW * 0.22,
          halfH * 0.1,
          -0.42,
          0,
          Math.PI * 2,
        );
        ctx.fill();
        ctx.restore();
      }

      // 5. Detached 3D-Beveled Shell Shards Popping & Tumbling Down
      for (const p of sim.plates) {
        if (p.state !== 2 || p.alpha <= 0.01) continue;
        p.vy += 760 * dt;
        p.fx += p.vx * dt;
        p.fy += p.vy * dt;
        p.rot += p.vrot * dt;
        p.alpha = Math.max(0, p.alpha - dt * 0.85);

        ctx.save();
        ctx.translate(p.fx, p.fy);
        ctx.rotate(p.rot);
        ctx.globalAlpha = p.alpha;

        // Thick 3D wax edge bevel
        ctx.beginPath();
        p.poly.forEach((v, idx) => {
          const px = (v.x - p.cx) * halfW * 0.92;
          const py = (v.y - p.cy) * halfH * 0.92 + 4.5;
          if (idx === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        });
        ctx.closePath();
        ctx.fillStyle = curTheme.shellBevel;
        ctx.fill();

        // Top shard face
        ctx.beginPath();
        p.poly.forEach((v, idx) => {
          const px = (v.x - p.cx) * halfW * 0.92;
          const py = (v.y - p.cy) * halfH * 0.92;
          if (idx === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        });
        ctx.closePath();
        ctx.fillStyle = curTheme.shellTop;
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
        ctx.lineWidth = 1.1;
        ctx.stroke();
        ctx.restore();
      }

      // 6. Crisp Wax Crumbs
      for (let i = sim.crumbs.length - 1; i >= 0; i--) {
        const c = sim.crumbs[i];
        c.vy += 540 * dt;
        c.x += c.vx * dt;
        c.y += c.vy * dt;
        c.rot += c.vrot * dt;
        c.alpha -= dt * 1.45;
        if (c.alpha <= 0.01) {
          sim.crumbs.splice(i, 1);
          continue;
        }
        ctx.save();
        ctx.translate(c.x, c.y);
        ctx.rotate(c.rot);
        ctx.globalAlpha = c.alpha;
        ctx.fillStyle = c.color;
        ctx.fillRect(-c.size * 0.6, -c.size * 0.4, c.size * 1.2, c.size * 0.8);
        ctx.restore();
      }

      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, []);

  const interactAt = (clientX: number, clientY: number, isInitialTap: boolean) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    const sim = simRef.current;

    const cx = rect.width / 2;
    const cy = rect.height / 2 - 14;
    const baseR = Math.min(rect.width, rect.height) * 0.37;
    const img = imgRef.current;
    const aspect = img ? img.width / img.height : 1.18;
    const halfW = baseR * 1.16;
    const halfH = halfW / aspect;

    const lx = (x - cx) / halfW;
    const ly = (y - cy) / halfH;

    sim.pointerLocalX = lx;
    sim.pointerLocalY = ly;
    if (isInitialTap) {
      sim.prevPointerLocalX = lx;
      sim.prevPointerLocalY = ly;
    }

    if (Math.hypot(lx, ly) > 1.18) return;

    // Immediate poke impulse into soft-body mesh!
    if (isInitialTap) {
      for (const n of sim.mesh) {
        const dx = n.x - lx;
        const dy = n.y - ly;
        const d = Math.hypot(dx, dy) || 0.001;
        if (d < 0.75) {
          const push = (1 - d / 0.75) * 2.8;
          n.vx += (dx / d) * push * 0.45;
          n.vy += (dy / d) * push * 0.45 + push * 0.65;
        }
      }
      audio.playSquish(0.7);
    }

    const now = performance.now();
    if (!isInitialTap && now - sim.lastCrackAt < 68) return;

    let crackedAny = false;
    const hitRadius = isInitialTap ? 0.42 : 0.3;

    for (const p of sim.plates) {
      if (p.state === 2) continue;
      const d = Math.hypot(p.cx - lx, p.cy - ly);
      if (d < hitRadius) {
        if (p.state === 0) {
          p.state = 1;
          p.liftX = (p.cx - lx) * 8 + (Math.random() - 0.5) * 4;
          p.liftY = (p.cy - ly) * 8 - 2;
          p.liftRot = (Math.random() - 0.5) * 0.14;
          crackedAny = true;
        } else if (p.state === 1) {
          p.state = 2;
          const sp = sampleMeshPoint(sim.mesh, p.cx, p.cy, cx, cy, halfW, halfH);
          p.fx = sp.x;
          p.fy = sp.y;
          p.vx = (p.cx - lx) * 260 + (Math.random() - 0.5) * 140;
          p.vy = -120 - Math.random() * 140;
          p.vrot = (Math.random() - 0.5) * 11;
          p.alpha = 1;
          crackedAny = true;
        }
      }
    }

    if (crackedAny) {
      sim.lastCrackAt = now;
      audio.playCrack(isInitialTap ? 1.08 : 0.82);
      haptics.trigger(isInitialTap ? 'medium' : 'light', 30);
      setCrackCount((c) => c + 1);
      updateProgress();

      for (let i = 0; i < 9; i++) {
        const a = Math.random() * Math.PI * 2;
        const spd = 70 + Math.random() * 180;
        sim.crumbs.push({
          x,
          y,
          vx: Math.cos(a) * spd,
          vy: Math.sin(a) * spd - 80,
          size: 3 + Math.random() * 4,
          rot: Math.random() * Math.PI,
          vrot: (Math.random() - 0.5) * 12,
          alpha: 0.95,
          color: i % 2 === 0 ? themeRef.current.shellTop : themeRef.current.shellBevel,
        });
      }
    } else if (isInitialTap) {
      haptics.trigger('light', 25);
    }
  };

  return (
    <div className="relative h-full w-full flex flex-col justify-between">
      {/* Status Pill */}
      <div className="relative z-10 flex items-center justify-center gap-2 pt-1 pointer-events-none">
        <span className="px-3.5 py-1 rounded-full bg-white/75 backdrop-blur-sm border border-[#E5DFEE] text-xs text-[#6B6180]">
          {intactPct > 0
            ? `脆皮外殼 ${intactPct}%`
            : '外殼全碎！盡情揉捏軟糯內餡 ✨'}
        </span>
        {crackCount > 0 && (
          <span className="px-2.5 py-1 rounded-full bg-[#F3E7EC] text-[11px] text-[#8E6877]">
            碎裂 ×{crackCount}
          </span>
        )}
      </div>

      {/* Interactive Canvas Stage */}
      <div
        onPointerDown={(e) => {
          audio.unlock();
          simRef.current.isPointerDown = true;
          interactAt(e.clientX, e.clientY, true);
        }}
        onPointerMove={(e) => {
          if (!simRef.current.isPointerDown) return;
          interactAt(e.clientX, e.clientY, false);
        }}
        onPointerUp={() => {
          if (simRef.current.isPointerDown) {
            haptics.trigger('light', 25);
          }
          simRef.current.isPointerDown = false;
        }}
        onPointerCancel={() => {
          simRef.current.isPointerDown = false;
        }}
        className="relative flex-1 w-full touch-none cursor-pointer"
      >
        <canvas ref={canvasRef} className="w-full h-full block pointer-events-none" />
        <IOSSwitchHapticOverlay
          enabled={haptics.isIOSDevice() && haptics.isEnabled()}
          className="z-10"
        />
      </div>

      {/* Bottom Controls */}
      <div className="relative z-10 flex flex-col items-center gap-3 pb-3 px-4">
        <div className="flex items-center gap-1.5 bg-white/75 backdrop-blur-md border border-[#E5DFEE] rounded-full px-2.5 py-1.5">
          {GLAZE_THEMES.map((t) => {
            const active = t.id === theme.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  audio.playUiTap();
                  haptics.trigger('tick');
                  setTheme(t);
                }}
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs transition-all ${
                  active
                    ? 'bg-[#463F57] text-white'
                    : 'text-[#6D6383] hover:bg-[#F4F1F8]'
                }`}
              >
                <span
                  className="w-3 h-3 rounded-full border border-black/10"
                  style={{ backgroundColor: t.swatch }}
                />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={handleRecoat}
          className="flex items-center gap-1.5 px-5 py-2.5 rounded-full bg-[#C49AA9] text-white text-sm font-medium tracking-wider shadow-sm active:scale-95 transition-transform"
        >
          <RotateCcw className="w-4 h-4" />
          <span>重新裹上脆皮</span>
        </button>
      </div>
    </div>
  );
}
