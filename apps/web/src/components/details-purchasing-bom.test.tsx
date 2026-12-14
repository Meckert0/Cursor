import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { BomResponseDto, LibraryComponentDto, RevisionDto } from "@/lib/api";
import { reconcileBomWithDraftCableLabels } from "./details-bom-section";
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
});
