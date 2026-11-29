# FocusPulse (Pilot)

Minimal Pomodoro & Focus Task Queue web app built to validate the **Intent → Linear → Parallel Agents → CI → GitHub Pages** autonomous delivery loop.

## Architecture
- `src/timer.js` — Pomodoro state machine (`PIN-5`)
- `src/tasks.js` — Focus task queue + persistence (`PIN-6`)
- `index.html`, `styles.css`, `src/app.js` — Web UI (`PIN-7`)
- `.github/workflows/ci-deploy.yml` — Runs `node --test` on every PR and deploys to GitHub Pages on `main`.
