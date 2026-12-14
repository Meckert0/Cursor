import { selectCableLabelForBundle } from "../../../../src/domain/cable-label-selection";
import type { LibraryComponentDto } from "./api";
import type { CableLabel, UniqueWireSection } from "./cable-canvas-utils";
import { selectSleeveForBundleDiameter } from "./bundle-diameter";

export const CABLE_MATERIAL_LABELS = {
  expandable_sleeving: "Expandable sleeving",
  wire_braid: "Wire braid"
} as const;

type MaterialKind = keyof typeof CABLE_MATERIAL_LABELS;

export type CableSectionMaterial = {
  kind: MaterialKind;
  part: { id: string; partNumber: string } | null;
};

export type CableSectionWithMaterials = UniqueWireSection & {
  bundleDiameterIn: number | null;
  materials: CableSectionMaterial[];
};

/** A braided section uses a full length of each layer. Tubing is not yet applied. */
export function buildCableSectionMaterials(input: {
  sections: UniqueWireSection[];
  bundleDiameters: Map<string, number | null>;
  sleeveCatalog: LibraryComponentDto[];
}): CableSectionWithMaterials[] {
  return input.sections.map((section) => {
    const bundleDiameterIn = input.bundleDiameters.get(section.pathId) ?? null;
    const kinds: MaterialKind[] = section.sleeving === "none" ? [] : ["expandable_sleeving"];
    if (section.sleeving === "wire_braid_under_expandable_sleeving") {
      kinds.push("wire_braid");
    }
    return {
      ...section,
      bundleDiameterIn,
      materials: kinds.map((kind) => ({
        kind,
        part: selectSleeveForBundleDiameter({
          sleeving: kind,
          bundleDiameterIn,
          sleeves: input.sleeveCatalog
        })
      }))
    };
  });
}

export function totalCableSectionMaterials(sections: CableSectionWithMaterials[]) {
  const byPart = new Map<string, { kind: MaterialKind; partNumber: string | null; lengthIn: number }>();
  const byMaterial: Record<MaterialKind, number> = { expandable_sleeving: 0, wire_braid: 0 };
  let cableLengthIn = 0;
  for (const section of sections) {
    // The existing section model's lengthFt property stores inches.
    const lengthIn = section.lengthFt;
    cableLengthIn += lengthIn;
    for (const material of section.materials) {
      const partNumber = material.part?.partNumber ?? null;
      const key = JSON.stringify([material.kind, partNumber]);
      const total = byPart.get(key) ?? { kind: material.kind, partNumber, lengthIn: 0 };
      total.lengthIn += lengthIn;
      byPart.set(key, total);
      byMaterial[material.kind] += lengthIn;
    }
  }
  const kinds = Object.keys(CABLE_MATERIAL_LABELS) as MaterialKind[];
  return {
    cableLengthIn,
    byMaterial,
    materialLengthIn: byMaterial.expandable_sleeving + byMaterial.wire_braid,
    parts: [...byPart.values()].sort(
      (left, right) => kinds.indexOf(left.kind) - kinds.indexOf(right.kind) ||
        (left.partNumber ?? "~").localeCompare(right.partNumber ?? "~")
    )
  };
}

export function formatMaterialLength(lengthIn: number): string {
  return `${Number(lengthIn.toFixed(3))} in`;
}

export type CableLabelTotalPart = {
  partNumber: string | null;
  labelStyle: string | null;
  libraryComponentId?: string;
  count: number;
  sections: string[];
};

export type CableLabelTotals = {
  totalCount: number;
  parts: CableLabelTotalPart[];
};

export function totalCableLabels(input: {
  sections: Array<{ pathId: string; wireName: string; bundleDiameterIn: number | null }>;
  cableLabels: CableLabel[];
  labelCatalog?: LibraryComponentDto[];
}): CableLabelTotals {
  const catalog = input.labelCatalog ?? [];
  const sectionByPathId = new Map(input.sections.map((section) => [section.pathId, section]));
  const byPart = new Map<string, CableLabelTotalPart>();
  let totalCount = 0;

  for (const label of input.cableLabels) {
    if (!label.pathId) {
      continue;
    }
    const section = sectionByPathId.get(label.pathId);
    if (!section) {
      continue;
    }
    totalCount += 1;
    const liveSelection =
      catalog.length > 0
        ? selectCableLabelForBundle({
            bundleDiameterIn: section.bundleDiameterIn,
            text: label.text,
            labelStyle: label.labelStyle,
            labels: catalog
          })
        : null;
    const resolvedPartNumber = liveSelection?.selected?.partNumber ?? label.labelPartNumber?.trim() ?? null;
    const resolvedStyle = liveSelection?.selected?.labelStyle ?? label.labelStyle?.trim() ?? null;
    const resolvedComponentId = liveSelection?.selected?.id ?? label.labelComponentId;
    const key = resolvedPartNumber
      ? `pn:${resolvedPartNumber.toLowerCase()}`
      : `unresolved:${(resolvedStyle ?? "").toLowerCase()}`;
    const existing = byPart.get(key);
    if (existing) {
      existing.count += 1;
      if (!existing.labelStyle && resolvedStyle) {
        existing.labelStyle = resolvedStyle;
      }
      if (!existing.libraryComponentId && resolvedComponentId) {
        existing.libraryComponentId = resolvedComponentId;
      }
      if (!existing.sections.includes(section.wireName)) {
        existing.sections.push(section.wireName);
      }
    } else {
      byPart.set(key, {
        partNumber: resolvedPartNumber,
        labelStyle: resolvedStyle,
        libraryComponentId: resolvedComponentId,
        count: 1,
        sections: [section.wireName]
      });
    }
  }

  const parts = Array.from(byPart.values())
    .map((entry) => ({
      ...entry,
      sections: [...entry.sections].sort((left, right) => left.localeCompare(right))
    }))
    .sort((left, right) => {
      if (left.partNumber === null && right.partNumber === null) {
        return (left.labelStyle ?? "").localeCompare(right.labelStyle ?? "");
      }
      if (left.partNumber === null) {
        return 1;
      }
      if (right.partNumber === null) {
        return -1;
      }
      return left.partNumber.localeCompare(right.partNumber);
    });

  return { totalCount, parts };
}
