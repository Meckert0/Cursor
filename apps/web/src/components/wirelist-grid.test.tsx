import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { LibraryComponentDto, RevisionDto } from "@/lib/api";
import { WirelistGrid } from "./wirelist-grid";
import styles from "./wirelist-grid.module.css";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  window.localStorage.clear();
});

function snapshot(): RevisionDto["snapshot"] {
  return {
    connectors: [
      {
        id: "c1",
        reference: "J1",
        partNumber: "MOD-1",
        pins: [{ id: "1", number: "1" }]
      }
    ],
    junctions: [],
    paths: [
      {
        id: "p1",
        runNumber: 1,
        wireName: "wire1",
        fromConnectorId: "c1",
        toConnectorId: "",
        pathType: "wire",
        wirelistManaged: true,
        fromLocation: "J1 - 1",
        toLocation: "GONE - 9"
      }
    ],
    pinMappings: [],
    bundles: [],
    annotations: []
  };
}

describe("WirelistGrid verifier", () => {
  it("explains wire diameter errors only on real runs while enabled and still autosaves", async () => {
    vi.useFakeTimers();
    const wire = (partNumber: string, attributes: LibraryComponentDto["attributes"]): LibraryComponentDto => ({
      id: partNumber, category: "wire", family: "Test", partNumber, description: partNumber,
      isActive: true, isReviewed: true, stockStatus: "unknown", attributes,
      createdByUserId: "test", createdAt: "", lastEditedByUserId: "test", lastEditedAt: "", updatedAt: ""
    });
    const save = vi.fn(async ({ snapshot }: { snapshot: RevisionDto["snapshot"] }) => ({ ok: true, snapshot }));
    render(
      <WirelistGrid
        revisionId="rev-diameter"
        initialSnapshot={snapshot()}
        initialSnapshotHash="hash"
        wireCatalog={[
          wire("GOOD", { overallDia: 0.056, patchcordCode: "022" }),
          wire("ZERO", { overallDia: 0 }),
          wire("MISSING", {}),
          wire("BAD", { overallDia: -1 })
        ]}
        connectorCatalog={[]}
        importWirelistAction={async () => ({ ok: false })}
        exportWirelistAction={async () => ({ ok: false })}
        saveWirelistAction={save}
      />
    );
    const [input, draft] = document.querySelectorAll<HTMLInputElement>('[data-cell-key="wirePartNumber"]');
    const cell = input.closest("td");
    const toggle = screen.getByRole("switch");
    expect(cell).not.toHaveAttribute("title");
    fireEvent.click(toggle);
    expect(cell).toHaveClass(styles.cellInvalid);
    expect(cell).toHaveAttribute("title", "No wire or patchcord is defined for this run.");
    expect(draft.closest("td")).not.toHaveAttribute("title");
    expect(draft.closest("td")).not.toHaveClass(styles.cellInvalid);

    for (const [value, reason] of [
      ["UNKNOWN", /not found/i],
      ["ZERO", /diameter is zero/i],
      ["MISSING", /no overall diameter/i],
      ["BAD", /positive number/i],
      ["7-101999202-024", /wire code 999/i]
    ] as const) {
      fireEvent.change(input, { target: { value } });
      expect(cell).toHaveClass(styles.cellInvalid);
      expect(cell?.title).toMatch(reason);
      expect(input).toHaveAccessibleDescription(reason);
    }
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(save).toHaveBeenCalledOnce();
    expect(save.mock.calls[0][0].snapshot.paths[0].wirePartNumber).toBe("7-101999202-024");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    fireEvent.click(toggle);
    expect(cell).not.toHaveClass(styles.cellInvalid);
    expect(cell).not.toHaveAttribute("title");
    fireEvent.click(toggle);
    expect(cell).toHaveClass(styles.cellInvalid);
    for (const value of ["7-101022202-024", "GOOD"]) {
      fireEvent.change(input, { target: { value } });
      expect(cell).not.toHaveClass(styles.cellInvalid);
      expect(cell).not.toHaveAttribute("title");
      expect(input).not.toHaveAttribute("aria-invalid");
    }
  });

  it("keeps typed locations and only flags them when the verifier is on", () => {
    render(
      <WirelistGrid
        revisionId="rev-wirelist"
        initialSnapshot={snapshot()}
        initialSnapshotHash="hash"
        wireCatalog={[]}
        connectorCatalog={[]}
        importWirelistAction={async () => ({ ok: false, error: "unused" })}
        exportWirelistAction={async () => ({ ok: false, error: "unused" })}
        saveWirelistAction={async () => ({ ok: false, error: "unused" })}
      />
    );

    const fromLocation = document.querySelector<HTMLInputElement>('[data-cell-key="fromLocation"]');
    const toLocation = document.querySelector<HTMLInputElement>('[data-cell-key="toLocation"]');
    expect(fromLocation).toHaveValue("J1 - 1");
    expect(toLocation).toHaveValue("GONE - 9");
    expect(fromLocation).not.toHaveAttribute("list");
    expect(toLocation).not.toHaveAttribute("list");
    expect(document.querySelector("datalist")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("switch"));
    expect(fromLocation).toHaveValue("J1 - 1");
    expect(toLocation).toHaveValue("GONE - 9");
    expect(fromLocation?.closest("td")).not.toHaveAttribute("title");
    expect(toLocation?.closest("td")).toHaveAttribute("title", "Connector name does not exist");
  });
});
