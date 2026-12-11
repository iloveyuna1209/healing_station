import { useCallback, useEffect, useRef, useState } from 'react';
import { Shuffle } from 'lucide-react';
import type { GameProps } from '../../core/types';

interface TangleNode {
  x: number;
  y: number;
  oldX: number;
  oldY: number;
  z: number;
  targetZ: number;
  lastClickAngle: number;
}

const NODE_COUNT = 16;

// Exact matte-clay pastel palette matching generated tangle-toy.png
const SEGMENT_COLORS = [
  { base: '#B4A6D6', shade: '#8E7EB5', hi: '#D7CEF0' }, // Lavender
  { base: '#9DB3CA', shade: '#7892AD', hi: '#C6D7E8' }, // Dusty Blue
  { base: '#A5BEB1', shade: '#7F9C8E', hi: '#CAE0D4' }, // Sage
  { base: '#E6DABB', shade: '#C4B591', hi: '#F7F0DF' }, // Buttercream
];

type PresetShape = 'infinity' | 'circle' | 'clover' | 'twist';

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
      // Classic lemniscate figure-8 pretzel
      const denom = 1 + Math.sin(t) * Math.sin(t);
      x = cx + (Math.cos(t) / denom) * scale * 1.45;
      y = cy + ((Math.sin(t) * Math.cos(t)) / denom) * scale * 1.35;
      z = Math.sin(t);
    } else if (shape === 'circle') {
      x = cx + Math.cos(t) * scale * 1.05;
      y = cy + Math.sin(t) * scale * 1.05;
      z = Math.sin(t * 2) * 0.4;
    } else if (shape === 'clover') {
      const r = scale * (0.85 + 0.36 * Math.cos(3 * t));
      x = cx + Math.cos(t) * r;
      y = cy + Math.sin(t) * r;
      z = Math.sin(3 * t);
    } else {
      // Organic random twist
      const r = scale * (0.78 + 0.42 * Math.sin(2 * t + 0.8));
      x = cx + Math.cos(t) * r + Math.sin(3 * t) * scale * 0.25;
      y = cy + Math.sin(t) * r + Math.cos(2 * t) * scale * 0.25;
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
    });
  }
  return nodes;
}

export default function TangleFidgetGame({ audio, haptics }: GameProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [twists, setTwists] = useState(0);
  const [activeShape, setActiveShape] = useState<PresetShape>('infinity');

  const simRef = useRef({
    nodes: [] as TangleNode[],
    segLen: 44,
    tubeRadius: 17,
    dragIndex: -1,
    pointerX: 0,
    pointerY: 0,
    width: 360,
    height: 500,
    lastClickAt: 0,
  });

  const applyShape = useCallback(
    (shape: PresetShape) => {
      const sim = simRef.current;
      const cx = sim.width / 2;
      const cy = sim.height / 2 - 8;
      const scale = Math.min(sim.width, sim.height) * 0.28;
      const next = generatePresetNodes(shape, cx, cy, scale);

      if (sim.nodes.length === NODE_COUNT) {
        // Smooth velocity nudge toward target shape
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
          rect.height / 2 - 8,
          scale,
        );
      }
    };

    resize();
    window.addEventListener('resize', resize);

    const loop = () => {
      const sim = simRef.current;
      const { nodes, width, height, segLen, tubeRadius } = sim;

      ctx.clearRect(0, 0, width, height);

      if (nodes.length === NODE_COUNT) {
        // 1. Verlet integration with soft damping
        const damping = 0.88;
        for (let i = 0; i < NODE_COUNT; i++) {
          const n = nodes[i];
          if (i === sim.dragIndex) {
            n.oldX = n.x;
            n.oldY = n.y;
            n.x += (sim.pointerX - n.x) * 0.52;
            n.y += (sim.pointerY - n.y) * 0.52;
            n.targetZ = 1.35; // Lift dragged segment smoothly on top
          } else {
            const vx = (n.x - n.oldX) * damping;
            const vy = (n.y - n.oldY) * damping;
            n.oldX = n.x;
            n.oldY = n.y;
            n.x += vx;
            n.y += vy;
            // Gentle return of z-order
            n.targetZ = Math.sin((i / NODE_COUNT) * Math.PI * 4) * 0.8;
          }
          n.z += (n.targetZ - n.z) * 0.12;
        }

        // 2. Iterative constraint solver (distance + smooth curvature + gentle bounds)
        const margin = tubeRadius + 16;
        for (let iter = 0; iter < 8; iter++) {
          // Fixed segment length along closed loop
          for (let i = 0; i < NODE_COUNT; i++) {
            const a = nodes[i];
            const b = nodes[(i + 1) % NODE_COUNT];
            const dx = b.x - a.x;
            const dy = b.y - a.y;
            const dist = Math.hypot(dx, dy) || 0.001;
            const diff = (dist - segLen) / dist;
            const ox = dx * diff * 0.5;
            const oy = dy * diff * 0.5;

            if (i !== sim.dragIndex) {
              a.x += ox;
              a.y += oy;
            }
            if ((i + 1) % NODE_COUNT !== sim.dragIndex) {
              b.x -= ox;
              b.y -= oy;
            }
          }

          // Soft bending constraint (keep Tangle arches smooth & plump like real 90° arcs)
          const minChord = segLen * 1.48;
          for (let i = 0; i < NODE_COUNT; i++) {
            const a = nodes[i];
            const c = nodes[(i + 2) % NODE_COUNT];
            const dx = c.x - a.x;
            const dy = c.y - a.y;
            const dist = Math.hypot(dx, dy) || 0.001;
            if (dist < minChord) {
              const push = ((minChord - dist) / dist) * 0.18;
              if (i !== sim.dragIndex) {
                a.x -= dx * push;
                a.y -= dy * push;
              }
              if ((i + 2) % NODE_COUNT !== sim.dragIndex) {
                c.x += dx * push;
                c.y += dy * push;
              }
            }
          }

          // Keep inside viewport bounds
          for (let i = 0; i < NODE_COUNT; i++) {
            const n = nodes[i];
            n.x = Math.max(margin, Math.min(width - margin, n.x));
            n.y = Math.max(margin, Math.min(height - margin, n.y));
          }
        }

        // 3. Detect joint rotation detents for crisp plastic click feedback
        if (sim.dragIndex !== -1) {
          const now = performance.now();
          if (now - sim.lastClickAt > 68) {
            for (let i = 0; i < NODE_COUNT; i++) {
              const prev = nodes[(i - 1 + NODE_COUNT) % NODE_COUNT];
              const curr = nodes[i];
              const next = nodes[(i + 1) % NODE_COUNT];
              const angle = Math.atan2(next.y - curr.y, next.x - curr.x) -
                Math.atan2(curr.y - prev.y, curr.x - prev.x);
              let delta = angle - curr.lastClickAngle;
              while (delta > Math.PI) delta -= Math.PI * 2;
              while (delta < -Math.PI) delta += Math.PI * 2;

              if (Math.abs(delta) > 0.48) {
                curr.lastClickAngle = angle;
                sim.lastClickAt = now;
                audio.playTangleClick((i % 4) - 1.5);
                haptics.trigger('tick', 40);
                setTwists((t) => t + 1);
                break;
              }
            }
          }
        }

        // 4. Build smooth quadratic midpoints & depth-sort segments
        const segments = Array.from({ length: NODE_COUNT }, (_, i) => {
          const prev = nodes[(i - 1 + NODE_COUNT) % NODE_COUNT];
          const curr = nodes[i];
          const next = nodes[(i + 1) % NODE_COUNT];
          const mx1 = (prev.x + curr.x) * 0.5;
          const my1 = (prev.y + curr.y) * 0.5;
          const mx2 = (curr.x + next.x) * 0.5;
          const my2 = (curr.y + next.y) * 0.5;
          return {
            i,
            mx1,
            my1,
            cx: curr.x,
            cy: curr.y,
            mx2,
            my2,
            z: curr.z,
            color: SEGMENT_COLORS[i % SEGMENT_COLORS.length],
          };
        }).sort((a, b) => a.z - b.z);

        // 5. Render each 2.5D matte-clay curved segment
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        for (const seg of segments) {
          // Soft ambient drop shadow
          ctx.save();
          ctx.beginPath();
          ctx.moveTo(seg.mx1, seg.my1 + 8);
          ctx.quadraticCurveTo(seg.cx, seg.cy + 8, seg.mx2, seg.my2 + 8);
          ctx.strokeStyle = 'rgba(70, 63, 87, 0.11)';
          ctx.lineWidth = tubeRadius * 2.02;
          ctx.stroke();

          // Outer shaded body (3D rim depth)
          ctx.beginPath();
          ctx.moveTo(seg.mx1, seg.my1);
          ctx.quadraticCurveTo(seg.cx, seg.cy, seg.mx2, seg.my2);
          ctx.strokeStyle = seg.color.shade;
          ctx.lineWidth = tubeRadius * 2;
          ctx.stroke();

          // Main matte pastel body slightly shifted up-left for 3D roundness
          ctx.beginPath();
          ctx.moveTo(seg.mx1 - 1.2, seg.my1 - 1.5);
          ctx.quadraticCurveTo(
            seg.cx - 1.2,
            seg.cy - 1.5,
            seg.mx2 - 1.2,
            seg.my2 - 1.5,
          );
          ctx.strokeStyle = seg.color.base;
          ctx.lineWidth = tubeRadius * 1.72;
          ctx.stroke();

          // Soft specular ridge highlight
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
          ctx.lineWidth = tubeRadius * 0.48;
          ctx.stroke();

          // Joint seam line at segment boundary (mx1, my1)
          const tx = seg.cx - seg.mx1;
          const ty = seg.cy - seg.my1;
          const tLen = Math.hypot(tx, ty) || 1;
          const nx = -ty / tLen;
          const ny = tx / tLen;

          ctx.globalAlpha = 0.28;
          ctx.strokeStyle = '#463F57';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(
            seg.mx1 - nx * tubeRadius * 0.88,
            seg.my1 - ny * tubeRadius * 0.88,
          );
          ctx.lineTo(
            seg.mx1 + nx * tubeRadius * 0.88,
            seg.my1 + ny * tubeRadius * 0.88,
          );
          ctx.stroke();
          ctx.restore();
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

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    audio.unlock();
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    const sim = simRef.current;
    sim.pointerX = x;
    sim.pointerY = y;

    // Pick closest node within generous touch radius
    let bestIdx = -1;
    let bestDist = sim.tubeRadius * 2.8;
    sim.nodes.forEach((n, idx) => {
      const d = Math.hypot(n.x - x, n.y - y);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = idx;
      }
    });

    if (bestIdx !== -1) {
      e.currentTarget.setPointerCapture(e.pointerId);
      sim.dragIndex = bestIdx;
      audio.playTangleClick(0);
      haptics.trigger('light');
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const sim = simRef.current;
    if (sim.dragIndex === -1) return;
    const rect = e.currentTarget.getBoundingClientRect();
    sim.pointerX = e.clientX - rect.left;
    sim.pointerY = e.clientY - rect.top;
  };

  const handlePointerUp = () => {
    simRef.current.dragIndex = -1;
  };

  return (
    <div className="relative h-full w-full flex flex-col justify-between">
      {/* Top Status */}
      <div className="relative z-10 flex items-center justify-center gap-2 pt-1 pointer-events-none">
        <span className="px-3.5 py-1 rounded-full bg-white/75 backdrop-blur-sm border border-[#E5DFEE] text-xs text-[#647387]">
          自由拖曳任意一節來扭轉
        </span>
        {twists > 0 && (
          <span className="px-2.5 py-1 rounded-full bg-[#EBF0F6] text-[11px] text-[#5B708A]">
            咔嗒 ×{twists}
          </span>
        )}
      </div>

      {/* Interactive Canvas */}
      <canvas
        ref={canvasRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        className="flex-1 w-full touch-none cursor-grab active:cursor-grabbing"
      />

      {/* Bottom Shape Presets */}
      <div className="relative z-10 flex items-center justify-center gap-2 pb-3 px-4">
        <div className="flex items-center gap-1.5 bg-white/80 backdrop-blur-md border border-[#E5DFEE] rounded-full p-1.5">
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
              className={`px-3 py-1.5 rounded-full text-xs transition-all active:scale-95 ${
                activeShape === item.id
                  ? 'bg-[#8FA3BC] text-white font-medium'
                  : 'text-[#6D6383] hover:bg-[#F4F1F8]'
              }`}
            >
              {item.label}
            </button>
          ))}

          <button
            type="button"
            onClick={() => applyShape('twist')}
            className="flex items-center gap-1 px-3 py-1.5 rounded-full text-xs text-[#6D6383] hover:bg-[#F4F1F8] active:scale-95 transition-all"
          >
            <Shuffle className="w-3.5 h-3.5" />
            <span>隨機</span>
          </button>
        </div>
      </div>
    </div>
  );
}
