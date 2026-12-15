import { makePartId } from "./cpq-import/part-id.js";
import {
  isWirePart,
  type LibraryIngestResult,
  type PartAlias,
  type PartIngestItem,
  type PartWithAttributes,
  type WireAttributes
} from "./library.js";

export const WIRE_DIAMETER_CATALOG_USER_ID = "wire-diameter-catalog";
const PATCHCORD_CODE_SYSTEM = "wire_3digit";

const PROFILES = {
  single: { family: "Single", construction: "single" },
  teflon: { family: "Teflon", construction: "single" },
  "T/P": { family: "Twisted pair", construction: "twisted_pair" },
  "ST/P": { family: "Shielded twisted pair", construction: "shielded_twisted_pair" },
  coax: { family: "Coax", construction: "coax" }
} as const;

type WireRow = [
  partNumber: string,
  gaugeOrDesignation: string,
  overallDia: number,
  color: string,
  patchcordCode: string,
  profile: keyof typeof PROFILES
];

// Overall cable diameters in inches. Codes and part numbers are identifiers, including leading zeros.
const WIRES: WireRow[] = [
  ["888527", "2", 0.486, "Black", "001", "single"],
  ["845729", "2", 0.486, "White", "902", "single"],
  ["270763", "8", 0.26, "Black", "008", "teflon"],
  ["270733", "8", 0.26, "White", "908", "teflon"],
  ["269247", "10", 0.194, "Black", "010", "teflon"],
  ["019920", "10", 0.194, "White", "910", "teflon"],
  ["019810", "12", 0.159, "Black", "012", "teflon"],
  ["019910", "12", 0.159, "White", "912", "teflon"],
  ["270408", "14", 0.141, "Black", "014", "teflon"],
  ["260848", "14", 0.141, "White", "914", "teflon"],
  ["019601", "16", 0.087, "Black", "016", "teflon"],
  ["019600", "16", 0.087, "White", "916", "teflon"],
  ["951260", "18", 0.074, "Black", "018", "teflon"],
  ["019605", "18", 0.074, "White", "918", "teflon"],
  ["021311", "20", 0.062, "Black", "020", "teflon"],
  ["021310", "20", 0.062, "White", "920", "teflon"],
  ["038037", "22", 0.056, "Black", "022", "teflon"],
  ["038033", "22", 0.056, "White", "922", "teflon"],
  ["019100", "24", 0.049, "Black", "024", "teflon"],
  ["021800", "24", 0.049, "White", "924", "teflon"],
  ["024425", "26", 0.044, "Black", "026", "teflon"],
  ["019210", "26", 0.044, "White", "926", "teflon"],
  ["019211", "28", 0.049, "Black", "028", "teflon"],
  ["261108", "28", 0.049, "White", "928", "teflon"],
  ["224304", "30", 0.037, "Black", "030", "teflon"],
  ["224303", "30", 0.037, "White", "930", "teflon"],
  ["444071", "8", 0.52, "White/Black", "450", "T/P"],
  ["224101", "10", 0.388, "White/Black", "454", "T/P"],
  ["224122", "12", 0.318, "White/Black", "457", "T/P"],
  ["613144", "14", 0.204, "White/Black", "459", "T/P"],
  ["224161", "16", 0.174, "White/Black", "461", "T/P"],
  ["224183", "18", 0.148, "White/Black", "463", "T/P"],
  ["224201", "20", 0.128, "White/Black", "464", "T/P"],
  ["133025", "22", 0.112, "White/Black", "489", "T/P"],
  ["224241", "24", 0.098, "White/Black", "465", "T/P"],
  ["224261", "26", 0.088, "White/Black", "466", "T/P"],
  ["224283", "28", 0.08, "White/Black", "468", "T/P"],
  ["224305", "30", 0.074, "White/Black", "471", "T/P"],
  ["224142", "14", 0.222, "White/White-Blue", "458", "ST/P"],
  ["260859", "16", 0.187, "White/Black", "417", "ST/P"],
  ["224182", "18", 0.171, "White/White-Blue", "462", "ST/P"],
  ["260857", "20", 0.15, "White/Black", "421", "ST/P"],
  ["888177", "22", 0.134, "White/White-Blue", "492", "ST/P"],
  ["259074", "24", 0.12, "White/White-Blue", "425", "ST/P"],
  ["267334", "26", 0.108, "White/White-Blue", "449", "ST/P"],
  ["013450", "RG-178", 0.075, "Tan", "178", "coax"],
  ["036700", "RG-179", 0.105, "Tan", "179", "coax"],
  ["036600", "RG-316", 0.103, "Tan", "116", "coax"]
];

type WireCatalogItem = PartIngestItem & {
  id: string;
  category: "wire";
  attributes: WireAttributes;
  aliases: [{ codeSystem: typeof PATCHCORD_CODE_SYSTEM; code: string }];
};

export function buildWireDiameterCatalog(): WireCatalogItem[] {
  const partNumbers = new Set<string>();
  const codes = new Set<string>();
  return WIRES.map(([partNumber, gauge, overallDia, color, patchcordCode, profile]) => {
    if (!/^\d{6}$/.test(partNumber) || partNumbers.has(partNumber) || !Number.isFinite(overallDia) || overallDia <= 0) {
      throw new Error(`Invalid or duplicate wire catalog entry for ${partNumber}.`);
    }
    if (!/^\d{3}$/.test(patchcordCode) || codes.has(patchcordCode)) {
      throw new Error(`Invalid or duplicate patchcord code ${patchcordCode}.`);
    }
    partNumbers.add(partNumber);
    codes.add(patchcordCode);

    const { family, construction } = PROFILES[profile];
    const coax = profile === "coax";
    const pair = profile === "T/P" || profile === "ST/P";
    const teflon = profile === "teflon";
    return {
      id: makePartId("wire", partNumber),
      category: "wire",
      partType: "WIRE",
      family,
      partNumber,
      description: coax ? gauge : `${gauge} AWG ${pair ? profile : color}${teflon ? " (Teflon)" : ""}`,
      isActive: true,
      isReviewed: true,
      stockStatus: "unknown",
      attributes: {
        ...(coax ? { cableDesignation: gauge } : { awg: gauge }),
        patchcordCode,
        construction,
        color,
        overallDia,
        wireType: coax ? gauge : pair ? profile : "single",
        ...(teflon ? { insulationMaterial: "Teflon" } : {}),
        numberOfConductors: pair ? 2 : 1
      },
      aliases: [{ codeSystem: PATCHCORD_CODE_SYSTEM, code: patchcordCode }]
    };
  });
}

export interface WireDiameterCatalogStore {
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
    attributes?: Partial<WireAttributes>;
    partType?: string;
    editedByUserId?: string;
  }): Promise<PartWithAttributes | null>;
  archiveLibraryComponent(input: { componentId: string; archivedByUserId: string }): Promise<PartWithAttributes | null>;
  listPartAliases(): Promise<PartAlias[]>;
  upsertPartAlias(input: PartAlias): Promise<PartAlias>;
}

export type WireDiameterCatalogSync = {
  inserted: number;
  updated: number;
  skipped: number;
};

function previousReference({ awg, cableDesignation, wireType }: WireAttributes): string | undefined {
  if (cableDesignation) return `TBD-${cableDesignation}`;
  if (wireType === "T/P" || wireType === "ST/P") return `TBD-${awg}-AWG-${wireType.replace("/", "")}`;
  if (awg === "2") return "TBD-2-AWG";
}

/** Match by part number, preserving shop-specific IDs, metadata and existing measured diameters. */
export async function ensureWireDiameterCatalog(store: WireDiameterCatalogStore): Promise<WireDiameterCatalogSync> {
  const existing = await store.listLibraryComponents({
    requestingUserId: WIRE_DIAMETER_CATALOG_USER_ID,
    canViewAllUnreviewed: true,
    canViewInactive: true
  });
  const wires = new Map(existing.filter(isWirePart).map(part => [part.partNumber.trim().toUpperCase(), part]));
  const aliases = await store.listPartAliases();
  const owners = new Map(aliases.filter(alias => alias.codeSystem === PATCHCORD_CODE_SYSTEM).map(alias => [alias.code, alias.partId]));
  const catalog = buildWireDiameterCatalog();
  const missing: WireCatalogItem[] = [];
  const references = new Set<string>();
  let updated = 0;
  let skipped = 0;

  // Generic alias upserts can move a code. Detect conflicts before writing any of the catalog.
  for (const item of catalog) {
    const code = item.aliases[0].code;
    const owner = owners.get(code);
    const wire = wires.get(item.partNumber);
    if (wire?.attributes.patchcordCode && wire.attributes.patchcordCode !== code) {
      throw new Error(`Wire ${item.partNumber} already has patchcord code ${wire.attributes.patchcordCode}.`);
    }
    if (owner && owner !== (wire?.id ?? item.id)) {
      throw new Error(`Patchcord code ${code} for ${item.partNumber} is already assigned to ${owner}.`);
    }
  }

  for (const item of catalog) {
    const reference = previousReference(item.attributes);
    if (reference) references.add(reference);
    const found = wires.get(item.partNumber);
    if (!found) {
      missing.push(item);
      continue;
    }
    const catalogOwned = found.id === item.id && found.createdByUserId === WIRE_DIAMETER_CATALOG_USER_ID;
    const patch: Partial<WireAttributes> = {};
    const current = found.attributes;
    const missingDiameter = !Number.isFinite(current.overallDia) || (current.overallDia ?? 0) <= 0;
    if (missingDiameter || (catalogOwned && current.overallDia !== item.attributes.overallDia)) {
      patch.overallDia = item.attributes.overallDia;
    }
    if (!current.construction) patch.construction = item.attributes.construction;
    if (!current.patchcordCode) patch.patchcordCode = item.attributes.patchcordCode;
    if (!current.awg && !current.cableDesignation) {
      if (item.attributes.awg) patch.awg = item.attributes.awg;
      if (item.attributes.cableDesignation) patch.cableDesignation = item.attributes.cableDesignation;
    }
    if (!current.color?.trim() || current.color === "TBD") patch.color = item.attributes.color;
    const setType = catalogOwned && !found.partType;
    const alias = item.aliases[0];
    const needsAlias = !owners.has(alias.code);
    const needsUpdate = setType || Object.keys(patch).length > 0;
    if (needsUpdate) {
      await store.updateLibraryComponent({
        componentId: found.id,
        ...(setType ? { partType: item.partType } : {}),
        attributes: patch,
        editedByUserId: WIRE_DIAMETER_CATALOG_USER_ID
      });
    }
    if (needsAlias) await store.upsertPartAlias({ ...alias, partId: found.id });
    if (needsUpdate || needsAlias) updated += 1;
    else skipped += 1;
  }

  if (missing.length > 0) {
    const result = await store.ingestLibraryComponents({
      items: missing,
      requestedByUserId: WIRE_DIAMETER_CATALOG_USER_ID,
      dryRun: false
    });
    if (result.summary.rejected > 0) {
      const messages = result.results.filter(row => row.status === "rejected").map(row => row.message).join("; ");
      throw new Error(`Wire diameter catalog ingest rejected ${result.summary.rejected} item(s): ${messages}`);
    }
  }

  // Even inactive rows appear in the admin list. Archive only untouched catalog placeholders.
  for (const reference of references) {
    const part = wires.get(reference);
    if (
      part && (!part.partType || part.partType === "WIRE_REFERENCE") &&
      !part.attributes.patchcordCode &&
      part.id === makePartId("wire", reference) &&
      part.createdByUserId === WIRE_DIAMETER_CATALOG_USER_ID &&
      part.lastEditedByUserId === WIRE_DIAMETER_CATALOG_USER_ID &&
      part.attributes.color === "TBD"
    ) {
      await store.archiveLibraryComponent({
        componentId: part.id,
        archivedByUserId: WIRE_DIAMETER_CATALOG_USER_ID
      });
      updated += 1;
    }
  }
  return { inserted: missing.length, updated, skipped };
}
