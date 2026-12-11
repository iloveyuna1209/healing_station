/**
 * Cross-platform Haptics Engine
 * - Android / Chrome: navigator.vibrate()
 * - iOS 17.4+ Safari: Hidden <input type="checkbox" switch> label-click hack
 *   to trigger native Taptic Engine light feedback on discrete user taps.
 * - Fallback: silent no-op (audio + visual squash/shake cover the tactile feel).
 */

export type HapticKind = 'tick' | 'light' | 'medium' | 'heavy' | 'burst';

const PATTERNS: Record<HapticKind, number | number[]> = {
  tick: 5,
  light: 9,
  medium: 16,
  heavy: 24,
  burst: [14, 28, 22, 30, 10],
};

export class HapticsEngine {
  private enabled = true;
  private iosLabel: HTMLLabelElement | null = null;
  private lastTriggerAt = 0;
  private readonly supportsVibrate: boolean;
  private readonly isIOS: boolean;

  constructor() {
    this.supportsVibrate =
      typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
    this.isIOS =
      typeof navigator !== 'undefined' &&
      (/iPad|iPhone|iPod/.test(navigator.userAgent) ||
        (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));

    if (this.isIOS && typeof document !== 'undefined') {
      this.setupIOSSwitchHack();
    }
  }

  private setupIOSSwitchHack(): void {
    const id = '__hs_ios_haptic_switch__';
    if (document.getElementById(id)) return;

    const input = document.createElement('input');
    input.type = 'checkbox';
    input.id = id;
    input.setAttribute('switch', '');
    input.setAttribute('aria-hidden', 'true');
    input.tabIndex = -1;
    Object.assign(input.style, {
      position: 'fixed',
      left: '-9999px',
      top: '-9999px',
      opacity: '0',
      pointerEvents: 'none',
    });

    const label = document.createElement('label');
    label.htmlFor = id;
    label.setAttribute('aria-hidden', 'true');
    Object.assign(label.style, {
      position: 'fixed',
      left: '-9999px',
      top: '-9999px',
      opacity: '0',
      pointerEvents: 'none',
    });

    document.body.appendChild(input);
    document.body.appendChild(label);
    this.iosLabel = label;
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  trigger(kind: HapticKind = 'light', minIntervalMs = 24): void {
    if (!this.enabled) return;
    const now = performance.now();
    if (now - this.lastTriggerAt < minIntervalMs) return;
    this.lastTriggerAt = now;

    if (this.supportsVibrate) {
      try {
        navigator.vibrate(PATTERNS[kind]);
        return;
      } catch {
        // Ignore blocked vibrate calls
      }
    }

    if (this.isIOS && this.iosLabel) {
      try {
        this.iosLabel.click();
      } catch {
        // Ignore
      }
    }
  }

  pattern(ms: number[]): void {
    if (!this.enabled) return;
    if (this.supportsVibrate) {
      try {
        navigator.vibrate(ms);
        return;
      } catch {
        // Ignore
      }
    }
    if (this.isIOS && this.iosLabel) {
      try {
        this.iosLabel.click();
      } catch {
        // Ignore
      }
    }
  }
}

export const hapticsEngine = new HapticsEngine();
