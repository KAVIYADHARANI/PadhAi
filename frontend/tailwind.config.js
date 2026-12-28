/** @type {import('tailwindcss').Config} */
const c = (name) => `rgb(var(--color-${name}) / <alpha-value>)`;
const tinted = (name) => ({ DEFAULT: c(name), light: c(`${name}-tint`), tint: c(`${name}-tint`) });

export default {
  darkMode: "class",
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        app: c("app"), surface: c("surface"), subtle: c("subtle"), codeblock: c("code"),
        heading: c("heading"), body: c("body"), muted: c("muted"), line: c("line"), border: c("border"),
        primary: { ...tinted("primary"), hover: c("primary-hover") },
        "on-primary": c("on-primary"), secondary: c("secondary"),
        "tutor-stage": c("tutor-stage"), "control-border": c("control-border"),
        success: tinted("success"), error: tinted("error"), warning: tinted("warning"),
        "ink-blue": c("ink-blue"), "ink-purple": c("ink-purple"),
      },
      borderRadius: { sm: "8px", DEFAULT: "12px", md: "12px", lg: "16px", xl: "16px", "2xl": "16px", "3xl": "16px", card: "16px", btn: "9999px", pill: "9999px" },
      boxShadow: {
        1: "0 1px 2px rgb(20 24 41 / .08)", 2: "0 4px 12px rgb(20 24 41 / .12)", 3: "0 12px 32px rgb(20 24 41 / .18)",
        soft: "0 1px 2px rgb(20 24 41 / .08)", card: "0 1px 2px rgb(20 24 41 / .08)", "card-hover": "0 4px 12px rgb(20 24 41 / .12)",
        dropdown: "0 4px 12px rgb(20 24 41 / .12)", panel: "0 12px 32px rgb(20 24 41 / .18)",
      },
      // Nothing smaller than 14px.
      fontSize: { xs: ["0.875rem", { lineHeight: "1.25rem" }] },
      fontFamily: {
        sans: ['"Nunito Sans"', '"Noto Sans Tamil"', '"Noto Sans Math"', "system-ui", "sans-serif"],
        heading: ['"Nunito Sans"', '"Noto Sans Tamil"', '"Noto Sans Math"', "system-ui", "sans-serif"],
        hand: ["Kalam", '"Noto Sans Tamil"', '"Noto Sans Math"', "cursive"],
      },
    },
  },
  plugins: [],
};
