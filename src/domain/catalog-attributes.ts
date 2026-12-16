import type { CategoryAttributesMap, LibraryCategory, WireAttributes } from "./library.js";

export class CatalogError extends Error {
  constructor(message: string, readonly statusCode = 400) { super(message); }
}

export function isWireGauge(value: string): boolean {
  return /^(?:(?:AWG\s*)?\d+(?:\.\d+)?(?:\s*AWG)?|[1-4]\/0)$/i.test(value);
}

export function normalizeWireAttributes(attributes: WireAttributes): WireAttributes {
  const rawGauge = attributes.awg?.trim();
  const legacyCable = rawGauge && !isWireGauge(rawGauge) ? rawGauge : undefined;
  const wireType = attributes.wireType?.trim();
  const cableDesignation = attributes.cableDesignation?.trim() || legacyCable;
  return {
    ...attributes,
    awg: legacyCable ? undefined : attributes.awg?.trim() || undefined,
    cableDesignation,
    construction: attributes.construction?.trim() || (/^RG[- ]?\d+$/i.test(cableDesignation ?? wireType ?? "") ? "coax" : undefined)
  };
}

export function validateCatalogAttributes(category: LibraryCategory, attributes: CategoryAttributesMap[LibraryCategory]): void {
  const values = attributes as unknown as Record<string, unknown>;
  if (category === "contact" && values.contactCode !== undefined &&
      (typeof values.contactCode !== "string" || !/^[0-9]{3}$/.test(values.contactCode))) {
    throw new CatalogError("INVALID_CONTACT_CODE: Supply exactly three digits as text.");
  }
  if (category === "wire") {
    const wire = normalizeWireAttributes(attributes as WireAttributes);
    if (wire.patchcordCode !== undefined && (typeof wire.patchcordCode !== "string" || !/^[0-9]{3}$/.test(wire.patchcordCode))) {
      throw new CatalogError("INVALID_PATCHCORD_CODE: Supply exactly three digits as text.");
    }
    if ((!wire.awg && !wire.cableDesignation && !wire.construction) || !wire.color?.trim()) throw new CatalogError("WIRE_FIELDS_REQUIRED: Supply a conductor gauge or cable designation/construction, and color.");
  }
  const fields = category === "label"
    ? ["fitDiameterMinIn", "fitDiameterMaxIn", "printableWidthIn", "printableHeightIn", "maxCharactersPerLine", "maxLines"]
    : category === "contact" ? ["acceptedInsulationDiaMinIn", "acceptedInsulationDiaMaxIn"]
    : category === "wire" ? ["insulatedConductorDiaIn"] : [];
  for (const field of fields) {
    const value = values[field];
    const allowZero = field === "fitDiameterMinIn";
    if (
      value !== undefined &&
      value !== null &&
      (typeof value !== "number" ||
        !Number.isFinite(value) ||
        (allowZero ? value < 0 : value <= 0) ||
        (["maxLines", "maxCharactersPerLine"].includes(field) && !Number.isInteger(value)))
    ) {
      const expectation = allowZero
        ? "non-negative number"
        : `positive ${field.startsWith("max") ? "integer" : "number"}`;
      throw new CatalogError(`CATALOG_INVALID_${field}: Supply a ${expectation}.`);
    }
  }
  for (const [minimum, maximum] of [["fitDiameterMinIn", "fitDiameterMaxIn"], ["acceptedInsulationDiaMinIn", "acceptedInsulationDiaMaxIn"]]) {
    if (typeof values[minimum] === "number" && typeof values[maximum] === "number" && values[minimum] > values[maximum]) throw new CatalogError(`CATALOG_DIAMETER_RANGE: ${minimum} must not exceed ${maximum}.`);
  }
}
