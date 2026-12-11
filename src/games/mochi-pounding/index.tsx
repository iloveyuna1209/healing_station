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
  shade: string;
  dustColor: string;
}

const TOPPINGS: Topping[] = [
  {
    id: 'white',
    label: '原味白玉',
    color: '#FDFBF7',
    shade: '#E6DFD6',
    dustColor: '#FFFFFF',
  },
  {
    id: 'kinako',
    label: '黃豆粉',
    color: '#F8F0DF',
    shade: '#DECAA6',
    dustColor: '#DFC59C',
  },
  {
    id: 'matcha',
    label: '宇治抹茶',
    color: '#EAF2E8',
    shade: '#C2D5BF',
    dustColor: '#9DBA9A',
  },
  {
    id: 'taro',
    label: '薰衣草紫薯',
    color: '#F1ECF9',
    shade: '#D1C4E8',
    dustColor: '#BBAAD8',
  },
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
    squash: 0,
    squashVel: 0,
    mortarY: 0,
    mortarVel: 0,
    malletPhase: 0,
    malletActive: false,
    malletProgress: 0,
    strikeFired: false,
    // Exaggerated elastic stretch state
    isDraggingMochi: false,
    dragStartX: 0,
    dragStartY: 0,
    pullHeight: 0,
    pullVel: 0,
    pullOffsetX: 0,
    pullVelX: 0,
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

    const spawnDust = (
      x: number,
      y: number,
      count: number,
      spreadX: number,
      dustColor: string,
    ) => {
      for (let i = 0; i < count; i++) {
        const angle = -Math.PI * (0.1 + Math.random() * 0.8);
        const speed = 65 + Math.random() * 165;
        simRef.current.particles.push({
          x: x + (Math.random() - 0.5) * spreadX,
          y: y + (Math.random() - 0.5) * 10,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 35,
          size: 2.5 + Math.random() * 5.5,
          alpha: 0.88,
          color: i % 3 === 0 ? dustColor : '#FFFFFF',
        });
      }
    };

    const loop = (now: number) => {
      const dt = Math.min((now - lastTime) / 1000, 0.045);
      lastTime = now;
      const sim = simRef.current;
      const top = toppingRef.current;

      ctx.clearRect(0, 0, width, height);

      const cx = width / 2;
      const baseScale = Math.min(width / 360, height / 520, 1.15);
      const mortarW = 248 * baseScale;
      const mortarH = 278 * baseScale;
      const mortarCenterY = height * 0.68;

      const elasticity = Math.min(1, sim.pounds / 35);

      // 1. Update Mallet Swing
      if (sim.malletActive) {
        sim.malletProgress += dt * 5.8;
        if (sim.malletProgress < 0.34) {
          const t = sim.malletProgress / 0.34;
          sim.malletPhase = t * t;
        } else if (sim.malletProgress < 1) {
          if (!sim.strikeFired) {
            sim.strikeFired = true;
            sim.squashVel += 8.2 + elasticity * 3.0;
            sim.mortarVel += 115;
            audio.playMochiPound(elasticity);
            const rimY = mortarCenterY - mortarH * 0.25;
            spawnDust(cx, rimY, 16, mortarW * 0.36, top.dustColor);
          }
          const t = (sim.malletProgress - 0.34) / 0.66;
          sim.malletPhase = 1 - (1 - Math.pow(1 - t, 2.2));
        } else {
          sim.malletActive = false;
          sim.malletPhase = 0;
        }
      }

      // 2. Mochi Squash & Stretch Spring
      const mochiStiff = 170 - elasticity * 38;
      const mochiDamp = 7.4 - elasticity * 2.2;
      sim.squashVel =
        (sim.squashVel + (0 - sim.squash) * mochiStiff * dt) *
        Math.exp(-mochiDamp * dt);
      sim.squash += sim.squashVel * dt;

      // Mortar recoil spring
      sim.mortarVel =
        (sim.mortarVel + (0 - sim.mortarY) * 260 * dt) * Math.exp(-15 * dt);
      sim.mortarY += sim.mortarVel * dt;

      // 3. Elastic Snap-Back Spring when releasing a stretch
      if (!sim.isDraggingMochi) {
        if (sim.pullHeight > 0.5 || Math.abs(sim.pullVel) > 2) {
          sim.pullVel =
            (sim.pullVel + (0 - sim.pullHeight) * 240 * dt) *
            Math.exp(-9.2 * dt);
          sim.pullHeight += sim.pullVel * dt;
          if (sim.pullHeight < 0) {
            // Slammed back into mortar! Convert snap energy into juicy wobble!
            sim.squashVel += Math.min(11, Math.abs(sim.pullVel) * 0.018);
            sim.pullHeight = 0;
            sim.pullVel = -sim.pullVel * 0.22;
          }
        } else {
          sim.pullHeight = 0;
          sim.pullVel = 0;
        }

        sim.pullVelX =
          (sim.pullVelX + (0 - sim.pullOffsetX) * 180 * dt) *
          Math.exp(-10 * dt);
        sim.pullOffsetX += sim.pullVelX * dt;
      }

      // Ground shadow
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

      // 4. Draw Wooden Mortar Sprite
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

      // 5. Draw Smaller Mochi Snugly Nestled Inside the Mortar Groove
      const mochiBaseY = drawMortarY - mortarH * 0.245;
      const pull = sim.pullHeight;
      const pullNorm = Math.min(1, pull / 200);

      // Subtle inner concave groove shadow right under mochi
      ctx.save();
      ctx.fillStyle = 'rgba(128, 102, 78, 0.22)';
      ctx.beginPath();
      ctx.ellipse(
        cx,
        mochiBaseY + mortarH * 0.025,
        mortarW * 0.265,
        mortarH * 0.072,
        0,
        0,
        Math.PI * 2,
      );
      ctx.fill();
      ctx.restore();

      const sx = Math.max(
        0.65,
        1 + sim.squash * 0.24 - pullNorm * 0.24,
      );
      const sy = Math.max(0.55, 1 - sim.squash * 0.22);
      const rx = mortarW * 0.245 * sx;
      const ry = mortarH * 0.082 * sy;

      ctx.save();
      const tipX = cx + sim.pullOffsetX;
      const tipY = mochiBaseY - ry - pull;

      const grad = ctx.createLinearGradient(
        cx - rx,
        tipY,
        cx + rx,
        mochiBaseY + ry,
      );
      grad.addColorStop(0, '#FFFFFF');
      grad.addColorStop(0.52, top.color);
      grad.addColorStop(1, top.shade);

      if (pull > 8) {
        // --- EXAGGERATED HOURGLASS TAFFY STRETCH ---
        const neckRatio = Math.max(0.18, 0.56 - pullNorm * 0.36);
        const neckHalfW = rx * neckRatio;
        const tipR = Math.max(12, rx * (0.42 - pullNorm * 0.14));
        const midY = mochiBaseY - pull * 0.52;
        const midX = cx + sim.pullOffsetX * 0.45;

        // Delicate secondary glossy micro-strands flanking the main pull
        ctx.save();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.78)';
        ctx.lineCap = 'round';
        [-1, 1].forEach((side) => {
          ctx.lineWidth = Math.max(1.4, 3.2 - pullNorm * 1.6);
          ctx.beginPath();
          ctx.moveTo(cx + side * rx * 0.62, mochiBaseY - 2);
          ctx.quadraticCurveTo(
            midX + side * (neckHalfW + 10 + pullNorm * 12),
            midY + 6,
            tipX + side * tipR * 0.58,
            tipY + tipR * 0.75,
          );
          ctx.stroke();
        });
        ctx.restore();

        // Main glossy hourglass mochi strand
        ctx.fillStyle = grad;
        ctx.beginPath();
        // Start left base inside mortar
        ctx.moveTo(cx - rx, mochiBaseY + 2);
        // Curve inward to slender taut waist, then flare softly into fingertip dome
        ctx.bezierCurveTo(
          cx - rx * 0.92,
          mochiBaseY - pull * 0.22,
          midX - neckHalfW,
          midY - pull * 0.08,
          tipX - tipR,
          tipY + tipR * 0.65,
        );
        // Plump glossy tip cap
        ctx.arc(tipX, tipY + tipR * 0.55, tipR, Math.PI, 0, false);
        // Right side back down to right base
        ctx.bezierCurveTo(
          midX + neckHalfW,
          midY - pull * 0.08,
          cx + rx * 0.92,
          mochiBaseY - pull * 0.22,
          cx + rx,
          mochiBaseY + 2,
        );
        // Rounded bottom sitting snugly in the mortar groove
        ctx.quadraticCurveTo(cx, mochiBaseY + ry * 1.25, cx - rx, mochiBaseY + 2);
        ctx.closePath();
        ctx.fill();

        // Vertical glossy tension sheen streak along the stretched neck!
        ctx.save();
        ctx.strokeStyle = `rgba(255, 255, 255, ${0.55 + pullNorm * 0.35})`;
        ctx.lineWidth = Math.max(2.5, neckHalfW * 0.32);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(cx - rx * 0.28, mochiBaseY - 4);
        ctx.quadraticCurveTo(
          midX - neckHalfW * 0.32,
          midY,
          tipX - tipR * 0.3,
          tipY + tipR * 0.45,
        );
        ctx.stroke();
        ctx.restore();

        // Soft glowing fingertip halo while actively stretching
        if (sim.isDraggingMochi) {
          const halo = ctx.createRadialGradient(
            tipX,
            tipY + tipR * 0.3,
            2,
            tipX,
            tipY + tipR * 0.3,
            tipR * 2.2,
          );
          halo.addColorStop(0, 'rgba(255, 255, 255, 0.55)');
          halo.addColorStop(1, 'rgba(255, 255, 255, 0)');
          ctx.fillStyle = halo;
          ctx.beginPath();
          ctx.arc(tipX, tipY + tipR * 0.3, tipR * 2.2, 0, Math.PI * 2);
          ctx.fill();
        }

        // Real-time stretch cm badge next to stretched tip!
        if (pull > 24) {
          const cm = (pull * 0.12).toFixed(1);
          const badgeText =
            pull > 155 ? `超 Q 彈！${cm} cm ✨` : `拉絲 ${cm} cm`;
          ctx.save();
          ctx.font = '600 12px "PingFang TC", "Noto Sans TC", sans-serif';
          const tw = ctx.measureText(badgeText).width;
          const bx = Math.min(
            width - tw - 26,
            Math.max(16, tipX + tipR + 12),
          );
          const by = Math.max(24, tipY + 4);

          ctx.fillStyle = 'rgba(255, 255, 255, 0.88)';
          ctx.beginPath();
          ctx.roundRect(bx - 10, by - 14, tw + 20, 26, 13);
          ctx.fill();
          ctx.strokeStyle = 'rgba(154, 138, 196, 0.35)';
          ctx.lineWidth = 1;
          ctx.stroke();

          ctx.fillStyle = '#5D5275';
          ctx.fillText(badgeText, bx, by + 3);
          ctx.restore();
        }
      } else {
        // Resting plump mochi nestled cleanly inside the mortar bowl
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.ellipse(cx, mochiBaseY, rx, ry, 0, 0, Math.PI * 2);
        ctx.fill();

        // Soft glossy dome highlight (shinier as Q-ness increases)
        ctx.fillStyle = `rgba(255, 255, 255, ${0.46 + elasticity * 0.38})`;
        ctx.beginPath();
        ctx.ellipse(
          cx - rx * 0.28,
          mochiBaseY - ry * 0.32,
          rx * 0.24,
          ry * 0.26,
          -0.25,
          0,
          Math.PI * 2,
        );
        ctx.fill();
      }
      ctx.restore();

      // 6. Draw Wooden Mallet Sprite
      const kImg = malletImgRef.current;
      if (kImg) {
        const malletW = 152 * baseScale;
        const malletH = malletW * (kImg.height / kImg.width);
        const pivotX = cx + mortarW * 0.42;
        const pivotY = drawMortarY - mortarH * 0.14;
        const angle = 0.42 - sim.malletPhase * 1.15;

        ctx.save();
        ctx.translate(pivotX, pivotY);
        ctx.rotate(angle);
        ctx.drawImage(kImg, -malletW * 0.72, -malletH * 0.88, malletW, malletH);
        ctx.restore();
      }

      // 7. Flour Dust & Sparkle Particles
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
  }, [audio]);

  const triggerPound = () => {
    const sim = simRef.current;
    sim.malletActive = true;
    sim.malletProgress = 0;
    sim.strikeFired = false;
    sim.pounds += 1;
    setPounds(sim.pounds);
  };

  const qPercent = Math.min(100, Math.round((pounds / 35) * 100));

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
          simRef.current.dragStartX = e.clientX;
          simRef.current.dragStartY = e.clientY;
          simRef.current.pullVel = 0;
        }}
        onPointerMove={(e) => {
          const sim = simRef.current;
          if (!sim.isDraggingMochi) return;
          const dy = sim.dragStartY - e.clientY;
          const dx = e.clientX - sim.dragStartX;
          if (dy > 10) {
            const maxPull = 145 + Math.min(180, sim.pounds * 5.2);
            // Smooth rubbery resistance curve as it approaches max length
            const raw = dy * 1.18;
            sim.pullHeight = maxPull * (1 - Math.exp(-raw / maxPull));
            sim.pullOffsetX = Math.max(-68, Math.min(68, dx * 0.55));
          }
        }}
        onPointerUp={(e) => {
          const sim = simRef.current;
          const dy = sim.dragStartY - e.clientY;
          sim.isDraggingMochi = false;
          if (dy > 22) {
            // Dramatic snap-back impulse!
            sim.pullVel = -Math.max(380, sim.pullHeight * 4.5);
            audio.playSquish(0.85);
            haptics.trigger('medium');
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
          輕點畫面搗麻糬・按住往上拉可拉絲測試 Q 度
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
