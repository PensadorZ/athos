/**
 * site.js - mounts the desk's agent network in the page.
 *
 * The runtime is a copy of the reference runtime that the agentify-website skill in the
 * spec repository ships. It loads agent-manifest.json, compiles attest_desk.network.json,
 * registers the website_* actions from site-actions.js, and runs the network in this
 * browser on the model and key the visitor chooses.
 */

import { App } from "./app.js";

/** Boots the runtime in the assistant section. */
export class AssistantMount {
  /** The first chat message once the network is ready. */
  static GREETING = "I am the desk. Ask me to verify the case on the page, to explain why a premise "
    + "fell short, or to publish the verdict. I answer from the case on the page, never from memory.";

  /** The words for the one action that cannot be undone. */
  static DIALOGS = {
    publish_verdict: {
      title: "Publish this verdict?",
      sentence: "The desk will add a receipt to the case file for this browser. A published receipt cannot be withdrawn.",
      confirm: "Publish the receipt",
      decline: "Do not publish",
    },
  };

  /** Boot the runtime and report the result in the status line. */
  static async start() {
    const status = document.querySelector("#assistant-status");
    const siteBase = new URL("./", import.meta.url).href;
    try {
      const { boot } = await import("./runtime/index.js");
      const booted = await boot("#agent-app", {
        originUrl: siteBase,
        sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", siteBase).href,
      });
      AssistantMount.engine = booted.engine;
      AssistantMount.defaultReview = booted.engine.onActionConfirm;
      booted.engine.onActionConfirm = AssistantMount.review;
      const needsKey = AssistantMount.needsKey(booted.engine);
      const scripted = Boolean(booted.engine.mockLLM);
      status.textContent = scripted
        ? "The network is ready on the scripted model, so you can watch it work without entering anything. "
          + "Add your own provider key in AI model settings below to run it on a real model."
        : needsKey
          ? "The network needs your provider key. Add it in AI model settings below."
          : "The network is ready and running on your model.";
      if (!needsKey) AssistantMount.greet();
      return booted.engine;
    } catch (error) {
      // The desk above keeps working without the assistant. The reason goes in the status
      // line, not only in the console: a network refused for an invalid front agent or a
      // missing tool must say so where the visitor can read it (§3.1, §6).
      const reason = error && error.message ? String(error.message) : "The runtime gave no reason.";
      status.textContent = `The agent network could not load: ${reason} The desk above still works: `
        + "Verify runs the same apparatus in this page.";
      console.error("Assistant startup failed", error);
      return null;
    }
  }

  /** True when the network needs a key before it can answer. */
  static needsKey(engine) {
    return !engine.mockLLM
      && !engine.publisherFundedLLM
      && (!engine.byokKey || engine.byokKey === "demo");
  }

  /** Replace the runtime's first chat message with the desk's greeting. */
  static greet() {
    const first = document.querySelector("#ns-msgs .ns-msg.bot");
    if (first) first.textContent = AssistantMount.GREETING;
  }

  /**
   * Ask the visitor before an irreversible action runs. This page's own action gets this
   * page's dialog, which shows the label and the numbers; anything else gets the
   * runtime's own dialog.
   */
  static async review(items) {
    const pageOrigin = new URL(document.URL).origin;
    const own = items.length === 1 && items[0].origin === pageOrigin;
    if (own && Object.hasOwn(AssistantMount.DIALOGS, items[0].action)) {
      const content = AssistantMount.dialogContent(items[0]);
      if (content.refusal) throw new Error(content.refusal);
      return new Promise(AssistantMount.openDialog.bind(null, content));
    }
    return AssistantMount.defaultReview(items);
  }

  /** What the dialog says for one action: its words, the details, the exact call. */
  static dialogContent(item) {
    let details = {};
    try {
      details = AssistantMount.reviewDetails(item.action, item.arguments) || {};
    } catch (error) {
      console.error("Could not add details to the confirmation dialog", error);
    }
    return {
      ...AssistantMount.DIALOGS[item.action],
      details,
      refusal: details.refusal,
      exact: `${item.action} on ${item.origin} (${item.effect})\n${JSON.stringify(item.arguments, null, 2)}`,
    };
  }

  /** The readable details of the receipt, from the page's own verdict. */
  static reviewDetails(action) {
    if (action !== "publish_verdict") return {};
    const verdict = App.page.verdictSummary();
    if (!verdict) return { refusal: "There is no verdict to publish yet. Verify the claim first." };
    return {
      Claim: verdict.claim,
      Label: verdict.label,
      "kappa-dagger": verdict.kappaDagger.toFixed(2),
      "kappa-star": verdict.kappaStar.toFixed(2),
      Families: verdict.families.map((family) => family.letter).join(", "),
    };
  }

  /** Open the confirmation dialog. */
  static openDialog(content, resolve) {
    const dialog = document.createElement("dialog");
    dialog.className = "assistant-review";
    dialog.setAttribute("aria-labelledby", "assistant-review-title");
    const heading = document.createElement("h2");
    heading.id = "assistant-review-title";
    heading.textContent = content.title;
    heading.tabIndex = -1;
    heading.autofocus = true;
    const sentence = document.createElement("p");
    sentence.textContent = content.sentence;
    dialog.append(heading, sentence);
    const exact = document.createElement("details");
    const exactLabel = document.createElement("summary");
    exactLabel.textContent = "Technical details";
    const exactText = document.createElement("pre");
    exactText.textContent = content.exact;
    exact.append(exactLabel, exactText);
    const entries = Object.entries(content.details);
    if (entries.length) {
      const list = document.createElement("dl");
      for (const [label, value] of entries) {
        const term = document.createElement("dt");
        term.textContent = label;
        const description = document.createElement("dd");
        description.textContent = String(value);
        list.append(term, description);
      }
      dialog.append(list);
    } else {
      exact.open = true;
    }
    const confirmButton = document.createElement("button");
    confirmButton.textContent = content.confirm;
    confirmButton.addEventListener("click", dialog.close.bind(dialog, "confirm"));
    const declineButton = document.createElement("button");
    declineButton.className = "assistant-decline";
    declineButton.textContent = content.decline;
    declineButton.addEventListener("click", dialog.close.bind(dialog, "decline"));
    dialog.addEventListener("close", AssistantMount.finishDialog.bind(null, dialog, resolve));
    // The two answers sit in one row, in the site's own button shapes (styles.css).
    const actions = document.createElement("div");
    actions.className = "assistant-review-actions";
    actions.append(confirmButton, declineButton);
    dialog.append(exact, actions);
    document.body.append(dialog);
    dialog.showModal();
  }

  /** Remove the closed dialog and report the visitor's choice. */
  static finishDialog(dialog, resolve) {
    dialog.remove();
    resolve(dialog.returnValue === "confirm");
  }
}

if (typeof window !== "undefined") {
  await AssistantMount.start();
}
