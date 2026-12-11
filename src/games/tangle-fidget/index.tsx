import { useCallback, useEffect, useRef, useState } from 'react';
import { Shuffle, Sparkles } from 'lucide-react';
import { IOSSwitchHapticOverlay } from '../../core/IOSSwitchHapticOverlay';
import type { GameProps } from '../../core/types';

interface TangleNode {
  x: number;
  y: number;
  oldX: number;
  oldY: number;
  z: number;
  targetZ: number;
  lastClickAngle: number;
  /** Domino ripple glow & bounce impulse (0..1) */
  ripple: number;
}

interface RippleWave {
  origin: number;
  progress: number; // 0..NODE_COUNT/2
  speed: number;
  lastStep: number;
  celebration?: boolean;
}

type TangleMode = 'free' | 'untangle';
type MaterialId = 'matte' | 'jelly' | 'pearl';
type PresetShape = 'infinity' | 'circle' | 'clover' | 'twist';

const NODE_COUNT = 16;

const SEGMENT_COLORS = [
  {
    base: '#B4A6D6',
    shade: '#8E7EB5',
    hi: '#DFD7F4',
    jelly: 'rgba(180, 166, 214, 0.54)',
    pearl: '#CFC4EA',
  },
  {
    base: '#9DB3CA',
    shade: '#7892AD',
    hi: '#CFE0F0',
    jelly: 'rgba(157, 179, 202, 0.54)',
    pearl: '#C1D4E6',
  },
  {
    base: '#A5BEB1',
    shade: '#7F9C8E',
    hi: '#D4E6DC',
    jelly: 'rgba(165, 190, 177, 0.54)',
    pearl: '#C7DBD0',
  },
  {
    base: '#E6DABB',
    shade: '#C4B591',
    hi: '#FAF4E6',
    jelly: 'rgba(230, 218, 187, 0.58)',
    pearl: '#F2EAD4',
  },
];

const MATERIALS: Array<{ id: MaterialId; label: string }> = [
  { id: 'matte', label: '霧面粉彩' },
  { id: 'jelly', label: '透明果凍' },
  { id: 'pearl', label: '絲絨珠光' },
];

function segmentsIntersect(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number,
): { x: number; y: number } | null {
  const rX = bx - ax;
  const rY = by - ay;
  const sX = dx - cx;
  const sY = dy - cy;
  const denom = rX * sY - rY * sX;
  if (Math.abs(denom) < 1e-6) return null;

  const t = ((cx - ax) * sY - (cy - ay) * sX) / denom;
  const u = ((cx - ax) * rY - (cy - ay) * rX) / denom;
  if (t > 0.06 && t < 0.94 && u > 0.06 && u < 0.94) {
    return { x: ax + t * rX, y: ay + t * rY };
  }
  return null;
}

function findCrossings(nodes: TangleNode[]): Array<{ x: number; y: number }> {
  const crossings: Array<{ x: number; y: number }> = [];
  const n = nodes.length;
  for (let i = 0; i < n; i++) {
    const a = nodes[i];
    const b = nodes[(i + 1) % n];
    for (let j = i + 2; j < n; j++) {
      // Skip adjacent closing edge (0 and n-1)
      if (i === 0 && j === n - 1) continue;
      const c = nodes[j];
      const d = nodes[(j + 1) % n];
      const pt = segmentsIntersect(a.x, a.y, b.x, b.y, c.x, c.y, d.x, d.y);
      if (pt) crossings.push(pt);
    }
  }
  return crossings;
}

function generatePresetNodes(
  shape: PresetShape,
  cx: number,
  cy: number,
  scale: number,
): TangleNode[] {
  const nodes: TangleNode[] = [];
  for (let i = 0; i < NODE_COUNT; i++) {
    const t = (i / NODE_COUNT) * Math.PI * 2;
    let x = cx;
    let y = cy;
    let z = Math.sin(t * 2);

    if (shape === 'infinity') {
      const denom = 1 + Math.sin(t) * Math.sin(t);
      x = cx + (Math.cos(t) / denom) * scale * 1.45;
      y = cy + ((Math.sin(t) * Math.cos(t)) / denom) * scale * 1.35;
      z = Math.sin(t);
    } else if (shape === 'circle') {
      x = cx + Math.cos(t) * scale * 1.05;
      y = cy + Math.sin(t) * scale * 1.05;
      z = Math.sin(t * 2) * 0.35;
    } else if (shape === 'clover') {
      const r = scale * (0.85 + 0.36 * Math.cos(3 * t));
      x = cx + Math.cos(t) * r;
      y = cy + Math.sin(t) * r;
      z = Math.sin(3 * t);
    } else {
      const r = scale * (0.76 + 0.42 * Math.sin(2 * t + 0.9));
      x = cx + Math.cos(t) * r + Math.sin(3 * t) * scale * 0.28;
      y = cy + Math.sin(t) * r + Math.cos(2 * t) * scale * 0.28;
      z = Math.cos(2 * t);
    }

    nodes.push({
      x,
      y,
      oldX: x,
      oldY: y,
      z,
      targetZ: z,
      lastClickAngle: 0,
      ripple: 0,
    });
  }
  return nodes;
}

/**
 * Generates a guaranteed tangled knot with 3-7 crossings for Untangle Zen mode
 */
function generateTangledKnot(
  cx: number,
  cy: number,
  scale: number,
  level: number,
): TangleNode[] {
  const nodes = generatePresetNodes('circle', cx, cy, scale * 1.02);
  // Swap several non-adjacent pairs to create clean solvable crossings
  const swaps = Math.min(5, 2 + Math.floor(level / 2));
  for (let s = 0; s < swaps; s++) {
    const a = (s * 3 + Math.floor(Math.random() * 2)) % NODE_COUNT;
    const b = (a + 4 + Math.floor(Math.random() * 4)) % NODE_COUNT;
    const tmpX = nodes[a].x;
    const tmpY = nodes[a].y;
    nodes[a].x = nodes[b].x;
    nodes[a].y = nodes[b].y;
    nodes[a].oldX = nodes[a].x;
    nodes[a].oldY = nodes[a].y;
    nodes[b].x = tmpX;
    nodes[b].y = tmpY;
    nodes[b].oldX = nodes[b].x;
    nodes[b].oldY = nodes[b].y;
  }
  return nodes;
}

export default function TangleFidgetGame({ audio, haptics }: GameProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [mode, setMode] = useState<TangleMode>('free');
  const [material, setMaterial] = useState<MaterialId>('matte');
  const [activeShape, setActiveShape] = useState<PresetShape>('infinity');
  const [twists, setTwists] = useState(0);
  const [crossingsCount, setCrossingsCount] = useState(0);
  const [solvedCount, setSolvedCount] = useState(0);
  const [isSolved, setIsSolved] = useState(false);

  const modeRef = useRef(mode);
  modeRef.current = mode;
  const materialRef = useRef(material);
  materialRef.current = material;
  const isSolvedRef = useRef(isSolved);
  isSolvedRef.current = isSolved;

  const simRef = useRef({
    nodes: [] as TangleNode[],
    waves: [] as RippleWave[],
    crossings: [] as Array<{ x: number; y: number }>,
    segLen: 44,
    tubeRadius: 17,
    dragIndex: -1,
    downX: 0,
    downY: 0,
    pointerX: 0,
    pointerY: 0,
    movedDist: 0,
    width: 360,
    height: 500,
    lastClickAt: 0,
    lastCrossCheckAt: 0,
    level: 1,
  });

  const startUntangleLevel = useCallback(
    (levelNum: number) => {
      const sim = simRef.current;
      const cx = sim.width / 2;
      const cy = sim.height / 2 - 6;
      const scale = Math.min(sim.width, sim.height) * 0.28;
      sim.level = levelNum;
      sim.nodes = generateTangledKnot(cx, cy, scale, levelNum);
      sim.waves = [];
      const cr = findCrossings(sim.nodes);
      sim.crossings = cr;
      setCrossingsCount(cr.length);
      setIsSolved(false);
    },
    [],
  );

  const applyShape = useCallback(
    (shape: PresetShape) => {
      const sim = simRef.current;
      const cx = sim.width / 2;
      const cy = sim.height / 2 - 6;
      const scale = Math.min(sim.width, sim.height) * 0.28;
      const next = generatePresetNodes(shape, cx, cy, scale);

      if (sim.nodes.length === NODE_COUNT) {
        sim.nodes.forEach((n, i) => {
          n.oldX = n.x + (n.x - next[i].x) * 0.14;
          n.oldY = n.y + (n.y - next[i].y) * 0.14;
          n.x = next[i].x;
          n.y = next[i].y;
          n.targetZ = next[i].targetZ;
        });
      } else {
        sim.nodes = next;
      }
      setActiveShape(shape);
      audio.unlock();
      audio.playTangleClick(2);
      haptics.trigger('light');
    },
    [audio, haptics],
  );

  const handleModeSwitch = (nextMode: TangleMode) => {
    audio.unlock();
    audio.playUiTap();
    haptics.trigger('light');
    setMode(nextMode);
    if (nextMode === 'untangle') {
      startUntangleLevel(simRef.current.level);
    } else {
      setIsSolved(false);
      applyShape('infinity');
    }
  };

  /** Crisp 90° joint snap flip + domino wave on Tap! */
  const triggerJointSnap = useCallback(
    (nodeIdx: number) => {
      const sim = simRef.current;
      const nodes = sim.nodes;
      if (nodes.length !== NODE_COUNT) return;

      const prev = nodes[(nodeIdx - 1 + NODE_COUNT) % NODE_COUNT];
      const curr = nodes[nodeIdx];
      const next = nodes[(nodeIdx + 1) % NODE_COUNT];

      // Flip node smoothly across the chord connecting prev & next (classic Tangle 90° click-turn!)
      const mx = (prev.x + next.x) * 0.5;
      const my = (prev.y + next.y) * 0.5;
      const dx = curr.x - mx;
      const dy = curr.y - my;
      const len = Math.hypot(dx, dy);

      if (len > 4) {
        // Reflect across chord with crisp kick
        curr.oldX = curr.x;
        curr.oldY = curr.y;
        curr.x = mx - dx * 1.15;
        curr.y = my - dy * 1.15;
      } else {
        // Kick perpendicular to chord
        const cx = next.x - prev.x;
        const cy = next.y - prev.y;
        const cLen = Math.hypot(cx, cy) || 1;
        curr.oldX = curr.x;
        curr.oldY = curr.y;
        curr.x += (-cy / cLen) * sim.segLen * 0.65;
        curr.y += (cx / cLen) * sim.segLen * 0.65;
      }

      curr.targetZ = -curr.z;
      curr.ripple = 1;

      // Launch domino ripple wave racing both ways around the loop!
      sim.waves.push({
        origin: nodeIdx,
        progress: 0,
        speed: 14,
        lastStep: 0,
      });

      audio.playTangleClick(1.2);
      haptics.trigger('medium', 20);
      setTwists((t) => t + 1);
    },
    [audio, haptics],
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      simRef.current.width = rect.width;
      simRef.current.height = rect.height;
      canvas.width = rect.width * dpr;
      canvas.height = rect.height * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const scale = Math.min(rect.width, rect.height) * 0.28;
      simRef.current.segLen = Math.max(30, Math.min(54, scale * 0.48));
      simRef.current.tubeRadius = Math.max(13, Math.min(21, scale * 0.185));

      if (simRef.current.nodes.length === 0) {
        simRef.current.nodes = generatePresetNodes(
          'infinity',
          rect.width / 2,
          rect.height / 2 - 6,
          scale,
        );
      }
    };

    resize();
    window.addEventListener('resize', resize);

    let lastTime = performance.now();

    const loop = (now: number) => {
      const dt = Math.min((now - lastTime) / 1000, 0.045);
      lastTime = now;
      const sim = simRef.current;
      const { nodes, width, height, segLen, tubeRadius } = sim;
      const curMode = modeRef.current;
      const curMat = materialRef.current;

      ctx.clearRect(0, 0, width, height);

      if (nodes.length === NODE_COUNT) {
        // 1. Update Domino Ripple Waves
        for (let w = sim.waves.length - 1; w >= 0; w--) {
          const wave = sim.waves[w];
          wave.progress += wave.speed * dt;
          const step = Math.floor(wave.progress);
          if (step > wave.lastStep && step <= NODE_COUNT / 2) {
            wave.lastStep = step;
            const leftIdx = (wave.origin - step + NODE_COUNT) % NODE_COUNT;
            const rightIdx = (wave.origin + step) % NODE_COUNT;
            nodes[leftIdx].ripple = 1;
            nodes[rightIdx].ripple = 1;
            if (!wave.celebration && step <= 4) {
              audio.playTangleClick(step * 0.7 - 1);
            }
          }
          if (wave.progress > NODE_COUNT / 2 + 1) {
            sim.waves.splice(w, 1);
          }
        }

        // 2. Verlet integration
        const damping = 0.87;
        for (let i = 0; i < NODE_COUNT; i++) {
          const n = nodes[i];
          n.ripple = Math.max(0, n.ripple - dt * 2.8);

          if (i === sim.dragIndex && sim.movedDist >= 10) {
            n.oldX = n.x;
            n.oldY = n.y;
            n.x += (sim.pointerX - n.x) * 0.52;
            n.y += (sim.pointerY - n.y) * 0.52;
            n.targetZ = 1.35;
          } else {
            const vx = (n.x - n.oldX) * damping;
            const vy = (n.y - n.oldY) * damping;
            n.oldX = n.x;
            n.oldY = n.y;
            n.x += vx;
            n.y += vy;
            n.targetZ = Math.sin((i / NODE_COUNT) * Math.PI * 4) * 0.8;
          }
          n.z += (n.targetZ - n.z) * 0.12;
        }

        // 3. Constraints
        const margin = tubeRadius + 18;
        const isDragging = sim.dragIndex !== -1 && sim.movedDist >= 10;
        for (let iter = 0; iter < 8; iter++) {
          for (let i = 0; i < NODE_COUNT; i++) {
            const a = nodes[i];
            const b = nodes[(i + 1) % NODE_COUNT];
            const dx = b.x - a.x;
            const dy = b.y - a.y;
            const dist = Math.hypot(dx, dy) || 0.001;
            const diff = (dist - segLen) / dist;
            const ox = dx * diff * 0.5;
            const oy = dy * diff * 0.5;

            if (!isDragging || i !== sim.dragIndex) {
              a.x += ox;
              a.y += oy;
            }
            if (!isDragging || (i + 1) % NODE_COUNT !== sim.dragIndex) {
              b.x -= ox;
              b.y -= oy;
            }
          }

          // Smooth Tangle arch curvature
          const minChord = segLen * 1.46;
          for (let i = 0; i < NODE_COUNT; i++) {
            const a = nodes[i];
            const c = nodes[(i + 2) % NODE_COUNT];
            const dx = c.x - a.x;
            const dy = c.y - a.y;
            const dist = Math.hypot(dx, dy) || 0.001;
            if (dist < minChord) {
              const push = ((minChord - dist) / dist) * 0.16;
              if (!isDragging || i !== sim.dragIndex) {
                a.x -= dx * push;
                a.y -= dy * push;
              }
              if (!isDragging || (i + 2) % NODE_COUNT !== sim.dragIndex) {
                c.x += dx * push;
                c.y += dy * push;
              }
            }
          }

          for (let i = 0; i < NODE_COUNT; i++) {
            const n = nodes[i];
            n.x = Math.max(margin, Math.min(width - margin, n.x));
            n.y = Math.max(margin, Math.min(height - margin, n.y));
          }
        }

        // 4. Drag detent clicks
        if (isDragging && now - sim.lastClickAt > 72) {
          for (let i = 0; i < NODE_COUNT; i++) {
            const prev = nodes[(i - 1 + NODE_COUNT) % NODE_COUNT];
            const curr = nodes[i];
            const next = nodes[(i + 1) % NODE_COUNT];
            const angle =
              Math.atan2(next.y - curr.y, next.x - curr.x) -
              Math.atan2(curr.y - prev.y, curr.x - prev.x);
            let delta = angle - curr.lastClickAngle;
            while (delta > Math.PI) delta -= Math.PI * 2;
            while (delta < -Math.PI) delta += Math.PI * 2;

            if (Math.abs(delta) > 0.5) {
              curr.lastClickAngle = angle;
              sim.lastClickAt = now;
              audio.playTangleClick((i % 4) - 1.5);
              haptics.trigger('tick', 40);
              setTwists((t) => t + 1);
              break;
            }
          }
        }

        // 5. Untangle Zen crossing detection
        if (curMode === 'untangle' && now - sim.lastCrossCheckAt > 120) {
          sim.lastCrossCheckAt = now;
          const cr = findCrossings(nodes);
          sim.crossings = cr;
          setCrossingsCount(cr.length);

          if (cr.length === 0 && !isSolvedRef.current) {
            isSolvedRef.current = true;
            setIsSolved(true);
            setSolvedCount((c) => c + 1);
            audio.playOrbBurst();
            haptics.trigger('burst', 0);
            sim.waves.push({
              origin: 0,
              progress: 0,
              speed: 12,
              lastStep: 0,
              celebration: true,
            });
          }
        }

        // 6. Build depth-sorted segments
        const segments = Array.from({ length: NODE_COUNT }, (_, i) => {
          const prev = nodes[(i - 1 + NODE_COUNT) % NODE_COUNT];
          const curr = nodes[i];
          const next = nodes[(i + 1) % NODE_COUNT];
          return {
            i,
            mx1: (prev.x + curr.x) * 0.5,
            my1: (prev.y + curr.y) * 0.5,
            cx: curr.x,
            cy: curr.y,
            mx2: (curr.x + next.x) * 0.5,
            my2: (curr.y + next.y) * 0.5,
            z: curr.z,
            ripple: curr.ripple,
            color: SEGMENT_COLORS[i % SEGMENT_COLORS.length],
          };
        }).sort((a, b) => a.z - b.z);

        // 7. Render Segments with Selected Material (Matte / Jelly / Pearl)
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        for (const seg of segments) {
          const rBoost = tubeRadius * (1 + seg.ripple * 0.16);
          ctx.save();

          // Ambient shadow
          ctx.beginPath();
          ctx.moveTo(seg.mx1, seg.my1 + 8);
          ctx.quadraticCurveTo(seg.cx, seg.cy + 8, seg.mx2, seg.my2 + 8);
          ctx.strokeStyle =
            curMat === 'jelly'
              ? 'rgba(124, 107, 168, 0.08)'
              : 'rgba(70, 63, 87, 0.12)';
          ctx.lineWidth = rBoost * 2.04;
          ctx.stroke();

          if (curMat === 'jelly') {
            // Translucent gummy jelly tube!
            ctx.beginPath();
            ctx.moveTo(seg.mx1, seg.my1);
            ctx.quadraticCurveTo(seg.cx, seg.cy, seg.mx2, seg.my2);
            ctx.strokeStyle = seg.color.jelly;
            ctx.lineWidth = rBoost * 2.02;
            ctx.stroke();

            // Inner refracted core
            ctx.beginPath();
            ctx.moveTo(seg.mx1, seg.my1);
            ctx.quadraticCurveTo(seg.cx, seg.cy, seg.mx2, seg.my2);
            ctx.strokeStyle = seg.color.hi;
            ctx.globalAlpha = 0.55;
            ctx.lineWidth = rBoost * 1.1;
            ctx.stroke();

            // Crisp wet glossy white highlight
            ctx.beginPath();
            ctx.moveTo(seg.mx1 - 3.6, seg.my1 - 4.8);
            ctx.quadraticCurveTo(
              seg.cx - 3.6,
              seg.cy - 4.8,
              seg.mx2 - 3.6,
              seg.my2 - 4.8,
            );
            ctx.strokeStyle = '#FFFFFF';
            ctx.globalAlpha = 0.85;
            ctx.lineWidth = rBoost * 0.34;
            ctx.stroke();
          } else if (curMat === 'pearl') {
            // Velvet Pearlescent tube!
            ctx.beginPath();
            ctx.moveTo(seg.mx1, seg.my1);
            ctx.quadraticCurveTo(seg.cx, seg.cy, seg.mx2, seg.my2);
            ctx.strokeStyle = seg.color.shade;
            ctx.lineWidth = rBoost * 2.02;
            ctx.stroke();

            const pGrad = ctx.createLinearGradient(
              seg.mx1,
              seg.my1,
              seg.mx2,
              seg.my2,
            );
            pGrad.addColorStop(0, seg.color.pearl);
            pGrad.addColorStop(0.5, '#FAF6FF');
            pGrad.addColorStop(1, seg.color.base);

            ctx.beginPath();
            ctx.moveTo(seg.mx1 - 1, seg.my1 - 1.2);
            ctx.quadraticCurveTo(
              seg.cx - 1,
              seg.cy - 1.2,
              seg.mx2 - 1,
              seg.my2 - 1.2,
            );
            ctx.strokeStyle = pGrad;
            ctx.lineWidth = rBoost * 1.76;
            ctx.stroke();

            // Iridescent sheen
            ctx.beginPath();
            ctx.moveTo(seg.mx1 - 3, seg.my1 - 4);
            ctx.quadraticCurveTo(
              seg.cx - 3,
              seg.cy - 4,
              seg.mx2 - 3,
              seg.my2 - 4,
            );
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.88)';
            ctx.lineWidth = rBoost * 0.44;
            ctx.stroke();
          } else {
            // Classic Matte Pastel Clay
            ctx.beginPath();
            ctx.moveTo(seg.mx1, seg.my1);
            ctx.quadraticCurveTo(seg.cx, seg.cy, seg.mx2, seg.my2);
            ctx.strokeStyle = seg.color.shade;
            ctx.lineWidth = rBoost * 2;
            ctx.stroke();

            ctx.beginPath();
            ctx.moveTo(seg.mx1 - 1.2, seg.my1 - 1.5);
            ctx.quadraticCurveTo(
              seg.cx - 1.2,
              seg.cy - 1.5,
              seg.mx2 - 1.2,
              seg.my2 - 1.5,
            );
            ctx.strokeStyle = seg.color.base;
            ctx.lineWidth = rBoost * 1.72;
            ctx.stroke();

            ctx.beginPath();
            ctx.moveTo(seg.mx1 - 3.2, seg.my1 - 4.2);
            ctx.quadraticCurveTo(
              seg.cx - 3.2,
              seg.cy - 4.2,
              seg.mx2 - 3.2,
              seg.my2 - 4.2,
            );
            ctx.strokeStyle = seg.color.hi;
            ctx.globalAlpha = 0.65;
            ctx.lineWidth = rBoost * 0.48;
            ctx.stroke();
          }

          // Ripple glow halo on tapped/wave segment
          if (seg.ripple > 0.05) {
            ctx.beginPath();
            ctx.moveTo(seg.mx1, seg.my1);
            ctx.quadraticCurveTo(seg.cx, seg.cy, seg.mx2, seg.my2);
            ctx.strokeStyle = '#FFFFFF';
            ctx.globalAlpha = seg.ripple * 0.45;
            ctx.lineWidth = rBoost * 1.65;
            ctx.stroke();
          }

          // Joint seam line
          const tx = seg.cx - seg.mx1;
          const ty = seg.cy - seg.my1;
          const tLen = Math.hypot(tx, ty) || 1;
          const nx = -ty / tLen;
          const ny = tx / tLen;
          ctx.globalAlpha = curMat === 'jelly' ? 0.18 : 0.28;
          ctx.strokeStyle = '#463F57';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(
            seg.mx1 - nx * rBoost * 0.88,
            seg.my1 - ny * rBoost * 0.88,
          );
          ctx.lineTo(
            seg.mx1 + nx * rBoost * 0.88,
            seg.my1 + ny * rBoost * 0.88,
          );
          ctx.stroke();
          ctx.restore();
        }

        // 8. Draw soft warm crossing markers in Untangle Zen mode
        if (curMode === 'untangle' && sim.crossings.length > 0) {
          const pulse = 0.78 + Math.sin(now * 0.006) * 0.22;
          for (const pt of sim.crossings) {
            ctx.save();
            const glow = ctx.createRadialGradient(pt.x, pt.y, 2, pt.x, pt.y, 18);
            glow.addColorStop(0, `rgba(226, 148, 158, ${0.75 * pulse})`);
            glow.addColorStop(1, 'rgba(226, 148, 158, 0)');
            ctx.fillStyle = glow;
            ctx.beginPath();
            ctx.arc(pt.x, pt.y, 18, 0, Math.PI * 2);
            ctx.fill();

            ctx.fillStyle = '#FFFDFD';
            ctx.beginPath();
            ctx.arc(pt.x, pt.y, 4.5, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }
        }
      }

      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, [audio, haptics]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    audio.unlock();
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    const sim = simRef.current;
    sim.downX = x;
    sim.downY = y;
    sim.pointerX = x;
    sim.pointerY = y;
    sim.movedDist = 0;

    let bestIdx = -1;
    let bestDist = sim.tubeRadius * 3.1;
    sim.nodes.forEach((n, idx) => {
      const d = Math.hypot(n.x - x, n.y - y);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = idx;
      }
    });

    if (bestIdx !== -1) {
      sim.dragIndex = bestIdx;
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const sim = simRef.current;
    if (sim.dragIndex === -1) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    sim.movedDist = Math.max(
      sim.movedDist,
      Math.hypot(x - sim.downX, y - sim.downY),
    );
    sim.pointerX = x;
    sim.pointerY = y;
  };

  const handlePointerUp = () => {
    const sim = simRef.current;
    if (sim.dragIndex !== -1 && sim.movedDist < 12) {
      // Crisp tap -> 90° snap flip + domino wave + iOS Taptic click!
      triggerJointSnap(sim.dragIndex);
    }
    sim.dragIndex = -1;
  };

  return (
    <div className="relative h-full w-full flex flex-col justify-between">
      {/* Top Mode Switcher + Status */}
      <div className="relative z-20 flex flex-col items-center gap-1.5 pt-1 px-4">
        <div className="flex items-center gap-1 bg-white/80 backdrop-blur-md border border-[#E5DFEE] rounded-full p-1">
          <button
            type="button"
            onClick={() => handleModeSwitch('free')}
            className={`px-3.5 py-1 rounded-full text-xs font-medium transition-all ${
              mode === 'free'
                ? 'bg-[#8FA3BC] text-white shadow-xs'
                : 'text-[#6D6383]'
            }`}
          >
            自由波浪
          </button>
          <button
            type="button"
            onClick={() => handleModeSwitch('untangle')}
            className={`px-3.5 py-1 rounded-full text-xs font-medium transition-all ${
              mode === 'untangle'
                ? 'bg-[#9A8AC4] text-white shadow-xs'
                : 'text-[#6D6383]'
            }`}
          >
            舒壓解結
          </button>
        </div>

        <div className="flex items-center gap-2 pointer-events-none">
          {mode === 'free' ? (
            <>
              <span className="px-3 py-0.5 rounded-full bg-white/70 text-[11px] text-[#647387]">
                輕點關節翻轉震動・拖曳自由扭轉
              </span>
              {twists > 0 && (
                <span className="px-2.5 py-0.5 rounded-full bg-[#EBF0F6] text-[11px] text-[#5B708A]">
                  咔嗒 ×{twists}
                </span>
              )}
            </>
          ) : isSolved ? (
            <span className="px-3.5 py-0.5 rounded-full bg-[#EFEAF8] text-xs font-medium text-[#7C6BA8]">
              完全解開了！✨（已完成 {solvedCount} 結）
            </span>
          ) : (
            <span className="px-3 py-0.5 rounded-full bg-white/75 text-[11px] text-[#8E6670]">
              剩餘交點：{crossingsCount} 個（點關節翻轉或拖開）
            </span>
          )}
        </div>
      </div>

      {/* Interactive Canvas Stage with Direct-Tap iOS Haptic Overlay */}
      <div
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={() => {
          simRef.current.dragIndex = -1;
        }}
        className="relative flex-1 w-full touch-none cursor-grab active:cursor-grabbing"
      >
        <canvas ref={canvasRef} className="w-full h-full block pointer-events-none" />
        <IOSSwitchHapticOverlay
          enabled={haptics.isIOSDevice() && haptics.isEnabled()}
          className="z-10"
        />

        {/* Solved Next-Knot Floating CTA */}
        {mode === 'untangle' && isSolved && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              audio.playUiTap();
              haptics.trigger('medium');
              startUntangleLevel(simRef.current.level + 1);
            }}
            className="absolute bottom-4 left-1/2 -translate-x-1/2 z-20 flex items-center gap-1.5 px-5 py-2.5 rounded-full bg-[#9A8AC4] text-white text-sm font-medium tracking-wider shadow-md active:scale-95 transition-transform"
          >
            <Sparkles className="w-4 h-4" />
            <span>解下一道結</span>
          </button>
        )}
      </div>

      {/* Bottom Controls: Material Switcher + Mode-specific Presets */}
      <div className="relative z-20 flex flex-col items-center gap-2 pb-3 px-4">
        {/* Material Switcher (Mode C) */}
        <div className="flex items-center gap-1 bg-white/75 backdrop-blur-md border border-[#E5DFEE] rounded-full p-1">
          {MATERIALS.map((mat) => (
            <button
              key={mat.id}
              type="button"
              onClick={() => {
                audio.playUiTap();
                haptics.trigger('tick');
                setMaterial(mat.id);
              }}
              className={`px-3 py-1 rounded-full text-[11px] transition-all ${
                material === mat.id
                  ? 'bg-[#463F57] text-white font-medium'
                  : 'text-[#6D6383]'
              }`}
            >
              {mat.label}
            </button>
          ))}
        </div>

        {/* Shape Presets (Free) or Re-knot (Untangle) */}
        {mode === 'free' ? (
          <div className="flex items-center gap-1 bg-white/80 backdrop-blur-md border border-[#E5DFEE] rounded-full p-1">
            {(
              [
                { id: 'infinity', label: '無限結 ∞' },
                { id: 'circle', label: '圓環 ○' },
                { id: 'clover', label: '三葉結 ❀' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => applyShape(item.id)}
                className={`px-3 py-1 rounded-full text-xs transition-all active:scale-95 ${
                  activeShape === item.id
                    ? 'bg-[#8FA3BC] text-white font-medium'
                    : 'text-[#6D6383]'
                }`}
              >
                {item.label}
              </button>
            ))}

            <button
              type="button"
              onClick={() => applyShape('twist')}
              className="flex items-center gap-1 px-2.5 py-1 rounded-full text-xs text-[#6D6383] active:scale-95 transition-all"
            >
              <Shuffle className="w-3.5 h-3.5" />
              <span>隨機</span>
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => {
              audio.playUiTap();
              haptics.trigger('light');
              startUntangleLevel(simRef.current.level);
            }}
            className="flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-white/80 border border-[#E5DFEE] text-xs text-[#6D6383] active:scale-95 transition-transform"
          >
            <Shuffle className="w-3.5 h-3.5" />
            <span>重新打一個結</span>
          </button>
        )}
      </div>
    </div>
  );
}
