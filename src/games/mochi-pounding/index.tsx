import { useEffect, useRef, useState } from 'react';
import { assetUrl } from '../../core/assets';
import { IOSSwitchHapticOverlay } from '../../core/IOSSwitchHapticOverlay';
import type { GameProps } from '../../core/types';

interface FlourParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  color: string;
}

interface Topping {
  id: string;
  label: string;
  color: string;
  dustColor: string;
}

const TOPPINGS: Topping[] = [
  { id: 'white', label: '原味白玉', color: '#FDFBF7', dustColor: '#FFFFFF' },
  { id: 'kinako', label: '黃豆粉', color: '#F9F2E4', dustColor: '#DFC59C' },
  { id: 'matcha', label: '宇治抹茶', color: '#EDF3EC', dustColor: '#A1BC9E' },
  { id: 'taro', label: '薰衣草紫薯', color: '#F1ECF8', dustColor: '#BBAAD8' },
];

export default function MochiPoundingGame({ audio, haptics }: GameProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const mortarImgRef = useRef<HTMLImageElement | null>(null);
  const malletImgRef = useRef<HTMLImageElement | null>(null);

  const [pounds, setPounds] = useState(0);
  const [topping, setTopping] = useState<Topping>(TOPPINGS[0]);
  const toppingRef = useRef(topping);
  toppingRef.current = topping;

  const simRef = useRef({
    pounds: 0,
    // Mochi squash & stretch oscillator
    squash: 0, // >0 = flattened wide, <0 = stretched tall
    squashVel: 0,
    // Mortar gentle recoil
    mortarY: 0,
    mortarVel: 0,
    // Mallet swing angle (0 = resting raised, 1 = full strike)
    malletPhase: 0,
    malletActive: false,
    malletProgress: 0,
    strikeFired: false,
    // Manual upward stretch gesture
    isDraggingMochi: false,
    dragStartY: 0,
    pullHeight: 0,
    particles: [] as FlourParticle[],
  });

  useEffect(() => {
    const mortar = new Image();
    mortar.src = assetUrl('mochi-mortar.png');
    mortar.onload = () => {
      mortarImgRef.current = mortar;
    };

    const mallet = new Image();
    mallet.src = assetUrl('mochi-mallet.png');
    mallet.onload = () => {
      malletImgRef.current = mallet;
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
      const top = toppingRef.current;

      ctx.clearRect(0, 0, width, height);

      const cx = width / 2;
      const baseScale = Math.min(width / 360, height / 520, 1.15);
      const mortarW = 240 * baseScale;
      const mortarH = 270 * baseScale;
      const mortarCenterY = height * 0.62;

      // Update mallet swing animation
      if (sim.malletActive) {
        sim.malletProgress += dt * 5.6;
        if (sim.malletProgress < 0.35) {
          // Fast strike downward
          const t = sim.malletProgress / 0.35;
          sim.malletPhase = t * t;
        } else if (sim.malletProgress < 1) {
          if (!sim.strikeFired) {
            sim.strikeFired = true;
            // Impact!
            const elasticity = Math.min(1, sim.pounds / 40);
            sim.squashVel += 7.5 + elasticity * 2.5;
            sim.mortarVel += 110;
            audio.playMochiPound(elasticity);
            // Spawn flour puff
            const rimY = mortarCenterY - mortarH * 0.25;
            for (let i = 0; i < 16; i++) {
              const angle = -Math.PI * (0.12 + Math.random() * 0.76);
              const speed = 70 + Math.random() * 170;
              sim.particles.push({
                x: cx + (Math.random() - 0.5) * mortarW * 0.45,
                y: rimY + (Math.random() - 0.5) * 14,
                vx: Math.cos(angle) * speed,
                vy: Math.sin(angle) * speed - 35,
                size: 3 + Math.random() * 6,
                alpha: 0.85,
                color: i % 3 === 0 ? top.dustColor : '#FFFFFF',
              });
            }
          }
          // Smooth rebound back up
          const t = (sim.malletProgress - 0.35) / 0.65;
          sim.malletPhase = 1 - (1 - Math.pow(1 - t, 2.2));
        } else {
          sim.malletActive = false;
          sim.malletPhase = 0;
        }
      }

      // Mochi elastic harmonic spring
      const elasticity = Math.min(1, sim.pounds / 40);
      const mochiStiff = 165 - elasticity * 35; // More elastic = juicier wobble
      const mochiDamp = 8.2 - elasticity * 2.4;
      sim.squashVel =
        (sim.squashVel + (0 - sim.squash) * mochiStiff * dt) *
        Math.exp(-mochiDamp * dt);
      sim.squash += sim.squashVel * dt;

      // Mortar recoil spring
      sim.mortarVel =
        (sim.mortarVel + (0 - sim.mortarY) * 260 * dt) * Math.exp(-15 * dt);
      sim.mortarY += sim.mortarVel * dt;

      // Release pull smoothly
      if (!sim.isDraggingMochi && sim.pullHeight > 0.5) {
        sim.pullHeight *= Math.exp(-14 * dt);
      } else if (!sim.isDraggingMochi) {
        sim.pullHeight = 0;
      }

      // Soft ground shadow
      ctx.save();
      ctx.fillStyle = 'rgba(124, 107, 168, 0.13)';
      ctx.beginPath();
      ctx.ellipse(
        cx,
        mortarCenterY + mortarH * 0.48,
        mortarW * 0.52,
        mortarH * 0.09,
        0,
        0,
        Math.PI * 2,
      );
      ctx.fill();
      ctx.restore();

      // 1. Draw Wooden Mortar sprite
      const mImg = mortarImgRef.current;
      const drawMortarY = mortarCenterY + sim.mortarY;
      if (mImg) {
        ctx.drawImage(
          mImg,
          cx - mortarW / 2,
          drawMortarY - mortarH / 2,
          mortarW,
          mortarH,
        );
      }

      // 2. Draw Elastic Interactive Mochi Mound right in the mortar bowl
      const mochiBaseY = drawMortarY - mortarH * 0.23;
      const sx = 1 + sim.squash * 0.28 - sim.pullHeight * 0.0018;
      const sy = Math.max(0.55, 1 - sim.squash * 0.24);
      const rx = mortarW * 0.34 * sx;
      const ry = mortarH * 0.145 * sy;
      const pull = sim.pullHeight;

      ctx.save();
      const grad = ctx.createRadialGradient(
        cx - rx * 0.22,
        mochiBaseY - ry * 0.5 - pull * 0.4,
        rx * 0.1,
        cx,
        mochiBaseY,
        rx * 1.15,
      );
      grad.addColorStop(0, '#FFFFFF');
      grad.addColorStop(0.7, top.color);
      grad.addColorStop(1, '#E6DFD6');

      ctx.fillStyle = grad;
      ctx.beginPath();
      if (pull > 4) {
        // Stretched stretchy-mochi dome!
        ctx.moveTo(cx - rx, mochiBaseY + 6);
        ctx.bezierCurveTo(
          cx - rx * 0.95,
          mochiBaseY - ry * 0.9,
          cx - rx * 0.36,
          mochiBaseY - ry - pull * 0.72,
          cx,
          mochiBaseY - ry - pull,
        );
        ctx.bezierCurveTo(
          cx + rx * 0.36,
          mochiBaseY - ry - pull * 0.72,
          cx + rx * 0.95,
          mochiBaseY - ry * 0.9,
          cx + rx,
          mochiBaseY + 6,
        );
        ctx.quadraticCurveTo(cx, mochiBaseY + ry * 0.75, cx - rx, mochiBaseY + 6);
      } else {
        ctx.ellipse(cx, mochiBaseY, rx, ry, 0, 0, Math.PI * 2);
      }
      ctx.fill();

      // Glossy highlight (gets shinier as Q-ness increases!)
      ctx.fillStyle = `rgba(255, 255, 255, ${0.42 + elasticity * 0.38})`;
      ctx.beginPath();
      ctx.ellipse(
        cx - rx * 0.28,
        mochiBaseY - ry * 0.35 - pull * 0.35,
        rx * 0.25,
        ry * 0.24,
        -0.3,
        0,
        Math.PI * 2,
      );
      ctx.fill();
      ctx.restore();

      // 3. Draw Wooden Mallet sprite swinging from upper-right
      const kImg = malletImgRef.current;
      if (kImg) {
        const malletW = 155 * baseScale;
        const malletH = malletW * (kImg.height / kImg.width);
        const pivotX = cx + mortarW * 0.42;
        const pivotY = drawMortarY - mortarH * 0.12;
        // Rotate from raised (+0.45 rad) down to strike (-0.78 rad)
        const angle = 0.42 - sim.malletPhase * 1.15;

        ctx.save();
        ctx.translate(pivotX, pivotY);
        ctx.rotate(angle);
        ctx.drawImage(kImg, -malletW * 0.72, -malletH * 0.88, malletW, malletH);
        ctx.restore();
      }

      // 4. Draw Flour Dust Particles
      for (let i = sim.particles.length - 1; i >= 0; i--) {
        const p = sim.particles[i];
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vx *= 0.95;
        p.vy = p.vy * 0.95 + 110 * dt;
        p.alpha -= dt * 1.15;
        if (p.alpha <= 0.01) {
          sim.particles.splice(i, 1);
          continue;
        }
        ctx.save();
        ctx.globalAlpha = p.alpha;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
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
  }, [audio, haptics]);

  const triggerPound = () => {
    const sim = simRef.current;
    sim.malletActive = true;
    sim.malletProgress = 0;
    sim.strikeFired = false;
    sim.pounds += 1;
    setPounds(sim.pounds);
  };

  const qPercent = Math.min(100, Math.round((pounds / 40) * 100));

  return (
    <div className="relative h-full w-full flex flex-col justify-between">
      {/* Top Status */}
      <div className="relative z-10 flex items-center justify-center gap-2 pt-1 pointer-events-none">
        <span className="px-3.5 py-1 rounded-full bg-white/75 backdrop-blur-sm border border-[#E5DFEE] text-xs text-[#5E6E66]">
          Q 彈度 {qPercent}%
        </span>
        <span className="px-2.5 py-1 rounded-full bg-[#EBF2EE] text-[11px] text-[#5B7568]">
          已搗 {pounds} 下
        </span>
      </div>

      {/* Interactive Canvas Stage */}
      <div
        onPointerDown={(e) => {
          audio.unlock();
          simRef.current.isDraggingMochi = true;
          simRef.current.dragStartY = e.clientY;
        }}
        onPointerMove={(e) => {
          const sim = simRef.current;
          if (!sim.isDraggingMochi) return;
          const dy = sim.dragStartY - e.clientY;
          if (dy > 14) {
            const maxPull = 65 + Math.min(85, sim.pounds * 2.2);
            sim.pullHeight = Math.min(maxPull, dy * 0.85);
          }
        }}
        onPointerUp={(e) => {
          const sim = simRef.current;
          const dy = sim.dragStartY - e.clientY;
          sim.isDraggingMochi = false;
          if (dy > 26) {
            sim.squashVel -= 5.2;
            audio.playSquish(0.65);
            haptics.trigger('light');
          } else {
            haptics.trigger('medium', 15);
            triggerPound();
          }
        }}
        onPointerCancel={() => {
          simRef.current.isDraggingMochi = false;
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
      <div className="relative z-10 flex flex-col items-center gap-2.5 pb-3 px-4">
        <p className="text-[11px] tracking-wider text-[#847B96]">
          輕點畫面搗麻糬・按住往上拉可測試牽絲 Q 度
        </p>

        <div className="flex items-center gap-1.5 bg-white/75 backdrop-blur-md border border-[#E5DFEE] rounded-full px-2.5 py-1.5">
          {TOPPINGS.map((t) => {
            const active = t.id === topping.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  audio.playUiTap();
                  haptics.trigger('tick');
                  setTopping(t);
                }}
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs transition-all ${
                  active
                    ? 'bg-[#463F57] text-white'
                    : 'text-[#6D6383] hover:bg-[#F4F1F8]'
                }`}
              >
                <span
                  className="w-3 h-3 rounded-full border border-black/10"
                  style={{ backgroundColor: t.dustColor }}
                />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
