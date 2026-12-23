import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { SqliteStore } from "../infra/store/sqlite-store.js";
import { isLabelPart, type LabelAttributes } from "./library.js";
import { buildCableLabelCatalog, ensureCableLabelCatalog } from "./label-catalog.js";

test("cable label catalog defines all 9 parts with exact diameter ranges, line limits, and styles", () => {
  const items = buildCableLabelCatalog();
  assert.deepEqual(
    items.map((item) => {
      const attrs = item.attributes as LabelAttributes;
      return [
        item.partNumber,
        item.family,
        attrs.labelStyle,
        attrs.lengthIn ?? null,
        attrs.fitDiameterMinIn,
        attrs.fitDiameterMaxIn,
        attrs.maxLines,
        attrs.maxCharactersPerLine
      ];
    }),
    [
      ["271859", "Wrap", "Wrap", 1, 0, 0.16, 3, 20],
      ["271862", "Wrap", "Wrap", 7, 0, 1.115, 9, 27],
      ["424120", "Wraptor", "Wraptor", 0.75, 0.035, 0.141, 1, 6],
      ["424122", "Wraptor", "Wraptor", 1.25, 0.142, 0.5, 3, 9],
      ["271903", "Shrink", "Shrink", null, 0.093, 0.25, 3, 14],
      ["271904", "Shrink", "Shrink", null, 0.069, 0.187, 2, 14],
      ["271905", "Shrink", "Shrink", null, 0.032, 0.093, 1, 14],
      ["271906", "Shrink", "Shrink", null, 0.183, 0.5, 4, 24],
      ["269016", "Zip tie", "Zip tie", null, 1, 3.5, 3, 27]
    ]
  );
  assert.equal(new Set(items.map((item) => item.id)).size, 9);
  assert.ok(items.every((item) => item.isActive && item.isReviewed));
});

test("cable label catalog seeds SQLite idempotently and backfills missing attributes without overwriting metadata", async () => {
  const tempDir = await mkdtemp(path.join(os.tmpdir(), "cdt-label-catalog-"));
  const dbPath = path.join(tempDir, "app.db");
  let store: SqliteStore | undefined;
  try {
    store = new SqliteStore(dbPath);
    await store.ingestLibraryComponents({
      requestedByUserId: "editor",
      dryRun: false,
      items: [
        {
          ...buildCableLabelCatalog()[0],
          id: "existing-label",
          description: "Shop custom wrap label description",
          stockStatus: "in_stock",
          attributes: { series: "Legacy" }
        }
      ]
    });

    assert.deepEqual(await ensureCableLabelCatalog(store), { inserted: 8, updated: 1, skipped: 0 });
    store.close();

    store = new SqliteStore(dbPath);
    assert.deepEqual(await ensureCableLabelCatalog(store), { inserted: 0, updated: 0, skipped: 9 });

    const parts = (
      await store.listLibraryComponents({
        requestingUserId: "viewer",
        canViewAllUnreviewed: false,
        canViewInactive: false
      })
    ).filter(isLabelPart);

    assert.equal(parts.length, 9);
    const existing = parts.find((part) => part.partNumber === "271859");
    assert.equal(existing?.id, "existing-label");
    assert.equal(existing?.description, "Shop custom wrap label description");
    assert.equal(existing?.stockStatus, "in_stock");
    assert.equal(existing?.attributes.series, "Legacy");
    assert.equal(existing?.attributes.fitDiameterMinIn, 0);
    assert.equal(existing?.attributes.fitDiameterMaxIn, 0.16);
    assert.equal(existing?.attributes.maxLines, 3);
    assert.equal(existing?.attributes.maxCharactersPerLine, 20);
  } finally {
    store?.close();
    await rm(tempDir, { recursive: true, force: true });
  }
});

test("startup updates existing Wraptor ranges and generated descriptions without changing shop metadata", async () => {
  const store = new SqliteStore(":memory:");
  try {
    const wraptors = buildCableLabelCatalog().filter(item => item.family === "Wraptor");
    const [small, large] = wraptors;
    const custom = "Shop label for heavy wire";
    await store.ingestLibraryComponents({
      requestedByUserId: "editor",
      dryRun: false,
      items: [
        {
          ...small,
          description: small.description.replace("0.035–0.141", "0–0.125"),
          attributes: { ...small.attributes, fitDiameterMinIn: 0, fitDiameterMaxIn: 0.125 }
        },
        {
          ...large,
          id: "imported-424122",
          description: custom,
          stockStatus: "in_stock",
          attributes: { ...large.attributes, fitDiameterMinIn: 0, fitDiameterMaxIn: 0.2 }
        }
      ]
    });

    assert.deepEqual(await ensureCableLabelCatalog(store), { inserted: 7, updated: 2, skipped: 0 });
    assert.deepEqual(await ensureCableLabelCatalog(store), { inserted: 0, updated: 0, skipped: 9 });
    const labels = (await store.listLibraryComponents({
      requestingUserId: "viewer", canViewAllUnreviewed: true, canViewInactive: true
    })).filter(isLabelPart);
    const updatedSmall = labels.find(part => part.id === small.id)!;
    const updatedLarge = labels.find(part => part.id === "imported-424122")!;
    assert.match(updatedSmall.description, /dia 0\.035–0\.141 in/);
    assert.deepEqual(updatedSmall.attributes, small.attributes);
    assert.deepEqual(updatedLarge.attributes, large.attributes);
    assert.equal(updatedLarge.description, custom);
    assert.equal(updatedLarge.stockStatus, "in_stock");
  } finally {
    store.close();
  }
});
