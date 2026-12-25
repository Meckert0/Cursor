import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { LibraryComponentDto, RevisionDto } from "./api";
import {
  buildConnectorPairTotals,
  buildConnectorPins,
  buildConnectorPinsFromComponent,
  buildDefaultPositions,
  buildSnapshotFromCanvas,
  buildUniqueWireSections,
  buildCableBraidCrosses,
  buildCableSleeveOutline,
  bundleDiameterInches,
  cableLabelCanvasAngle,
  cableLabelCanvasPosition,
  cableLabelTextScale,
  formatBundleDiameterLabel,
  formatCableSectionCanvasLabel,
  formatConnectorPinsLabel,
  formatEndpointTotalLabel,
  normalizePathEndpointSelection,
  normalizeSelectedPathId,
  normalizeUnassignedConnectors,
  parsePinCount,
  projectPointOntoSegment,
  readPinCountFromComponent,
  filterAllowedAccessoryOptionsForModule,
  filterAllowedStrainReliefOptionsForFrame,
  rankAccessoryOptionsForModule,
  removeConnectorAndRelatedPaths,
  snapPointToCableSegments
} from "./cable-canvas-utils";
import { buildNextCanvasId, buildNextConnectorReference, buildNextWireName } from "./cable-canvas-ids";
import { buildConnectorPositionLookup, snapshotToWirelistRows, verifyWirelistLocation } from "./wirelist-utils";

function hashCanvasSnapshot(snapshot: RevisionDto["snapshot"]): string {
  return createHash("sha256").update(JSON.stringify(snapshot)).digest("hex");
}

describe("cable-canvas-utils", () => {
  it("parses pin count values", () => {
    expect(parsePinCount("12")).toBe(12);
    expect(parsePinCount(" 4 ")).toBe(4);
    expect(parsePinCount("")).toBeNull();
    expect(parsePinCount("0")).toBeNull();
    expect(parsePinCount("-3")).toBeNull();
    expect(parsePinCount("abc")).toBeNull();
    expect(parsePinCount("3.5")).toBeNull();
  });

  it("builds connector pins from count", () => {
    expect(buildConnectorPins(0)).toEqual([]);
    expect(buildConnectorPins(1)).toEqual([{ id: "1", number: "1" }]);
    expect(buildConnectorPins(3)).toEqual([
      { id: "1", number: "1" },
      { id: "2", number: "2" },
      { id: "3", number: "3" }
    ]);
  });

  it("reads pinCount from module attributes (pinCount or pinIds length)", () => {
    expect(
      readPinCountFromComponent({
        attributes: { pinCount: 15, pinIds: ["1", "2"] }
      } as unknown as LibraryComponentDto)
    ).toBe(15);
    expect(
      readPinCountFromComponent({
        attributes: { pinIds: ["A", "B", "C", "D", "E", "F", "G", "H"] }
      } as unknown as LibraryComponentDto)
    ).toBe(8);
    expect(readPinCountFromComponent({ attributes: {} } as unknown as LibraryComponentDto)).toBeNull();
  });

  it("builds connector pins preferring attributes.pinIds", () => {
    expect(
      buildConnectorPinsFromComponent({
        attributes: { pinIds: ["A", "B", "C"], pinCount: 9 }
      } as unknown as LibraryComponentDto)
    ).toEqual([
      { id: "A", number: "A" },
      { id: "B", number: "B" },
      { id: "C", number: "C" }
    ]);
    expect(
      buildConnectorPinsFromComponent({
        attributes: { pinCount: 2 }
      } as unknown as LibraryComponentDto)
    ).toEqual([
      { id: "1", number: "1" },
      { id: "2", number: "2" }
    ]);
  });

  it("formats connector pin labels", () => {
    expect(formatConnectorPinsLabel({ id: "c1", reference: "J1", pins: [] })).toBe("none");
    expect(
      formatConnectorPinsLabel({
        id: "c1",
        reference: "J1",
        partNumber: "ABC-123",
        pins: []
      })
    ).toBe("none");
    expect(
      formatConnectorPinsLabel({
        id: "c1",
        reference: "J1",
        partNumber: "ABC-123",
        pins: [{ id: "1", number: "1" }]
      })
    ).toBe("1 pin available");
    expect(
      formatConnectorPinsLabel({
        id: "c1",
        reference: "J1",
        partNumber: "ABC-123",
        pins: [
          { id: "1", number: "1" },
          { id: "2", number: "2" }
        ]
      })
    ).toBe("2 pins available");
  });

  it("normalizes unassigned connectors to empty pins", () => {
    const result = normalizeUnassignedConnectors([
      { id: "c1", reference: "J1", pins: [{ id: "1", number: "1" }] },
      {
        id: "c2",
        reference: "J2",
        partNumber: "PART-1",
        pins: [{ id: "1", number: "1" }, { id: "2", number: "2" }]
      }
    ]);
    expect(result[0]?.pins).toEqual([]);
    expect(result[1]?.pins).toHaveLength(2);
  });

  it("normalizes path endpoints when selected ids are missing", () => {
    const result = normalizePathEndpointSelection(
      [
        { id: "c1", reference: "J1", pins: [{ id: "1", number: "1" }] },
        { id: "c2", reference: "J2", pins: [{ id: "1", number: "1" }] }
      ],
      "missing",
      "missing"
    );
    expect(result).toEqual({ fromId: "c1", toId: "c2" });
  });

  it("removes connector, related paths, and stale positions", () => {
    const result = removeConnectorAndRelatedPaths({
      connectorId: "c2",
      connectors: [
        { id: "c1", reference: "J1", pins: [{ id: "1", number: "1" }] },
        { id: "c2", reference: "J2", pins: [{ id: "1", number: "1" }] },
        { id: "c3", reference: "J3", pins: [{ id: "1", number: "1" }] }
      ],
      paths: [
        { id: "p1", fromConnectorId: "c1", toConnectorId: "c2", pathType: "wire" },
        { id: "p2", fromConnectorId: "c1", toConnectorId: "c3", pathType: "wire" }
      ],
      positions: {
        c1: { x: 10, y: 20 },
        c2: { x: 30, y: 40 },
        c3: { x: 50, y: 60 }
      },
      currentFromId: "c2",
      currentToId: "c3",
      currentSelectedConnectorId: "c2",
      currentSelectedPathId: "p1"
    });

    expect(result.connectors.map((connector) => connector.id)).toEqual(["c1", "c3"]);
    expect(result.paths.map((path) => path.id)).toEqual(["p2"]);
    expect(result.positions).toEqual({
      c1: { x: 10, y: 20 },
      c3: { x: 50, y: 60 }
    });
    expect(result.nextFromId).toBe("c1");
    expect(result.nextToId).toBe("c3");
    expect(result.nextSelectedConnectorId).toBe("c1");
    expect(result.nextSelectedPathId).toBe("p2");
  });

  it("keeps wirelist wire runs when their connector is removed", () => {
    const result = removeConnectorAndRelatedPaths({
      connectorId: "c2",
      connectors: [
        { id: "c1", reference: "J1", pins: [{ id: "1", number: "1" }] },
        { id: "c2", reference: "J2", pins: [{ id: "1", number: "1" }] }
      ],
      paths: [
        { id: "p-cable", fromConnectorId: "c1", toConnectorId: "c2", pathType: "cable" },
        {
          id: "p-wire",
          fromConnectorId: "c1",
          toConnectorId: "c2",
          pathType: "wire",
          wirelistManaged: true,
          fromLocation: "J1 - 1",
          toLocation: "J2 - 1"
        }
      ],
      positions: { c1: { x: 10, y: 20 }, c2: { x: 30, y: 40 } },
      currentFromId: "c1",
      currentToId: "c2",
      currentSelectedConnectorId: "c2",
      currentSelectedPathId: "p-cable"
    });

    expect(result.paths.map((path) => path.id)).toEqual(["p-wire"]);
    expect(result.paths[0]).toMatchObject({ fromLocation: "J1 - 1", toLocation: "J2 - 1" });
  });

  it("normalizes selected path id when path disappears", () => {
    const result = normalizeSelectedPathId(
      [
        { id: "p1", fromConnectorId: "c1", toConnectorId: "c2", pathType: "wire" },
        { id: "p2", fromConnectorId: "c1", toConnectorId: "c3", pathType: "wire" }
      ],
      "missing"
    );
    expect(result).toBe("p1");
  });

  it("builds unique wire sections with normalized defaults", () => {
    const sections = buildUniqueWireSections([
      {
        id: "p2",
        fromConnectorId: "c2",
        toConnectorId: "j1",
        pathType: "cable",
        wireName: "cable2",
        sleeving: "expandable_sleeving"
      },
      {
        id: "p1",
        fromConnectorId: "c1",
        toConnectorId: "c2",
        pathType: "cable",
        length: 3.5
      },
      {
        id: "p-wire",
        fromConnectorId: "c1",
        toConnectorId: "c2",
        pathType: "wire",
        wirePartNumber: "PN-22"
      }
    ]);

    expect(sections).toEqual([
      {
        pathId: "p2",
        wireName: "section2",
        fromNodeId: "c2",
        toNodeId: "j1",
        lengthFt: 0,
        sleeving: "expandable_sleeving",
        wireComponentId: undefined
      },
      {
        pathId: "p1",
        wireName: "section3",
        fromNodeId: "c1",
        toNodeId: "c2",
        lengthFt: 3.5,
        sleeving: "none",
        wireComponentId: undefined
      }
    ]);
  });

  it("preserves wirelist wire runs when saving canvas cable sections", () => {
    const baseline = {
      connectors: [
        { id: "c1", reference: "J1", pins: [{ id: "1", number: "1" }] },
        { id: "c2", reference: "J2", pins: [{ id: "1", number: "1" }] }
      ],
      junctions: [],
      paths: [
        {
          id: "p-wire",
          pathType: "wire",
          fromConnectorId: "c1",
          toConnectorId: "c2",
          wirePartNumber: "PN-22"
        }
      ],
      pinMappings: [],
      bundles: [],
      annotations: []
    } as RevisionDto["snapshot"];

    const next = buildSnapshotFromCanvas(baseline, {
      connectors: baseline.connectors,
      junctions: baseline.junctions ?? [],
      paths: [
        {
          id: "p-cable",
          pathType: "cable",
          fromConnectorId: "c1",
          toConnectorId: "c2",
          length: 5
        }
      ],
      positions: {}
    });

    expect(next.paths).toHaveLength(2);
    expect(next.paths.find((path) => path.id === "p-wire")).toMatchObject({
      pathType: "wire",
      wirePartNumber: "PN-22"
    });
    expect(next.paths.find((path) => path.id === "p-cable")).toMatchObject({
      pathType: "cable",
      length: 5
    });
  });

  it("keeps wirelist runs and pin mappings when a connector is deleted on the canvas", () => {
    const baseline = {
      connectors: [
        { id: "c1", reference: "J1", pins: [{ id: "1", number: "1" }] },
        { id: "c2", reference: "J2", pins: [{ id: "1", number: "1" }] }
      ],
      junctions: [],
      paths: [
        {
          id: "p-wire",
          pathType: "wire",
          wirelistManaged: true,
          fromConnectorId: "c1",
          toConnectorId: "c2",
          fromLocation: "J1 - 1",
          toLocation: "J2 - 1",
          fromContact: "CNT-1"
        }
      ],
      pinMappings: [
        {
          id: "m1",
          pathId: "p-wire",
          fromConnectorId: "c1",
          fromPinId: "1",
          toConnectorId: "c2",
          toPinId: "1",
          mappingType: "one_to_one" as const
        }
      ],
      bundles: [],
      annotations: []
    } as RevisionDto["snapshot"];

    // Canvas state after the user deleted connector c2.
    const next = buildSnapshotFromCanvas(baseline, {
      connectors: [baseline.connectors[0]],
      junctions: [],
      paths: [],
      positions: { c1: { x: 10, y: 20 } }
    });

    expect(next.connectors.map((connector) => connector.id)).toEqual(["c1"]);
    expect(next.paths).toHaveLength(1);
    expect(next.paths[0]).toMatchObject({
      id: "p-wire",
      pathType: "wire",
      fromLocation: "J1 - 1",
      toLocation: "J2 - 1",
      fromContact: "CNT-1"
    });
    expect(next.pinMappings).toHaveLength(1);
    expect(next.pinMappings[0]).toMatchObject({ id: "m1", pathId: "p-wire" });
  });

  it("does not change wirelist rows when canvas connectors, pins, junctions, or cables are deleted", () => {
    const baseline = {
      connectors: [
        { id: "c1", reference: "J1", pins: [{ id: "pin-a", number: "1" }] },
        { id: "c2", reference: "J2", pins: [{ id: "pin-b", number: "4" }] }
      ],
      junctions: [{ id: "j1", location: { x: 1, y: 2 }, label: "Splice-A", junctionType: "splice" }],
      paths: [
        {
          id: "p-derived",
          pathType: "wire",
          wirelistManaged: true,
          runNumber: 1,
          wireName: "wire1",
          fromConnectorId: "c1",
          toConnectorId: "c2",
          fromContact: "CNT-1",
          toContact: "CNT-4",
          wirePartNumber: "M22759/16-22",
          length: 12,
          notes: "keep me"
        },
        {
          id: "p-junction",
          pathType: "wire",
          wirelistManaged: true,
          runNumber: 2,
          wireName: "wire2",
          fromConnectorId: "c1",
          toConnectorId: "j1"
        },
        {
          id: "p-custom",
          pathType: "wire",
          wirelistManaged: true,
          runNumber: 3,
          wireName: "wire3",
          fromConnectorId: "c2",
          toConnectorId: "c1",
          fromLocation: "OLD-J2 - 9",
          toLocation: "OLD-J1 - 3",
          fromContact: "KEEP"
        },
        {
          id: "p-blank",
          pathType: "wire",
          wirelistManaged: true,
          runNumber: 4,
          wireName: "wire4",
          fromConnectorId: "",
          toConnectorId: ""
        },
        {
          id: "p-cable",
          pathType: "cable",
          fromConnectorId: "c1",
          toConnectorId: "c2",
          wireName: "cable1",
          length: 5
        }
      ],
      pinMappings: [
        {
          id: "m-derived",
          pathId: "p-derived",
          fromConnectorId: "c1",
          fromPinId: "pin-a",
          toConnectorId: "c2",
          toPinId: "pin-b",
          mappingType: "one_to_one" as const
        }
      ],
      bundles: [{ id: "b1", name: "bundle", pathIds: ["p-cable", "p-derived"] }],
      annotations: [{ id: "a1", text: "note" }]
    } as RevisionDto["snapshot"];

    const rowsBefore = snapshotToWirelistRows(baseline);
    expect(rowsBefore.map((row) => row.fromLocation)).toEqual(["", "", "OLD-J2 - 9", ""]);
    expect(rowsBefore.map((row) => row.toLocation)).toEqual(["", "", "OLD-J1 - 3", ""]);

    const canvasAfterDelete = {
      connectors: [{ ...baseline.connectors[0], pins: [] }],
      junctions: [],
      paths: [],
      positions: { c1: { x: 10, y: 20 } }
    };
    const first = buildSnapshotFromCanvas(baseline, canvasAfterDelete);
    const second = buildSnapshotFromCanvas(first, canvasAfterDelete);

    expect(first.connectors.map((connector) => connector.id)).toEqual(["c1"]);
    expect(first.junctions).toEqual([]);
    expect(first.paths.some((path) => path.id === "p-cable")).toBe(false);
    expect(snapshotToWirelistRows(first)).toEqual(rowsBefore);
    expect(snapshotToWirelistRows(second)).toEqual(rowsBefore);
    expect(hashCanvasSnapshot(second)).toBe(hashCanvasSnapshot(first));
    expect(first.paths.find((path) => path.id === "p-derived")).toMatchObject({
      fromContact: "CNT-1",
      toContact: "CNT-4",
      wirePartNumber: "M22759/16-22",
      length: 12,
      notes: "keep me"
    });
    expect(first.paths.find((path) => path.id === "p-derived")?.fromLocation).toBeUndefined();
    expect(first.paths.find((path) => path.id === "p-derived")?.toLocation).toBeUndefined();
    expect(first.paths.find((path) => path.id === "p-custom")).toMatchObject({
      fromLocation: "OLD-J2 - 9",
      toLocation: "OLD-J1 - 3",
      fromContact: "KEEP"
    });
    expect(first.pinMappings).toEqual(baseline.pinMappings);
    expect(first.annotations).toEqual(baseline.annotations);

    const positions = buildConnectorPositionLookup(first.connectors);
    expect(verifyWirelistLocation("J2 - 4", positions)).toMatchObject({
      state: "invalid",
      message: "Connector name does not exist"
    });
    expect(verifyWirelistLocation("J1 - 1", positions)).toMatchObject({
      state: "partial",
      message: "Connector position not correct"
    });
    expect(verifyWirelistLocation("Splice-A", positions)).toMatchObject({
      state: "invalid",
      message: "Connector name does not exist"
    });
  });

  it("names a one-slot frame module after the connector and keeps multi-slot names", () => {
    const empty = {
      connectors: [],
      junctions: [],
      paths: [],
      pinMappings: [],
      bundles: [],
      annotations: []
    } as RevisionDto["snapshot"];
    const single = buildSnapshotFromCanvas(empty, {
      connectors: [
        {
          id: "c1",
          reference: "J1",
          partNumber: "FRAME-1",
          pins: [{ id: "A:1", number: "1" }],
          slots: [
            {
              slotId: "A",
              reference: "J1A",
              partNumber: "MOD-A",
              pins: [{ id: "1", number: "1" }]
            }
          ]
        }
      ],
      junctions: [],
      paths: [],
      positions: {}
    });
    expect(single.connectors[0]?.slots?.[0]).toMatchObject({
      reference: "J1",
      partNumber: "MOD-A"
    });

    const multi = buildSnapshotFromCanvas(empty, {
      connectors: [
        {
          id: "c1",
          reference: "J1",
          partNumber: "FRAME-2",
          pins: [],
          slots: [
            { slotId: "A", reference: "J1A", pins: [] },
            { slotId: "B", reference: "Custom-B", pins: [] }
          ]
        }
      ],
      junctions: [],
      paths: [],
      positions: {}
    });
    expect(multi.connectors[0]?.slots?.map((slot) => slot.reference)).toEqual(["J1A", "Custom-B"]);

    const loaded = normalizeUnassignedConnectors([
      {
        id: "c1",
        reference: "P1",
        partNumber: "FRAME-1",
        pins: [],
        slots: [{ slotId: "A", reference: "P1A", pins: [] }]
      }
    ]);
    expect(loaded[0]?.slots?.[0]?.reference).toBe("P1");
  });

  it("builds connector pair totals through junction paths", () => {
    const totals = buildConnectorPairTotals({
      connectors: [
        { id: "c1", reference: "J1", pins: [{ id: "1", number: "1" }] },
        { id: "c2", reference: "J2", pins: [{ id: "1", number: "1" }] },
        { id: "c3", reference: "J3", pins: [{ id: "1", number: "1" }] }
      ],
      junctions: [{ id: "j1", location: { x: 0, y: 0 }, junctionType: "splice" }],
      paths: [
        { id: "p1", fromConnectorId: "c1", toConnectorId: "j1", pathType: "wire", length: 2 },
        { id: "p2", fromConnectorId: "j1", toConnectorId: "c2", pathType: "wire", length: 1.5 },
        { id: "p3", fromConnectorId: "c2", toConnectorId: "c3", pathType: "wire", length: 4 }
      ]
    });

    expect(totals).toEqual([
      { fromConnectorId: "c1", toConnectorId: "c2", totalLengthFt: 3.5, hopCount: 2 },
      { fromConnectorId: "c1", toConnectorId: "c3", totalLengthFt: 7.5, hopCount: 3 },
      { fromConnectorId: "c2", toConnectorId: "c3", totalLengthFt: 4, hopCount: 1 }
    ]);
  });

  it("builds next canvas ids, wire names, and connector references", () => {
    expect(buildNextCanvasId(["c_canvas_1"], "c_canvas_")).toBe("c_canvas_2");
    expect(buildNextWireName([{ id: "p1", fromConnectorId: "c1", toConnectorId: "c2", pathType: "wire", wireName: "wire3" }])).toBe(
      "wire4"
    );
    expect(buildNextConnectorReference([{ id: "c1", reference: "J1", pins: [] }])).toBe("J2");
  });

  it("round-trips canvas edits into a hash-stable revision snapshot", () => {
    const baseline: RevisionDto["snapshot"] = {
      connectors: [{ id: "c1", reference: "J1", pins: [{ id: "1", number: "1" }] }],
      junctions: [{ id: "j1", location: { x: 10, y: 20 }, junctionType: "splice", label: "A" }],
      paths: [
        {
          id: "p1",
          fromConnectorId: "c1",
          toConnectorId: "j1",
          pathType: "wire",
          wireName: "wire1",
          length: 12,
          sleeving: "none"
        }
      ],
      pinMappings: [
        {
          id: "m1",
          pathId: "p1",
          fromConnectorId: "c1",
          fromPinId: "1",
          toConnectorId: "c1",
          toPinId: "1",
          mappingType: "one_to_one"
        },
        {
          id: "m-stale",
          pathId: "missing",
          fromConnectorId: "c1",
          fromPinId: "1",
          toConnectorId: "c2",
          toPinId: "1",
          mappingType: "one_to_one"
        }
      ],
      bundles: [
        { id: "b1", name: "bundle", pathIds: ["p1", "gone"] },
        { id: "b2", name: "empty", pathIds: ["gone"] }
      ],
      annotations: [{ id: "a1", text: "note" }]
    };

    const connectors = [
      ...baseline.connectors,
      { id: "c2", reference: "J2", pins: [{ id: "1", number: "1" }], partNumber: "CONN-2" }
    ];
    const junctions = baseline.junctions ?? [];
    const paths = [
      {
        id: "p2",
        fromConnectorId: "c2",
        toConnectorId: "j1",
        pathType: "cable",
        wireName: "cable2",
        length: 8,
        sleeving: "expandable_sleeving" as const
      }
    ];
    const positions = {
      c1: { x: 40, y: 50 },
      c2: { x: 220, y: 80 },
      j1: { x: 130, y: 140 }
    };

    const first = buildSnapshotFromCanvas(baseline, { connectors, junctions, paths, positions });
    expect(first.connectors.map((connector) => connector.location)).toEqual([
      { x: 40, y: 50 },
      { x: 220, y: 80 }
    ]);
    expect(first.junctions?.[0]?.location).toEqual({ x: 130, y: 140 });
    expect(first.paths.map((path) => path.id).sort()).toEqual(["p1", "p2"]);
    expect(first.pinMappings.map((mapping) => mapping.id)).toEqual(["m1"]);
    expect(first.bundles[0]?.pathIds).toEqual(["p1"]);
    expect(first.annotations).toEqual(baseline.annotations);

    const rebuiltPositions = buildDefaultPositions(first.connectors, first.junctions ?? []);
    const second = buildSnapshotFromCanvas(first, {
      connectors: first.connectors,
      junctions: first.junctions ?? [],
      paths: first.paths,
      positions: rebuiltPositions
    });
    expect(hashCanvasSnapshot(second)).toBe(hashCanvasSnapshot(first));
  });

  it("ranks accessory options by compat status for a module", () => {
    const accessories = [
      { id: "bs-f", partNumber: "BS-F", description: "Forbidden", attributes: {} },
      { id: "bs-a", partNumber: "BS-A", description: "Allowed", attributes: {} },
      { id: "bs-u", partNumber: "BS-U", description: "Unset", attributes: {} },
      { id: "bs-r", partNumber: "BS-R", description: "Review", attributes: {} }
    ] as LibraryComponentDto[];
    const ranked = rankAccessoryOptionsForModule(
      accessories,
      "mod-1",
      new Map([
        ["bs-a", "allowed"],
        ["bs-r", "review"],
        ["bs-f", "forbidden"]
      ])
    );
    expect(ranked.map((row) => row.component.id)).toEqual(["bs-a", "bs-u", "bs-r", "bs-f"]);
    expect(ranked[0]?.label).toContain("(allowed)");
    expect(ranked[3]?.label).toContain("(forbidden)");
  });

  it("filters accessory options to allowed-only for a module", () => {
    const accessories = [
      { id: "bs-f", partNumber: "BS-F", description: "Forbidden" },
      { id: "bs-a", partNumber: "BS-A", description: "Allowed" },
      { id: "bs-u", partNumber: "BS-U", description: "Unset" },
      { id: "bs-r", partNumber: "BS-R", description: "Review" },
      { id: "bs-a2", partNumber: "BS-A2", description: "Also allowed" },
      { id: "bs-inactive", partNumber: "BS-INACTIVE", isActive: false },
      { id: "bs-archived", partNumber: "BS-ARCHIVED", isArchived: true }
    ].map(part => ({ category: "backshell", isActive: true, attributes: {}, ...part })) as LibraryComponentDto[];
    const modulePart = { id: "mod-1", category: "module", family: "Test", description: "Module", attributes: {} } as LibraryComponentDto;
    const filtered = filterAllowedAccessoryOptionsForModule(
      accessories,
      modulePart,
      [
        { parentPartId: modulePart.id, relationshipType: "BACKSHELL_ALLOWED", compatibleParts: [], targetPartIds: ["bs-a", "bs-a2", "bs-inactive", "bs-archived"], parentPositions: [], status: "allowed" },
        { parentPartId: modulePart.id, relationshipType: "BACKSHELL_ALLOWED", compatibleParts: [], targetPartIds: ["bs-r"], parentPositions: [], status: "review" },
        { parentPartId: modulePart.id, relationshipType: "BACKSHELL_ALLOWED", compatibleParts: [], targetPartIds: ["bs-f"], parentPositions: [], status: "forbidden" }
      ]
    );
    expect(filtered.map((row) => row.component.id)).toEqual(["bs-a", "bs-a2"]);
    expect(filtered[0]?.label).toBe("BS-A — Allowed");
    expect(filtered.every((row) => !row.label.includes("("))).toBe(true);
  });

  it("calculates bundle diameter as 1.155 times d times the square root of N", () => {
    expect(bundleDiameterInches([])).toBe(0.001);
    expect(bundleDiameterInches([0.05, undefined])).toBeNull();
    expect(bundleDiameterInches([0.05, 0])).toBeNull();
    expect(bundleDiameterInches([0.05])).toBeCloseTo(1.155 * 0.05, 10);
    expect(bundleDiameterInches([0.05, 0.05, 0.05, 0.05])).toBeCloseTo(1.155 * 0.05 * Math.sqrt(4), 10);
    expect(bundleDiameterInches([0.05, 0.08])).toBeCloseTo(1.155 * Math.sqrt(0.05 ** 2 + 0.08 ** 2), 10);
    expect(formatBundleDiameterLabel(null)).toBe("bundle dia —");
    expect(formatBundleDiameterLabel(Number.NaN)).toBe("bundle dia —");
    expect(formatBundleDiameterLabel(0)).toBe("bundle dia 0 in");
    expect(formatBundleDiameterLabel(0.001)).toBe("bundle dia 0.001 in");
    expect(formatBundleDiameterLabel(0.42)).toBe("bundle dia 0.42 in");
    expect(formatBundleDiameterLabel(0.1155)).toBe("bundle dia 0.1155 in");
  });

  it("centers a canvas cable label with sleeving and bundle diameter", () => {
    expect(
      formatCableSectionCanvasLabel({
        wireName: "cable1",
        lengthInches: 24,
        sleeving: "expandable_sleeving",
        bundleDiameterIn: null
      })
    ).toBe("section1 - 24 in | expandable sleeving | bundle dia —");
    expect(
      formatCableSectionCanvasLabel({
        wireName: "cable1",
        lengthInches: 12,
        sleeving: "none",
        bundleDiameterIn: 0.1155
      })
    ).toBe("section1 - 12 in | no sleeving | bundle dia 0.1155 in");
    expect(
      formatCableSectionCanvasLabel({
        wireName: "cable2",
        lengthInches: Number.NaN,
        sleeving: "wire_braid_under_expandable_sleeving",
        bundleDiameterIn: 0.2
      })
    ).toBe("section2 - 0 in | wire braid under expandable sleeving | bundle dia 0.2 in");
    expect(
      formatCableSectionCanvasLabel({
        wireName: "cable2 power",
        lengthInches: 12,
        sleeving: "none",
        bundleDiameterIn: null
      })
    ).toBe("cable2 power - 12 in | no sleeving | bundle dia —");
  });

  it("builds overlapping braid crosses that stay on the cable and span its width", () => {
    const crosses = buildCableBraidCrosses({ x1: 0, y1: 10, x2: 80, y2: 10, width: 12, spacing: 8 });
    expect(crosses).toHaveLength(20);
    const first = crosses[0];
    const second = crosses[1];
    expect(first).toBeDefined();
    expect(second).toBeDefined();
    expect(first!.y1).toBeCloseTo(4);
    expect(first!.y2).toBeCloseTo(16);
    expect(second!.y1).toBeCloseTo(16);
    expect(second!.y2).toBeCloseTo(4);
    expect(Math.min(first!.x1, first!.x2)).toBeGreaterThanOrEqual(0);
    expect(Math.max(first!.x1, first!.x2)).toBeLessThanOrEqual(80);
    const last = crosses[crosses.length - 1];
    expect(Math.max(last!.x1, last!.x2)).toBeLessThanOrEqual(80);

    const vertical = buildCableBraidCrosses({ x1: 5, y1: 0, x2: 5, y2: 0, width: 12 });
    expect(vertical).toEqual([]);
    const short = buildCableBraidCrosses({ x1: 0, y1: 0, x2: 0, y2: 6, width: 16 });
    expect(short).toHaveLength(2);
    expect(Math.abs(short[0]!.x1)).toBeCloseTo(8);
    expect(Math.abs(short[0]!.x2)).toBeCloseTo(8);
  });

  it("frames a cable with one rectangle on the edge of the painted sleeve", () => {
    const plain = buildCableSleeveOutline({
      x1: 0,
      y1: 10,
      x2: 80,
      y2: 10,
      sleeving: "none"
    });
    expect(plain.angle).toBe(0);
    expect(plain.centerX).toBe(40);
    expect(plain.centerY).toBe(10);
    expect(plain.width).toBe(80 + 2 * (3 - 0.5));
    expect(plain.height).toBe(2 * (3 - 0.5));
    expect(plain.x).toBeCloseTo(40 - plain.width / 2);
    expect(plain.y).toBeCloseTo(10 - plain.height / 2);

    const expandable = buildCableSleeveOutline({
      x1: 0,
      y1: 0,
      x2: 0,
      y2: 100,
      sleeving: "expandable_sleeving",
      selected: true
    });
    expect(expandable.angle).toBeCloseTo(90);
    expect(expandable.width).toBe(100 - 1);
    expect(expandable.height).toBe(16 - 1);

    const braid = buildCableSleeveOutline({
      x1: 0,
      y1: 0,
      x2: 30,
      y2: 40,
      sleeving: "wire_braid_under_expandable_sleeving"
    });
    expect(braid.angle).toBeCloseTo((Math.atan2(40, 30) * 180) / Math.PI);
    expect(braid.width).toBeCloseTo(50 + 2 * (2 - 0.5));
    expect(braid.height).toBeCloseTo(2 * (6 + 2 - 0.5));
    expect(braid.height).toBeLessThan(12 + 4);
  });

  it("formats endpoint totals with connector names and length only", () => {
    expect(
      formatEndpointTotalLabel({
        fromReference: "J1",
        toReference: "J2",
        fromId: "c_canvas_1",
        toId: "c_canvas_2",
        length: 24
      })
    ).toBe("J1 -> J2: 24 in");
    expect(
      formatEndpointTotalLabel({
        fromId: "c_canvas_1",
        toId: "c_canvas_2",
        length: 3.5
      })
    ).toBe("c_canvas_1 -> c_canvas_2: 3.5 in");
  });

  it("returns no accessory options when module is undefined", () => {
    const accessories = [
      { id: "bs-a", partNumber: "BS-A", description: "Allowed", attributes: {} }
    ] as LibraryComponentDto[];
    const filtered = filterAllowedAccessoryOptionsForModule(
      accessories,
      undefined,
      [{ parentPartId: "mod-1", relationshipType: "BACKSHELL_ALLOWED", compatibleParts: ["BS-A"], parentPositions: [], status: "allowed" }]
    );
    expect(filtered).toEqual([]);
  });

  it("uses strain-relief-owned module rules and always excludes blank modules", () => {
    const modulePart = { id: "module", category: "module", partNumber: "510160101", family: "iSeries", description: "Signal module", attributes: { pinCount: 160 } } as LibraryComponentDto;
    const accessories = ["allowed", "review", "forbidden", "other"].map(id => ({ id, category: "strain-relief", partNumber: id === "allowed" ? "310123102" : id, description: "Strain relief", isActive: true, attributes: {} })) as LibraryComponentDto[];
    const rules = accessories.map(part => ({ parentPartId: part.id, relationshipType: "MATES_WITH", targetPartIds: [part.id === "other" ? "different-module" : modulePart.id], compatibleParts: [modulePart.partNumber], parentPositions: [], status: part.id === "review" || part.id === "forbidden" ? part.id : "allowed" }));
    expect(filterAllowedAccessoryOptionsForModule(accessories, modulePart, rules).map(row => row.component.partNumber)).toEqual(["310123102"]);
    expect(filterAllowedAccessoryOptionsForModule(accessories, { ...modulePart, family: "Blank insert", description: "Blank module", attributes: {} }, rules)).toEqual([]);
  });

  it("offers a frame strain-relief plate for the housing regardless of installed modules", () => {
    const frame = { id: "prt-frame-310128101", category: "frame", partNumber: "310128101", description: "i1 receiver", isActive: true, attributes: {} } as LibraryComponentDto;
    const otherFrame = { ...frame, id: "prt-frame-410123101", partNumber: "410123101" };
    const plate = { id: "prt-strain-relief-310113531", category: "strain-relief", partNumber: "310113531", description: "Strain Relief Plate, Receiver/ITA, i1/D1", isActive: true, attributes: {} } as LibraryComponentDto;
    const standoff = { ...plate, id: "prt-strain-relief-310113582", partNumber: "310113582", description: "Stand-off kit" };
    const inactive = { ...plate, id: "inactive", partNumber: "310113999", isActive: false };
    const rules = [
      { parentPartId: frame.id, relationshipType: "STRAIN_RELIEF_PLATE", compatibleParts: [plate.partNumber], targetPartIds: [plate.id], parentPositions: [], status: "allowed" },
      { parentPartId: frame.id, relationshipType: "STRAIN_RELIEF_STANDOFF", compatibleParts: [standoff.partNumber], targetPartIds: [standoff.id], parentPositions: [], status: "review" },
      { parentPartId: frame.id, relationshipType: "STRAIN_RELIEF_PLATE", compatibleParts: [inactive.partNumber], targetPartIds: [inactive.id], parentPositions: [], status: "allowed" }
    ];
    expect(filterAllowedStrainReliefOptionsForFrame([plate, standoff, inactive], frame, rules).map(row => row.component.partNumber)).toEqual(["310113531"]);
    expect(filterAllowedStrainReliefOptionsForFrame([plate], otherFrame, rules)).toEqual([]);
    expect(filterAllowedStrainReliefOptionsForFrame([plate], undefined, rules)).toEqual([]);
    const ita = { ...frame, id: "prt-frame-410128101", partType: "ITA", side: "ITA", partNumber: "410128101", description: "ITA, i1, w/ Protective Cover" };
    expect(filterAllowedStrainReliefOptionsForFrame([plate], ita, [
      { parentPartId: ita.id, relationshipType: "STRAIN_RELIEF_PLATE", compatibleParts: [plate.partNumber], targetPartIds: [plate.id], parentPositions: [], status: "allowed" }
    ])).toEqual([]);
  });

  it("snaps, slides along, and detaches cable labels relative to cable segments", () => {
    const segments = [
      { id: "p1", x1: 100, y1: 100, x2: 300, y2: 100 },
      { id: "p2", x1: 300, y1: 100, x2: 300, y2: 260 }
    ];
    const proj = projectPointOntoSegment({ x: 200, y: 112 }, segments[0]);
    expect(proj.distance).toBeCloseTo(12);
    expect(proj.t).toBeCloseTo(0.5);
    expect(proj.x).toBeCloseTo(200);
    expect(proj.y).toBeCloseTo(100);

    // Within 28px snaps onto p1
    const snapped = snapPointToCableSegments({ x: 150, y: 120 }, segments);
    expect(snapped).not.toBeNull();
    expect(snapped?.pathId).toBe("p1");
    expect(snapped?.positionAlongPath).toBeCloseTo(0.25);

    // Sliding along p1 with 35px perpendicular offset stays attached via detach hysteresis
    const sliding = snapPointToCableSegments({ x: 250, y: 135 }, segments, { currentPathId: "p1" });
    expect(sliding?.pathId).toBe("p1");
    expect(sliding?.positionAlongPath).toBeCloseTo(0.75);

    // Dragging beyond 44px detaches
    expect(snapPointToCableSegments({ x: 200, y: 160 }, segments, { currentPathId: "p1" })).toBeNull();

    // Position along moved endpoints updates automatically
    expect(
      cableLabelCanvasPosition({ pathId: "p1", positionAlongPath: 0.75, location: { x: 0, y: 0 } }, segments)
    ).toEqual({ x: 250, y: 100 });

    // Angle matches the underlying cable segment and stays right-side-up in (-90, 90]
    expect(cableLabelCanvasAngle({ pathId: undefined }, segments)).toBe(0);
    expect(cableLabelCanvasAngle({ pathId: "p1" }, segments)).toBe(0);
    expect(cableLabelCanvasAngle({ pathId: "p2" }, segments)).toBeCloseTo(90);
    expect(
      cableLabelCanvasAngle({ pathId: "diag" }, [{ id: "diag", x1: 0, y1: 0, x2: 100, y2: 100 }])
    ).toBeCloseTo(45);
    expect(
      cableLabelCanvasAngle({ pathId: "rev" }, [{ id: "rev", x1: 100, y1: 100, x2: 0, y2: 0 }])
    ).toBeCloseTo(45);
    expect(
      cableLabelCanvasAngle({ pathId: "upRight" }, [{ id: "upRight", x1: 0, y1: 100, x2: 100, y2: 0 }])
    ).toBeCloseTo(-45);
    expect(
      cableLabelCanvasAngle({ pathId: "up" }, [{ id: "up", x1: 50, y1: 200, x2: 50, y2: 0 }])
    ).toBeCloseTo(90);

    // Fixed-size canvas label scales longer/multi-line text down cleanly without growing the box
    expect(cableLabelTextScale("")).toBe(1);
    expect(cableLabelTextScale("CBL-01")).toBe(1);
    expect(cableLabelTextScale("CBL-01A\nPWR")).toBeLessThan(1);
    expect(cableLabelTextScale("POWER-FEED-1234")).toBeLessThan(1);
  });
});
