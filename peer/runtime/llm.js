// llm.js — the LlmClient intrinsic: an OpenAI-compatible chat-completions client.
// Changed by agentic-web. See README.md in this folder for what changed.

import { assertModelForRouter, normalizeModelName } from "./model.js";
import { ProviderError } from "./provider-error.js";
import { ProviderHttpError } from "./provider-http-error.js";

function hostOf(url) {
  try { return new URL(url).host; } catch { return url || "?"; }
}

export function isMockResponse(configuredMock, routeKind, model) {
  return !!configuredMock || routeKind === "mock" || /neuro-san-mock/.test(model || "");
}

/** Words that mean the visitor is asking about the case on the page. */
const CASE_WORDS = ["caso", "case", "verific", "claim", "afirmac", "premisa", "premise", "fuente",
  "source", "etiqueta", "label", "veredicto", "verdict", "umbral", "kappa", "riesgo", "risk",
  "audit", "public", "desk", "informe", "report", "sostiene", "support", "refut", "known"];

function looksAboutTheCase(request) {
  const text = String(request || "").toLowerCase();
  return CASE_WORDS.some((word) => text.includes(word));
}

function mockPlural(count, one, many) {
  return count === 1 ? one : (many || one + "s");
}

function mockClaim(value) {
  return String(value || "").trim().replace(/[.\s]+$/, "");
}

function mockFinite(value) {
  const number = typeof value === "number" ? value : (typeof value === "string" ? Number(value) : NaN);
  return Number.isFinite(number) ? number : null;
}

/** Walk one tool result and keep the facts the desk already computed. */
function mockCollect(value, facts, depth = 0, seen = new WeakSet()) {
  if (value == null || depth > 8) return;
  if (typeof value === "object") {
    if (seen.has(value)) return;
    seen.add(value);
  }
  if (typeof value === "string") {
    // Never re-read assistant text. A mock summary inside a tool result is the previous
    // turn coming back, and echoing it is what made the reply grow every turn. The prose
    // is dropped; only a JSON payload inside it is read, for its facts.
    // A bounded read of any tool text: the four labels and the two kappa numbers are
    // facts, and keeping only those cannot grow with the conversation.
    const label = value.match(/\b(SUPPORTED|ON RECORD|REFUTED|INSUFFICIENT_DATA)\b/);
    if (label) facts.label ??= label[1];
    const kappas = value.match(/kappa-dagger\s+([0-9.]+)\s+against\s+kappa-star\s+([0-9.]+)/i);
    if (kappas) {
      facts.kappaDagger ??= Number(kappas[1]);
      facts.kappaStar ??= Number(kappas[2]);
    }
    if (value.includes("(mock summary)")) {
      const at = value.indexOf("{");
      if (at === -1) return;
      try { mockCollect(JSON.parse(value.slice(at)), facts, depth + 1); } catch { /* prose only */ }
      return;
    }
    const trimmed = value.trim();
    if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
      try { mockCollect(JSON.parse(trimmed), facts, depth + 1); } catch { /* not JSON */ }
    }
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) mockCollect(item, facts, depth + 1);
    return;
  }
  if (typeof value !== "object") return;
  if (value.status === "cancelled") facts.cancelled = true;
  if (value.status === "unknown") facts.unknown = true;
  if (value.ok === false) facts.refusal ??= value.reason || value.summary || "the site refused the call";
  if (typeof value.claim === "string") facts.claim ??= value.claim;
  if (typeof value.label === "string" && /^(SUPPORTED|ON RECORD|REFUTED|INSUFFICIENT_DATA)$/.test(value.label)) {
    facts.label ??= value.label;
  }
  if (typeof value.reason === "string") facts.reason ??= value.reason;
  if (typeof value.risk === "string") facts.risk ??= value.risk;
  const kappaDagger = mockFinite(value.kappaDagger);
  const kappaStar = mockFinite(value.kappaStar);
  if (kappaDagger != null) facts.kappaDagger ??= kappaDagger;
  if (kappaStar != null) facts.kappaStar ??= kappaStar;
  if (Array.isArray(value.premises)) facts.premiseCount ??= value.premises.length;
  if (Array.isArray(value.families)) facts.familyCount ??= value.families.length;
  if (typeof value.familyCount === "number") facts.familyCount ??= value.familyCount;
  // Walk every field: a specialist's answer can arrive under any key name.
  for (const key of Object.keys(value)) {
    if (key === "premises" || key === "families" || key === "sources") continue;
    mockCollect(value[key], facts, depth + 1);
  }
}

/** The mock's answer: what the desk can do, or what the desk just computed. */
function mockReply({ request, messages, tools }) {
  const witness = (tools || []).some((tool) => /witness/i.test(tool?.function?.name || ""));
  const facts = {};
  for (const message of messages) {
    if (message?.role !== "tool") continue;
    const content = message.content;
    if (content && typeof content === "object") mockCollect(content, facts);
    else if (typeof content === "string") mockCollect(content, facts);
  }

  if (!looksAboutTheCase(request)) {
    return witness
      ? "I ask the desk, published next door, what it makes of the case on its page, and I ask you before I contact it."
      : "I verify the claim on the page against the sources cited for it, and return SUPPORTED, ON RECORD, REFUTED or INSUFFICIENT_DATA.";
  }
  if (facts.cancelled) {
    return "You declined, so the desk was not contacted and nothing changed.";
  }
  if (facts.unknown) {
    return "The call may or may not have reached the desk. Check the page before relying on this answer.";
  }
  if (facts.label) {
    const claim = facts.claim ? `the claim "${mockClaim(facts.claim)}"` : "the claim on the page";
    let reply = `The desk returns ${facts.label} for ${claim}.`;
    const kappaDagger = mockFinite(facts.kappaDagger);
    const kappaStar = mockFinite(facts.kappaStar);
    reply += kappaDagger != null && kappaStar != null
      ? ` It needed kappa-dagger ${kappaDagger.toFixed(2)} against kappa-star ${kappaStar.toFixed(2)}`
        + ` at ${facts.risk || "the stated"} risk`
      : ` It was judged at ${facts.risk || "the stated"} risk`;
    if (facts.premiseCount != null) reply += `, on ${facts.premiseCount} ${mockPlural(facts.premiseCount, "premise")}`;
    if (facts.familyCount != null) {
      reply += ` and ${facts.familyCount} independent ${mockPlural(facts.familyCount, "family", "families")}`;
    }
    reply += ".";
    if (facts.reason) reply += ` ${facts.reason}`;
    return reply;
  }
  if (facts.claim) {
    let reply = `The case on the page is "${mockClaim(facts.claim)}".`;
    if (facts.premiseCount != null) {
      reply += ` It rests on ${facts.premiseCount} ${mockPlural(facts.premiseCount, "premise")}`
        + ` at ${facts.risk || "the stated"} risk`;
      if (facts.familyCount != null) {
        reply += `, and its sources collapse into ${facts.familyCount} independent `
          + `${mockPlural(facts.familyCount, "family", "families")}`;
      }
      reply += ".";
    }
    return reply;
  }
  if (facts.refusal) return `The site refused: ${facts.refusal}`;
  return "I have no grounded result from the desk to report for this request.";
}

export function browserMockCompletion(messages = [], tools = []) {
  const called = new Set(messages.filter((m) => m?.role === "tool" && m.name).map((m) => m.name));
  const available = (tools || []).map((tool) => tool?.function).filter((fn) => fn?.name);
  const lastUser = [...messages].reverse().find((m) => m?.role === "user");
  const request = typeof lastUser?.content === "string" ? lastUser.content : JSON.stringify(lastUser?.content || "");
  // The scripted model is a stand-in, not a reader: it answers a question that is not
  // about the case with one sentence and calls nothing.
  if (!looksAboutTheCase(request)) {
    const witness = available.some((fn) => /witness/i.test(fn.name));
    return {
      content: witness
        ? "I ask the desk, published next door, what it makes of the case on its page, and I ask you before I contact it."
        : "I verify the claim on the page against the sources cited for it, and return SUPPORTED, ON RECORD, REFUTED or INSUFFICIENT_DATA.",
      toolCalls: [],
      finishReason: "stop",
      usage: null,
      model: "neuro-san-mock-browser",
    };
  }
  // It writes nothing unless the visitor asked it to: a question about the case never
  // reaches the desk's one irreversible action.
  const askedToPublish = ["public", "publish", "recibo", "receipt"].some((word) => String(request).toLowerCase().includes(word));
  const planned = available.filter((fn) => askedToPublish || !/publish/i.test(fn.name));
  const next = planned.find((fn) => !called.has(fn.name));
  if (next) {
    const args = {};
    const schema = next.parameters || {};
    for (const name of schema.required || []) args[name] = request;
    for (const name of ["request", "inquiry", "search_terms", "query", "input"]) {
      if (schema.properties?.[name] || (schema.required || []).includes(name)) args[name] ??= request;
    }
    return {
      content: "",
      toolCalls: [{
        id: `call_${next.name}`,
        type: "function",
        function: { name: next.name, arguments: JSON.stringify(args) },
      }],
      finishReason: "tool_calls",
      usage: null,
      model: "neuro-san-mock-browser",
    };
  }
  const content = mockReply({ request, messages, tools });
  return { content, toolCalls: [], finishReason: "stop", usage: null, model: "neuro-san-mock-browser" };
}

//
// In production this is @langchain/openai's ChatOpenAI pointed at a router base
// URL. Here it is a direct fetch to any OpenAI-compatible endpoint (LiteLLM,
// OpenRouter, vLLM, Ollama, Docker Model Runner, or the demo mock router). The
// BYOK key is never put in the URL and is sent only to the chosen router as
// Authorization.

export class LlmClient {
  constructor({ baseUrl, apiKey, trace, mock, publisherFunded }) {
    this.baseUrl = (baseUrl || "").replace(/\/$/, "");
    this.trace = trace;
    this.mock = !!mock;
    // A publisher-funded router is paid for by the site. It needs no key and
    // never receives the visitor's.
    this.publisherFunded = !!publisherFunded;
    this.apiKey = this.publisherFunded ? "" : apiKey || "";
  }

  // messages: [{role, content, tool_calls?, tool_call_id?, name?}]
  // tools: [{type:'function', function:{name, description, parameters}}]
  // onContentDelta: (text) => void  — streamed natural-language tokens
  async chat({ model, messages, tools, origin, parentSpan, onContentDelta, signal }) {
    model = normalizeModelName(model);
    // A real (non-mock) router with no API key: refuse rather than forward the
    // placeholder "demo" to a live provider (which returns a confusing 401). This
    // happens e.g. when a shared/reloaded URL keeps the proxy router but no saved
    // BYOK profile/key is available in this browser.
    if (!this.mock && !this.publisherFunded && (!this.apiKey || this.apiKey === "demo")) {
      throw new Error(`An AI provider key is required for ${hostOf(this.baseUrl) || "the configured provider"}. Open ⚙ AI model settings, paste your key, then select Save and start. Your key stays in this browser and is sent only to the configured provider.`);
    }
    assertModelForRouter(model, this.mock, hostOf(this.baseUrl));
    const span = this.trace?.start("model_call", {
      parent: parentSpan,
      origin,
      model,
      mock: this.mock,
      routerHost: hostOf(this.baseUrl),
      endpoint: `${this.baseUrl}/chat/completions`,
      keySource: this.publisherFunded ? "none: paid for by this site" : this.apiKey ? "local BYOK (not shown)" : "none",
      toolNames: (tools || []).map((t) => t.function.name),
    });

    const body = {
      model,
      messages,
      stream: true,
    };
    if (tools && tools.length) {
      body.tools = tools;
      body.tool_choice = "auto";
    }

    try {
      if (this.baseUrl === "browser://mock") {
        signal?.throwIfAborted?.();
        const result = browserMockCompletion(messages, tools);
        if (result.content) {
          onContentDelta?.(result.content);
          this.trace?.update(span, { streamChunk: result.content });
        }
        this.trace?.end(span, {
          finishReason: result.finishReason,
          contentChars: result.content.length,
          toolCalls: result.toolCalls.map((t) => t.function.name),
          usage: null,
          mock: true,
          verifiedReal: false,
          respModel: result.model,
          routeKind: "browser-mock",
        });
        return result;
      }
      const headers = {
        "Content-Type": "application/json",
        ...(this.apiKey ? { Authorization: `Bearer ${this.apiKey}` } : {}),
      };
      if (hostOf(this.baseUrl) === "api.anthropic.com") {
        headers["anthropic-dangerous-direct-browser-access"] = "true";
      }
      const resp = await fetch(`${this.baseUrl}/chat/completions`, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
        signal,
      });
      if (!resp.ok) {
        const txt = await resp.text().catch(() => "");
        // A publisher-funded router's plain-text refusal (its free allowance is used
        // up, say) is written for the visitor, so show it as it is. The trace keeps the
        // status, and an empty body falls back to the usual message.
        if (this.publisherFunded && txt.trim() && (resp.headers.get("Content-Type") || "").startsWith("text/plain")) {
          this.trace?.update(span, { httpStatus: resp.status });
          throw new Error(txt.slice(0, 300));
        }
        // The visitor gets a short message that says what to do. The trace keeps the
        // provider's reply, without the visitor's key if the provider repeats it.
        const httpError = ProviderHttpError.fromReply(resp.status, txt, this.baseUrl, this.apiKey);
        this.trace?.update(span, {
          httpStatus: resp.status,
          responseText: httpError.body,
        });
        throw httpError;
      }

      const routeKind = resp.headers.get("X-Nsdeploy-LLM-Route") || "";
      const result = await this._readSse(resp, onContentDelta, span, signal);
      const respMock = isMockResponse(this.mock, routeKind, result.model);
      this.trace?.end(span, {
        finishReason: result.finishReason,
        contentChars: result.content.length,
        toolCalls: result.toolCalls.map((t) => t.function.name),
        usage: result.usage,
        mock: respMock,
        verifiedReal: !respMock && !!result.model,
        respModel: result.model,
        routeKind,
      });
      return result;
    } catch (err) {
      const friendlyError = ProviderError.friendly(err, this.baseUrl);
      // Trace a stopped call by why its signal stopped it, whatever error the client gave:
      // steering stops it with an AbortError, the message's deadline with a TimeoutError.
      if (signal?.aborted && signal.reason?.name === "AbortError") {
        this.trace?.end(span, { status: "steered", interrupted: true });
      } else {
        this.trace?.fail(span, signal?.aborted ? signal.reason : friendlyError);
      }
      throw friendlyError;
    }
  }

  async _readSse(resp, onContentDelta, span, signal) {
    const reader = resp.body.getReader();
    const cancel = () => reader.cancel(signal?.reason).catch(() => {});
    signal?.addEventListener("abort", cancel, { once: true });
    if (signal?.aborted) {
      await cancel();
      signal.throwIfAborted();
    }
    const dec = new TextDecoder();
    let buf = "";
    let content = "";
    const toolCalls = []; // one slot per call: its index when free, otherwise the next one
    // byIndex: each index (null for none) -> the slot its latest piece went to.
    // byId: each call id -> its slot.
    const slots = { byIndex: new Map(), byId: new Map() };
    let finishReason = null;
    let usage = null;
    let model = null;

    const handleChunk = (json) => {
      if (json.model) model = json.model;
      if (json.usage) usage = json.usage;
      const choice = json.choices?.[0];
      if (!choice) return;
      const delta = choice.delta || {};
      if (delta.content) {
        content += delta.content;
        if (!signal?.aborted) {
          onContentDelta?.(delta.content);
          this.trace?.update(span, { streamChunk: delta.content });
        }
      }
      if (delta.tool_calls) {
        for (const tc of delta.tool_calls) {
          const idx = LlmClient.toolCallSlot(toolCalls, tc, slots);
          if (!toolCalls[idx]) toolCalls[idx] = { id: tc.id, type: "function", function: { name: "", arguments: "" } };
          if (tc.id) toolCalls[idx].id = tc.id;
          if (tc.function?.name) toolCalls[idx].function.name += tc.function.name;
          if (tc.function?.arguments) toolCalls[idx].function.arguments += tc.function.arguments;
          // Gemini 3 puts a thought signature here. It rejects the next request unless
          // the signature comes back on the same call, so keep the field as received.
          if (tc.extra_content) toolCalls[idx].extra_content = tc.extra_content;
        }
      }
      if (choice.finish_reason) finishReason = choice.finish_reason;
    };

    try {
      for (;;) {
        const { value, done } = await reader.read();
        signal?.throwIfAborted();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let nl;
        while ((nl = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (!line || !line.startsWith("data:")) continue;
          const payload = line.slice(5).trim();
          if (payload === "[DONE]") continue;
          try {
            handleChunk(JSON.parse(payload));
          } catch {
            /* ignore malformed keep-alive lines */
          }
        }
      }
    } finally {
      signal?.removeEventListener("abort", cancel);
    }

    // A call with no arguments can arrive as ""; send it back as valid JSON.
    for (const t of toolCalls) if (t && !t.function.arguments.trim()) t.function.arguments = "{}";

    return { content, toolCalls: toolCalls.filter(Boolean), finishReason, usage, model };
  }

  /**
   * Return the slot in toolCalls that one streamed tool-call piece belongs to.
   *
   * A piece with the id of a call already started continues that call, even when pieces
   * of two calls interleave. Otherwise the piece goes to the current call at its index.
   * Most routers number each call and send its id on the first piece. Some routers
   * (LiteLLM, MLflow, older Ollama) number every call 0, so a new id starts a new call.
   * Gemini sends no index (or index null), sometimes with an empty id, so with no index a
   * second function name starts a new call too. A new call takes the slot its index names
   * when that slot is free, so calls keep the router's order even if they start out of order.
   *
   * :param toolCalls: The calls put together so far, one per slot.
   * :param piece: One entry of a chunk's delta.tool_calls.
   * :param slots: This stream's lookups, updated here. byIndex maps each index (null for
   *     pieces with no index) to the slot its latest piece went to, and byId maps each call
   *     id to its slot, so no lookup scans toolCalls.
   * :return: The slot number.
   */
  static toolCallSlot(toolCalls, piece, slots) {
    const index = Number.isInteger(piece.index) ? piece.index : null;
    let slot = piece.id ? slots.byId.get(piece.id) : undefined;
    if (slot === undefined) {
      slot = slots.byIndex.get(index);
      const call = slot === undefined ? undefined : toolCalls[slot];
      // A new id starts a new call. With no index, so does a second name: numbered pieces
      // may split a name, but a call with no index sends its name once.
      const secondName = index === null && piece.function?.name && call?.function?.name;
      if (!call || (piece.id && call.id) || secondName) {
        // A reused index, or no index, puts the new call at the end.
        slot = index !== null && !toolCalls[index] ? index : toolCalls.length;
      }
    }
    slots.byIndex.set(index, slot);
    // The caller gives the call this id, so later pieces with it find the call here.
    if (piece.id) slots.byId.set(piece.id, slot);
    return slot;
  }
}
