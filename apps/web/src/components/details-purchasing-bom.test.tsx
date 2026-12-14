import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { BomResponseDto, LibraryComponentDto, RevisionDto } from "@/lib/api";
import {
  DetailsBomSection,
  reconcileBomWithCableMaterials,
  reconcileBomWithDraftCableLabels,
  reconcileBomWithShrinkTubing
} from "./details-bom-section";
import { DetailsPurchasingBom } from "./details-purchasing-bom";

const labelCatalog: LibraryComponentDto[] = [
  {
    id: "prt-label-424120",
    category: "label",
    family: "Wraptor",
    partNumber: "424120",
    description: 'Wraptor 0.75" cable label',
    isActive: true,
    isReviewed: true,
    stockStatus: "unknown",
    attributes: {
      labelStyle: "Wraptor",
      fitDiameterMinIn: 0,
      fitDiameterMaxIn: 0.125,
      maxLines: 1,
      maxCharactersPerLine: 6
    }
  },
  {
    id: "prt-label-424122",
    category: "label",
    family: "Wraptor",
    partNumber: "424122",
    description: 'Wraptor 1.25" cable label',
    isActive: true,
    isReviewed: true,
    stockStatus: "unknown",
    attributes: {
      labelStyle: "Wraptor",
      fitDiameterMinIn: 0,
      fitDiameterMaxIn: 0.2,
      maxLines: 3,
      maxCharactersPerLine: 9
    }
  }
];

function makeSnapshot(): RevisionDto["snapshot"] {
  return {
    connectors: [
      { id: "c1", reference: "J1", partNumber: "CON-1", pins: [{ id: "1", number: "1" }] },
      { id: "c2", reference: "J2", partNumber: "CON-2", pins: [{ id: "1", number: "1" }] }
    ],
    junctions: [],
    cableLabels: [
      { id: "lbl_1", pathId: "p1", positionAlongPath: 0.25, text: "CBL-01" },
      { id: "lbl_2", pathId: "p1", positionAlongPath: 0.75, text: "CBL-02" },
      { id: "lbl_3", pathId: "p1", positionAlongPath: 0.5, text: "CBL-01A PWR" }
    ],
    paths: [
      {
        id: "p1",
        wireName: "section1",
        fromConnectorId: "c1",
        toConnectorId: "c2",
        pathType: "cable",
        length: 12,
        sleeving: "none"
      }
    ],
    pinMappings: [],
    bundles: [],
    annotations: []
  };
}

describe("DetailsPurchasingBom & DetailsBomSection", () => {
  it("renders a Cable labels section with counted canvas labels on the Details tab", () => {
    render(
      <DetailsPurchasingBom
        revisionId="rev-details-labels"
        snapshot={makeSnapshot()}
        labelCatalog={labelCatalog}
      />
    );

    const section = screen.getByTestId("details-labels-section");
    expect(section).toHaveTextContent("Cable labels");
    expect(section).toHaveTextContent("3 total");
    expect(section).toHaveTextContent("424120");
    expect(section).toHaveTextContent("424122");
    expect(section).toHaveTextContent("section1");
    expect(screen.queryByTestId("details-connectors-section")).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Connector parts" })).not.toBeInTheDocument();
  });

  it("reconciles unsaved local-draft canvas labels into the Full BOM", () => {
    const serverSnapshot: RevisionDto["snapshot"] = {
      ...makeSnapshot(),
      cableLabels: []
    };
    const serverBom: BomResponseDto = {
      revisionId: "rev-draft-bom",
      libraryVersion: "lib-v1",
      lines: [
        {
          category: "module",
          partNumber: "CON-1",
          description: "Connector 1",
          quantity: 1,
          unit: "ea",
          resolution: "resolved",
          designRefs: ["J1"]
        }
      ],
      summary: { totalLines: 1, resolved: 1, unresolved: 0 }
    };

    const reconciled = reconcileBomWithDraftCableLabels({
      bom: serverBom,
      serverSnapshot,
      draft: makeSnapshot(),
      connectorCatalog: [],
      wireCatalog: [],
      labelCatalog
    });

    expect(reconciled.summary).toEqual({ totalLines: 3, resolved: 3, unresolved: 0 });
    expect(reconciled.lines.find((line) => line.category === "label" && line.partNumber === "424120")).toMatchObject({
      quantity: 2,
      unit: "ea",
      resolution: "resolved",
      designRefs: ["section:section1"]
    });
    expect(reconciled.lines.find((line) => line.category === "label" && line.partNumber === "424122")).toMatchObject({
      quantity: 1,
      unit: "ea",
      resolution: "resolved",
      designRefs: ["section:section1"]
    });
  });

  it("transfers sleeving, wire braid, and shrink tubing part numbers into the Full BOM including unsaved canvas drafts without duplicating server rows", () => {
    const sleeveCatalog: LibraryComponentDto[] = [
      {
        id: "prt-sleeve-tube-braid-875011",
        category: "sleeve-tube-braid",
        family: "expandable_sleeving",
        partNumber: "875011",
        description: "Expandable sleeving, > 1 and <= 2 in",
        isActive: true,
        isReviewed: true,
        stockStatus: "unknown",
        attributes: { sizeRanges: [{ minDia: 1, maxDia: 2, minInclusive: false }] }
      },
      {
        id: "prt-sleeve-tube-braid-875013",
        category: "sleeve-tube-braid",
        family: "wire_braid",
        partNumber: "875013",
        description: "Wire braid, > 1 and <= 2 in",
        isActive: true,
        isReviewed: true,
        stockStatus: "unknown",
        attributes: { sizeRanges: [{ minDia: 1, maxDia: 2, minInclusive: false }] }
      },
      {
        id: "prt-sleeve-tube-braid-875000",
        category: "sleeve-tube-braid",
        family: "shrink_tubing",
        partNumber: "875000",
        description: "Shrink tubing, acceptable diameter <= 1 in",
        isActive: true,
        isReviewed: true,
        stockStatus: "unknown",
        attributes: { sizeRanges: [{ minDia: 0, maxDia: 1, minInclusive: true }] }
      },
      {
        id: "prt-sleeve-tube-braid-875001",
        category: "sleeve-tube-braid",
        family: "shrink_tubing",
        partNumber: "875001",
        description: "Shrink tubing, acceptable diameter > 1 and <= 2 in",
        isActive: true,
        isReviewed: true,
        stockStatus: "unknown",
        attributes: { sizeRanges: [{ minDia: 1, maxDia: 2, minInclusive: false }] }
      }
    ];
    const itaFrame: LibraryComponentDto = {
      id: "frm-icon-ita",
      category: "frame",
      family: "iCon",
      partNumber: "410123101",
      partType: "ITA",
      side: "ITA",
      description: "iCon ITA frame",
      isActive: true,
      isReviewed: true,
      stockStatus: "in_stock",
      attributes: { moduleCapacity: 1, slotIds: ["A"] }
    };
    const wireCatalog: LibraryComponentDto[] = [
      {
        id: "w-heavy",
        category: "wire",
        family: "Teflon",
        partNumber: "W-HEAVY",
        description: "Heavy wire",
        isActive: true,
        isReviewed: true,
        stockStatus: "in_stock",
        attributes: { awg: "2", color: "black", overallDia: 1.0 }
      }
    ];
    const serverSnapshot: RevisionDto["snapshot"] = {
      connectors: [
        { id: "c1", reference: "J1", partNumber: "410123101", libraryComponentId: "frm-icon-ita", pins: [{ id: "1", number: "1" }], slots: [] },
        { id: "c2", reference: "J2", partNumber: "CON-2", pins: [{ id: "1", number: "1" }] }
      ],
      junctions: [],
      paths: [
        { id: "p1", wireName: "section1", fromConnectorId: "c1", toConnectorId: "c2", pathType: "cable", length: 12, sleeving: "none" },
        { id: "w1", runNumber: 1, fromConnectorId: "c1", toConnectorId: "c2", pathType: "wire", wirelistManaged: true, length: 12, wireComponentId: "w-heavy", wirePartNumber: "W-HEAVY" }
      ],
      pinMappings: [],
      bundles: [],
      annotations: []
    };
    const draftSource: RevisionDto["snapshot"] = {
      ...serverSnapshot,
      paths: [
        {
          id: "p1",
          wireName: "section1",
          fromConnectorId: "c1",
          toConnectorId: "c2",
          pathType: "cable",
          length: 12,
          sleeving: "wire_braid_under_expandable_sleeving"
        }
      ]
    };
    const serverBomWithoutMaterials: BomResponseDto = {
      revisionId: "rev-tubing-bom",
      libraryVersion: "lib-v1",
      lines: [
        {
          category: "frame",
          partNumber: "410123101",
          description: "iCon ITA frame",
          quantity: 1,
          unit: "ea",
          resolution: "resolved",
          designRefs: ["J1"]
        }
      ],
      summary: { totalLines: 1, resolved: 1, unresolved: 0 }
    };

    // 1.0 in wire -> bundle dia 1.155 in -> expandable sleeving 875011 (12 in), wire braid 875013 (12 in), shrink tubing 875001 (6 in).
    const reconciled = reconcileBomWithCableMaterials({
      bom: serverBomWithoutMaterials,
      serverSnapshot,
      source: draftSource,
      connectorCatalog: [itaFrame],
      wireCatalog,
      sleeveCatalog
    });
    expect(reconciled.summary).toEqual({ totalLines: 4, resolved: 4, unresolved: 0 });
    expect(reconciled.lines.find((line) => line.category === "sleeve-tube-braid" && line.partNumber === "875011")).toMatchObject({
      quantity: 12,
      unit: "in",
      resolution: "resolved",
      libraryComponentId: "prt-sleeve-tube-braid-875011",
      designRefs: ["section:section1"]
    });
    expect(reconciled.lines.find((line) => line.category === "sleeve-tube-braid" && line.partNumber === "875013")).toMatchObject({
      quantity: 12,
      unit: "in",
      resolution: "resolved",
      libraryComponentId: "prt-sleeve-tube-braid-875013",
      designRefs: ["section:section1"]
    });
    expect(reconciled.lines.find((line) => line.category === "sleeve-tube-braid" && line.partNumber === "875001")).toMatchObject({
      quantity: 6,
      unit: "in",
      resolution: "resolved",
      libraryComponentId: "prt-sleeve-tube-braid-875001",
      designRefs: ["section:section1"]
    });

    // Reconciling a BOM that already contains the server covering rows does not duplicate them.
    const idempotent = reconcileBomWithShrinkTubing({
      bom: reconciled,
      serverSnapshot,
      source: draftSource,
      connectorCatalog: [itaFrame],
      wireCatalog,
      sleeveCatalog
    });
    expect(idempotent.lines.filter((line) => line.partNumber === "875011")).toHaveLength(1);
    expect(idempotent.lines.filter((line) => line.partNumber === "875013")).toHaveLength(1);
    expect(idempotent.lines.filter((line) => line.partNumber === "875001")).toHaveLength(1);
    expect(idempotent.lines.find((line) => line.partNumber === "875011")?.quantity).toBe(12);
    expect(idempotent.lines.find((line) => line.partNumber === "875013")?.quantity).toBe(12);
    expect(idempotent.lines.find((line) => line.partNumber === "875001")?.quantity).toBe(6);

    // Dirty localStorage canvas draft renders sleeving, wire braid, and shrink tubing rows in DetailsBomSection.
    window.localStorage.setItem(
      "cable-canvas-draft:rev-tubing-bom",
      JSON.stringify({
        connectors: draftSource.connectors,
        junctions: [],
        paths: draftSource.paths,
        cableLabels: [],
        positions: {},
        dirty: true
      })
    );
    try {
      render(
        <DetailsBomSection
          revisionId="rev-tubing-bom"
          snapshot={serverSnapshot}
          bom={serverBomWithoutMaterials}
          connectorCatalog={[itaFrame]}
          wireCatalog={wireCatalog}
          sleeveCatalog={sleeveCatalog}
          labelCatalog={[]}
          classNames={{ card: "", bomTableWrap: "", bomTable: "", bomUnresolved: "" }}
        />
      );
      const table = screen.getByTestId("details-bom-table");
      expect(table).toHaveTextContent("875011");
      expect(table).toHaveTextContent("875013");
      expect(table).toHaveTextContent("875001");
      expect(table).toHaveTextContent("sleeve-tube-braid");
      expect(table).toHaveTextContent("section:section1");
    } finally {
      window.localStorage.removeItem("cable-canvas-draft:rev-tubing-bom");
    }
  });
});
