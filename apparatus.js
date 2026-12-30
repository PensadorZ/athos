/**
 * apparatus.js - the verification apparatus.
 *
 * Pure functions: no DOM, no network, no model. The page's Verify button and the
 * website_* actions the agents call run these same functions, so the label a visitor
 * sees and the label an agent reports always come from one implementation.
 *
 * The rules, in order:
 *
 *  1. Evidence is grouped into families. A family is a set of sources that share an
 *     origin: the same root, meaning the record or event the fact comes from, or a
 *     declared dependence on another source. Sources in one family are one source.
 *
 *  2. A family weighs as much as its strongest source, not the sum of its members.
 *     Reprinting a report does not make it truer.
 *
 *  3. A premise's credibility is the combined weight of its independent families:
 *
 *         kappa-dagger(p) = 1 - product over families f of (1 - kappa(f))
 *
 *     A family with no source speaking to the premise contributes nothing. Two
 *     families that are really one origin never appear twice, so no count of sources
 *     can inflate the result.
 *
 *  4. A claim is SUPPORTED only when every one of its premises reaches
 *     kappa-dagger >= kappa-star, where kappa-star is the threshold the risk demands.
 *     When the evidence does not reach it, the desk answers INSUFFICIENT_DATA. It does
 *     not guess, and it does not average the gap away.
 *
 * The four labels:
 *
 *   SUPPORTED          every premise reaches kappa-star with independent families.
 *   ON RECORD          the same claim is already in the desk's ledger at kappa-star,
 *                      and nothing in this case overturns it.
 *   REFUTED            a premise is contradicted at kappa-star, above its support.
 *   INSUFFICIENT_DATA  neither the claim nor its negation reaches kappa-star.
 */

/** Risk levels and the threshold each one demands. */
export const RISK_LEVELS = [
  {
    id: "low",
    kappaStar: 0.6,
    label: "Low",
    note: "A wrong label would cost a little time.",
  },
  {
    id: "medium",
    kappaStar: 0.75,
    label: "Medium",
    note: "A wrong label would mislead a decision someone acts on.",
  },
  {
    id: "high",
    kappaStar: 0.85,
    label: "High",
    note: "A wrong label would put money, safety or someone's name at risk.",
  },
];

/** The four labels, with the sentence the interface shows for each. */
export const LABELS = {
  SUPPORTED: {
    title: "SUPPORTED",
    sentence: "Every premise reaches the threshold the risk demands, on independent families.",
  },
  "ON RECORD": {
    title: "ON RECORD",
    sentence: "The desk has audited this claim before and nothing in this case overturns it.",
  },
  REFUTED: {
    title: "REFUTED",
    sentence: "A premise is contradicted at the threshold, above whatever supports it.",
  },
  INSUFFICIENT_DATA: {
    title: "INSUFFICIENT_DATA",
    sentence: "The evidence does not reach the threshold. The desk refuses to label the claim.",
  },
};

/** Round for display and for comparisons, so 0.85 is not lost to binary drift. */
export function round(value, places = 3) {
  const factor = 10 ** places;
  return Math.round((Number(value) + Number.EPSILON) * factor) / factor;
}

/** A stable key for a claim, used to look it up in the ledger. */
export function claimKey(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** The risk level for an id, falling back to the strictest one. */
export function riskLevel(id) {
  return RISK_LEVELS.find((level) => level.id === id) || RISK_LEVELS[RISK_LEVELS.length - 1];
}

/**
 * Group sources into families: connected components of "shares a root" and "declares a
 * dependence on another source".
 *
 * :param sources: The case's sources, each with id, root and an optional dependsOn list.
 * :return: The families, each with a key, its root or roots, and its member sources.
 */
export function groupFamilies(sources) {
  const list = Array.isArray(sources) ? sources : [];
  const parent = new Map(list.map((source) => [source.id, source.id]));
  const find = (id) => {
    let current = id;
    while (parent.get(current) !== current) current = parent.get(current);
    // Path compression keeps long chains cheap.
    let walk = id;
    while (parent.get(walk) !== current) {
      const next = parent.get(walk);
      parent.set(walk, current);
      walk = next;
    }
    return current;
  };
  const union = (a, b) => {
    if (!parent.has(a) || !parent.has(b)) return;
    const rootA = find(a);
    const rootB = find(b);
    if (rootA !== rootB) parent.set(rootB, rootA);
  };

  // One origin per root: every source that names the same root joins one family.
  const byRoot = new Map();
  for (const source of list) {
    const root = String(source.root || source.id || "").trim().toLowerCase();
    if (!root) continue;
    if (byRoot.has(root)) union(byRoot.get(root), source.id);
    else byRoot.set(root, source.id);
  }
  // A declared dependence joins two families even when their roots differ.
  for (const source of list) {
    for (const dependency of source.dependsOn || []) union(source.id, dependency);
  }

  const groups = new Map();
  for (const source of list) {
    const key = find(source.id);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(source);
  }

  const families = [];
  let index = 0;
  for (const members of groups.values()) {
    const roots = [...new Set(members.map((m) => String(m.root || m.id).trim()))];
    families.push({
      key: `F${index + 1}`,
      letter: String.fromCharCode(65 + index),
      root: roots[0] || "",
      roots,
      sources: members,
      sourceIds: members.map((m) => m.id),
      publishers: members.map((m) => m.publisher || m.label || m.id),
    });
    index += 1;
  }
  return families;
}

/** Combine independent family weights: 1 - the product of their shortfalls. */
export function combine(weights) {
  const usable = weights.filter((w) => Number.isFinite(w) && w > 0);
  if (!usable.length) return 0;
  return round(1 - usable.reduce((product, weight) => product * (1 - weight), 1));
}

/** The strongest source in a group, by declared weight. */
function strongest(sources) {
  return sources.reduce((best, source) => (Number(source.kappa) > Number(best.kappa) ? source : best), sources[0]);
}

/**
 * Work out the evidence for one premise: which families support it, which contradict
 * it, and how much each side weighs.
 */
function evidenceFor(premise, families) {
  const support = [];
  const contradict = [];
  for (const family of families) {
    const speaking = family.sources.filter((source) => (source.speaksTo || []).includes(premise.id));
    const forSide = speaking.filter((source) => source.stance !== "contradicts");
    const againstSide = speaking.filter((source) => source.stance === "contradicts");
    if (forSide.length) {
      const best = strongest(forSide);
      support.push({
        key: family.key,
        letter: family.letter,
        root: family.root,
        kappa: round(Number(best.kappa) || 0),
        sourceIds: forSide.map((source) => source.id),
        label: best.label || best.id,
      });
    }
    if (againstSide.length) {
      const best = strongest(againstSide);
      contradict.push({
        key: family.key,
        letter: family.letter,
        root: family.root,
        kappa: round(Number(best.kappa) || 0),
        sourceIds: againstSide.map((source) => source.id),
        label: best.label || best.id,
      });
    }
  }
  return {
    support: { families: support, kappa: combine(support.map((entry) => entry.kappa)) },
    contradict: { families: contradict, kappa: combine(contradict.map((entry) => entry.kappa)) },
  };
}

/** Format a number as the interface shows weights. */
export function fmt(value) {
  return Number(value).toFixed(2);
}

/**
 * Analyse a case: families, per-premise status, the claim's kappa-dagger, and the label
 * the evidence alone earns (before the ledger is consulted).
 *
 * :param caseData: A case with claim, risk, premises and sources.
 * :return: The analysis, with a readable reason and the arithmetic it used.
 */
export function analyse(caseData) {
  const sources = Array.isArray(caseData.sources) ? caseData.sources : [];
  const premises = Array.isArray(caseData.premises) ? caseData.premises : [];
  const level = riskLevel(caseData.risk);
  const kappaStar = level.kappaStar;
  const families = groupFamilies(sources);

  const analysed = premises.map((premise) => {
    const evidence = evidenceFor(premise, families);
    const supportKappa = evidence.support.kappa;
    const contradictKappa = evidence.contradict.kappa;
    let status = "unsupported";
    if (contradictKappa >= kappaStar && contradictKappa > supportKappa) status = "refuted";
    else if (contradictKappa >= kappaStar && supportKappa >= kappaStar) status = "contested";
    else if (supportKappa >= kappaStar) status = "supported";
    return {
      id: premise.id,
      text: premise.text,
      ...evidence,
      status,
    };
  });

  // The claim is only as strong as its weakest premise.
  const weakest = analysed.reduce(
    (lowest, premise) => (premise.support.kappa < lowest.support.kappa ? premise : lowest),
    analysed[0] || { support: { kappa: 0 }, text: "" },
  );
  const kappaDagger = analysed.length ? weakest.support.kappa : 0;

  const usedIds = new Set();
  for (const premise of analysed) {
    for (const side of [premise.support, premise.contradict]) {
      for (const family of side.families) family.sourceIds.forEach((id) => usedIds.add(id));
    }
  }
  const unusedSources = sources.filter((source) => !usedIds.has(source.id)).map((source) => source.id);

  const refuted = analysed.filter((premise) => premise.status === "refuted");
  const contested = analysed.filter((premise) => premise.status === "contested");
  const unsupported = analysed.filter((premise) => premise.status === "unsupported");

  let label = "INSUFFICIENT_DATA";
  let reason = "";
  if (refuted.length) {
    label = "REFUTED";
    const premise = refuted[0];
    reason = `Premise ${premise.id} is contradicted at kappa-dagger ${fmt(premise.contradict.kappa)}, `
      + `above the threshold ${fmt(kappaStar)} and above its support of ${fmt(premise.support.kappa)}.`;
  } else if (contested.length) {
    label = "INSUFFICIENT_DATA";
    const premise = contested[0];
    reason = `Premise ${premise.id} is contested: support ${fmt(premise.support.kappa)} and contradiction `
      + `${fmt(premise.contradict.kappa)} both reach the threshold ${fmt(kappaStar)}. The desk does not choose between them.`;
  } else if (unsupported.length) {
    label = "INSUFFICIENT_DATA";
    const premise = unsupported[0];
    const familiesFor = premise.support.families.length;
    reason = familiesFor
      ? `Premise ${premise.id} reaches kappa-dagger ${fmt(premise.support.kappa)} from `
        + `${familiesFor} independent ${familiesFor === 1 ? "family" : "families"}, below the threshold ${fmt(kappaStar)}.`
      : `Premise ${premise.id} has no source speaking to it. Nothing supports it at any threshold.`;
  } else if (analysed.length) {
    label = "SUPPORTED";
    reason = `Every premise reaches the threshold ${fmt(kappaStar)}. `
      + `The weakest is premise ${weakest.id} at kappa-dagger ${fmt(kappaDagger)} `
      + `from ${weakest.support.families.length} independent ${weakest.support.families.length === 1 ? "family" : "families"}.`;
  } else {
    label = "INSUFFICIENT_DATA";
    reason = "The case states no premises, so there is nothing to test.";
  }

  return {
    claim: caseData.claim || "",
    risk: level.id,
    riskLabel: level.label,
    kappaStar,
    families,
    premises: analysed,
    kappaDagger,
    weakestPremise: analysed.length ? weakest.id : null,
    unusedSources,
    label,
    reason,
  };
}

/**
 * The label a case earns once the desk's ledger is consulted. A claim the desk has
 * already audited comes back ON RECORD, unless this case refutes it.
 *
 * :param analysis: The result of analyse().
 * :param ledger: The desk's ledger entries, newest first.
 * :return: The analysis with the final label and reason.
 */
export function withLedger(analysis, ledger) {
  const entries = Array.isArray(ledger) ? ledger : [];
  const key = claimKey(analysis.claim);
  const prior = entries.find((entry) => entry.claimKey === key);
  if (!prior) return { ...analysis, ledgerEntry: null };
  if (analysis.label === "REFUTED") {
    return {
      ...analysis,
      ledgerEntry: prior,
      reason: `${analysis.reason} This overturns the earlier audit ${prior.id}.`,
    };
  }
  if (analysis.label !== "SUPPORTED") return { ...analysis, ledgerEntry: prior };
  return {
    ...analysis,
    label: "ON RECORD",
    ledgerEntry: prior,
    reason: `The desk audited this claim on ${prior.date} as ${prior.label} at kappa-dagger ${fmt(prior.kappaDagger)} `
      + `(audit ${prior.id}). This case reaches ${fmt(analysis.kappaDagger)} with the same families, `
      + `so the claim is settled knowledge rather than new work.`,
  };
}

/**
 * Run a whole case: analyse it, consult the ledger, and return the verdict the desk
 * shows. This is the one entry point the page and the agents both use.
 *
 * :param caseData: The case.
 * :param ledger: The desk's ledger entries.
 * :return: The verdict: label, kappa-dagger, threshold, families, premises and reason.
 */
export function verifyCase(caseData, ledger) {
  const analysis = analyse(caseData);
  const settled = withLedger(analysis, ledger);
  return {
    label: settled.label,
    kappaDagger: settled.kappaDagger,
    kappaStar: settled.kappaStar,
    risk: settled.risk,
    reason: settled.reason,
    families: settled.families,
    premises: settled.premises,
    unusedSources: settled.unusedSources,
    weakestPremise: settled.weakestPremise,
    ledgerEntry: settled.ledgerEntry,
    claimKey: claimKey(settled.claim),
    claim: settled.claim,
  };
}

/**
 * The audit trail: the four steps of the apparatus, in the order the agents take them.
 * The page shows this, and each agent owns one line of it.
 */
export function auditTrail(verdict) {
  const familyCount = verdict.families.length;
  const sourceCount = verdict.families.reduce((total, family) => total + family.sources.length, 0);
  return [
    {
      agent: "reader",
      title: "Read the claim",
      detail: `${verdict.premises.length} ${verdict.premises.length === 1 ? "premise" : "premises"} `
        + `named, ${sourceCount} ${sourceCount === 1 ? "source" : "sources"} cited.`,
    },
    {
      agent: "source_auditor",
      title: "Audit the origins",
      detail: `${sourceCount} ${sourceCount === 1 ? "source" : "sources"} collapse into ${familyCount} `
        + `${familyCount === 1 ? "family" : "families"}. `
        + verdict.families.map((family) => `${family.letter}: ${family.root}`).join("; ") + ".",
    },
    {
      agent: "threshold_analyst",
      title: "Compare with the threshold",
      detail: `kappa-dagger ${fmt(verdict.kappaDagger)} against kappa-star ${fmt(verdict.kappaStar)} `
        + `(${verdict.risk} risk).`,
    },
    {
      agent: "reporter",
      title: "Emit the label",
      detail: `${LABELS[verdict.label].title}. ${verdict.reason}`,
    },
  ];
}
