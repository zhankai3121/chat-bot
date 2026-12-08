/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Noto Sans TC"', 'Inter', 'system-ui', '-apple-system', 'sans-serif'],
      },
      fontSize: {
        xs: ['0.84375rem', { lineHeight: '1.45' }], // 13.5px (was 12px)
        sm: ['0.9375rem', { lineHeight: '1.55' }], // 15px (was 14px)
        base: ['1.03125rem', { lineHeight: '1.6' }], // 16.5px (was 16px)
        lg: ['1.1875rem', { lineHeight: '1.45' }], // 19px (was 18px)
        xl: ['1.375rem', { lineHeight: '1.4' }], // 22px (was 20px)
        '2xl': ['1.625rem', { lineHeight: '1.3' }], // 26px (was 24px)
      },
    },
  },
  plugins: [],
}
