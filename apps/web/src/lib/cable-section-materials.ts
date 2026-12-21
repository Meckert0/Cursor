import { selectCableLabelForBundle } from "../../../../src/domain/cable-label-selection";
import { calculateHarnessShrinkTubing } from "../../../../src/domain/tubing-rules";
import type { LibraryComponentDto, RevisionDto } from "./api";
import type { CableLabel, UniqueWireSection } from "./cable-canvas-utils";
import { selectSleeveForBundleDiameter } from "./bundle-diameter";

export const CABLE_MATERIAL_LABELS = {
  expandable_sleeving: "Expandable sleeving",
  wire_braid: "Wire braid",
  shrink_tubing: "Shrink tubing"
} as const;

type MaterialKind = keyof typeof CABLE_MATERIAL_LABELS;
type FullLengthMaterialKind = "expandable_sleeving" | "wire_braid";

export type CableSectionMaterial = {
  kind: MaterialKind;
  part: { id: string; partNumber: string } | null;
  lengthIn: number;
};

export type CableSectionWithMaterials = UniqueWireSection & {
  bundleDiameterIn: number | null;
  materials: CableSectionMaterial[];
};

export type JunctionBreakoutMaterial = {
  junctionId: string;
  label: string;
  bundleDiameterIn: number | null;
  material: CableSectionMaterial;
};

export type CableSectionMaterialSummary = {
  sections: CableSectionWithMaterials[];
  breakouts: JunctionBreakoutMaterial[];
};

type BuildMaterialsInput = {
  sections: UniqueWireSection[];
  bundleDiameters: Map<string, number | null>;
  sleeveCatalog: LibraryComponentDto[];
  connectors?: RevisionDto["snapshot"]["connectors"];
  junctions?: NonNullable<RevisionDto["snapshot"]["junctions"]>;
  endpointCatalog?: LibraryComponentDto[];
};

/**
 * Builds per-section covering layers (expandable sleeving, wire braid, and
 * endpoint shrink tubing) plus multi-leg breakout junction shrink tubing.
 */
export function buildCableSectionMaterialSummary(input: BuildMaterialsInput): CableSectionMaterialSummary {
  const tubingPlan = calculateHarnessShrinkTubing({
    connectors: input.connectors ?? [],
    junctions: input.junctions ?? [],
    cableSections: input.sections,
    bundleDiameters: input.bundleDiameters,
    sleeveCatalog: input.sleeveCatalog,
    endpointCatalog: input.endpointCatalog ?? []
  });

  const sections: CableSectionWithMaterials[] = input.sections.map((section) => {
    const bundleDiameterIn = input.bundleDiameters.get(section.pathId) ?? null;
    const kinds: FullLengthMaterialKind[] = section.sleeving === "none" ? [] : ["expandable_sleeving"];
    if (section.sleeving === "wire_braid_under_expandable_sleeving") {
      kinds.push("wire_braid");
    }
    const materials: CableSectionMaterial[] = kinds.map((kind) => ({
      kind,
      part: selectSleeveForBundleDiameter({
        sleeving: kind,
        bundleDiameterIn,
        sleeves: input.sleeveCatalog
      }),
      // The existing section model's lengthFt property stores inches.
      lengthIn: section.lengthFt
    }));
    const sectionTubing = tubingPlan.bySection.get(section.pathId);
    if (sectionTubing && sectionTubing.lengthIn > 0) {
      materials.push({
        kind: "shrink_tubing",
        part: sectionTubing.part
          ? { id: sectionTubing.part.id, partNumber: sectionTubing.part.partNumber }
          : null,
        lengthIn: sectionTubing.lengthIn
      });
    }
    return {
      ...section,
      bundleDiameterIn,
      materials
    };
  });

  const breakouts: JunctionBreakoutMaterial[] = tubingPlan.junctions.map((junction) => ({
    junctionId: junction.junctionId,
    label: junction.label,
    bundleDiameterIn: junction.bundleDiameterIn,
    material: {
      kind: "shrink_tubing",
      part: junction.part ? { id: junction.part.id, partNumber: junction.part.partNumber } : null,
      lengthIn: junction.lengthIn
    }
  }));

  return { sections, breakouts };
}

export function buildCableSectionMaterials(input: BuildMaterialsInput): CableSectionWithMaterials[] {
  return buildCableSectionMaterialSummary(input).sections;
}

export function totalCableSectionMaterials(
  sections: CableSectionWithMaterials[],
  breakouts: JunctionBreakoutMaterial[] = []
) {
  const byPart = new Map<string, { kind: MaterialKind; partNumber: string | null; lengthIn: number }>();
  const byMaterial: Record<MaterialKind, number> = {
    expandable_sleeving: 0,
    wire_braid: 0,
    shrink_tubing: 0
  };
  let cableLengthIn = 0;

  const addMaterial = (material: CableSectionMaterial) => {
    const partNumber = material.part?.partNumber ?? null;
    const key = JSON.stringify([material.kind, partNumber]);
    const total = byPart.get(key) ?? { kind: material.kind, partNumber, lengthIn: 0 };
    total.lengthIn += material.lengthIn;
    byPart.set(key, total);
    byMaterial[material.kind] += material.lengthIn;
  };

  for (const section of sections) {
    // The existing section model's lengthFt property stores inches.
    cableLengthIn += section.lengthFt;
    for (const material of section.materials) {
      addMaterial(material);
    }
  }
  for (const breakout of breakouts) {
    addMaterial(breakout.material);
  }

  const kinds = Object.keys(CABLE_MATERIAL_LABELS) as MaterialKind[];
  return {
    cableLengthIn,
    byMaterial,
    materialLengthIn: byMaterial.expandable_sleeving + byMaterial.wire_braid + byMaterial.shrink_tubing,
    parts: [...byPart.values()].sort(
      (left, right) =>
        kinds.indexOf(left.kind) - kinds.indexOf(right.kind) ||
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

type CableLabelInput = {
  sections: Array<{ pathId: string; wireName: string; bundleDiameterIn: number | null }>;
  cableLabels: CableLabel[];
  labelCatalog?: LibraryComponentDto[];
};

export function resolveCableLabels(input: CableLabelInput) {
  const catalog = input.labelCatalog ?? [];
  const sectionByPathId = new Map(input.sections.map((section) => [section.pathId, section]));
  const labels = [];

  for (const label of input.cableLabels) {
    if (!label.pathId) {
      continue;
    }
    const section = sectionByPathId.get(label.pathId);
    if (!section) {
      continue;
    }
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
    labels.push({
      id: label.id,
      text: label.text,
      section: section.wireName,
      partNumber: resolvedPartNumber,
      labelStyle: resolvedStyle,
      libraryComponentId: resolvedComponentId
    });
  }
  return labels;
}

export function totalCableLabels(input: CableLabelInput): CableLabelTotals {
  const labels = resolveCableLabels(input);
  const byPart = new Map<string, CableLabelTotalPart>();
  for (const label of labels) {
    const { partNumber: resolvedPartNumber, labelStyle: resolvedStyle, libraryComponentId: resolvedComponentId } = label;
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
      if (!existing.sections.includes(label.section)) {
        existing.sections.push(label.section);
      }
    } else {
      byPart.set(key, {
        partNumber: resolvedPartNumber,
        labelStyle: resolvedStyle,
        libraryComponentId: resolvedComponentId,
        count: 1,
        sections: [label.section]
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

  return { totalCount: labels.length, parts };
}
