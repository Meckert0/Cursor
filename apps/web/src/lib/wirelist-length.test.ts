import { describe, expect, it } from "vitest";
import type { RevisionDto } from "./api";
import { buildWireLengthCalculator, refreshCanvasWireLengths, verifyWireLength } from "./wirelist-length";
import { snapshotToWirelistRows, wirelistRowsToSnapshot } from "./wirelist-utils";

const run = {
  id: "run", pathType: "wire", wirelistManaged: true,
  fromConnectorId: "a", toConnectorId: "b", fromLocation: "J1A - 1", toLocation: "J2 - 2"
};
const frame = { category: "frame" as const, id: "frame", partNumber: "F", family: "iCon XL", side: "ITA" };
const other = { ...frame, id: "other", partNumber: "B", family: "i1", side: "RCV" };
const modulePart = { ...frame, id: "module", partNumber: "M", family: "i1", category: "module" as const };

function harness(): RevisionDto["snapshot"] {
  return {
    connectors: [
      { id: "a", reference: "J1", libraryComponentId: "frame", pins: [],
        slots: [{ slotId: "A", reference: "J1A", pins: [], partNumber: "M" }] },
      { id: "b", reference: "J2", partNumber: "b", pins: [] }
    ],
    junctions: [{ id: "splice", location: { x: 0, y: 0 } }],
    paths: [
      { id: "one", pathType: "cable", fromConnectorId: "a", toConnectorId: "splice", length: 5.1 },
      { id: "two", pathType: "cable", fromConnectorId: "b", toConnectorId: "splice", length: 7.2 },
      { id: "long", pathType: "cable", fromConnectorId: "a", toConnectorId: "b", length: 20 },
      { ...run, id: "manual", length: 1 },
      run
    ],
    bundles: [], annotations: [], pinMappings: []
  };
}

describe("canvas wire lengths in inches", () => {
  it.each([
    ["i1", 6], ["i1 EMI", 6], ["i1 XL", 6], ["i2", 7], ["i2MX", 10], ["i2 MX", 10],
    ["iCon", 10], ["iCon Reverse", 10], ["G series", 12], ["G12", 12], ["other", 0]
  ] as const)("uses the shortest measured route and a single %s ITA frame allowance", (family, extra) => {
    const calculate = buildWireLengthCalculator(harness(), [{ ...frame, family }, modulePart, other]);
    expect(calculate(run).inches).toBeCloseTo(12.3 + extra);
  });

  it("counts both ITA frames, and no extra length for a junction", () => {
    const calculate = buildWireLengthCalculator(harness(), [frame, { ...other, side: "", partType: "ITA" }]);
    expect(calculate(run)).toEqual({ inches: 28.3, message: "Expected 28.3 in (12.3 in on the canvas + 10 in for J1 iCon XL ITA + 6 in for J2 i1 ITA)." });
    expect(calculate({ ...run, fromLocation: "splice" }).inches).toBe(13.2);
  });

  it("adds nothing for a receiver frame with an ITA module or a standalone ITA module", () => {
    const snapshot = harness();
    snapshot.connectors[1].partNumber = "M";
    for (const family of ["i1", "iCon/i1"]) {
      const calculate = buildWireLengthCalculator(snapshot, [{ ...frame, side: "RECEIVER" }, { ...modulePart, family }]);
      expect(calculate(run).inches).toBe(12.3);
    }
  });

  it("does not use missing sections or wire runs as a zero-length route", () => {
    const snapshot = harness();
    snapshot.paths[0].length = undefined;
    snapshot.paths[2].length = 0;
    const calculate = buildWireLengthCalculator(snapshot, [frame]);
    expect(verifyWireLength("10", calculate(run))).toMatchObject({ state: "partial", message: expect.stringMatching(/measured cable route/) });
    expect(calculate({ ...run, toLocation: "gone - 1" }).inches).toBeUndefined();
  });

  it("keeps legacy ID-only endpoints across edits but never uses old IDs for a cleared location", () => {
    const snapshot = harness();
    const calculate = buildWireLengthCalculator(snapshot, [frame]);
    expect(calculate({ ...run, fromLocation: "" }).inches).toBeUndefined();
    snapshot.paths[4] = { ...run, fromLocation: undefined, toLocation: undefined };
    const saved = wirelistRowsToSnapshot(snapshot, snapshotToWirelistRows(snapshot));
    const next = refreshCanvasWireLengths(saved, [frame]);
    expect(next.paths[4]).toMatchObject({ length: 22.3, fromConnectorId: "a", toConnectorId: "b" });
  });

  it("refreshes only calculated lengths on a canvas save, including after a wirelist round trip", () => {
    const catalog = [frame, other];
    const saved = refreshCanvasWireLengths(harness(), catalog);
    expect(saved.paths[4]).toMatchObject({ length: 22.3, lengthFromCanvas: true });
    const next = wirelistRowsToSnapshot(saved, snapshotToWirelistRows(saved), catalog);
    next.paths[0].length = 6;
    const changed = refreshCanvasWireLengths(next, catalog);
    expect(changed.paths[4].length).toBe(23.2);
    expect(changed.paths[3].length).toBe(1);
    expect(changed.paths[0].length).toBe(6);
    changed.paths = changed.paths.slice(3);
    const disconnected = refreshCanvasWireLengths(changed, catalog);
    expect(disconnected.paths[1].length).toBeUndefined();
    expect(disconnected.paths[0].length).toBe(1);
  });
});
