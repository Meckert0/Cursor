import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { LibraryComponentDto, RevisionDto } from "@/lib/api";
import { buildCableLabelCatalog } from "../../../../src/domain/label-catalog";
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

const wire = (partNumber: string, attributes: LibraryComponentDto["attributes"]): LibraryComponentDto => ({
  id: partNumber, category: "wire", family: "Test", partNumber, description: partNumber,
  isActive: true, isReviewed: true, stockStatus: "unknown", attributes,
  createdByUserId: "test", createdAt: "", lastEditedByUserId: "test", lastEditedAt: "", updatedAt: ""
});

const labelCatalog = buildCableLabelCatalog().map(label => ({
  ...wire(label.partNumber, { ...label.attributes }), id: label.id!, category: "label" as const, family: label.family
}));

describe("Wirelist User Assist controls", () => {
  it("only completes edited rows, keeps overrides, and saves a whole paste as one undo step", async () => {
    vi.useFakeTimers();
    const data = snapshot();
    data.connectors[0].libraryComponentId = "ita";
    data.connectors.push({ id: "c2", reference: "J2", partNumber: "MOD-2", libraryComponentId: "receiver", pins: [{ id: "1", number: "1" }] });
    data.paths[0].toLocation = "J2 - 1";
    data.paths.push({ id: "section", fromConnectorId: "c1", toConnectorId: "c2", pathType: "cable", length: 12 });
    const save = vi.fn(async ({ snapshot }: { snapshot: RevisionDto["snapshot"] }) => ({ ok: true, snapshot }));
    const props = {
      revisionId: "assist", initialSnapshot: data, initialSnapshotHash: "hash",
      labelCatalog,
      wireCatalog: [
        wire("021310", { awg: "20", color: "White", patchcordCode: "920", overallDia: 0.062 }),
        wire("021800", { awg: "24", color: "White", patchcordCode: "924", overallDia: 0.049 })
      ],
      connectorCatalog: [],
      contactCatalog: ["103", "104"].map(code => ({
        ...wire("C-" + code, { contactCode: code, acceptedGauges: ["20", "24"] }), category: "contact" as const
      })),
      moduleContactCompat: [
        { modulePartId: "ita", contactPartId: "C-103", status: "allowed" as const },
        { modulePartId: "receiver", contactPartId: "C-104", status: "allowed" as const }
      ],
      importWirelistAction: async () => ({ ok: false }), exportWirelistAction: async () => ({ ok: false }),
      saveWirelistAction: save
    };
    const view = render(<WirelistGrid {...props} />);
    const toggle = screen.getByRole("switch", { name: "User Assist" });
    const instructions = /Enter location|Autofilled/;
    const first = screen.getByLabelText("Wire/Patchcord P/N for run 1");
    const field = (key: string, index = 0) => document.querySelectorAll<HTMLInputElement>('[data-cell-key="' + key + '"]')[index];
    expect(toggle).not.toBeChecked();
    expect(screen.queryByText(instructions)).not.toBeInTheDocument();
    fireEvent.click(toggle);
    const table = first.closest("table")!;
    const hints = [table.tHead!.rows[1], table.tFoot!.rows[0]];
    const headers = Array.from(table.tHead!.rows[0].cells);
    expect(table.tHead!.rows[0]).not.toHaveTextContent(instructions);
    for (const row of hints) {
      expect(row.cells).toHaveLength(headers.length);
      expect(row.querySelector("input")).toBeNull();
      headers.forEach((header, index) => {
        const label = header.textContent ?? "";
        const hint = row.cells[index].textContent;
        if (/^(From|To) Location/.test(label)) expect(hint).toBe("Enter location");
        else if (/^(From Contact|To Contact|Wire\/Patchcord|Length|Wire Color)/.test(label)) expect(hint).toBe("Autofilled");
        else if (label === "Label P/N") expect(hint).toBe("Autofilled\nwith label text");
        else if (label === "Label Text") expect(hint).toBe("Up to 2 lines\nShift+Enter");
        else if (label === "Wire AWG") expect(hint).toBe("Autofilled\n[Largest]");
        else expect(hint).toBe("");
      });
    }
    expect(first).toHaveValue("");
    expect(first.closest("tr")?.querySelectorAll("." + styles.cellAssisted)).toHaveLength(8);
    await act(() => vi.advanceTimersByTimeAsync(900));
    expect(save).not.toHaveBeenCalled();

    fireEvent.change(field("toLocation"), { target: { value: "J2-1" } });
    expect(first.getAttribute("title")).toBeNull();
    expect(first).toHaveValue("7-103920104-012");
    expect(field("labelPartNumber")).toHaveValue("");
    fireEvent.change(field("labelText"), { target: { value: "A" } });
    expect(field("labelPartNumber")).toHaveValue("424120");
    expect(field("fromContact")).toHaveValue("(C-103)");
    expect(field("fromContact").closest("td")).toHaveClass(styles.cellNonBomContact);
    expect(field("length")).toHaveValue("-");
    fireEvent.click(screen.getByRole("switch", { name: "Verifier Toggle" }));
    expect(first.closest("td")).toHaveClass(styles.cellValid);
    expect(field("fromContact").closest("td")).toHaveClass(styles.cellValid);
    expect(field("toContact").closest("td")).toHaveClass(styles.cellValid);
    expect(field("toContact")).toHaveAccessibleDescription(/Pass — Contact is compatible/);
    fireEvent.change(field("wireAwg"), { target: { value: "24 AWG" } });
    expect(first).toHaveValue("7-103924104-012");
    fireEvent.change(field("fromLocation"), { target: { value: "J1-1" } });
    expect(field("wireAwg")).toHaveValue("24 AWG");

    fireEvent.click(screen.getByRole("button", { name: "AWG preference" }));
    expect(screen.getByRole("radio", { name: /Largest/ })).toBeChecked();
    fireEvent.click(screen.getByRole("radio", { name: /Smallest/ }));
    for (const row of hints) expect(row.textContent).toContain("Autofilled\n[Smallest]");
    expect(window.localStorage.getItem("wirelist-awg-preference")).toBe("smallest");
    fireEvent.paste(field("fromLocation", 1), { clipboardData: { getData: () => [
      ["J1-1", "", "", "", "", "", "", "", "J2-1"],
      ["J1-1", "", "", "20", "", "", "", "", "J2-1"]
    ].map(line => line.join("\t")).join("\n") } });
    expect(field("wirePartNumber", 1)).toHaveValue("7-103924104-012");
    expect(field("wirePartNumber", 2)).toHaveValue("7-103920104-012");
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(field("wirePartNumber", 1)).toHaveValue("");
    expect(field("wirePartNumber", 2)).toBeUndefined();
    fireEvent.click(screen.getByRole("button", { name: "Redo" }));
    fireEvent.click(toggle);
    expect(screen.queryByText(instructions)).not.toBeInTheDocument();
    expect(table.tHead!.rows).toHaveLength(1);
    expect(table.tFoot).toBeNull();
    expect(field("wirePartNumber", 2)).toHaveValue("7-103920104-012");
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(save).toHaveBeenCalledOnce();
    const saved = save.mock.calls[0][0].snapshot;
    expect(saved.paths[1].assistedFields).not.toContain("wireAwg");
    expect(saved.paths[1].wireLengthText).toBe("-");
    expect(saved.paths[1].labelComponentId).toBe(labelCatalog.find(label => label.partNumber === "424120")?.id);
    view.unmount();
    render(<WirelistGrid {...props} initialSnapshot={saved} />);
    expect(screen.getByRole("switch", { name: "User Assist" })).not.toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "AWG preference" }));
    expect(screen.getByRole("radio", { name: /Smallest/ })).toBeChecked();
    expect(field("wireAwg")).toHaveValue("24 AWG");
  });
});

describe("Wirelist wrap labels", () => {
  function setup(data = snapshot()) {
    const save = vi.fn(async ({ snapshot }: { snapshot: RevisionDto["snapshot"] }) => ({ ok: true, snapshot }));
    render(<WirelistGrid
      revisionId="labels" initialSnapshot={data} initialSnapshotHash="hash" labelCatalog={labelCatalog}
      wireCatalog={[
        wire("SMALL", { overallDia: 0.141, awg: "24" }), wire("LARGE", { overallDia: 0.142, awg: "20" }),
        wire("FINE", { overallDia: 0.06, awg: "28", patchcordCode: "928" }),
        wire("THIN", { overallDia: 0.033 }), wire("HUGE", { overallDia: 2 }), wire("UNKNOWN", {})
      ]}
      connectorCatalog={[]}
      importWirelistAction={async () => ({ ok: false })} exportWirelistAction={async () => ({ ok: false })}
      saveWirelistAction={save}
    />);
    return {
      save,
      assist: screen.getByRole("switch", { name: "User Assist" }),
      verifier: screen.getByRole("switch", { name: "Verifier Toggle" }),
      part: screen.getByLabelText("Label P/N for run 1"),
      text: screen.getByLabelText("Label Text for run 1"),
      wirePart: screen.getByLabelText("Wire/Patchcord P/N for run 1")
    };
  }

  it("selects a label on the first marking, wraps and saves only two printable lines", async () => {
    vi.useFakeTimers();
    const data = snapshot();
    data.paths[0].wirePartNumber = "LARGE";
    const { assist, verifier, part, text, save } = setup(data);
    fireEvent.click(assist);
    fireEvent.change(text, { target: { value: " " } });
    expect(part).toHaveValue("");
    fireEvent.change(text, { target: { value: "1" } });
    expect(part).toHaveValue("424122");
    expect(text).toHaveAttribute("title", "2 lines, 9 characters per line");
    fireEvent.change(text, { target: { value: "123456789A" } });
    expect(text).toHaveValue("123456789\nA");
    fireEvent.change(text, { target: { value: "123456789\nABCDEFGHIJ" } });
    expect(text).toHaveValue("123456789\nABCDEFGHI");
    fireEvent.click(verifier);
    expect(part.closest("td")).toHaveClass(styles.cellValid);
    expect(text.closest("td")).toHaveClass(styles.cellValid);
    await act(() => vi.advanceTimersByTimeAsync(900));
    expect(save.mock.calls[0][0].snapshot.paths[0]).toMatchObject({
      labelPartNumber: "424122", labelText: "123456789\nABCDEFGHI"
    });
  });

  it("keeps a pending marking until a wire with a known diameter is supplied", () => {
    const { assist, part, text, wirePart } = setup();
    fireEvent.click(assist);
    fireEvent.change(text, { target: { value: "TOP" } });
    expect(part).toHaveValue("");
    expect(part).toHaveAttribute("title", "Wire diameter needed");
    fireEvent.change(wirePart, { target: { value: "HUGE" } });
    expect(part).toHaveAttribute("title", "No matching wrap label");
    fireEvent.change(wirePart, { target: { value: "SMALL" } });
    expect(part).toHaveValue("424120");
    expect(text).toHaveValue("TOP");
    fireEvent.change(text, { target: { value: "TOPLONG" } });
    expect(text).toHaveValue("TOPLON");
  });

  it("limits new text, preserves saved overflow and checks text separately from diameter", () => {
    const data = snapshot();
    Object.assign(data.paths[0], { labelText: "KEEP THIS TEXT", wirePartNumber: "LARGE" });
    const { assist, verifier, part, text, wirePart } = setup(data);
    fireEvent.click(assist);
    expect(part).toHaveValue("");
    expect(part).not.toHaveAttribute("placeholder");
    fireEvent.change(wirePart, { target: { value: "SMALL" } });
    expect(part).toHaveValue("424120");
    expect(text).toHaveValue("KEEP THIS TEXT");
    fireEvent.click(verifier);
    expect(part.closest("td")).toHaveClass(styles.cellValid);
    expect(text.closest("td")).toHaveClass(styles.cellInvalid);
    expect(text).toHaveAttribute("title", expect.stringContaining("1 line, 6 characters maximum"));
    fireEvent.change(text, { target: { value: "KEEP THIS TEXT!" } });
    expect(text).toHaveValue("KEEP THIS TEXT");
    fireEvent.change(text, { target: { value: "KEEP THIS" } });
    expect(text).toHaveValue("KEEP THIS");
    fireEvent.change(text, { target: { value: "ABC123" } });
    fireEvent.change(text, { target: { value: "ABCX123" } });
    expect(text).toHaveValue("ABC123");
    expect(text.closest("td")).toHaveClass(styles.cellValid);
    fireEvent.change(wirePart, { target: { value: "LARGE" } });
    expect(part).toHaveValue("424120");
    expect(part.closest("td")).toHaveClass(styles.cellInvalid);
    expect(text.closest("td")).toHaveClass(styles.cellValid);
    fireEvent.change(part, { target: { value: "424122" } });
    expect(part.closest("td")).toHaveClass(styles.cellValid);
    fireEvent.change(text, { target: { value: "X".repeat(19) } });
    expect(text).toHaveValue("XXXXXXXXX\nXXXXXXXXX");
    expect(text).toHaveAttribute("title", expect.stringContaining("2 lines, 9 characters per line"));
    expect(text.closest("td")).toHaveClass(styles.cellValid);
    fireEvent.change(wirePart, { target: { value: "UNKNOWN" } });
    expect(part.closest("td")).toHaveClass(styles.cellPartial);
    fireEvent.click(assist);
    fireEvent.change(text, { target: { value: "A".repeat(19) } });
    expect(text).toHaveValue("A".repeat(19));
    expect(text.closest("td")).toHaveClass(styles.cellInvalid);
    fireEvent.change(part, { target: { value: "271903" } });
    expect(part.closest("td")).toHaveClass(styles.cellInvalid);
    expect(text.closest("td")).toHaveClass(styles.cellPartial);
  });

  it("keeps both saved lines when a change to 26 AWG makes the second line invalid", async () => {
    vi.useFakeTimers();
    const data = snapshot();
    Object.assign(data.paths[0], { labelPartNumber: "271859", labelText: "ABC\nDEF", wireAwg: "24 AWG", wirePartNumber: "SMALL" });
    const { assist, verifier, part, text, save } = setup(data);
    fireEvent.click(verifier);
    expect(part.closest("td")).toHaveClass(styles.cellValid);
    expect(text.closest("td")).toHaveClass(styles.cellValid);
    fireEvent.click(assist);
    fireEvent.change(text, { target: { value: "ABC\nDEF\nGHI" } });
    expect(text).toHaveValue("ABC\nDEF");
    const gauge = screen.getByLabelText("Wire AWG for run 1");
    fireEvent.change(gauge, { target: { value: "26AWG" } });
    expect(part).toHaveValue("271859");
    expect(text).toHaveValue("ABC\nDEF");
    expect(text.closest("td")).toHaveClass(styles.cellInvalid);
    await act(() => vi.advanceTimersByTimeAsync(900));
    expect(save.mock.calls[0][0].snapshot.paths[0].labelText).toBe("ABC\nDEF");
    fireEvent.change(gauge, { target: { value: "25" } });
    expect(text.closest("td")).toHaveClass(styles.cellValid);
  });

  it.each([
    ["26", "SMALL"], ["AWG 28", "SMALL"], ["30 AWG", "SMALL"], ["32", "SMALL"],
    ["", "FINE"], ["", "7-103928104-012"]
  ])("limits thin wire markings to one line for gauge '%s' and part %s", (wireAwg, wirePartNumber) => {
    const data = snapshot();
    Object.assign(data.paths[0], { labelPartNumber: "271859", wireAwg, wirePartNumber });
    const { assist, verifier, text } = setup(data);
    fireEvent.click(assist);
    fireEvent.click(verifier);
    fireEvent.change(text, { target: { value: "A\nB" } });
    expect(text).toHaveValue("A");
    fireEvent.change(text, { target: { value: "A".repeat(21) } });
    expect(text).toHaveValue("A".repeat(20));
    expect(text.closest("td")).toHaveClass(styles.cellValid);
    expect(text).toHaveAttribute("title", expect.stringContaining("1 line, 20 characters maximum"));
  });

  it("uses only wrap labels on paste, respects markers and supplied parts, and undoes the whole edit", () => {
    const data = snapshot();
    Object.assign(data.paths[0], { labelPartNumber: "271859", labelText: "ORIGINAL MARKING" });
    const { assist, verifier, part, text, wirePart } = setup(data);
    fireEvent.click(assist);
    fireEvent.click(verifier);
    const paste = [
      ["SMALL", "", ""], ["SMALL", "", "1234567"], ["LARGE", "", "X".repeat(28)],
      ["THIN", "", "A"], ["HUGE", "", "B"], ["UNKNOWN", "", "C"],
      ["SMALL", "N/A", "D"], ["LARGE", "-", "E"], ["SMALL", "271859", "LONGER MARKING"]
    ].map(([pn, label, marking]) => [pn, "", "", "", "", "", "", label, marking].join("\t")).join("\n");
    fireEvent.paste(wirePart, { clipboardData: { getData: () => paste } });
    expect(part).toHaveValue("271859");
    expect(text).toHaveValue("ORIGINAL MARKING");
    expect(screen.getByLabelText("Label Text for run 2")).toHaveValue("123456");
    expect(screen.getByLabelText("Label Text for run 3")).toHaveValue("XXXXXXXXX\nXXXXXXXXX");
    expect(screen.getByLabelText("Label Text for run 9")).toHaveValue("LONGER MARKING");
    const parts = ["271859", "424120", "424122", "271859", "", "", "N/A", "-", "271859"];
    parts.forEach((pn, i) => expect(screen.getByLabelText(`Label P/N for run ${i + 1}`)).toHaveValue(pn));
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(wirePart).toHaveValue("");
    expect(screen.queryByLabelText("Label P/N for run 3")).not.toBeInTheDocument();
  });
});

describe("WirelistGrid verifier", () => {
  it("shades only complete parenthesized contacts on ordinary runs with both toggles off", () => {
    render(
      <WirelistGrid
        revisionId="rev-non-bom" initialSnapshot={snapshot()} initialSnapshotHash="hash"
        wireCatalog={[]} connectorCatalog={[]}
        importWirelistAction={async () => ({ ok: false })} exportWirelistAction={async () => ({ ok: false })}
        saveWirelistAction={async () => ({ ok: false })}
      />
    );
    const from = screen.getByLabelText("From Contact for run 1");
    const to = screen.getByLabelText("To Contact for run 1");
    fireEvent.change(from, { target: { value: " (610115131CMA) " } });
    expect(from.closest("td")).toHaveClass(styles.cellNonBomContact);
    expect(from).toHaveAccessibleDescription(/exclude this contact from the BOM/);
    expect(to.closest("td")).not.toHaveClass(styles.cellNonBomContact);
    fireEvent.paste(to, { clipboardData: { getData: () => "(610116127CMA)" } });
    expect(to.closest("td")).toHaveClass(styles.cellNonBomContact);
    for (const value of ["610115131CMA", "(610115131CMA", "()", "( )", ""]) {
      fireEvent.change(from, { target: { value } });
      expect(from.closest("td")).not.toHaveClass(styles.cellNonBomContact);
      expect(from).not.toHaveAttribute("title");
    }
    expect(to.closest("td")).toHaveClass(styles.cellNonBomContact);
  });

  it("requires parentheses only at included patchcord ends and preserves the existing contact checks", async () => {
    vi.useFakeTimers();
    const data = snapshot();
    data.connectors[0].libraryComponentId = "ita";
    data.connectors.push({ id: "c2", reference: "J2", libraryComponentId: "rcv", pins: [{ id: "1", number: "1" }] });
    Object.assign(data.paths[0], {
      toLocation: "J2 - 1", wirePartNumber: "7-103920104-012", fromContact: "610110108", toContact: "(610110101)"
    });
    const save = vi.fn(async ({ snapshot }: { snapshot: RevisionDto["snapshot"] }) => ({ ok: true, snapshot }));
    render(
      <WirelistGrid
        revisionId="rev-included-contacts" initialSnapshot={data} initialSnapshotHash="hash"
        wireCatalog={[]} connectorCatalog={[]}
        contactCatalog={["610110108", "610110101"].map(part => ({ ...wire(part, {}), category: "contact" }))}
        moduleContactCompat={[
          { modulePartId: "ita", contactPartId: "610110108", status: "allowed" },
          { modulePartId: "rcv", contactPartId: "610110101", status: "allowed" },
          { modulePartId: "rcv", contactPartId: "610110108", status: "forbidden" }
        ]}
        importWirelistAction={async () => ({ ok: false })} exportWirelistAction={async () => ({ ok: false })}
        saveWirelistAction={save}
      />
    );
    const toggle = screen.getByRole("switch", { name: "Verifier Toggle" });
    const part = screen.getByLabelText("Wire/Patchcord P/N for run 1");
    const from = screen.getByLabelText("From Contact for run 1");
    const to = screen.getByLabelText("To Contact for run 1");
    const change = (input: HTMLElement, value: string) => fireEvent.change(input, { target: { value } });
    expect(from).not.toHaveAttribute("title");
    expect(to.closest("td")).toHaveClass(styles.cellNonBomContact);
    fireEvent.click(toggle);
    expect(from.closest("td")).toHaveClass(styles.cellInvalid);
    expect(from).toHaveAccessibleDescription(/Pass — Contact is compatible\nFail — .*103.*parentheses.*BOM/);
    expect(from).toHaveValue("610110108");
    expect(to.closest("td")).toHaveClass(styles.cellValid);
    expect(to).toHaveAccessibleDescription(/Pass — Parentheses/);
    expect(screen.getByLabelText("From Contact for run 2")).not.toHaveAttribute("title");
    fireEvent.click(toggle);
    expect(to.closest("td")).toHaveClass(styles.cellNonBomContact);
    expect(to).toHaveAccessibleDescription(/exclude this contact from the BOM/);
    expect(to).toHaveValue("(610110101)");
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(save).not.toHaveBeenCalled();

    fireEvent.click(toggle);
    change(from, " (610110108) ");
    expect(from.closest("td")).toHaveClass(styles.cellValid);
    change(to, "(610110108)");
    expect(to.closest("td")).toHaveClass(styles.cellInvalid);
    expect(to).toHaveAccessibleDescription(/Fail — Contact is not compatible.*\nPass — Parentheses/);
    for (const value of ["610110101", "(610110101", "()", "( )", ""]) {
      change(to, value);
      expect(to).toHaveAttribute("aria-invalid", "true");
      expect(to).toHaveAccessibleDescription(/Fail — .*104.*parentheses/);
    }
    change(part, "(7-103920000-012)");
    expect(to.closest("td")).not.toHaveClass(styles.cellInvalid);
    expect(to).not.toHaveAttribute("title");
    change(to, "610110101");
    expect(to.closest("td")).toHaveClass(styles.cellValid);
    change(from, "610110108");
    expect(from).toHaveAttribute("aria-invalid", "true");
    change(part, "7-000920104-012");
    expect(from.closest("td")).toHaveClass(styles.cellValid);
    expect(to).toHaveAttribute("aria-invalid", "true");
    change(part, "7-000920000-012");
    expect(to.closest("td")).toHaveClass(styles.cellValid);
    change(to, "UNKNOWN");
    expect(to).toHaveAccessibleDescription(/Fail — Contact part number not found/);
    change(part, "7-103920104-012");
    fireEvent.click(toggle);
    expect(from).not.toHaveAttribute("aria-invalid");
    expect(to).not.toHaveAttribute("title");
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(save.mock.calls[0][0].snapshot.paths[0]).toMatchObject({ fromContact: "610110108", toContact: "UNKNOWN" });
  });

  it("explains wire diameter errors only on real runs while enabled and still autosaves", async () => {
    vi.useFakeTimers();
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
    const toggle = screen.getByRole("switch", { name: "Verifier Toggle" });
    expect(cell).not.toHaveAttribute("title");
    fireEvent.click(toggle);
    expect(cell).toHaveClass(styles.cellInvalid);
    expect(cell).toHaveAttribute("title", "Fail — Diameter unavailable. No wire or patchcord is defined for this run.");
    expect(draft.closest("td")).not.toHaveAttribute("title");
    expect(draft.closest("td")).not.toHaveClass(styles.cellInvalid);

    for (const [value, reason] of [
      ["UNKNOWN", /not found/i],
      ["ZERO", /diameter 0 in/i],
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
      expect(cell?.title).toMatch(/Pass — Diameter 0.056 in/);
      if (value.startsWith("7-")) {
        expect(cell).toHaveClass(styles.cellPartial);
        expect(cell?.title).toMatch(/Unchecked — Length 24 in.*Both endpoints/);
      } else {
        expect(cell).toHaveClass(styles.cellValid);
      }
      expect(input).not.toHaveAttribute("aria-invalid");
    }
  });

  it("checks the entered AWG against the wire or patchcord code without changing the run", async () => {
    vi.useFakeTimers();
    const data = snapshot();
    data.paths[0] = { ...data.paths[0], wireComponentId: "WIRE-18", wirePartNumber: "7-101489202-024", wireAwg: "18" };
    const save = vi.fn(async ({ snapshot }: { snapshot: RevisionDto["snapshot"] }) => ({ ok: true, snapshot }));
    render(
      <WirelistGrid
        revisionId="rev-awg"
        initialSnapshot={data}
        initialSnapshotHash="hash"
        wireCatalog={[
          wire("WIRE-18", { awg: "18", overallDia: 0.074 }),
          wire("133025", { awg: "22", patchcordCode: "489", overallDia: 0.112 }),
          wire("038037", { awg: "22 AWG", patchcordCode: "022", overallDia: 0 }),
          wire("036600", { cableDesignation: "RG-316", patchcordCode: "116" }),
          wire("UNKNOWN-GAUGE", { overallDia: 0.056 }),
          wire("DUP-A", { awg: "20", patchcordCode: "999" }),
          wire("DUP-B", { awg: "22", patchcordCode: "999" })
        ]}
        connectorCatalog={[]}
        importWirelistAction={async () => ({ ok: false })}
        exportWirelistAction={async () => ({ ok: false })}
        saveWirelistAction={save}
      />
    );
    const awg = screen.getByLabelText("Wire AWG for run 1");
    const cell = awg.closest("td")!;
    const part = screen.getByLabelText("Wire/Patchcord P/N for run 1");
    const toggle = screen.getByRole("switch", { name: "Verifier Toggle" });
    expect(cell).not.toHaveAttribute("title");
    fireEvent.click(toggle);
    expect(cell).toHaveClass(styles.cellInvalid);
    expect(awg).toHaveAttribute("aria-invalid", "true");
    expect(awg).toHaveAccessibleDescription(/Fail — Wire AWG is 18. Expected 22 for wire 133025 .*wire code 489/);
    expect(awg).toHaveValue("18");
    expect(screen.getByLabelText("Wire AWG for run 2").closest("td")).not.toHaveAttribute("title");
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(save).not.toHaveBeenCalled();

    for (const value of ["22", "22 AWG", " awg 22 "]) {
      fireEvent.change(awg, { target: { value } });
      expect(cell).toHaveClass(styles.cellValid);
      expect(awg).toHaveAccessibleDescription(/Pass — Wire AWG/);
      expect(awg).not.toHaveAttribute("aria-invalid");
    }
    fireEvent.change(part, { target: { value: "(7-101022202-024)" } });
    expect(cell).toHaveClass(styles.cellValid);
    expect(part).toHaveAccessibleDescription(/Fail — Diameter 0 in/);
    fireEvent.change(part, { target: { value: "wire-18" } });
    expect(cell).toHaveClass(styles.cellInvalid);
    expect(cell.title).toContain("Expected 18 for wire WIRE-18");
    fireEvent.change(awg, { target: { value: "" } });
    expect(cell).toHaveClass(styles.cellInvalid);
    expect(cell.title).toContain("Wire AWG is blank");
    fireEvent.change(awg, { target: { value: "18" } });
    expect(cell).toHaveClass(styles.cellValid);

    for (const [value, reason] of [
      ["UNKNOWN-GAUGE", /No AWG or cable designation/],
      ["MISSING", /not found/],
      ["7-101998202-024", /No wire matches patchcord wire code 998/],
      ["7-101999202-024", /More than one wire matches patchcord wire code 999/]
    ] as const) {
      fireEvent.change(part, { target: { value } });
      expect(cell).toHaveClass(styles.cellPartial);
      expect(awg).toHaveAccessibleDescription(reason);
      expect(awg).not.toHaveAttribute("aria-invalid");
    }
    fireEvent.change(part, { target: { value: "7-101116202-024" } });
    expect(cell).toHaveClass(styles.cellInvalid);
    expect(cell.title).toContain("Expected RG-316");
    fireEvent.change(awg, { target: { value: "rg316" } });
    expect(cell).toHaveClass(styles.cellValid);
    fireEvent.click(toggle);
    expect(cell.className).toBe("");
    expect(cell).not.toHaveAttribute("title");
    expect(awg).not.toHaveAttribute("title");
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(save.mock.calls[0][0].snapshot.paths[0].wireAwg).toBe("rg316");
  });

  it("checks Wire Color for bulk wire and patchcords without editing the value", async () => {
    vi.useFakeTimers();
    const data = snapshot();
    Object.assign(data.paths[0], {
      wireComponentId: "BULK", wirePartNumber: "7-000489202-024", wireColor: "White", wireAwg: "22"
    });
    const save = vi.fn(async ({ snapshot }: { snapshot: RevisionDto["snapshot"] }) => ({ ok: true, snapshot }));
    render(
      <WirelistGrid
        revisionId="rev-color" initialSnapshot={data} initialSnapshotHash="hash"
        wireCatalog={[
          wire("BULK", { color: "White", overallDia: 0.056 }),
          wire("133025", { color: "White/Black", awg: "22", patchcordCode: "489", overallDia: 0.112 }),
          wire("888177", { color: "White/White-Blue", patchcordCode: "492", overallDia: 0 }),
          wire("NO-COLOR", { color: " " }),
          wire("DUP-A", { color: "White", patchcordCode: "999" }),
          wire("DUP-B", { color: "Black", patchcordCode: "999" })
        ]}
        connectorCatalog={[]}
        importWirelistAction={async () => ({ ok: false })} exportWirelistAction={async () => ({ ok: false })}
        saveWirelistAction={save}
      />
    );
    const color = screen.getByLabelText("Wire Color for run 1");
    const cell = color.closest("td")!;
    const part = screen.getByLabelText("Wire/Patchcord P/N for run 1");
    const toggle = screen.getByRole("switch", { name: "Verifier Toggle" });
    const change = (input: HTMLElement, value: string) => fireEvent.change(input, { target: { value } });
    expect(cell).not.toHaveAttribute("title");
    fireEvent.click(toggle);
    expect(cell).toHaveClass(styles.cellInvalid);
    expect(color).toHaveAttribute("aria-invalid", "true");
    expect(color).toHaveAccessibleDescription(/Fail — Wire color is White. Expected White\/Black for wire 133025 .*wire code 489/);
    expect(screen.getByLabelText("Wire AWG for run 1").closest("td")).toHaveClass(styles.cellValid);
    expect(screen.getByLabelText("Wire Color for run 2").closest("td")).not.toHaveAttribute("title");
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(save).not.toHaveBeenCalled();
    expect(color).toHaveValue("White");

    change(color, " white / BLACK ");
    expect(cell).toHaveClass(styles.cellValid);
    expect(color).not.toHaveAttribute("aria-invalid");
    change(part, "(7-101492000-024)");
    expect(cell).toHaveClass(styles.cellInvalid);
    change(color, "White/White-Blue");
    expect(cell).toHaveClass(styles.cellValid);
    expect(part).toHaveAccessibleDescription(/Fail — Diameter 0 in/);
    change(part, "BULK");
    change(color, "");
    expect(cell).toHaveClass(styles.cellInvalid);
    expect(color).toHaveAccessibleDescription(/Wire color is blank. Expected White for wire BULK/);
    fireEvent.paste(color, { clipboardData: { getData: () => "WHITE" } });
    expect(cell).toHaveClass(styles.cellValid);
    expect(cell.title).toContain("Pass — Wire color is WHITE");

    for (const [value, reason] of [
      ["NO-COLOR", /No color is listed/],
      ["MISSING", /not found/],
      ["7-101998202-024", /No wire matches patchcord wire code 998/],
      ["7-101999202-024", /More than one wire matches patchcord wire code 999/],
      ["", /No wire or patchcord is defined/]
    ] as const) {
      change(part, value);
      expect(cell).toHaveClass(styles.cellPartial);
      expect(color).toHaveAccessibleDescription(reason);
      expect(color).not.toHaveAttribute("aria-invalid");
    }
    fireEvent.click(toggle);
    expect(cell.className).toBe("");
    expect(color).not.toHaveAttribute("title");
    expect(color).toHaveValue("WHITE");
  });

  it("checks the patchcord part number and flags duplicate Length entries without changing them", async () => {
    vi.useFakeTimers();
    const data = snapshot();
    data.connectors.push({ id: "c2", reference: "J2", pins: [{ id: "1", number: "1" }] });
    data.paths[0] = { ...data.paths[0], toLocation: "J2 - 1", wirePartNumber: "7-101022202-018" };
    data.paths.push({ id: "cable", pathType: "cable", fromConnectorId: "c1", toConnectorId: "c2", length: 12 });
    const save = vi.fn(async ({ snapshot }: { snapshot: RevisionDto["snapshot"] }) => ({ ok: true, snapshot }));
    render(
      <WirelistGrid
        revisionId="rev-patchcord"
        initialSnapshot={data}
        initialSnapshotHash="hash"
        wireCatalog={[
          wire("GOOD", { patchcordCode: "022", overallDia: 0.056 }),
          wire("ZERO", { patchcordCode: "023", overallDia: 0 })
        ]}
        connectorCatalog={[{ ...wire("MOD-1", {}), category: "frame", side: "ITA", family: "i1" }]}
        importWirelistAction={async () => ({ ok: false })}
        exportWirelistAction={async () => ({ ok: false })}
        saveWirelistAction={save}
      />
    );
    const part = screen.getByLabelText("Wire/Patchcord P/N for run 1");
    const length = screen.getByLabelText("Length (in) for run 1");
    const cell = part.closest("td")!;
    const toggle = screen.getByRole("switch", { name: "Verifier Toggle" });
    expect(part).not.toHaveAttribute("title");
    fireEvent.click(toggle);
    expect(cell).toHaveClass(styles.cellValid);
    expect(cell.title.split("\n")).toEqual([
      "Pass — Diameter 0.056 in",
      "Pass — Length 18 in. Expected 18 in (12 in on the canvas + 6 in for J1 i1 ITA)."
    ]);
    expect(length).toHaveValue("");
    expect(length.closest("td")).not.toHaveAttribute("title");
    expect(length.closest("td")?.className).toBe("");
    expect(length).not.toHaveAttribute("aria-invalid");

    for (const value of ["18", "0", " 12.5 "]) {
      fireEvent.change(length, { target: { value } });
      expect(length.closest("td")).toHaveClass(styles.cellInvalid);
      expect(length).toHaveAttribute("aria-invalid", "true");
      expect(length).toHaveAccessibleDescription(/Fail — Duplicate info/);
      expect(cell).toHaveClass(styles.cellValid);
    }
    for (const value of ["", "  ", "N/A", "18 in", "see P/N", "-"]) {
      fireEvent.change(length, { target: { value } });
      expect(length.closest("td")).not.toHaveClass(styles.cellInvalid);
      expect(length).not.toHaveAttribute("title");
      expect(length).not.toHaveAttribute("aria-invalid");
      expect(cell).toHaveClass(styles.cellValid);
    }

    fireEvent.change(part, { target: { value: "7-101022202-012" } });
    expect(cell).toHaveClass(styles.cellInvalid);
    expect(part).toHaveAttribute("aria-invalid", "true");
    expect(cell.title).toMatch(/Pass — Diameter 0.056 in\nFail — Length 12 in. Expected 18 in/);
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(save.mock.calls[0][0].snapshot.paths[1].length).toBeUndefined();
    expect(save.mock.calls[0][0].snapshot.paths[1].wireLengthText).toBe("-");
    expect(length).toHaveValue("-");

    fireEvent.change(length, { target: { value: "99" } });
    fireEvent.change(part, { target: { value: "7-101023202-018" } });
    expect(cell).toHaveClass(styles.cellInvalid);
    expect(cell.title).toMatch(/Fail — Diameter 0 in.*\nPass — Length 18 in/);
    fireEvent.change(part, { target: { value: "7-101999202-006" } });
    expect(cell.title).toMatch(/Fail — Diameter .*wire code 999.*\nFail — Length 6 in/);
    fireEvent.change(part, { target: { value: "(7-101022202-018)" } });
    expect(cell).toHaveClass(styles.cellValid);
    expect(length).toHaveValue("99");
    expect(length.closest("td")).toHaveClass(styles.cellInvalid);
    expect(length.closest("td")?.title).toMatch(/Duplicate info/);
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(save.mock.calls[1][0].snapshot.paths[1].length).toBe(99);
    expect(save.mock.calls[1][0].snapshot.paths[1].wireLengthText).toBeUndefined();

    fireEvent.click(toggle);
    expect(cell).not.toHaveAttribute("title");
    expect(cell).not.toHaveClass(styles.cellValid);
    expect(length.closest("td")).not.toHaveClass(styles.cellInvalid);
    expect(length).not.toHaveAttribute("title");
    expect(length).toHaveValue("99");
    fireEvent.click(toggle);
    expect(length.closest("td")).toHaveClass(styles.cellInvalid);
    fireEvent.change(part, { target: { value: "GOOD" } });
    expect(cell.title).toBe("Pass — Diameter 0.056 in");
    expect(length.closest("td")).toHaveClass(styles.cellInvalid);
    expect(length).toHaveAccessibleDescription(/Fail — Length 99 in. Expected 18 in/);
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
    const toggle = screen.getByRole("switch", { name: "Verifier Toggle" });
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
    fireEvent.click(screen.getByRole("switch", { name: "Verifier Toggle" }));
    expect(length.closest("td")).toHaveClass(styles.cellPartial);
    fireEvent.change(document.querySelector('[data-cell-key="notes"]')!, { target: { value: "Updated" } });
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(length).toHaveValue("19");
    expect(save.mock.calls[0][0].snapshot.paths[0].length).toBe(19);
  });

  it("keeps typed locations and lists location and contact checks only when enabled", () => {
    const data = snapshot();
    data.connectors[0].libraryComponentId = "module";
    data.paths[0].fromContact = "A";
    data.paths[0].toContact = "UNKNOWN";
    render(
      <WirelistGrid
        revisionId="rev-wirelist"
        initialSnapshot={data}
        initialSnapshotHash="hash"
        wireCatalog={[]}
        connectorCatalog={[]}
        contactCatalog={["A", "B"].map(part => ({ ...wire(part, {}), category: "contact" }))}
        moduleContactCompat={[
          { modulePartId: "module", contactPartId: "A", status: "allowed" },
          { modulePartId: "module", contactPartId: "B", status: "forbidden" }
        ]}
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
    const fromContact = document.querySelector<HTMLInputElement>('[data-cell-key="fromContact"]')!;
    const toContact = document.querySelector<HTMLInputElement>('[data-cell-key="toContact"]')!;
    expect(fromContact.closest("td")).not.toHaveAttribute("title");
    expect(fromLocation?.closest("td")).not.toHaveAttribute("title");

    fireEvent.click(screen.getByRole("switch", { name: "Verifier Toggle" }));
    expect(fromContact.closest("td")?.title).toBe("Pass — Contact part number found\nPass — Contact is compatible");
    expect(toContact.closest("td")?.title).toBe("Fail — Contact part number not found\nUnchecked — Compatibility");
    fireEvent.change(fromContact, { target: { value: "B" } });
    expect(fromContact.closest("td")?.title).toBe("Pass — Contact part number found\nFail — Contact is not compatible with this module");
    expect(fromLocation).toHaveValue("J1 - 1");
    expect(toLocation).toHaveValue("GONE - 9");
    expect(fromLocation?.closest("td")?.title).toBe("Pass — Connector found\nPass — Position found");
    expect(toLocation?.closest("td")?.title).toBe("Fail — Connector name does not exist\nUnchecked — Position");
    fireEvent.change(fromLocation!, { target: { value: "J1 - 9" } });
    expect(fromLocation?.closest("td")?.title).toBe("Pass — Connector found\nFail — Connector position not correct");
  });
});
