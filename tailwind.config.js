/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './App.tsx', './components/**/*.{ts,tsx}'],
  theme: {
    extend: {
      screens: {
        // Phones held sideways: wide enough to count as "md" but with very little height.
        // Declared last so it overrides the md: desktop layout.
        short: { raw: '(max-height: 500px)' },
      },
      fontFamily: {
        sans: ['Fredoka', 'ui-sans-serif', 'system-ui', 'sans-serif'],
      },
    },
  },
  plugins: [],
};
