/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        serif: ['Newsreader', 'Georgia', 'Cambria', 'Times New Roman', 'serif'],
        sans: ['Plus Jakarta Sans', '-apple-system', 'BlinkMacSystemFont', 'sans-serif'],
        mono: ['JetBrains Mono', 'monospace'],
        academic: ['KaTeX_Main', 'Newsreader', 'Times New Roman', 'serif'],
      },
      colors: {
        apple: {
          canvas: '#F5F5F7',
          ink: '#1D1D1F',
          secondary: '#86868B',
          border: 'rgba(0, 0, 0, 0.07)',
        },
        ivory: '#FAF8F5',
        paper: '#FFFFFF',
        ink: '#161618',
        mitred: '#750014',
        forest: '#155E3B',
        amberHint: '#B45309',
      },
    },
  },
  plugins: [],
};
