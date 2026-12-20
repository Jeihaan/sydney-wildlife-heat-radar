/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: [
          "Inter",
          "-apple-system",
          "BlinkMacSystemFont",
          "Segoe UI",
          "Roboto",
          "sans-serif",
        ],
        mono: [
          "ui-monospace",
          "SFMono-Regular",
          "Menlo",
          "Monaco",
          "Consolas",
          "monospace",
        ],
      },
      colors: {
        ops: {
          bg: "#0b1118",
          panel: "#111a24",
          card: "#162230",
          border: "#223244",
          text: "#e6edf3",
          muted: "#8ea0b5",
        },
        risk: {
          low: "#5d8c78",
          elevated: "#d9a036",
          high: "#d96b27",
          critical: "#c82d3a",
        },
      },
    },
  },
  plugins: [],
};
