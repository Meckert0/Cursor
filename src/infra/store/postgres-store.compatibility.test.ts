import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import type { Pool } from "pg";
import { buildSleeveDiameterCatalog, ensureSleeveDiameterCatalog } from "../../domain/sleeve-diameter-catalog.js";
import { ensureCableLabelCatalog } from "../../domain/label-catalog.js";
import { isLabelPart, isSleeveTubeBraidPart } from "../../domain/library.js";
import { PostgresStore } from "./postgres-store.js";
import { PostgresAuthStore } from "../auth/postgres-auth-store.js";
import { MemoryLockManager } from "../locks/memory-lock-manager.js";
import { FileArtifactStorage } from "../storage/file-artifact-storage.js";
import { PassthroughArtifactDownloadUrlResolver } from "../storage/artifact-download-url-resolver.js";
import { buildApp } from "../../app.js";
import { hashPassword } from "../../auth/session.js";
import { ExportQueueService } from "../../services/export-queue.js";
import { buildWireDiameterCatalog, ensureWireDiameterCatalog, WIRE_DIAMETER_CATALOG_USER_ID } from "../../domain/wire-diameter-catalog.js";

test("PostgreSQL media rejects bundled relative URLs before opening a database connection", async () => {
  let accessed = false;
  const pool = {
    query: async () => { accessed = true; throw new Error("Unexpected query"); },
    connect: async () => { accessed = true; throw new Error("Unexpected connection"); }
  } as unknown as Pool;
  const store = new PostgresStore(pool);
  await assert.rejects(store.upsertPartMedia({ partId: "module", viewType: "side_profile", url: "/part-media/vpc-side-profiles/510161101.png" }), /CATALOG_MEDIA_URL: PostgreSQL requires an absolute HTTP\(S\) file URL/);
  assert.equal(accessed, false);
});

async function database(applyBoundaryMigration: boolean, applyLabelZeroMinMigration = applyBoundaryMigration) {
  const db = new PGlite();
  const directory = new URL("../../../db/migrations/", import.meta.url);
  const migrations = (await readdir(directory)).filter((name) => name.endsWith(".sql")).sort();
  for (const name of migrations) {
    if (!applyBoundaryMigration && name.startsWith("031_")) continue;
    if (!applyLabelZeroMinMigration && name.startsWith("033_")) continue;
    await db.exec(await readFile(new URL(name, directory), "utf8"));
  }
  const query = async (sql: string, values?: unknown[]) => {
    const result = await db.query(sql, values);
    return { ...result, rowCount: result.affectedRows ?? result.rows.length };
  };
  const pool = { query, connect: async () => ({ query, release() {} }) } as unknown as Pool;
  return { db, pool, store: new PostgresStore(pool) };
}

for (const migrated of [false, true]) {
  test(`PostgreSQL catalog startup and login work ${migrated ? "with" : "without"} migration 031`, async () => {
    const { db, pool, store } = await database(migrated);
    try {
      assert.equal((await ensureWireDiameterCatalog(store)).inserted, 48);
      assert.deepEqual(await ensureWireDiameterCatalog(store), { inserted: 0, updated: 0, skipped: 48 });
      assert.equal((await store.listPartAliases()).length, 48);
      assert.deepEqual(await ensureSleeveDiameterCatalog(store), { inserted: 7, updated: 0, skipped: 0 });
      assert.deepEqual(await ensureSleeveDiameterCatalog(store), { inserted: 0, updated: 0, skipped: 7 });
      assert.deepEqual(await ensureCableLabelCatalog(store), { inserted: 9, updated: 0, skipped: 0 });
      assert.deepEqual(await ensureCableLabelCatalog(store), { inserted: 0, updated: 0, skipped: 9 });
      const labels = (await store.listLibraryComponents({
        requestingUserId: "viewer", canViewAllUnreviewed: false, canViewInactive: false
      })).filter(isLabelPart);
      assert.equal(labels.length, 9);
      for (const [partNumber, min, max] of [["424120", 0.035, 0.141], ["424122", 0.142, 0.5]] as const) {
        const label = labels.find(part => part.partNumber === partNumber)!;
        assert.equal(label.attributes.fitDiameterMinIn, min);
        assert.equal(label.attributes.fitDiameterMaxIn, max);
        assert.ok(label.description.includes(`dia ${min}–${max} in`));
      }
      const wrapLabel = labels.find((part) => part.partNumber === "271859")!;
      assert.equal(wrapLabel.attributes.fitDiameterMinIn, 0);
      assert.equal(wrapLabel.attributes.fitDiameterMaxIn, 0.16);
      assert.deepEqual(wrapLabel.extraAttributes ?? {}, {});
      const updatedLabel = await store.updateLibraryComponent({
        componentId: wrapLabel.id,
        attributes: { fitDiameterMinIn: 0, maxLines: 4 },
        extraAttributes: { shopBin: "L-1" },
        editedByUserId: "editor"
      });
      assert.ok(updatedLabel && isLabelPart(updatedLabel));
      assert.equal(updatedLabel.attributes.fitDiameterMinIn, 0);
      assert.equal(updatedLabel.attributes.maxLines, 4);
      assert.deepEqual(updatedLabel.extraAttributes, { shopBin: "L-1" });
      const parts = (await store.listLibraryComponents({
        requestingUserId: "viewer", canViewAllUnreviewed: false, canViewInactive: false
      })).filter(isSleeveTubeBraidPart);
      assert.equal(parts.length, 7);
      assert.equal(parts.find((part) => part.partNumber === "875011")?.attributes.sizeRanges?.[0].minInclusive, false);
      assert.equal(parts.find((part) => part.partNumber === "875010")?.attributes.sizeRanges?.[0].minInclusive, true);

      const large = parts.find((part) => part.partNumber === "875011")!;
      const changed = await store.updateLibraryComponent({
        componentId: large.id, attributes: { sizeRanges: [{ minDia: 0.75, maxDia: 1.75, minInclusive: false }] },
        extraAttributes: { shopNote: "Keep this metadata" }, editedByUserId: "editor"
      });
      assert.ok(changed && isSleeveTubeBraidPart(changed));
      assert.equal(changed.attributes.sizeRanges?.[0].minInclusive, false);
      assert.deepEqual(changed.extraAttributes, { shopNote: "Keep this metadata" });
      const metadataOnly = await store.updateLibraryComponent({
        componentId: large.id, extraAttributes: { shopNote: "Updated metadata" }, editedByUserId: "editor"
      });
      assert.ok(metadataOnly && isSleeveTubeBraidPart(metadataOnly));
      assert.equal(metadataOnly.attributes.sizeRanges?.[0].minInclusive, false);
      assert.deepEqual(metadataOnly.extraAttributes, { shopNote: "Updated metadata" });

      const item = { ...buildSleeveDiameterCatalog()[0], attributes: { sizeRanges: [{ minDia: 0, maxDia: 0.75 }] } };
      const ingest = await store.ingestLibraryComponents({ items: [item], requestedByUserId: "editor", dryRun: false });
      assert.equal(ingest.summary.committed, 1);
      const unchanged = await store.getLibraryComponent({
        componentId: item.id!, requestingUserId: "viewer", canViewAllUnreviewed: true, canViewInactive: true
      });
      assert.equal(unchanged?.isReviewed, true, "An equivalent default-inclusive range does not revoke review");

      if (migrated) {
        // Parts written by the previous runtime may have only the SQL flag.
        await db.query("UPDATE parts SET extra_attributes = '{}'::jsonb WHERE id = $1", [large.id]);
        await db.query("UPDATE sleeve_size_ranges SET min_inclusive = FALSE WHERE part_id = $1", [large.id]);
        const legacy = await store.getLibraryComponent({
          componentId: large.id, requestingUserId: "viewer", canViewAllUnreviewed: true, canViewInactive: true
        });
        assert.ok(legacy && isSleeveTubeBraidPart(legacy));
        assert.equal(legacy.attributes.sizeRanges?.[0].minInclusive, false);
      }

      const authStore = new PostgresAuthStore(pool);
      await authStore.createUser({
        username: "postgres-login", email: "postgres-login@example.com", passwordHash: await hashPassword("test-password-123"),
        role: "owner", accountRole: "regular"
      });
      const artifactStorage = new FileArtifactStorage(process.cwd());
      const app = buildApp({
        store, authStore, artifactStorage,
        lockManager: new MemoryLockManager(),
        exportQueue: new ExportQueueService(store, artifactStorage),
        artifactDownloadUrlResolver: new PassthroughArtifactDownloadUrlResolver()
      });
      try {
        const response = await app.inject({
          method: "POST", url: "/v1/auth/login", payload: { email: "postgres-login@example.com", password: "test-password-123" }
        });
        assert.equal(response.statusCode, 200);
        assert.equal(response.json().user.id, "postgres-login");
        assert.ok(response.json().sessionToken);
      } finally {
        await app.close();
      }
    } finally {
      await db.close();
    }
  });
}

test("PostgreSQL wire reconciliation agrees with startup and preserves stock and existing identities", async () => {
  const { db, store } = await database(false);
  try {
    const sql = await readFile(new URL("../../../db/catalog-reconciliations/2026-12-15-wires.sql", import.meta.url), "utf8");
    const catalog = buildWireDiameterCatalog();
    const oldWire = catalog.find(item => item.partNumber === "021800")!;
    await store.ingestLibraryComponents({
      requestedByUserId: WIRE_DIAMETER_CATALOG_USER_ID, dryRun: false,
      items: [
        { ...oldWire, isReviewed: false, stockStatus: "in_stock", partType: undefined, aliases: [],
          attributes: { ...oldWire.attributes, patchcordCode: undefined, construction: undefined, overallWireFoil: false } },
        { ...oldWire, id: "prt-wire-tbd-2-awg", partNumber: "TBD-2-AWG", partType: "WIRE_REFERENCE",
          attributes: { awg: "2", color: "TBD", overallDia: 0.486 }, aliases: [] }
      ]
    });
    await store.upsertPartAlias({ codeSystem: "wire_3digit", code: "001", partId: oldWire.id });
    await assert.rejects(db.exec(sql), /48 exact wire/);
    assert.equal((await db.query("SELECT id FROM parts")).rows.length, 2);
    await store.deletePartAlias({ codeSystem: "wire_3digit", code: "001" });
    await db.exec(sql);
    // Reproduce the catalog on main before migration 034, when only the aliases existed.
    const migration = await readFile(new URL("../../../db/migrations/034_wire_patchcord_code.sql", import.meta.url), "utf8");
    assert.equal((await db.query("SELECT part_id FROM wires WHERE patchcord_code IS NOT NULL")).rows.length, 0);
    await db.exec(migration);
    await assert.rejects(db.exec("UPDATE wires SET patchcord_code = '1' WHERE part_id = 'prt-wire-888527'"), /check constraint/i);
    const viewer = { requestingUserId: "viewer", canViewAllUnreviewed: false, canViewInactive: false };
    const wires = await store.listLibraryComponents(viewer);
    const aliases = await store.listPartAliases();
    assert.equal(wires.length, 48);
    assert.equal(aliases.length, 48);
    for (const item of catalog) {
      const part = wires.find(row => row.id === item.id);
      assert.ok(part && part.category === "wire");
      assert.equal(part.partNumber, item.partNumber);
      assert.equal(part.family, item.family);
      assert.equal(part.description, item.description);
      assert.partialDeepStrictEqual(part.attributes, item.attributes);
      assert.deepEqual(aliases.find(alias => alias.partId === part.id), { partId: part.id, ...item.aliases[0] });
    }
    const preserved = wires.find(row => row.id === oldWire.id);
    assert.ok(preserved && preserved.category === "wire");
    assert.equal(preserved.stockStatus, "in_stock");
    assert.equal(preserved.attributes.overallWireFoil, false);
    await db.exec(sql);
    await db.exec(migration);
    assert.deepEqual(await ensureWireDiameterCatalog(store), { inserted: 0, updated: 1, skipped: 48 });
    assert.equal((await store.listLibraryComponents({ ...viewer, canViewInactive: true })).length, 48);
    assert.deepEqual(await ensureWireDiameterCatalog(store), { inserted: 0, updated: 0, skipped: 48 });
    assert.deepEqual(await store.listLibraryComponents(viewer), wires);
    assert.deepEqual(await store.listPartAliases(), aliases);
    const edited = await store.updateLibraryComponent({
      componentId: "prt-wire-888527", attributes: { color: "Test" }, editedByUserId: "editor"
    });
    assert.ok(edited && edited.category === "wire");
    assert.equal(edited.attributes.patchcordCode, "001");
  } finally {
    await db.close();
  }
});
