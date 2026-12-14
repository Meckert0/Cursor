"use client";

import { useMemo } from "react";
import { selectCableLabelForBundle } from "../../../../src/domain/cable-label-selection";
import {
  buildConnectorPairTotals,
  buildUniqueWireSections,
  formatBundleDiameterLabel,
  formatEndpointTotalLabel,
  getSleevingLabel,
  readCanvasDraftSnapshot,
  type CableLabel
} from "@/lib/cable-canvas-utils";
import { cableSectionBundleDiameters } from "@/lib/bundle-diameter";
import {
  buildCableSectionMaterialSummary,
  CABLE_MATERIAL_LABELS,
  formatMaterialLength,
  totalCableLabels,
  totalCableSectionMaterials
} from "@/lib/cable-section-materials";
import type { ContactCompatRow, ContactRelationshipRow } from "@/lib/connector-contact-groups";
import type { LibraryComponentDto, RevisionDto } from "@/lib/api";
import { ConnectorModulesSection } from "./connector-modules-section";
import styles from "./details-summary.module.css";

const EMPTY_CATALOG: LibraryComponentDto[] = [];

type JunctionNode = NonNullable<RevisionDto["snapshot"]["junctions"]>[number];

export function DetailsSummary({
  revisionId,
  snapshot,
  connectors: connectorsOverride,
  junctions: junctionsOverride,
  paths: pathsOverride,
  cableLabels: cableLabelsOverride,
  connectorCatalog = EMPTY_CATALOG,
  backshellCatalog = EMPTY_CATALOG,
  strainReliefCatalog = EMPTY_CATALOG,
  wireCatalog = EMPTY_CATALOG,
  sleeveCatalog = EMPTY_CATALOG,
  labelCatalog = EMPTY_CATALOG,
  contactCatalog,
  moduleContactCompat,
  contactRelationships
}: {
  revisionId: string;
  snapshot: RevisionDto["snapshot"];
  connectors?: RevisionDto["snapshot"]["connectors"];
  junctions?: JunctionNode[];
  paths?: RevisionDto["snapshot"]["paths"];
  cableLabels?: CableLabel[];
  connectorCatalog?: LibraryComponentDto[];
  backshellCatalog?: LibraryComponentDto[];
  strainReliefCatalog?: LibraryComponentDto[];
  wireCatalog?: LibraryComponentDto[];
  sleeveCatalog?: LibraryComponentDto[];
  labelCatalog?: LibraryComponentDto[];
  contactCatalog?: LibraryComponentDto[];
  moduleContactCompat?: ContactCompatRow[];
  contactRelationships?: ContactRelationshipRow[];
}) {
  const hasLiveOverrides = connectorsOverride !== undefined && pathsOverride !== undefined;
  const draftSnapshot = useMemo(() => {
    if (hasLiveOverrides) {
      return null;
    }
    return readCanvasDraftSnapshot(revisionId, snapshot);
  }, [hasLiveOverrides, revisionId, snapshot]);

  const connectors = useMemo(() => {
    if (hasLiveOverrides) {
      return connectorsOverride;
    }
    return draftSnapshot?.connectors ?? snapshot.connectors;
  }, [connectorsOverride, draftSnapshot?.connectors, hasLiveOverrides, snapshot.connectors]);

  const junctions = useMemo(() => {
    if (hasLiveOverrides) {
      return junctionsOverride ?? [];
    }
    return draftSnapshot?.junctions ?? snapshot.junctions ?? [];
  }, [draftSnapshot?.junctions, hasLiveOverrides, junctionsOverride, snapshot.junctions]);

  const paths = useMemo(() => {
    if (hasLiveOverrides) {
      return pathsOverride;
    }
    return draftSnapshot?.paths ?? snapshot.paths;
  }, [draftSnapshot?.paths, hasLiveOverrides, pathsOverride, snapshot.paths]);

  const cableLabels = useMemo(() => {
    if (cableLabelsOverride !== undefined) {
      return cableLabelsOverride;
    }
    if (hasLiveOverrides) {
      return snapshot.cableLabels ?? [];
    }
    return draftSnapshot?.cableLabels ?? snapshot.cableLabels ?? [];
  }, [cableLabelsOverride, draftSnapshot?.cableLabels, hasLiveOverrides, snapshot.cableLabels]);

  const uniqueWireSections = useMemo(() => buildUniqueWireSections(paths), [paths]);
  const bundleDiameterBySection = useMemo(
    () =>
      cableSectionBundleDiameters({
        connectors,
        junctions,
        cablePaths: paths,
        wireRuns: snapshot.paths,
        wireCatalog,
        connectorCatalog,
        pinMappings: snapshot.pinMappings
      }),
    [connectorCatalog, connectors, junctions, paths, snapshot.paths, snapshot.pinMappings, wireCatalog]
  );
  const connectorPairTotals = useMemo(
    () =>
      buildConnectorPairTotals({
        connectors,
        junctions,
        paths
      }),
    [connectors, junctions, paths]
  );
  const endpointCatalog = useMemo(
    () => [...connectorCatalog, ...backshellCatalog, ...strainReliefCatalog],
    [backshellCatalog, connectorCatalog, strainReliefCatalog]
  );
  const { sections: materialSections, breakouts: junctionBreakouts } = useMemo(
    () =>
      buildCableSectionMaterialSummary({
        sections: uniqueWireSections,
        bundleDiameters: bundleDiameterBySection,
        sleeveCatalog,
        connectors,
        junctions,
        endpointCatalog
      }),
    [uniqueWireSections, bundleDiameterBySection, sleeveCatalog, connectors, junctions, endpointCatalog]
  );
  const materialTotals = useMemo(
    () => totalCableSectionMaterials(materialSections, junctionBreakouts),
    [materialSections, junctionBreakouts]
  );
  const labelTotals = useMemo(
    () => totalCableLabels({ sections: materialSections, cableLabels, labelCatalog }),
    [cableLabels, labelCatalog, materialSections]
  );

  return (
    <div className={styles.summaryGrid}>
      <ConnectorModulesSection
        revisionId={revisionId}
        snapshot={snapshot}
        connectors={connectors}
        connectorCatalog={connectorCatalog}
        backshellCatalog={backshellCatalog}
        strainReliefCatalog={strainReliefCatalog}
        contactCatalog={contactCatalog}
        moduleContactCompat={moduleContactCompat}
        contactRelationships={contactRelationships}
      />
      <section className={styles.summaryPanel}>
        <h3>Cable sections</h3>
        <ul>
          {uniqueWireSections.length === 0 ? <li>No cable sections yet.</li> : null}
          {materialSections.map((section) => {
            return (
              <li key={section.pathId}>
                <div>
                  {section.wireName}: {section.fromNodeId}
                  {" -> "}
                  {section.toNodeId}, {section.lengthFt} in, {getSleevingLabel(section.sleeving)},{" "}
                  {formatBundleDiameterLabel(section.bundleDiameterIn)}
                </div>
                {section.materials.map((material) => (
                  <div key={material.kind} className={styles.materialLine}>
                    {CABLE_MATERIAL_LABELS[material.kind]}:{" "}
                    {material.part?.partNumber ?? (section.bundleDiameterIn === null ? "diameter unavailable" : "no matching size")}
                    {` (${formatMaterialLength(material.lengthIn)})`}
                  </div>
                ))}
                {cableLabels
                  .filter((label) => label.pathId === section.pathId)
                  .map((label) => {
                    const liveSelection = labelCatalog.length > 0
                      ? selectCableLabelForBundle({
                          bundleDiameterIn: section.bundleDiameterIn,
                          text: label.text,
                          labelStyle: label.labelStyle,
                          labels: labelCatalog
                        })
                      : null;
                    const resolvedPn = liveSelection?.selected?.partNumber ?? label.labelPartNumber ?? null;
                    const resolvedStyle = liveSelection?.selected?.labelStyle ?? label.labelStyle;
                    const textSummary = label.text.trim()
                      ? ` — "${label.text.trim().replace(/\s*\n\s*/g, " / ")}"`
                      : "";
                    return (
                      <div key={label.id} className={styles.materialLine}>
                        Label:{" "}
                        {resolvedPn
                          ? `${resolvedPn}${resolvedStyle ? ` (${resolvedStyle})` : ""}`
                          : section.bundleDiameterIn === null
                            ? "diameter unavailable"
                            : "no matching size"}
                        {textSummary}
                      </div>
                    );
                  })}
              </li>
            );
          })}
          {junctionBreakouts.map((breakout) => (
            <li key={`junction:${breakout.junctionId}`}>
              <div>
                Breakout {breakout.label}: {formatBundleDiameterLabel(breakout.bundleDiameterIn)}
              </div>
              <div className={styles.materialLine}>
                {CABLE_MATERIAL_LABELS[breakout.material.kind]}:{" "}
                {breakout.material.part?.partNumber ??
                  (breakout.bundleDiameterIn === null ? "diameter unavailable" : "no matching size")}
                {` (${formatMaterialLength(breakout.material.lengthIn)})`}
              </div>
            </li>
          ))}
        </ul>
        <div className={styles.materialTotals}>
          <h4>Cable section totals</h4>
          <ul aria-label="Material totals by part number">
            {materialTotals.parts.map((part) => (
              <li key={`${part.kind}:${part.partNumber}`}>
                {CABLE_MATERIAL_LABELS[part.kind]} {part.partNumber ?? "(unresolved size)"}: {formatMaterialLength(part.lengthIn)}
              </li>
            ))}
          </ul>
          <ul aria-label="Cable section length totals" className={styles.lengthTotals}>
            <li>Total cable length: {formatMaterialLength(materialTotals.cableLengthIn)}</li>
            <li>Expandable sleeving total: {formatMaterialLength(materialTotals.byMaterial.expandable_sleeving)}</li>
            <li>Wire braid total: {formatMaterialLength(materialTotals.byMaterial.wire_braid)}</li>
            <li>Shrink tubing total: {formatMaterialLength(materialTotals.byMaterial.shrink_tubing)}</li>
            <li><strong>Total material length: {formatMaterialLength(materialTotals.materialLengthIn)}</strong></li>
          </ul>
        </div>
        <div className={styles.materialTotals} data-testid="details-labels-totals">
          <h4>Labels</h4>
          {labelTotals.totalCount === 0 ? (
            <ul aria-label="Label totals by part number">
              <li>No labels yet.</li>
            </ul>
          ) : (
            <>
              <ul aria-label="Label totals by part number">
                {labelTotals.parts.map((part) => (
                  <li key={`${part.partNumber ?? "unresolved"}:${part.labelStyle ?? ""}`}>
                    {part.partNumber
                      ? `${part.partNumber}${part.labelStyle ? ` (${part.labelStyle})` : ""}`
                      : "(unresolved size)"}
                    : {part.count} ea
                  </li>
                ))}
              </ul>
              <ul aria-label="Overall label totals" className={styles.lengthTotals}>
                <li><strong>Total labels: {labelTotals.totalCount} ea</strong></li>
              </ul>
            </>
          )}
        </div>
      </section>
        <section className={styles.summaryPanel}>
          <h3>Endpoint totals</h3>
          <ul>
            {connectorPairTotals.length === 0 ? <li>No endpoint totals yet.</li> : null}
            {connectorPairTotals.map((pair) => {
              const fromReference = connectors.find((connector) => connector.id === pair.fromConnectorId)?.reference;
              const toReference = connectors.find((connector) => connector.id === pair.toConnectorId)?.reference;
              return (
                <li key={`${pair.fromConnectorId}:${pair.toConnectorId}`}>
                  {formatEndpointTotalLabel({
                    fromReference,
                    toReference,
                    fromId: pair.fromConnectorId,
                    toId: pair.toConnectorId,
                    length: pair.totalLengthFt
                  })}
                </li>
              );
            })}
          </ul>
        </section>
    </div>
  );
}
