"use client";

import { useMemo } from "react";
import type { LibraryComponentDto, RevisionDto } from "@/lib/api";
import { cableSectionBundleDiameters } from "@/lib/bundle-diameter";
import { buildUniqueWireSections, readCanvasDraftSnapshot } from "@/lib/cable-canvas-utils";
import {
  buildCableSectionMaterialSummary,
  CABLE_MATERIAL_LABELS,
  formatMaterialLength,
  resolveCableLabels,
  totalCableSectionMaterials
} from "@/lib/cable-section-materials";
import { buildConnectorModuleEntries } from "@/lib/connector-contact-groups";
import { connectorParts, groupLabelMarkings } from "@/lib/details-parts";
import { buildColumnsCounted } from "@/lib/wirelist-columns-counted";
import { snapshotToWirelistRows } from "@/lib/wirelist-utils";
import { DetailsSection } from "./details-section";
import { WirelistColumnsCountedPanel } from "./wirelist-columns-counted-panel";
import styles from "./details-purchasing-bom.module.css";

const EMPTY_CATALOG: LibraryComponentDto[] = [];

export function DetailsPurchasingBom({
  revisionId,
  snapshot,
  connectorCatalog = EMPTY_CATALOG,
  backshellCatalog = EMPTY_CATALOG,
  strainReliefCatalog = EMPTY_CATALOG,
  sleeveCatalog = EMPTY_CATALOG,
  wireCatalog = EMPTY_CATALOG,
  labelCatalog = EMPTY_CATALOG
}: {
  revisionId: string;
  snapshot: RevisionDto["snapshot"];
  connectorCatalog?: LibraryComponentDto[];
  backshellCatalog?: LibraryComponentDto[];
  strainReliefCatalog?: LibraryComponentDto[];
  sleeveCatalog?: LibraryComponentDto[];
  wireCatalog?: LibraryComponentDto[];
  labelCatalog?: LibraryComponentDto[];
}) {
  const rows = useMemo(() => snapshotToWirelistRows(snapshot), [snapshot]);
  const counted = useMemo(() => buildColumnsCounted(rows), [rows]);
  const draft = useMemo(() => readCanvasDraftSnapshot(revisionId, snapshot), [revisionId, snapshot]);
  const { definitions, totals } = useMemo(() => {
    const entries = buildConnectorModuleEntries({
      connectors: draft.connectors, connectorCatalog, backshellCatalog, strainReliefCatalog
    });
    return connectorParts(entries);
  }, [draft, connectorCatalog, backshellCatalog, strainReliefCatalog]);

  const { materials, canvasLabels } = useMemo(() => {
    const bundleDiameters = cableSectionBundleDiameters({
      connectors: draft.connectors,
      junctions: draft.junctions ?? [],
      cablePaths: draft.paths,
      wireRuns: snapshot.paths,
      wireCatalog,
      connectorCatalog,
      pinMappings: snapshot.pinMappings
    });
    const { sections, breakouts } = buildCableSectionMaterialSummary({
      sections: buildUniqueWireSections(draft.paths),
      bundleDiameters,
      sleeveCatalog,
      connectors: draft.connectors,
      junctions: draft.junctions,
      endpointCatalog: [...connectorCatalog, ...backshellCatalog, ...strainReliefCatalog]
    });
    return {
      materials: totalCableSectionMaterials(sections, breakouts).parts,
      canvasLabels: resolveCableLabels({ sections, cableLabels: draft.cableLabels ?? [], labelCatalog })
    };
  }, [draft, snapshot, wireCatalog, connectorCatalog, backshellCatalog, strainReliefCatalog, sleeveCatalog, labelCatalog]);

  const labels = useMemo(() => groupLabelMarkings(canvasLabels, rows, labelCatalog), [canvasLabels, rows, labelCatalog]);
  const canvasGroups = labels.filter(group => group.canvasCount > 0);
  const labelCount = labels.reduce((sum, group) => sum + group.markings.length, 0);

  return (
    <>
      <DetailsSection title="Canvas" count={draft.connectors.length} unit="connector" testId="details-canvas-section">
        <div className={styles.canvas}>
          <section>
            <h3>Connectors</h3>
            {!definitions.length && <p>No connectors yet.</p>}
            {definitions.map(({ entry, parts }) => (
              <article key={entry.key} className={entry.frame ? styles.slot : styles.connector}
                aria-label={`${entry.kind === "frame" ? "Frame" : "Module"} ${entry.designator}`}>
                <h4>{entry.designator}</h4>
                <div>
                  {parts.length === 0 && <p>No part selected</p>}
                  {parts.map((part, index) => (
                    <div className={styles.part} key={index}>
                      <span>{part.kind}</span><strong>{part.partNumber}</strong>
                    </div>
                  ))}
                  {entry.description && <p>{entry.description}</p>}
                </div>
              </article>
            ))}
          </section>
          <section>
            <h3>Parts</h3>
            {!totals.length && !materials.length && !canvasGroups.length ? <p>No canvas parts yet.</p> : (
              <table className={styles.parts} aria-label="Combined canvas parts">
                <thead><tr><th>Item</th><th>Part number</th><th>Qty</th></tr></thead>
                <tbody>
                  {totals.map(part => (
                    <tr key={part.partNumber}><td>{part.kind}</td><td>{part.partNumber}</td><td>{part.count} ea</td></tr>
                  ))}
                  {materials.map(part => (
                    <tr key={`material:${part.kind}:${part.partNumber}`}>
                      <td>{CABLE_MATERIAL_LABELS[part.kind]}</td>
                      <td>{part.partNumber ?? "(unresolved size)"}</td>
                      <td>{formatMaterialLength(part.lengthIn)}</td>
                    </tr>
                  ))}
                  {canvasGroups.map(group => (
                    <tr key={`label:${group.partNumber}:${group.style}`}>
                      <td>Label{group.style && ` · ${group.style}`}</td>
                      <td>{group.partNumber ?? "(unresolved size)"}</td>
                      <td>{group.canvasCount} ea</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </div>
      </DetailsSection>

      <DetailsSection title="Wirelist" count={counted.rowCount} unit="run" testId="details-wirelist-section">
        <WirelistColumnsCountedPanel
          counted={counted}
          description={`${counted.preterminatedEnds} pre-terminated ends marked W/CBL`}
        />
      </DetailsSection>

      <DetailsSection title="Labels" count={labelCount} unit="label" testId="details-labels-section">
        <h3>Cable labels</h3>
        {!labels.length ? <p>No labels yet.</p> : (
          <ul className={styles.labels} aria-label="Labels by part number">
            {labels.map(group => (
              <li key={`${group.partNumber}:${group.style}`}>
                <div className={styles.labelHeading}>
                  <strong>{group.partNumber ?? "(unresolved size)"}</strong>
                  {group.style && <span>{group.style}</span>}
                  <span>{group.markings.length} ea</span>
                </div>
                <ul aria-label={`Markings for ${group.partNumber ?? "unresolved label"}`}>
                  {group.markings.map(marking => (
                    <li key={marking.key}>
                      <span>{marking.source}</span>
                      <span className={styles.marking}>{marking.text.trim() ? marking.text : "No marking"}</span>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        )}
      </DetailsSection>
    </>
  );
}
