import { useEffect, useRef, useState } from 'react';
import type { AudioEngine } from '../core/audio';
import type { HapticsEngine } from '../core/haptics';
import { IOSSwitchHapticOverlay } from '../core/IOSSwitchHapticOverlay';

interface OrbIntroProps {
  audio: AudioEngine;
  haptics: HapticsEngine;
  onComplete: () => void;
}

interface Ripple {
  r: number;
  maxR: number;
  alpha: number;
  lineWidth: number;
  color: string;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  decay: number;
  color: string;
}

const MAX_TAPS = 5;
const PROMPTS = [
  '輕點光球，慢慢放下緊繃',
  '再點一下，讓微光聚集',
  '感受指尖柔和的律動',
  '光球飽滿了，再輕點一下',
  '準備綻放…',
];

export function OrbIntro({ audio, haptics, onComplete }: OrbIntroProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [taps, setTaps] = useState(0);
  const [bursting, setBursting] = useState(false);

  const stateRef = useRef({
    taps: 0,
    radius: 46,
    targetRadius: 46,
    radiusVel: 0,
    bursting: false,
    burstTime: 0,
    ripples: [] as Ripple[],
    particles: [] as Particle[],
    doneCalled: false,
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let width = window.innerWidth;
    let height = window.innerHeight;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    window.addEventListener('resize', resize);

    let lastTime = performance.now();

    const loop = (now: number) => {
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;
      const st = stateRef.current;

      ctx.clearRect(0, 0, width, height);

      const cx = width / 2;
      const cy = height / 2 - 20;
      const breathe = Math.sin(now * 0.0026) * (3 + st.taps * 1.2);

      // Spring physics for orb radius
      const stiffness = st.bursting ? 260 : 190;
      const damping = st.bursting ? 12 : 11;
      const force = (st.targetRadius - st.radius) * stiffness;
      st.radiusVel = (st.radiusVel + force * dt) * Math.exp(-damping * dt);
      st.radius += st.radiusVel * dt;

      if (st.bursting) {
        st.burstTime += dt;
        if (st.burstTime > 0.78 && !st.doneCalled) {
          st.doneCalled = true;
          onComplete();
        }
      }

      // Draw expanding ripples
      for (let i = st.ripples.length - 1; i >= 0; i--) {
        const rp = st.ripples[i];
        const speed = st.bursting ? 640 : 210;
        rp.r += speed * dt;
        rp.alpha = Math.max(0, 1 - rp.r / rp.maxR) * (st.bursting ? 0.55 : 0.45);
        if (rp.alpha <= 0.005) {
          st.ripples.splice(i, 1);
          continue;
        }
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, rp.r, 0, Math.PI * 2);
        ctx.strokeStyle = rp.color;
        ctx.globalAlpha = rp.alpha;
        ctx.lineWidth = rp.lineWidth;
        ctx.stroke();
        ctx.restore();
      }

      // Draw orb (fades out rapidly right after burst)
      const orbAlpha = st.bursting ? Math.max(0, 1 - st.burstTime * 4.5) : 1;
      if (orbAlpha > 0.01) {
        const drawR = Math.max(8, st.radius + breathe);
        const progress = st.taps / MAX_TAPS;

        // Outer soft aura
        const aura = ctx.createRadialGradient(
          cx,
          cy,
          drawR * 0.3,
          cx,
          cy,
          drawR * (2.2 + progress * 0.6),
        );
        aura.addColorStop(0, `rgba(176, 158, 218, ${0.42 + progress * 0.25})`);
        aura.addColorStop(0.55, `rgba(215, 182, 194, ${0.18 + progress * 0.14})`);
        aura.addColorStop(1, 'rgba(244, 241, 248, 0)');

        ctx.save();
        ctx.globalAlpha = orbAlpha;
        ctx.fillStyle = aura;
        ctx.beginPath();
        ctx.arc(cx, cy, drawR * (2.2 + progress * 0.6), 0, Math.PI * 2);
        ctx.fill();

        // Main dreamy lavender-cream orb body
        const body = ctx.createRadialGradient(
          cx - drawR * 0.28,
          cy - drawR * 0.3,
          drawR * 0.08,
          cx,
          cy,
          drawR,
        );
        body.addColorStop(0, '#FFFDFB');
        body.addColorStop(0.35, '#EAE2F7');
        body.addColorStop(0.78, '#B6A6DC');
        body.addColorStop(1, '#9684C2');

        ctx.fillStyle = body;
        ctx.beginPath();
        ctx.arc(cx, cy, drawR, 0, Math.PI * 2);
        ctx.fill();

        // Specular highlight
        ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
        ctx.beginPath();
        ctx.ellipse(
          cx - drawR * 0.28,
          cy - drawR * 0.32,
          drawR * 0.24,
          drawR * 0.14,
          -0.55,
          0,
          Math.PI * 2,
        );
        ctx.fill();
        ctx.restore();
      }

      // Draw stardust particles
      for (let i = st.particles.length - 1; i >= 0; i--) {
        const p = st.particles[i];
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vx *= 0.96;
        p.vy *= 0.96;
        p.alpha -= p.decay * dt;
        if (p.alpha <= 0.01) {
          st.particles.splice(i, 1);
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
  }, [onComplete]);

  const handleTap = () => {
    const st = stateRef.current;
    if (st.bursting) return;

    audio.unlock();

    const next = st.taps + 1;
    st.taps = next;
    setTaps(next);

    const cx = window.innerWidth / 2;
    const cy = window.innerHeight / 2 - 20;
    const palette = ['#B4A6D6', '#D7B6C2', '#E6DABB', '#FFFFFF', '#9DB3CA'];

    if (next < MAX_TAPS) {
      audio.playOrbTap(next - 1);
      haptics.trigger(next >= 3 ? 'medium' : 'light', 10);

      st.targetRadius = 46 + next * 18;
      st.radiusVel += 220; // springy bounce

      st.ripples.push({
        r: st.radius * 0.9,
        maxR: st.targetRadius + 130 + next * 25,
        alpha: 0.5,
        lineWidth: 2 + next * 0.4,
        color: '#9A8AC4',
      });

      // Small sparkle burst
      for (let i = 0; i < 8; i++) {
        const angle = (Math.PI * 2 * i) / 8 + Math.random() * 0.4;
        const speed = 70 + Math.random() * 90;
        st.particles.push({
          x: cx + Math.cos(angle) * st.radius * 0.85,
          y: cy + Math.sin(angle) * st.radius * 0.85,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          size: 2.5 + Math.random() * 3,
          alpha: 0.85,
          decay: 1.1,
          color: palette[i % palette.length],
        });
      }
    } else {
      // Final burst!
      st.bursting = true;
      setBursting(true);
      audio.playOrbBurst();
      haptics.trigger('burst', 0);

      st.targetRadius = st.radius + 55;
      st.radiusVel += 420;

      const maxDim = Math.hypot(window.innerWidth, window.innerHeight) * 0.72;
      [0, 1, 2].forEach((idx) => {
        st.ripples.push({
          r: st.radius * (0.7 + idx * 0.28),
          maxR: maxDim + idx * 90,
          alpha: 0.65 - idx * 0.14,
          lineWidth: 6 - idx * 1.5,
          color: idx === 1 ? '#D7B6C2' : '#9A8AC4',
        });
      });

      for (let i = 0; i < 42; i++) {
        const angle = Math.random() * Math.PI * 2;
        const speed = 110 + Math.random() * 320;
        st.particles.push({
          x: cx + Math.cos(angle) * 20,
          y: cy + Math.sin(angle) * 20,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          size: 3 + Math.random() * 5,
          alpha: 0.95,
          decay: 0.9 + Math.random() * 0.5,
          color: palette[i % palette.length],
        });
      }
    }
  };

  const handleSkip = (e: React.MouseEvent) => {
    e.stopPropagation();
    audio.unlock();
    audio.playUiTap();
    onComplete();
  };

  return (
    <div
      onClick={handleTap}
      className={`fixed inset-0 z-50 flex flex-col items-center justify-between bg-[#F4F1F8] transition-opacity duration-700 cursor-pointer ${
        bursting ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
      style={{
        paddingTop: 'max(env(safe-area-inset-top), 28px)',
        paddingBottom: 'max(env(safe-area-inset-bottom), 28px)',
      }}
    >
      <IOSSwitchHapticOverlay
        enabled={haptics.isIOSDevice() && haptics.isEnabled() && !bursting}
        className="z-10"
      />
      <canvas ref={canvasRef} className="absolute inset-0 pointer-events-none" />

      {/* Top whisper brand */}
      <div className="relative z-10 text-center mt-4 opacity-70">
        <p className="text-xs tracking-[0.28em] text-[#847B96] uppercase">
          Healing Station
        </p>
        <h1 className="text-lg font-medium tracking-widest text-[#463F57] mt-1">
          療癒補給站
        </h1>
      </div>

      {/* Bottom prompt + progress dots */}
      <div className="relative z-10 flex flex-col items-center gap-4 mb-6 px-6 text-center">
        <p className="text-sm tracking-wider text-[#6D6383] min-h-[20px] transition-all duration-300">
          {PROMPTS[Math.min(taps, PROMPTS.length - 1)]}
        </p>

        <div className="flex items-center gap-2">
          {Array.from({ length: MAX_TAPS }).map((_, i) => (
            <span
              key={i}
              className={`h-1.5 rounded-full transition-all duration-300 ${
                i < taps
                  ? 'w-5 bg-[#9A8AC4]'
                  : 'w-1.5 bg-[#D8D0E6]'
              }`}
            />
          ))}
        </div>
      </div>

      <button
        type="button"
        onClick={handleSkip}
        className="absolute bottom-6 right-6 z-20 px-3 py-1.5 text-xs tracking-wider text-[#8E84A2] hover:text-[#463F57] transition-colors"
      >
        略過
      </button>
    </div>
  );
}
