import type { UserPreferences } from './types';

const PREFS_KEY = 'healing_station_prefs_v1';
const INTRO_SEEN_KEY = 'healing_station_intro_seen';

const DEFAULT_PREFS: UserPreferences = {
  soundEnabled: true,
  ambientEnabled: false,
  hapticsEnabled: true,
};

export function loadPreferences(): UserPreferences {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    return { ...DEFAULT_PREFS, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function savePreferences(prefs: UserPreferences): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore private mode / storage quota errors
  }
}

export function hasSeenIntroThisSession(): boolean {
  try {
    return sessionStorage.getItem(INTRO_SEEN_KEY) === '1';
  } catch {
    return false;
  }
}

export function markIntroSeenThisSession(): void {
  try {
    sessionStorage.setItem(INTRO_SEEN_KEY, '1');
  } catch {
    // Ignore
  }
}

export function clearIntroSeenThisSession(): void {
  try {
    sessionStorage.removeItem(INTRO_SEEN_KEY);
  } catch {
    // Ignore
  }
}
