import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { LibraryComponentDto, RevisionDto } from "@/lib/api";
import { canvasDraftStorageKey } from "@/lib/cable-canvas-utils";
import { ConnectorModulesSection } from "./connector-modules-section";
import { CableCanvas } from "./cable-canvas";
import { DetailsPurchasingBom } from "./details-purchasing-bom";
import { WirelistDetailsSection } from "./wirelist-details-section";

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

const snapshot = {
  connectors: [{ id: "c1", reference: "J1", partNumber: "SAVED-1", pins: [] }],
  junctions: [],
  paths: [],
  pinMappings: [],
  bundles: [],
  annotations: []
} as RevisionDto["snapshot"];

describe("ConnectorModulesSection", () => {
  it("uses the unsaved canvas draft so the wirelist page matches the canvas", () => {
    window.localStorage.setItem(
      canvasDraftStorageKey("rev-draft"),
      JSON.stringify({
        connectors: [
          { id: "c1", reference: "J1", partNumber: "DRAFT-1", pins: [] },
          { id: "c2", reference: "A5", pins: [] }
        ],
        junctions: [],
        paths: [],
        positions: {},
        dirty: true
      })
    );

    render(<ConnectorModulesSection revisionId="rev-draft" snapshot={snapshot} />);

    expect(screen.getAllByRole("article").map((module) => module.getAttribute("aria-label"))).toEqual([
      "Module A5",
      "Module J1"
    ]);
    expect(screen.getByText("DRAFT-1")).toBeInTheDocument();
    expect(screen.queryByText("SAVED-1")).not.toBeInTheDocument();
    expect(screen.getByText("No part selected")).toBeInTheDocument();
    expect(screen.getByText("No module selected.")).toBeInTheDocument();
  });

  it("shows an empty message without connectors", () => {
    render(<ConnectorModulesSection revisionId="rev-empty" snapshot={{ ...snapshot, connectors: [] }} />);
    expect(screen.getByText("No connectors yet.")).toBeInTheDocument();
  });

  it("shows frame housings and their strain reliefs alongside slot modules", () => {
    const frameCatalog: LibraryComponentDto[] = [
      {
        id: "frm-1",
        category: "frame",
        family: "iCon",
        partNumber: "410123101",
        partType: "ITA",
        side: "ITA",
        description: "iCon 2-slot ITA frame",
        isActive: true,
        isReviewed: true,
        stockStatus: "in_stock",
        createdByUserId: "u1",
        createdAt: "2026-01-01T00:00:00.000Z",
        lastEditedByUserId: "u1",
        lastEditedAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
        attributes: { moduleCapacity: 2, slotIds: ["A", "B"] }
      }
    ];
    const frameSnapshot: RevisionDto["snapshot"] = {
      ...snapshot,
      connectors: [
        {
          id: "c1",
          reference: "J1",
          partNumber: "410123101",
          libraryComponentId: "frm-1",
          strainReliefPartNumber: "310113456",
          pins: [],
          slots: [
            {
              slotId: "A",
              reference: "J1A",
              partNumber: "MOD-A",
              backshellPartNumber: "BS-A",
              strainReliefPartNumber: "SR-A",
              pins: []
            },
            {
              slotId: "B",
              reference: "J1B",
              pins: []
            }
          ]
        }
      ]
    };

    render(
      <ConnectorModulesSection
        revisionId="rev-frames"
        snapshot={frameSnapshot}
        connectorCatalog={frameCatalog}
      />
    );

    const articles = screen.getAllByRole("article");
    expect(articles.map((article) => article.getAttribute("aria-label"))).toEqual([
      "Frame J1",
      "Module J1A",
      "Module J1B"
    ]);
    const frame = within(articles[0]);
    expect(articles[0]).not.toHaveAttribute("data-frame-subpart");
    expect(frame.getByText("410123101")).toBeInTheDocument();
    expect(frame.getByText("Frame")).toBeInTheDocument();
    expect(frame.getByText("iCon 2-slot ITA frame")).toBeInTheDocument();
    expect(frame.getByText("ITA")).toBeInTheDocument();
    expect(frame.getByText("SR 310113456")).toBeInTheDocument();
    expect(frame.queryByText("No compatible contacts.")).not.toBeInTheDocument();

    const slotA = within(articles[1]);
    expect(articles[1]).toHaveAttribute("data-frame-subpart", "true");
    expect(articles[2]).toHaveAttribute("data-frame-subpart", "true");
    expect(slotA.getByText("MOD-A")).toBeInTheDocument();
    expect(slotA.getByText("BS-A")).toBeInTheDocument();
    expect(slotA.getByText("SR-A")).toBeInTheDocument();
  });

  it.each(["details", "canvas", "wirelist"] as const)("shows compatible ranges only on Canvas and Wirelist (%s)", (view) => {
    const positions = ["A", "B", "C", "D"].flatMap((letter) =>
      Array.from({ length: 40 }, (_, index) => `${letter}${index + 1}`)
    );
    const component: LibraryComponentDto = {
      id: "mod-160",
      category: "module",
      family: "iCon",
      partNumber: "MOD-160",
      description: "160-position module",
      isActive: true,
      isReviewed: true,
      stockStatus: "in_stock",
      createdByUserId: "u1",
      createdAt: "2026-01-01T00:00:00.000Z",
      lastEditedByUserId: "u1",
      lastEditedAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
      attributes: { pinCount: 160, pinIds: positions }
    };
    const props = {
      revisionId: `rev-ranges-${view}`,
      snapshot: {
        ...snapshot,
        connectors: [{ id: "c1", reference: "J1", partNumber: component.partNumber, pins: [] }]
      },
      connectorCatalog: [component],
      contactCatalog: [
        { ...component, id: "cnt-1", category: "contact" as const, partNumber: "CNT-1" },
        { ...component, id: "cnt-2", category: "contact" as const, partNumber: "CNT-2" }
      ],
      contactRelationships: [
        {
          parentPartId: component.id,
          compatibleParts: ["CNT-1"],
          parentPositions: positions,
          status: "allowed" as const
        },
        {
          parentPartId: component.id,
          compatibleParts: ["CNT-2"],
          parentPositions: ["A1", "A2", "B1", "B2"],
          status: "allowed" as const
        }
      ]
    };
    if (view === "canvas") {
      render(
        <CableCanvas
          {...props}
          snapshotHash="hash"
          wireCatalog={[]}
          quickAddConnectorAction={async () => ({ ok: true, connectorCatalog: [] })}
          readOnly
        />
      );
    } else if (view === "wirelist") {
      render(<WirelistDetailsSection {...props} counted={null} onToggleWirelistDetails={() => {}} />);
    } else {
      render(<DetailsPurchasingBom {...props} />);
      expect(screen.getByRole("article", { name: "Module J1" })).toHaveTextContent("MOD-160");
      expect(screen.queryByRole("table", { name: "Compatible contacts for J1" })).not.toBeInTheDocument();
      return;
    }
    fireEvent.click(screen.getByRole("button", { name: view === "wirelist" ? "Show Connector Info" : "Show Details" }));
    const table = screen.getByRole("table", { name: "Compatible contacts for J1" });
    expect(within(table).getByRole("cell", { name: "A1–D40" })).toBeInTheDocument();
    expect(within(table).getByRole("cell", { name: "A1–A2, B1–B2" })).toBeInTheDocument();
    expect(table).not.toHaveTextContent("A1–A40, B1–B40");
  });
});
