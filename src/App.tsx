import { useCallback, useEffect, useState } from 'react';
import { audioEngine } from './core/audio';
import { hapticsEngine } from './core/haptics';
import { GAME_REGISTRY } from './core/registry';
import {
  clearIntroSeenThisSession,
  hasSeenIntroThisSession,
  loadPreferences,
  markIntroSeenThisSession,
  savePreferences,
} from './core/storage';
import type { GameMeta, UserPreferences } from './core/types';
import { GameStage } from './shell/GameStage';
import { Lobby } from './shell/Lobby';
import { OrbIntro } from './shell/OrbIntro';

export function App() {
  const [prefs, setPrefs] = useState<UserPreferences>(() => loadPreferences());
  const [showIntro, setShowIntro] = useState<boolean>(
    () => !hasSeenIntroThisSession(),
  );
  const [activeGame, setActiveGame] = useState<GameMeta | null>(null);

  // Sync engines with user preferences
  useEffect(() => {
    audioEngine.setSoundEnabled(prefs.soundEnabled);
    audioEngine.setAmbientEnabled(prefs.ambientEnabled);
    hapticsEngine.setEnabled(prefs.hapticsEnabled);
    savePreferences(prefs);
  }, [prefs]);

  const handleUpdatePrefs = useCallback((patch: Partial<UserPreferences>) => {
    setPrefs((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleIntroComplete = useCallback(() => {
    markIntroSeenThisSession();
    setShowIntro(false);
  }, []);

  const handleReplayIntro = useCallback(() => {
    clearIntroSeenThisSession();
    setActiveGame(null);
    setShowIntro(true);
  }, []);

  return (
    <div className="relative h-[100dvh] w-full overflow-hidden bg-[#F4F1F8]">
      {activeGame ? (
        <GameStage
          game={activeGame}
          prefs={prefs}
          audio={audioEngine}
          haptics={hapticsEngine}
          onBack={() => setActiveGame(null)}
          onUpdatePrefs={handleUpdatePrefs}
        />
      ) : (
        <Lobby
          games={GAME_REGISTRY}
          prefs={prefs}
          audio={audioEngine}
          haptics={hapticsEngine}
          onSelectGame={(g) => setActiveGame(g)}
          onUpdatePrefs={handleUpdatePrefs}
          onReplayIntro={handleReplayIntro}
        />
      )}

      {showIntro && (
        <OrbIntro
          audio={audioEngine}
          haptics={hapticsEngine}
          onComplete={handleIntroComplete}
        />
      )}
    </div>
  );
}

export default App;
