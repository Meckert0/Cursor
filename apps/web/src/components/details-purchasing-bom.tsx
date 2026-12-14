"use client";

import { useMemo } from "react";
import type { LibraryComponentDto, RevisionDto } from "@/lib/api";
import { cableSectionBundleDiameters } from "@/lib/bundle-diameter";
import { buildUniqueWireSections, readCanvasDraftSnapshot } from "@/lib/cable-canvas-utils";
import { totalCableLabels } from "@/lib/cable-section-materials";
import { buildColumnsCounted, buildConnectorCounts } from "@/lib/wirelist-columns-counted";
import { snapshotToWirelistRows } from "@/lib/wirelist-utils";
import { WirelistColumnsCountedPanel } from "./wirelist-columns-counted-panel";
import styles from "./details-purchasing-bom.module.css";

const EMPTY_CATALOG: LibraryComponentDto[] = [];

export function DetailsPurchasingBom({
  revisionId,
  snapshot,
  connectorCatalog = EMPTY_CATALOG,
  wireCatalog = EMPTY_CATALOG,
  labelCatalog = EMPTY_CATALOG
}: {
  revisionId: string;
  snapshot: RevisionDto["snapshot"];
  connectorCatalog?: LibraryComponentDto[];
  wireCatalog?: LibraryComponentDto[];
  labelCatalog?: LibraryComponentDto[];
}) {
  const columnsCounted = useMemo(() => buildColumnsCounted(snapshotToWirelistRows(snapshot)), [snapshot]);
  const draft = useMemo(() => readCanvasDraftSnapshot(revisionId, snapshot), [revisionId, snapshot]);
  const connectorItems = useMemo(() => buildConnectorCounts(draft.connectors), [draft.connectors]);
  const labelTotals = useMemo(() => {
    const sections = buildUniqueWireSections(draft.paths);
    const bundleDiameters = cableSectionBundleDiameters({
      connectors: draft.connectors,
      junctions: draft.junctions ?? [],
      cablePaths: draft.paths,
      wireRuns: snapshot.paths,
      wireCatalog,
      connectorCatalog,
      pinMappings: snapshot.pinMappings
    });
    return totalCableLabels({
      sections: sections.map((section) => ({
        pathId: section.pathId,
        wireName: section.wireName,
        bundleDiameterIn: bundleDiameters.get(section.pathId) ?? null
      })),
      cableLabels: draft.cableLabels ?? [],
      labelCatalog
    });
  }, [connectorCatalog, draft, labelCatalog, snapshot.paths, snapshot.pinMappings, wireCatalog]);

  return (
    <>
      <WirelistColumnsCountedPanel
        counted={columnsCounted}
        description={`${columnsCounted.rowCount} wirelist row(s) counted, ${columnsCounted.preterminatedEnds} W/CBL end(s). These quantities come from the wirelist. The bill of materials is at the bottom of this page.`}
      />

      <section className={styles.card} data-testid="details-connectors-section">
        <h2>Connector parts</h2>
        <p>Connector, module, frame, backshell, and strain relief part numbers from the canvas. One each per use.</p>
        {connectorItems.length === 0 ? <p className={styles.empty}>No connector part numbers yet.</p> : null}
        {connectorItems.length > 0 ? (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Part Number</th>
                  <th>Qty</th>
                  <th>Unit</th>
                  <th>References</th>
                </tr>
              </thead>
              <tbody>
                {connectorItems.map((item) => (
                  <tr key={item.value}>
                    <td>{item.value}</td>
                    <td>{item.qty}</td>
                    <td>{item.unit}</td>
                    <td>{item.sources.join(", ")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </section>

      <section className={styles.card} data-testid="details-labels-section">
        <h2>Cable labels</h2>
        <p>
          Cable label part numbers from the canvas. One each per snapped label
          {labelTotals.totalCount > 0 ? ` (${labelTotals.totalCount} total)` : ""}.
        </p>
        {labelTotals.parts.length === 0 ? <p className={styles.empty}>No cable label part numbers yet.</p> : null}
        {labelTotals.parts.length > 0 ? (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Part Number</th>
                  <th>Style</th>
                  <th>Qty</th>
                  <th>Unit</th>
                  <th>Sections</th>
                </tr>
              </thead>
              <tbody>
                {labelTotals.parts.map((item) => (
                  <tr key={`${item.partNumber ?? "unresolved"}:${item.labelStyle ?? ""}`}>
                    <td>{item.partNumber ?? "(unresolved size)"}</td>
                    <td>{item.labelStyle ?? "—"}</td>
                    <td>{item.count}</td>
                    <td>ea</td>
                    <td>{item.sections.join(", ")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </section>
    </>
  );
}
