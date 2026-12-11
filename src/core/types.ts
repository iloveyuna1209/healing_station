import type { ComponentType } from 'react';
import type { AudioEngine } from './audio';
import type { HapticsEngine } from './haptics';

export interface GameProps {
  audio: AudioEngine;
  haptics: HapticsEngine;
  isPaused: boolean;
}

export interface GameMeta {
  id: string;
  title: string;
  subtitle: string;
  description: string;
  tags: string[];
  accent: string;
  accentSoft: string;
  coverImage: string;
  order: number;
  loader: () => Promise<{ default: ComponentType<GameProps> }>;
}

export interface UserPreferences {
  soundEnabled: boolean;
  ambientEnabled: boolean;
  hapticsEnabled: boolean;
}
