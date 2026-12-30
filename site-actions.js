/**
 * site-actions.js - the desk's operations, registered with the browser runtime.
 *
 * agent-manifest.json loads this module through actions.module. Only the names in
 * actions.agentTools become model tools, called website_<name>. Each one wraps a method
 * on App.page in app.js, which is also what the page's own buttons call, so the agents
 * and the visitor run the same code and cannot disagree.
 *
 * Nothing here decides anything: the apparatus in apparatus.js does, and these actions
 * only hand its results to the agents.
 */

import { App } from "./app.js";

/** The desk's six operations. */
class SiteActions {
  /** Register every action with the runtime. */
  static registerActions(actions) {
    actions.register(SiteActions.getCaseStateAction());
    actions.register(SiteActions.readCaseAction());
    actions.register(SiteActions.auditSourcesAction());
    actions.register(SiteActions.compareThresholdAction());
    actions.register(SiteActions.runVerificationAction());
    actions.register(SiteActions.publishVerdictAction());
  }

  /** The whole desk: the case, its families, the last verdict and the ledger. */
  static getCaseStateAction() {
    return {
      name: "get_case_state",
      description: "Read the case on the page: the claim, its premises, every source with its declared origin and weight, "
        + "the families they collapse into, the risk threshold, the last verdict and the ledger. Call it first in any turn "
        + "that reports on the case, and again after the visitor changes it: the page is the source of truth, not this chat.",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => App.page.state(),
    };
  }

  /** Step one: the claim and the premises it rests on. */
  static readCaseAction() {
    return {
      name: "read_case",
      description: "Read the claim and the premises the case says it rests on, with the risk level and its threshold. "
        + "Use it to state what is being tested. It returns only the premises the case already declares: the desk does not "
        + "add premises of its own.",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => App.page.readCase(),
    };
  }

  /** Step two: origins and families. */
  static auditSourcesAction() {
    return {
      name: "audit_sources",
      description: "Group the case's sources by the origin each fact comes from, and say which sources collapse into one "
        + "family. Two sources that name the same origin are one source and count once. Call it to explain why a count of "
        + "citations is not a count of evidence.",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => App.page.auditSources(),
    };
  }

  /** Step three: the arithmetic. */
  static compareThresholdAction() {
    return {
      name: "compare_threshold",
      description: "Compare each premise's kappa-dagger, the combined weight of its independent families, with kappa-star, "
        + "the threshold the risk demands. Returns the arithmetic and each premise's status. Use it before you explain a "
        + "label, and quote its numbers rather than estimating them.",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => App.page.compareThreshold(),
    };
  }

  /**
   * Step four: run the apparatus and show the label.
   *
   * A calculation, not a write: it reads the case and the ledger, returns the label and
   * draws it on the page. It records nothing, so it needs no confirmation, and the one
   * action that records is publish_verdict, which the runtime asks about first (§3.1).
   */
  static runVerificationAction() {
    return {
      name: "run_verification",
      description: "Run the whole apparatus on the case as the page holds it and show the verdict on the page. It is a "
        + "calculation: it reads the case and the ledger and writes nothing, so nothing is recorded and no confirmation "
        + "is needed. Returns the label, kappa-dagger, kappa-star and the reason. Report exactly the label it returns: you "
        + "cannot relabel a claim, lower the threshold or add a source. To record the verdict, publish it.",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => App.page.verify(),
    };
  }

  /** Publish the verdict as a receipt. Irreversible. */
  static publishVerdictAction() {
    return {
      name: "publish_verdict",
      description: "Publish the verdict as a receipt in the case file, with the label, the numbers and the time. Call it "
        + "only when the visitor asks to publish. The browser asks them to confirm first, and a receipt cannot be withdrawn. "
        + "It refuses when there is no verdict yet: run the verification first.",
      effect: "irreversible",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => App.page.publish(),
    };
  }
}

export { SiteActions };
export const registerActions = SiteActions.registerActions;
