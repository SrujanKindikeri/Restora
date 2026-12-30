/** @type {import('tailwindcss').Config} */
export default {
  darkMode: ["class", '[data-theme="dark"]'],
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: [
          "Inter",
          "-apple-system",
          "BlinkMacSystemFont",
          "SF Pro Display",
          "Segoe UI",
          "Roboto",
          "sans-serif",
        ],
      },
      colors: {
        restora: {
          bg: "var(--bg-primary)",
          "bg-secondary": "var(--bg-secondary)",
          ink: "var(--text-primary)",
          slate: "var(--text-secondary)",
          muted: "var(--text-muted)",
          border: "var(--border-subtle)",
          accent: "var(--accent-primary)",
          "accent-hover": "var(--accent-hover)",
          "accent-soft": "var(--accent-soft)",
        },
      },
      boxShadow: {
        glass: "var(--shadow-glass)",
        "glass-hover": "var(--shadow-glass-hover)",
        "glass-sm": "var(--shadow-glass-sm)",
        "glass-floating": "var(--shadow-floating)",
      },
      borderRadius: {
        xl: "var(--radius-xl)",
        "2xl": "var(--radius-2xl)",
        "3xl": "var(--radius-3xl)",
      },
    },
  },
  plugins: [],
};
