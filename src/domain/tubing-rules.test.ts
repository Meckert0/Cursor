import test from "node:test";
import assert from "node:assert/strict";
import { buildWireDiameterCatalog } from "./wire-diameter-catalog.js";
import { buildSleeveDiameterCatalog } from "./sleeve-diameter-catalog.js";
import {
  BREAKOUT_JUNCTION_TUBING_LENGTH_IN,
  CABLE_CLAMP_TUBING_LENGTH_IN,
  DEFAULT_TUBING_LENGTH_IN,
  calculateHarnessShrinkTubing,
  computeCableSectionBundleDiameters,
  isISeriesOrGSeriesCableClampConnector,
  parsePatchcordPartNumber,
  selectShrinkTubingForBundleDiameter,
  type TubingCatalogPart
} from "./tubing-rules.js";
import type { DesignSnapshot, SnapshotConnector } from "./types.js";

const sleeveCatalog: TubingCatalogPart[] = buildSleeveDiameterCatalog().map((item) => ({
  ...item,
  id: item.id!,
  attributes: item.attributes as Record<string, unknown>
}));

function makeCatalogPart(overrides: Partial<TubingCatalogPart> & Pick<TubingCatalogPart, "id" | "category" | "partNumber">): TubingCatalogPart {
  return {
    family: "",
    description: "",
    isActive: true,
    ...overrides
  };
}

test("selectShrinkTubingForBundleDiameter selects 875000 for <= 1 in and 875001 for (1, 2] in", () => {
  assert.equal(selectShrinkTubingForBundleDiameter(0.001, sleeveCatalog)?.partNumber, "875000");
  assert.equal(selectShrinkTubingForBundleDiameter(0.75, sleeveCatalog)?.partNumber, "875000");
  assert.equal(selectShrinkTubingForBundleDiameter(1, sleeveCatalog)?.partNumber, "875000");
  assert.equal(selectShrinkTubingForBundleDiameter(1.0001, sleeveCatalog)?.partNumber, "875001");
  assert.equal(selectShrinkTubingForBundleDiameter(2, sleeveCatalog)?.partNumber, "875001");
  assert.equal(selectShrinkTubingForBundleDiameter(2.001, sleeveCatalog), null);
  assert.equal(selectShrinkTubingForBundleDiameter(null, sleeveCatalog), null);
});

test("isISeriesOrGSeriesCableClampConnector distinguishes i-Series/G-Series clamps from vendor, 90 Series, and RCV plates", () => {
  const catalog: TubingCatalogPart[] = [
    makeCatalogPart({ id: "frm-icon-ita", category: "frame", family: "iCon", partNumber: "410123101", partType: "ITA", side: "ITA", description: "iCon ITA" }),
    makeCatalogPart({
      id: "frm-icon-emi-ita",
      category: "frame",
      family: "iCon EMI",
      partNumber: "410123102-1",
      partType: "ITA",
      side: "ITA",
      description: "iCon EMI ITA with straight-exit cable clamp included",
      extraAttributes: { strainReliefIntegrated: true, strainReliefType: "THREADED_STRAIGHT" }
    }),
    makeCatalogPart({ id: "frm-i1-ita", category: "frame", family: "i1", partNumber: "410128101", partType: "ITA", side: "ITA", description: "i1 ITA" }),
    makeCatalogPart({ id: "frm-icon-rcv", category: "frame", family: "iCon", partNumber: "310123101", partType: "RECEIVER", side: "RECEIVER", description: "iCon Receiver" }),
    makeCatalogPart({ id: "frm-g12-ita", category: "frame", family: "G12", partNumber: "G12-ITA", partType: "ITA", side: "ITA", description: "G-Series 12-module ITA" }),
    makeCatalogPart({ id: "frm-g12-rcv", category: "frame", family: "G-Series", partNumber: "G12-RCV", partType: "RECEIVER", side: "RECEIVER", description: "G-Series Receiver" }),
    makeCatalogPart({
      id: "sr-icon-plate",
      category: "strain-relief",
      family: "iCon",
      partNumber: "310113456",
      partType: "STRAIN_RELIEF_PLATE",
      side: "RECEIVER",
      description: "Strain Relief Plate, Receiver, iCon",
      extraAttributes: { strainReliefIntegrated: false, strainReliefType: "PLATE" }
    }),
    makeCatalogPart({
      id: "sr-i1-plate",
      category: "strain-relief",
      family: "i1/D1",
      partNumber: "310113531",
      partType: "STRAIN_RELIEF_PLATE",
      side: "DUAL",
      description: "Strain Relief Plate, Receiver/ITA, i1/D1",
      extraAttributes: { strainReliefIntegrated: false, strainReliefType: "PLATE" }
    }),
    makeCatalogPart({
      id: "sr-standoff",
      category: "strain-relief",
      family: "iCon/i1/D1",
      partNumber: "310113582",
      partType: "STRAIN_RELIEF_STANDOFF_KIT",
      side: "RECEIVER",
      description: "Strain Relief Stand-off Kit, iCon, D1, i1 Receiver",
      extraAttributes: { strainReliefIntegrated: false, strainReliefType: "STANDOFF" }
    }),
    makeCatalogPart({
      id: "bs-icon-rcv-clamp",
      category: "backshell",
      family: "iCon",
      partNumber: "310113794",
      partType: "BACKSHELL",
      side: "RECEIVER",
      description: "Backshell, iCon, Receiver, w/ Large Cable Clamp",
      extraAttributes: { strainReliefIntegrated: false, strainReliefType: "STRAIGHT_BACKSHELL" }
    }),
    makeCatalogPart({
      id: "bs-i1-ita",
      category: "backshell",
      family: "i1",
      partNumber: "410128101IHU",
      description: "Backshell i1, ITA",
      attributes: { fitments: [{ familyType: "i1", gender: "ITA" }] }
    }),
    makeCatalogPart({
      id: "sr-g-clamp",
      category: "strain-relief",
      family: "G-Series",
      partNumber: "G-CLAMP-1",
      description: "G-Series cable clamp assembly"
    }),
    makeCatalogPart({ id: "mod-90", category: "module", family: "90 Series", partNumber: "510108210", description: "90 Series module" }),
    makeCatalogPart({ id: "sr-90", category: "strain-relief", family: "90 Series", partNumber: "510109116", description: "90 Series module strain relief" }),
    makeCatalogPart({ id: "mod-dsub", category: "module", family: "DSUB", partNumber: "DB25-P", description: "25-pin D-Sub" }),
    makeCatalogPart({ id: "mod-circ", category: "module", family: "D38999", partNumber: "D38999/26FB35PN", description: "Circular connector" }),
    makeCatalogPart({ id: "mod-microd", category: "module", family: "Micro-D", partNumber: "MDM-15P", description: "15-pin Micro-D" }),
    makeCatalogPart({ id: "sr-microd", category: "strain-relief", family: "Clamp", partNumber: "SR-CLAMP-15", description: "Strain-relief clamp for 15-pin Micro-D" }),
    makeCatalogPart({ id: "mod-icon", category: "module", family: "iCon", partNumber: "510161101", side: "ITA", partType: "MODULE", description: "iCon ITA module" })
  ];

  const conn = (overrides: Partial<SnapshotConnector>): SnapshotConnector => ({
    id: "c1",
    reference: "J1",
    pins: [],
    ...overrides
  });

  // 4" clamp endpoints
  assert.equal(isISeriesOrGSeriesCableClampConnector(conn({ libraryComponentId: "frm-icon-ita", partNumber: "410123101", slots: [] }), catalog), true);
  assert.equal(isISeriesOrGSeriesCableClampConnector(conn({ libraryComponentId: "frm-icon-emi-ita", partNumber: "410123102-1", slots: [] }), catalog), true);
  assert.equal(isISeriesOrGSeriesCableClampConnector(conn({ libraryComponentId: "frm-i1-ita", partNumber: "410128101", slots: [] }), catalog), true);
  assert.equal(isISeriesOrGSeriesCableClampConnector(conn({ libraryComponentId: "frm-g12-ita", partNumber: "G12-ITA", slots: [] }), catalog), true);
  assert.equal(
    isISeriesOrGSeriesCableClampConnector(
      conn({ libraryComponentId: "frm-icon-rcv", partNumber: "310123101", backshellLibraryComponentId: "bs-icon-rcv-clamp", slots: [] }),
      catalog
    ),
    true
  );
  assert.equal(
    isISeriesOrGSeriesCableClampConnector(
      conn({ libraryComponentId: "mod-icon", backshellLibraryComponentId: "bs-i1-ita" }),
      catalog
    ),
    true
  );
  assert.equal(
    isISeriesOrGSeriesCableClampConnector(
      conn({ libraryComponentId: "frm-g12-rcv", strainReliefLibraryComponentId: "sr-g-clamp", slots: [] }),
      catalog
    ),
    true
  );

  // 2" default endpoints
  assert.equal(isISeriesOrGSeriesCableClampConnector(conn({}), catalog), false);
  assert.equal(isISeriesOrGSeriesCableClampConnector(conn({ libraryComponentId: "mod-dsub" }), catalog), false);
  assert.equal(isISeriesOrGSeriesCableClampConnector(conn({ libraryComponentId: "mod-circ" }), catalog), false);
  assert.equal(isISeriesOrGSeriesCableClampConnector(conn({ libraryComponentId: "mod-microd", strainReliefLibraryComponentId: "sr-microd" }), catalog), false);
  assert.equal(isISeriesOrGSeriesCableClampConnector(conn({ libraryComponentId: "mod-90", strainReliefLibraryComponentId: "sr-90" }), catalog), false);
  assert.equal(isISeriesOrGSeriesCableClampConnector(conn({ libraryComponentId: "frm-icon-rcv", slots: [] }), catalog), false);
  assert.equal(
    isISeriesOrGSeriesCableClampConnector(
      conn({ libraryComponentId: "frm-icon-rcv", strainReliefLibraryComponentId: "sr-icon-plate", slots: [] }),
      catalog
    ),
    false
  );
  assert.equal(
    isISeriesOrGSeriesCableClampConnector(
      conn({ libraryComponentId: "frm-icon-rcv", strainReliefLibraryComponentId: "sr-i1-plate", slots: [] }),
      catalog
    ),
    false
  );
  assert.equal(
    isISeriesOrGSeriesCableClampConnector(
      conn({ libraryComponentId: "frm-icon-rcv", strainReliefLibraryComponentId: "sr-standoff", slots: [] }),
      catalog
    ),
    false
  );
  assert.equal(isISeriesOrGSeriesCableClampConnector(conn({ libraryComponentId: "frm-g12-rcv", slots: [] }), catalog), false);
  assert.equal(isISeriesOrGSeriesCableClampConnector(conn({ libraryComponentId: "mod-icon" }), catalog), false);
});

test("calculateHarnessShrinkTubing applies 2 in default, 4 in for i-Series/G-Series clamps, and 4 in per multi-leg breakout junction", () => {
  const endpointCatalog: TubingCatalogPart[] = [
    makeCatalogPart({ id: "frm-ita", category: "frame", family: "iCon", partNumber: "410123101", partType: "ITA", side: "ITA", description: "iCon ITA" }),
    makeCatalogPart({ id: "mod-dsub", category: "module", family: "DSUB", partNumber: "DB25", description: "D-Sub" }),
    makeCatalogPart({ id: "mod-90", category: "module", family: "90 Series", partNumber: "510108210", description: "90 Series" })
  ];
  const connectors: SnapshotConnector[] = [
    { id: "c1", reference: "J1", libraryComponentId: "frm-ita", partNumber: "410123101", pins: [], slots: [] },
    { id: "c2", reference: "J2", libraryComponentId: "mod-dsub", partNumber: "DB25", pins: [] },
    { id: "c3", reference: "J3", libraryComponentId: "mod-90", partNumber: "510108210", pins: [] }
  ];
  const junctions = [{ id: "jx", location: { x: 100, y: 100 }, label: "JX-1" }];
  const cableSections = [
    { pathId: "p-trunk", wireName: "section1", fromNodeId: "c1", toNodeId: "jx", sleeving: "wire_braid_under_expandable_sleeving" as const },
    { pathId: "p-leg1", wireName: "section2", fromNodeId: "jx", toNodeId: "c2", sleeving: "expandable_sleeving" as const },
    { pathId: "p-leg2", wireName: "section3", fromNodeId: "jx", toNodeId: "c3", sleeving: "expandable_sleeving" as const }
  ];
  const bundleDiameters = new Map<string, number | null>([
    ["p-trunk", 1.25],
    ["p-leg1", 0.5],
    ["p-leg2", 0.6]
  ]);

  const plan = calculateHarnessShrinkTubing({
    connectors,
    junctions,
    cableSections,
    bundleDiameters,
    sleeveCatalog,
    endpointCatalog
  });

  // Trunk: 4 in at iCon ITA clamp (875001); jx end covered by breakout
  assert.equal(plan.bySection.get("p-trunk")?.lengthIn, CABLE_CLAMP_TUBING_LENGTH_IN);
  assert.equal(plan.bySection.get("p-trunk")?.part?.partNumber, "875001");
  // Legs: 2 in each at D-Sub & 90 Series (875000)
  assert.equal(plan.bySection.get("p-leg1")?.lengthIn, DEFAULT_TUBING_LENGTH_IN);
  assert.equal(plan.bySection.get("p-leg1")?.part?.partNumber, "875000");
  assert.equal(plan.bySection.get("p-leg2")?.lengthIn, DEFAULT_TUBING_LENGTH_IN);
  assert.equal(plan.bySection.get("p-leg2")?.part?.partNumber, "875000");
  // Breakout junction: 4 in sized to max bundle diameter at junction (1.25 in -> 875001)
  assert.equal(plan.junctions.length, 1);
  assert.equal(plan.junctions[0]?.label, "JX-1");
  assert.equal(plan.junctions[0]?.lengthIn, BREAKOUT_JUNCTION_TUBING_LENGTH_IN);
  assert.equal(plan.junctions[0]?.part?.partNumber, "875001");
  // Total = 4 + 4 + 2 + 2 = 12 in
  assert.equal(plan.totalLengthIn, 12);
});

test("calculateHarnessShrinkTubing emits zero tubing for unsleeved sections and bare breakouts", () => {
  const plan = calculateHarnessShrinkTubing({
    connectors: [
      { id: "c1", reference: "J1", pins: [] },
      { id: "c2", reference: "J2", pins: [] },
      { id: "c3", reference: "J3", pins: [] }
    ],
    junctions: [{ id: "jx", location: { x: 0, y: 0 } }],
    cableSections: [
      { pathId: "p1", wireName: "section1", fromNodeId: "c1", toNodeId: "jx", sleeving: "none" },
      { pathId: "p2", wireName: "section2", fromNodeId: "jx", toNodeId: "c2", sleeving: "none" },
      { pathId: "p3", wireName: "section3", fromNodeId: "jx", toNodeId: "c3", sleeving: "none" }
    ],
    bundleDiameters: new Map([["p1", 0.5], ["p2", 0.3], ["p3", 0.3]]),
    sleeveCatalog
  });
  assert.equal(plan.bySection.size, 0);
  assert.equal(plan.junctions.length, 0);
  assert.equal(plan.totalLengthIn, 0);
});

test("patchcord wire codes retain leading zeros and lengths come from the suffix", () => {
  for (const part of ["7-101022202-006", " (7-101022202-006) ", "7-101022202-006 (HALF)"]) {
    assert.deepEqual(parsePatchcordPartNumber(part), { wireCode: "022", lengthIn: 6 });
  }
  assert.equal(parsePatchcordPartNumber("7-101022202-000")?.lengthIn, 0);
  for (const part of ["7-101022202-06", "7-101022202-01X", "7-10102220-006", "M22759/16-22"]) {
    assert.equal(parsePatchcordPartNumber(part), undefined);
  }
});

test("all reviewed patchcord codes size the cable section even when the full part is absent from the BOM catalog", () => {
  const wireCatalog = buildWireDiameterCatalog();
  for (const { attributes } of wireCatalog) {
    const wirePartNumber = `7-101${attributes.patchcordCode}202-024`;
    const diameters = computeCableSectionBundleDiameters({
      snapshot: {
        connectors: [{ id: "c1", reference: "J1", pins: [] }, { id: "c2", reference: "J2", pins: [] }],
        paths: [
          { id: "section", fromConnectorId: "c1", toConnectorId: "c2", pathType: "cable", length: 24 },
          { id: "run", fromConnectorId: "c1", toConnectorId: "c2", pathType: "wire", wirelistManaged: true, wirePartNumber }
        ],
        pinMappings: []
      },
      wireCatalog,
      resolveWire: () => undefined
    });
    assert.equal(diameters.get("section"), 1.155 * attributes.overallDia!, wirePartNumber);
  }
});

test("computeCableSectionBundleDiameters routes wire diameters across junctions and uses 0.001 in placeholder for empty sections", () => {
  const snapshot: DesignSnapshot = {
    connectors: [
      { id: "c1", reference: "J1", pins: [{ id: "1", number: "1" }] },
      { id: "c2", reference: "J2", pins: [{ id: "1", number: "1" }] },
      { id: "c3", reference: "J3", pins: [{ id: "1", number: "1" }] }
    ],
    junctions: [{ id: "jx", location: { x: 0, y: 0 } }],
    paths: [
      { id: "p-trunk", wireName: "section1", fromConnectorId: "c1", toConnectorId: "jx", pathType: "cable", length: 12, sleeving: "expandable_sleeving" },
      { id: "p-leg1", wireName: "section2", fromConnectorId: "jx", toConnectorId: "c2", pathType: "cable", length: 6, sleeving: "expandable_sleeving" },
      { id: "p-leg2", wireName: "section3", fromConnectorId: "jx", toConnectorId: "c3", pathType: "cable", length: 6, sleeving: "none" },
      { id: "w1", fromConnectorId: "", toConnectorId: "", fromLocation: "J1 - 1", toLocation: "J2 - 1", pathType: "wire", wirelistManaged: true, wirePartNumber: "W-BIG" }
    ],
    pinMappings: [],
    bundles: [],
    annotations: []
  };
  const wireCatalog = [{ id: "wire-big", category: "wire", partNumber: "W-BIG", attributes: { overallDia: 1.0 } }];
  const diameters = computeCableSectionBundleDiameters({ snapshot, wireCatalog });
  assert.ok((diameters.get("p-trunk") ?? 0) > 1.15);
  assert.ok((diameters.get("p-leg1") ?? 0) > 1.15);
  assert.equal(diameters.get("p-leg2"), 0.001);
});

test("selectShrinkTubingForBundleDiameter accepts numeric-string sizeRanges and routes colon-delimited wire locations", () => {
  const stringRangeCatalog: TubingCatalogPart[] = [
    {
      id: "tube-str",
      category: "sleeve-tube-braid",
      family: "shrink_tubing",
      partNumber: "875000",
      isActive: true,
      attributes: { sizeRanges: [{ minDia: "0", maxDia: "1", minInclusive: true }] }
    }
  ];
  assert.equal(selectShrinkTubingForBundleDiameter(0.5, stringRangeCatalog)?.partNumber, "875000");

  const snapshot: DesignSnapshot = {
    connectors: [
      { id: "c1", reference: "J1", pins: [{ id: "1", number: "1" }] },
      { id: "c2", reference: "J2", pins: [{ id: "1", number: "1" }] }
    ],
    junctions: [{ id: "jx-id", label: "JX1", location: { x: 0, y: 0 } }],
    paths: [
      { id: "p1", wireName: "section1", fromConnectorId: "c1", toConnectorId: "jx-id", pathType: "cable", length: 12, sleeving: "expandable_sleeving" },
      { id: "p2", wireName: "section2", fromConnectorId: "jx-id", toConnectorId: "c2", pathType: "cable", length: 12, sleeving: "expandable_sleeving" },
      { id: "w1", fromConnectorId: "", toConnectorId: "", fromLocation: "J1:1", toLocation: "JX1:1", pathType: "wire", wirelistManaged: true, wirePartNumber: "W-BIG" }
    ],
    pinMappings: [],
    bundles: [],
    annotations: []
  };
  const diameters = computeCableSectionBundleDiameters({
    snapshot,
    wireCatalog: [{ id: "w-big", category: "wire", partNumber: "W-BIG", attributes: { overallDia: 0.5 } }]
  });
  assert.ok((diameters.get("p1") ?? 0) > 0.57);
  assert.equal(diameters.get("p2"), 0.001);
});
