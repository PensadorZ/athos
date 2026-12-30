# Peer Witness - a second site that composes

A minimal agent site, on its own origin, whose network calls the Attest desk in the folder
next door. It exists to show one thing the desk could not show on its own: that `attest_desk`
is importable by another site, with the consent step the spec asks for, and that the desk's
actions really run on the desk's origin.

```
agent-manifest.json        the public manifest: network, allowed peer, peer policy, router
witness_desk.hocon         the network, in Neuro SAN HOCON (the source of truth)
witness_desk.network.json  the same network, resolved to JSON
index.html                 the page: one paragraph, the chat, nothing else
peer.js                    mounts the network in the page
styles.css                 the stylesheet
_headers                   CORS for this site's own public files
runtime/                   the reference browser runtime, the same copy as ../runtime
```

## Run the pair

Two ports, because two ports are two origins:

```shell
cd attest       && node serve_headers.mjs . --port 8093
cd attest/peer  && node ../serve_headers.mjs . --port 8094
```

Open <http://localhost:8094/> and ask:

> What does the Attest desk make of the case on its page?

## What you should see

1. **A consent card**, before anything is fetched: the partner network's name
   (`attest_desk`), its origin (`localhost:8093`), the text of the request and an estimate.
   Allow, Always allow, Decline. Nothing is contacted until you choose.
2. **The partner's files fetched.** The peer's page reads `agent-manifest.json` and
   `attest_desk.network.json` from port 8093. This is the CORS in the desk's `_headers` doing
   its job: without it, this step fails with a network error and no card ever completes.
3. **The desk's network running here**, in this browser, on this site's router. The agents
   panel shows `attest_desk` as a partner network.
4. **The desk's actions called on the desk's origin.** The desk's agents ask for
   `read_case`, `get_case_state`, `audit_sources`, `compare_threshold` and
   `run_verification`; the runtime loads `http://localhost:8093/bridge/action-bridge.html`
   in a hidden frame and runs them there. The answer comes back with
   `"source": {"origin": "localhost:8093", "network": "attest_desk"}` on it.
5. **No write.** `publish_verdict` is not in the bridge's list, so the peer's copy of the desk
   never gets that tool. The peer cannot publish a receipt or add a ledger entry.

With no provider key both sites run on the reference runtime's scripted model, so the chat
answer is the mock's echo of the tool results, not prose. Add a key in AI model settings on
the peer's page to read the answer as a sentence.

## Prove it with the request log

`serve_headers.mjs` writes one JSON line per request with `--log`. Run the pair with logs and
the crossing is visible in them:

```shell
cd attest      && node serve_headers.mjs . --port 8093 --log /tmp/attest.log
cd attest/peer && node ../serve_headers.mjs . --port 8094 --log /tmp/peer.log
```

After one question you should see, in `/tmp/attest.log`, requests with
`"origin": "http://localhost:8094"` for:

```
/agent-manifest.json
/attest_desk.network.json
/bridge/action-bridge.html
/bridge/agent-manifest.json
/bridge/peer-actions.js
```

Those five are the whole composition: the peer read this site's manifest and network, then
loaded this site's bridge and the module that says which actions it shares. The action calls
themselves arrive over a message port inside the bridge frame, so they do not appear as
requests; what they returned is in the peer's chat.

## What is spec, and what is an extension

- **Loading the peer network by URL** is §3.2 of the MVP profile: the caller resolves the
  last path segment as the peer's network name, fetches the manifest and the network file,
  and runs the network locally. The peer manifest's `allowed_peers` names this site's origin,
  and the runtime refuses any origin that is not listed.
- **The consent card** is §3.2.4: the origin and the nature of the request, before contact.
- **Calling the peer's site actions across origins** is an extension. §2.1 and §3.2 do not
  require it, and the reference runtime implements it as an optional bridge: a site declares
  `callerOrigins` and `availability: "bridge"` on the actions it shares, and a caller gets
  exactly those. A runtime without the bridge still loads and runs the peer network; its
  agents simply have no actions to call, which is a weaker but conforming result.
- **A write is never shared here.** If the desk wanted to let a partner publish, the bridge
  would open the desk's own window for the confirmation, because the runtime refuses to run
  a non-read action in a hidden frame. That path is deliberately not enabled.

## Known rough edges

- The peer's page logs "No website actions connected" in its action panel: it publishes no
  actions of its own, only the partner call. That is accurate, and it is why the panel says
  it.
- Both sites are served over http on loopback, which §3.2 allows for local development. A
  deployed pair uses https and the deployed origins in `allowed_peers` and in
  `../bridge/peer-actions.js`.
