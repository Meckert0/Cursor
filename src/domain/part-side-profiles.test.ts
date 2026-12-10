import assert from "node:assert/strict";
import test from "node:test";
import {
  containedProfileRect,
  housingSideHeightInches,
  I1_FRAME_SIDE_HEIGHT_IN,
  placeStrainRelief,
  STRAIN_RELIEF_PROFILES
} from "./part-side-profiles.js";

test("i1 strain-relief plates use the housing height and their own drawing depth", () => {
  const plate = STRAIN_RELIEF_PROFILES["310113531"];
  assert.equal(plate.heightIn, 1.62);
  assert.equal(plate.depthIn, 0.52);
  assert.equal(housingSideHeightInches({ category: "frame", family: "i1 EMI" }), I1_FRAME_SIDE_HEIGHT_IN);
  assert.equal(housingSideHeightInches({ category: "frame", family: "iCon" }), undefined);
  assert.equal(housingSideHeightInches({ category: "module", family: "i1" }), undefined);
  const artwork = containedProfileRect(78.732, 78.732, 150, 503);
  const placed = placeStrainRelief(plate, I1_FRAME_SIDE_HEIGHT_IN, artwork, artwork.x + artwork.width * 0.93);
  assert.ok(placed);
  assert.ok(Math.abs(placed.height - 78.732 * 1.62 / 3.06) < 0.001);
  assert.ok(Math.abs(placed.width - 78.732 * 0.52 / 3.06) < 0.001);
  assert.ok(placed.height < artwork.height);
  assert.ok(placed.left + placed.width < 78.732);
  assert.equal(STRAIN_RELIEF_PROFILES["510109296"], undefined);
});
