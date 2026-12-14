# Oracle Simulator

A local source-available toolkit for building, running and comparing simulations from
explicit assumptions. Ask a supported question or provide a structured model.

## Browser workbench

Run locally without accounts, API keys or paid services:

```sh
npm run build
npm start
```

Open http://127.0.0.1:8080. Choose a question template, review or override the
assumptions, run scenarios, inspect tables and time-series charts, retain a
reference run, and export inputs and results as JSON. Load your own scenario
or observation JSON, or use the synthetic examples. A supported discovery can
be added to a new exploration as an optional, untested hypothesis. Unsupported
questions abstain. The browser performs computations in a cancellable worker;
the optional continuous SciPy solver remains a CLI feature.

Static hosting: serve the generated `dist/` directory. No backend is required.
The browser build changes only the pinned engines' crypto import to the local
SHA-256 implementation; the original vendor files remain unchanged.

## Optional language model support

The public static site supports any AI model through the **Use an AI model**
panel: create a prompt, copy it to your model, paste its JSON response, validate
and review the proposed simulation, then run. No API keys are sent to the
static site.

For direct generation, start the local server with an OpenAI-compatible API
base URL and model identifier. Set the key through your shell or secret manager
only if your provider requires one:

```sh
export ORACLE_MODEL_BASE_URL=http://127.0.0.1:11434/v1
export ORACLE_MODEL_ID=your-installed-model
npm run build
npm start
```

Open http://127.0.0.1:8080 (use the numeric loopback address). Optional
`ORACLE_MODEL_API_KEY` stays on the local server. HTTPS endpoints are also
supported; requests may incur provider costs and send the question to that
provider. No automatic fallback, external tool use or model-directed code
execution. Generation requires an explicit click. The model returns a bounded
declarative scenario or abstains; it does not calculate the results. Generated
assumptions must be reviewed before execution.

CLI: `npm run simulate -- propose "Your question"` prints a validated
proposal, not a simulation result. `npm run simulate -- prompt "Your question"`
prints the portable prompt without calling a provider.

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

## Verification

`npm run test:web` verifies that browser-adapted engines produce the same
results as the Node library. For end-to-end tests, install Python Playwright
and Chromium, build the site and run `python3 scripts/test-browser.py`.
The tests exercise desktop/mobile layouts, actual interactions, export and
the absence of external requests.

[RSAL 1.0](LICENSE), source-available.

## Licensing (prospective)
[RSAL 1.0](LICENSE): up to two commercial human users free; from the third a commercial license is required. AI agents do not count. Prior MIT grants remain valid. [Paid subscriptions](https://github.com/rrglab/rrglab/blob/main/COMMERCIAL-SUBSCRIPTION-POLICY.txt).
