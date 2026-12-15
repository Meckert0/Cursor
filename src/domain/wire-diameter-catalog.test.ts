import assert from "node:assert/strict";
import test from "node:test";
import { MemoryStore } from "../infra/store/memory-store.js";
import { createLibraryLookup } from "./bom.js";
import { isWirePart } from "./library.js";
import { buildWireDiameterCatalog, ensureWireDiameterCatalog, WIRE_DIAMETER_CATALOG_USER_ID } from "./wire-diameter-catalog.js";

const viewer = { requestingUserId: "viewer", canViewAllUnreviewed: false, canViewInactive: false };

test("all 48 reviewed wire numbers resolve from their three-digit patchcord codes", async () => {
  const store = new MemoryStore();
  assert.deepEqual(await ensureWireDiameterCatalog(store), { inserted: 48, updated: 0, skipped: 0 });
  const wires = (await store.listLibraryComponents(viewer)).filter(isWirePart);
  const aliases = await store.listPartAliases();
  assert.equal(wires.length, 48);
  assert.equal(aliases.length, 48);
  const lookup = createLibraryLookup(wires, aliases);
  for (const wire of wires) {
    assert.match(wire.partNumber, /^\d{6}$/);
    assert.equal(wire.partType, "WIRE");
    assert.ok((wire.attributes.overallDia ?? 0) > 0);
    const alias = aliases.find(row => row.partId === wire.id);
    assert.equal(alias?.codeSystem, "wire_3digit");
    assert.ok(alias && /^\d{3}$/.test(alias.code));
    assert.equal(wire.attributes.patchcordCode, alias.code);
    assert.equal(lookup.byPartNumber(alias.code, "wire")?.id, wire.id);
  }

  for (const [code, pn, gauge, color, diameter, construction] of [
    ["001", "888527", "2", "Black", 0.486, "single"],
    ["902", "845729", "2", "White", 0.486, "single"],
    ["008", "270763", "8", "Black", 0.26, "single"],
    ["910", "019920", "10", "White", 0.194, "single"],
    ["028", "019211", "28", "Black", 0.049, "single"],
    ["450", "444071", "8", "White/Black", 0.52, "twisted_pair"],
    ["489", "133025", "22", "White/Black", 0.112, "twisted_pair"],
    ["417", "260859", "16", "White/Black", 0.187, "shielded_twisted_pair"],
    ["449", "267334", "26", "White/White-Blue", 0.108, "shielded_twisted_pair"],
    ["116", "036600", "RG-316", "Tan", 0.103, "coax"]
  ] as const) {
    const wire = lookup.byPartNumber(code, "wire");
    assert.ok(wire && isWirePart(wire));
    assert.equal(wire.partNumber, pn);
    const attrs = wire.attributes;
    assert.equal(attrs.awg, construction === "coax" ? undefined : gauge);
    assert.equal(attrs.cableDesignation, construction === "coax" ? gauge : undefined);
    assert.equal(attrs.color, color);
    assert.equal(attrs.overallDia, diameter);
    assert.equal(attrs.construction, construction);
    assert.equal(attrs.numberOfConductors, construction.endsWith("pair") ? 2 : 1);
  }
  assert.equal(lookup.byPartNumber("022", "wire")?.description, "22 AWG Black (Teflon)");
});

test("ensureWireDiameterCatalog inserts missing wires and does not clobber another diameter", async () => {
  const store = new MemoryStore();
  await store.ingestLibraryComponents({
    requestedByUserId: "editor",
    dryRun: false,
    items: [
      {
        id: "user-wire-22",
        category: "wire",
        family: "Shop",
        partNumber: "038037",
        description: "Existing 22 AWG",
        isActive: true,
        stockStatus: "in_stock",
        isReviewed: true,
        attributes: { awg: "22", color: "Black" }
      },
      {
        id: "user-wire-custom",
        category: "wire",
        family: "Shop",
        partNumber: "270763",
        description: "Existing 8 AWG with its own diameter",
        isActive: true,
        stockStatus: "in_stock",
        isReviewed: true,
        attributes: { awg: "8", color: "Black", overallDia: 0.3 }
      }
    ]
  });

  const first = await ensureWireDiameterCatalog(store);
  assert.deepEqual(first, { inserted: 46, updated: 2, skipped: 0 });
  const wires = (await store.listLibraryComponents(viewer)).filter(isWirePart);
  const lookup = createLibraryLookup(wires, await store.listPartAliases());
  const existing22 = lookup.byPartNumber("022", "wire");
  const existing8 = lookup.byPartNumber("008", "wire");
  assert.ok(existing22 && isWirePart(existing22));
  assert.ok(existing8 && isWirePart(existing8));
  assert.equal(existing22.id, "user-wire-22");
  assert.equal(existing22.attributes.overallDia, 0.056);
  assert.equal(existing22.attributes.patchcordCode, "022");
  assert.equal(existing22.description, "Existing 22 AWG");
  assert.equal(existing8.id, "user-wire-custom");
  assert.equal(existing8.attributes.overallDia, 0.3);
  assert.equal(existing8.attributes.patchcordCode, "008");
  assert.equal(wires.length, 48);
  assert.deepEqual(await ensureWireDiameterCatalog(store), { inserted: 0, updated: 0, skipped: 48 });
});

test("wire codes must stay three digits and startup cannot replace a different code", async () => {
  const store = new MemoryStore();
  const wire = buildWireDiameterCatalog()[0];
  for (const patchcordCode of ["1", "1234", "01x", " 01"]) {
    const result = await store.ingestLibraryComponents({
      items: [{ ...wire, attributes: { ...wire.attributes, patchcordCode } }],
      requestedByUserId: "editor", dryRun: false
    });
    assert.equal(result.summary.rejected, 1);
  }
  await store.ingestLibraryComponents({
    items: [{ ...wire, attributes: { ...wire.attributes, patchcordCode: "321" }, aliases: [] }],
    requestedByUserId: "editor", dryRun: false
  });
  await assert.rejects(ensureWireDiameterCatalog(store), /already has patchcord code 321/);
  assert.deepEqual(await store.listPartAliases(), []);
});

test("only superseded catalog placeholders leave the admin list, including already inactive rows", async () => {
  const store = new MemoryStore();
  const catalog = buildWireDiameterCatalog();
  function reference(partNumber: string, replacement: string) {
    const wire = catalog.find(item => item.partNumber === replacement)!;
    return {
      ...wire,
      id: "prt-wire-" + partNumber.toLowerCase(),
      partNumber,
      partType: "WIRE_REFERENCE",
      attributes: { ...wire.attributes, patchcordCode: undefined, color: "TBD" },
      aliases: []
    };
  }
  const superseded = [
    { ...reference("TBD-2-AWG", "888527"), partType: undefined, isActive: false },
    reference("TBD-8-AWG-TP", "444071"),
    reference("TBD-26-AWG-STP", "267334"),
    reference("TBD-RG-316", "036600")
  ];
  await store.ingestLibraryComponents({
    items: [...superseded, reference("TBD-RG-178", "013450")],
    requestedByUserId: WIRE_DIAMETER_CATALOG_USER_ID, dryRun: false
  });
  await store.updateLibraryComponent({ componentId: "prt-wire-tbd-rg-178", notes: "Keep for planning", editedByUserId: "shop" });
  await store.ingestLibraryComponents({
    items: [reference("TBD-RG-179", "036700")],
    requestedByUserId: "shop", dryRun: false
  });
  assert.deepEqual(await ensureWireDiameterCatalog(store), { inserted: 48, updated: 4, skipped: 0 });
  const wires = await store.listLibraryComponents({ ...viewer, canViewInactive: true });
  assert.deepEqual(wires.filter(wire => wire.partNumber.startsWith("TBD-")).map(wire => wire.partNumber).sort(), ["TBD-RG-178", "TBD-RG-179"]);
  assert.deepEqual((await store.listArchivedLibraryComponents()).map(wire => wire.id).sort(), superseded.map(item => item.id).sort());
  assert.deepEqual(await ensureWireDiameterCatalog(store), { inserted: 0, updated: 0, skipped: 48 });
});

test("an assigned code cannot be silently moved to another wire during startup", async () => {
  const store = new MemoryStore();
  const wire = buildWireDiameterCatalog()[0];
  await store.ingestLibraryComponents({
    items: [{ ...wire, id: "shop-wire", partNumber: "OTHER" }], requestedByUserId: "editor", dryRun: false
  });
  await assert.rejects(ensureWireDiameterCatalog(store), /001.*888527.*shop-wire/);
  assert.equal((await store.listLibraryComponents(viewer)).length, 1);
  assert.deepEqual(await store.listPartAliases(), [{ codeSystem: "wire_3digit", code: "001", partId: "shop-wire" }]);
});
