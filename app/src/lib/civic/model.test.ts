import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanSummary, dedupeActions, partyName, sponsorLabel, stripHtml, summaryText } from "./model.ts";

test("sponsor reads as title, name, and party-state", () => {
  assert.equal(
    sponsorLabel({ id: "B001260", scope: "federal", title: "Rep.", name: "Vern Buchanan", party: "R", state: "FL" }),
    "Rep. Vern Buchanan (R-FL)",
  );
  assert.equal(
    sponsorLabel({ id: null, scope: "state", title: null, name: "Jane Doe", party: null, state: null }),
    "Jane Doe",
  );
});

test("summary drops a leading copy of the title", () => {
  const title = "Protecting our Communities from Sexual Predators Act";
  assert.equal(cleanSummary(`${title} This bill requires the DOJ to act.`, [title]), "This bill requires the DOJ to act.");
  assert.equal(cleanSummary("Protecting our kids matters.", ["Protect"]), "Protecting our kids matters.");
  assert.equal(cleanSummary("This bill does X.", [title]), "This bill does X.");
});

test("html summaries lose stray spaces inside parentheses and decode entities", () => {
  assert.equal(stripHtml("<p>non-U.S. nationals (<em>aliens</em> under law) &amp; others .</p>"), "non-U.S. nationals (aliens under law) & others.");
});

test("actions with the same date and text appear once", () => {
  const actions = dedupeActions([
    { date: "2025-01-02", text: "Introduced in House" },
    { date: "2025-01-02", text: "Introduced in House" },
    { date: "2025-01-03", text: "Introduced in House" },
  ]);
  assert.deepEqual(actions.map((action) => action.date), ["2025-01-02", "2025-01-03"]);
});

test("party pill uses the full party word", () => {
  assert.equal(partyName("R", "R"), "Republican");
  assert.equal(partyName("D", "Democratic"), "Democrat");
  assert.equal(partyName("O", "Green "), "Green");
});

test("summary drops a bold short-title paragraph even when it differs from the bill title", () => {
  const html = "<p><strong>One Big Beautiful Bill Act</strong></p><p>This bill reduces taxes.</p>";
  assert.equal(summaryText(html, ["An act to provide for reconciliation"]), "This bill reduces taxes.");
  assert.equal(summaryText("<p><strong>Note.</strong></p><p>Body.</p>", []), "Note. Body.");
});
