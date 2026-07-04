// A small domain synonym map. This is the offline, dependency-free stand-in
// for a neural embedding model's sense of "these words mean related things".
// In production this whole module is replaced by a real code-embedding model
// (see Embedder); here it lets the semantic retriever match intent words
// ("credit card payment") onto code identifiers ("chargeCard") with no shared
// surface tokens — which is precisely where pure lexical search fails.
//
// Keys and values are stemmed (see tokenize.ts) so lookups are form-agnostic.

import { stem } from "./tokenize.js";

const GROUPS: string[][] = [
  ["charg", "pay", "payment", "bill", "card", "credit", "checkout", "purchas", "transact"],
  ["refund", "reimburs", "money", "back", "return", "revers"],
  ["user", "account", "custom", "buyer", "client", "member", "shopper"],
  ["regist", "signup", "creat", "new", "add", "enrol", "onboard"],
  ["disabl", "deactiv", "suspend", "block", "ban", "inact"],
  ["order", "checkout", "purchas", "basket", "cart"],
  ["cancel", "abort", "void", "undo"],
  ["stock", "inventory", "unit", "reserv", "hold", "quantity"],
  ["releas", "restock", "put", "free"],
  ["fetch", "get", "retriev", "load", "read", "lookup", "find"],
  ["email", "mail", "notif", "send", "messag", "alert"],
  ["confirm", "receipt", "acknowledg"],
  ["valid", "check", "verif", "sanit", "guard"],
  ["rout", "endpoint", "url", "http", "api", "handler"],
  ["money", "amount", "price", "cost", "cent", "currency"],
];

const INDEX = new Map<string, Set<string>>();
for (const g of GROUPS) {
  const stems = g.map(stem);
  for (const s of stems) {
    const set = INDEX.get(s) ?? new Set<string>();
    for (const other of stems) set.add(other);
    INDEX.set(s, set);
  }
}

/** Expand a stemmed token with its domain-related stems (incl. itself). */
export function expand(stemmed: string): string[] {
  const set = INDEX.get(stemmed);
  return set ? [...set] : [stemmed];
}
