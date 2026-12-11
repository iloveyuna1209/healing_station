/**
 * Cross-platform Haptics Engine
 * - Android / Chrome: navigator.vibrate()
 * - iOS 17.4+ Safari: Hidden <input type="checkbox" switch> label-click hack
 *   to trigger native Taptic Engine light feedback on discrete user taps.
 * - Fallback: silent no-op (audio + visual squash/shake cover the tactile feel).
 */

export type HapticKind = 'tick' | 'light' | 'medium' | 'heavy' | 'burst';

const PATTERNS: Record<HapticKind, number | number[]> = {
  tick: 12,
  light: 18,
  medium: 28,
  heavy: 42,
  burst: [25, 35, 38, 35, 22],
};

export class HapticsEngine {
  private enabled = true;
  private iosLabel: HTMLLabelElement | null = null;
  private iosInput: HTMLInputElement | null = null;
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
    const existingInput = document.getElementById(id) as HTMLInputElement | null;
    if (existingInput) {
      this.iosInput = existingInput;
      this.iosLabel = document.querySelector(`label[for="${id}"]`);
      return;
    }

    // Must remain inside the viewport with non-zero size & opacity > 0
    // so iOS WebKit lays out the native switch control and fires Taptic Engine.
    const wrapper = document.createElement('div');
    wrapper.setAttribute('aria-hidden', 'true');
    Object.assign(wrapper.style, {
      position: 'fixed',
      top: '0px',
      left: '0px',
      width: '2px',
      height: '2px',
      overflow: 'hidden',
      opacity: '0.001',
      pointerEvents: 'none',
      zIndex: '-1',
    });

    const input = document.createElement('input');
    input.type = 'checkbox';
    input.id = id;
    input.setAttribute('switch', '');
    input.tabIndex = -1;

    const label = document.createElement('label');
    label.htmlFor = id;
    label.textContent = 'h';

    wrapper.appendChild(input);
    wrapper.appendChild(label);
    document.body.appendChild(wrapper);

    this.iosInput = input;
    this.iosLabel = label;
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  isIOSDevice(): boolean {
    return this.isIOS;
  }

  getModeLabel(): string {
    if (this.supportsVibrate) return 'Web Vibrate';
    if (this.isIOS) return 'iOS Taptic';
    return '不支援硬體震動';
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

    if (this.isIOS) {
      if (!this.iosLabel) this.setupIOSSwitchHack();
      try {
        this.iosLabel?.click();
      } catch {
        // Fallback: toggle input directly
        try {
          this.iosInput?.click();
        } catch {
          // Ignore
        }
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
