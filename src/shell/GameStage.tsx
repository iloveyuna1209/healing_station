import { Suspense, useMemo } from 'react';
import { ChevronLeft, Vibrate, VibrateOff, Volume2, VolumeX } from 'lucide-react';
import { lazy } from 'react';
import type { AudioEngine } from '../core/audio';
import type { HapticsEngine } from '../core/haptics';
import type { GameMeta, UserPreferences } from '../core/types';

interface GameStageProps {
  game: GameMeta;
  prefs: UserPreferences;
  audio: AudioEngine;
  haptics: HapticsEngine;
  onBack: () => void;
  onUpdatePrefs: (patch: Partial<UserPreferences>) => void;
}

export function GameStage({
  game,
  prefs,
  audio,
  haptics,
  onBack,
  onUpdatePrefs,
}: GameStageProps) {
  const LazyGame = useMemo(() => lazy(game.loader), [game]);

  return (
    <div
      className="relative h-[100dvh] w-full flex flex-col overflow-hidden bg-[#F4F1F8]"
      style={{
        paddingTop: 'max(env(safe-area-inset-top), 12px)',
        paddingBottom: 'max(env(safe-area-inset-bottom), 12px)',
      }}
    >
      {/* Floating minimal top HUD */}
      <header className="relative z-30 flex items-center justify-between px-4 py-1.5">
        <button
          type="button"
          onClick={() => {
            audio.playUiTap();
            haptics.trigger('light');
            onBack();
          }}
          className="flex items-center gap-1 pl-2 pr-3.5 py-1.5 rounded-full bg-white/80 backdrop-blur-md border border-[#E5DFEE] text-sm font-medium text-[#524966] shadow-xs active:scale-95 transition-transform"
        >
          <ChevronLeft className="w-4 h-4" />
          <span>大廳</span>
        </button>

        <div className="text-center">
          <h2 className="text-sm font-semibold tracking-wider text-[#463F57]">
            {game.title}
          </h2>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            aria-label="音效開關"
            onClick={() => {
              audio.unlock();
              const next = !prefs.soundEnabled;
              onUpdatePrefs({ soundEnabled: next });
              if (next) audio.playUiTap();
            }}
            className="h-8 w-8 rounded-full flex items-center justify-center bg-white/80 backdrop-blur-md border border-[#E5DFEE] text-[#5D5275] active:scale-95 transition-transform"
          >
            {prefs.soundEnabled ? (
              <Volume2 className="w-4 h-4" />
            ) : (
              <VolumeX className="w-4 h-4 text-[#A79DB9]" />
            )}
          </button>

          <button
            type="button"
            aria-label="震動開關"
            onClick={() => {
              const next = !prefs.hapticsEnabled;
              onUpdatePrefs({ hapticsEnabled: next });
              if (next) haptics.trigger('medium');
            }}
            className="h-8 w-8 rounded-full flex items-center justify-center bg-white/80 backdrop-blur-md border border-[#E5DFEE] text-[#5D5275] active:scale-95 transition-transform"
          >
            {prefs.hapticsEnabled ? (
              <Vibrate className="w-4 h-4" />
            ) : (
              <VibrateOff className="w-4 h-4 text-[#A79DB9]" />
            )}
          </button>
        </div>
      </header>

      {/* Main Game Viewport */}
      <div className="relative flex-1 min-h-0 w-full touch-none">
        <Suspense
          fallback={
            <div className="h-full w-full flex flex-col items-center justify-center gap-3 text-[#847B96]">
              <div className="w-10 h-10 rounded-full bg-[#DCD2EE] animate-breathe-orb" />
              <p className="text-xs tracking-widest">準備中…</p>
            </div>
          }
        >
          <LazyGame audio={audio} haptics={haptics} isPaused={false} />
        </Suspense>
      </div>
    </div>
  );
}
