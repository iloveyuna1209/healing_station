import { useEffect, useRef, useState } from 'react';
import {
  CloudRain,
  Sparkles,
  Vibrate,
  VibrateOff,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { assetUrl } from '../core/assets';
import type { AudioEngine } from '../core/audio';
import type { HapticsEngine } from '../core/haptics';
import type { GameMeta, UserPreferences } from '../core/types';

interface LobbyProps {
  games: GameMeta[];
  prefs: UserPreferences;
  audio: AudioEngine;
  haptics: HapticsEngine;
  onSelectGame: (game: GameMeta) => void;
  onUpdatePrefs: (patch: Partial<UserPreferences>) => void;
  onReplayIntro: () => void;
}

export function Lobby({
  games,
  prefs,
  audio,
  haptics,
  onSelectGame,
  onUpdatePrefs,
  onReplayIntro,
}: LobbyProps) {
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [toast, setToast] = useState<string | null>(null);

  // Total cards = registered games + 1 "Coming Soon" blank card
  const totalSlides = games.length + 1;

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;

    const handleScroll = () => {
      const cards = el.querySelectorAll<HTMLElement>('[data-slide-card]');
      const center = el.scrollLeft + el.clientWidth / 2;
      let closestIdx = 0;
      let minDist = Infinity;
      cards.forEach((card, idx) => {
        const cardCenter = card.offsetLeft + card.offsetWidth / 2;
        const dist = Math.abs(center - cardCenter);
        if (dist < minDist) {
          minDist = dist;
          closestIdx = idx;
        }
      });
      setActiveIndex(closestIdx);
    };

    el.addEventListener('scroll', handleScroll, { passive: true });
    return () => el.removeEventListener('scroll', handleScroll);
  }, []);

  const scrollToIndex = (index: number) => {
    const el = scrollerRef.current;
    if (!el) return;
    const card = el.querySelectorAll<HTMLElement>('[data-slide-card]')[index];
    if (!card) return;
    audio.playUiTap();
    haptics.trigger('tick');
    card.scrollIntoView({
      behavior: 'smooth',
      inline: 'center',
      block: 'nearest',
    });
  };

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 2200);
  };

  const handleToggleSound = () => {
    audio.unlock();
    const next = !prefs.soundEnabled;
    onUpdatePrefs({ soundEnabled: next });
    if (next) audio.playUiTap();
    haptics.trigger('light');
  };

  const handleToggleAmbient = () => {
    audio.unlock();
    const next = !prefs.ambientEnabled;
    onUpdatePrefs({ ambientEnabled: next });
    audio.playUiTap();
    haptics.trigger('light');
    showToast(next ? '已開啟柔和環境白噪音' : '已關閉環境白噪音');
  };

  const handleToggleHaptics = () => {
    audio.unlock();
    const next = !prefs.hapticsEnabled;
    onUpdatePrefs({ hapticsEnabled: next });
    audio.playUiTap();
    if (next) haptics.trigger('medium', 0);
    showToast(
      next
        ? `觸覺震動已開啟 (${haptics.getModeLabel()})`
        : '觸覺震動已關閉',
    );
  };

  return (
    <div
      className="relative h-[100dvh] w-full flex flex-col justify-between overflow-hidden bg-gradient-to-b from-[#F5F2FA] via-[#F2EEF8] to-[#ECE6F4]"
      style={{
        paddingTop: 'max(env(safe-area-inset-top), 16px)',
        paddingBottom: 'max(env(safe-area-inset-bottom), 20px)',
      }}
    >
      {/* Subtle decorative lavender glows */}
      <div className="pointer-events-none absolute -top-24 -left-24 h-64 w-64 rounded-full bg-[#DCD2EE]/45 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-24 -right-20 h-72 w-72 rounded-full bg-[#E5D4DF]/40 blur-3xl" />

      {/* Top Header */}
      <header className="relative z-10 flex items-center justify-between px-5 pt-2">
        <div>
          <h1 className="text-xl font-semibold tracking-wider text-[#463F57]">
            療癒補給站
          </h1>
          <p className="text-[11px] tracking-[0.2em] text-[#8A809E] uppercase mt-0.5">
            Healing Station
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleToggleAmbient}
            aria-label="切換環境白噪音"
            title="環境白噪音"
            className={`h-9 w-9 rounded-full flex items-center justify-center border transition-all active:scale-95 ${
              prefs.ambientEnabled
                ? 'bg-[#9A8AC4] text-white border-[#9A8AC4] shadow-sm'
                : 'bg-white/75 text-[#6D6383] border-[#E5DFEE]'
            }`}
          >
            <CloudRain className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={handleToggleSound}
            aria-label="切換音效"
            title="音效開關"
            className={`h-9 w-9 rounded-full flex items-center justify-center border transition-all active:scale-95 ${
              prefs.soundEnabled
                ? 'bg-white/85 text-[#5D5275] border-[#E5DFEE]'
                : 'bg-[#E9E4F1] text-[#9E95B0] border-transparent'
            }`}
          >
            {prefs.soundEnabled ? (
              <Volume2 className="w-4 h-4" />
            ) : (
              <VolumeX className="w-4 h-4" />
            )}
          </button>

          <button
            type="button"
            onClick={handleToggleHaptics}
            aria-label="切換震動"
            title="觸覺震動"
            className={`h-9 w-9 rounded-full flex items-center justify-center border transition-all active:scale-95 ${
              prefs.hapticsEnabled
                ? 'bg-white/85 text-[#5D5275] border-[#E5DFEE]'
                : 'bg-[#E9E4F1] text-[#9E95B0] border-transparent'
            }`}
          >
            {prefs.hapticsEnabled ? (
              <Vibrate className="w-4 h-4" />
            ) : (
              <VibrateOff className="w-4 h-4" />
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              audio.unlock();
              audio.playUiTap();
              haptics.trigger('light');
              onReplayIntro();
            }}
            aria-label="重播入場光球"
            title="重播入場光球"
            className="h-9 w-9 rounded-full flex items-center justify-center bg-white/75 text-[#8A7BB2] border border-[#E5DFEE] transition-all active:scale-95"
          >
            <Sparkles className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Center Horizontal Swipe Carousel */}
      <main className="relative z-10 flex-1 flex flex-col justify-center min-h-0 py-3">
        <div
          ref={scrollerRef}
          className="flex items-center gap-5 overflow-x-auto snap-x snap-mandatory no-scrollbar px-[10vw] sm:px-[calc(50vw-170px)] py-4"
        >
          {games.map((game, idx) => {
            const isActive = activeIndex === idx;
            return (
              <article
                key={game.id}
                data-slide-card
                onClick={() => {
                  audio.unlock();
                  audio.playUiTap();
                  haptics.trigger('medium');
                  onSelectGame(game);
                }}
                className={`snap-center shrink-0 w-[80vw] max-w-[340px] h-[min(62dvh,470px)] rounded-[32px] bg-white/85 backdrop-blur-md border border-[#E6E0F0] p-5 flex flex-col justify-between cursor-pointer transition-all duration-300 ${
                  isActive
                    ? 'scale-100 shadow-[0_22px_50px_-22px_rgba(124,107,168,0.34)]'
                    : 'scale-[0.94] opacity-75 shadow-[0_10px_28px_-18px_rgba(124,107,168,0.2)]'
                }`}
              >
                {/* Hero Visual Stage */}
                <div
                  className="relative flex-1 min-h-0 rounded-[24px] flex items-center justify-center overflow-hidden p-4"
                  style={{
                    background: `radial-gradient(circle at 50% 45%, ${game.accentSoft} 0%, #FAF8FC 82%)`,
                  }}
                >
                  <img
                    src={game.coverImage}
                    alt={game.title}
                    draggable={false}
                    className={`max-h-[88%] max-w-[88%] object-contain drop-shadow-[0_14px_20px_rgba(70,63,87,0.12)] ${
                      isActive ? 'animate-float-slow' : ''
                    }`}
                  />
                </div>

                {/* Card Copy & CTA */}
                <div className="pt-4 flex flex-col gap-2.5">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {game.tags.map((tag) => (
                      <span
                        key={tag}
                        className="text-[11px] px-2.5 py-0.5 rounded-full font-medium"
                        style={{
                          backgroundColor: game.accentSoft,
                          color: '#5C5270',
                        }}
                      >
                        {tag}
                      </span>
                    ))}
                  </div>

                  <div>
                    <h2 className="text-xl font-semibold text-[#463F57] tracking-wide">
                      {game.title}
                    </h2>
                    <p className="text-xs text-[#7E7493] mt-1 leading-relaxed line-clamp-2">
                      {game.description}
                    </p>
                  </div>

                  <button
                    type="button"
                    className="mt-1 w-full py-3 rounded-2xl text-sm font-medium tracking-wider text-white transition-transform active:scale-[0.98]"
                    style={{
                      backgroundColor: game.accent,
                      boxShadow: `0 10px 22px -10px ${game.accent}`,
                    }}
                  >
                    開始療癒
                  </button>
                </div>
              </article>
            );
          })}

          {/* Blank / Coming Soon Card */}
          <article
            data-slide-card
            onClick={() => {
              audio.unlock();
              audio.playOrbTap(2);
              haptics.trigger('light');
              showToast('下一份療癒小物正在醞釀中 ✨');
            }}
            className={`snap-center shrink-0 w-[80vw] max-w-[340px] h-[min(62dvh,470px)] rounded-[32px] bg-[#FAF8FD]/75 backdrop-blur-sm border-2 border-dashed border-[#D2C8E4] p-5 flex flex-col justify-between cursor-pointer transition-all duration-300 ${
              activeIndex === games.length
                ? 'scale-100 opacity-100'
                : 'scale-[0.94] opacity-70'
            }`}
          >
            <div className="relative flex-1 min-h-0 rounded-[24px] flex items-center justify-center p-6 bg-gradient-to-b from-[#F1ECF9]/70 to-transparent">
              <img
                src={assetUrl('coming-soon-ui.png')}
                alt="持續更新中"
                draggable={false}
                className={`max-h-[78%] max-w-[78%] object-contain opacity-90 ${
                  activeIndex === games.length ? 'animate-float-slow' : ''
                }`}
              />
            </div>

            <div className="pt-4 flex flex-col items-center text-center gap-2 pb-2">
              <span className="text-[11px] px-3 py-0.5 rounded-full bg-[#ECE6F6] text-[#7D6FA3] tracking-widest uppercase">
                Coming Soon
              </span>
              <h2 className="text-lg font-semibold text-[#5B5270] tracking-wider">
                持續更新中
              </h2>
              <p className="text-xs text-[#8D83A3] leading-relaxed px-2">
                留一片空白給未來的溫柔，更多療癒小遊戲將陸續上架補給站。
              </p>
            </div>
          </article>
        </div>
      </main>

      {/* Bottom Pagination Dots & Hint */}
      <footer className="relative z-10 flex flex-col items-center gap-2.5 pb-1">
        <div className="flex items-center gap-2">
          {Array.from({ length: totalSlides }).map((_, idx) => {
            const active = idx === activeIndex;
            const isBlank = idx === games.length;
            return (
              <button
                key={idx}
                type="button"
                aria-label={`切換到第 ${idx + 1} 張`}
                onClick={() => scrollToIndex(idx)}
                className={`h-2 rounded-full transition-all duration-300 ${
                  active
                    ? 'w-7 bg-[#9A8AC4]'
                    : isBlank
                      ? 'w-2 border border-[#B5A9CE] bg-transparent'
                      : 'w-2 bg-[#D6CEE6]'
                }`}
              />
            );
          })}
        </div>
        <p className="text-[11px] tracking-widest text-[#9A90AE]">
          左右滑動挑選療癒小物
        </p>
      </footer>

      {/* Soft Toast */}
      {toast && (
        <div className="fixed bottom-16 left-1/2 -translate-x-1/2 z-40 px-4 py-2 rounded-full bg-[#463F57]/90 text-white text-xs tracking-wider shadow-lg backdrop-blur-md">
          {toast}
        </div>
      )}
    </div>
  );
}
