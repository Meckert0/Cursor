import { describe, expect, it } from "vitest";
import type { RevisionDto } from "./api";
import { buildSnapshotFromCanvas } from "./cable-canvas-utils";
import { buildWireLengthCalculator, verifyWireLength } from "./wirelist-length";
import {
  parseImportedWirelistRows,
  snapshotToWirelistRows,
  wirelistRowsToSnapshot,
  wirelistRowsToTemplateRecords
} from "./wirelist-utils";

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
        slots: [
          { slotId: "A", reference: "J1A", pins: [], partNumber: "M" },
          { slotId: "B", reference: "J1B", pins: [] }
        ] },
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
    expect(saved.paths[4]).toMatchObject({ fromConnectorId: "a", toConnectorId: "b" });
    expect(buildWireLengthCalculator(saved, [frame])(saved.paths[4]).inches).toBe(22.3);
    expect(saved.paths[4].length).toBeUndefined();
  });

  it("round-trips entered and blank spreadsheet lengths without substituting the canvas length", () => {
    const snapshot = harness();
    const records = wirelistRowsToTemplateRecords(snapshotToWirelistRows(snapshot));
    const rows = parseImportedWirelistRows({ records, existingRows: [], wireCatalog: [] });
    const saved = wirelistRowsToSnapshot(snapshot, rows);
    const exported = wirelistRowsToTemplateRecords(snapshotToWirelistRows(saved));
    expect(exported.map(record => record["Length (in)"])).toEqual(["1", ""]);
  });

  it("preserves patchcord placeholders when reloading and exporting without assigning numeric lengths", () => {
    const snapshot = harness();
    const rows = snapshotToWirelistRows(snapshot);
    rows[0].wirePartNumber = "7-101022202-018";
    for (const value of ["-", "N/A", "18 in", ""]) {
      rows[0].length = value;
      const saved = wirelistRowsToSnapshot(snapshot, rows);
      const reloaded = snapshotToWirelistRows(saved);
      expect(saved.paths[3].length).toBeUndefined();
      expect(reloaded[0].length).toBe(value);
      expect(wirelistRowsToTemplateRecords(reloaded)[0]["Length (in)"]).toBe(value);
    }
  });

  it("keeps entered, previously calculated and blank lengths through rerouting and disconnection", () => {
    const snapshot = harness();
    snapshot.paths.push({ ...run, id: "previous", length: 22.3, lengthFromCanvas: true });
    for (const paths of [[{ ...snapshot.paths[2], length: 25 }], []]) {
      const edited = buildSnapshotFromCanvas(snapshot, {
        connectors: snapshot.connectors, junctions: [], paths, positions: {}
      });
      const rows = snapshotToWirelistRows(edited);
      const calculate = buildWireLengthCalculator(edited, [frame]);
      expect(calculate(rows[2]).inches).toBe(paths.length ? 35 : undefined);
      expect(rows.map(row => row.length)).toEqual(["1", "", "22.3"]);
      const saved = wirelistRowsToSnapshot(edited, rows);
      expect(snapshotToWirelistRows(saved).map(row => row.length)).toEqual(["1", "", "22.3"]);
    }
  });
});
