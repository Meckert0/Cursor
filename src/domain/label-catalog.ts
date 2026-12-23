import { makePartId } from "./cpq-import/part-id.js";
import { CABLE_LABEL_STYLES, type CableLabelStyle } from "./cable-label-selection.js";
import {
  isLabelPart,
  type LabelAttributes,
  type LibraryIngestResult,
  type PartIngestItem,
  type PartWithAttributes
} from "./library.js";

const CATALOG_USER_ID = "cable-label-catalog";

export { CABLE_LABEL_STYLES, type CableLabelStyle };

interface CableLabelSeedEntry {
  partNumber: string;
  labelStyle: CableLabelStyle;
  wrapIn?: number;
  fitDiameterMinIn: number;
  fitDiameterMaxIn: number;
  maxLines: number;
  maxCharactersPerLine: number;
  normalApplications: string;
}

const CABLE_LABEL_SPECS: readonly CableLabelSeedEntry[] = [
  {
    partNumber: "271859",
    labelStyle: "Wrap",
    wrapIn: 1.0,
    fitDiameterMinIn: 0,
    fitDiameterMaxIn: 0.16,
    maxLines: 3,
    maxCharactersPerLine: 20,
    normalApplications: "Small Cable Assemblies, Individual Wires(16 - 12AWG), Coax, CAT5"
  },
  {
    partNumber: "271862",
    labelStyle: "Wrap",
    wrapIn: 7.0,
    fitDiameterMinIn: 0,
    fitDiameterMaxIn: 1.115,
    maxLines: 9,
    maxCharactersPerLine: 27,
    normalApplications: "Large Cable Assemblies, Ribbon Cable, Individual Cables (4-10AWG), SCSI"
  },
  {
    partNumber: "424120",
    labelStyle: "Wraptor",
    wrapIn: 0.75,
    fitDiameterMinIn: 0.035,
    fitDiameterMaxIn: 0.141,
    maxLines: 1,
    maxCharactersPerLine: 6,
    normalApplications: "Individual wires: 14-28 AWG, RG316, RG179, RG178, FLEX 402. 22-24 AWG T/P"
  },
  {
    partNumber: "424122",
    labelStyle: "Wraptor",
    wrapIn: 1.25,
    fitDiameterMinIn: 0.142,
    fitDiameterMaxIn: 0.5,
    maxLines: 3,
    maxCharactersPerLine: 9,
    normalApplications: "6-12AWG"
  },
  {
    partNumber: "271903",
    labelStyle: "Shrink",
    fitDiameterMinIn: 0.093,
    fitDiameterMaxIn: 0.25,
    maxLines: 3,
    maxCharactersPerLine: 14,
    normalApplications: "Individual wires: 8 - 14AWG, RG 316, 179, Twinax, T-Flex 402"
  },
  {
    partNumber: "271904",
    labelStyle: "Shrink",
    fitDiameterMinIn: 0.069,
    fitDiameterMaxIn: 0.187,
    maxLines: 2,
    maxCharactersPerLine: 14,
    normalApplications: "Double ended Mini/Micro Power & Coax Patchcords"
  },
  {
    partNumber: "271905",
    labelStyle: "Shrink",
    fitDiameterMinIn: 0.032,
    fitDiameterMaxIn: 0.093,
    maxLines: 1,
    maxCharactersPerLine: 14,
    normalApplications: "Individual wires: 16 - 28AWG"
  },
  {
    partNumber: "271906",
    labelStyle: "Shrink",
    fitDiameterMinIn: 0.183,
    fitDiameterMaxIn: 0.5,
    maxLines: 4,
    maxCharactersPerLine: 24,
    normalApplications: "Individual wires: 1 - 6AWG"
  },
  {
    partNumber: "269016",
    labelStyle: "Zip tie",
    fitDiameterMinIn: 1,
    fitDiameterMaxIn: 3.5,
    maxLines: 3,
    maxCharactersPerLine: 27,
    normalApplications: "Large Cable Assemblies"
  }
];

function buildLabelDescription(spec: CableLabelSeedEntry): string {
  const wrapPart = spec.wrapIn !== undefined ? `, ${spec.wrapIn.toFixed(2)}" wrap` : "";
  return `${spec.labelStyle} label${wrapPart}, dia ${spec.fitDiameterMinIn}–${spec.fitDiameterMaxIn} in (${spec.maxLines}×${spec.maxCharactersPerLine}) — ${spec.normalApplications}`;
}

export function buildCableLabelCatalog(): PartIngestItem[] {
  return CABLE_LABEL_SPECS.map((spec) => {
    const attributes: LabelAttributes = {
      labelStyle: spec.labelStyle,
      ...(spec.wrapIn !== undefined ? { lengthIn: spec.wrapIn } : {}),
      fitDiameterMinIn: spec.fitDiameterMinIn,
      fitDiameterMaxIn: spec.fitDiameterMaxIn,
      maxLines: spec.maxLines,
      maxCharactersPerLine: spec.maxCharactersPerLine,
      textAllowanceNotes: spec.normalApplications
    };
    return {
      id: makePartId("label", spec.partNumber),
      category: "label",
      family: spec.labelStyle,
      partNumber: spec.partNumber,
      description: buildLabelDescription(spec),
      isActive: true,
      isReviewed: true,
      stockStatus: "unknown",
      notes: spec.normalApplications,
      attributes
    };
  });
}

interface CableLabelCatalogStore {
  listLibraryComponents(input: {
    requestingUserId: string;
    canViewAllUnreviewed: boolean;
    canViewInactive: boolean;
  }): Promise<PartWithAttributes[]>;
  ingestLibraryComponents(input: {
    items: PartIngestItem[];
    requestedByUserId: string;
    dryRun: boolean;
  }): Promise<LibraryIngestResult>;
  updateLibraryComponent(input: {
    componentId: string;
    description?: string;
    attributes?: Partial<LabelAttributes>;
    editedByUserId?: string;
  }): Promise<PartWithAttributes | null>;
}

const SYNCED_LABEL_KEYS: Array<keyof LabelAttributes> = [
  "labelStyle",
  "lengthIn",
  "fitDiameterMinIn",
  "fitDiameterMaxIn",
  "maxLines",
  "maxCharactersPerLine",
  "textAllowanceNotes"
];

const PREVIOUS_WRAPTOR_MAX_IN = new Map([
  ["424120", 0.125],
  ["424122", 0.2]
]);

/** Seed missing labels and refresh catalog specifications without overwriting shop metadata. */
export async function ensureCableLabelCatalog(store: CableLabelCatalogStore) {
  const existing = await store.listLibraryComponents({
    requestingUserId: CATALOG_USER_ID,
    canViewAllUnreviewed: true,
    canViewInactive: true
  });
  const byPartNumber = new Map(
    existing.filter(isLabelPart).map((part) => [part.partNumber.trim().toLowerCase(), part])
  );
  const missing: PartIngestItem[] = [];
  let updated = 0;
  let skipped = 0;
  for (const item of buildCableLabelCatalog()) {
    const found = byPartNumber.get(item.partNumber.toLowerCase());
    if (!found) {
      missing.push(item);
      continue;
    }
    const desired = item.attributes as LabelAttributes;
    const patch: Partial<LabelAttributes> = {};
    for (const key of SYNCED_LABEL_KEYS) {
      const targetValue = desired[key];
      if (targetValue === undefined) {
        continue;
      }
      const currentValue = found.attributes[key];
      if (currentValue === undefined || (found.id === item.id && currentValue !== targetValue)) {
        (patch as Record<string, unknown>)[key] = targetValue;
      }
    }
    // Imported labels may have different IDs. Upgrade only the previous catalog range
    // and replace the description only when it still matches the generated wording.
    const previousMax = PREVIOUS_WRAPTOR_MAX_IN.get(item.partNumber);
    let description: string | undefined;
    if (previousMax !== undefined) {
      if (found.attributes.fitDiameterMinIn === 0 && found.attributes.fitDiameterMaxIn === previousMax) {
        patch.fitDiameterMinIn = desired.fitDiameterMinIn;
        patch.fitDiameterMaxIn = desired.fitDiameterMaxIn;
      }
      const previousDescription = item.description.replace(
        `dia ${desired.fitDiameterMinIn}–${desired.fitDiameterMaxIn} in`, `dia 0–${previousMax} in`
      );
      if (found.description === previousDescription && found.description !== item.description) {
        description = item.description;
      }
    }
    if (Object.keys(patch).length > 0 || description !== undefined) {
      await store.updateLibraryComponent({
        componentId: found.id,
        description,
        attributes: patch,
        editedByUserId: CATALOG_USER_ID
      });
      updated += 1;
    } else {
      skipped += 1;
    }
  }
  if (missing.length > 0) {
    const result = await store.ingestLibraryComponents({
      items: missing,
      requestedByUserId: CATALOG_USER_ID,
      dryRun: false
    });
    if (result.summary.rejected > 0) {
      throw new Error(
        `Cable label catalog ingest rejected ${result.summary.rejected} item(s): ${result.results
          .filter((row) => row.status === "rejected")
          .map((row) => row.message ?? "rejected")
          .join("; ")}`
      );
    }
  }
  return { inserted: missing.length, updated, skipped };
}
