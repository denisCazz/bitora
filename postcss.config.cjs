// Tailwind v3 via PostCSS (prima lo iniettava @astrojs/tailwind, non compatibile con Astro 7)
module.exports = {
  plugins: {
    tailwindcss: { config: './tailwind.config.cjs' },
    autoprefixer: {},
  },
};
