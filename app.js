/**
 * app.js - the desk's console.
 *
 * The page keeps one case, one verdict and one ledger in this browser. Verify runs the
 * apparatus (apparatus.js) directly: no model, no network. The agent network in the
 * "Ask the desk" section calls the same functions through the website_* actions that
 * site-actions.js registers, so a visitor and an agent always get the same answer.
 *
 * App.page is the page object the actions module wraps. It exists as soon as this
 * module loads, before the DOM is ready, so an action can be called at any time.
 */

import { RISK_LEVELS, LABELS, verifyCase, analyse, auditTrail, fmt } from "./apparatus.js";
import { DEMO_CASES, DEMO_NOTE, LEDGER_SEED } from "./cases.js";

const STORAGE_KEY = "attest.desk.v1";

/** A small DOM helper: el("p", {class: "x"}, "text", childNode). */
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value === null || value === undefined || value === false) continue;
    if (key === "class") node.className = value;
    else if (key === "text") node.textContent = value;
    else if (key === "dataset") Object.assign(node.dataset, value);
    else if (key.startsWith("on") && typeof value === "function") node.addEventListener(key.slice(2), value);
    else node.setAttribute(key, value === true ? "" : String(value));
  }
  for (const child of children.flat(4)) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

/** Copy plain data, so a demo case can never be edited in place. */
function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

/** Read the ledger from this browser, or start from the seeded entry. */
function loadLedger() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { entries: clone(LEDGER_SEED), receipts: [] };
    const parsed = JSON.parse(raw);
    return {
      entries: Array.isArray(parsed.entries) ? parsed.entries : clone(LEDGER_SEED),
      receipts: Array.isArray(parsed.receipts) ? parsed.receipts : [],
    };
  } catch {
    return { entries: clone(LEDGER_SEED), receipts: [] };
  }
}

/** Keep the ledger in this browser only. A failure (private mode, file://) is not fatal. */
function saveLedger(ledger) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(ledger));
  } catch {
    /* The desk keeps working for this visit. */
  }
}

/** The arithmetic behind one premise, written out with its numbers. */
export function arithmetic(premise) {
  const families = premise.support.families;
  if (!families.length) return "no supporting family";
  if (families.length === 1) return `1 - (1 - ${fmt(families[0].kappa)}) = ${fmt(premise.support.kappa)}`;
  return `1 - ${families.map((family) => `(1 - ${fmt(family.kappa)})`).join(" x ")} = ${fmt(premise.support.kappa)}`;
}

/** The desk: the page's state and every operation on it. */
export class Desk {
  constructor() {
    this.cases = DEMO_CASES;
    this.caseId = DEMO_CASES[0].id;
    this.caseData = clone(DEMO_CASES[0]);
    this.verdict = null;
    this.editing = false;
    this.draft = null;
    const stored = loadLedger();
    this.ledger = stored.entries;
    this.receipts = stored.receipts;
    this.version = 1;
  }

  /** The case as it stands. */
  currentCase() {
    return { ...this.caseData, risk: this.caseData.risk };
  }

  /** Bump the version so an agent can tell that the page changed under it. */
  touch() {
    this.version += 1;
  }

  /** Load a worked example. */
  selectCase(id) {
    const found = this.cases.find((item) => item.id === id);
    if (!found) return { ok: false, reason: `No worked example is called ${id}.` };
    this.caseId = id;
    this.caseData = clone(found);
    this.verdict = null;
    this.editing = false;
    this.touch();
    render();
    return { ok: true, caseId: id, title: found.title };
  }

  /** Change the risk the case is judged against. */
  setRisk(id) {
    const level = RISK_LEVELS.find((item) => item.id === id);
    if (!level) return { ok: false, reason: `Unknown risk level ${id}.` };
    this.caseData.risk = id;
    this.verdict = null;
    this.touch();
    render();
    return { ok: true, risk: id, kappaStar: level.kappaStar };
  }

  /**
   * Run the apparatus and show the verdict. This is what the Verify button does and
   * what website_run_verification calls.
   *
   * It is a calculation: it reads the case and the ledger, computes the label, and shows
   * it. It writes nothing, here or anywhere else, so pressing Verify cannot change what a
   * later audit of the same case says. The one thing that records is publish(), which is
   * the action the runtime asks the visitor about first (§3.1).
   */
  verify() {
    const verdict = verifyCase(this.currentCase(), this.ledger);
    this.verdict = { ...verdict, at: new Date().toISOString() };
    this.touch();
    render();
    return {
      ...this.verdictSummary(),
      note: "Nothing is recorded. The label is shown on the page and the ledger is unchanged; "
        + "publish_verdict is the only action that writes, and it asks the visitor first.",
    };
  }

  /** The ledger entry a supported verdict earns. */
  ledgerEntryFor(verdict) {
    const next = this.ledger.reduce((highest, entry) => {
      const number = Number(String(entry.id).replace(/[^0-9]/g, ""));
      return Number.isFinite(number) && number > highest ? number : highest;
    }, 0) + 1;
    return {
      id: `A-${String(next).padStart(4, "0")}`,
      claimKey: verdict.claimKey,
      claim: verdict.claim,
      label: verdict.label,
      kappaDagger: verdict.kappaDagger,
      kappaStar: verdict.kappaStar,
      risk: verdict.risk,
      date: new Date().toISOString().slice(0, 10),
      caseId: this.caseId || "custom",
      seeded: false,
      note: "Recorded by the desk when the claim was verified.",
    };
  }

  /**
   * Publish the verdict as a receipt in the case file. Irreversible: a receipt is a
   * record of what the desk asserted and when, and the desk does not take it back.
   *
   * This is the desk's only write. It records the receipt, and it puts a SUPPORTED claim
   * in the ledger, which is what makes the next audit of that claim come back ON RECORD. Both
   * writes happen together, after the visitor has confirmed the receipt.
   */
  publish() {
    if (!this.verdict) {
      return { ok: false, reason: "There is no verdict to publish. Run the verification first." };
    }
    const number = this.receipts.length + 1;
    const receipt = {
      id: `R-${String(number).padStart(4, "0")}`,
      claim: this.verdict.claim,
      label: this.verdict.label,
      kappaDagger: this.verdict.kappaDagger,
      kappaStar: this.verdict.kappaStar,
      risk: this.verdict.risk,
      families: this.verdict.families.length,
      at: new Date().toISOString(),
    };
    this.receipts = [receipt, ...this.receipts];
    // The ledger entry a supported verdict earns is written here, with the receipt, and
    // nowhere else: a claim joins the ledger only once the desk has published it.
    let recorded = null;
    if (this.verdict.label === "SUPPORTED" && !this.verdict.ledgerEntry) {
      recorded = this.ledgerEntryFor(this.verdict);
      this.ledger = [recorded, ...this.ledger];
    }
    saveLedger({ entries: this.ledger, receipts: this.receipts });
    this.touch();
    render();
    return {
      summary: `Published ${receipt.id}: ${receipt.label} at kappa-dagger ${fmt(receipt.kappaDagger)} `
        + `against kappa-star ${fmt(receipt.kappaStar)}.`
        + (recorded ? ` The claim is now in the ledger as ${recorded.id}.` : ""),
      ok: true,
      receipt,
      ledgerEntry: recorded ? recorded.id : null,
      note: "The receipt is in the case file for this browser."
        + (recorded ? " The claim is in the ledger, so the next audit of it answers ON RECORD." : ""),
    };
  }

  /** Clear the verdict and put the ledger back to its seeded state. */
  reset() {
    this.ledger = clone(LEDGER_SEED);
    this.receipts = [];
    this.verdict = null;
    saveLedger({ entries: this.ledger, receipts: this.receipts });
    this.touch();
    render();
    return { ok: true, note: "The desk is back to its seeded state." };
  }

  /** Replace the case with the visitor's own, from the editor. */
  setCase(caseData) {
    const clean = {
      id: null,
      title: caseData.title || "Your case",
      demo: false,
      claim: String(caseData.claim || "").trim(),
      risk: RISK_LEVELS.some((level) => level.id === caseData.risk) ? caseData.risk : "high",
      premises: (caseData.premises || [])
        .map((premise, index) => ({ id: `p${index + 1}`, text: String(premise.text || premise).trim() }))
        .filter((premise) => premise.text),
      sources: (caseData.sources || []).map((source, index) => ({
        id: `s${index + 1}`,
        label: String(source.label || "").trim() || `Source ${index + 1}`,
        publisher: String(source.publisher || source.label || "").trim(),
        root: String(source.root || "").trim(),
        kappa: Math.min(0.99, Math.max(0.01, Number(source.kappa) || 0.5)),
        speaksTo: (source.speaksTo || []).filter((id) => /^p\d+$/.test(id)),
        stance: source.stance === "contradicts" ? "contradicts" : "supports",
        note: String(source.note || "").trim(),
      })),
    };
    if (!clean.claim) return { ok: false, reason: "A case needs a claim." };
    if (!clean.premises.length) return { ok: false, reason: "A case needs at least one premise." };
    this.caseData = clean;
    this.caseId = null;
    this.verdict = null;
    this.editing = false;
    this.touch();
    render();
    return { ok: true, case: this.state() };
  }

  /** The whole desk, as plain data, for the agents. */
  state() {
    const analysis = analyse(this.currentCase());
    const familyOf = new Map();
    for (const family of analysis.families) {
      for (const source of family.sources) familyOf.set(source.id, family.letter);
    }
    return {
      summary: `${this.caseData.title}: "${this.caseData.claim}" with ${this.caseData.sources.length} sources, `
        + `risk ${this.caseData.risk} (kappa-star ${fmt(analysis.kappaStar)}).`
        + (this.verdict ? ` Last verdict: ${this.verdict.label}.` : " No verdict yet."),
      caseId: this.caseId,
      caseTitle: this.caseData.title,
      demo: Boolean(this.caseData.demo),
      demoNote: this.caseData.demo ? DEMO_NOTE : "Your own case. Nothing in it leaves this page.",
      claim: this.caseData.claim,
      risk: this.caseData.risk,
      kappaStar: analysis.kappaStar,
      version: this.version,
      premises: this.caseData.premises.map((premise) => ({ id: premise.id, text: premise.text })),
      sources: this.caseData.sources.map((source) => ({
        id: source.id,
        label: source.label,
        publisher: source.publisher,
        root: source.root,
        kappa: source.kappa,
        speaksTo: source.speaksTo,
        stance: source.stance,
        family: familyOf.get(source.id) || null,
        note: source.note,
      })),
      families: analysis.families.map((family) => ({
        letter: family.letter,
        root: family.root,
        sourceIds: family.sourceIds,
        publishers: family.publishers,
      })),
      verdict: this.verdict ? this.verdictSummary() : null,
      ledger: this.ledger.map((entry) => ({
        id: entry.id, claim: entry.claim, label: entry.label, kappaDagger: entry.kappaDagger,
        kappaStar: entry.kappaStar, date: entry.date, seeded: Boolean(entry.seeded),
      })),
      receipts: this.receipts,
    };
  }

  /** The verdict, as the page and the agents both report it. */
  verdictSummary() {
    if (!this.verdict) return null;
    const verdict = this.verdict;
    return {
      summary: `${verdict.label}: kappa-dagger ${fmt(verdict.kappaDagger)} against kappa-star ${fmt(verdict.kappaStar)}. ${verdict.reason}`,
      label: verdict.label,
      kappaDagger: verdict.kappaDagger,
      kappaStar: verdict.kappaStar,
      risk: verdict.risk,
      reason: verdict.reason,
      at: verdict.at,
      claim: verdict.claim,
      families: verdict.families.map((family) => ({
        letter: family.letter, root: family.root, sourceIds: family.sourceIds,
      })),
      premises: verdict.premises.map((premise) => ({
        id: premise.id,
        text: premise.text,
        status: premise.status,
        supportKappa: premise.support.kappa,
        contradictKappa: premise.contradict.kappa,
        supportingFamilies: premise.support.families.map((family) => family.letter),
        contradictingFamilies: premise.contradict.families.map((family) => family.letter),
        arithmetic: arithmetic(premise),
      })),
      ledgerEntry: verdict.ledgerEntry ? verdict.ledgerEntry.id : null,
    };
  }

  /** Step 1 for the reader agent: the claim and the premises it rests on. */
  readCase() {
    const data = this.currentCase();
    const analysis = analyse(data);
    return {
      summary: `Claim: ${data.claim} It rests on ${data.premises.length} premises: `
        + data.premises.map((premise) => `${premise.id} ${premise.text}`).join(" "),
      ok: true,
      claim: data.claim,
      risk: data.risk,
      kappaStar: analysis.kappaStar,
      premises: data.premises.map((premise) => ({ id: premise.id, text: premise.text })),
      sourceCount: data.sources.length,
      note: "These are the premises the case states. The desk does not add premises of its own.",
    };
  }

  /** Step 2 for the source auditor: roots and families. */
  auditSources() {
    const analysis = analyse(this.currentCase());
    return {
      summary: `${this.caseData.sources.length} sources collapse into ${analysis.families.length} `
        + `${analysis.families.length === 1 ? "family" : "families"}: `
        + analysis.families.map((family) => `${family.letter} (${family.root}, ${family.sources.length} sources)`).join("; ") + ".",
      ok: true,
      families: analysis.families.map((family) => ({
        letter: family.letter,
        root: family.root,
        sources: family.sources.map((source) => ({ id: source.id, label: source.label, kappa: source.kappa })),
      })),
      sourceCount: this.caseData.sources.length,
      familyCount: analysis.families.length,
      unusedSources: analysis.unusedSources,
      note: analysis.families.length < this.caseData.sources.length
        ? "Some sources share an origin, so they are one family and count once."
        : "Every source has its own origin, so each is its own family.",
    };
  }

  /** Step 3 for the threshold analyst: kappa-dagger against kappa-star. */
  compareThreshold() {
    const analysis = analyse(this.currentCase());
    return {
      summary: `kappa-star ${fmt(analysis.kappaStar)} (${analysis.risk} risk). `
        + analysis.premises.map((premise) => `${premise.id}: kappa-dagger ${fmt(premise.support.kappa)}, `
          + `against ${fmt(premise.contradict.kappa)}, ${premise.status}`).join("; ") + ".",
      ok: true,
      risk: analysis.risk,
      kappaStar: analysis.kappaStar,
      kappaDagger: analysis.kappaDagger,
      weakestPremise: analysis.weakestPremise,
      premises: analysis.premises.map((premise) => ({
        id: premise.id,
        status: premise.status,
        supportKappa: premise.support.kappa,
        contradictKappa: premise.contradict.kappa,
        arithmetic: arithmetic(premise),
      })),
      note: "The claim is only as strong as its weakest premise.",
    };
  }
}

/** The page object the actions module wraps, available before the DOM is ready. */
export const App = { page: new Desk() };

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

const dom = {};

function render() {
  // The desk is not mounted: this module was loaded by the action bridge, which runs the
  // same App.page on the site's origin with no page around it. Actions still work; there
  // is simply nothing to draw.
  if (!dom.tabs) return;
  const page = App.page;
  renderTabs();
  renderCase();
  renderRisk();
  renderVerdict();
  renderLedger();
  renderEditor();
  document.querySelector("#publish-button").disabled = !page.verdict;
  document.querySelector("#verify-button").textContent = page.verdict ? "Verify again" : "Verify this claim";
}

function renderTabs() {
  const page = App.page;
  const host = dom.tabs;
  host.replaceChildren(...page.cases.map((item) => el("button", {
    class: "case-tab",
    type: "button",
    role: "tab",
    "aria-selected": String(page.caseId === item.id),
    text: item.title,
    onclick: () => page.selectCase(item.id),
  })));
  if (!page.caseId) {
    host.append(el("button", {
      class: "case-tab", type: "button", role: "tab", "aria-selected": "true", text: "Your case",
    }));
  }
}

function renderCase() {
  const page = App.page;
  const data = page.currentCase();
  dom.note.textContent = data.demo
    ? DEMO_NOTE
    : "Your own case. It stays in this browser, and nothing in it is sent anywhere.";
  dom.claim.textContent = data.claim;
  dom.lesson.textContent = data.lesson || "";
  dom.lesson.hidden = !data.lesson;

  dom.premises.replaceChildren(...data.premises.map((premise) => el("li", {},
    el("span", { class: "pid", text: `${premise.id} ` }),
    premise.text,
  )));

  const analysis = analyse(data);
  const familyOf = new Map();
  for (const family of analysis.families) {
    for (const source of family.sources) familyOf.set(source.id, family.letter);
  }
  dom.sources.replaceChildren(...data.sources.map((source) => el("tr", {},
    el("td", {},
      el("span", { class: "source-label", text: source.label }),
      el("span", { class: "source-note", text: source.publisher }),
      source.note ? el("span", { class: "source-note", text: source.note }) : null,
    ),
    el("td", {}, el("span", { class: "root", text: source.root || "no origin declared" })),
    el("td", {},
      el("span", { class: "speaks", text: source.speaksTo.join(", ") || "none" }),
      source.stance === "contradicts" ? el("span", { class: "stance-against", text: " contradicts" }) : null,
    ),
    el("td", {}, el("span", { class: "family-badge", text: familyOf.get(source.id) || "-" })),
    el("td", { class: "num", text: fmt(source.kappa) }),
  )));

  const collapsed = data.sources.length - analysis.families.length;
  const sources = `${data.sources.length} ${data.sources.length === 1 ? "source" : "sources"}`;
  const families = `${analysis.families.length} ${analysis.families.length === 1 ? "family" : "families"}`;
  dom.sourceNote.textContent = collapsed > 0
    ? `${sources}, ${families}: ${collapsed} `
      + `${collapsed === 1 ? "source shares" : "sources share"} an origin with another and `
      + `${collapsed === 1 ? "counts" : "count"} once.`
    : `${sources}, ${families}: every source has its own origin.`;
}

function renderRisk() {
  const page = App.page;
  const current = page.currentCase().risk;
  dom.riskOptions.replaceChildren(...RISK_LEVELS.map((level) => el("button", {
    class: "risk-option",
    type: "button",
    "aria-pressed": String(level.id === current),
    text: `${level.label} (kappa-star ${fmt(level.kappaStar)})`,
    onclick: () => page.setRisk(level.id),
  })));
  const level = RISK_LEVELS.find((item) => item.id === current) || RISK_LEVELS[2];
  dom.riskNote.textContent = `${level.note} The desk will not label a claim above kappa-star ${fmt(level.kappaStar)} without evidence that reaches it.`;
}

function renderVerdict() {
  const page = App.page;
  const host = dom.verdict;
  const verdict = page.verdict;
  if (!verdict) {
    host.replaceChildren(el("div", { class: "verdict-empty" },
      el("h2", { text: "No verdict yet" }),
      el("p", { text: "Press Verify. The desk groups the sources into families, combines their weights, "
        + "and compares the result with the threshold the risk demands." }),
      el("p", { text: "With no evidence that reaches it, the answer is INSUFFICIENT_DATA, not a guess." }),
    ));
    return;
  }

  const weakest = verdict.premises.find((premise) => premise.id === verdict.weakestPremise) || verdict.premises[0];
  const percent = (value) => `${Math.max(0, Math.min(100, value * 100))}%`;

  host.replaceChildren(el("div", { class: "verdict", dataset: { label: verdict.label } },
    el("div", { class: "verdict-label" },
      el("span", { class: "dot" }),
      el("span", { class: "verdict-name", text: verdict.label }),
    ),
    el("p", { class: "verdict-sentence", text: LABELS[verdict.label].sentence }),

    el("div", { class: "scale" },
      el("div", { class: "scale-row" },
        el("span", { text: "kappa-dagger (evidence)" }),
        el("span", { class: "value", text: fmt(verdict.kappaDagger) }),
      ),
      el("div", { class: "scale-bar" },
        el("span", {
          class: "scale-fill",
          style: `width:${percent(verdict.kappaDagger)};background:${verdict.kappaDagger >= verdict.kappaStar ? "var(--green)" : "var(--ochre)"}`,
        }),
        el("span", { class: "scale-threshold", style: `left:calc(${percent(verdict.kappaStar)} - 1px)` }),
      ),
      el("div", { class: "scale-row", style: "margin-top:8px" },
        el("span", { text: "kappa-star (threshold)" }),
        el("span", { class: "value", text: fmt(verdict.kappaStar) }),
      ),
      el("p", { class: "scale-caption", text: weakest ? `weakest premise ${weakest.id}: ${arithmetic(weakest)}` : "" }),
    ),

    el("p", { class: "reason", text: verdict.reason }),

    el("p", { class: "subhead", text: "Per premise" }),
    ...verdict.premises.map((premise) => el("div", { class: "premise-row" },
      el("span", { text: premise.text }),
      el("span", { class: `premise-status status-${premise.status}`, text: premise.status }),
      el("span", { class: "pid", text: `${premise.id} support ${fmt(premise.support.kappa)} / against ${fmt(premise.contradict.kappa)}` }),
      el("span", { class: "pid", text: premise.support.families.map((family) => family.letter).join(" ") || "no family" }),
    )),

    el("p", { class: "subhead", text: "Families" }),
    el("ul", { class: "trail" }, ...verdict.families.map((family) => el("li", {},
      el("span", { class: "agent", text: `family ${family.letter} ` }),
      el("span", { class: "step", text: family.root }),
      el("div", { class: "detail", text: `${family.sources.length} ${family.sources.length === 1 ? "source" : "sources"}: `
        + family.sources.map((source) => source.label).join("; ") }),
    ))),

    el("p", { class: "subhead", text: "The four steps" }),
    el("ol", { class: "trail" }, ...auditTrail(verdict).map((step) => el("li", {},
      el("span", { class: "agent", text: `${step.agent} ` }),
      el("span", { class: "step", text: step.title }),
      el("div", { class: "detail", text: step.detail }),
    ))),
  ));
}

function renderLedger() {
  const page = App.page;
  const host = dom.ledger;
  const parts = [];
  if (!page.ledger.length) {
    parts.push(el("p", { class: "ledger-empty", text: "The ledger is empty." }));
  }
  for (const entry of page.ledger) {
    parts.push(el("div", { class: "ledger-entry" },
      el("span", { class: "id", text: entry.id }),
      el("span", { class: "claim", text: entry.claim }),
      el("span", { class: `tag tag-${entry.label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`, text: entry.label }),
      el("span", { class: "meta", text: `${entry.date} - kappa-dagger ${fmt(entry.kappaDagger)} against kappa-star `
        + `${fmt(entry.kappaStar)}${entry.seeded ? " - seeded demo entry" : ""}` }),
    ));
  }
  if (page.receipts.length) {
    parts.push(el("p", { class: "subhead", text: "Receipts" }));
    for (const receipt of page.receipts) {
      parts.push(el("div", { class: "ledger-entry" },
        el("span", { class: "id", text: receipt.id }),
        el("span", { class: "claim", text: receipt.claim }),
        el("span", { class: `tag tag-${receipt.label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`, text: receipt.label }),
        el("span", { class: "meta", text: `${receipt.at} - published by the desk` }),
      ));
    }
  }
  host.replaceChildren(...parts);
}

// ---------------------------------------------------------------------------
// The case editor
// ---------------------------------------------------------------------------

function renderEditor() {
  const page = App.page;
  const host = dom.editor;
  host.hidden = !page.editing;
  document.querySelector("#edit-button").textContent = page.editing ? "Close the editor" : "Edit this case";
  if (!page.editing) {
    host.replaceChildren();
    return;
  }

  const draft = page.draft || (page.draft = {
    claim: page.caseData.claim,
    premises: page.caseData.premises.map((premise) => premise.text).join("\n"),
    sources: page.caseData.sources.map((source) => ({
      label: source.label,
      root: source.root,
      kappa: source.kappa,
      speaksTo: [...source.speaksTo],
      stance: source.stance,
    })),
    risk: page.caseData.risk,
  });

  const premiseIds = draft.premises.split("\n").filter((line) => line.trim()).map((_, index) => `p${index + 1}`);

  const sourceRows = draft.sources.map((source, index) => el("div", { class: "source-row" },
    el("label", { class: "field" },
      el("span", { text: "Source" }),
      el("input", {
        type: "text", value: source.label,
        oninput: (event) => { source.label = event.target.value; },
      }),
    ),
    el("label", { class: "field" },
      el("span", { text: "Origin (root)" }),
      el("input", {
        type: "text", value: source.root,
        oninput: (event) => { source.root = event.target.value; },
      }),
    ),
    el("label", { class: "field" },
      el("span", { text: "kappa" }),
      el("input", {
        type: "text", value: String(source.kappa), inputmode: "decimal",
        oninput: (event) => { source.kappa = Number(event.target.value); },
      }),
    ),
    el("div", { class: "field" },
      el("span", { text: "Speaks to" }),
      el("div", { class: "speaks-checks" },
        ...premiseIds.map((id) => el("label", {},
          el("input", {
            type: "checkbox", checked: source.speaksTo.includes(id),
            onchange: (event) => {
              source.speaksTo = event.target.checked
                ? [...source.speaksTo, id]
                : source.speaksTo.filter((item) => item !== id);
            },
          }),
          id,
        )),
        el("select", {
          onchange: (event) => { source.stance = event.target.value; },
        },
          el("option", { value: "supports", selected: source.stance !== "contradicts", text: "supports" }),
          el("option", { value: "contradicts", selected: source.stance === "contradicts", text: "contradicts" }),
        ),
      ),
    ),
    el("button", {
      class: "drop", type: "button", text: "Remove",
      onclick: () => { draft.sources.splice(index, 1); renderEditor(); },
    }),
  ));

  host.replaceChildren(
    el("h3", { text: "Your own case" }),
    el("p", { class: "hint", text: "One premise per line. Each source needs an origin: the record or event the fact "
      + "comes from. Two sources that name the same origin are one family, and the desk counts them once. "
      + "kappa is the weight you give one record, between 0.01 and 0.99." }),
    el("label", { class: "field" },
      el("span", { text: "The claim" }),
      el("textarea", {
        oninput: (event) => { draft.claim = event.target.value; },
      }, draft.claim),
    ),
    el("label", { class: "field" },
      el("span", { text: "Premises, one per line" }),
      el("textarea", {
        oninput: (event) => { draft.premises = event.target.value; renderEditor(); },
      }, draft.premises),
    ),
    el("p", { class: "subhead", text: "Sources" }),
    ...sourceRows,
    el("div", { class: "actions" },
      el("button", {
        class: "ghost", type: "button", text: "Add a source",
        onclick: () => {
          draft.sources.push({ label: "", root: "", kappa: 0.7, speaksTo: premiseIds.slice(0, 1), stance: "supports" });
          renderEditor();
        },
      }),
      el("button", {
        class: "primary", type: "button", text: "Use this case and verify",
        onclick: () => {
          const result = page.setCase({
            claim: draft.claim,
            risk: draft.risk,
            premises: draft.premises.split("\n").filter((line) => line.trim()).map((text) => ({ text })),
            sources: draft.sources,
          });
          if (!result.ok) {
            window.alert(result.reason);
            return;
          }
          page.draft = null;
          page.verify();
          document.querySelector("#desk").scrollIntoView({ behavior: "smooth", block: "start" });
        },
      }),
      el("button", {
        class: "ghost quiet", type: "button", text: "Cancel",
        onclick: () => { page.editing = false; page.draft = null; render(); },
      }),
    ),
  );
}

// ---------------------------------------------------------------------------
// The four agents, run step by step with no model
// ---------------------------------------------------------------------------

const AGENT_STEPS = [
  { agent: "reader", what: "Read the claim", tool: "website_read_case", run: (page) => page.readCase() },
  { agent: "source_auditor", what: "Audit the origins", tool: "website_audit_sources", run: (page) => page.auditSources() },
  { agent: "threshold_analyst", what: "Compare with the threshold", tool: "website_compare_threshold", run: (page) => page.compareThreshold() },
  { agent: "reporter", what: "Emit the label", tool: "website_run_verification", run: (page) => page.verify() },
];

/** Draw one card per agent, with what that agent's step returned. */
function renderAgentSteps(outputs = {}) {
  const host = document.querySelector("#agent-steps");
  if (!host) return;
  host.replaceChildren(...AGENT_STEPS.map((step, index) => el("li", {
    class: "agent-step",
    dataset: { state: outputs[index] ? "done" : "idle" },
  },
    el("span", { class: "who", text: step.agent }),
    el("span", { class: "what", text: step.what }),
    el("span", { class: "tool", text: step.tool }),
    el("span", { class: outputs[index] ? "out" : "out idle", text: outputs[index] || "waiting" }),
  )));
}

/** Run the four steps in order, as the desk does, and show each result as it lands. */
async function runAgentSteps() {
  const button = document.querySelector("#run-steps");
  const cards = () => document.querySelectorAll(".agent-step");
  button.disabled = true;
  const outputs = {};
  for (let index = 0; index < AGENT_STEPS.length; index += 1) {
    const card = cards()[index];
    if (card) card.dataset.state = "running";
    await new Promise((resolve) => setTimeout(resolve, 380));
    const result = AGENT_STEPS[index].run(App.page);
    outputs[index] = result && result.summary ? result.summary : "done";
    renderAgentSteps(outputs);
  }
  button.disabled = false;
  button.textContent = "Run the four steps again";
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

function boot() {
  // No desk on this page: the bridge loads this module for its App.page only.
  if (!document.querySelector("#case-tabs")) return;
  dom.tabs = document.querySelector("#case-tabs");
  dom.note = document.querySelector("#case-demo-note");
  dom.claim = document.querySelector("#case-claim");
  dom.lesson = document.querySelector("#case-lesson");
  dom.premises = document.querySelector("#case-premises");
  dom.sources = document.querySelector("#case-sources");
  dom.sourceNote = document.querySelector("#source-note");
  dom.riskOptions = document.querySelector("#risk-options");
  dom.riskNote = document.querySelector("#risk-note");
  dom.verdict = document.querySelector("#verdict-panel");
  dom.ledger = document.querySelector("#ledger-list");
  dom.editor = document.querySelector("#editor");

  document.querySelector("#verify-button").addEventListener("click", () => App.page.verify());
  document.querySelector("#publish-button").addEventListener("click", (event) => {
    const button = event.currentTarget;
    if (button.dataset.armed !== "yes") {
      button.dataset.armed = "yes";
      button.textContent = "Confirm: publish the receipt";
      return;
    }
    button.dataset.armed = "no";
    button.textContent = "Publish the verdict";
    App.page.publish();
  });
  document.querySelector("#edit-button").addEventListener("click", () => {
    App.page.editing = !App.page.editing;
    App.page.draft = null;
    render();
  });
  document.querySelector("#run-steps").addEventListener("click", () => { runAgentSteps(); });
  document.querySelector("#reset-button").addEventListener("click", () => {
    if (window.confirm("Clear the verdict and put the ledger back to its seeded state?")) App.page.reset();
  });

  // A case can be linked to: ?case=two-reports&verify=1
  const params = new URLSearchParams(window.location.search);
  const wanted = params.get("case");
  if (wanted && App.page.cases.some((item) => item.id === wanted)) App.page.selectCase(wanted);
  render();
  renderAgentSteps();
  if (params.get("verify") === "1") App.page.verify();

  // The runtime's panel can be opened from a link too, for screenshots and demos.
  if (params.get("settings") === "1") {
    window.setTimeout(() => {
      const settings = document.querySelector("#agent-app .ns-settings");
      if (settings) settings.open = true;
      document.querySelector("#agent-app")?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 1200);
  }

  window.__attest = { page: App.page, render };
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
else boot();
