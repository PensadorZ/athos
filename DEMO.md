# Two-minute demo

Record the browser at 1440 x 900. Have the page open at <https://pensadorz.github.io/athos/>
before you start, on the first worked example. Speak plainly and keep to the beats; the judges do not
watch past two minutes.

## 0:00 - what it is (15 s)

> "Agents can find each other now. They still cannot tell whether an answer is backed. This
> is Athos: a trust verifier for the agentic web. It takes a claim and the sources behind it
> and returns one of four labels, with the arithmetic."

Point at the four labels in the legend: SUPPORTED, ON RECORD, REFUTED, INSUFFICIENT_DATA.

## 0:15 - the case (20 s)

Scroll to **The case**.

> "Here is a claim and the two sources that supposedly back it: a county paper and a wire
> service. Two citations. Press Verify."

Press **Verify this claim**. The verdict appears: `INSUFFICIENT_DATA`, `kappa-dagger 0.78`
against `kappa-star 0.85`.

> "Two sources, one family. The wire copy came from the same press release, so the desk
> counts it once. Below the threshold the risk demands, the answer is a refusal, not a
> guess."

## 0:35 - the sentence that carries the idea (15 s)

Point at the two `A` badges in the Family column.

> "Independence is a structural property, not a count. Two sources from one origin are one
> source, because they are one origin wearing two mastheads."

## 0:50 - the third source (20 s)

Click **A third source with its own root**, then **Verify this claim**.

> "Same claim, one more source, but this one has its own root: the engineers' society sent
> someone. Two independent families now reach 0.96, and the label is SUPPORTED."

## 1:10 - the other two labels (20 s)

Click **A record that contradicts**, then **Verify this claim**. Then **A claim the desk already
audited**, then **Verify this claim**.

> "A primary record contradicts the first premise at 0.90, so the claim is REFUTED. And this
> claim was audited before: the desk answers ON RECORD and cites the audit instead of redoing it."

## 1:30 - the agents (20 s)

Scroll to **The four agents** and press **Run the four steps**.

> "Four agents, one step each: a reader, a source auditor, a threshold analyst, a reporter.
> Each one calls one action on this page. Same code the network runs in the chat, no model in
> the loop, so the label cannot drift from the evidence. Method 2, right below, is the cycle
> underneath: four labels, one gate, one threshold."

## 1:50 - the agentic part (20 s)

Scroll to **Ask the desk**.

> "The same network runs here in the browser, on the visitor's own provider and key, and the
> site publishes it as a manifest and a JSON network that any other agent site can load."

Ask it to publish the verdict. The site's own dialog opens before anything is written: the
claim, the label, the numbers, the destination and the exact call.

> "Verify only calculates: it writes nothing, so it asks nothing. Publishing writes a
> receipt, so it asks first, and shows what it is about to write."

## 2:10 - composition, if you have the two minutes (optional)

Start the second site (`cd peer && node ../serve_headers.mjs . --port 8094`), open
<http://localhost:8094/>, or open <https://pensadorz.github.io/athos/peer/> on the published pair,
and ask the witness desk what the Athos desk makes of its case.

> "This is a second site on a second origin. Its network names ours by URL. It asks me before
> it contacts anything, then fetches our published network, runs it here, and calls our read
> actions back on our origin. It never gets the write."

The consent card names the partner, its origin, the request and the cost estimate.

## Beats to hit if you cut something

1. The refusal: INSUFFICIENT_DATA is the product, not a failure.
2. The sentence: independence is structural, not a count.
3. The network: four agents, four actions, one apparatus.
4. The split: verify calculates, publish writes, and the write asks first.

## Do not say

- Do not call the worked examples real. They are synthetic, and the page says so.
- Do not claim the chat is answering on a real model unless you added a key.
- Do not claim the desk can take a new claim in chat. New claims go in the case editor.
- Do not say the peer site publishes anything. It calls the desk's reads; the write is not
  shared with it.
