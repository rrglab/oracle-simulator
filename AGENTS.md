# Development

Use Node.js 20+. Entry point: src/index.mjs; CLI: scripts/simulate.mjs.
Run npm run test:core; npm test also checks the optional Python/SciPy solver.
Keep simulation inputs explicit, deterministic and bounded. Separate assumptions,
observations, modeled outcomes and empirical evidence. Preserve upstream MIT notices.
Do not add hidden network dependencies or execute code from simulation input.

Browser entry: web/index.html and web/app.mjs. Run npm run test:web, then
serve dist/ with npm start. The browser is local-only; the optional SciPy
solver is CLI-only. Keep the public release boundary unchanged.
