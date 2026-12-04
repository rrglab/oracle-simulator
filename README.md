# Oracle Simulator

A local open-source toolkit for building, running and comparing simulations from
explicit assumptions. Ask a supported question or provide a structured model.

## Quick start

Requires Node.js 20+. The core has no external runtime dependencies, no network
calls and no API keys. The optional thermal composition example requires Python 3
and SciPy. Use the [v0.1.0 public source release](https://github.com/rrglab/oracle-simulator/releases/tag/v0.1.0) for a pinned snapshot. **AI agent?** Read [AGENTS.md](AGENTS.md).

```sh
npm run test:core
npm run simulate -- question "What happens to waiting times with 2 service points if demand increases by 25%?"
npm run simulate -- explore src/examples/resource-dynamics.json 100
```

For the optional solver: install SciPy in your Python environment, then run
`npm test` to include the continuous-time integration checks.

## Library

```js
import {simulateQuestion, explore, discover, replay} from "./src/index.mjs";

const result = await simulateQuestion("How quickly does a cup cool from 80°C to 30°C at ambient 20°C?");
console.log(result.plan.fields); // extracted values and illustrative assumptions
console.log(result.result);      // recorded simulation results
```

The CLI also accepts `discover OBSERVATIONS.json` and
`replay MODEL.json CANDIDATE.json`. The question mode accepts an optional JSON
file of numeric assumption overrides.

## Included capabilities

- Discrete-event queue experiments using paired random streams.
- Bounded question templates for queues, heat exchange, reservoir balance,
  adoption, and selected coupled processes. Unsupported questions abstain.
- Dynamic scenario exploration across supplied world models, policies, rules,
  and shocks, with random and adaptive search, replay, and ablations.
- Symbolic residual discovery using the already-public Idea Factory engine:
  training selection, separate holdout validation, and executable hypotheses.
- Typed engine ports, delayed feedback, deterministic checkpoint branching,
  and queue/thermal co-simulation.
- Optional local SciPy thermal solver composition.

Example model files live in `src/examples/`. Exploration and discovery input
schemas are documented in [Idea Factory](https://github.com/rrglab/idea-factory).
The compiled engine files retain upstream MIT provenance and notices under
`src/vendor/idea-factory/`.

## Limitations

Simulated outcomes depend on supplied assumptions. They are not real-world
predictions or causal proof. The symbolic discovery grammar is bounded;
independent observations and actual interventions are necessary for empirical
validation. Question parsing is template-based, not general semantic inference.
The public library is an experimental toolkit, not a production decision engine.

MIT licensed.
