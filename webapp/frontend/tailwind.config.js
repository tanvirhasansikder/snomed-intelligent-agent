/** @type {import('tailwindcss').Config} */
// Design tokens. A clinical reference tool: navy "chart ink" on light grey paper, squared corners,
// borders rather than shadows, Public Sans for the interface and Source Serif for concept names and notes.
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    borderRadius: { none: "0", sm: "2px", DEFAULT: "3px", md: "3px", lg: "4px", xl: "5px", full: "9999px" },
    extend: {
      colors: {
        paper: "#F3F4F1",
        surface: "#FFFFFF",
        ink: { DEFAULT: "#1D2321", 2: "#3D4542", 3: "#646D69", 4: "#939A96" },
        rule: { DEFAULT: "#D9DDD8", strong: "#BEC4BF" },
        wash: "#ECEEEA",
        focus: "#23406E",
        brand: { DEFAULT: "#23406E", 600: "#1B3459", 700: "#152946", soft: "#E6EBF3", tint: "#F1F4F8", line: "#C3CEDF" },
        marker: { DEFAULT: "#FFE680", soft: "#FFF4C2" },
        supported: { DEFAULT: "#1E7A5A", soft: "#E2F1EA" },
        memory: { DEFAULT: "#A86B12", soft: "#F9EFDC" },
        false: { DEFAULT: "#B8392F", soft: "#F8E5E2" },
        unknown: { DEFAULT: "#5F47A8", soft: "#ECE8F7" },
      },
      fontFamily: {
        sans: ['"Public Sans"', "system-ui", "sans-serif"],
        serif: ['"Source Serif 4"', "Georgia", "serif"],
        mono: ['"IBM Plex Mono"', "ui-monospace", "monospace"],
      },
      fontSize: {
        xs: ["12px", "16px"], sm: ["13.5px", "20px"], base: ["15px", "23px"], md: ["16.5px", "25px"],
        lg: ["19px", "27px"], xl: ["25px", "31px"], "2xl": ["32px", "38px"], "3xl": ["42px", "48px"],
      },
      boxShadow: {
        pop: "0 1px 0 rgba(29,35,33,.04), 0 6px 18px -4px rgba(29,35,33,.16)",
        node: "none",
      },
      keyframes: {
        rise: { from: { opacity: "0" }, to: { opacity: "1" } },
        pulseline: { "0%,100%": { opacity: ".35" }, "50%": { opacity: "1" } },
      },
      animation: { rise: "rise .2s ease-out both", pulseline: "pulseline 1.4s ease-in-out infinite" },
    },
  },
  plugins: [],
};
