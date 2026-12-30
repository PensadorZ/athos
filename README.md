# Athos - a trust verifier for the agentic web

An open agentic website, built for the Open Agentic Web Challenge (Cognizant, Devpost).
It takes a claim and the sources behind it and returns one of four labels, with the
arithmetic it used:

| Label | When the desk returns it |
| --- | --- |
| `SUPPORTED` | Every premise reaches the threshold the risk demands, on independent families. |
| `ON RECORD` | The claim is already in the desk's ledger, and nothing in this case overturns it. |
| `REFUTED` | A premise is contradicted at the threshold, above whatever supports it. |
| `INSUFFICIENT_DATA` | The evidence does not reach the threshold. The desk refuses to label the claim. |

The product is the refusal. An agent that says `INSUFFICIENT_DATA` can be trusted with the
next question; one that guesses cannot.

## Screenshots

`screenshots/01-desk.png` - the desk with a refusal: two sources, one family,
`kappa-dagger 0.78` against `kappa-star 0.85`, `INSUFFICIENT_DATA`.

`screenshots/02-agents.png` - the four agents running the same case: each card is one agent,
the action it owns and what that action returned, ending in `SUPPORTED` at 0.96.

`screenshots/03-settings.png` - the key configuration interface: provider, model and key,
with the scripted-model badge showing that no real model is in use.

`screenshots/04-publish-dialog.png` - the confirmation before the one write: the destination,
the action, the receipt it will write, in the site's own dialog.

`screenshots/05-consent.png` - the peer site asking before it contacts this one: the partner
network, its origin, the request and the estimate.

## Why independence is structural

Counting citations is not counting evidence. A claim with three links can rest on one
press release that a wire service reprinted twice. The desk groups sources into **families**
by the origin each fact comes from, weighs a family by its strongest member, and combines
only across families:

```
kappa-dagger(p) = 1 - product over families f of (1 - kappa(f))
```

Two sources at 0.78 and 0.80 with different origins reach 0.96. The same two sources inside
one family stay at 0.78, because the second one is the first one again. A claim is
`SUPPORTED` only when every premise reaches `kappa-dagger >= kappa-star`, where
`kappa-star` is the threshold the risk demands (0.60 low, 0.75 medium, 0.85 high).

`kappa` is a declared weight, not a measurement: how much one record would move you if
nothing else were known. It is an input the visitor sets, and the arithmetic is shown on
the page, so a reader can disagree with a weight and see what changes.

## What is in the folder

```
index.html                 the page: the case, the verdict, the four agents, the chat
_headers                   CORS and the worker policy, for Netlify and Cloudflare Pages
.htaccess                  the same, for Apache
serve_headers.mjs          a plain static server that sends what _headers asks for, nothing else
serve_site.mjs             the local server from the spec repository, copied unchanged
styles.css                 the stylesheet
app.js                     the desk: state, rendering, the case editor, App.page
apparatus.js               the apparatus: families, weights, the label. Pure functions
cases.js                   four synthetic worked examples, and the seeded ledger entry
site-actions.js            the six website_* actions the agents call
site.js                    mounts the agent network in the page
attest_desk.hocon          the agent network, in Neuro SAN HOCON (the source of truth)
attest_desk.network.json   the same network, resolved to JSON
agent-manifest.json        the public manifest: network, router, peer policy, actions
links.json                 the peer-link map (no partner networks)
agent-mcp.json             discovery file
.well-known/nsdeploy*.json discovery files
bridge/                    the action bridge other agent sites load
bridge/peer-actions.js     the five read actions that bridge shares with a caller
peer/                      a second, minimal site whose network calls this one
runtime/                   the reference browser runtime, copied unchanged
screenshots/               the screenshots in this README
conformance-output.txt     the checker's output on this site
```

`attest_desk.network.json`, `agent-mcp.json`, the `.well-known/` files and `bridge/` are
generated from `attest_desk.hocon` and `agent-manifest.json`, and the bundle has no build
step, so a change to the HOCON goes into the JSON by hand in the same edit. The two files
are checked against each other with the runtime's own HOCON parser:

```shell
node -e 'Promise.all([import("./runtime/hocon.js"), import("node:fs")]).then(([h, fs]) => {
  const a = h.parseHocon(fs.readFileSync("attest_desk.hocon", "utf8"));
  const b = JSON.parse(fs.readFileSync("attest_desk.network.json", "utf8"));
  console.log(JSON.stringify(a) === JSON.stringify(b) ? "the HOCON and the JSON agree" : "they differ");
})'
```

## The agent network

Five agents, in `attest_desk.hocon`:

| Agent | Job | Its action |
| --- | --- | --- |
| `case_desk` | the desk: reads the case, hands it to the four specialists in order, reports the label | `website_get_case_state` |
| `reader` | names the claim and the premises it rests on | `website_read_case` |
| `source_auditor` | groups the sources into families by origin | `website_audit_sources` |
| `threshold_analyst` | compares `kappa-dagger` with `kappa-star`, premise by premise | `website_compare_threshold` |
| `reporter` | runs the verification, reports the label, publishes the receipt | `website_run_verification`, `website_publish_verdict` |

The actions wrap the same functions the page's own buttons call, so an agent and a visitor
cannot get different answers. The agents cannot relabel a claim, lower the threshold, add a
source or invent a premise: the apparatus decides, and the agents report it.

## What the desk records

**Verify is a calculation.** It reads the case and the ledger, works out the label and draws
it on the page. It writes nothing: not to the ledger, not to storage, not anywhere. The
action behind the Verify button, `website_run_verification`, is declared `effect: "read"` for
that reason, so the runtime runs it with no confirmation, and pressing Verify twice cannot
change what the desk says about the same case.

**Publish is the only write.** `website_publish_verdict` is declared `effect:
"irreversible"`, and the runtime asks before it runs: the page shows the destination, the
action, its arguments and the receipt it is about to write, in this site's own dialog, and
nothing is written unless the visitor confirms. Publishing records the receipt in the case
file, and it puts a `SUPPORTED` claim in the ledger, which is what makes the next audit of
that claim answer `ON RECORD`. That is the one confirmation in the flow, and it is at the
publish.

## Composition

`peer/` is a second, minimal site, on its own origin, whose network calls this one. It
publishes a network called `witness_desk` whose single tool is this site's network URL:

```
"tools": ["http://localhost:8093/attest_desk"]
```

That is the composition in §3.2: a caller names a peer by URL, the last path segment is the
peer's published network name, and the caller's browser fetches `agent-manifest.json` and the
network file from that origin and runs them itself. No agent server is involved.

What happens on the peer's page, in order:

1. The visitor asks the witness desk something. Before anything is fetched, the runtime shows
   a consent card naming the partner network, its origin, the request text and a cost
   estimate (§3.2.4). Decline and nothing is contacted.
2. On Allow, the peer's page fetches this site's manifest and network file. The CORS in
   `_headers` is what lets it; this is the same header the conformance check tests.
3. This site's network then runs in the peer's browser, on the peer's router, and its agents
   call this site's actions. Those actions belong to this origin, so the runtime loads
   `bridge/action-bridge.html` here, in a hidden frame, and calls them here.
   `bridge/peer-actions.js` shares five read actions with the two caller origins named in
   that file. `publish_verdict` is not shared, so a partner can never write to this ledger.

What is spec and what is extension: loading a peer network by URL is §3.2, and the consent
card is §3.2.4. Calling the peer's site actions across origins through a bridge is an
extension: §2.1 and §3.2 do not require it, and a runtime that does not implement it gives
the peer's agents no actions at all, which is a weaker but still conforming result. Both are
demonstrated here; neither is claimed as a MUST.

Run the pair on two ports:

```shell
cd attest && node serve_headers.mjs . --port 8093
cd attest/peer && node ../serve_headers.mjs . --port 8094
```

Open <http://localhost:8094/>, ask the witness desk what the Athos desk makes of its case,
and watch the consent card. `peer/README.md` has the full walkthrough, what to expect at each
step, and what to do when it does not work.

## Run it

The site is static: no build step, no backend, no npm install. It needs Node.js 22 or newer
only for the local server, which sends the CORS headers a host should send.

```shell
cd attest
node serve_headers.mjs . --port 8090
```

Then open <http://127.0.0.1:8090/>. `serve_headers.mjs` is a plain static server that knows
no file names: it reads `_headers` from the folder and sends the headers that file lists,
the way Netlify and Cloudflare Pages do. Serving the folder with it is how the conformance
run below was made, so the CORS the check sees is the CORS the bundle carries.

`serve_site.mjs` is still here: it is the local server from the specification repository
(`skills/agentify-website/scripts/serve_site.mjs`), copied unchanged, and it adds the same
headers in code. Either one serves the page. Only `serve_headers.mjs` also proves the
headers are in the bundle.

`python3 -m http.server` serves the page but cannot send a custom header, so other agent
sites cannot read the manifest or the network file from it. It is fine for looking at the
page, and no good for checking the site.

## Try it

1. The case is on the desk. Press **Verify this claim** on the first worked example: two
   reports from one press release. The desk answers `INSUFFICIENT_DATA` at
   `kappa-dagger 0.78` against `kappa-star 0.85`.
2. Switch to **A third source with its own root** and press Verify: the third source has a
   different origin, so two families reach 0.96 and the answer is `SUPPORTED`.
3. Switch to **A record that contradicts**: a primary record contradicts the first premise
   at 0.90, and the answer is `REFUTED`.
4. Switch to **A claim the desk already audited**: the ledger holds the earlier audit, so
   the answer is `ON RECORD`.
5. **Run the four steps** under "The four agents" shows each agent's action and its result,
   with no model involved.
6. **Ask the desk** runs the same network as a conversation. Add your own provider key in
   **AI model settings**; with no key the network runs on the reference runtime's scripted
   model (see the limitation below).
7. **Edit this case** takes your own claim, premises, sources and weights. Nothing in it
   leaves the browser.
8. **Publish the verdict** writes a receipt, and it is the only thing on the page that
   writes. Ask the chat to publish and the site's own dialog opens first, showing the
   destination, the action, its arguments and the receipt. Verify alone records nothing.

## The key

The visitor brings their own provider, model and key in **AI model settings**. The key stays
in this browser (origin-scoped storage), is sent only to the provider they chose, and never
appears in a URL, a manifest, a prompt, a tool argument or a log. The runtime removes a key
it finds in the page URL and warns instead.

`llm_router` in `agent-manifest.json` publishes `browser://mock` with `mock: true` as the
default, so the site works with no key, and `https://api.otari.ai/api/v1` as the `byok_router`
the visitor's key runs on. Any OpenAI-compatible provider that allows browser requests works.

## Deploy it

Upload this folder to a static host over HTTPS. The headers that let another agent site read
this one travel in the bundle, in `_headers` and `.htaccess`, so the deployment does not
depend on remembering a setting in a control panel.

Which hosts actually read `_headers` matters, because a host that ignores the file drops the
headers silently and the site then fails the check with no clue on the page:

| Host | Reads `_headers` | What to do |
| --- | --- | --- |
| Netlify | yes | nothing: `_headers` is enough |
| Cloudflare Pages | yes | nothing: `_headers` is enough |
| Apache, cPanel, most shared hosting | no | `.htaccess` in this folder, which is here |
| Vercel | no | the same headers in `vercel.json`, under `headers` |
| nginx, Caddy | no | the same headers in the server config |
| S3 with CloudFront | no | a response-headers policy on the distribution |
| GitHub Pages | no | it cannot send custom headers: use another host |
| `python3 -m http.server` | no | it cannot either: local page only |

Do not deploy to a host in the last two rows. The page still opens, and every agent site
that tries to read the manifest or the network file is refused, which is a FAIL on M2 and N2
and a site no one can compose with.

If the site sits under a subpath, put that subpath in front of every path in `_headers`.

`_headers` and `.htaccess` carry six paths: `agent-manifest.json`,
`attest_desk.network.json`, `links.json`, `agent-mcp.json`, and the two `.well-known` files,
each with `Access-Control-Allow-Origin: *`, plus
`Content-Security-Policy: default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'`
on `runtime/sandbox-worker.js`. Nothing is sent with `X-Frame-Options`, because a caller
loads `bridge/action-bridge.html` in a hidden frame. Nothing in the site calls a server of
its own.

## What the conformance run proves

`conformance/check_site.mjs` from the specification repository is the Stage 1 judge: it
reads the published files the way a browser on another site reads them, then drives the page
in headless Chrome as a visitor would. The run below was made against a plain static server
that reads `_headers`, so the CORS it reports is the CORS the bundle carries and not one a
hand-written server added:

```shell
cd attest && node serve_headers.mjs . --port 8093
cd <agentic-web> && node conformance/check_site.mjs http://127.0.0.1:8093/ --local-site
```

The result is `PASS`, and the full output is in `conformance-output.txt`. In short it shows:

- the manifest, the network file and `links.json` are public, CORS-readable JSON, and the
  header comes from `_headers`: served the same way without that file, `manifest.cors` and
  `network.cors` fail;
- the network parses as resolved data with no substitutions, its five agents are reachable,
  the front agent exists, every tool reference resolves, and the site actions ground it;
- the page runs the published network in the browser: the checker's scripted model drove
  eight model requests carrying the instructions of `case_desk` and `reporter`, and the page
  used its answers;
- an agent called `website_get_case_state` and got its result back (a grounded capability);
- `website_publish_verdict` is marked irreversible, the page asked before running it, the
  checker said no, and nothing ran;
- the checker's stand-in key went only to the model router.

The run skipped the one real model request because no provider key was set for the checker
(`CONFORMANCE_OTARI_API_KEY`). A PASS without it says so in the result line. To include it:

```shell
CONFORMANCE_OTARI_API_KEY=... node conformance/check_site.mjs http://127.0.0.1:8090/ --local-site
```

## Demo data

Every worked example is synthetic and labelled as such on the page and in `cases.js`. The
place, the county, the outlets, the records and the inspection are invented to show the
apparatus at work. None of them is a real publication, record or event, and none should be
cited as one. The ledger's first entry is seeded for the same reason and says so.

## Limitations, and what was traded

- **The chat without a key.** With no key the network runs on the reference runtime's
  scripted model, which calls each tool in turn and echoes the raw tool results instead of
  writing prose. It shows the machinery working, not a written answer. The desk's console on
  the page is the no-key demo: it runs the same four actions and shows the same label. With
  a key, the desk answers in prose.
- **CRUSE is off.** The network does not enable the runtime's generative-UI tool, so the
  desk answers in Markdown. The page already shows the families and the per-premise table.
- **A claim is read from the page, not from the chat.** The desk cannot take a new claim in
  conversation; the case editor is the entry point for a new claim. That keeps every number
  in the case auditable on the page instead of parsed out of a sentence.
- **The ledger is local.** It lives in this browser's storage. A shared ledger would need a
  server, which the profile does not require and this site does not have.
- **Weights are declared, not measured.** `kappa` is the visitor's or auditor's assessment of
  one record. The desk does not pretend to derive it.
- **The bridge's caller list is a demo list.** `bridge/peer-actions.js` names the two
  addresses the demo peer site runs on. A real deployment lists its partner's published
  origin there instead; an origin that is not listed is refused by the bridge.
- **The peer pair is a local demo.** Both sites run over http on loopback ports, which is
  what §3.2 allows for development. Deployed, the peer's network would name an https URL and
  this site's `allowed_peers` would name that origin. Nothing here is deployed.
- **One change to the reference runtime.** `runtime/engine.js` refuses a network whose
  manifest names a `front_man` that the network does not have, and says so on the page,
  where before it started at whichever agent it found first (§3.1 asks the runtime to reject
  an invalid front agent before any model call). Nothing else in `runtime/` is edited.
