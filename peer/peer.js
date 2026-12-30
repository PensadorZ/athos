/**
 * peer.js - mounts this site's own network in the page.
 *
 * One difference from the desk's site.js: this page owns no actions, so it installs no
 * action review. Everything it does goes through the reference runtime: load this site's
 * manifest and network, then, when the visitor asks, fetch the partner's published files
 * (after asking) and run them here.
 */

const status = document.querySelector("#witness-status");
const siteBase = new URL("./", import.meta.url).href;

const GREETING = "I am the witness desk. I have one tool: the Athos desk, published next door. "
  + "Ask me to find out what the desk makes of its case, and I will ask you before I contact it.";

try {
  const { boot } = await import("./runtime/index.js");
  const booted = await boot("#agent-app", {
    originUrl: siteBase,
    sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", siteBase).href,
  });
  const scripted = Boolean(booted.engine.mockLLM);
  status.textContent = scripted
    ? "The witness network is ready on the scripted model. Ask it about the desk; you will be asked before it contacts https://pensadorz.github.io/athos/."
    : "The witness network is ready and running on your model.";
  const first = document.querySelector("#ns-msgs .ns-msg.bot");
  if (first) first.textContent = GREETING;
  window.__witness = booted;
} catch (error) {
  const reason = error && error.message ? String(error.message) : "The runtime gave no reason.";
  status.textContent = `The witness network could not load: ${reason}`;
  console.error("Witness startup failed", error);
}
