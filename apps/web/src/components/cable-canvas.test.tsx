import { readFileSync } from "node:fs";
import path from "node:path";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { LibraryComponentDto, RevisionDto } from "@/lib/api";
import { bundleDiameterInches, formatBundleDiameterLabel, formatCableSectionCanvasLabel } from "@/lib/cable-canvas-utils";
import { CableCanvas } from "./cable-canvas";
import styles from "./cable-canvas.module.css";

const canvasCss = readFileSync(path.resolve(process.cwd(), "src/components/cable-canvas.module.css"), "utf8");

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

function wirePart(id: string, partNumber: string, overallDia: number): LibraryComponentDto {
  return {
    id,
    category: "wire",
    family: "M22759",
    partNumber,
    description: partNumber,
    isActive: true,
    isReviewed: true,
    stockStatus: "in_stock",
    createdByUserId: "u1",
    createdAt: "2026-01-01T00:00:00.000Z",
    lastEditedByUserId: "u1",
    lastEditedAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    attributes: { awg: "22", color: "white", overallDia }
  };
}

function snapshot(): RevisionDto["snapshot"] {
  return {
    connectors: [
      { id: "c1", reference: "J1", pins: [{ id: "1", number: "1" }], location: { x: 20, y: 40 } },
      { id: "c2", reference: "J2", pins: [{ id: "1", number: "1" }], location: { x: 220, y: 40 } },
      { id: "c3", reference: "J3", pins: [{ id: "1", number: "1" }], location: { x: 420, y: 160 } }
    ],
    junctions: [],
    paths: [
      {
        id: "p1",
        wireName: "cable1",
        fromConnectorId: "c1",
        toConnectorId: "c2",
        pathType: "cable",
        length: 24,
        sleeving: "expandable_sleeving"
      },
      {
        id: "p2",
        wireName: "cable2",
        fromConnectorId: "c2",
        toConnectorId: "c3",
        pathType: "cable",
        length: 8,
        sleeving: "none"
      },
      {
        id: "run-1",
        fromConnectorId: "c1",
        toConnectorId: "c2",
        pathType: "wire",
        wirelistManaged: true,
        wireComponentId: "w-22",
        fromLocation: "J1 - 1",
        toLocation: "J2 - 1"
      }
    ],
    pinMappings: [],
    bundles: [],
    annotations: []
  };
}

describe("CableCanvas cable sections", () => {
  it("refreshes grouped strain relief options and excludes blank modules in frame slots", () => {
    const modulePart: LibraryComponentDto = { ...wirePart("module", "510160101", 0), category: "module", family: "iSeries", attributes: { pinCount: 1, pinIds: ["1"] } };
    const blank: LibraryComponentDto = { ...modulePart, id: "blank", partNumber: "BLANK", family: "Blank insert", description: "Blank module", attributes: { pinIds: [] } };
    const relief: LibraryComponentDto = { ...modulePart, id: "relief", category: "strain-relief", partNumber: "310123102", attributes: {} };
    const second: LibraryComponentDto = { ...relief, id: "second", partNumber: "310123103" };
    const relationships = [
      { parentPartId: modulePart.id, relationshipType: "STRAIN_RELIEF_ALLOWED", compatibleParts: [relief.partNumber, second.partNumber], targetPartIds: [relief.id, second.id], parentPositions: [], status: "allowed" },
      { parentPartId: blank.id, relationshipType: "STRAIN_RELIEF_ALLOWED", compatibleParts: [relief.partNumber], targetPartIds: [relief.id], parentPositions: [], status: "allowed" }
    ];
    const canvasSnapshot = { ...snapshot(), paths: [], connectors: [
      { id: "standalone", reference: "J1", partNumber: modulePart.partNumber, libraryComponentId: modulePart.id, pins: [] },
      { id: "frame", reference: "J2", pins: [], slots: [
        { slotId: "A", reference: "J2A", partNumber: modulePart.partNumber, libraryComponentId: modulePart.id, pins: [] },
        { slotId: "B", reference: "J2B", partNumber: blank.partNumber, libraryComponentId: blank.id, pins: [] }
      ] }
    ] };
    const props = { revisionId: "accessories", snapshot: canvasSnapshot, snapshotHash: "hash", connectorCatalog: [modulePart, blank], accessoryRelationships: relationships,
      quickAddConnectorAction: async () => ({ ok: true, connectorCatalog: [modulePart, blank] }) };
    const { rerender } = render(<CableCanvas {...props} strainReliefCatalog={[relief]} />);
    fireEvent.pointerDown(screen.getByRole("button", { name: "Connector J1" }));
    expect(within(screen.getByLabelText("Strain relief")).getByRole("option", { name: /^310123102/ })).toBeEnabled();
    rerender(<CableCanvas {...props} strainReliefCatalog={[relief, second]} />);
    expect(within(screen.getByLabelText("Strain relief")).getByRole("option", { name: /^310123103/ })).toBeEnabled();
    fireEvent.pointerDown(screen.getByRole("button", { name: "Frame J2" }));
    expect(within(screen.getByLabelText("Slot A strain relief")).getAllByRole("option")).toHaveLength(3);
    expect(screen.queryByLabelText("Slot B strain relief")).not.toBeInTheDocument();
  });

  it("offers a frame strain-relief plate once, for any modules installed in the frame", () => {
    const modulePart: LibraryComponentDto = { ...wirePart("module", "510160101", 0), category: "module", family: "iSeries", attributes: { pinCount: 1, pinIds: ["1"] } };
    const otherModule: LibraryComponentDto = { ...modulePart, id: "other-module", partNumber: "510160124", description: "Other module" };
    const frame: LibraryComponentDto = { ...modulePart, id: "prt-frame-310128101", category: "frame", partType: "RECEIVER", partNumber: "310128101", description: "i1 receiver", attributes: { slotIds: ["A", "B"] } };
    const otherFrame: LibraryComponentDto = { ...frame, id: "prt-frame-410123101", partNumber: "410123101", description: "iCon receiver" };
    const plate: LibraryComponentDto = { ...modulePart, id: "prt-strain-relief-310113531", category: "strain-relief", partNumber: "310113531", description: "Strain Relief Plate, Receiver/ITA, i1/D1", attributes: {} };
    const standoff: LibraryComponentDto = { ...plate, id: "prt-strain-relief-310113582", partNumber: "310113582", description: "Stand-off kit" };
    const relationships = [
      { parentPartId: frame.id, relationshipType: "STRAIN_RELIEF_PLATE", compatibleParts: [plate.partNumber], targetPartIds: [plate.id], parentPositions: [], status: "allowed" },
      { parentPartId: frame.id, relationshipType: "STRAIN_RELIEF_STANDOFF", compatibleParts: [standoff.partNumber], targetPartIds: [standoff.id], parentPositions: [], status: "review" }
    ];
    const canvasSnapshot = { ...snapshot(), paths: [], connectors: [
      { id: "frame", reference: "J1", partNumber: frame.partNumber, libraryComponentId: frame.id, pins: [], slots: [
        { slotId: "A", reference: "J1A", partNumber: modulePart.partNumber, libraryComponentId: modulePart.id, pins: [] },
        { slotId: "B", reference: "J1B", partNumber: otherModule.partNumber, libraryComponentId: otherModule.id, pins: [] }
      ] },
      { id: "other", reference: "J2", partNumber: otherFrame.partNumber, libraryComponentId: otherFrame.id, pins: [], slots: [
        { slotId: "A", reference: "J2A", partNumber: modulePart.partNumber, libraryComponentId: modulePart.id, pins: [] }
      ] }
    ] };
    render(<CableCanvas revisionId="frame-plate" snapshot={canvasSnapshot} snapshotHash="hash" connectorCatalog={[frame, otherFrame, modulePart, otherModule]} strainReliefCatalog={[plate, standoff]} accessoryRelationships={relationships} quickAddConnectorAction={async () => ({ ok: true, connectorCatalog: [frame, otherFrame, modulePart, otherModule] })} />);
    fireEvent.pointerDown(screen.getByRole("button", { name: "Frame J1" }));
    const frameRelief = screen.getByLabelText("Frame strain relief");
    expect(within(frameRelief).getByRole("option", { name: /^310113531/ })).toBeEnabled();
    expect(within(frameRelief).queryByRole("option", { name: /^310113582/ })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Slot A strain relief")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Slot B strain relief")).not.toBeInTheDocument();
    fireEvent.change(frameRelief, { target: { value: plate.id } });
    expect(frameRelief).toHaveValue(plate.id);
    fireEvent.pointerDown(screen.getByRole("button", { name: "Frame J2" }));
    expect(screen.queryByLabelText("Frame strain relief")).not.toBeInTheDocument();
    fireEvent.pointerDown(screen.getByRole("button", { name: "Frame J1" }));
    expect(screen.getByLabelText("Frame strain relief")).toHaveValue(plate.id);
  });

  it("does not offer a strain relief on an ITA frame that already includes a backshell", () => {
    const modulePart: LibraryComponentDto = { ...wirePart("module", "510160101", 0), category: "module", family: "iSeries", attributes: { pinCount: 1, pinIds: ["1"] } };
    const ita: LibraryComponentDto = { ...modulePart, id: "prt-frame-410128101", category: "frame", partType: "ITA", side: "ITA", partNumber: "410128101", description: "ITA, i1, w/ Protective Cover", attributes: { slotIds: ["A"] } };
    const plate: LibraryComponentDto = { ...modulePart, id: "prt-strain-relief-310113531", category: "strain-relief", partNumber: "310113531", description: "Strain Relief Plate, Receiver/ITA, i1/D1", attributes: {} };
    const relationships = [
      { parentPartId: ita.id, relationshipType: "STRAIN_RELIEF_PLATE", compatibleParts: [plate.partNumber], targetPartIds: [plate.id], parentPositions: [], status: "allowed" }
    ];
    const canvasSnapshot = { ...snapshot(), paths: [], connectors: [
      { id: "frame", reference: "J1", partNumber: ita.partNumber, libraryComponentId: ita.id, strainReliefLibraryComponentId: plate.id, strainReliefPartNumber: plate.partNumber, pins: [], slots: [
        { slotId: "A", reference: "J1A", partNumber: modulePart.partNumber, libraryComponentId: modulePart.id, pins: [] }
      ] }
    ] };
    render(<CableCanvas revisionId="ita-backshell" snapshot={canvasSnapshot} snapshotHash="hash" connectorCatalog={[ita, modulePart]} strainReliefCatalog={[plate]} accessoryRelationships={relationships} quickAddConnectorAction={async () => ({ ok: true, connectorCatalog: [ita, modulePart] })} />);
    fireEvent.pointerDown(screen.getByRole("button", { name: "Frame J1" }));
    expect(screen.queryByLabelText("Frame strain relief")).not.toBeInTheDocument();
    expect(screen.getByText("310113531 · incompatible strain relief")).toBeInTheDocument();
    expect(screen.queryByLabelText("Slot A strain relief")).not.toBeInTheDocument();
  });

  it("opens each frame module's SIM layout in a dialog while keeping previews in the module area", () => {
    const host: LibraryComponentDto = { id: "sim-host", category: "module", partType: "MODULE", electricalMode: "INSERT_HOST", partNumber: "SIM-HOST", family: "SIM", description: "SIM host", attributes: { simSlotCount: 2 }, isActive: true, isReviewed: true, stockStatus: "in_stock", createdByUserId: "u", createdAt: "2026-01-01", lastEditedByUserId: "u", lastEditedAt: "2026-01-01", updatedAt: "2026-01-01" };
    render(<CableCanvas revisionId="sim-disclosure" snapshot={{ ...snapshot(), paths: [], connectors: [{ id: "f", reference: "J1", partNumber: "FRAME", pins: [], slots: [
      { slotId: "A", reference: "J1A", partNumber: host.partNumber, libraryComponentId: host.id, pins: [], simInserts: [] },
      { slotId: "B", reference: "J1B", partNumber: host.partNumber, libraryComponentId: host.id, pins: [], simInserts: [] }
    ] }] }} snapshotHash="hash" connectorCatalog={[host]} quickAddConnectorAction={async () => ({ ok: true, connectorCatalog: [host] })} />);
    fireEvent.pointerDown(screen.getByRole("button", { name: "Frame J1" }));
    const modules = within(screen.getByRole("region", { name: "Frame modules" }));
    const first = modules.getByRole("button", { name: "Configure SIM inserts for J1A" });
    const second = modules.getByRole("button", { name: "Configure SIM inserts for J1B" });
    expect(within(first).getByRole("img", { name: "J1A SIM slot layout" })).toBeInTheDocument();
    expect(first).toHaveAttribute("aria-haspopup", "dialog");
    first.focus();
    fireEvent.click(first);
    const dialog = screen.getByRole("dialog", { name: "J1A · SIM inserts" });
    fireEvent.keyDown(window, { key: "Delete" });
    fireEvent.keyDown(window, { key: "z", ctrlKey: true });
    expect(screen.getByRole("button", { name: "Frame J1" })).toBeInTheDocument();
    expect(dialog).toBeVisible();
    expect(within(dialog).getByRole("region", { name: "J1A SIM slots" })).toBeVisible();
    expect(modules.queryByRole("region", { name: "J1A SIM slots" })).not.toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Done" }));
    expect(first).toHaveFocus();
    fireEvent.click(second);
    expect(screen.queryByRole("dialog", { name: "J1A · SIM inserts" })).not.toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "J1B · SIM inserts" })).toBeVisible();
  });
  it("creates separate connector and frame drafts and preserves their kind through undo and redo", () => {
    render(<CableCanvas revisionId="rev-separate-part-kinds" snapshot={{ ...snapshot(), connectors: [], paths: [] }} snapshotHash="hash" connectorCatalog={[]} quickAddConnectorAction={async () => ({ ok: true, connectorCatalog: [] })} />);
    fireEvent.click(screen.getByRole("button", { name: "Add frame" }));
    expect(screen.getByLabelText("Frame name")).toHaveValue("J1");
    expect(screen.getByRole("button", { name: "Define Frame" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Define Connector" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(screen.queryByRole("button", { name: "Frame J1" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Redo" }));
    expect(screen.getByRole("button", { name: "Frame J1" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Define Frame" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Add connector" }));
    expect(screen.getByLabelText("Connector name")).toHaveValue("J2");
    expect(screen.getByRole("button", { name: "Define Connector" })).toBeVisible();
    fireEvent.pointerDown(screen.getByRole("button", { name: "Frame J1" }));
    expect(screen.getByLabelText("Frame name")).toHaveValue("J1");
    expect(screen.getByRole("button", { name: "Define Frame" })).toBeVisible();
  });

  it("disables both create buttons in read-only mode", () => {
    render(<CableCanvas revisionId="rev-separate-read-only" snapshot={{ ...snapshot(), connectors: [], paths: [] }} snapshotHash="hash" connectorCatalog={[]} quickAddConnectorAction={async () => ({ ok: true, connectorCatalog: [] })} readOnly />);
    expect(screen.getByRole("button", { name: "Add connector" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Add frame" })).toBeDisabled();
  });

  it("centers compact section labels with accessible names and expandable diameter details", () => {
    const carriedDiameter = formatBundleDiameterLabel(bundleDiameterInches([0.062]));
    render(
      <CableCanvas
        revisionId="rev-cable-labels"
        snapshot={snapshot()}
        snapshotHash="hash"
        connectorCatalog={[]}
        wireCatalog={[wirePart("w-22", "M22759/16-22", 0.062)]}
        quickAddConnectorAction={async () => ({ ok: true, connectorCatalog: [] })}
        readOnly
      />
    );

    const carried = screen.getByTestId("cable-label-p1");
    const empty = screen.getByTestId("cable-label-p2");
    expect(carried).toHaveAccessibleName(
      formatCableSectionCanvasLabel({
        wireName: "section1",
        lengthInches: 24,
        sleeving: "expandable_sleeving",
        bundleDiameterIn: bundleDiameterInches([0.062])
      })
    );
    const summary = carried.querySelector(`.${styles.cableLabelSummary}`) as HTMLElement;
    expect(within(summary).getByText("24 in")).toBeInTheDocument();
    expect(summary).not.toHaveTextContent("expandable sleeving");
    expect(summary).not.toHaveTextContent("section1");
    expect(summary).not.toHaveTextContent("bundle dia");
    const details = carried.querySelector(`.${styles.cableLabelDetails}`) as HTMLElement;
    expect(within(details).getByText("section1")).toBeInTheDocument();
    expect(within(details).getByText("expandable sleeving")).toBeInTheDocument();
    expect(details).toHaveTextContent(carriedDiameter);
    expect(empty).toHaveAccessibleName("section2 - 8 in | no sleeving | bundle dia 0.001 in");
    expect(carried).toHaveStyle({ left: "180px", top: "68px" });
    expect(empty).toHaveStyle({ left: "380px", top: "128px" });
    expect(carried.className).toContain(styles.cableLabel);
    expect(carried.className).toContain(styles.cableLabelSelected);
    expect(empty.className).not.toContain(styles.cableLabelSelected);
    expect(canvasCss).toContain("transform: translate(-50%, -50%);");
    expect(canvasCss).toContain("background: rgba(255, 255, 255, 0.88);");
    expect(canvasCss).toContain("background: rgba(239, 246, 255, 0.94);");
    expect(canvasCss).toContain("stroke-width: 6;");
    expect(canvasCss).toContain("stroke-width: 8;");
    expect(canvasCss).toContain("stroke-width: 12;");
    expect(canvasCss).toContain("stroke-dasharray: 8 4;");
    expect(canvasCss).toContain("stroke-width: 16;");
    expect(canvasCss).toContain("stroke: #1e293b;");

    const sections = document.querySelectorAll("[data-cable-section]");
    expect(sections).toHaveLength(2);
    const expandable = sections[0]?.querySelectorAll("line");
    expect(expandable).toHaveLength(1);
    expect(expandable?.[0]?.getAttribute("x1")).toBe("80");
    expect(expandable?.[0]?.getAttribute("y1")).toBe("68");
    expect(expandable?.[0]?.getAttribute("x2")).toBe("280");
    expect(expandable?.[0]?.getAttribute("class")).toContain(styles.selectedLine);
    expect(expandable?.[0]?.getAttribute("class")).toContain(styles.sleevingExpandable);
    const expandableOutline = sections[0]?.querySelector("rect");
    expect(expandableOutline?.getAttribute("class")).toContain(styles.cableSleeveOutline);
    expect(expandableOutline?.getAttribute("class")).toContain(styles.cableSleeveOutlineSleeved);
    expect(expandableOutline?.getAttribute("class")).toContain(styles.selectedLine);
    expect(expandableOutline?.getAttribute("transform")).toBe("rotate(0 180 68)");
    expect(Number(expandableOutline?.getAttribute("width"))).toBeCloseTo(199);
    expect(Number(expandableOutline?.getAttribute("height"))).toBeCloseTo(15);
    const outlineNodes = sections[0]?.querySelectorAll("line, rect");
    expect(outlineNodes?.[outlineNodes.length - 1]?.tagName).toBe("rect");
    const plain = sections[1]?.querySelectorAll("line");
    expect(plain).toHaveLength(1);
    expect(plain?.[0]?.getAttribute("class")).toBeNull();
    const plainOutline = sections[1]?.querySelector("rect");
    expect(plainOutline?.getAttribute("class")).toContain(styles.cableSleeveOutline);
    expect(plainOutline?.getAttribute("class")).not.toContain(styles.cableSleeveOutlineSleeved);
    expect(canvasCss).toContain(".lines rect.cableSleeveOutline");
    expect(canvasCss).toContain(".lines rect.cableSleeveOutline.cableSleeveOutlineSleeved {\n  stroke: #64748b;");
    expect(canvasCss).toContain("fill: transparent;");
    expect(canvasCss).not.toContain("cableOutlineExpandable");
  });

  it("draws braid-under-sleeving cables as overlapping crosses at twice the thickness", () => {
    const braidSnapshot = snapshot();
    braidSnapshot.paths = [
      {
        id: "p-braid",
        wireName: "cable-braid",
        fromConnectorId: "c1",
        toConnectorId: "c2",
        pathType: "cable",
        length: 10,
        sleeving: "wire_braid_under_expandable_sleeving"
      }
    ];
    render(
      <CableCanvas
        revisionId="rev-cable-braid"
        snapshot={braidSnapshot}
        snapshotHash="hash"
        connectorCatalog={[]}
        quickAddConnectorAction={async () => ({ ok: true, connectorCatalog: [] })}
        readOnly
      />
    );

    const braidLines = [...document.querySelectorAll('[data-testid="cable-canvas"] svg line')].filter((line) =>
      line.getAttribute("class")?.includes(styles.sleevingBraid)
    );
    expect(braidLines.length).toBeGreaterThan(4);
    expect(braidLines.length % 2).toBe(0);
    expect(braidLines[0]?.getAttribute("class")).toContain(styles.selectedLine);
    const outlines = document.querySelectorAll("[data-cable-section] rect");
    expect(outlines).toHaveLength(1);
    expect(outlines[0]?.getAttribute("class")).toContain(styles.cableSleeveOutline);
    expect(outlines[0]?.getAttribute("class")).toContain(styles.cableSleeveOutlineSleeved);
    expect(outlines[0]?.getAttribute("class")).toContain(styles.selectedLine);
    expect(outlines[0]?.getAttribute("class")).not.toContain("cableOutline");
    const ys = braidLines.flatMap((line) => [Number(line.getAttribute("y1")), Number(line.getAttribute("y2"))]);
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(16);
  });

  it("keeps the length editor centered on the cable", () => {
    render(
      <CableCanvas
        revisionId="rev-cable-edit"
        snapshot={snapshot()}
        snapshotHash="hash"
        connectorCatalog={[]}
        wireCatalog={[wirePart("w-22", "M22759/16-22", 0.062)]}
        quickAddConnectorAction={async () => ({ ok: true, connectorCatalog: [] })}
      />
    );

    fireEvent.doubleClick(screen.getByTestId("cable-label-p2"));
    const input = screen.getByLabelText("Length in inches for section2");
    expect(input).toHaveStyle({ left: "380px", top: "128px" });
    expect(input).toHaveValue("8");
    expect(screen.queryByTestId("cable-label-p2")).not.toBeInTheDocument();
  });

  it("selects a keyboard-focused section before applying Delete", () => {
    render(
      <CableCanvas
        revisionId="rev-section-focus"
        snapshot={snapshot()}
        snapshotHash="hash"
        connectorCatalog={[]}
        quickAddConnectorAction={async () => ({ ok: true, connectorCatalog: [] })}
      />
    );
    fireEvent.focus(screen.getByTestId("cable-label-p2"));
    expect(screen.getByText("Selected: section2")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Delete" });
    expect(screen.queryByTestId("cable-label-p2")).not.toBeInTheDocument();
    expect(screen.getByTestId("cable-label-p1")).toBeInTheDocument();
  });

  it("hides the slot name field when a frame has one slot", () => {
    const frameSnapshot = snapshot();
    frameSnapshot.connectors = [
      {
        id: "c1",
        reference: "J1",
        partNumber: "FRAME-1",
        pins: [],
        location: { x: 20, y: 40 },
        slots: [{ slotId: "A", reference: "J1A", pins: [] }]
      },
      {
        id: "c2",
        reference: "J2",
        partNumber: "FRAME-2",
        pins: [],
        location: { x: 220, y: 40 },
        slots: [
          { slotId: "A", reference: "J2A", pins: [] },
          { slotId: "B", reference: "J2B", pins: [] }
        ]
      }
    ];
    render(
      <CableCanvas
        revisionId="rev-single-slot"
        snapshot={frameSnapshot}
        snapshotHash="hash"
        connectorCatalog={[]}
        quickAddConnectorAction={async () => ({ ok: true, connectorCatalog: [] })}
      />
    );

    fireEvent.pointerDown(screen.getByRole("button", { name: /J1/ }));
    expect(screen.queryByLabelText("Slot A module name")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Define slot A module" })).toBeInTheDocument();

    fireEvent.pointerDown(screen.getByRole("button", { name: /J2/ }));
    expect(screen.getByLabelText("Slot A module name")).toHaveValue("J2A");
    expect(screen.getByLabelText("Slot B module name")).toHaveValue("J2B");
  });

  it("adds a cable label, snaps and slides along a cable leg, auto-upgrades P/N on text growth, and caps at max capacity", () => {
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
      },
      {
        id: "prt-label-271904",
        category: "label",
        family: "Shrink",
        partNumber: "271904",
        description: "Shrink 0.069-0.187\"",
        isActive: true,
        isReviewed: true,
        stockStatus: "unknown",
        attributes: { labelStyle: "Shrink", fitDiameterMinIn: 0.069, fitDiameterMaxIn: 0.187, maxLines: 2, maxCharactersPerLine: 14 }
      },
      {
        id: "prt-label-269016",
        category: "label",
        family: "Zip tie",
        partNumber: "269016",
        description: "Zip tie 1-3.5\"",
        isActive: true,
        isReviewed: true,
        stockStatus: "unknown",
        attributes: { labelStyle: "Zip tie", fitDiameterMinIn: 1, fitDiameterMaxIn: 3.5, maxLines: 3, maxCharactersPerLine: 27 }
      }
    ];
    const wireCatalog: LibraryComponentDto[] = [wirePart("w-22", "W-086", 0.086)];
    const base = snapshot();
    // snapshot() already routes run-1 (w-22, 0.086 in OD) between c1 and c2 => bundle dia = 1.155 * 0.086 = 0.09933 in

    render(
      <CableCanvas
        revisionId="rev-cable-labels"
        snapshot={base}
        snapshotHash="hash"
        connectorCatalog={[]}
        wireCatalog={wireCatalog}
        labelCatalog={labelCatalog}
        quickAddConnectorAction={async () => ({ ok: true, connectorCatalog: [] })}
      />
    );

    const canvas = screen.getByTestId("cable-canvas");
    vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue({
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      width: 900,
      height: 450,
      right: 900,
      bottom: 450,
      toJSON: () => ({})
    });

    // Add label
    fireEvent.click(screen.getByRole("button", { name: "Add label" }));
    const marker = screen.getByTestId("cable-marker-lbl_canvas_1");
    expect(marker).toHaveAttribute("data-snapped-path", "");
    expect(screen.getByTestId("cable-label-editor")).toBeInTheDocument();

    // Drag onto p1 (segment runs horizontally at y = 68 from x = 80 to x = 280)
    fireEvent.pointerDown(marker, { clientX: 110, clientY: 52 });
    fireEvent.pointerMove(window, { clientX: 150, clientY: 72 });
    fireEvent.pointerUp(window);

    expect(marker).toHaveAttribute("data-snapped-path", "p1");
    expect(marker).toHaveAttribute("data-part-number", "424120");
    expect(screen.getByTestId("cable-label-part-number")).toHaveTextContent("Auto P/N: 424120 (Wraptor)");

    // Slide along p1 to x = 230
    const leftBeforeSlide = marker.style.left;
    fireEvent.pointerDown(marker, { clientX: 150, clientY: 68 });
    fireEvent.pointerMove(window, { clientX: 230, clientY: 68 });
    fireEvent.pointerUp(window);
    expect(marker).toHaveAttribute("data-snapped-path", "p1");
    expect(marker.style.left).not.toBe(leftBeforeSlide);

    // Typing <= 6 chars stays on 424120 and renders only the label text on the canvas
    const textarea = screen.getByLabelText("Label text");
    fireEvent.change(textarea, { target: { value: "CBL-01" } });
    expect(screen.getByTestId("cable-label-part-number")).toHaveTextContent("Auto P/N: 424120 (Wraptor)");
    expect(textarea).toHaveAttribute("data-wrap-columns", "6");
    expect(textarea.style.width).toBe("6.15ch");
    expect(marker).toHaveTextContent(/^CBL-01$/);
    expect(marker).not.toHaveTextContent(/424120|Wraptor|P\/N/);

    // Typing 7 chars upgrades to 424122 (3x9) and widens textarea wrap column to 9ch
    fireEvent.change(textarea, { target: { value: "CBL-01A" } });
    expect(screen.getByTestId("cable-label-part-number")).toHaveTextContent("Auto P/N: 424122 (Wraptor)");
    expect(textarea).toHaveAttribute("data-wrap-columns", "9");
    expect(textarea.style.width).toBe("9.15ch");

    // Typing 28 chars upgrades to 271904 (2x14 = 28, largest in this test catalog)
    fireEvent.change(textarea, { target: { value: "A".repeat(28) } });
    expect(screen.getByTestId("cable-label-part-number")).toHaveTextContent("Auto P/N: 271904 (Shrink)");
    expect(textarea).toHaveAttribute("data-wrap-columns", "14");
    expect(textarea.style.width).toBe("14.15ch");

    // Typing beyond largest fitting label (28 chars) is capped at 28 chars
    fireEvent.change(textarea, { target: { value: "A".repeat(40) } });
    expect(textarea).toHaveValue("A".repeat(28));

    // Optional style filter narrows to Wraptor only (caps/warns appropriately)
    fireEvent.change(screen.getByLabelText("Label style"), { target: { value: "Wraptor" } });
    expect(screen.getByTestId("cable-label-part-number")).toHaveTextContent("Auto P/N: 424122 (Wraptor)");
    expect(screen.getByText(/shorten text to fit/i)).toBeInTheDocument();

    // Shortening text back to "A1" resolves to 424120
    fireEvent.change(textarea, { target: { value: "A1" } });
    expect(screen.getByTestId("cable-label-part-number")).toHaveTextContent("Auto P/N: 424120 (Wraptor)");

    // Dragging onto diagonal p2 (no wirelist wires yet => 0.001 in starter diameter, ~31 deg)
    // rotates the label to match the cable AND still resolves a label P/N before wirelist is filled out
    fireEvent.pointerDown(marker, { clientX: 230, clientY: 68 });
    fireEvent.pointerMove(window, { clientX: 380, clientY: 128 });
    fireEvent.pointerUp(window);
    expect(marker).toHaveAttribute("data-snapped-path", "p2");
    expect(marker).toHaveAttribute("data-part-number", "424120");
    expect(marker).toHaveAttribute("data-angle-deg", "31");
    expect(marker.style.transform).toContain("rotate(");
  });
});
