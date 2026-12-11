import { useCallback, useEffect, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { assetUrl } from '../../core/assets';
import { IOSSwitchHapticOverlay } from '../../core/IOSSwitchHapticOverlay';
import type { GameProps } from '../../core/types';

/**
 * 2D Viscoelastic Soft-Body Mesh Node with Plasticity (permanent deformation)
 */
interface MeshNode {
  u: number;
  v: number;
  origX: number; // Pristine shape (-1..1), restored only on "重新裹上脆皮"
  origY: number;
  plasticX: number; // Permanent squished rest pose
  plasticY: number;
  x: number; // Live deformed position
  y: number;
  vx: number;
  vy: number;
}

/**
 * Strictly RIGID Voronoi shell plate attached to the underlying deformable mesh
 * only by its anchor center + local tangent rotation (never stretched!).
 */
interface RigidShellPlate {
  id: number;
  cx: number; // Anchor UV-local coord (-1..1) on the soft mesh
  cy: number;
  isEdge: boolean;
  /** Immutable rigid polygon vertices relative to (cx, cy) in normalized local units */
  rigidVerts: Array<{ dx: number; dy: number }>;
  /** 0 = intact, 1 = cracked & rigid-floating, 2 = detached falling shard */
  state: 0 | 1 | 2;
  /** Cumulative local stress (drives edge lifting, misalignment & detachment) */
  stress: number;
  /** Rigid offset & tilt when cracked/lifted */
  tiltRot: number;
  zLift: number;
  shiftX: number;
  shiftY: number;
  /** Falling rigid-body physics when detached (screen pixels) */
  fx: number;
  fy: number;
  vx: number;
  vy: number;
  rot: number;
  vrot: number;
  alpha: number;
  /** Rigid internal crack lines relative to (cx, cy) */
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
  /** Pale/crisp outer rigid shell */
  shellTop: string;
  shellMid: string;
  shellBevel: string;
  /** Rich, higher-saturation soft inner core for high contrast through widening cracks */
  coreTint: string;
  coreDeep: string;
  swatch: string;
}

const GLAZE_THEMES: GlazeTheme[] = [
  {
    id: 'wax-cream',
    label: '奶霜脆蠟',
    shellTop: '#FCF9F4',
    shellMid: '#EFE6DC',
    shellBevel: '#D4C5B6',
    coreTint: 'rgba(214, 138, 164, 0.42)',
    coreDeep: '#C67B98',
    swatch: '#F4ECE2',
  },
  {
    id: 'lavender',
    label: '薰衣草糖殼',
    shellTop: '#EAE4F7',
    shellMid: '#D0C3EA',
    shellBevel: '#A492C9',
    coreTint: 'rgba(148, 114, 214, 0.44)',
    coreDeep: '#8464C4',
    swatch: '#C9BBE5',
  },
  {
    id: 'berry',
    label: '莓果脆皮',
    shellTop: '#F4DFE7',
    shellMid: '#DFBCC9',
    shellBevel: '#B78C9E',
    coreTint: 'rgba(218, 108, 146, 0.46)',
    coreDeep: '#C45E84',
    swatch: '#DDB8C6',
  },
  {
    id: 'cocoa',
    label: '焦糖可可',
    shellTop: '#DFCBB9',
    shellMid: '#BF9F89',
    shellBevel: '#91715C',
    coreTint: 'rgba(232, 174, 116, 0.44)',
    coreDeep: '#C98A4F',
    swatch: '#BDA18D',
  },
];

const GRID_N = 8; // 8x8 quads = 128 triangles for silky concave dents & bulging flanks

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
        origX: rx,
        origY: ry,
        plasticX: rx,
        plasticY: ry,
        x: rx,
        y: ry,
        vx: 0,
        vy: 0,
      });
    }
  }
  return nodes;
}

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

function createVoronoiShell(): RigidShellPlate[] {
  // Organic plump bear-bun outer contour
  const contour: Array<{ x: number; y: number }> = [];
  const steps = 30;
  for (let i = 0; i < steps; i++) {
    const a = (Math.PI * 2 * i) / steps;
    const sinA = Math.sin(a);
    const cosA = Math.cos(a);
    const rx = 0.87;
    let ry = 0.77;
    const earL = Math.exp(-Math.pow((a - Math.PI * 1.28) * 3.8, 2)) * 0.14;
    const earR = Math.exp(-Math.pow((a - Math.PI * 1.72) * 3.8, 2)) * 0.14;
    const rBoost = 1 + earL + earR;
    if (sinA > 0.3) ry *= 0.94;
    contour.push({
      x: cosA * rx * rBoost,
      y: sinA * ry * rBoost + 0.04,
    });
  }

  // 32 Voronoi seeds arranged organically
  const seeds: Array<{ x: number; y: number; isEdge: boolean }> = [];
  const rings = [
    { r: 0.0, n: 1, edge: false },
    { r: 0.27, n: 6, edge: false },
    { r: 0.53, n: 11, edge: false },
    { r: 0.78, n: 14, edge: true },
  ];
  for (const ring of rings) {
    for (let i = 0; i < ring.n; i++) {
      const a =
        (Math.PI * 2 * i) / ring.n +
        ring.r * 1.85 +
        (Math.random() - 0.5) * 0.26;
      const rr = ring.r * (0.88 + Math.random() * 0.2);
      seeds.push({
        x: Math.cos(a) * rr * 0.86,
        y: Math.sin(a) * rr * 0.76 + 0.04,
        isEdge: ring.edge,
      });
    }
  }

  const plates: RigidShellPlate[] = [];
  for (let i = 0; i < seeds.length; i++) {
    const s = seeds[i];
    let cell = contour.map((p) => ({ ...p }));
    for (let j = 0; j < seeds.length; j++) {
      if (i === j) continue;
      const o = seeds[j];
      cell = clipPolygonHalfPlane(
        cell,
        (s.x + o.x) * 0.5,
        (s.y + o.y) * 0.5,
        o.x - s.x,
        o.y - s.y,
      );
      if (cell.length < 3) break;
    }
    if (cell.length < 3) continue;

    let cx = 0;
    let cy = 0;
    for (const p of cell) {
      cx += p.x;
      cy += p.y;
    }
    cx /= cell.length;
    cy /= cell.length;

    const rigidVerts = cell.map((p) => ({ dx: p.x - cx, dy: p.y - cy }));
    const subCracks = [0, 1, 2].map((k) => {
      const v = rigidVerts[(k * 2) % rigidVerts.length];
      return {
        x1: (Math.random() - 0.5) * 0.03,
        y1: (Math.random() - 0.5) * 0.03,
        x2: v.dx * 0.94,
        y2: v.dy * 0.94,
      };
    });

    plates.push({
      id: i,
      cx,
      cy,
      isEdge: s.isEdge,
      rigidVerts,
      state: 0,
      stress: 0,
      tiltRot: 0,
      zLift: 0,
      shiftX: 0,
      shiftY: 0,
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
 * Bilinear sample of deformed soft-body mesh at local coord (lx, ly in -1..1)
 */
function sampleMesh(
  nodes: MeshNode[],
  lx: number,
  ly: number,
): { x: number; y: number } {
  const gx = Math.max(0, Math.min(GRID_N - 0.001, (lx + 1) * 0.5 * GRID_N));
  const gy = Math.max(0, Math.min(GRID_N - 0.001, (ly + 1) * 0.5 * GRID_N));
  const c = Math.floor(gx);
  const r = Math.floor(gy);
  const tx = gx - c;
  const ty = gy - r;

  const stride = GRID_N + 1;
  const n00 = nodes[r * stride + c];
  const n10 = nodes[r * stride + c + 1];
  const n01 = nodes[(r + 1) * stride + c];
  const n11 = nodes[(r + 1) * stride + c + 1];

  return {
    x:
      (n00.x * (1 - tx) + n10.x * tx) * (1 - ty) +
      (n01.x * (1 - tx) + n11.x * tx) * ty,
    y:
      (n00.y * (1 - tx) + n10.y * tx) * (1 - ty) +
      (n01.y * (1 - tx) + n11.y * tx) * ty,
  };
}

/**
 * Sample anchor screen position, local surface rotation, and local mesh strain
 * for rigidly attaching a shell shard without stretching its vertices.
 */
function sampleRigidAnchor(
  nodes: MeshNode[],
  lx: number,
  ly: number,
  cx: number,
  cy: number,
  halfW: number,
  halfH: number,
): { x: number; y: number; rot: number; strain: number } {
  const eps = 0.06;
  const p0 = sampleMesh(nodes, lx, ly);
  const px = sampleMesh(nodes, Math.min(0.99, lx + eps), ly);
  const py = sampleMesh(nodes, lx, Math.min(0.99, ly + eps));

  const vxX = ((px.x - p0.x) / eps) * halfW;
  const vxY = ((px.y - p0.y) / eps) * halfH;
  const vyX = ((py.x - p0.x) / eps) * halfW;
  const vyY = ((py.y - p0.y) / eps) * halfH;

  // Local rotation angle from Jacobian polar decomposition approximation
  const rot = Math.atan2(vxY - vyX, vxX + vyY);

  // Measure local stretch/compression strain relative to undeformed basis
  const lenX = Math.hypot(vxX, vxY) / halfW;
  const lenY = Math.hypot(vyX, vyY) / halfH;
  const strain = Math.abs(lenX - 1) + Math.abs(lenY - 1);

  return {
    x: cx + p0.x * halfW,
    y: cy + p0.y * halfH,
    rot,
    strain,
  };
}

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

  const mx = (x0 + x1 + x2) / 3;
  const my = (y0 + y1 + y2) / 3;
  const expand = (x: number, y: number) => {
    const dx = x - mx;
    const dy = y - my;
    const len = Math.hypot(dx, dy) || 1;
    return [x + (dx / len) * 0.7, y + (dy / len) * 0.7];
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
    kneadTotal: 0, // Cumulative kneading intensity (drives plasticity & edge lifting)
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

  /** Restores pristine undeformed bear shape & coats a fresh seamless rigid shell */
  const handleRecoat = useCallback(() => {
    audio.unlock();
    audio.playOrbTap(3);
    haptics.trigger('medium');

    const sim = simRef.current;
    for (const n of sim.mesh) {
      n.plasticX = n.origX;
      n.plasticY = n.origY;
      n.vx = (n.origX - n.x) * 4;
      n.vy = (n.origY - n.y) * 4;
    }
    sim.plates = createVoronoiShell();
    sim.kneadTotal = 0;
    sim.recoatAnim = 1;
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
      const dt = Math.min((now - lastTime) / 1000, 0.036);
      lastTime = now;
      const sim = simRef.current;
      const curTheme = themeRef.current;

      ctx.clearRect(0, 0, width, height);

      const cx = width / 2;
      const cy = height / 2 - 14;
      const baseR = Math.min(width, height) * 0.36;
      const img = imgRef.current;
      const aspect = img ? img.width / img.height : 1.18;
      const halfW = baseR * 1.16;
      const halfH = halfW / aspect;

      const mesh = sim.mesh;
      const stride = GRID_N + 1;

      // ------------------------------------------------------------------
      // 1. SOFT-BODY PHYSICS:
      //    - Active Indentation + Volume-Preserving Outward Bulging (outer contour moves!)
      //    - Two-hand pinch/fold feel
      //    - Slow-Rising Viscoelastic Damping on release
      //    - Permanent Plasticity baked into (plasticX, plasticY)
      // ------------------------------------------------------------------
      const slowStiff = sim.recoatAnim > 0.05 ? 65 : 16; // Slow-rising PU foam!
      const slowDamp = sim.recoatAnim > 0.05 ? 7.0 : 6.4;

      // Compute pinch axis from finger toward center (for two-hand squeeze/bulge)
      const px = sim.pointerLocalX;
      const py = sim.pointerLocalY;
      const pLen = Math.hypot(px, py);
      const axisX = pLen > 0.08 ? -px / pLen : 0;
      const axisY = pLen > 0.08 ? -py / pLen : 1;
      const perpX = -axisY;
      const perpY = axisX;

      const dragDx = sim.pointerLocalX - sim.prevPointerLocalX;
      const dragDy = sim.pointerLocalY - sim.prevPointerLocalY;

      for (let i = 0; i < mesh.length; i++) {
        const n = mesh[i];

        // Slow-rising restoring force toward the node's PLASTIC rest pose
        let fx = (n.plasticX - n.x) * slowStiff;
        let fy = (n.plasticY - n.y) * slowStiff;

        if (sim.isPointerDown) {
          const dx = n.x - px;
          const dy = n.y - py;
          const dist = Math.hypot(dx, dy) || 0.001;

          // A) Direct concave indentation right under & around finger
          if (dist < 0.85) {
            const dentFalloff = Math.exp(-dist * dist * 4.2);
            // Push deeply inward toward center + follow finger drag
            fx += (axisX * 16 + dragDx * 115) * dentFalloff;
            fy += (axisY * 16 + dragDy * 115) * dentFalloff;
          }

          // B) Two-hand squeeze + Volume-Preserving Outward Bulge on BOTH perpendicular flanks!
          const alongAxis = n.x * axisX + n.y * axisY;
          const alongPerp = n.x * perpX + n.y * perpY;

          // Compress along the squeeze axis (both front & back fold slightly inward)
          const squeezeForce = -alongAxis * 6.8;
          // Bulge strongly outward along the perpendicular flanks so outer contour swells!
          const bulgeForce = alongPerp * 7.6;

          fx += axisX * squeezeForce + perpX * bulgeForce;
          fy += axisY * squeezeForce + perpY * bulgeForce;
        }

        n.vx = (n.vx + fx * dt) * Math.exp(-slowDamp * dt);
        n.vy = (n.vy + fy * dt) * Math.exp(-slowDamp * dt);
      }

      // Soft gel structural coupling (preserves smooth organic curvature, prevents mesh inversion)
      const structuralK = 42 * dt;
      for (let r = 0; r <= GRID_N; r++) {
        for (let c = 0; c <= GRID_N; c++) {
          const idx = r * stride + c;
          const a = mesh[idx];
          if (c < GRID_N) {
            const b = mesh[idx + 1];
            const restDx = b.plasticX - a.plasticX;
            const restDy = b.plasticY - a.plasticY;
            const ex = b.x - a.x - restDx;
            const ey = b.y - a.y - restDy;
            a.vx += ex * structuralK;
            a.vy += ey * structuralK;
            b.vx -= ex * structuralK;
            b.vy -= ey * structuralK;
          }
          if (r < GRID_N) {
            const b = mesh[idx + stride];
            const restDx = b.plasticX - a.plasticX;
            const restDy = b.plasticY - a.plasticY;
            const ex = b.x - a.x - restDx;
            const ey = b.y - a.y - restDy;
            a.vx += ex * structuralK;
            a.vy += ey * structuralK;
            b.vx -= ex * structuralK;
            b.vy -= ey * structuralK;
          }
        }
      }

      // Integrate positions & accumulate permanent PLASTICITY while kneading
      const plasticRate = sim.isPointerDown ? 0.55 * dt : 0;
      for (const n of mesh) {
        n.x += n.vx * dt;
        n.y += n.vy * dt;

        // Clamp live deformation safely so triangles never fold inside out
        n.x = Math.max(n.origX - 0.52, Math.min(n.origX + 0.52, n.x));
        n.y = Math.max(n.origY - 0.52, Math.min(n.origY + 0.52, n.y));

        if (plasticRate > 0) {
          const dispX = n.x - n.plasticX;
          const dispY = n.y - n.plasticY;
          const disp = Math.hypot(dispX, dispY);
          // Yield threshold: permanent plastic deformation accumulates when squeezed hard
          if (disp > 0.035) {
            n.plasticX += dispX * plasticRate;
            n.plasticY += dispY * plasticRate;
            // Keep permanent plasticity within organic lumpy limits
            n.plasticX = Math.max(
              n.origX - 0.34,
              Math.min(n.origX + 0.34, n.plasticX),
            );
            n.plasticY = Math.max(
              n.origY - 0.34,
              Math.min(n.origY + 0.34, n.plasticY),
            );
          }
        }
      }

      if (sim.isPointerDown) {
        sim.kneadTotal = Math.min(1, sim.kneadTotal + dt * 0.22);
      }

      sim.prevPointerLocalX += (sim.pointerLocalX - sim.prevPointerLocalX) * 0.3;
      sim.prevPointerLocalY += (sim.pointerLocalY - sim.prevPointerLocalY) * 0.3;

      if (sim.recoatAnim > 0) {
        sim.recoatAnim = Math.max(0, sim.recoatAnim - dt * 2.2);
      }

      // ------------------------------------------------------------------
      // 2. BOTTOM LAYER: HIGH-CONTRAST SATURATED SOFT PLASTIC CORE
      //    Rendered on the 8x8 deformable mesh + soft 3D core saturation glow
      // ------------------------------------------------------------------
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

        // Saturated glossy inner-filling shading (makes exposed cracks pop with rich contrast!)
        const coreCenter = sampleMesh(mesh, 0, 0.05);
        const ccx = cx + coreCenter.x * halfW;
        const ccy = cy + coreCenter.y * halfH;
        ctx.save();
        ctx.globalCompositeOperation = 'source-atop';
        const coreGrad = ctx.createRadialGradient(
          ccx - halfW * 0.2,
          ccy - halfH * 0.25,
          halfW * 0.1,
          ccx,
          ccy,
          halfW * 0.95,
        );
        coreGrad.addColorStop(0, 'rgba(255, 255, 255, 0.16)');
        coreGrad.addColorStop(0.55, curTheme.coreTint);
        coreGrad.addColorStop(1, curTheme.coreDeep);
        ctx.fillStyle = coreGrad;
        ctx.fillRect(0, 0, width, height);
        ctx.restore();
      }

      // ------------------------------------------------------------------
      // 3. FLOOR SHADOW BEHIND CORE (destination-over so core tint never bleeds into shadow)
      // ------------------------------------------------------------------
      const leftEdge = sampleMesh(mesh, -0.85, 0.2).x;
      const rightEdge = sampleMesh(mesh, 0.85, 0.2).x;
      const deformedSpanX = Math.max(0.6, (rightEdge - leftEdge) * 0.5);
      ctx.save();
      ctx.globalCompositeOperation = 'destination-over';
      ctx.fillStyle = 'rgba(116, 98, 158, 0.14)';
      ctx.beginPath();
      ctx.ellipse(
        cx,
        cy + halfH * 0.89,
        halfW * deformedSpanX * 0.92,
        halfH * 0.18,
        0,
        0,
        Math.PI * 2,
      );
      ctx.fill();
      ctx.restore();

      // ------------------------------------------------------------------
      // 4. TOP LAYER: STRICTLY RIGID VORONOI SHELL PLATES
      //    Each plate keeps immutable rigid geometry (no stretching!),
      //    following its mesh anchor center + local rotation.
      //    Mesh stretch naturally widens cracks; compression causes overlap & lift!
      // ------------------------------------------------------------------
      const activePlates: Array<{
        plate: RigidShellPlate;
        anchor: { x: number; y: number; rot: number; strain: number };
      }> = [];

      for (const p of sim.plates) {
        if (p.state === 2) continue;
        const anchor = sampleRigidAnchor(mesh, p.cx, p.cy, cx, cy, halfW, halfH);

        // Strain-driven organic cracking & progressive edge lifting!
        if (anchor.strain > 0.22 && sim.isPointerDown) {
          p.stress += anchor.strain * dt * 2.8;
          if (p.state === 0 && p.stress > 0.28) {
            p.state = 1;
            p.tiltRot = (Math.random() - 0.5) * 0.16;
            p.zLift = 1.5 + (p.isEdge ? 2.5 : 0.8);
          } else if (p.state === 1) {
            // Progressively lift & misalign edge plates as kneading increases
            const targetLift =
              (p.isEdge ? 6.5 : 3.2) * Math.min(1, p.stress + sim.kneadTotal * 0.7);
            p.zLift += (targetLift - p.zLift) * 0.12;
            p.shiftX += (p.cx * p.zLift * 1.15 - p.shiftX) * 0.1;
            p.shiftY += (p.cy * p.zLift * 1.15 - p.shiftY) * 0.1;

            // High cumulative stress on edge shards -> spontaneous pop-off!
            if (p.isEdge && p.stress > 1.45 && sim.kneadTotal > 0.45) {
              p.state = 2;
              p.fx = anchor.x + p.shiftX;
              p.fy = anchor.y + p.shiftY;
              p.vx = p.cx * 210 + (Math.random() - 0.5) * 90;
              p.vy = -100 - Math.random() * 110;
              p.vrot = (Math.random() - 0.5) * 10;
              p.alpha = 1;
              continue;
            }
          }
        }

        activePlates.push({ plate: p, anchor });
      }

      // Sort by zLift so lifted/tilted plates visibly overlap lower plates!
      activePlates.sort((a, b) => a.plate.zLift - b.plate.zLift);

      const shellOpacity = 0.96 - sim.recoatAnim * 0.35;
      for (const { plate: p, anchor } of activePlates) {
        const totalRot = anchor.rot + p.tiltRot;
        const drawX = anchor.x + p.shiftX;
        const drawY = anchor.y + p.shiftY;

        ctx.save();
        ctx.translate(drawX, drawY);
        ctx.rotate(totalRot);
        ctx.globalAlpha = shellOpacity;

        // Drop shadow onto core / underlying shards when lifted or cracked
        if (p.state === 1 || p.zLift > 0.5) {
          ctx.save();
          ctx.beginPath();
          p.rigidVerts.forEach((v, idx) => {
            const vx = v.dx * halfW;
            const vy = v.dy * halfH;
            if (idx === 0) ctx.moveTo(vx + 2, vy + 4 + p.zLift * 0.8);
            else ctx.lineTo(vx + 2, vy + 4 + p.zLift * 0.8);
          });
          ctx.closePath();
          ctx.fillStyle = 'rgba(60, 40, 56, 0.24)';
          ctx.fill();
          ctx.restore();
        }

        // Rigid 3D wax thickness bevel edge
        const bevelY = p.state === 1 ? 4.2 : 2.2;
        ctx.beginPath();
        p.rigidVerts.forEach((v, idx) => {
          const vx = v.dx * halfW;
          const vy = v.dy * halfH + bevelY;
          if (idx === 0) ctx.moveTo(vx, vy);
          else ctx.lineTo(vx, vy);
        });
        ctx.closePath();
        ctx.fillStyle = curTheme.shellBevel;
        ctx.fill();

        // Main rigid glossy opaque wax plate (NEVER stretched!)
        ctx.beginPath();
        p.rigidVerts.forEach((v, idx) => {
          const vx = v.dx * halfW;
          const vy = v.dy * halfH;
          if (idx === 0) ctx.moveTo(vx, vy);
          else ctx.lineTo(vx, vy);
        });
        ctx.closePath();

        const pGrad = ctx.createLinearGradient(
          -halfW * 0.24,
          -halfH * 0.24,
          halfW * 0.24,
          halfH * 0.24,
        );
        pGrad.addColorStop(0, curTheme.shellTop);
        pGrad.addColorStop(0.7, curTheme.shellMid);
        pGrad.addColorStop(1, curTheme.shellBevel);
        ctx.fillStyle = pGrad;
        ctx.fill();

        if (p.state === 1) {
          // Sharp fractured rim
          ctx.strokeStyle = 'rgba(72, 54, 68, 0.38)';
          ctx.lineWidth = 1.6;
          ctx.stroke();

          ctx.strokeStyle = 'rgba(255, 255, 255, 0.88)';
          ctx.lineWidth = 0.9;
          ctx.stroke();

          // Internal spiderweb cracks (rigidly rotating with plate)
          ctx.beginPath();
          for (const sc of p.subCracks) {
            ctx.moveTo(sc.x1 * halfW, sc.y1 * halfH);
            ctx.lineTo(sc.x2 * halfW, sc.y2 * halfH);
          }
          ctx.strokeStyle = 'rgba(72, 54, 68, 0.42)';
          ctx.lineWidth = 1.3;
          ctx.stroke();
        } else {
          // Subtle seamless wax border
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
          ctx.lineWidth = 0.55;
          ctx.stroke();
        }

        ctx.restore();
      }

      // ------------------------------------------------------------------
      // 5. DETACHED FALLING RIGID SHARDS (3D beveled wax plates)
      // ------------------------------------------------------------------
      for (const p of sim.plates) {
        if (p.state !== 2 || p.alpha <= 0.01) continue;
        p.vy += 780 * dt;
        p.fx += p.vx * dt;
        p.fy += p.vy * dt;
        p.rot += p.vrot * dt;
        p.alpha = Math.max(0, p.alpha - dt * 0.85);

        ctx.save();
        ctx.translate(p.fx, p.fy);
        ctx.rotate(p.rot);
        ctx.globalAlpha = p.alpha;

        ctx.beginPath();
        p.rigidVerts.forEach((v, idx) => {
          const vx = v.dx * halfW;
          const vy = v.dy * halfH + 4.5;
          if (idx === 0) ctx.moveTo(vx, vy);
          else ctx.lineTo(vx, vy);
        });
        ctx.closePath();
        ctx.fillStyle = curTheme.shellBevel;
        ctx.fill();

        ctx.beginPath();
        p.rigidVerts.forEach((v, idx) => {
          const vx = v.dx * halfW;
          const vy = v.dy * halfH;
          if (idx === 0) ctx.moveTo(vx, vy);
          else ctx.lineTo(vx, vy);
        });
        ctx.closePath();
        ctx.fillStyle = curTheme.shellTop;
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
        ctx.lineWidth = 1.1;
        ctx.stroke();
        ctx.restore();
      }

      // ------------------------------------------------------------------
      // 6. CRISP WAX CRUMBS
      // ------------------------------------------------------------------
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
    const baseR = Math.min(rect.width, rect.height) * 0.36;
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

    if (Math.hypot(lx, ly) > 1.25) return;

    // Immediate inward indentation + flanking bulge impulse on initial press!
    if (isInitialTap) {
      const pLen = Math.hypot(lx, ly);
      const ax = pLen > 0.08 ? -lx / pLen : 0;
      const ay = pLen > 0.08 ? -ly / pLen : 1;
      const px = -ay;
      const py = ax;

      for (const n of sim.mesh) {
        const d = Math.hypot(n.x - lx, n.y - ly);
        if (d < 0.78) {
          const k = (1 - d / 0.78) * 2.4;
          n.vx += ax * k;
          n.vy += ay * k;
        } else {
          // Outward volume-preserving bulge impulse on sides
          const alongPerp = n.x * px + n.y * py;
          n.vx += px * alongPerp * 1.25;
          n.vy += py * alongPerp * 1.25;
        }
      }
      audio.playSquish(0.75);
    }

    const now = performance.now();
    if (!isInitialTap && now - sim.lastCrackAt < 65) return;

    let crackedAny = false;
    const hitRadius = isInitialTap ? 0.44 : 0.32;

    for (const p of sim.plates) {
      if (p.state === 2) continue;
      // Check hit against current deformed anchor position
      const pos = sampleMesh(sim.mesh, p.cx, p.cy);
      const d = Math.hypot(pos.x - lx, pos.y - ly);
      if (d < hitRadius) {
        p.stress += isInitialTap ? 0.65 : 0.38;
        if (p.state === 0) {
          p.state = 1;
          p.tiltRot = (Math.random() - 0.5) * 0.18;
          p.zLift = 2.0 + (p.isEdge ? 2.6 : 0.8);
          p.shiftX = (pos.x - lx) * 8;
          p.shiftY = (pos.y - ly) * 8;
          crackedAny = true;
        } else if (p.state === 1 && p.stress > 1.15) {
          p.state = 2;
          p.fx = cx + pos.x * halfW + p.shiftX;
          p.fy = cy + pos.y * halfH + p.shiftY;
          p.vx = (pos.x - lx) * 260 + (Math.random() - 0.5) * 140;
          p.vy = -120 - Math.random() * 140;
          p.vrot = (Math.random() - 0.5) * 12;
          p.alpha = 1;
          crackedAny = true;
        }
      }
    }

    if (crackedAny) {
      sim.lastCrackAt = now;
      audio.playCrack(isInitialTap ? 1.1 : 0.82);
      haptics.trigger(isInitialTap ? 'medium' : 'light', 30);
      setCrackCount((c) => c + 1);
      updateProgress();

      for (let i = 0; i < 9; i++) {
        const a = Math.random() * Math.PI * 2;
        const spd = 75 + Math.random() * 185;
        sim.crumbs.push({
          x,
          y,
          vx: Math.cos(a) * spd,
          vy: Math.sin(a) * spd - 85,
          size: 3 + Math.random() * 4,
          rot: Math.random() * Math.PI,
          vrot: (Math.random() - 0.5) * 12,
          alpha: 0.95,
          color:
            i % 2 === 0
              ? themeRef.current.shellTop
              : themeRef.current.shellBevel,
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
            : '外殼全碎！繼續揉捏感受慢回彈塑性 ✨'}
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
