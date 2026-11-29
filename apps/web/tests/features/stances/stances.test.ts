/** Where papers stand on a question: counted with what they are counts of, broken down, never one verdict. */
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Evidence, StanceCostEstimate, StanceFilter, StancePlaced, StanceResult, StanceRow } from "@rp/contracts";
import {
	abstractOnlyLine,
	breakdown,
	costLine,
	countsLine,
	coverageLine,
	rowsOf,
	skippedLine,
	stanceColouring,
	starter,
	tally,
} from "@/lib/features/stances/stances";
import { canvasColouring } from "@/lib/graph/graph-colouring";
import { batchCost } from "../../costs";

const evidence: Evidence = {
	paper: "p",
	quote: "pre-training on synthetic data improves downstream accuracy",
	established: { kind: "abstract", field: "abstract", start: 0, end: 59, matched: { kind: "exact" } },
};

function row(paper: string, placed: StancePlaced, tier: StanceRow["tier"] = null, year: number | null = 2025): StanceRow {
	return { paper, title: `title of ${paper}`, tier, year, read: "abstract", placed, in_sample: false };
}

const rows: StanceRow[] = [
	row("a", { group: "supports", evidence: [evidence] }, "oral", 2024),
	row("b", { group: "supports", evidence: [evidence] }, "poster", 2025),
	row("c", { group: "mixed", condition: "with enough data", evidence: [evidence] }, "poster", 2025),
	row("d", { group: "contradicts", evidence: [evidence] }, null, null),
	row("e", { group: "not_addressed" }, "poster", 2024),
	row("f", { group: "not_verified", quotes_not_found: 2 }, "oral", 2024),
];

test("the counts name what they count, and papers not verified are counted apart", () => {
	const counts = tally(rows);
	assert.equal(counts.supports, 2);
	assert.equal(
		countsLine(counts),
		"2 papers support, 1 paper is mixed, 1 paper contradicts, 1 paper does not address it; 1 paper not verified",
	);
	const none = tally([]);
	assert.equal(countsLine(none), "0 papers support, 0 papers are mixed, 0 papers contradict, 0 papers do not address it");
});

test("the placements are broken down by acceptance tier, orals first, and by year, oldest first", () => {
	const tiers = breakdown(rows, "tier");
	assert.deepEqual(
		tiers.map((line) => [line.label, line.papers]),
		[
			["Orals", 2],
			["Posters", 3],
			["Not from a conference", 1],
		],
	);
	assert.equal(tiers[0].counts.not_verified, 1, "a paper not verified stays apart in its tier too");
	assert.deepEqual(
		breakdown(rows, "year").map((line) => line.label),
		["2024", "2025", "Year not known"],
	);
});

test("a tier the interface does not know keeps its own row, so the tiers add up to the total", () => {
	const more: StanceRow[] = [
		...rows,
		row("w", { group: "supports", evidence: [evidence] }, "workshop" as StanceRow["tier"]),
		row("x", { group: "supports", evidence: [evidence] }, "workshop" as StanceRow["tier"]),
	];
	const tiers = breakdown(more, "tier");
	assert.deepEqual(
		tiers.map((line) => [line.label, line.papers]),
		[
			["Orals", 2],
			["Posters", 3],
			["Workshop", 2],
			["Not from a conference", 1],
		],
	);
	assert.equal(
		tiers.reduce((sum, line) => sum + line.papers, 0),
		more.length,
	);
});

test("what the pre-filter skipped is said with its denominator and its words", () => {
	const filter: StanceFilter = { papers: 739, related: 327, unrelated: 412, include_unrelated: false, terms: ["synthetic", "pre"] };
	assert.equal(
		skippedLine(filter),
		"412 of 739 papers skipped: nothing in their title or abstract shares a word with the question (synthetic, pre).",
	);
	assert.match(skippedLine({ ...filter, include_unrelated: true }) ?? "", /included as you asked/);
	assert.equal(skippedLine({ ...filter, unrelated: 0 }), null);
});

test("coverage says how many papers are still to ask", () => {
	const filter: StanceFilter = { papers: 50, related: 45, unrelated: 5, include_unrelated: false, terms: [] };
	const result: StanceResult = {
		id: "x",
		question: "q?",
		asked_at: "",
		provider: "anthropic",
		model: "m",
		filter,
		to_ask: 45,
		answered: 10,
		sample: 10,
		rows: [],
	};
	assert.equal(coverageLine(result), "Answers for 10 of 45 papers to ask: 35 papers not asked yet.");
	assert.equal(coverageLine({ ...result, answered: 45 }), "Answers for 45 of 45 papers to ask.");
});

test("a cost is shown with its currency and as an estimate, or as nothing to pay", () => {
	const estimate: StanceCostEstimate = batchCost(0.42, 1.1, 10);
	const usd = { code: "USD", rate: 1, date: null };
	assert.equal(costLine(estimate, usd, "en-US"), "about USD 0.4200, at most USD 1.10 (an estimate)");
	assert.equal(costLine({ ...estimate, to_ask: 0 }, usd, "en-US"), "nothing to pay: every answer is kept");
	assert.equal(costLine({ ...estimate, usd: null, most_usd: null }, usd, "en-US"), "at most 28k tokens (an estimate)");
});

test("each group's papers are found on the graph by id, in the group's hue", () => {
	const nodes = ["x", "a", "c", "f"];
	const colouring = stanceColouring("Does it help?", rows);
	const drawn = canvasColouring(colouring, new Map(nodes.map((id, index) => [id, index])), nodes.length);
	const at = (id: string) => colouring.groups[drawn.of[nodes.indexOf(id)]]?.name;
	assert.equal(at("a"), "Supports");
	assert.equal(at("c"), "Mixed or conditional");
	assert.equal(at("f"), "Not verified");
	assert.equal(drawn.of[0], -1, "a paper of the run with no stance is in no group");
	const contradicts = drawn.legend.find((entry) => entry.name === "Contradicts");
	assert.deepEqual(contradicts && [contradicts.shown, contradicts.hue], [0, 0], "a paper not in the run is not drawn, and counted apart");
	assert.equal(drawn.legend.find((entry) => entry.name === "Not verified")?.hue, null, "grey: not counted for or against");
	assert.equal(starter("synthetic data"), "Does synthetic data help?");
});

test("the papers read from their abstract alone are counted as a weaker reading, and none is said as nothing", () => {
	assert.equal(abstractOnlyLine(rows), '6 papers read from the abstract only (no PDF kept): a weaker reading, marked "abstract".');
	const one = [{ ...rows[0] }, { ...rows[1], read: "pdf" as const }];
	assert.equal(abstractOnlyLine(one), '1 paper read from the abstract only (no PDF kept): a weaker reading, marked "abstract".');
	assert.equal(abstractOnlyLine(rows.map((each) => ({ ...each, read: "pdf" as const }))), null);
	assert.equal(abstractOnlyLine([]), null);
});

test("a group's rows are the papers placed in it, in their order", () => {
	assert.deepEqual(
		rowsOf(rows, "supports").map((each) => each.paper),
		["a", "b"],
	);
	assert.deepEqual(
		rowsOf(rows, "not_verified").map((each) => each.paper),
		["f"],
	);
	assert.deepEqual(rowsOf(rows.slice(0, 2), "contradicts"), []);
});
