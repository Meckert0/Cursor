import { describe, expect, it } from "vitest";
import { buildSleeveDiameterCatalog } from "../../../../src/domain/sleeve-diameter-catalog";
import type { SleeveTubeBraidAttributes } from "../../../../src/domain/library";
import type { LibraryComponentDto } from "./api";
import type { UniqueWireSection } from "./cable-canvas-utils";
import { cableSectionBundleDiameters, selectSleeveForBundleDiameter } from "./bundle-diameter";
import { buildCableSectionMaterials, formatMaterialLength, totalCableLabels, totalCableSectionMaterials } from "./cable-section-materials";

const sleeveCatalog: LibraryComponentDto[] = buildSleeveDiameterCatalog().map((item) => ({
  ...item,
  id: item.id!,
  attributes: { sizeRanges: (item.attributes as SleeveTubeBraidAttributes).sizeRanges },
  createdByUserId: "catalog",
  createdAt: "2026-01-01T00:00:00.000Z",
  lastEditedByUserId: "catalog",
  lastEditedAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z"
}));

function section(pathId: string, lengthFt: number, sleeving: UniqueWireSection["sleeving"]): UniqueWireSection {
  return { pathId, wireName: pathId, fromNodeId: "c1", toNodeId: "c2", lengthFt, sleeving };
}

describe("supplied covering sizes", () => {
  it.each([
    ["expandable_sleeving", 0, "875010"],
    ["expandable_sleeving", 0.75, "875010"],
    ["expandable_sleeving", 0.750001, "875011"],
    ["expandable_sleeving", 1.75, "875011"],
    ["expandable_sleeving", 1.750001, undefined],
    ["wire_braid", 0, "875012"],
    ["wire_braid", 0.38, "875012"],
    ["wire_braid", 0.380001, "875013"],
    ["wire_braid", 0.875, "875013"],
    ["wire_braid", 0.875001, "875014"],
    ["wire_braid", 2, "875014"],
    ["wire_braid", 2.000001, undefined],
    ["shrink_tubing", 0, "875000"],
    ["shrink_tubing", 1, "875000"],
    ["shrink_tubing", 1.000001, "875001"]
  ])("selects %s at %s inches", (sleeving, diameter, partNumber) => {
    expect(selectSleeveForBundleDiameter({
      sleeving: sleeving as string,
      bundleDiameterIn: diameter as number,
      sleeves: sleeveCatalog
    })?.partNumber).toBe(partNumber);
  });

  it("excludes an open minimum even when the smaller part is unavailable", () => {
    expect(selectSleeveForBundleDiameter({
      sleeving: "expandable_sleeving",
      bundleDiameterIn: 0.75,
      sleeves: sleeveCatalog.filter((part) => part.partNumber === "875011")
    })).toBeNull();
  });
});

describe("cable section material totals", () => {
  it("sizes empty section placeholders and counts the full length of every selected layer", () => {
    const sections = [section("sleeved", 12, "expandable_sleeving"), section("braided", 8, "wire_braid_under_expandable_sleeving"), section("bare", 3, "none"), section("zero-length", 0, "expandable_sleeving")];
    const bundleDiameters = cableSectionBundleDiameters({
      connectors: [{ id: "c1", reference: "J1", pins: [] }, { id: "c2", reference: "J2", pins: [] }],
      cablePaths: sections.map(item => ({ id: item.pathId, pathType: "cable", fromConnectorId: item.fromNodeId, toConnectorId: item.toNodeId })),
      wireRuns: [], wireCatalog: []
    });
    const rows = buildCableSectionMaterials({ sections, bundleDiameters, sleeveCatalog });
    expect(rows.map(row => row.bundleDiameterIn)).toEqual([0.001, 0.001, 0.001, 0.001]);
    expect(rows.map(row => row.materials.map(material => material.part?.partNumber))).toEqual([["875010"], ["875010", "875012"], [], ["875010"]]);
    expect(totalCableSectionMaterials(rows)).toEqual({
      cableLengthIn: 23,
      byMaterial: { expandable_sleeving: 20, wire_braid: 8 },
      materialLengthIn: 28,
      parts: [{ kind: "expandable_sleeving", partNumber: "875010", lengthIn: 20 }, { kind: "wire_braid", partNumber: "875012", lengthIn: 8 }]
    });
  });
  it("sums repeated part numbers and both layers while excluding bare sections and tubing", () => {
    const rows = buildCableSectionMaterials({
      sections: [
        section("sleeved", 12.25, "expandable_sleeving"),
        section("braided", 6.5, "wire_braid_under_expandable_sleeving"),
        section("large", 4, "wire_braid_under_expandable_sleeving"),
        section("bare", 3, "none")
      ],
      bundleDiameters: new Map([["sleeved", 0.25], ["braided", 0.5], ["large", 1], ["bare", 0.25]]),
      sleeveCatalog
    });
    expect(rows.map((row) => row.materials.map((material) => material.part?.partNumber))).toEqual([
      ["875010"], ["875010", "875013"], ["875011", "875014"], []
    ]);
    expect(totalCableSectionMaterials(rows)).toEqual({
      cableLengthIn: 25.75,
      byMaterial: { expandable_sleeving: 22.75, wire_braid: 10.5 },
      materialLengthIn: 33.25,
      parts: [
        { kind: "expandable_sleeving", partNumber: "875010", lengthIn: 18.75 },
        { kind: "expandable_sleeving", partNumber: "875011", lengthIn: 4 },
        { kind: "wire_braid", partNumber: "875013", lengthIn: 6.5 },
        { kind: "wire_braid", partNumber: "875014", lengthIn: 4 }
      ]
    });
  });

  it("keeps unsized material visible without assigning a guessed part number", () => {
    const rows = buildCableSectionMaterials({
      sections: [section("missing", 8, "wire_braid_under_expandable_sleeving"), section("oversize", 4, "expandable_sleeving")],
      bundleDiameters: new Map([["missing", null], ["oversize", 2.1]]),
      sleeveCatalog
    });
    expect(rows.every((row) => row.materials.every((material) => material.part === null))).toBe(true);
    expect(totalCableSectionMaterials(rows).parts).toEqual([
      { kind: "expandable_sleeving", partNumber: null, lengthIn: 12 },
      { kind: "wire_braid", partNumber: null, lengthIn: 8 }
    ]);
    expect(formatMaterialLength(0.1 + 0.2)).toBe("0.3 in");
  });

  it("counts snapped cable labels across sections by part number and ignores unsnapped labels", () => {
    const labelCatalog: LibraryComponentDto[] = [
      {
        id: "prt-label-424120",
        category: "label",
        family: "Wraptor",
        partNumber: "424120",
        description: "Wraptor 0.75\"",
        isActive: true,
        isReviewed: true,
        stockStatus: "unknown",
        attributes: { labelStyle: "Wraptor", fitDiameterMinIn: 0, fitDiameterMaxIn: 0.125, maxLines: 1, maxCharactersPerLine: 6 }
      },
      {
        id: "prt-label-424122",
        category: "label",
        family: "Wraptor",
        partNumber: "424122",
        description: "Wraptor 1.25\"",
        isActive: true,
        isReviewed: true,
        stockStatus: "unknown",
        attributes: { labelStyle: "Wraptor", fitDiameterMinIn: 0, fitDiameterMaxIn: 0.2, maxLines: 3, maxCharactersPerLine: 9 }
      }
    ];

    const totals = totalCableLabels({
      sections: [
        { pathId: "p1", wireName: "section1", bundleDiameterIn: 0.001 },
        { pathId: "p2", wireName: "section2", bundleDiameterIn: 0.001 }
      ],
      cableLabels: [
        { id: "l1", pathId: "p1", positionAlongPath: 0.2, text: "CBL-01" },
        { id: "l2", pathId: "p2", positionAlongPath: 0.5, text: "CBL-02" },
        { id: "l3", pathId: "p1", positionAlongPath: 0.8, text: "CBL-01A PWR" },
        { id: "l4", location: { x: 20, y: 20 }, text: "UNSNAPPED" }
      ],
      labelCatalog
    });

    expect(totals.totalCount).toBe(3);
    expect(totals.parts).toEqual([
      {
        partNumber: "424120",
        labelStyle: "Wraptor",
        libraryComponentId: "prt-label-424120",
        count: 2,
        sections: ["section1", "section2"]
      },
      {
        partNumber: "424122",
        labelStyle: "Wraptor",
        libraryComponentId: "prt-label-424122",
        count: 1,
        sections: ["section1"]
      }
    ]);
  });
});
