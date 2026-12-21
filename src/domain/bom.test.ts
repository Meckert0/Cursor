import test from "node:test";
import assert from "node:assert/strict";
import { buildBom, createLibraryLookup } from "./bom.js";
import { validateSnapshot } from "./validator.js";
import { makePart } from "./part-test-helpers.js";
import type { Revision } from "./types.js";

function patchcordLookup() {
  return createLibraryLookup([
    makePart({ category: "contact", id: "from", partNumber: "610113145", family: "Twinax", description: "ITA",
      attributes: { contactCode: "401", acceptedFamilies: [], acceptedGauges: ["22 ST/P"] } }),
    makePart({ category: "contact", id: "to", partNumber: "610113144", family: "Twinax", description: "Receiver",
      attributes: { contactCode: "402", acceptedFamilies: [], acceptedGauges: ["22"] } }),
    makePart({ category: "wire", id: "wire", partNumber: "888177", family: "Pair", description: "Shielded twisted pair",
      attributes: { patchcordCode: "492", awg: "22", construction: "shielded_twisted_pair", color: "White/White-Blue" } })
  ]);
}

test("a coded patchcord resolves once as an assembly with included contacts", () => {
  const revision = fullyAccessorizedRevision();
  const lookup = patchcordLookup();
  revision.snapshot.paths = [{
    id: "p1", fromConnectorId: "c1", toConnectorId: "c2", pathType: "wire", wirelistManaged: true,
    wirePartNumber: "7-401492402-018", wireLengthText: "-", wireAwg: "22",
    fromContact: "(610113145)", toContact: "(610113144)"
  }];
  const bom = buildBom(revision, lookup);
  const wires = bom.lines.filter(line => line.category === "wire");
  assert.equal(wires.length, 1);
  assert.equal(wires[0].partNumber, "7-401492402-018");
  assert.equal(wires[0].resolution, "resolved");
  assert.equal(wires[0].quantity, 1);
  assert.equal(wires[0].unit, "ea");
  assert.equal(bom.lines.some(line => line.category === "contact"), false);
  const issues = validateSnapshot(revision.snapshot, { libraryLookup: lookup }).results;
  assert.ok(!issues.some(issue => issue.entityId === "p1" && ["RULE_LIBRARY_PART_NOT_FOUND", "RULE_WIRE_AWG_INCOMPATIBLE"].includes(issue.code)));
});

test("a flying lead needs no catalog contact and separately fitted contacts remain on the BOM", () => {
  const lookup = patchcordLookup();
  const revision = fullyAccessorizedRevision();
  for (const [wirePartNumber, fromContact, toContact] of [
    ["7-000492402-018", "610113145", "(610113144)"],
    ["7-401492000-018", "(610113145)", "610113144"],
    ["7-000492000-018", "", ""]
  ]) {
    revision.snapshot.paths = [{
      id: "p1", fromConnectorId: "c1", toConnectorId: "c2", pathType: "wire", wirelistManaged: true,
      wirePartNumber, fromContact, toContact
    }];
    const { lines } = buildBom(revision, lookup);
    const assembly = lines.find(line => line.category === "wire");
    assert.equal(assembly?.partNumber, wirePartNumber);
    assert.equal(assembly?.resolution, "resolved");
    assert.equal(assembly?.quantity, 1);
    const contacts = lines.filter(line => line.category === "contact");
    assert.deepEqual(contacts.map(line => line.partNumber), [fromContact, toContact].filter(n => n && !n.startsWith("(")));
    const issues = validateSnapshot(revision.snapshot, { libraryLookup: lookup }).results;
    assert.ok(!issues.some(issue => issue.entityId === "p1" && issue.code === "RULE_LIBRARY_PART_NOT_FOUND"));
  }
});

function fullyAccessorizedRevision(): Revision {
  return {
    id: "rev-1",
    designId: "design-1",
    revisionNumber: 1,
    createdBy: "user-a",
    createdAt: "2026-01-01T00:00:00.000Z",
    rulesetVersion: "rules-2026.03",
    libraryVersion: "lib-2026.03.1",
    snapshot: {
      connectors: [
        {
          id: "c1",
          reference: "J1",
          partNumber: "MDM-15P",
          libraryComponentId: "cmp-module-001",
          backshellPartNumber: "BS-EMI-15",
          backshellLibraryComponentId: "cmp-backshell-15",
          strainReliefPartNumber: "SR-CLAMP-15",
          strainReliefLibraryComponentId: "cmp-sr-15",
          pins: [{ id: "1", number: "1" }]
        },
        {
          id: "c2",
          reference: "J2",
          partNumber: "MDM-15P",
          libraryComponentId: "cmp-module-001",
          backshellPartNumber: "BS-EMI-15",
          backshellLibraryComponentId: "cmp-backshell-15",
          strainReliefPartNumber: "SR-CLAMP-15",
          strainReliefLibraryComponentId: "cmp-sr-15",
          pins: [{ id: "1", number: "1" }]
        }
      ],
      paths: [
        {
          id: "p1",
          runNumber: 1,
          fromConnectorId: "c1",
          toConnectorId: "c2",
          pathType: "wire",
          length: 12,
          sleeving: "expandable_sleeving",
          wireComponentId: "cmp-wire-001",
          wirePartNumber: "M22759/16-22",
          wireAwg: "22",
          wireColor: "white",
          fromContact: "CNT-22",
          toContact: "CNT-22",
          labelPartNumber: "LBL-22"
        },
        {
          id: "p2",
          runNumber: 2,
          fromConnectorId: "c1",
          toConnectorId: "c2",
          pathType: "wire",
          length: 8,
          wireComponentId: "cmp-wire-001",
          wirePartNumber: "M22759/16-22",
          wireAwg: "22",
          wireColor: "white"
        }
      ],
      pinMappings: [],
      bundles: [],
      annotations: []
    }
  };
}

function fullLibrary() {
  return createLibraryLookup([
    makePart({
      id: "cmp-module-001",
      category: "module",
      family: "Micro-D",
      partNumber: "MDM-15P",
      description: "15-pin module",
      attributes: { pinIds: [] }
    }),
    makePart({
      id: "cmp-wire-001",
      category: "wire",
      family: "MIL-W-22759",
      partNumber: "M22759/16-22",
      description: "22 AWG PTFE wire, white",
      attributes: { awg: "22", color: "white" }
    }),
    makePart({
      id: "cmp-label-001",
      category: "label",
      family: "Heatshrink",
      partNumber: "LBL-22",
      description: "Wire label"
    }),
    makePart({
      id: "cmp-contact-001",
      category: "contact",
      family: "Micro-D",
      partNumber: "CNT-22",
      description: "Crimp contact",
      attributes: { acceptedFamilies: [] }
    }),
    makePart({
      id: "cmp-backshell-15",
      category: "backshell",
      family: "EMI",
      partNumber: "BS-EMI-15",
      description: "EMI backshell for 15-pin Micro-D"
    }),
    makePart({
      id: "cmp-sr-15",
      category: "strain-relief",
      family: "Clamp",
      partNumber: "SR-CLAMP-15",
      description: "Strain-relief clamp for 15-pin Micro-D"
    }),
    makePart({
      id: "cmp-sleeve-exp",
      category: "sleeve-tube-braid",
      family: "expandable_sleeving",
      partNumber: "SLV-EXP-025",
      description: "Expandable PET sleeving, 0.25 in"
    })
  ]);
}

test("buildBom aggregates a fully accessorized cable with every line type resolved", () => {
  const bom = buildBom(fullyAccessorizedRevision(), fullLibrary());
  assert.equal(bom.summary.unresolved, 0);
  assert.ok(bom.lines.some((line) => line.category === "module" && line.partNumber === "MDM-15P" && line.quantity === 2));
  assert.ok(bom.lines.some((line) => line.category === "backshell" && line.partNumber === "BS-EMI-15" && line.quantity === 2));
  assert.ok(
    bom.lines.some((line) => line.category === "strain-relief" && line.partNumber === "SR-CLAMP-15" && line.quantity === 2)
  );
  const wireLine = bom.lines.find((line) => line.category === "wire" && line.partNumber === "M22759/16-22");
  assert.ok(wireLine);
  assert.equal(wireLine?.quantity, 20);
  assert.equal(wireLine?.unit, "in");
  assert.equal(wireLine?.awg, "22");
  assert.equal(wireLine?.color, "white");
  assert.match(wireLine?.notes ?? "", /22 AWG/);
  assert.match(wireLine?.notes ?? "", /white/i);
  assert.ok(bom.lines.some((line) => line.category === "label" && line.partNumber === "LBL-22" && line.quantity === 1));
  assert.ok(bom.lines.some((line) => line.category === "contact" && line.partNumber === "CNT-22" && line.quantity === 2));
  assert.ok(
    bom.lines.some(
      (line) => line.category === "sleeve-tube-braid" && line.partNumber === "SLV-EXP-025" && line.quantity === 12
    )
  );
});

test("buildBom marks missing library parts as not_found", () => {
  const revision = fullyAccessorizedRevision();
  revision.snapshot.connectors[0] = {
    ...revision.snapshot.connectors[0],
    partNumber: "MISSING-CONN",
    libraryComponentId: undefined,
    backshellPartNumber: undefined,
    backshellLibraryComponentId: undefined,
    strainReliefPartNumber: undefined,
    strainReliefLibraryComponentId: undefined
  };
  revision.snapshot.connectors[1] = {
    ...revision.snapshot.connectors[1],
    backshellPartNumber: undefined,
    backshellLibraryComponentId: undefined,
    strainReliefPartNumber: undefined,
    strainReliefLibraryComponentId: undefined
  };
  revision.snapshot.paths[0] = {
    ...revision.snapshot.paths[0],
    wirePartNumber: "MISSING-WIRE",
    wireComponentId: undefined,
    sleeving: "none",
    fromContact: undefined,
    toContact: undefined,
    labelPartNumber: undefined
  };
  revision.snapshot.paths[1] = {
    ...revision.snapshot.paths[1],
    wirePartNumber: undefined,
    wireComponentId: undefined
  };

  const bom = buildBom(revision, createLibraryLookup([]));
  assert.ok(bom.lines.some((line) => line.partNumber === "MISSING-CONN" && line.resolution === "not_found"));
  assert.ok(bom.lines.some((line) => line.partNumber === "MISSING-WIRE" && line.resolution === "not_found"));
  assert.ok(bom.summary.unresolved > 0);
});

test("buildBom counts wire as ea when length is missing", () => {
  const revision = fullyAccessorizedRevision();
  revision.snapshot.paths = [
    {
      id: "p1",
      runNumber: 1,
      fromConnectorId: "c1",
      toConnectorId: "c2",
      pathType: "wire",
      wirePartNumber: "M22759/16-22",
      wireComponentId: "cmp-wire-001"
    }
  ];
  const lookup = createLibraryLookup([
    makePart({
      id: "cmp-wire-001",
      category: "wire",
      family: "MIL-W-22759",
      partNumber: "M22759/16-22",
      description: "wire",
      attributes: { awg: "22", color: "white" }
    }),
    makePart({
      id: "cmp-module-001",
      category: "module",
      family: "Micro-D",
      partNumber: "MDM-15P",
      description: "module",
      attributes: { pinIds: [] }
    }),
    makePart({
      id: "cmp-backshell-15",
      category: "backshell",
      family: "EMI",
      partNumber: "BS-EMI-15",
      description: "backshell"
    }),
    makePart({
      id: "cmp-sr-15",
      category: "strain-relief",
      family: "Clamp",
      partNumber: "SR-CLAMP-15",
      description: "strain relief"
    })
  ]);
  const bom = buildBom(revision, lookup);
  const wireLine = bom.lines.find((line) => line.category === "wire");
  assert.equal(wireLine?.unit, "ea");
  assert.equal(wireLine?.quantity, 1);
  assert.match(wireLine?.notes ?? "", /length missing/i);
  assert.equal(wireLine?.awg, "22");
  assert.equal(wireLine?.color, "white");
});

test("buildBom resolves contact alias code to canonical part", () => {
  const revision = fullyAccessorizedRevision();
  revision.snapshot.connectors = revision.snapshot.connectors.map((connector) => ({
    ...connector,
    backshellPartNumber: undefined,
    backshellLibraryComponentId: undefined,
    strainReliefPartNumber: undefined,
    strainReliefLibraryComponentId: undefined
  }));
  revision.snapshot.paths = [
    {
      id: "p1",
      runNumber: 1,
      fromConnectorId: "c1",
      toConnectorId: "c2",
      pathType: "wire",
      length: 12,
      wireComponentId: "cmp-wire-001",
      wirePartNumber: "M22759/16-22",
      fromContact: "101",
      toContact: "101"
    }
  ];

  const lookup = createLibraryLookup(
    [
      makePart({
        id: "cmp-module-001",
        category: "module",
        family: "Micro-D",
        partNumber: "MDM-15P",
        description: "module",
        attributes: { pinIds: [] }
      }),
      makePart({
        id: "cmp-wire-001",
        category: "wire",
        family: "MIL-W-22759",
        partNumber: "M22759/16-22",
        description: "wire",
        attributes: { awg: "22", color: "white" }
      }),
      makePart({
        id: "cmp-contact-001",
        category: "contact",
        family: "Micro-D",
        partNumber: "CNT-22",
        description: "Crimp contact",
        attributes: { acceptedFamilies: [] }
      })
    ],
    [{ partId: "cmp-contact-001", codeSystem: "contact_3digit", code: "101" }]
  );

  const bom = buildBom(revision, lookup);
  const contactLine = bom.lines.find((line) => line.category === "contact");
  assert.ok(contactLine);
  assert.equal(contactLine?.partNumber, "CNT-22");
  assert.equal(contactLine?.libraryComponentId, "cmp-contact-001");
  assert.equal(contactLine?.resolution, "resolved");
  assert.equal(contactLine?.quantity, 2);
});

test("buildBom falls back to enum sleeving label when no library mapping exists", () => {
  const revision = fullyAccessorizedRevision();
  revision.snapshot.connectors = revision.snapshot.connectors.map((connector) => ({
    ...connector,
    backshellPartNumber: undefined,
    backshellLibraryComponentId: undefined,
    strainReliefPartNumber: undefined,
    strainReliefLibraryComponentId: undefined
  }));
  revision.snapshot.paths = [
    {
      id: "p1",
      runNumber: 1,
      fromConnectorId: "c1",
      toConnectorId: "c2",
      pathType: "wire",
      length: 10,
      sleeving: "expandable_sleeving",
      wirePartNumber: "M22759/16-22",
      wireComponentId: "cmp-wire-001"
    }
  ];
  const bom = buildBom(
    revision,
    createLibraryLookup([
      makePart({
        id: "cmp-module-001",
        category: "module",
        family: "Micro-D",
        partNumber: "MDM-15P",
        description: "module",
        attributes: { pinIds: [] }
      }),
      makePart({
        id: "cmp-wire-001",
        category: "wire",
        family: "MIL-W-22759",
        partNumber: "M22759/16-22",
        description: "wire",
        attributes: { awg: "22", color: "white" }
      })
    ])
  );
  const sleevingLine = bom.lines.find((line) => line.category === "sleeving");
  assert.ok(sleevingLine);
  assert.equal(sleevingLine?.partNumber, "expandable_sleeving");
  assert.equal(sleevingLine?.resolution, "not_found");
});

test("buildBom emits a frame housing plus each populated slot module", () => {
  const revision = fullyAccessorizedRevision();
  revision.snapshot.connectors = [
    {
      id: "c1",
      reference: "J1",
      partNumber: "ITA-2SLOT",
      libraryComponentId: "cmp-frame-001",
      strainReliefPartNumber: "310113531",
      strainReliefLibraryComponentId: "prt-strain-relief-310113531",
      pins: [
        { id: "A:1", number: "1" },
        { id: "B:1", number: "1" }
      ],
      slots: [
        {
          slotId: "A",
          reference: "J1A",
          partNumber: "MOD-A",
          libraryComponentId: "cmp-mod-a",
          pins: [{ id: "1", number: "1" }],
          backshellPartNumber: "BS-EMI-15",
          backshellLibraryComponentId: "cmp-backshell-15"
        },
        {
          slotId: "B",
          reference: "J1B",
          partNumber: "MOD-B",
          libraryComponentId: "cmp-mod-b",
          pins: [{ id: "1", number: "1" }]
        }
      ]
    },
    {
      id: "c2",
      reference: "J2",
      partNumber: "MDM-15P",
      libraryComponentId: "cmp-module-001",
      pins: [{ id: "1", number: "1" }]
    }
  ];
  revision.snapshot.paths = [];
  const lookup = createLibraryLookup([
    makePart({
      id: "cmp-frame-001",
      category: "frame",
      family: "iCon",
      partNumber: "ITA-2SLOT",
      description: "Two-slot ITA",
      partType: "ITA",
      attributes: { moduleCapacity: 2, slotIds: ["A", "B"] }
    }),
    makePart({
      id: "cmp-mod-a",
      category: "module",
      family: "iCon",
      partNumber: "MOD-A",
      description: "Slot A module",
      attributes: { pinIds: ["1"] }
    }),
    makePart({
      id: "cmp-mod-b",
      category: "module",
      family: "iCon",
      partNumber: "MOD-B",
      description: "Slot B module",
      attributes: { pinIds: ["1"] }
    }),
    makePart({
      id: "cmp-module-001",
      category: "module",
      family: "Micro-D",
      partNumber: "MDM-15P",
      description: "module",
      attributes: { pinIds: [] }
    }),
    makePart({
      id: "cmp-backshell-15",
      category: "backshell",
      family: "EMI",
      partNumber: "BS-EMI-15",
      description: "backshell"
    }),
    makePart({
      id: "prt-strain-relief-310113531",
      category: "strain-relief",
      family: "i1/D1",
      partNumber: "310113531",
      description: "Strain Relief Plate, Receiver/ITA, i1/D1"
    })
  ]);
  const bom = buildBom(revision, lookup);
  const framePlate = bom.lines.find((line) => line.partNumber === "310113531");
  assert.equal(framePlate?.category, "strain-relief");
  assert.equal(framePlate?.quantity, 1);
  assert.deepEqual(framePlate?.designRefs, ["J1"]);
  assert.ok(bom.lines.some((line) => line.category === "frame" && line.partNumber === "ITA-2SLOT"));
  assert.ok(bom.lines.some((line) => line.category === "module" && line.partNumber === "MOD-A" && line.designRefs.includes("J1A")));
  assert.ok(bom.lines.some((line) => line.category === "module" && line.partNumber === "MOD-B" && line.designRefs.includes("J1B")));
  assert.ok(bom.lines.some((line) => line.category === "module" && line.partNumber === "MDM-15P"));
  assert.ok(bom.lines.some((line) => line.category === "backshell" && line.designRefs.includes("J1A")));
});

test("buildBom names a one-slot frame module after the connector", () => {
  const revision = fullyAccessorizedRevision();
  revision.snapshot.connectors = [
    {
      id: "c1",
      reference: "J1",
      partNumber: "ITA-1SLOT",
      libraryComponentId: "cmp-frame-001",
      pins: [{ id: "A:1", number: "1" }],
      slots: [
        {
          slotId: "A",
          reference: "J1A",
          partNumber: "MOD-A",
          libraryComponentId: "cmp-mod-a",
          pins: [{ id: "1", number: "1" }],
          backshellPartNumber: "BS-EMI-15",
          backshellLibraryComponentId: "cmp-backshell-15"
        }
      ]
    }
  ];
  revision.snapshot.paths = [];
  const lookup = createLibraryLookup([
    makePart({
      id: "cmp-frame-001",
      category: "frame",
      family: "iCon",
      partNumber: "ITA-1SLOT",
      description: "One-slot ITA",
      partType: "ITA",
      attributes: { moduleCapacity: 1, slotIds: ["A"] }
    }),
    makePart({
      id: "cmp-mod-a",
      category: "module",
      family: "iCon",
      partNumber: "MOD-A",
      description: "Only module",
      attributes: { pinIds: ["1"] }
    }),
    makePart({
      id: "cmp-backshell-15",
      category: "backshell",
      family: "EMI",
      partNumber: "BS-EMI-15",
      description: "backshell"
    })
  ]);
  const bom = buildBom(revision, lookup);
  const moduleLine = bom.lines.find((line) => line.category === "module" && line.partNumber === "MOD-A");
  assert.deepEqual(moduleLine?.designRefs, ["J1"]);
  const backshellLine = bom.lines.find((line) => line.category === "backshell");
  assert.ok(backshellLine?.designRefs.includes("J1"));
  assert.equal(backshellLine?.designRefs.includes("J1A"), false);
});


test("unlabeled wirelist runs keep their wires and contacts without a label or a missing-part issue", () => {
  const lookup = fullLibrary();
  for (const labelPartNumber of ["N/A", " n/a ", " - ", "↑", "", "   ", undefined]) {
    const revision = fullyAccessorizedRevision();
    const run = revision.snapshot.paths[0];
    run.labelPartNumber = labelPartNumber;
    run.labelComponentId = labelPartNumber?.trim() ? undefined : "cmp-label-001";

    const { lines } = buildBom(revision, lookup);
    assert.equal(lines.some(line => line.category === "label"), false);
    assert.equal(lines.find(line => line.category === "wire")?.quantity, 20);
    assert.equal(lines.find(line => line.category === "contact")?.quantity, 2);
    const issues = validateSnapshot(revision.snapshot, { libraryLookup: lookup }).results;
    assert.ok(!issues.some(issue => issue.entityId === run.id && issue.code === "RULE_LIBRARY_PART_NOT_FOUND"));
  }
});

test("label selections resolve stable IDs after a part-number change", () => {
  const revision = fullyAccessorizedRevision();
  revision.snapshot.paths[0].labelComponentId = "stable-label";
  revision.snapshot.paths[0].labelPartNumber = "OLD-LABEL";
  revision.snapshot.paths[0].labelText = "J1/1 to J2/1";
  const label = makePart({ id: "stable-label", category: "label", family: "Test", partNumber: "00123", description: "Renamed label" });
  const bom = buildBom(revision, createLibraryLookup([label]));
  const line = bom.lines.find(row => row.category === "label");
  assert.equal(line?.partNumber, "00123");
  assert.equal(line?.libraryComponentId, "stable-label");
});

test("snapped cableLabels roll up into BOM label lines while unsnapped labels are excluded", () => {
  const revision = fullyAccessorizedRevision();
  revision.snapshot.paths.push({
    id: "p-cable-1",
    wireName: "section1",
    fromConnectorId: "c1",
    toConnectorId: "c2",
    pathType: "cable",
    length: 18,
    sleeving: "none"
  });
  revision.snapshot.cableLabels = [
    {
      id: "lbl_1",
      pathId: "p-cable-1",
      positionAlongPath: 0.3,
      text: "POWER",
      labelComponentId: "prt-label-271859",
      labelPartNumber: "271859"
    },
    {
      id: "lbl_2",
      pathId: "p-cable-1",
      positionAlongPath: 0.7,
      text: "RETURN",
      labelComponentId: "prt-label-271859",
      labelPartNumber: "271859"
    },
    {
      id: "lbl_unsnapped",
      location: { x: 40, y: 40 },
      text: "DRAFT",
      labelPartNumber: "271862"
    }
  ];
  const wrapLabel = makePart({
    id: "prt-label-271859",
    category: "label",
    family: "Wrap",
    partNumber: "271859",
    description: "Wrap label 1.00\""
  });
  const bom = buildBom(revision, createLibraryLookup([wrapLabel]));
  const line = bom.lines.find((row) => row.category === "label" && row.partNumber === "271859");
  assert.ok(line);
  assert.equal(line.quantity, 2);
  assert.equal(line.unit, "ea");
  assert.equal(line.resolution, "resolved");
  assert.deepEqual(line.designRefs, ["section:section1"]);
  assert.equal(bom.lines.some((row) => row.partNumber === "271862"), false);
});

test("buildBom dynamically resolves snapped cableLabels even when labelPartNumber is omitted in snapshot", () => {
  const revision = fullyAccessorizedRevision();
  revision.snapshot.paths = [
    {
      id: "p-cable-1",
      wireName: "section1",
      fromConnectorId: "c1",
      toConnectorId: "c2",
      pathType: "cable",
      length: 12,
      sleeving: "none"
    }
  ];
  revision.snapshot.pinMappings = [];
  revision.snapshot.cableLabels = [
    {
      id: "lbl_1",
      pathId: "p-cable-1",
      positionAlongPath: 0.25,
      text: "CBL-01"
    },
    {
      id: "lbl_2",
      pathId: "p-cable-1",
      positionAlongPath: 0.75,
      text: "CBL-02"
    },
    {
      id: "lbl_3",
      pathId: "p-cable-1",
      positionAlongPath: 0.5,
      text: "CBL-01A PWR"
    }
  ];

  const smallWraptor = makePart({
    id: "prt-label-424120",
    category: "label",
    family: "Wraptor",
    partNumber: "424120",
    description: "Wraptor 0.75\"",
    attributes: {
      labelStyle: "Wraptor",
      fitDiameterMinIn: 0,
      fitDiameterMaxIn: 0.125,
      maxLines: 1,
      maxCharactersPerLine: 6
    }
  });
  const largerWraptor = makePart({
    id: "prt-label-424122",
    category: "label",
    family: "Wraptor",
    partNumber: "424122",
    description: "Wraptor 1.25\"",
    attributes: {
      labelStyle: "Wraptor",
      fitDiameterMinIn: 0,
      fitDiameterMaxIn: 0.2,
      maxLines: 3,
      maxCharactersPerLine: 9
    }
  });

  const bom = buildBom(revision, createLibraryLookup([smallWraptor, largerWraptor]));
  const line424120 = bom.lines.find((row) => row.category === "label" && row.partNumber === "424120");
  const line424122 = bom.lines.find((row) => row.category === "label" && row.partNumber === "424122");
  assert.ok(line424120);
  assert.equal(line424120.quantity, 2);
  assert.equal(line424120.resolution, "resolved");
  assert.deepEqual(line424120.designRefs, ["section:section1"]);
  assert.ok(line424122);
  assert.equal(line424122.quantity, 1);
  assert.equal(line424122.resolution, "resolved");
  assert.deepEqual(line424122.designRefs, ["section:section1"]);
});

test("buildBom rolls up shrink tubing lengths using default 2 in, 4 in i-Series/G-Series cable clamps, and 4 in breakout junctions", () => {
  const revision: Revision = {
    id: "rev-tubing",
    designId: "design-tubing",
    revisionNumber: 1,
    createdBy: "user-a",
    createdAt: "2026-01-01T00:00:00.000Z",
    rulesetVersion: "rules-2026.03",
    libraryVersion: "lib-2026.03.1",
    snapshot: {
      connectors: [
        {
          id: "c1",
          reference: "J1",
          partNumber: "410123101",
          libraryComponentId: "frm-icon-ita",
          pins: [{ id: "A:1", number: "1" }],
          slots: [
            {
              slotId: "A",
              reference: "J1",
              partNumber: "510161101",
              libraryComponentId: "mod-icon",
              pins: [{ id: "1", number: "1" }]
            }
          ]
        },
        {
          id: "c2",
          reference: "J2",
          partNumber: "DB25-P",
          libraryComponentId: "mod-dsub",
          pins: [{ id: "1", number: "1" }]
        },
        {
          id: "c3",
          reference: "J3",
          partNumber: "G12-ITA",
          libraryComponentId: "frm-g12-ita",
          pins: [{ id: "A:1", number: "1" }],
          slots: [
            {
              slotId: "A",
              reference: "J3",
              partNumber: "G-MOD",
              libraryComponentId: "mod-g",
              pins: [{ id: "1", number: "1" }]
            }
          ]
        }
      ],
      junctions: [{ id: "jx", location: { x: 100, y: 100 }, label: "JX1" }],
      paths: [
        { id: "p-trunk", wireName: "section1", fromConnectorId: "c1", toConnectorId: "jx", pathType: "cable", length: 18, sleeving: "expandable_sleeving" },
        { id: "p-leg1", wireName: "section2", fromConnectorId: "jx", toConnectorId: "c2", pathType: "cable", length: 10, sleeving: "expandable_sleeving" },
        { id: "p-leg2", wireName: "section3", fromConnectorId: "jx", toConnectorId: "c3", pathType: "cable", length: 10, sleeving: "wire_braid_under_expandable_sleeving" },
        { id: "w1", runNumber: 1, fromConnectorId: "c1", toConnectorId: "c2", pathType: "wire", wirelistManaged: true, length: 28, wireComponentId: "w-heavy", wirePartNumber: "W-HEAVY" },
        { id: "w2", runNumber: 2, fromConnectorId: "c1", toConnectorId: "c3", pathType: "wire", wirelistManaged: true, length: 28, wireComponentId: "w-heavy", wirePartNumber: "W-HEAVY" }
      ],
      pinMappings: [],
      bundles: [],
      annotations: []
    }
  };

  // Trunk carries two 0.7 in wires -> D = 1.155 * sqrt(0.49 + 0.49) = 1.143 in -> 875001 / 875011
  // Each branch carries one 0.7 in wire -> D = 1.155 * 0.7 = 0.8085 in -> 875000 / 875010 / 875012
  const lookup = createLibraryLookup([
    makePart({ id: "frm-icon-ita", category: "frame", family: "iCon", partNumber: "410123101", partType: "ITA", side: "ITA", description: "iCon ITA", attributes: { moduleCapacity: 1, slotIds: ["A"] } }),
    makePart({ id: "mod-icon", category: "module", family: "iCon", partNumber: "510161101", side: "ITA", description: "iCon module", attributes: { pinIds: ["1"] } }),
    makePart({ id: "mod-dsub", category: "module", family: "DSUB", partNumber: "DB25-P", description: "D-Sub", attributes: { pinIds: ["1"] } }),
    makePart({ id: "frm-g12-ita", category: "frame", family: "G12", partNumber: "G12-ITA", partType: "ITA", side: "ITA", description: "G12 ITA", attributes: { moduleCapacity: 1, slotIds: ["A"] } }),
    makePart({ id: "mod-g", category: "module", family: "G12", partNumber: "G-MOD", side: "ITA", description: "G12 module", attributes: { pinIds: ["1"] } }),
    makePart({ id: "w-heavy", category: "wire", family: "Teflon", partNumber: "W-HEAVY", description: "Heavy wire", attributes: { awg: "2", color: "black", overallDia: 0.7 } }),
    makePart({ id: "sleeve-sm", category: "sleeve-tube-braid", family: "expandable_sleeving", partNumber: "875010", description: "Expandable sleeving <= 1 in", attributes: { sizeRanges: [{ minDia: 0, maxDia: 1, minInclusive: true }] } }),
    makePart({ id: "sleeve-lg", category: "sleeve-tube-braid", family: "expandable_sleeving", partNumber: "875011", description: "Expandable sleeving > 1 and <= 2 in", attributes: { sizeRanges: [{ minDia: 1, maxDia: 2, minInclusive: false }] } }),
    makePart({ id: "braid-sm", category: "sleeve-tube-braid", family: "wire_braid", partNumber: "875012", description: "Wire braid <= 1 in", attributes: { sizeRanges: [{ minDia: 0, maxDia: 1, minInclusive: true }] } }),
    makePart({ id: "tube-sm", category: "sleeve-tube-braid", family: "shrink_tubing", partNumber: "875000", description: "Shrink tubing <= 1 in", attributes: { sizeRanges: [{ minDia: 0, maxDia: 1, minInclusive: true }] } }),
    makePart({ id: "tube-lg", category: "sleeve-tube-braid", family: "shrink_tubing", partNumber: "875001", description: "Shrink tubing > 1 and <= 2 in", attributes: { sizeRanges: [{ minDia: 1, maxDia: 2, minInclusive: false }] } })
  ]);

  const bom = buildBom(revision, lookup);
  assert.equal(bom.summary.unresolved, 0);

  // Expandable sleeving: 18 in of 875011 on trunk (section1); 10 + 10 = 20 in of 875010 on branches (section2, section3)
  const largeSleeving = bom.lines.find((line) => line.category === "sleeve-tube-braid" && line.partNumber === "875011");
  assert.ok(largeSleeving);
  assert.equal(largeSleeving.quantity, 18);
  assert.equal(largeSleeving.unit, "in");
  assert.equal(largeSleeving.resolution, "resolved");
  assert.deepEqual(largeSleeving.designRefs, ["section:section1"]);

  const smallSleeving = bom.lines.find((line) => line.category === "sleeve-tube-braid" && line.partNumber === "875010");
  assert.ok(smallSleeving);
  assert.equal(smallSleeving.quantity, 20);
  assert.equal(smallSleeving.unit, "in");
  assert.equal(smallSleeving.resolution, "resolved");
  assert.deepEqual(smallSleeving.designRefs, ["section:section2", "section:section3"]);

  // Wire braid: 10 in of 875012 on section3 (wire_braid_under_expandable_sleeving)
  const smallBraid = bom.lines.find((line) => line.category === "sleeve-tube-braid" && line.partNumber === "875012");
  assert.ok(smallBraid);
  assert.equal(smallBraid.quantity, 10);
  assert.equal(smallBraid.unit, "in");
  assert.equal(smallBraid.resolution, "resolved");
  assert.deepEqual(smallBraid.designRefs, ["section:section3"]);

  // 875001: 4 in at J1 (iCon ITA) + 4 in at JX1 (breakout max dia 1.143 in) = 8 in
  const largeTubing = bom.lines.find((line) => line.category === "sleeve-tube-braid" && line.partNumber === "875001");
  assert.ok(largeTubing);
  assert.equal(largeTubing.quantity, 8);
  assert.equal(largeTubing.unit, "in");
  assert.equal(largeTubing.resolution, "resolved");
  assert.deepEqual(largeTubing.designRefs, ["junction:JX1", "section:section1"]);

  // 875000: 2 in at J2 (D-Sub) + 4 in at J3 (G12 ITA) = 6 in
  const smallTubing = bom.lines.find((line) => line.category === "sleeve-tube-braid" && line.partNumber === "875000");
  assert.ok(smallTubing);
  assert.equal(smallTubing.quantity, 6);
  assert.equal(smallTubing.unit, "in");
  assert.equal(smallTubing.resolution, "resolved");
  assert.deepEqual(smallTubing.designRefs, ["section:section2", "section:section3"]);
});

test("buildBom flags sleeving and shrink tubing as unresolved when wire diameter is unavailable", () => {
  const revision: Revision = {
    id: "rev-tubing-unresolved",
    designId: "design-tubing",
    revisionNumber: 1,
    createdBy: "user-a",
    createdAt: "2026-01-01T00:00:00.000Z",
    rulesetVersion: "rules-2026.03",
    libraryVersion: "lib-2026.03.1",
    snapshot: {
      connectors: [
        { id: "c1", reference: "J1", partNumber: "DB25", libraryComponentId: "mod-1", pins: [{ id: "1", number: "1" }] },
        { id: "c2", reference: "J2", partNumber: "DB25", libraryComponentId: "mod-1", pins: [{ id: "1", number: "1" }] }
      ],
      junctions: [],
      paths: [
        { id: "p1", wireName: "section1", fromConnectorId: "c1", toConnectorId: "c2", pathType: "cable", length: 12, sleeving: "expandable_sleeving" },
        { id: "w1", runNumber: 1, fromConnectorId: "c1", toConnectorId: "c2", pathType: "wire", wirelistManaged: true, length: 12, wireComponentId: "w-nodia", wirePartNumber: "NO-DIA" }
      ],
      pinMappings: [],
      bundles: [],
      annotations: []
    }
  };
  const lookup = createLibraryLookup([
    makePart({ id: "mod-1", category: "module", family: "DSUB", partNumber: "DB25", description: "D-Sub", attributes: { pinIds: ["1"] } }),
    makePart({ id: "w-nodia", category: "wire", family: "Teflon", partNumber: "NO-DIA", description: "Wire without dia", attributes: { awg: "22", color: "white" } }),
    makePart({ id: "sleeve-sm", category: "sleeve-tube-braid", family: "expandable_sleeving", partNumber: "875010", description: "Expandable sleeving <= 1 in", attributes: { sizeRanges: [{ minDia: 0, maxDia: 1, minInclusive: true }] } }),
    makePart({ id: "tube-sm", category: "sleeve-tube-braid", family: "shrink_tubing", partNumber: "875000", description: "Shrink tubing <= 1 in", attributes: { sizeRanges: [{ minDia: 0, maxDia: 1, minInclusive: true }] } })
  ]);
  const bom = buildBom(revision, lookup);
  const sleevingLine = bom.lines.find((line) => line.partNumber === "expandable_sleeving");
  assert.ok(sleevingLine);
  assert.equal(sleevingLine.quantity, 12);
  assert.equal(sleevingLine.unit, "in");
  assert.equal(sleevingLine.resolution, "not_found");
  assert.match(sleevingLine.notes ?? "", /diameter unavailable/i);
  const tubingLine = bom.lines.find((line) => line.partNumber === "shrink_tubing");
  assert.ok(tubingLine);
  assert.equal(tubingLine.quantity, 4);
  assert.equal(tubingLine.unit, "in");
  assert.equal(tubingLine.resolution, "not_found");
  assert.match(tubingLine.notes ?? "", /diameter unavailable/i);
});
