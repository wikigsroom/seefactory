import type { Config } from "tailwindcss";

export default {
  darkMode: ["class"],
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        admin: {
          bg: "#070A0F",
          panel: "#0D121A",
          panel2: "#121A24",
          line: "rgba(190, 211, 230, 0.14)",
          text: "#E6EEF8",
          muted: "#8B9BAE",
          cyan: "#4DD8FF",
          amber: "#F3B35D",
          rose: "#FF5C8A",
          violet: "#8B7DFF"
        }
      },
      borderRadius: {
        card: "8px"
      },
      boxShadow: {
        glow: "0 0 40px rgba(77, 216, 255, 0.12)"
      }
    }
  },
  plugins: []
} satisfies Config;
