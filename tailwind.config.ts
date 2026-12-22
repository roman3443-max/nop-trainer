import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{ts,tsx}", "./content/**/*.{md,json}"],
  theme: {
    extend: {
      colors: {
        brand: "rgb(var(--brand) / <alpha-value>)",
        "brand-dark": "rgb(var(--brand-dark) / <alpha-value>)",
        "brand-soft": "rgb(var(--brand-soft) / <alpha-value>)",
        "brand-red": "rgb(var(--brand-red) / <alpha-value>)",
        reward: "rgb(var(--reward) / <alpha-value>)",
        success: "rgb(var(--success) / <alpha-value>)",
        ink: "rgb(var(--ink) / <alpha-value>)",
        muted: "rgb(var(--muted) / <alpha-value>)",
        line: "rgb(var(--line) / <alpha-value>)",
        page: "rgb(var(--bg) / <alpha-value>)"
      },
      fontFamily: {
        heading: ["var(--font-heading)", "Montserrat", "sans-serif"],
        sans: ["var(--font-sans)", "Inter", "sans-serif"]
      }
    }
  },
  plugins: []
};

export default config;
