import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { RevisionDto } from "@/lib/api";
import { WirelistGrid } from "./wirelist-grid";

afterEach(() => {
  cleanup();
});

const snapshot = {
  connectors: [{ id: "c1", reference: "J1", partNumber: "SAVED-1", pins: [] }],
  junctions: [],
  paths: [{
    id: "w1", pathType: "wire", wirelistManaged: true, runNumber: 1,
    fromConnectorId: "c1", toConnectorId: "", labelPartNumber: "LBL-1"
  }],
  pinMappings: [],
  bundles: [],
  annotations: []
} as RevisionDto["snapshot"];

function renderWirelist() {
  render(
    <WirelistGrid
      revisionId="rev-1"
      initialSnapshot={snapshot}
      initialSnapshotHash="hash"
      wireCatalog={[]}
      connectorCatalog={[]}
      importWirelistAction={async () => ({ ok: false })}
      exportWirelistAction={async () => ({ ok: false })}
      saveWirelistAction={async () => ({ ok: false })}
    />
  );
}

describe("WirelistDetailsSection", () => {
  it("opens and closes connector info and wirelist details independently", () => {
    renderWirelist();
    const connector = screen.getByRole("button", { name: "Show Connector Info" });
    const details = screen.getByRole("button", { name: "Wirelist Details" });
    expect(connector).toHaveAttribute("aria-expanded", "false");
    expect(details).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("heading", { name: "Connectors" })).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Columns counted" })).not.toBeInTheDocument();

    fireEvent.click(connector);
    expect(screen.getByRole("button", { name: "Hide Connector Info" })).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("SAVED-1")).toBeInTheDocument();

    fireEvent.click(details);
    expect(screen.getByRole("button", { name: "Hide Wirelist Details" })).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("heading", { name: "Connectors" })).toBeInTheDocument();
    expect(screen.getByTestId("columns-counted-labels")).toHaveTextContent("LBL-1");

    fireEvent.click(connector);
    expect(screen.queryByRole("heading", { name: "Connectors" })).not.toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Columns counted" })).toBeInTheDocument();
    fireEvent.click(details);
    expect(screen.queryByRole("region", { name: "Columns counted" })).not.toBeInTheDocument();
  });

  it("shares live counts with the toolbar shortcut", () => {
    renderWirelist();
    fireEvent.click(screen.getByRole("button", { name: "Columns counted" }));
    const details = screen.getByRole("button", { name: "Hide Wirelist Details" });
    fireEvent.change(document.querySelector('[data-cell-key="labelPartNumber"]')!, { target: { value: "LBL-2" } });
    expect(screen.getByTestId("columns-counted-labels")).toHaveTextContent("LBL-2");
    fireEvent.click(details);
    expect(screen.queryByTestId("wirelist-columns-counted")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Columns counted" })).toHaveAttribute("aria-pressed", "false");
  });
});
