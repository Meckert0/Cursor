import { describe, expect, it } from "vitest";
import type { LibraryComponentDto as Part, RevisionDto } from "./api";
import { buildWireAssist } from "./wirelist-assist";
import { buildColumnsCounted } from "./wirelist-columns-counted";
import { buildWireLengthCalculator } from "./wirelist-length";
import { buildConnectorPositionLookup, snapshotToWirelistRows, wirelistRowsToSnapshot, wirelistRowsToTemplateRecords } from "./wirelist-utils";

function part(partNumber: string, category: Part["category"], attributes: Part["attributes"]): Part {
  return {
    id: partNumber, partNumber, description: partNumber, category, attributes,
    family: "Test", isActive: true, isReviewed: true, stockStatus: "unknown",
    createdByUserId: "test", createdAt: "", lastEditedByUserId: "test", lastEditedAt: "", updatedAt: ""
  };
}
const pins = [{ id: "6", number: "6" }, { id: "7", number: "7" }];
const snapshot: RevisionDto["snapshot"] = {
  connectors: [
    { id: "a", reference: "J1", libraryComponentId: "frame", pins: [],
      slots: [{ slotId: "A", reference: "J1A", libraryComponentId: "ita", pins }, { slotId: "B", reference: "J1B", pins: [] }] },
    { id: "b", reference: "J2", libraryComponentId: "receiver", pins }
  ],
  paths: [
    { id: "section", fromConnectorId: "a", toConnectorId: "b", pathType: "cable", length: 12 },
    { id: "run", fromConnectorId: "a", toConnectorId: "b", pathType: "wire", wirelistManaged: true,
      fromLocation: "J1A - 6", toLocation: "J2 - 6" }
  ], bundles: [], pinMappings: [], annotations: []
};
const row = snapshotToWirelistRows(snapshot)[0];
const wire = (pn: string, awg: string, color: string, code: string, construction = "single") =>
  part(pn, "wire", { awg, color, patchcordCode: code, construction });
const profiles = (gauges: string[]) => [
  part("610113145", "contact", { acceptedGauges: gauges, contactCode: "401" }),
  part("610113144", "contact", { acceptedGauges: ["22", "24"], contactCode: "402" })
];
const wires = [
  wire("019100", "24", "Black", "024"),
  wire("038033", "22", "White", "922"),
  wire("224241", "24", "White/Black", "465", "twisted_pair"),
  wire("259074", "24", "White/White-Blue", "425", "shielded_twisted_pair"),
  wire("888177", "22", "White/White-Blue", "492", "shielded_twisted_pair")
];
const inputs: Parameters<typeof buildWireAssist>[0] = {
  preference: "largest", connectors: snapshot.connectors, positions: buildConnectorPositionLookup(snapshot.connectors),
  wires, contacts: profiles(["22 ST/P", "24 ST/P"]), moduleContactCompat: [], wireRelationships: [],
  contactRelationships: ["ita", "receiver"].map((parentPartId, i) => ({
    parentPartId, parentPositions: ["6"], status: "allowed", compatibleParts: [i ? "610113144" : "610113145"]
  })),
  calculateLength: buildWireLengthCalculator(snapshot, [{ ...part("frame", "frame", {}), side: "ITA", family: "i1" }])
};
const assist = (overrides: Partial<typeof inputs> = {}) => buildWireAssist({ ...inputs, ...overrides });

describe("Wirelist User Assist", () => {
  it("uses Twinax pin rules, a frame allowance and From-wire-To codes for both gauge preferences", () => {
    const result = assist()(row);
    expect(result).toMatchObject({
      fromContact: "(610113145)", toContact: "(610113144)", wireAwg: "22", wireColor: "White/White-Blue",
      wirePartNumber: "7-401492402-018", length: "-", wireComponentId: ""
    });
    expect(assist({ preference: "smallest" })(row)).toMatchObject({ wireAwg: "24", wirePartNumber: "7-401425402-018" });
    const counted = buildColumnsCounted([result]);
    expect(counted.bomContacts).toHaveLength(0);
    expect(counted.nonBomItems).toHaveLength(2);
    expect(counted.patchcords).toMatchObject([{ value: "7-401492402-018", qty: 1 }]);
    const saved = wirelistRowsToSnapshot(snapshot, [result]);
    expect(saved.paths[1].length).toBeUndefined();
    expect(snapshotToWirelistRows(saved)[0]).toEqual(result);
    expect(wirelistRowsToTemplateRecords([result])[0]).toMatchObject({ "Wire/Patchcord P/N": "7-401492402-018", "Length (in)": "-" });
  });

  it("prefers construction before gauge, uses the preferred color and preserves a typed gauge or wire", () => {
    const complete = assist({
      contacts: profiles(["22", "24"]),
      wires: [wire("038037", "22", "Black", "022"), ...wires, wire("021800", "24", "White", "924")]
    });
    expect(complete(row)).toMatchObject({ wireAwg: "22", wirePartNumber: "7-401922402-018", wireColor: "White" });
    expect(complete({ ...row, wireAwg: "24 AWG" })).toMatchObject({ wireAwg: "24 AWG", wirePartNumber: "7-401924402-018" });
    expect(complete({ ...row, wirePartNumber: "038037" })).toMatchObject({
      wireComponentId: "038037", fromContact: "610113145", wireColor: "Black", length: "18"
    });
    expect(complete({ ...row, wirePartNumber: "7-401022402-036" })).toMatchObject({ wireAwg: "22", wireColor: "Black", length: "-" });
    const withDash = complete({ ...row, length: "-" }, "length");
    expect(withDash).toMatchObject({ length: "-", wirePartNumber: "7-401922402-018" });
    expect(withDash.assistedFields).not.toContain("length");
    expect(complete({ ...row, length: "30" })).toMatchObject({ length: "30", wirePartNumber: "038033" });
    expect(assist({ contacts: profiles(["22 ST/P", "24 T/P"]) })(row)).toMatchObject({ wireAwg: "24", wireColor: "White/Black" });
    expect(assist({ contacts: profiles(["22 T/P", "24"]), wires: [wire("1", "22", "White/Black", "489", "twisted_pair"), ...wires] })(row).wireAwg).toBe("24");
  });

  it("never fills from a wrong pin, an explicitly blocked wire, or a hole in the accepted gauge list", () => {
    const blocked = assist({ wireRelationships: [{
      parentPartId: "610113144", compatibleParts: ["888177"], parentPositions: [],
      relationshipType: "WIRE_ALLOWED", status: "forbidden", isExhaustive: false
    }] });
    expect(blocked(row).wireAwg).toBe("24");
    expect(blocked({ ...row, wireAwg: "22" })).toMatchObject({ wireAwg: "22", wirePartNumber: "", length: "18" });
    expect(assist()({ ...row, toLocation: "J2 - 7" })).toMatchObject({ wirePartNumber: "", length: "18", assistHint: expect.any(String) });
    expect(assist()({ ...row, toLocation: "J2 - 8" })).toMatchObject({ wirePartNumber: "", length: "" });
    const contacts = profiles(["20", "24"]);
    Object.assign(contacts[0].attributes, { acceptedAwgMin: 20, acceptedAwgMax: 24 });
    expect(assist({ contacts })(row).wireAwg).toBe("24");
  });

  it("honors manual contact and color choices, and breaks ties by compatible part number", () => {
    const extra = part("610113102", "contact", { acceptedGauges: ["22", "24"], contactCode: "115" });
    const complete = assist({
      contacts: [...profiles(["22", "24"]), extra],
      contactRelationships: [...inputs.contactRelationships, {
        parentPartId: "ita", parentPositions: ["6"], status: "allowed", compatibleParts: [extra.partNumber]
      }]
    });
    expect(complete(row)).toMatchObject({ fromContact: "(610113102)", wirePartNumber: "7-115922402-018" });
    const override = complete({ ...row, fromContact: "(610113145)", wireColor: "Black" });
    expect(override).toMatchObject({ fromContact: "(610113145)", wireColor: "Black", wireAwg: "24", wirePartNumber: "7-401024402-018" });
    expect(override.assistedFields).not.toContain("fromContact");
    expect(override.assistedFields).not.toContain("wireColor");
  });

  it("leaves a 000 end open and counts a manually added flying-lead contact separately", () => {
    const complete = assist();
    const open = complete({ ...row, wirePartNumber: "7-000492402-018" });
    expect(open).toMatchObject({ fromContact: "", toContact: "(610113144)", wireAwg: "22", length: "-" });
    expect(open.assistHint).toBeUndefined();
    const terminated = complete({ ...open, fromContact: "610113145" });
    expect(terminated.fromContact).toBe("610113145");
    const counts = buildColumnsCounted([terminated]);
    expect(counts.bomContacts).toMatchObject([{ value: "610113145", qty: 1 }]);
    expect(counts.nonBomItems).toMatchObject([{ value: "(610113144)", qty: 1 }]);
    expect(complete({ ...row, wirePartNumber: "7-401492000-018" })).toMatchObject({
      fromContact: "(610113145)", toContact: "", wireAwg: "22"
    });
    expect(complete({ ...row, wirePartNumber: "7-000492000-018" })).toMatchObject({
      fromContact: "", toContact: "", wireAwg: "22"
    });
  });

  it("uses exact bulk wire length if no three-digit length or code is available", () => {
    for (const inches of [18.25, 1000, undefined]) {
      const result = assist({ calculateLength: () => ({ inches, message: "No route" }) })(row);
      expect(result).toMatchObject({ wirePartNumber: "888177", length: String(inches ?? ""), fromContact: "610113145" });
    }
    expect(assist({ wires: [wire("W", "22", "White/White-Blue", "", "shielded_twisted_pair")] })(row))
      .toMatchObject({ wirePartNumber: "W", length: "18", toContact: "610113144" });
  });

  it("resolves SIM insert positions and matches coax designations without numeric ranking", () => {
    const connectors = [snapshot.connectors[0], { ...snapshot.connectors[1], libraryComponentId: "host",
      simInserts: [{ slotId: "S1", occupiedSlotIds: ["S1"], pins, libraryComponentId: "receiver", partNumber: "receiver" }],
      pins: [{ id: "S1:6", number: "S1/6" }] }];
    const contacts = profiles(["RG316"]);
    contacts[1].attributes.acceptedGauges = ["RG316"];
    const complete = assist({ connectors, positions: buildConnectorPositionLookup(connectors), contacts,
      wires: [...wires, part("036600", "wire", { cableDesignation: "RG-316", construction: "coax", color: "Tan", patchcordCode: "116" })] });
    expect(complete({ ...row, toLocation: "J2 - S1/6" })).toMatchObject({ wireAwg: "RG-316", wireColor: "Tan", wirePartNumber: "7-401116402-018" });
  });
});
