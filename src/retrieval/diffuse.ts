// Stage (C) of the pipeline, done properly: RELEVANCE DIFFUSION over the call
// graph (a personalized-PageRank / heat-kernel style spread).
//
// Each seed injects its relevance "mass" (its semantic+lexical confidence) and
// that mass flows to graph neighbours with a per-hop decay. The key property
// over a flat 1/(1+dist) term: a graph neighbour of a *high-confidence* seed
// (e.g. the callees of a strongly-matched `placeOrder`) accumulates real mass,
// so it outranks a symbol that is merely topically similar to the query but
// structurally unrelated. This is what makes relational queries
// ("what does X call?", "what is affected by X?") work without a separate
// query-type switch.

import type { CodeGraphStore } from "../store/CodeGraphStore.js";

export interface DiffuseOptions {
  depth: number;
  decay: number;
  bridged: boolean;
  /** which way relevance flows along the call graph */
  direction: "up" | "down" | "both";
}

export interface Diffused {
  mass: number;
  dist: number;
  reasons: string[];
}

export function diffuse(
  store: CodeGraphStore,
  seedMass: Map<string, number>,
  opts: DiffuseOptions,
): Map<string, Diffused> {
  const out = new Map<string, Diffused>();
  const bump = (id: string, mass: number, dist: number, why: string) => {
    const prev = out.get(id);
    if (prev) {
      prev.mass += mass;
      prev.dist = Math.min(prev.dist, dist);
      if (!prev.reasons.includes(why)) prev.reasons.push(why);
    } else {
      out.set(id, { mass, dist, reasons: [why] });
    }
  };

  for (const [seedId, m0] of seedMass) {
    // The seed keeps its own full mass at distance 0 so it always outranks the
    // neighbours its mass flows to.
    bump(seedId, m0, 0, "seed");
    const visited = new Map<string, number>([[seedId, 0]]);
    let frontier = [seedId];
    for (let d = 1; d <= opts.depth; d++) {
      const next: string[] = [];
      for (const cur of frontier) {
        const step: { n: { id: string }; why: string }[] = [];
        if (opts.direction === "up" || opts.direction === "both") {
          const callers = opts.bridged ? store.getBridgedCallers(cur) : store.getCallers(cur);
          for (const n of callers) step.push({ n, why: "caller" });
        }
        if (opts.direction === "down" || opts.direction === "both") {
          const callees = opts.bridged ? store.getBridgedCallees(cur) : store.getCallees(cur);
          for (const n of callees) step.push({ n, why: "callee" });
        }
        for (const { n, why } of step) {
          if (!visited.has(n.id)) {
            visited.set(n.id, d);
            next.push(n.id);
          }
          if (visited.get(n.id)! === d) {
            bump(n.id, m0 * Math.pow(opts.decay, d), d, `${why}@${d}`);
          }
        }
      }
      frontier = next;
    }
  }
  return out;
}
