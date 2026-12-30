/**
 * peer-actions.js - the desk's read actions, as another agent site sees them.
 *
 * This is the action bridge's own module, not the site's. bridge/agent-manifest.json
 * points at it, and the reference runtime's bridge (runtime/action-transport.js,
 * serveActionBridge) loads it inside bridge/action-bridge.html when a partner site on
 * another origin connects. The partner gets these definitions, runs them here, on this
 * origin, and gets the result back over a message port.
 *
 * What is shared and what is not:
 * - The five actions that compute and return something. They are the site's own
 *   definitions, taken from site-actions.js, so a partner gets the same labels and the
 *   same arithmetic the page shows, not a copy that could drift.
 * - NOT publish_verdict. A receipt is the desk's own record, written on this origin after
 *   this site's visitor confirms it; a partner never gets to publish on their behalf.
 *
 * availability: "bridge" is what tells the runtime this definition is meant for callers;
 * the site's own page keeps its "local-only" copies. callerOrigins names the exact
 * origins allowed to connect, and the bridge refuses every other origin.
 */

import { SiteActions } from "../site-actions.js";

/** The origins allowed to call this bridge: the published pair on its own origin, and the partner demo site on two local host names. */
export const CALLER_ORIGINS = ["https://pensadorz.github.io", "http://localhost:8094", "http://127.0.0.1:8094"];

/** The site's definitions a partner may call. All five are reads. */
const SHARED = [
  SiteActions.getCaseStateAction,
  SiteActions.readCaseAction,
  SiteActions.auditSourcesAction,
  SiteActions.compareThresholdAction,
  SiteActions.runVerificationAction,
];

/**
 * Register the shared actions with the bridge's registry.
 *
 * :param actions: The registry the runtime hands the module, with register().
 */
export function registerActions(actions) {
  for (const build of SHARED) {
    const definition = build();
    actions.register({ ...definition, availability: "bridge", callerOrigins: CALLER_ORIGINS });
  }
}
