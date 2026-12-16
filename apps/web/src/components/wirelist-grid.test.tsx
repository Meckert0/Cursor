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

  it("checks lengths on hover without filling or clearing the cell on edits, blur or autosave", async () => {
    vi.useFakeTimers();
    const data = snapshot();
    data.connectors.push({ id: "c2", reference: "J2", pins: [{ id: "1", number: "1" }] });
    data.paths.push({ id: "section", pathType: "cable", fromConnectorId: "c1", toConnectorId: "c2", length: 12 });
    const save = vi.fn(async ({ snapshot }: { snapshot: RevisionDto["snapshot"] }) => ({ ok: true, snapshot }));
    render(
      <WirelistGrid
        revisionId="rev-length"
        initialSnapshot={data}
        initialSnapshotHash="hash"
        wireCatalog={[]}
        connectorCatalog={[{
          id: "f", category: "frame", family: "i1", side: "ITA", partNumber: "MOD-1", description: "",
          isActive: true, isReviewed: true, stockStatus: "unknown", attributes: {},
          createdByUserId: "test", createdAt: "", lastEditedByUserId: "test", lastEditedAt: "", updatedAt: ""
        }]}
        importWirelistAction={async () => ({ ok: false })}
        exportWirelistAction={async () => ({ ok: false })}
        saveWirelistAction={save}
      />
    );
    const [length, draft] = document.querySelectorAll<HTMLInputElement>('[data-cell-key="length"]');
    const cell = length.closest("td");
    const to = document.querySelector<HTMLInputElement>('[data-cell-key="toLocation"]')!;
    const toggle = screen.getByRole("switch");
    expect(length).toHaveValue("");
    fireEvent.change(to, { target: { value: "J2 - 1" } });
    expect(length).toHaveValue("");
    expect(cell).not.toHaveAttribute("title");
    fireEvent.click(toggle);
    expect(length).toHaveValue("");
    expect(cell).toHaveClass(styles.cellInvalid);
    expect(length).toHaveAccessibleDescription(/Expected 18 in/);
    expect(draft.closest("td")).not.toHaveAttribute("title");
    fireEvent.change(length, { target: { value: "18" } });
    expect(cell).toHaveClass(styles.cellValid);
    fireEvent.change(length, { target: { value: "20" } });
    expect(cell).toHaveClass(styles.cellInvalid);
    expect(length).toHaveAccessibleDescription(/Expected 18 in .*12 in on the canvas .*6 in for J1 i1 ITA/);
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(save.mock.calls[0][0].snapshot.paths[1].length).toBe(20);
    expect(save.mock.calls[0][0].snapshot.paths[1].lengthFromCanvas).toBeUndefined();
    fireEvent.change(to, { target: { value: "missing" } });
    expect(length).toHaveValue("20");
    expect(cell).toHaveClass(styles.cellPartial);
    expect(length).toHaveAccessibleDescription(/Both endpoints/);
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(cell).toHaveClass(styles.cellInvalid);
    fireEvent.change(length, { target: { value: "" } });
    expect(length).toHaveValue("");
    fireEvent.blur(length);
    expect(length).toHaveValue("");
    expect(cell).toHaveClass(styles.cellInvalid);
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(save.mock.calls[1][0].snapshot.paths[1].length).toBeUndefined();
    expect(length).toHaveValue("");
    fireEvent.paste(length, { clipboardData: { getData: () => "14" } });
    expect(length).toHaveValue("14");
    expect(cell).toHaveClass(styles.cellInvalid);
    fireEvent.click(toggle);
    expect(cell).not.toHaveClass(styles.cellInvalid);
    expect(cell).not.toHaveAttribute("title");
    expect(length).toHaveValue("14");
  });

  it("preserves a previously calculated length even when its route is missing", async () => {
    vi.useFakeTimers();
    const data = snapshot();
    data.paths[0] = { ...data.paths[0], length: 19, lengthFromCanvas: true };
    const save = vi.fn(async ({ snapshot }: { snapshot: RevisionDto["snapshot"] }) => ({ ok: true, snapshot }));
    render(
      <WirelistGrid
        revisionId="rev-saved-length"
        initialSnapshot={data}
        initialSnapshotHash="hash"
        wireCatalog={[]}
        connectorCatalog={[]}
        importWirelistAction={async () => ({ ok: false })}
        exportWirelistAction={async () => ({ ok: false })}
        saveWirelistAction={save}
      />
    );
    const length = screen.getByLabelText("Length (in) for run 1");
    expect(length).toHaveValue("19");
    fireEvent.click(screen.getByRole("switch"));
    expect(length.closest("td")).toHaveClass(styles.cellPartial);
    fireEvent.change(document.querySelector('[data-cell-key="notes"]')!, { target: { value: "Updated" } });
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(length).toHaveValue("19");
    expect(save.mock.calls[0][0].snapshot.paths[0].length).toBe(19);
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
