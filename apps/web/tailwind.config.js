/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        'success': '#15803D',
        'success-container': '#DCFCE7',
        'warning': '#B45309',
        'warning-container': '#FEF3C7',
        'admin-accent': '#B45309',
        'admin-accent-light': '#D97706',
        'admin-ink': '#1B2A3D',
        'admin-muted': '#5A6778',
        'admin-bg': '#FAF8F3',
        'admin-panel': '#F3F0E8',
        'admin-border': '#E4DFD3',
        'admin-danger': '#B91C1C',
        'admin-danger-container': '#FEE2E2',
        'light-primary': '#263B4E',
        'light-on-primary': '#FFFFFF',
        'light-primary-container': '#3D5266',
        'light-surface-container-lowest': '#FFFFFF',
        'light-surface-container-high': '#EBE8E2',
      },
      fontFamily: {
        screenplay: ['Courier Prime', 'Courier New', 'monospace'],
        mono: ['JetBrains Mono', 'IBM Plex Mono', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
    },
  },
  plugins: [],
};
