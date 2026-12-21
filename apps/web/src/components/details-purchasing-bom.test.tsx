import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { BomResponseDto, LibraryComponentDto, RevisionDto } from "@/lib/api";
import {
  DetailsBomSection,
  reconcileBomWithCableMaterials,
  reconcileBomWithDraftCableLabels,
  reconcileBomWithShrinkTubing
} from "./details-bom-section";
import { DetailsPurchasingBom } from "./details-purchasing-bom";

afterEach(cleanup);

const auditFields = {
  createdByUserId: "user", createdAt: "2026-01-01",
  lastEditedByUserId: "user", lastEditedAt: "2026-01-01", updatedAt: "2026-01-01"
};

const labelCatalog: LibraryComponentDto[] = [
  {
    id: "prt-label-424120",
    category: "label",
    family: "Wraptor",
    partNumber: "424120",
    description: 'Wraptor 0.75" cable label',
    isActive: true,
    isReviewed: true,
    ...auditFields,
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
    ...auditFields,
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
    expect(section).toHaveTextContent("3 labels");
    expect(section).toHaveTextContent("424120");
    expect(section).toHaveTextContent("424122");
    expect(section).toHaveTextContent("section1");
    const markings = within(section).getByRole("list", { name: "Markings for 424120" });
    expect(within(markings).getAllByRole("listitem")).toHaveLength(2);
    expect(markings).toHaveTextContent("CBL-01");
    expect(markings).toHaveTextContent("CBL-02");
    expect(within(section).getByRole("list", { name: "Markings for 424122" })).toHaveTextContent("CBL-01A PWR");
  });

  it("groups each marking by part across sections and runs while keeping canvas quantities separate", () => {
    const snapshot = makeSnapshot();
    for (const [index, labelPartNumber] of ["424120", "-", " N/A ", "", "LBL-3"].entries()) {
      snapshot.paths.push({
        id: `wire-${index}`, pathType: "wire", wirelistManaged: true, runNumber: index + 1,
        fromConnectorId: "c1", toConnectorId: "c2", wirePartNumber: "WIRE", labelPartNumber,
        labelText: index === 0 ? "POWER\nA" : index === 4 ? "" : "Skip this"
      });
    }
    const wireCatalog: LibraryComponentDto[] = [{
      ...auditFields, id: "wire", category: "wire", family: "Wire", partNumber: "WIRE", description: "Wire",
      isActive: true, isReviewed: true, stockStatus: "in_stock", attributes: { overallDia: 0.025 }
    }];
    render(<DetailsPurchasingBom revisionId="labels" snapshot={snapshot} labelCatalog={labelCatalog} wireCatalog={wireCatalog} />);
    const labels = screen.getByTestId("details-labels-section");
    expect(labels).toHaveTextContent("5 labels");
    expect(labels).not.toHaveTextContent("Skip this");
    expect(labels).toHaveTextContent("No marking");
    const group = within(labels).getByRole("list", { name: "Markings for 424120" });
    const entries = within(group).getAllByRole("listitem");
    expect(entries).toHaveLength(3);
    expect(entries[2]).toHaveTextContent("Run 1");
    expect(entries[2].textContent).toContain("POWER\nA");
    const parts = screen.getByRole("table", { name: "Combined canvas parts" });
    expect(within(parts).getByText("424120").closest("tr")).toHaveTextContent("2 ea");
    expect(parts).not.toHaveTextContent("LBL-3");
  });

  it("lists connector definitions in natural order and combines hardware in Parts", () => {
    const snapshot = makeSnapshot();
    snapshot.connectors = [
      { id: "c1", reference: "J10", pins: [], partNumber: "MOD-1", backshellPartNumber: "BS-1" },
      { id: "c2", reference: "J2", pins: [], partNumber: "FRAME", strainReliefPartNumber: "SR", slots: [
        { slotId: "B", reference: "J2B", pins: [], partNumber: "MOD-1", backshellPartNumber: "BS-1" },
        { slotId: "A", reference: "J2A", pins: [], partNumber: "MOD-2", simInserts: [
          { slotId: "A1", occupiedSlotIds: ["A1"], libraryComponentId: "sim", partNumber: "SIM-1", pins: [] }
        ] }
      ] }
    ];
    render(<DetailsPurchasingBom revisionId="canvas" snapshot={snapshot} />);
    const canvas = screen.getByTestId("details-canvas-section");
    expect(within(canvas).getAllByRole("article").map(article => article.getAttribute("aria-label")))
      .toEqual(["Frame J2", "Module J2A", "Module J2B", "Module J10"]);
    const parts = screen.getByRole("table", { name: "Combined canvas parts" });
    for (const pn of ["MOD-1", "BS-1"]) {
      expect(within(parts).getByText(pn).closest("tr")).toHaveTextContent("2 ea");
    }
    expect(parts).toHaveTextContent("SIM-1");
    expect(parts).toHaveTextContent("SR");
    expect(canvas).not.toHaveTextContent(/Cable sections|Endpoint totals|Cable section totals|compatible contacts/i);
  });

  it("opens and closes all four sections independently", () => {
    const snapshot = makeSnapshot();
    const bom = { revisionId: "rev", libraryVersion: "v1", lines: [], summary: { resolved: 0, unresolved: 0, totalLines: 0 } };
    const { container } = render(<>
      <DetailsPurchasingBom revisionId="rev" snapshot={snapshot} />
      <DetailsBomSection revisionId="rev" snapshot={snapshot} bom={bom} connectorCatalog={[]}
        wireCatalog={[]} labelCatalog={[]} classNames={{ bomTableWrap: "", bomTable: "", bomUnresolved: "" }} />
    </>);
    const sections = [...container.querySelectorAll("details")];
    expect(sections.map(section => section.querySelector("summary h2")?.textContent))
      .toEqual(["Canvas", "Wirelist", "Labels", "Bill of Materials"]);
    for (const section of sections) {
      const summary = section.querySelector("summary")!;
      fireEvent.click(summary);
      expect(section.open).toBe(false);
      expect(sections.filter(other => other.open)).toHaveLength(3);
      fireEvent.click(summary);
      expect(section.open).toBe(true);
    }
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
        ...auditFields,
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
        ...auditFields,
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
        ...auditFields,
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
        ...auditFields,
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
      ...auditFields,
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
        ...auditFields,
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
          classNames={{ bomTableWrap: "", bomTable: "", bomUnresolved: "" }}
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
