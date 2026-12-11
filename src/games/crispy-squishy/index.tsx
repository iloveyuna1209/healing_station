import { useCallback, useEffect, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { assetUrl } from '../../core/assets';
import { IOSSwitchHapticOverlay } from '../../core/IOSSwitchHapticOverlay';
import type { GameProps } from '../../core/types';

interface GlazeShard {
  id: number;
  /** Normalized coordinates relative to squishy center (-1..1) */
  nx: number;
  ny: number;
  poly: Array<{ x: number; y: number }>;
  /** 0 = intact, 1 = cracked, 2 = detached */
  state: 0 | 1 | 2;
  /** Falling physics when detached */
  fx: number;
  fy: number;
  vx: number;
  vy: number;
  rot: number;
  vrot: number;
  alpha: number;
  crackLines: Array<{ x1: number; y1: number; x2: number; y2: number }>;
}

interface Crumb {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  color: string;
}

interface GlazeTheme {
  id: string;
  label: string;
  fill: string;
  highlight: string;
  stroke: string;
  swatch: string;
}

const GLAZE_THEMES: GlazeTheme[] = [
  {
    id: 'cream',
    label: '原味糖霜',
    fill: 'rgba(255, 250, 244, 0.56)',
    highlight: 'rgba(255, 255, 255, 0.72)',
    stroke: 'rgba(214, 198, 192, 0.78)',
    swatch: '#F7EFE6',
  },
  {
    id: 'lavender',
    label: '薰衣草蜜',
    fill: 'rgba(218, 206, 242, 0.58)',
    highlight: 'rgba(255, 255, 255, 0.7)',
    stroke: 'rgba(164, 146, 204, 0.78)',
    swatch: '#D4C7EC',
  },
  {
    id: 'berry',
    label: '莓果奶蓋',
    fill: 'rgba(237, 204, 215, 0.58)',
    highlight: 'rgba(255, 255, 255, 0.7)',
    stroke: 'rgba(198, 152, 168, 0.78)',
    swatch: '#E5C0CC',
  },
  {
    id: 'matcha',
    label: '薄荷青苔',
    fill: 'rgba(202, 224, 212, 0.56)',
    highlight: 'rgba(255, 255, 255, 0.68)',
    stroke: 'rgba(146, 178, 161, 0.78)',
    swatch: '#BDD4C7',
  },
];

function createGlazeShards(): GlazeShard[] {
  const shards: GlazeShard[] = [];
  let id = 0;

  // Arrange organic polygonal plates in concentric rings over the squishy body
  const rings = [
    { r: 0.0, count: 1, radius: 0.24 },
    { r: 0.34, count: 7, radius: 0.23 },
    { r: 0.65, count: 12, radius: 0.21 },
    { r: 0.86, count: 10, radius: 0.16 },
  ];

  for (const ring of rings) {
    for (let i = 0; i < ring.count; i++) {
      const angle =
        (Math.PI * 2 * i) / ring.count + (ring.r > 0 ? ring.r * 1.4 : 0);
      const nx = Math.cos(angle) * ring.r * 0.96;
      const ny = Math.sin(angle) * ring.r * 0.8 + 0.05;

      // Skip area outside rounded bun silhouette
      if (nx * nx + (ny - 0.04) * (ny - 0.04) * 1.25 > 0.92) continue;

      const sides = 5 + Math.floor(Math.random() * 2);
      const poly: Array<{ x: number; y: number }> = [];
      for (let s = 0; s < sides; s++) {
        const a = (Math.PI * 2 * s) / sides + (Math.random() - 0.5) * 0.32;
        const rad = ring.radius * (0.78 + Math.random() * 0.34);
        poly.push({
          x: nx + Math.cos(a) * rad,
          y: ny + Math.sin(a) * rad * 0.88,
        });
      }

      const crackLines = Array.from({ length: 2 }).map(() => {
        const a1 = Math.random() * Math.PI * 2;
        const a2 = a1 + Math.PI * (0.65 + Math.random() * 0.7);
        return {
          x1: nx + Math.cos(a1) * ring.radius * 0.72,
          y1: ny + Math.sin(a1) * ring.radius * 0.62,
          x2: nx + Math.cos(a2) * ring.radius * 0.72,
          y2: ny + Math.sin(a2) * ring.radius * 0.62,
        };
      });

      shards.push({
        id: id++,
        nx,
        ny,
        poly,
        state: 0,
        fx: 0,
        fy: 0,
        vx: 0,
        vy: 0,
        rot: 0,
        vrot: 0,
        alpha: 1,
        crackLines,
      });
    }
  }

  return shards;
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
    shards: createGlazeShards(),
    crumbs: [] as Crumb[],
    // Soft-body spring deformation
    scaleX: 1,
    scaleY: 1,
    velX: 0,
    velY: 0,
    offsetX: 0,
    offsetY: 0,
    offVelX: 0,
    offVelY: 0,
    isPointerDown: false,
    pointerX: 0,
    pointerY: 0,
    lastCrackAt: 0,
    recoatAnim: 0, // 0..1 when re-dipping
  });

  const updateProgress = useCallback(() => {
    const shards = simRef.current.shards;
    const intactWeight = shards.reduce(
      (acc, s) => acc + (s.state === 0 ? 1 : s.state === 1 ? 0.45 : 0),
      0,
    );
    setIntactPct(Math.round((intactWeight / shards.length) * 100));
  }, []);

  const handleRecoat = useCallback(() => {
    audio.unlock();
    audio.playOrbTap(3);
    haptics.trigger('medium');
    simRef.current.shards = createGlazeShards();
    simRef.current.recoatAnim = 1;
    simRef.current.velY = -1.6;
    simRef.current.velX = 1.6;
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
      const dt = Math.min((now - lastTime) / 1000, 0.045);
      lastTime = now;
      const sim = simRef.current;
      const curTheme = themeRef.current;

      ctx.clearRect(0, 0, width, height);

      const cx = width / 2;
      const cy = height / 2 - 14;
      const baseR = Math.min(width, height) * 0.34;

      // Spring-back soft body physics
      const targetScaleX = sim.isPointerDown ? 1.12 : 1;
      const targetScaleY = sim.isPointerDown ? 0.88 : 1;
      const stiffness = 190;
      const damping = 9.5;

      sim.velX =
        (sim.velX + (targetScaleX - sim.scaleX) * stiffness * dt) *
        Math.exp(-damping * dt);
      sim.velY =
        (sim.velY + (targetScaleY - sim.scaleY) * stiffness * dt) *
        Math.exp(-damping * dt);
      sim.scaleX += sim.velX * dt;
      sim.scaleY += sim.velY * dt;

      const targetOffX = sim.isPointerDown
        ? Math.max(-22, Math.min(22, (sim.pointerX - cx) * 0.14))
        : 0;
      const targetOffY = sim.isPointerDown
        ? Math.max(-18, Math.min(24, (sim.pointerY - cy) * 0.14 + 8))
        : 0;

      sim.offVelX =
        (sim.offVelX + (targetOffX - sim.offsetX) * 160 * dt) *
        Math.exp(-10 * dt);
      sim.offVelY =
        (sim.offVelY + (targetOffY - sim.offsetY) * 160 * dt) *
        Math.exp(-10 * dt);
      sim.offsetX += sim.offVelX * dt;
      sim.offsetY += sim.offVelY * dt;

      if (sim.recoatAnim > 0) {
        sim.recoatAnim = Math.max(0, sim.recoatAnim - dt * 2.4);
      }

      // Soft floor shadow
      ctx.save();
      ctx.fillStyle = 'rgba(124, 107, 168, 0.13)';
      ctx.beginPath();
      ctx.ellipse(
        cx + sim.offsetX * 0.4,
        cy + baseR * 0.92,
        baseR * 0.92 * sim.scaleX,
        baseR * 0.22,
        0,
        0,
        Math.PI * 2,
      );
      ctx.fill();
      ctx.restore();

      // Draw squishy bear sprite with soft-body deformation
      ctx.save();
      ctx.translate(cx + sim.offsetX, cy + sim.offsetY);
      ctx.scale(sim.scaleX, sim.scaleY);

      const img = imgRef.current;
      if (img) {
        const aspect = img.width / img.height;
        const drawW = baseR * 2.35;
        const drawH = drawW / aspect;
        ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
      } else {
        ctx.fillStyle = '#E8D3DD';
        ctx.beginPath();
        ctx.ellipse(0, 0, baseR, baseR * 0.85, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      // Draw intact & cracked glaze shards attached to the deformed squishy
      const glazeAlpha = 1 - sim.recoatAnim * 0.5;
      for (const s of sim.shards) {
        if (s.state === 2) continue;
        ctx.save();
        ctx.globalAlpha = glazeAlpha;
        ctx.beginPath();
        s.poly.forEach((pt, idx) => {
          const px = pt.x * baseR * 0.98;
          const py = pt.y * baseR * 0.95;
          if (idx === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        });
        ctx.closePath();

        ctx.fillStyle = curTheme.fill;
        ctx.fill();
        ctx.strokeStyle =
          s.state === 1 ? 'rgba(255, 255, 255, 0.95)' : curTheme.stroke;
        ctx.lineWidth = s.state === 1 ? 1.8 : 0.9;
        ctx.stroke();

        // Extra crisp crack lines when state === 1
        if (s.state === 1) {
          ctx.beginPath();
          for (const ln of s.crackLines) {
            ctx.moveTo(ln.x1 * baseR * 0.98, ln.y1 * baseR * 0.95);
            ctx.lineTo(ln.x2 * baseR * 0.98, ln.y2 * baseR * 0.95);
          }
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
          ctx.lineWidth = 1.6;
          ctx.stroke();
        }
        ctx.restore();
      }

      // Glossy sugar-glaze top sheen when mostly intact
      if (intactPct > 15) {
        ctx.save();
        ctx.globalAlpha = (intactPct / 100) * 0.5;
        ctx.fillStyle = curTheme.highlight;
        ctx.beginPath();
        ctx.ellipse(
          -baseR * 0.34,
          -baseR * 0.38,
          baseR * 0.28,
          baseR * 0.13,
          -0.45,
          0,
          Math.PI * 2,
        );
        ctx.fill();
        ctx.restore();
      }
      ctx.restore();

      // Draw detached falling glaze shards (world coordinates)
      for (const s of sim.shards) {
        if (s.state !== 2 || s.alpha <= 0.01) continue;
        s.vy += 620 * dt;
        s.fx += s.vx * dt;
        s.fy += s.vy * dt;
        s.rot += s.vrot * dt;
        s.alpha = Math.max(0, s.alpha - dt * 0.95);

        ctx.save();
        ctx.translate(s.fx, s.fy);
        ctx.rotate(s.rot);
        ctx.globalAlpha = s.alpha;
        ctx.beginPath();
        s.poly.forEach((pt, idx) => {
          const px = (pt.x - s.nx) * baseR * 0.95;
          const py = (pt.y - s.ny) * baseR * 0.95;
          if (idx === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        });
        ctx.closePath();
        ctx.fillStyle = curTheme.fill;
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
        ctx.lineWidth = 1.3;
        ctx.stroke();
        ctx.restore();
      }

      // Draw tiny sugar crumbs
      for (let i = sim.crumbs.length - 1; i >= 0; i--) {
        const c = sim.crumbs[i];
        c.vy += 420 * dt;
        c.x += c.vx * dt;
        c.y += c.vy * dt;
        c.alpha -= dt * 1.5;
        if (c.alpha <= 0.01) {
          sim.crumbs.splice(i, 1);
          continue;
        }
        ctx.save();
        ctx.globalAlpha = c.alpha;
        ctx.fillStyle = c.color;
        ctx.beginPath();
        ctx.arc(c.x, c.y, c.size, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, [intactPct]);

  const interactAt = (clientX: number, clientY: number, isInitialTap: boolean) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    const sim = simRef.current;

    sim.pointerX = x;
    sim.pointerY = y;

    const cx = rect.width / 2 + sim.offsetX;
    const cy = rect.height / 2 - 14 + sim.offsetY;
    const baseR = Math.min(rect.width, rect.height) * 0.34;

    const distToBody = Math.hypot((x - cx) / 1.05, (y - cy) / 0.9);
    if (distToBody > baseR * 1.12) return;

    if (isInitialTap) {
      sim.velX += 2.2;
      sim.velY -= 2.4;
      audio.playSquish(0.75);
    }

    const now = performance.now();
    if (!isInitialTap && now - sim.lastCrackAt < 75) return;

    const nx = (x - cx) / (baseR * sim.scaleX);
    const ny = (y - cy) / (baseR * sim.scaleY);

    let crackedAny = false;
    const hitRadius = isInitialTap ? 0.42 : 0.3;

    for (const s of sim.shards) {
      if (s.state === 2) continue;
      const d = Math.hypot(s.nx - nx, s.ny - ny);
      if (d < hitRadius) {
        if (s.state === 0) {
          s.state = 1;
          crackedAny = true;
        } else if (s.state === 1) {
          s.state = 2;
          s.fx = cx + s.nx * baseR * sim.scaleX;
          s.fy = cy + s.ny * baseR * sim.scaleY;
          s.vx = (s.nx + (Math.random() - 0.5) * 0.6) * 160;
          s.vy = -80 - Math.random() * 110;
          s.vrot = (Math.random() - 0.5) * 8;
          s.alpha = 1;
          crackedAny = true;
        }
      }
    }

    if (crackedAny) {
      sim.lastCrackAt = now;
      audio.playCrack(isInitialTap ? 1.0 : 0.78);
      haptics.trigger(isInitialTap ? 'medium' : 'light', 35);
      setCrackCount((c) => c + 1);
      updateProgress();

      // Emit crisp sugar crumbs
      for (let i = 0; i < 7; i++) {
        const a = Math.random() * Math.PI * 2;
        const spd = 60 + Math.random() * 150;
        sim.crumbs.push({
          x,
          y,
          vx: Math.cos(a) * spd,
          vy: Math.sin(a) * spd - 60,
          size: 2 + Math.random() * 2.8,
          alpha: 0.9,
          color: i % 2 === 0 ? '#FFFFFF' : themeRef.current.swatch,
        });
      }
    } else if (isInitialTap) {
      haptics.trigger('light', 30);
    }
  };

  return (
    <div className="relative h-full w-full flex flex-col justify-between">
      {/* Status Pill */}
      <div className="relative z-10 flex items-center justify-center gap-2 pt-1 pointer-events-none">
        <span className="px-3.5 py-1 rounded-full bg-white/75 backdrop-blur-sm border border-[#E5DFEE] text-xs text-[#6B6180]">
          {intactPct > 0
            ? `脆皮完整度 ${intactPct}%`
            : '已完全捏碎，可自由揉捏 ✨'}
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
        {/* Glaze flavor swatches */}
        <div className="flex items-center gap-2 bg-white/75 backdrop-blur-md border border-[#E5DFEE] rounded-full px-3 py-1.5">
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
