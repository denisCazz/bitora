# CLAUDE.md

## Modern Web Guidance (Google Chrome)

Questo progetto usa la skill **Modern Web Guidance** di Google Chrome
(`.claude/skills/modern-web-guidance/SKILL.md`, pacchetto npm `modern-web-guidance` v1.0.4).

- Per ogni task HTML/CSS/JS lato client (componenti Astro, stili Tailwind, dialog, form,
  accessibilità, performance/CWV, dark mode, animazioni, ecc.) cerca **prima** la guida:
  `npx -y modern-web-guidance@latest search "<query 2-5 parole>"`, poi
  `npx -y modern-web-guidance@latest retrieve "<id>"`.
- Non usarla per backend (Prisma, API routes, server.mjs), Docker, CI o script.
- **Browser Support:** Baseline Widely available (default della skill); per feature non
  ancora Widely available applica i fallback indicati nelle guide.
- Docs: https://developer.chrome.com/docs/modern-web-guidance
