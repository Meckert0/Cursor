"use client";

import Link from "next/link";
import { DetailsSection } from "./details-section";
import { useMemo } from "react";
import type { BomResponseDto, LibraryComponentDto, RevisionDto } from "@/lib/api";
import { cableSectionBundleDiameters } from "@/lib/bundle-diameter";
import { buildUniqueWireSections, loadInitialCanvasDraft } from "@/lib/cable-canvas-utils";
import {
  buildCableSectionMaterialSummary,
  CABLE_MATERIAL_LABELS,
  totalCableLabels
} from "@/lib/cable-section-materials";

type BomLineDto = BomResponseDto["lines"][number];
const EMPTY_CATALOG: LibraryComponentDto[] = [];

function normalizeFamily(value: string | undefined): string {
  return (value ?? "").trim().toLowerCase().replace(/[\s-]+/g, "_");
}

function resolutionForCatalogPart(part: LibraryComponentDto | undefined): BomLineDto["resolution"] {
  if (!part) {
    return "not_found";
  }
  if (!part.isActive) {
    return "inactive";
  }
  if (!part.isReviewed) {
    return "unreviewed";
  }
  return "resolved";
}

function bomLineKey(line: Pick<BomLineDto, "category" | "partNumber" | "unit" | "resolution">): string {
  return `${line.category}|${line.partNumber.trim().toLowerCase()}|${line.unit}|${line.resolution}`;
}

function isSectionOrJunctionRef(ref: string): boolean {
  return ref.startsWith("section:") || ref.startsWith("junction:");
}

const CABLE_COVERING_FAMILIES = new Set(["expandable_sleeving", "wire_braid", "shrink_tubing"]);

function isCableSectionMaterialBomLine(line: BomLineDto, cableCoveringPartNumbers: ReadonlySet<string>): boolean {
  const isSectionScoped = line.designRefs.length === 0 || line.designRefs.every(isSectionOrJunctionRef);
  if (!isSectionScoped) {
    return false;
  }
  if (line.category === "sleeving" && CABLE_COVERING_FAMILIES.has(normalizeFamily(line.partNumber))) {
    return true;
  }
  if (line.category !== "sleeve-tube-braid") {
    return false;
  }
  return (
    CABLE_COVERING_FAMILIES.has(normalizeFamily(line.family)) ||
    cableCoveringPartNumbers.has(line.partNumber.trim().toLowerCase())
  );
}

export function reconcileBomWithDraftCableLabels(input: {
  bom: BomResponseDto;
  serverSnapshot: RevisionDto["snapshot"];
  draft: Pick<RevisionDto["snapshot"], "connectors" | "junctions" | "paths" | "cableLabels">;
  connectorCatalog: LibraryComponentDto[];
  wireCatalog: LibraryComponentDto[];
  labelCatalog: LibraryComponentDto[];
}): BomResponseDto {
  const computeTotals = (source: Pick<RevisionDto["snapshot"], "connectors" | "junctions" | "paths" | "cableLabels">) => {
    const sections = buildUniqueWireSections(source.paths);
    const diameters = cableSectionBundleDiameters({
      connectors: source.connectors,
      junctions: source.junctions ?? [],
      cablePaths: source.paths,
      wireRuns: input.serverSnapshot.paths,
      wireCatalog: input.wireCatalog,
      connectorCatalog: input.connectorCatalog,
      pinMappings: input.serverSnapshot.pinMappings
    });
    return totalCableLabels({
      sections: sections.map((section) => ({
        pathId: section.pathId,
        wireName: section.wireName,
        bundleDiameterIn: diameters.get(section.pathId) ?? null
      })),
      cableLabels: source.cableLabels ?? [],
      labelCatalog: input.labelCatalog
    });
  };

  const serverTotals = computeTotals(input.serverSnapshot);
  const draftTotals = computeTotals(input.draft);
  if (JSON.stringify(serverTotals) === JSON.stringify(draftTotals)) {
    return input.bom;
  }

  const serverQtyByPart = new Map<string, number>();
  for (const part of serverTotals.parts) {
    if (part.partNumber) {
      serverQtyByPart.set(part.partNumber.trim().toLowerCase(), part.count);
    }
  }

  const linesByKey = new Map<string, BomLineDto>();
  for (const line of input.bom.lines) {
    if (line.category === "label") {
      if (line.partNumber.startsWith("(unresolved-label")) {
        continue;
      }
      const sectionCount = serverQtyByPart.get(line.partNumber.trim().toLowerCase()) ?? 0;
      const nonSectionRefs = line.designRefs.filter((ref) => !ref.startsWith("section:"));
      const remainingQty = Number((line.quantity - sectionCount).toFixed(4));
      if (remainingQty <= 0 && nonSectionRefs.length === 0) {
        continue;
      }
      if (remainingQty > 0) {
        const nextLine: BomLineDto = {
          ...line,
          quantity: remainingQty,
          designRefs: nonSectionRefs
        };
        linesByKey.set(bomLineKey(nextLine), nextLine);
        continue;
      }
    }
    linesByKey.set(bomLineKey(line), { ...line, designRefs: [...line.designRefs] });
  }

  const catalogById = new Map(input.labelCatalog.map((part) => [part.id, part]));
  const catalogByPn = new Map(input.labelCatalog.map((part) => [part.partNumber.trim().toLowerCase(), part]));

  for (const part of draftTotals.parts) {
    const sectionRefs = part.sections.map((sectionName) => `section:${sectionName}`);
    if (!part.partNumber) {
      const line: BomLineDto = {
        category: "label",
        partNumber: "(unresolved-label)",
        description: "Cable label has no matching size",
        quantity: part.count,
        unit: "ea",
        resolution: "not_found",
        designRefs: sectionRefs
      };
      const key = bomLineKey(line);
      const existing = linesByKey.get(key);
      if (existing) {
        existing.quantity = Number((existing.quantity + line.quantity).toFixed(4));
        existing.designRefs = Array.from(new Set([...existing.designRefs, ...line.designRefs])).sort((left, right) =>
          left.localeCompare(right)
        );
      } else {
        linesByKey.set(key, line);
      }
      continue;
    }

    const catalogPart =
      (part.libraryComponentId ? catalogById.get(part.libraryComponentId) : undefined) ??
      catalogByPn.get(part.partNumber.trim().toLowerCase());
    const resolution = resolutionForCatalogPart(catalogPart);
    const resolvedPn = catalogPart?.partNumber ?? part.partNumber;
    const candidate: BomLineDto = {
      category: "label",
      partNumber: resolvedPn,
      description: catalogPart?.description ?? `Label ${resolvedPn}`,
      family: catalogPart?.family,
      quantity: part.count,
      unit: "ea",
      resolution,
      libraryComponentId: catalogPart?.id ?? part.libraryComponentId,
      designRefs: sectionRefs
    };
    const key = bomLineKey(candidate);
    const existing = linesByKey.get(key);
    if (existing) {
      existing.quantity = Number((existing.quantity + candidate.quantity).toFixed(4));
      existing.designRefs = Array.from(new Set([...existing.designRefs, ...candidate.designRefs])).sort((left, right) =>
        left.localeCompare(right)
      );
    } else {
      linesByKey.set(key, candidate);
    }
  }

  const lines = Array.from(linesByKey.values()).sort((left, right) =>
    bomLineKey(left).localeCompare(bomLineKey(right))
  );
  const unresolved = lines.filter((line) => line.resolution !== "resolved").length;
  return {
    ...input.bom,
    lines,
    summary: {
      totalLines: lines.length,
      resolved: lines.length - unresolved,
      unresolved
    }
  };
}

export function reconcileBomWithCableMaterials(input: {
  bom: BomResponseDto;
  serverSnapshot: RevisionDto["snapshot"];
  source: Pick<RevisionDto["snapshot"], "connectors" | "junctions" | "paths">;
  connectorCatalog: LibraryComponentDto[];
  backshellCatalog?: LibraryComponentDto[];
  strainReliefCatalog?: LibraryComponentDto[];
  wireCatalog: LibraryComponentDto[];
  sleeveCatalog: LibraryComponentDto[];
}): BomResponseDto {
  const sections = buildUniqueWireSections(input.source.paths);
  const bundleDiameters = cableSectionBundleDiameters({
    connectors: input.source.connectors,
    junctions: input.source.junctions ?? [],
    cablePaths: input.source.paths,
    wireRuns: input.serverSnapshot.paths,
    wireCatalog: input.wireCatalog,
    connectorCatalog: input.connectorCatalog,
    pinMappings: input.serverSnapshot.pinMappings
  });
  const endpointCatalog = [
    ...input.connectorCatalog,
    ...(input.backshellCatalog ?? EMPTY_CATALOG),
    ...(input.strainReliefCatalog ?? EMPTY_CATALOG)
  ];
  const { sections: materialSections, breakouts } = buildCableSectionMaterialSummary({
    sections,
    bundleDiameters,
    sleeveCatalog: input.sleeveCatalog,
    connectors: input.source.connectors,
    junctions: input.source.junctions ?? [],
    endpointCatalog
  });

  const cableCoveringPartNumbers = new Set(
    input.sleeveCatalog
      .filter((part) => part.category === "sleeve-tube-braid" && CABLE_COVERING_FAMILIES.has(normalizeFamily(part.family)))
      .map((part) => part.partNumber.trim().toLowerCase())
  );
  const sleeveById = new Map(input.sleeveCatalog.map((part) => [part.id, part]));
  const sleeveByPn = new Map(input.sleeveCatalog.map((part) => [part.partNumber.trim().toLowerCase(), part]));

  const linesByKey = new Map<string, BomLineDto>();
  for (const line of input.bom.lines) {
    if (isCableSectionMaterialBomLine(line, cableCoveringPartNumbers)) {
      continue;
    }
    linesByKey.set(bomLineKey(line), { ...line, designRefs: [...line.designRefs] });
  }

  const appendMaterialLine = (entry: {
    kind: keyof typeof CABLE_MATERIAL_LABELS;
    lengthIn: number;
    bundleDiameterIn: number | null;
    part: { id: string; partNumber: string } | null;
    designRef: string;
  }) => {
    if (entry.lengthIn <= 0) {
      return;
    }
    const label = CABLE_MATERIAL_LABELS[entry.kind];
    const catalogPart = entry.part
      ? sleeveById.get(entry.part.id) ?? sleeveByPn.get(entry.part.partNumber.trim().toLowerCase())
      : undefined;
    const candidate: BomLineDto = catalogPart
      ? {
          category: "sleeve-tube-braid",
          partNumber: catalogPart.partNumber,
          description: catalogPart.description,
          family: catalogPart.family,
          quantity: Number(entry.lengthIn.toFixed(4)),
          unit: "in",
          resolution: resolutionForCatalogPart(catalogPart),
          libraryComponentId: catalogPart.id,
          designRefs: [entry.designRef]
        }
      : {
          category: "sleeving",
          partNumber: entry.kind,
          description: label,
          family: entry.kind,
          quantity: Number(entry.lengthIn.toFixed(4)),
          unit: "in",
          resolution: "not_found",
          designRefs: [entry.designRef],
          notes:
            entry.bundleDiameterIn === null
              ? `Bundle diameter unavailable; unable to select ${label.toLowerCase()} part number`
              : `No ${entry.kind} library part matches this bundle diameter`
        };

    const key = bomLineKey(candidate);
    const existing = linesByKey.get(key);
    if (existing) {
      existing.quantity = Number((existing.quantity + candidate.quantity).toFixed(4));
      existing.designRefs = Array.from(new Set([...existing.designRefs, ...candidate.designRefs])).sort((left, right) =>
        left.localeCompare(right)
      );
      if (!existing.notes && candidate.notes) {
        existing.notes = candidate.notes;
      }
    } else {
      linesByKey.set(key, candidate);
    }
  };

  for (const section of materialSections) {
    for (const material of section.materials) {
      appendMaterialLine({
        kind: material.kind,
        lengthIn: material.lengthIn,
        bundleDiameterIn: section.bundleDiameterIn,
        part: material.part,
        designRef: `section:${section.wireName}`
      });
    }
  }
  for (const breakout of breakouts) {
    appendMaterialLine({
      kind: breakout.material.kind,
      lengthIn: breakout.material.lengthIn,
      bundleDiameterIn: breakout.bundleDiameterIn,
      part: breakout.material.part,
      designRef: `junction:${breakout.label}`
    });
  }

  const lines = Array.from(linesByKey.values()).sort((left, right) =>
    bomLineKey(left).localeCompare(bomLineKey(right))
  );
  const unresolved = lines.filter((line) => line.resolution !== "resolved").length;
  return {
    ...input.bom,
    lines,
    summary: {
      totalLines: lines.length,
      resolved: lines.length - unresolved,
      unresolved
    }
  };
}

export const reconcileBomWithShrinkTubing = reconcileBomWithCableMaterials;

export function DetailsBomSection({
  revisionId,
  snapshot,
  bom,
  connectorCatalog,
  backshellCatalog = EMPTY_CATALOG,
  strainReliefCatalog = EMPTY_CATALOG,
  wireCatalog,
  sleeveCatalog = EMPTY_CATALOG,
  labelCatalog,
  classNames
}: {
  revisionId: string;
  snapshot: RevisionDto["snapshot"];
  bom: BomResponseDto;
  connectorCatalog: LibraryComponentDto[];
  backshellCatalog?: LibraryComponentDto[];
  strainReliefCatalog?: LibraryComponentDto[];
  wireCatalog: LibraryComponentDto[];
  sleeveCatalog?: LibraryComponentDto[];
  labelCatalog: LibraryComponentDto[];
  classNames: {
    bomTableWrap: string;
    bomTable: string;
    bomUnresolved: string;
  };
}) {
  const effectiveBom = useMemo(() => {
    const loaded = loadInitialCanvasDraft(revisionId, snapshot);
    let nextBom = loaded.recoveredDirty
      ? reconcileBomWithDraftCableLabels({
          bom,
          serverSnapshot: snapshot,
          draft: loaded,
          connectorCatalog,
          wireCatalog,
          labelCatalog
        })
      : bom;
    if (sleeveCatalog.length > 0 || loaded.recoveredDirty) {
      nextBom = reconcileBomWithShrinkTubing({
        bom: nextBom,
        serverSnapshot: snapshot,
        source: loaded.recoveredDirty ? loaded : snapshot,
        connectorCatalog,
        backshellCatalog,
        strainReliefCatalog,
        wireCatalog,
        sleeveCatalog
      });
    }
    return nextBom;
  }, [
    backshellCatalog,
    bom,
    connectorCatalog,
    labelCatalog,
    revisionId,
    sleeveCatalog,
    snapshot,
    strainReliefCatalog,
    wireCatalog
  ]);

  return (
    <DetailsSection title="Bill of Materials" testId="details-bom-section" count={effectiveBom.lines.length} unit="line">
      <p>
        Library version {effectiveBom.libraryVersion}. Resolved {effectiveBom.summary.resolved}/
        {effectiveBom.summary.totalLines} lines
        {effectiveBom.summary.unresolved > 0 ? ` (${effectiveBom.summary.unresolved} unresolved)` : ""}.
      </p>
      {effectiveBom.lines.length === 0 ? <p>No BOM lines yet. Add connectors and wires with part numbers.</p> : null}
      {effectiveBom.lines.length > 0 ? (
        <div className={classNames.bomTableWrap} data-testid="details-bom-table">
          <table className={classNames.bomTable}>
            <thead>
              <tr>
                <th>Item</th>
                <th>Category</th>
                <th>Part Number</th>
                <th>Description</th>
                <th>Qty</th>
                <th>Unit</th>
                <th>Status</th>
                <th>Used By</th>
              </tr>
            </thead>
            <tbody>
              {effectiveBom.lines.map((line, index) => (
                <tr
                  key={`${line.category}-${line.partNumber}-${line.unit}-${line.resolution}-${index}`}
                  className={line.resolution === "resolved" ? undefined : classNames.bomUnresolved}
                  data-testid={line.resolution === "resolved" ? "bom-line-resolved" : "bom-line-unresolved"}
                >
                  <td>{index + 1}</td>
                  <td>{line.category}</td>
                  <td>
                    {line.libraryComponentId ? (
                      <Link href={`/library/${line.libraryComponentId}`}>{line.partNumber}</Link>
                    ) : (
                      <Link href="/library">{line.partNumber}</Link>
                    )}
                  </td>
                  <td>{line.description}</td>
                  <td>{line.quantity}</td>
                  <td>{line.unit}</td>
                  <td>{line.resolution}</td>
                  <td>{line.designRefs.join(", ")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </DetailsSection>
  );
}
