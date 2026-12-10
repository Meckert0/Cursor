import assert from "node:assert/strict";
import test from "node:test";
import {
  containedProfileRect,
  housingSideHeightInches,
  I1_FRAME_SIDE_HEIGHT_IN,
  I2_FRAME_SIDE_HEIGHT_IN,
  ICON_FRAME_SIDE_HEIGHT_IN,
  placeStrainRelief,
  STRAIN_RELIEF_PROFILES
} from "./part-side-profiles.js";

test("receiver strain-relief plates use the housing height and their broad-side drawing depth", () => {
  const plate = STRAIN_RELIEF_PROFILES["310113531"];
  assert.equal(plate.heightIn, 2.44);
  assert.equal(plate.depthIn, 1.62);
  assert.equal(housingSideHeightInches({ category: "frame", family: "i1 EMI" }), I1_FRAME_SIDE_HEIGHT_IN);
  assert.equal(housingSideHeightInches({ category: "frame", family: "i2" }), I2_FRAME_SIDE_HEIGHT_IN);
  assert.equal(housingSideHeightInches({ category: "frame", family: "iCon" }), ICON_FRAME_SIDE_HEIGHT_IN);
  assert.equal(housingSideHeightInches({ category: "module", family: "i1" }), undefined);
  const artwork = containedProfileRect(78.732, 78.732, 150, 503);
  const placed = placeStrainRelief(plate, I1_FRAME_SIDE_HEIGHT_IN, artwork, artwork.x + artwork.width * 0.93);
  assert.ok(placed);
  assert.ok(Math.abs(placed.height - 78.732 * 2.44 / 3.06) < 0.001);
  assert.ok(Math.abs(placed.width - 78.732 * 1.62 / 3.06) < 0.001);
  assert.ok(placed.height < artwork.height);
  assert.ok(placed.left + placed.width > 78.732);
  const iconPlate = STRAIN_RELIEF_PROFILES["310113456"];
  const iconArtwork = containedProfileRect(120, 120, 88, 497);
  const iconPlaced = placeStrainRelief(iconPlate, ICON_FRAME_SIDE_HEIGHT_IN, iconArtwork, iconArtwork.x + iconArtwork.width * 0.85);
  assert.ok(iconPlaced);
  assert.ok(Math.abs(iconPlaced.height - 120 * 4.95 / 5.63) < 0.001);
  assert.ok(Math.abs(iconPlaced.width - 120 * 2.19 / 5.63) < 0.001);
  assert.equal(STRAIN_RELIEF_PROFILES["510109296"], undefined);
});
