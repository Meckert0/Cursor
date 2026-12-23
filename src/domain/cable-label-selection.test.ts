import assert from "node:assert/strict";
import test from "node:test";
import {
  applyCableLabelTextEdit,
  clampLabelTextToCandidates,
  selectCableLabelForBundle,
  textFitsLabel,
  wrapLabelText
} from "./cable-label-selection.js";
import { buildCableLabelCatalog } from "./label-catalog.js";

const LABELS = buildCableLabelCatalog().map((item) => ({
  id: item.id!,
  category: item.category,
  family: item.family,
  partNumber: item.partNumber,
  description: item.description,
  isActive: item.isActive,
  attributes: item.attributes as Record<string, unknown>
}));

test("wrapLabelText respects explicit newlines and auto-wraps long paragraphs", () => {
  assert.deepEqual(wrapLabelText("", 6), []);
  assert.deepEqual(wrapLabelText("CBL-1", 6), ["CBL-1"]);
  assert.deepEqual(wrapLabelText("HELLO ", 6), ["HELLO "]);
  assert.deepEqual(wrapLabelText("HELLO W", 6), ["HELLO", "W"]);
  assert.deepEqual(wrapLabelText("ABCDEF ", 6), ["ABCDEF", " "]);
  assert.deepEqual(wrapLabelText("1234567", 6), ["123456", "7"]);
  assert.deepEqual(wrapLabelText("A\nB\n", 6), ["A", "B", ""]);
  assert.equal(textFitsLabel("123456", 1, 6), true);
  assert.equal(textFitsLabel("1234567", 1, 6), false);
});

test("selectCableLabelForBundle starts with smallest text capacity and upgrades across sizes for 0.10 in bundle", () => {
  // At 0.10 in: 424120 (1x6=6), 271904 (2x14=28), 271903 (3x14=42), 271859 (3x20=60), 271862 (9x27=243)
  const empty = selectCableLabelForBundle({ bundleDiameterIn: 0.1, text: "", labels: LABELS });
  assert.deepEqual(
    empty.candidates.map((c) => c.partNumber),
    ["424120", "271904", "271903", "271859", "271862"]
  );
  assert.equal(empty.selected?.partNumber, "424120");
  assert.equal(empty.largest?.partNumber, "271862");

  // 6 chars still fits 424120
  assert.equal(
    selectCableLabelForBundle({ bundleDiameterIn: 0.1, text: "J1-J2A", labels: LABELS }).selected?.partNumber,
    "424120"
  );

  // 424122 is too large for this bundle, so the next fitting label is 271904.
  assert.equal(
    selectCableLabelForBundle({ bundleDiameterIn: 0.1, text: "J1-J2AB", labels: LABELS }).selected?.partNumber,
    "271904"
  );

  // 28 continuous chars still fit 271904 (2x14=28)
  assert.equal(
    selectCableLabelForBundle({ bundleDiameterIn: 0.1, text: "A".repeat(28), labels: LABELS }).selected?.partNumber,
    "271904"
  );

  // 29 continuous chars upgrades to 271903 (3x14=42)
  assert.equal(
    selectCableLabelForBundle({ bundleDiameterIn: 0.1, text: "A".repeat(29), labels: LABELS }).selected?.partNumber,
    "271903"
  );

  // 43 continuous chars upgrades to 271859 (3x20=60)
  assert.equal(
    selectCableLabelForBundle({ bundleDiameterIn: 0.1, text: "A".repeat(43), labels: LABELS }).selected?.partNumber,
    "271859"
  );

  // 61 continuous chars (or 4 explicit lines) upgrades to 271862 (9x27=243)
  assert.equal(
    selectCableLabelForBundle({ bundleDiameterIn: 0.1, text: "A".repeat(61), labels: LABELS }).selected?.partNumber,
    "271862"
  );
  assert.equal(
    selectCableLabelForBundle({ bundleDiameterIn: 0.1, text: "L1\nL2\nL3\nL4", labels: LABELS }).selected?.partNumber,
    "271862"
  );

  // Shortening text downgrades cleanly back to 424120
  assert.equal(
    selectCableLabelForBundle({ bundleDiameterIn: 0.1, text: "SHORT", labels: LABELS }).selected?.partNumber,
    "424120"
  );
});

test("Wraptor selection uses the inclusive diameter limits and leaves the gap unmatched", () => {
  for (const [bundleDiameterIn, expected] of [
    [0.034, null], [0.035, "424120"], [0.141, "424120"], [0.1415, null],
    [0.142, "424122"], [0.5, "424122"], [0.501, null]
  ] as const) {
    const selection = selectCableLabelForBundle({ bundleDiameterIn, text: "J1", labelStyle: "Wraptor", labels: LABELS });
    assert.equal(selection.selected?.partNumber ?? null, expected, String(bundleDiameterIn));
  }
  const longText = selectCableLabelForBundle({
    bundleDiameterIn: 0.1, text: "1234567", labelStyle: "Wraptor", labels: LABELS
  });
  assert.equal(longText.selected?.partNumber, "424120");
  assert.equal(longText.overflow, true);
});

test("selectCableLabelForBundle respects optional labelStyle filter and large bundle Zip tie range", () => {
  const shrinkOnly = selectCableLabelForBundle({
    bundleDiameterIn: 0.1,
    text: "HELLO WORLD",
    labelStyle: "Shrink",
    labels: LABELS
  });
  assert.deepEqual(
    shrinkOnly.candidates.map((c) => c.partNumber),
    ["271904", "271903"]
  );
  assert.equal(shrinkOnly.selected?.partNumber, "271904");

  // 2.0 in bundle matches only Zip tie 269016 (1-3.5 in, 3x27)
  const zipTie = selectCableLabelForBundle({
    bundleDiameterIn: 2.0,
    text: "MAIN TRUNK",
    labels: LABELS
  });
  assert.deepEqual(
    zipTie.candidates.map((c) => c.partNumber),
    ["269016"]
  );
  assert.equal(zipTie.selected?.partNumber, "269016");

  // 1.1 in bundle matches Zip tie 269016 (81 chars) first, then upgrades to Wrap 271862 (243 chars)
  assert.equal(
    selectCableLabelForBundle({ bundleDiameterIn: 1.1, text: "SHORT", labels: LABELS }).selected?.partNumber,
    "269016"
  );
  assert.equal(
    selectCableLabelForBundle({ bundleDiameterIn: 1.1, text: "A".repeat(90), labels: LABELS }).selected?.partNumber,
    "271862"
  );

  // Out of range (> 3.5 in) or null diameter returns no selection
  assert.equal(selectCableLabelForBundle({ bundleDiameterIn: 4.0, text: "A", labels: LABELS }).selected, null);
  assert.equal(selectCableLabelForBundle({ bundleDiameterIn: null, text: "A", labels: LABELS }).selected, null);
});

test("clamping enforces largest fitting label limits on typing and pasting", () => {
  const { candidates } = selectCableLabelForBundle({ bundleDiameterIn: 2.0, text: "", labels: LABELS });
  // Only 269016 (3x27 = 81 chars max)
  const clamped = clampLabelTextToCandidates("X".repeat(120), candidates);
  assert.equal(clamped.length, 81);
  assert.equal(wrapLabelText(clamped, 27).length, 3);

  // Explicit lines capped at 3 lines
  const threeLines = "L1\nL2\nL3";
  assert.equal(applyCableLabelTextEdit(threeLines, "L1\nL2\nL3\n", candidates), threeLines);

  // Single-char insertion in the middle when already full keeps previous text instead of chopping tail
  const full = "A".repeat(81);
  assert.equal(applyCableLabelTextEdit(full, `Z${full}`, candidates), full);

  // If text already overflows (e.g. after switching style filter), shortening is permitted while growing is blocked
  const over = "A".repeat(100);
  assert.equal(applyCableLabelTextEdit(over, "A".repeat(99), candidates), "A".repeat(99));
  assert.equal(applyCableLabelTextEdit(over, "A".repeat(101), candidates), over);
});
