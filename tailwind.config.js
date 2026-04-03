/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      boxShadow: {
        glow: '0 0 24px rgba(34, 211, 238, 0.35)',
        panel: '0 20px 60px rgba(15, 23, 42, 0.65)',
      },
      backgroundImage: {
        'radial-glow': 'radial-gradient(circle at top, rgba(34,211,238,0.25), transparent 55%)',
      },
    },
  },
  plugins: [],
}

