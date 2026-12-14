import { describe, expect, it } from "vitest";
import type { LibraryComponentDto, RevisionDto } from "./api";
import {
  buildConnectorModuleEntries,
  displayConnectorGender,
  formatContactAwgRange,
  formatContactGroupLabel,
  formatContactPositionList,
  groupCompatibleContacts,
  readModuleContactGroups
} from "./connector-contact-groups";

function module(attributes: Record<string, unknown>, extra?: Partial<LibraryComponentDto>): LibraryComponentDto {
  return {
    id: extra?.id ?? "mod-1",
    category: "module",
    family: "iCon",
    partNumber: extra?.partNumber ?? "MOD-1",
    description: extra?.description ?? "Test module",
    isActive: true,
    isReviewed: true,
    stockStatus: "in_stock",
    createdByUserId: "u1",
    createdAt: "2026-01-01T00:00:00.000Z",
    lastEditedByUserId: "u1",
    lastEditedAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    side: extra?.side,
    partType: extra?.partType ?? "MODULE",
    attributes
  };
}

function contact(partNumber: string, attributes: Record<string, unknown>, description?: string): LibraryComponentDto {
  return {
    ...module(attributes, { id: `contact-${partNumber}`, partNumber, description: description ?? `Contact ${partNumber}` }),
    category: "contact",
    partType: undefined
  };
}

describe("connector contact groups", () => {
  it("maps receiver gender to RCV", () => {
    expect(displayConnectorGender("RECEIVER")).toBe("RCV");
    expect(displayConnectorGender("rcv")).toBe("RCV");
    expect(displayConnectorGender("ITA")).toBe("ITA");
    expect(displayConnectorGender("MODULE")).toBe("");
  });

  it("reads pin count, contact type, and ITA/RCV gender", () => {
    expect(
      readModuleContactGroups(
        module(
          { pinCount: 16, contactFamily1: "TP", gender: "ITA" },
          { side: "ITA" }
        )
      )
    ).toEqual([{ pinCount: 16, contactType: "TP", gender: "ITA" }]);
  });

  it("splits multi-contact modules into separate groups with the same gender", () => {
    expect(
      readModuleContactGroups(
        module({
          pinCount: 16,
          contactFamily1: "TP",
          pinCount2: 19,
          contactFamily2: "MC",
          gender: "RECEIVER"
        })
      )
    ).toEqual([
      { pinCount: 16, contactType: "TP", gender: "RCV" },
      { pinCount: 19, contactType: "MC", gender: "RCV" }
    ]);
  });

  it("uses contact positions when a module has multiple contact sizes", () => {
    expect(
      readModuleContactGroups(
        module(
          {
            contactPositions: [
              { contactSize: "20", pinCount: 10 },
              { contactFamily: "Signal", contactSize: "16", pinCount: 6 }
            ]
          },
          { side: "ITA" }
        )
      )
    ).toEqual([
      { pinCount: 10, contactType: "20", gender: "ITA" },
      { pinCount: 6, contactType: "Signal", gender: "ITA" }
    ]);
  });

  it("formats contact group labels without part numbers", () => {
    expect(formatContactGroupLabel({ pinCount: 16, contactType: "TP", gender: "ITA" })).toBe("16 TP ITA");
    expect(formatContactGroupLabel({ pinCount: 2, contactType: "", gender: "RCV" })).toBe("2 RCV");
    expect(formatContactGroupLabel({ pinCount: 9, contactType: "", gender: "" })).toBe("9");
  });

  it("formats contact AWG ranges from accepted min and max, AWG text, or gauges", () => {
    expect(formatContactAwgRange(contact("C-1", { acceptedAwgMin: 26, acceptedAwgMax: 22 }))).toBe("22-26 AWG");
    expect(formatContactAwgRange(contact("C-2", { acceptedAwgMin: 20, acceptedAwgMax: 20 }))).toBe("20 AWG");
    expect(formatContactAwgRange(contact("C-3", { awg: "16-20" }))).toBe("16-20 AWG");
    expect(formatContactAwgRange(contact("C-4", { acceptedGauges: ["22", "24"] }))).toBe("22, 24 AWG");
    expect(formatContactAwgRange(contact("C-5", {}))).toBe("");
    expect(formatContactAwgRange(undefined)).toBe("");
  });

  it("collapses consecutive contact positions into a range", () => {
    expect(formatContactPositionList("All")).toBe("All");
    expect(formatContactPositionList("1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12")).toBe("1–12");
    expect(formatContactPositionList("2, 3, 10")).toBe("2–3, 10");
    expect(formatContactPositionList("A, B")).toBe("A–B");
    expect(formatContactPositionList("A, C")).toBe("A, C");
    expect(formatContactPositionList("AA, AB, AC, AE")).toBe("AA–AC, AE");
    expect(formatContactPositionList("A1, A2, A3, A4, B1")).toBe("A1–B1");
    expect(formatContactPositionList("A3, A1, A2, A4")).toBe("A1–A4");
    expect(formatContactPositionList("1A, 2A, 3A, 5A")).toBe("1A–3A, 5A");
    expect(formatContactPositionList("A-1, A-2, A-3")).toBe("A-1–A-3");
    expect(formatContactPositionList(Array.from({ length: 160 }, (_, index) => `A${index + 1}`).join(", "))).toBe(
      "A1–A160"
    );
    expect(
      formatContactPositionList(
        [
          ...Array.from({ length: 80 }, (_, index) => `B${index + 1}`),
          ...Array.from({ length: 80 }, (_, index) => `A${index + 1}`)
        ].join(", ")
      )
    ).toBe("A1–B80");
  });

  it("uses one alphanumeric range across complete rows and keeps gaps visible", () => {
    const positions = ["A", "B", "C", "D"].flatMap((letter) =>
      Array.from({ length: 40 }, (_, index) => `${letter}${index + 1}`)
    );
    expect(formatContactPositionList([...positions].reverse().join(", "))).toBe("A1–D40");
    expect(formatContactPositionList(positions.filter((position) => position !== "A20").join(", "))).toBe(
      "A1–A19, A21–D40"
    );
    expect(formatContactPositionList(positions.filter((position) => position !== "A40").join(", "))).toBe(
      "A1–A39, B1–D40"
    );
    expect(formatContactPositionList(positions.filter((position) => !position.startsWith("B")).join(", "))).toBe(
      "A1–A40, C1–D40"
    );
    expect(formatContactPositionList("A1, A2, B1, B2", positions)).toBe("A1–A2, B1–B2");
    expect(formatContactPositionList("Z1, Z2, AA1, AA2, AB1, AB2")).toBe("Z1–AB2");
    expect(formatContactPositionList("a1, a2, b1, b2, b2")).toBe("a1–b2");
    expect(formatContactPositionList("A-1, A-2, B-1, B-2")).toBe("A-1–B-2");
    expect(formatContactPositionList("A01, A02, B01, B02")).toBe("A01, A02, B01, B02");
  });

  it("groups contacts that share a description onto one part-number list", () => {
    expect(
      groupCompatibleContacts([
        { partNumber: "C2", description: "Socket", awgRange: "22-26 AWG", positions: "1, 2", status: "allowed" },
        { partNumber: "C1", description: "Socket", awgRange: "22-26 AWG", positions: "1, 2", status: "allowed" },
        { partNumber: "C3", description: "Socket", awgRange: "16-20 AWG", positions: "A1, A2, A3", status: "review" },
        { partNumber: "D1", description: "Power", awgRange: "12 AWG", positions: "All", status: "allowed" }
      ])
    ).toEqual([
      {
        description: "Socket",
        rows: [
          { partNumbers: ["C1", "C2"], awgRange: "22-26 AWG", positions: "1, 2" },
          { partNumbers: ["C3"], awgRange: "16-20 AWG", positions: "A1, A2, A3" }
        ]
      },
      {
        description: "Power",
        rows: [{ partNumbers: ["D1"], awgRange: "12 AWG", positions: "All" }]
      }
    ]);
  });

  it("lists every canvas frame and module sorted by designator with its connector info", () => {
    const connectors: RevisionDto["snapshot"]["connectors"] = [
      {
        id: "c10",
        reference: "J10",
        partNumber: "510103",
        backshellPartNumber: "410120",
        strainReliefPartNumber: "SR-1",
        pins: [
          { id: "1", number: "1" },
          { id: "2", number: "2" }
        ]
      },
      {
        id: "c2",
        reference: "J2",
        partNumber: "ITA-2",
        strainReliefPartNumber: "310113456",
        pins: [],
        slots: [
          {
            slotId: "B",
            reference: "J2B",
            pins: []
          },
          {
            slotId: "A",
            reference: "J2A",
            partNumber: "MOD-A",
            libraryComponentId: "mod-a",
            backshellPartNumber: "BS-9",
            strainReliefPartNumber: "SR-SLOT-A",
            pins: [{ id: "1", number: "1" }]
          }
        ]
      },
      {
        id: "c1",
        reference: "P1",
        partNumber: "ITA-1",
        pins: [],
        slots: [{ slotId: "A", reference: "P1A", partNumber: "MOD-B", libraryComponentId: "mod-b", pins: [] }]
      },
      { id: "c3", reference: "J3", pins: [] }
    ];
    const catalog = [
      module(
        { pinCount: 16, contactFamily1: "TP", pinCount2: 19, contactFamily2: "MC", gender: "ITA" },
        { id: "mod-510", partNumber: "510103", side: "ITA", description: "Signal and power" }
      ),
      module({ pinCount: 2, contactFamily1: "MC" }, { id: "mod-a", partNumber: "MOD-A", side: "RECEIVER", description: "Coax pair" }),
      module({ pinCount: 4, contactFamily1: "TP" }, { id: "mod-b", partNumber: "MOD-B", description: "Only module" }),
      { ...module({}, { id: "frm-2", partNumber: "ITA-2", side: "ITA", description: "2-slot ITA frame" }), category: "frame" as const, partType: "ITA" }
    ];

    const entries = buildConnectorModuleEntries({ connectors, connectorCatalog: catalog });
    expect(entries.map((entry) => `${entry.kind}:${entry.designator}`)).toEqual([
      "frame:J2",
      "module:J2A",
      "module:J2B",
      "module:J3",
      "module:J10",
      "frame:P1",
      "module:P1"
    ]);
    expect(entries[0]).toMatchObject({
      kind: "frame",
      designator: "J2",
      partNumber: "ITA-2",
      description: "2-slot ITA frame",
      gender: "ITA",
      contactGroups: [],
      backshellPartNumber: "",
      strainReliefPartNumber: "310113456",
      moduleDefined: true
    });
    expect(entries[1]).toMatchObject({
      kind: "module",
      designator: "J2A",
      partNumber: "MOD-A",
      description: "Coax pair",
      gender: "RCV",
      contactGroups: ["2 MC RCV"],
      frame: { reference: "J2", partNumber: "ITA-2", slotId: "A" },
      backshellPartNumber: "BS-9",
      strainReliefPartNumber: "SR-SLOT-A",
      moduleDefined: true
    });
    expect(entries[2]).toMatchObject({ kind: "module", designator: "J2B", partNumber: "", moduleDefined: false, contactGroups: [] });
    expect(entries[3]).toMatchObject({ kind: "module", designator: "J3", partNumber: "", moduleDefined: false });
    expect(entries[4]).toMatchObject({
      kind: "module",
      designator: "J10",
      partNumber: "510103",
      description: "Signal and power",
      contactGroups: ["16 TP ITA", "19 MC ITA"],
      backshellPartNumber: "410120",
      strainReliefPartNumber: "SR-1"
    });
    expect(entries[4]?.frame).toBeUndefined();
    expect(entries[5]).toMatchObject({
      kind: "frame",
      designator: "P1",
      partNumber: "ITA-1"
    });
    expect(entries[6]).toMatchObject({
      kind: "module",
      designator: "P1",
      partNumber: "MOD-B",
      frame: { reference: "P1", partNumber: "ITA-1", slotId: "A" }
    });
  });

  it("includes empty-slot frames and resolves strain relief/backshell part numbers from catalog ids", () => {
    const entries = buildConnectorModuleEntries({
      connectors: [
        {
          id: "c1",
          reference: "J1",
          libraryComponentId: "frm-1",
          strainReliefLibraryComponentId: "sr-frame",
          backshellLibraryComponentId: "bs-frame",
          pins: [],
          slots: []
        }
      ],
      connectorCatalog: [
        { ...module({}, { id: "frm-1", partNumber: "410123101", side: "ITA", description: "iCon ITA frame" }), category: "frame", partType: "ITA" }
      ],
      backshellCatalog: [
        { ...module({}, { id: "bs-frame", partNumber: "BS-410", description: "Frame backshell" }), category: "backshell", partType: undefined }
      ],
      strainReliefCatalog: [
        { ...module({}, { id: "sr-frame", partNumber: "310113456", description: "Cable clamp" }), category: "strain-relief", partType: undefined }
      ]
    });
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      kind: "frame",
      designator: "J1",
      partNumber: "410123101",
      description: "iCon ITA frame",
      gender: "ITA",
      backshellPartNumber: "BS-410",
      strainReliefPartNumber: "310113456",
      moduleDefined: true
    });
  });

  it("uses the catalog module part number when the snapshot omits it", () => {
    const entries = buildConnectorModuleEntries({
      connectors: [{ id: "c1", reference: "J1", libraryComponentId: "mod-1", pins: [{ id: "1", number: "1" }] }],
      connectorCatalog: [module({ pinCount: 2, contactFamily1: "MC" }, { description: "Mini coax" })]
    });
    expect(entries[0]).toMatchObject({ partNumber: "MOD-1", description: "Mini coax", contactGroups: ["2 MC"] });
  });

  it("lists compatible contacts with AWG range and positions from contact relationships", () => {
    const entries = buildConnectorModuleEntries({
      connectors: [{ id: "c1", reference: "J1", partNumber: "MOD-1", libraryComponentId: "mod-1", pins: [] }],
      connectorCatalog: [module({ pinCount: 4, contactFamily1: "TP" })],
      contactCatalog: [
        contact("CNT-22", { acceptedAwgMin: 22, acceptedAwgMax: 26 }, "Pin, size 22"),
        contact("CNT-16", { acceptedAwgMin: 16, acceptedAwgMax: 20 }, "Pin, size 16"),
        contact("CNT-BAD", { acceptedAwgMin: 12, acceptedAwgMax: 14 })
      ],
      contactRelationships: [
        { parentPartId: "mod-1", compatibleParts: ["CNT-22"], parentPositions: ["10", "2"], status: "allowed" },
        { parentPartId: "mod-1", compatibleParts: ["CNT-22"], parentPositions: ["3"], status: "allowed" },
        { parentPartId: "mod-1", compatibleParts: ["CNT-16", "CNT-MISSING"], parentPositions: [], status: "review" },
        { parentPartId: "mod-1", compatibleParts: ["CNT-BAD"], parentPositions: [], status: "forbidden" },
        { parentPartId: "mod-2", compatibleParts: ["CNT-22"], parentPositions: [], status: "allowed" }
      ],
      moduleContactCompat: [{ modulePartId: "mod-1", contactPartId: "contact-CNT-BAD", status: "allowed" }]
    });

    expect(entries[0]?.compatibleContacts).toEqual([
      { partNumber: "CNT-16", description: "Pin, size 16", awgRange: "16-20 AWG", positions: "All", status: "review" },
      { partNumber: "CNT-22", description: "Pin, size 22", awgRange: "22-26 AWG", positions: "2, 3, 10", status: "allowed" },
      { partNumber: "CNT-MISSING", description: "", awgRange: "", positions: "All", status: "review" }
    ]);
  });

  it("falls back to module-contact compatibility rows when a module has no relationships", () => {
    const entries = buildConnectorModuleEntries({
      connectors: [
        {
          id: "c1",
          reference: "J1",
          partNumber: "ITA-1",
          pins: [],
          slots: [{ slotId: "A", reference: "J1", partNumber: "MOD-1", pins: [] }]
        }
      ],
      connectorCatalog: [module({ pinCount: 4, contactFamily1: "TP" })],
      contactCatalog: [contact("CNT-20", { awg: "20" }), contact("CNT-X", {})],
      moduleContactCompat: [
        { modulePartId: "mod-1", contactPartId: "contact-CNT-20", status: "allowed" },
        { modulePartId: "mod-1", contactPartId: "contact-CNT-X", status: "forbidden" }
      ]
    });
    expect(entries.map((entry) => `${entry.kind}:${entry.designator}`)).toEqual(["frame:J1", "module:J1"]);
    expect(entries[1]?.compatibleContacts).toEqual([
      { partNumber: "CNT-20", description: "Contact CNT-20", awgRange: "20 AWG", positions: "All", status: "allowed" }
    ]);
  });

  it("names a one-slot frame module after the connector and lists the frame ahead of it", () => {
    const entries = buildConnectorModuleEntries({
      connectors: [
        {
          id: "c1",
          reference: "J1",
          partNumber: "ITA-1",
          libraryComponentId: "frame-1",
          pins: [],
          slots: [{ slotId: "A", reference: "J1A", partNumber: "MOD-A", libraryComponentId: "mod-a", pins: [] }]
        }
      ],
      connectorCatalog: []
    });
    expect(entries.map((entry) => ({ kind: entry.kind, designator: entry.designator, partNumber: entry.partNumber }))).toEqual([
      { kind: "frame", designator: "J1", partNumber: "ITA-1" },
      { kind: "module", designator: "J1", partNumber: "MOD-A" }
    ]);
  });

  it("keeps renamed slot modules grouped directly underneath their parent frame", () => {
    const entries = buildConnectorModuleEntries({
      connectors: [
        { id: "c0", reference: "A1", partNumber: "MOD-0", pins: [] },
        {
          id: "c1",
          reference: "J2",
          partNumber: "ITA-2",
          pins: [],
          slots: [
            { slotId: "A", reference: "AUX1", partNumber: "MOD-A", pins: [] },
            { slotId: "B", reference: "Z9", partNumber: "MOD-B", pins: [] }
          ]
        },
        { id: "c2", reference: "J3", partNumber: "MOD-3", pins: [] }
      ],
      connectorCatalog: []
    });
    expect(entries.map((entry) => `${entry.kind}:${entry.designator}`)).toEqual([
      "module:A1",
      "frame:J2",
      "module:AUX1",
      "module:Z9",
      "module:J3"
    ]);
  });
});
