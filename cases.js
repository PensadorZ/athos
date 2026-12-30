/**
 * cases.js - the desk's worked examples.
 *
 * Every case below is synthetic. The town, the county, the outlets, the documents and
 * the inspection are invented to show how the apparatus behaves. None of it is a real
 * publication, record or event, and none of it should be cited as one. The interface
 * labels every one of these cases as a worked example, and a visitor can replace them
 * with a case of their own in the case editor.
 *
 * kappa (the weight of a source) is a declared input, not a measurement: it says how
 * much one record would move you if nothing else were known. The arithmetic is public
 * and the value is editable, so a reader can disagree with a weight and see what
 * changes.
 */

import { claimKey } from "./apparatus.js";

/** The sentence the interface shows above any synthetic case. */
export const DEMO_NOTE = "Synthetic worked example. The place, the outlets, the records and the inspection are "
  + "invented to show the apparatus at work. Nothing here is a real publication or a real inspection.";

const REDWATER_CLAIM = "The Redwater Bridge passed its safety inspection in March 2026.";

const REDWATER_PREMISES = [
  { id: "p1", text: "A safety inspection of the Redwater Bridge took place in March 2026." },
  { id: "p2", text: "That inspection found the bridge fit to carry traffic." },
];

/** The county's press release, as the county post printed it. */
const PRESS_RELEASE_REPRINT = {
  id: "s1",
  label: "Redwater County Post, 12 April 2026",
  publisher: "Redwater County Post",
  root: "County press release PR-118",
  kappa: 0.78,
  speaksTo: ["p1", "p2"],
  stance: "supports",
  note: "Reprints the county's press release PR-118 and adds no reporting of its own.",
};

/** The same release, filed by a wire service the same afternoon. */
const WIRE_COPY = {
  id: "s2",
  label: "Continental Wire, 12 April 2026",
  publisher: "Continental Wire",
  root: "County press release PR-118",
  kappa: 0.7,
  speaksTo: ["p1", "p2"],
  stance: "supports",
  note: "Wire copy of the same press release, filed the same afternoon. It is the same origin as the Post.",
};

/** A source with its own roots: its engineer was in the room. */
const ENGINEERS_SUMMARY = {
  id: "s3",
  label: "Society of Structural Engineers, inspection summary ES-26-04",
  publisher: "Society of Structural Engineers",
  root: "The society's own site visit, 28 March 2026",
  kappa: 0.8,
  speaksTo: ["p1", "p2"],
  stance: "supports",
  note: "The society's own engineer attended the inspection. The summary does not cite the county's release.",
};

/** A primary record that says the inspection never happened in March. */
const WORKS_LOG = {
  id: "s4",
  label: "Redwater County works log, March 2026",
  publisher: "Redwater County records office",
  root: "The county's own works log",
  kappa: 0.9,
  speaksTo: ["p1"],
  stance: "contradicts",
  note: "The works log carries no inspection entry in March, and logs the inspection for 14 June 2026.",
};


/** The yard's own case, used for the claim the ledger already holds. */
const YARD_CLAIM = "The Redwater yard re-opened for haulage on 3 May 2026.";

const YARD_PREMISES = [
  { id: "p1", text: "The Redwater yard closed for works during April 2026." },
  { id: "p2", text: "The yard re-opened for haulage on 3 May 2026." },
];

const YARD_NOTICE_POST = {
  id: "s1",
  label: "Redwater County Post, 5 May 2026",
  publisher: "Redwater County Post",
  root: "County notice N-22",
  kappa: 0.75,
  speaksTo: ["p1", "p2"],
  stance: "supports",
  note: "Prints the county's notice N-22 in full.",
};

const YARD_NOTICE_WIRE = {
  id: "s2",
  label: "Continental Wire, 5 May 2026",
  publisher: "Continental Wire",
  root: "County notice N-22",
  kappa: 0.68,
  speaksTo: ["p1", "p2"],
  stance: "supports",
  note: "The same notice, rewritten for the wire. One origin with the Post.",
};

const YARD_TRADES_BULLETIN = {
  id: "s3",
  label: "Redwater Trades Council, bulletin 9 May 2026",
  publisher: "Redwater Trades Council",
  root: "The council's own visit, 4 May 2026",
  kappa: 0.82,
  speaksTo: ["p1", "p2"],
  stance: "supports",
  note: "The council's officer walked the yard the day after it re-opened.",
};

/** The desk's four worked examples. */
export const DEMO_CASES = [
  {
    id: "two-reports",
    title: "Two reports, one origin",
    demo: true,
    claim: REDWATER_CLAIM,
    risk: "high",
    premises: REDWATER_PREMISES,
    sources: [PRESS_RELEASE_REPRINT, WIRE_COPY],
    lesson: "Two citations, one origin. The desk counts families, so the second source adds nothing.",
  },
  {
    id: "independent-third",
    title: "A third source with its own root",
    demo: true,
    claim: REDWATER_CLAIM,
    risk: "high",
    premises: REDWATER_PREMISES,
    sources: [PRESS_RELEASE_REPRINT, WIRE_COPY, ENGINEERS_SUMMARY],
    lesson: "The same claim with one independent family reaches the threshold the risk demands.",
  },
  {
    id: "works-log",
    title: "A record that contradicts",
    demo: true,
    claim: REDWATER_CLAIM,
    risk: "high",
    premises: REDWATER_PREMISES,
    sources: [PRESS_RELEASE_REPRINT, WIRE_COPY, WORKS_LOG],
    lesson: "A primary record outranks a press release, so the claim is refuted rather than merely thin.",
  },
  {
    id: "audited-before",
    title: "A claim the desk already audited",
    demo: true,
    claim: YARD_CLAIM,
    risk: "high",
    premises: YARD_PREMISES,
    sources: [YARD_NOTICE_POST, YARD_NOTICE_WIRE, YARD_TRADES_BULLETIN],
    lesson: "The ledger holds an audit of this claim, so the desk answers ON RECORD and cites it instead of re-deriving.",
  },
];

/**
 * One seeded ledger entry, so a visitor can see what ON RECORD means without auditing
 * anything first. A real deployment fills the ledger from its own audits; this one is
 * marked as seeded wherever it is shown.
 */
export const LEDGER_SEED = [
  {
    id: "A-0001",
    claimKey: claimKey(YARD_CLAIM),
    claim: YARD_CLAIM,
    label: "SUPPORTED",
    kappaDagger: 0.955,
    kappaStar: 0.85,
    risk: "high",
    date: "2026-11-30",
    caseId: "audited-before",
    seeded: true,
    note: "Seeded demo entry. The desk's own audits add entries like this one.",
  },
];
