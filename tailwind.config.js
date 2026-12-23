const themed = (name) => ({ opacityValue }) => {
  const alpha = Number(opacityValue)
  if (opacityValue === undefined || String(opacityValue).startsWith('var(') || !(alpha < 1)) {
    return `var(${name})`
  }
  return `color-mix(in srgb, var(${name}) ${Math.round(alpha * 100)}%, transparent)`
}

/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./newtab.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        page: themed('--bg-page'),
        surface: themed('--bg-surface'),
        panel: themed('--bg-panel'),
        subtle: themed('--bg-subtle'),
        ink: {
          DEFAULT: themed('--ink-primary'),
          active: themed('--ink-active'),
          secondary: themed('--ink-secondary'),
          muted: themed('--ink-muted'),
          faint: themed('--ink-faint'),
          inverse: themed('--ink-inverse'),
        },
        line: {
          outer: themed('--border-outer'),
          DEFAULT: themed('--border-card'),
          btn: themed('--border-btn'),
          chip: themed('--border-chip'),
        },
        accent: {
          DEFAULT: themed('--accent'),
          bg: themed('--accent-bg'),
          on: themed('--on-accent'),
          ink: themed('--accent-ink'),
        },
        danger: {
          DEFAULT: themed('--chip-high-ink'),
          bg: themed('--chip-high-bg'),
        },
        warn: {
          DEFAULT: themed('--chip-med-ink'),
          bg: themed('--chip-med-bg'),
        },
      },
      fontFamily: {
        sans: ['Inter', '-apple-system', 'BlinkMacSystemFont', 'sans-serif'],
        mono: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'Monaco', 'Consolas', 'monospace'],
      },
      fontSize: {
        '2xs': ['10px', '1.45'],
        xs: ['11px', '1.45'],
        sm: ['12px', '1.45'],
        base: ['13px', '1.45'],
        md: ['14px', '1.45'],
        lg: ['16px', '1.4'],
        xl: ['24px', '1.2'],
      },
      borderRadius: {
        tile: '3px',
        chip: '4px',
        cell: '6px',
        inner: '8px',
        card: '12px',
      },
      boxShadow: {
        input: 'var(--shadow-input)',
        card: 'var(--shadow-card)',
        popover: 'var(--shadow-popover)',
      },
    },
  },
  plugins: [
    require('@tailwindcss/typography'),
  ],
}
