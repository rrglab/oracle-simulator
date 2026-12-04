import { createHash } from "../../browser-hash.mjs";
const fail = (message) => { throw new Error(message); };
const obj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const nonempty = (v) => typeof v === "string" && !!v.trim();
const finite = (v) => typeof v === "number" && Number.isFinite(v);
const int = (v, min, max) => Number.isSafeInteger(v) && Number(v) >= min && Number(v) <= max;
const array = (v, min, max) => Array.isArray(v) && v.length >= min && v.length <= max;
const strings = (v) => array(v, 1, 100) && v.every(nonempty);
function unique(items, label) {
    if (new Set(items.map(x => x.id)).size !== items.length)
        fail("Duplicate " + label);
}
function validate(p, budget) {
    if (!obj(p) || p.schemaVersion !== "exploration.v1" || !nonempty(p.title) ||
        !int(p.seed, 0, 0xffffffff) || !int(p.horizon, 1, 120) ||
        !int(budget, 1, 10000) || !int(p.maxShocks, 0, p.horizon))
        fail("Invalid exploration settings");
    if (p.objective !== undefined && !["stress", "opportunity", "both"].includes(p.objective))
        fail("Invalid objective");
    if (!obj(p.initial) || !obj(p.weights))
        fail("Invalid state/weights");
    const keys = Object.keys(p.initial);
    if (!array(keys, 1, 64) || !keys.every(k => nonempty(k) && !["__proto__", "constructor", "prototype"].includes(k) && finite(p.initial[k])))
        fail("Invalid initial state");
    const metric = (v) => typeof v === "string" && keys.includes(v);
    if (!Object.keys(p.weights).length || !Object.entries(p.weights).every(([k, v]) => metric(k) && finite(v)))
        fail("Invalid weights");
    const effects = (v) => array(v, 1, 64) && v.every(e => obj(e) && metric(e.metric) && finite(e.delta) &&
        ((e.source === undefined && e.scale === undefined) || (metric(e.source) && finite(e.scale))));
    const rules = (v) => {
        if (!array(v, 0, 64) || !v.every(r => obj(r) && nonempty(r.id) && effects(r.effects) &&
            (r.when === undefined || (array(r.when, 1, 16) && r.when.every(c => obj(c) && metric(c.metric) && typeof c.op === "string" && ["lt", "lte", "gt", "gte"].includes(c.op) && finite(c.value))))))
            return false;
        unique(v, "rule id within rule set");
        return true;
    };
    if (!array(p.worlds, 1, 16) || !p.worlds.every(w => obj(w) && nonempty(w.id) && strings(w.assumptions) && rules(w.rules)))
        fail("Invalid worlds");
    if (!array(p.mechanisms, 0, 12) || !p.mechanisms.every(m => obj(m) && nonempty(m.id) && nonempty(m.hypothesis) && nonempty(m.nextTest) && rules(m.rules) && m.rules.length > 0))
        fail("Invalid mechanisms");
    if (!array(p.policies, 2, 16) || !p.policies.every(q => obj(q) && nonempty(q.id) && rules(q.rules)))
        fail("Invalid policies");
    if (!array(p.shocks, 0, 64) || !p.shocks.every(s => obj(s) && nonempty(s.id) && nonempty(s.assumption) && effects(s.effects)))
        fail("Invalid shocks");
    if (p.maxShocks && !p.shocks.length)
        fail("No shocks supplied");
    if (!array(p.descriptors, 1, 3) || !p.descriptors.every(d => obj(d) && metric(d.metric) && finite(d.width) && d.width > 0))
        fail("Invalid descriptors");
    for (const [items, label] of [[p.worlds, "world"], [p.mechanisms, "mechanism"], [p.policies, "policy"], [p.shocks, "shock"]])
        unique(items, label);
    const ruleCost = (rr) => rr.reduce((n, r) => n + r.effects.length + (r.when?.length ?? 0), 0);
    const cost = Math.max(...p.worlds.map(w => ruleCost(w.rules))) + p.mechanisms.reduce((n, m) => n + ruleCost(m.rules), 0) +
        Math.max(...p.policies.map(q => ruleCost(q.rules))) + Math.max(0, ...p.shocks.map(s => s.effects.length)) + keys.length;
    if ((2 * budget + 4 * (p.horizon + p.mechanisms.length + 2)) * p.horizon * p.policies.length * cost > 100_000_000)
        fail("Exploration work limit exceeded");
}
function checked(n) { if (!Number.isFinite(n))
    fail("Non-finite simulation result"); return n; }
function condition(s, c) {
    const x = s[c.metric];
    switch (c.op) {
        case "lt": return x < c.value;
        case "lte": return x <= c.value;
        case "gt": return x > c.value;
        case "gte": return x >= c.value;
    }
}
function apply(s, effects) {
    const d = Object.create(null);
    for (const e of effects)
        d[e.metric] = checked((d[e.metric] ?? 0) + e.delta + (e.source === undefined ? 0 : s[e.source] * e.scale));
    return Object.fromEntries(Object.keys(s).map(k => [k, checked(s[k] + (d[k] ?? 0))]));
}
function advance(p, rules, before, shock) {
    const snapshot = shock === undefined ? { ...before } : apply(before, p.shocks[shock].effects);
    const after = apply(snapshot, rules.filter(r => !r.when || r.when.every(c => condition(snapshot, c))).flatMap(r => r.effects));
    return { snapshot, after };
}
/** Validated one-step model for comparing predictions with observed transitions. */
export function createTransitionModel(p) {
    validate(p, 1);
    const keys = Object.keys(p.initial);
    return (before, world, policy, mechanisms = [], shock) => {
        if (!obj(before) || Object.keys(before).length !== keys.length || !keys.every(k => Object.hasOwn(before, k) && finite(before[k])))
            fail("Invalid observed state");
        if (!int(world, 0, p.worlds.length - 1) || !int(policy, 0, p.policies.length - 1) ||
            !array(mechanisms, 0, p.mechanisms.length) || !mechanisms.every(i => int(i, 0, p.mechanisms.length - 1)) ||
            new Set(mechanisms).size !== mechanisms.length || (shock !== undefined && !int(shock, 0, p.shocks.length - 1)))
            fail("Invalid transition context");
        return advance(p, [...p.worlds[world].rules, ...mechanisms.flatMap(i => p.mechanisms[i].rules), ...p.policies[policy].rules], before, shock);
    };
}
function simulate(p, c, q, trace = false) {
    let state = { ...p.initial };
    const history = [];
    const rr = [...p.worlds[c.world].rules, ...c.mechanisms.flatMap(i => p.mechanisms[i].rules), ...q.rules];
    const events = new Map(c.events.map(e => [e.step, e.shock]));
    for (let t = 0; t < p.horizon; t++) {
        const shock = events.get(t);
        state = advance(p, rr, state, shock).after;
        if (trace)
            history.push({ ...state });
    }
    const score = checked(Object.entries(p.weights).reduce((s, [k, w]) => s + state[k] * w, 0));
    return { outcome: { policy: q.id, score, final: state, descriptors: p.descriptors.map(d => checked(Math.floor(state[d.metric] / d.width))) }, history };
}
class Rng {
    state;
    constructor(state) {
        this.state = state;
    }
    next() { let t = this.state = (this.state + 0x6D2B79F5) >>> 0; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
    pick(n) { return Math.floor(this.next() * n); }
}
const nominalCandidate = () => ({ world: 0, mechanisms: [], events: [] });
function random(p, r) {
    const events = [];
    const count = r.pick(p.maxShocks + 1);
    const slots = Array.from({ length: p.horizon }, (_, i) => i);
    for (let i = 0; i < count; i++) {
        const j = r.pick(slots.length);
        events.push({ step: slots.splice(j, 1)[0], shock: r.pick(p.shocks.length) });
    }
    return { world: r.pick(p.worlds.length), mechanisms: p.mechanisms.flatMap((_, i) => r.next() < .5 ? [i] : []), events: events.sort((a, b) => a.step - b.step) };
}
function mutate(p, c, r) {
    const next = { world: c.world, mechanisms: [...c.mechanisms], events: c.events.map(e => ({ ...e })) };
    switch (r.pick(4)) {
        case 0:
            next.world = r.pick(p.worlds.length);
            break;
        case 1:
            if (p.mechanisms.length) {
                const i = r.pick(p.mechanisms.length);
                next.mechanisms = next.mechanisms.includes(i) ? next.mechanisms.filter(j => j !== i) : [...next.mechanisms, i].sort((a, b) => a - b);
            }
            break;
        case 2:
            if (next.events.length)
                next.events.splice(r.pick(next.events.length), 1);
            break;
        case 3:
            if (p.maxShocks) {
                const free = Array.from({ length: p.horizon }, (_, i) => i).filter(t => !next.events.some(e => e.step === t));
                if (next.events.length < p.maxShocks && free.length)
                    next.events.push({ step: free[r.pick(free.length)], shock: r.pick(p.shocks.length) });
                else if (next.events.length) {
                    const e = next.events[r.pick(next.events.length)];
                    if (free.length && r.next() < .5)
                        e.step = free[r.pick(free.length)];
                    else
                        e.shock = r.pick(p.shocks.length);
                }
            }
            break;
    }
    next.events.sort((a, b) => a.step - b.step);
    return next;
}
function digest(value) { return createHash("sha256").update(JSON.stringify(value)).digest("hex"); }
function validateCandidate(p, c) {
    if (!obj(c) || !int(c.world, 0, p.worlds.length - 1) || !array(c.mechanisms, 0, p.mechanisms.length) ||
        !c.mechanisms.every(i => int(i, 0, p.mechanisms.length - 1)) || new Set(c.mechanisms).size !== c.mechanisms.length ||
        !array(c.events, 0, p.maxShocks) || !c.events.every(e => obj(e) && int(e.step, 0, p.horizon - 1) && int(e.shock, 0, p.shocks.length - 1)) ||
        new Set(c.events.map(e => e.step)).size !== c.events.length)
        fail("Invalid replay candidate");
}
export function replay(p, c) {
    validate(p, 1);
    validateCandidate(p, c);
    return { problemHash: digest(p), candidate: c, policies: p.policies.map(q => simulate(p, c, q, true)) };
}
export function explore(p, budget = 200) {
    validate(p, budget);
    const nominal = nominalCandidate();
    const base = p.policies.map(q => simulate(p, nominal, q).outcome);
    const evaluate = (candidate) => {
        const outcomes = p.policies.map(q => simulate(p, candidate, q).outcome);
        return { candidate, outcomes, severity: checked(Math.max(...outcomes.map((o, i) => base[i].score - o.score))), opportunity: checked(Math.max(...outcomes.map((o, i) => o.score - base[i].score))) };
    };
    function search(adaptive) {
        const r = new Rng(p.seed);
        const archive = new Map();
        const cells = [];
        const candidates = new Set();
        const byPolicy = base.map(o => ({ candidate: nominal, outcome: o }));
        const upsideByPolicy = base.map(o => ({ candidate: nominal, outcome: o }));
        let best;
        let bestOpportunity;
        let ev = 0;
        for (let n = 0; n < budget; n++) {
            let parent;
            if (adaptive && n > 8 && r.next() < .8 && best && bestOpportunity) {
                const positive = p.objective === "opportunity" || (p.objective === "both" && r.next() < .5);
                if (r.next() < .5)
                    parent = (positive ? bestOpportunity : best).candidate;
                else {
                    const cell = archive.get(cells[r.pick(cells.length)]);
                    parent = (positive ? cell.best : cell.worst).candidate;
                }
            }
            const c = n === 0 ? nominal : parent ? mutate(p, parent, r) : random(p, r);
            const e = evaluate(c);
            ev++;
            candidates.add(JSON.stringify(c));
            if (!best || e.severity > best.severity)
                best = e;
            if (!bestOpportunity || e.opportunity > bestOpportunity.opportunity)
                bestOpportunity = e;
            for (const [i, o] of e.outcomes.entries()) {
                if (o.score < byPolicy[i].outcome.score)
                    byPolicy[i] = { candidate: c, outcome: o };
                if (o.score > upsideByPolicy[i].outcome.score)
                    upsideByPolicy[i] = { candidate: c, outcome: o };
                const cell = JSON.stringify([o.policy, c.world, ...o.descriptors]);
                const old = archive.get(cell);
                // Quality-diversity: retain both extrema within each distinct outcome cell.
                const entry = { cell, candidate: c, outcome: o };
                if (!old) {
                    archive.set(cell, { worst: entry, best: entry });
                    cells.push(cell);
                }
                else {
                    if (o.score < old.worst.outcome.score)
                        old.worst = entry;
                    if (o.score > old.best.outcome.score)
                        old.best = entry;
                }
            }
        }
        const selected = best;
        // One-factor removal, not causal proof; replay all policies in the same alternative.
        function ablate(chosen, metric) {
            const results = [];
            const add = (removed, c) => { const e = evaluate(c); results.push({ removed, severity: e.severity, opportunity: e.opportunity, delta: checked(chosen[metric] - e[metric]), candidate: c, policyScoreDeltas: e.outcomes.map((o, i) => ({ policy: o.policy, delta: checked(o.score - chosen.outcomes[i].score) })) }); };
            for (const e of chosen.candidate.events)
                add("shock:" + p.shocks[e.shock].id + "@" + e.step, { ...chosen.candidate, events: chosen.candidate.events.filter(x => x.step !== e.step) });
            for (const m of chosen.candidate.mechanisms)
                add("mechanism:" + p.mechanisms[m].id, { ...chosen.candidate, mechanisms: chosen.candidate.mechanisms.filter(i => i !== m) });
            if (chosen.candidate.world !== 0)
                add("world:" + p.worlds[chosen.candidate.world].id, { ...chosen.candidate, world: 0 });
            return results;
        }
        const ablations = ablate(selected, "severity"), opportunityAblations = ablate(bestOpportunity, "opportunity");
        return { method: adaptive ? "adaptive" : "random", evaluations: ev, uniqueCandidates: candidates.size, policyRollouts: ev * p.policies.length,
            best: selected, bestOpportunity: bestOpportunity, worstByPolicy: byPolicy, bestByPolicy: upsideByPolicy, distinctCells: archive.size,
            archive: [...archive.values()].sort((a, b) => a.worst.outcome.score - b.worst.outcome.score).slice(0, 100),
            archiveTruncated: archive.size > 100, ablations, opportunityAblations, ablationEvaluations: ablations.length + opportunityAblations.length, ablationPolicyRollouts: (ablations.length + opportunityAblations.length) * p.policies.length };
    }
    const payload = { schemaVersion: "exploration-receipt.v1", problemHash: digest(p), seed: p.seed, budget, objective: p.objective ?? "stress", baseline: base, baselinePolicyRollouts: p.policies.length,
        random: search(false), adaptive: search(true),
        hypotheses: p.mechanisms.map(m => ({ id: m.id, hypothesis: m.hypothesis, nextTest: m.nextTest, status: "untested" })),
        limitation: "Synthetic conditional results, not predictions or evidence. Alternative worlds, rules and candidate mechanisms are supplied by a human or agent; search composes them but cannot invent arbitrary new mechanisms. One-factor ablations are model-conditional." };
    return { ...payload, receiptHash: digest(payload) };
}
//# sourceMappingURL=index.js.map