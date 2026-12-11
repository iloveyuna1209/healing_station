import { useEffect, useRef } from 'react';

interface IOSSwitchHapticOverlayProps {
  enabled: boolean;
  onTap?: () => void;
  className?: string;
}

/**
 * Full-bounds transparent `<label>` + native `<input type="checkbox" switch>` overlay for iOS.
 * On newer iOS WebKit (iOS 26.5+), programmatic JS `.click()` is blocked, so the user's
 * physical finger tap must land directly on a rendered `<label>` / native switch pair
 * (keeping native switch appearance intact and using `opacity: 0.001`, NOT `display: none`).
 */
export function IOSSwitchHapticOverlay({
  enabled,
  onTap,
  className = '',
}: IOSSwitchHapticOverlayProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const el = inputRef.current;
    if (el) {
      el.setAttribute('switch', '');
    }
  }, [enabled]);

  if (!enabled) return null;

  return (
    <label
      aria-hidden="true"
      className={`absolute inset-0 w-full h-full flex items-center justify-center cursor-pointer touch-none ${className}`}
    >
      <input
        ref={inputRef}
        type="checkbox"
        tabIndex={-1}
        onChange={() => {
          onTap?.();
        }}
        className="w-full h-full m-0 p-0 opacity-[0.001] cursor-pointer touch-none"
      />
    </label>
  );
}
