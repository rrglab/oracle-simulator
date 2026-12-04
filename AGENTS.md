# Development

Use Node.js 20+. Entry point: src/index.mjs; CLI: scripts/simulate.mjs.
Run npm run test:core; npm test also checks the optional Python/SciPy solver.
Keep simulation inputs explicit, deterministic and bounded. Separate assumptions,
observations, modeled outcomes and empirical evidence. Preserve upstream MIT notices.
Do not add hidden network dependencies or execute code from simulation input.
