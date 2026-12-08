import { useTheme } from 'next-themes';
import { useEffect, useState } from 'react';

export function ThemeToggle() {
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);

  // Avoid hydration mismatch — only render after mount
  useEffect(() => { setMounted(true); }, []);
  if (!mounted) return null;

  const isDark = theme === 'dark';

  return (
    <button
      onClick={() => setTheme(isDark ? 'light' : 'dark')}
      aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
      title={isDark ? 'Light mode' : 'Dark mode'}
      className="fixed top-3 right-4 z-[9999] flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-all duration-300 active:scale-95 select-none"
      style={{
        background: isDark
          ? 'rgba(255,255,255,0.10)'
          : 'rgba(255,255,255,0.85)',
        border: isDark
          ? '1px solid rgba(255,255,255,0.18)'
          : '1px solid #D9EAF2',
        color: isDark ? 'rgba(255,255,255,0.80)' : '#486581',
        backdropFilter: 'blur(12px)',
        WebkitBackdropFilter: 'blur(12px)',
        boxShadow: isDark
          ? '0 2px 12px rgba(0,0,0,0.4)'
          : '0 1px 6px rgba(16,42,67,0.08)',
      }}
    >
      {/* Track */}
      <span
        className="relative flex h-5 w-9 shrink-0 items-center rounded-full transition-colors duration-300"
        style={{
          background: isDark
            ? 'rgba(56,189,248,0.30)'
            : 'rgba(0,168,198,0.15)',
          border: isDark
            ? '1px solid rgba(56,189,248,0.4)'
            : '1px solid rgba(0,168,198,0.3)',
        }}
      >
        {/* Thumb */}
        <span
          className="absolute h-3.5 w-3.5 rounded-full transition-all duration-300"
          style={{
            left: isDark ? '2px' : 'calc(100% - 18px)',
            background: isDark ? '#38bdf8' : '#00A8C6',
            boxShadow: isDark
              ? '0 0 6px rgba(56,189,248,0.7)'
              : '0 0 4px rgba(0,168,198,0.4)',
          }}
        />
      </span>

      {/* Icon */}
      {isDark ? (
        // Moon icon
        <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" xmlns="http://www.w3.org/2000/svg">
          <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
        </svg>
      ) : (
        // Sun icon
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="5" />
          <line x1="12" y1="1" x2="12" y2="3" />
          <line x1="12" y1="21" x2="12" y2="23" />
          <line x1="4.22" y1="4.22" x2="5.64" y2="5.64" />
          <line x1="18.36" y1="18.36" x2="19.78" y2="19.78" />
          <line x1="1" y1="12" x2="3" y2="12" />
          <line x1="21" y1="12" x2="23" y2="12" />
          <line x1="4.22" y1="19.78" x2="5.64" y2="18.36" />
          <line x1="18.36" y1="5.64" x2="19.78" y2="4.22" />
        </svg>
      )}
    </button>
  );
}
