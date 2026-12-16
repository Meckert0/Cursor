export const LIBRARY_CATEGORIES = [
  "contact",
  "wire",
  "sleeve-tube-braid",
  "label",
  "backshell",
  "strain-relief",
  "module",
  "splice",
  "frame"
] as const;

export type LibraryCategory = (typeof LIBRARY_CATEGORIES)[number];
export type LibraryStockStatus = "in_stock" | "low_stock" | "out_of_stock" | "unknown";

export const BLANK_INSERT_FAMILY = "Blank insert";
interface PartFamilyInput {
  category: string;
  family: string;
  description: string;
  electricalMode?: string;
  attributes?: unknown;
}

/** A non-electrical blank may still carry a mechanical position count. */
export function isBlankModule(part: PartFamilyInput): boolean {
  if (part.category !== "module") return false;
  const attrs = part.attributes && typeof part.attributes === "object" ? part.attributes as Record<string, unknown> : {};
  const positive = (value: unknown) => (typeof value === "string" || typeof value === "number") && Number.isFinite(Number(value)) && Number(value) > 0;
  if (/\bblank(?:ing)?\b/i.test(part.family)) return true;
  if (part.electricalMode?.trim().toUpperCase() === "INSERT_HOST") return false;
  if (positive(attrs.simSlotCount) || (Array.isArray(attrs.simSlotSections) && attrs.simSlotSections.some(section => Array.isArray(section) && section.length))) return false;
  const description = [part.description, attrs.contactFamily1, attrs.contactFamily2].join(" ");
  if (!/\bblank(?:ing)?\b/i.test(description)) return false;
  if (part.electricalMode?.trim().toUpperCase() === "NONE") return true;
  if ([attrs.positionCount, attrs.pinCount, attrs.pinCount2].some(positive) ||
    (Array.isArray(attrs.pinIds) && attrs.pinIds.some(pin => String(pin).trim())) ||
    (Array.isArray(attrs.contactPositions) && attrs.contactPositions.some(position => position && typeof position === "object" && positive(position.pinCount)))) return false;
  return true;
}

/** Classify physical blank fillers, independently of their ITA/Receiver side. */
export function catalogPartFamily(part: PartFamilyInput): string {
  return isBlankModule(part) ? BLANK_INSERT_FAMILY : part.family;
}

export function normalizeBlankModuleFamily<T extends PartFamilyInput>(part: T): T {
  const family = catalogPartFamily(part);
  return family === part.family ? part : { ...part, family };
}
/** draft = unreviewed; reviewed_active = reviewed+active; inactive = reviewed but deactivated; archived = soft-deleted. */
export type LibraryLifecycleStatus = "draft" | "reviewed_active" | "inactive" | "archived";

export type CompatStatus = "allowed" | "forbidden" | "review";

export type PartAliasCodeSystem =
  | "contact_3digit"
  | "wire_3digit"
  | "pc_designer_contact"
  | "pc_designer_wire"
  | "vendor_pn"
  | string;

export interface ModuleContactPosition {
  contactSize: string;
  contactFamily?: string;
  pinCount: number;
}

export interface SleeveSizeRange {
  minDia: number;
  maxDia: number;
  /** Existing ranges include the minimum unless explicitly marked exclusive. */
  minInclusive?: boolean;
  relatedPartId?: string;
}

export interface BackshellFitment {
  familyType: string;
  gender?: string;
  backshellSize?: string;
  emi?: boolean;
}

/** Shared identity + lifecycle for every catalog part (design doc §5.1). */
export interface PartRecord {
  id: string;
  category: LibraryCategory;
  family: string;
  partNumber: string;
  description: string;
  isActive: boolean;
  isReviewed: boolean;
  reviewedByUserId?: string;
  reviewedAt?: string;
  stockStatus: LibraryStockStatus;
  isArchived?: boolean;
  archivedAt?: string;
  archivedByUserId?: string;
  createdByUserId: string;
  createdAt: string;
  lastEditedByUserId: string;
  lastEditedAt: string;
  updatedAt: string;
  importBatchId?: string;
  partType?: string;
  side?: string;
  notes?: string;
  electricalMode?: string;
  extraAttributes?: Record<string, unknown>;
}

export interface ModuleAttributes {
  genre?: string;
  gender?: string;
  contactFamily1?: string;
  pinCount?: number;
  contactFamily2?: string;
  pinCount2?: number;
  emi?: boolean;
  crimpGauge?: string;
  contactSize?: string;
  ampRating?: string;
  operatingVoltage?: string;
  operatingTemp?: string;
  defaultProtectiveCoverPartId?: string;
  insertArrangement?: string;
  pinIds: string[];
  contactPositions?: ModuleContactPosition[];
  positionCount?: number;
  simSlotCount?: number;
  simSlotSections?: string[][];
  slotOccupancy?: number;
}

export interface ContactAttributes {
  contactCode?: string;
  genre?: string;
  gender?: string;
  awg?: string;
  plating?: string;
  termType?: string;
  ssCompatible?: boolean;
  lengthAdded?: number;
  acceptedAwgMin?: number;
  acceptedAwgMax?: number;
  acceptedFamilies: string[];
  contactSize?: string;
  studSize?: string;
  tih?: boolean;
  acceptedGauges?: string[];
  wireInterface?: string;
  acceptedInsulationDiaMinIn?: number;
  acceptedInsulationDiaMaxIn?: number;
}

export interface WireAttributes {
  milSpec?: string;
  /** Actual conductor gauge. Cable designations such as RG-316 belong below. */
  awg?: string;
  cableDesignation?: string;
  /** Three digits, including any leading zeros. */
  patchcordCode?: string;
  construction?: string;
  insulatedConductorDiaIn?: number;
  color: string;
  cma?: number;
  wireType?: string;
  insulationMaterial?: string;
  overallDia?: number;
  conductorDia?: number;
  numberOfConductors?: number;
  tempMax?: number;
  overallWireBraid?: boolean;
  overallWireFoil?: boolean;
  internalPairFoil?: boolean;
  weightPerFt?: number;
  k1?: number;
  k2?: number;
  lossCoefficient?: number;
  maxFreq?: number;
  impedance?: number;
  maxVoltage?: number;
}

export interface LabelAttributes {
  series?: string;
  awgMin?: number;
  awgMax?: number;
  lengthIn?: number;
  diaIn?: number;
  labelStyle?: string;
  material?: string;
  fitDiameterMinIn?: number;
  fitDiameterMaxIn?: number;
  printableWidthIn?: number;
  printableHeightIn?: number;
  maxCharactersPerLine?: number;
  maxLines?: number;
  printProfile?: string;
  textAllowanceNotes?: string;
}

export interface SleeveTubeBraidAttributes {
  sizeRanges?: SleeveSizeRange[];
}

export interface BackshellAttributes {
  keyingPartId?: string;
  lengthAdded?: number;
  bundleAllowance?: number;
  fitments?: BackshellFitment[];
}

export interface StrainReliefAttributes {
  gender?: string;
  requiresBackshell?: boolean;
  relatedModuleHintPartId?: string;
}

export interface SpliceAttributes {
  conductorCount?: number;
  awg?: string;
  manufacturerPn?: string;
  variant?: string;
  cmaMin?: number;
  cmaMax?: number;
}

export interface FrameAttributes {
  moduleCapacity?: number;
  slotIds: string[];
}

export type CategoryAttributesMap = {
  module: ModuleAttributes;
  contact: ContactAttributes;
  wire: WireAttributes;
  label: LabelAttributes;
  "sleeve-tube-braid": SleeveTubeBraidAttributes;
  backshell: BackshellAttributes;
  "strain-relief": StrainReliefAttributes;
  splice: SpliceAttributes;
  frame: FrameAttributes;
};

export type PartWithAttributes = {
  [K in LibraryCategory]: PartRecord & { category: K; attributes: CategoryAttributesMap[K] };
}[LibraryCategory];

export interface PartAlias {
  partId: string;
  codeSystem: PartAliasCodeSystem;
  code: string;
}

export interface ContactWireCompat {
  contactPartId: string;
  wirePartId: string;
  status: CompatStatus;
  notes?: string;
  crimpClass?: string;
}

export interface ModuleContactCompat {
  modulePartId: string;
  contactPartId: string;
  status: CompatStatus;
  notes?: string;
  source?: string;
}

export interface ModuleBackshellCompat {
  modulePartId: string;
  backshellPartId: string;
  status: CompatStatus;
  notes?: string;
  source?: string;
}

export interface ModuleStrainReliefCompat {
  modulePartId: string;
  strainReliefPartId: string;
  status: CompatStatus;
  notes?: string;
  source?: string;
}

export interface PartRelationship {
  id: string;
  parentPartId: string;
  /** Display/import projection. Canonical targets are stored by stable part ID. */
  compatibleParts: string[];
  targetPartIds?: string[];
  unresolvedParts?: string[];
  relationshipType: string;
  positionType?: string;
  parentPositions: string[];
  status: CompatStatus;
  sourceStatus?: string;
  notes?: string;
  extra?: Record<string, unknown>;
  isExhaustive?: boolean;
  source?: string;
  /** Internal adapter identity for the original pair endpoints. */
  legacyPairKey?: string;
}

export interface PartMedia {
  id: string;
  partId: string;
  url: string;
  storageKey?: string;
  viewType: string;
  orientation?: string;
  mimeType?: string;
  pixelWidth?: number;
  pixelHeight?: number;
  altText?: string;
  caption?: string;
  sortOrder: number;
  isPrimary: boolean;
  source?: string;
  revision?: string;
}

export type PartMediaInput = Omit<PartMedia, "id" | "sortOrder" | "isPrimary"> & {
  id?: string;
  sortOrder?: number;
  isPrimary?: boolean;
};

export interface PartImportProvenance {
  partId: string;
  sourceSheet: string;
  sourceRow?: number;
  note?: string;
}

export interface PartComponent {
  parentPartId: string;
  childPartId: string;
  quantity: number;
  unit?: string;
}

export interface AwgCmaReference {
  awg: string;
  cma: number;
}

export type CompatPair =
  | ({ kind: "contact-wire" } & ContactWireCompat)
  | ({ kind: "module-contact" } & ModuleContactCompat)
  | ({ kind: "module-backshell" } & ModuleBackshellCompat)
  | ({ kind: "module-strain-relief" } & ModuleStrainReliefCompat);

export interface PartIngestItem {
  id?: string;
  category: LibraryCategory;
  family: string;
  partNumber: string;
  description: string;
  isActive: boolean;
  stockStatus: LibraryStockStatus;
  isReviewed: boolean;
  reviewedByUserId?: string;
  reviewedAt?: string;
  partType?: string;
  side?: string;
  notes?: string;
  electricalMode?: string;
  extraAttributes?: Record<string, unknown>;
  attributes: CategoryAttributesMap[LibraryCategory];
  aliases?: Array<{ codeSystem: string; code: string }>;
}

export interface LibraryIngestResultRow {
  rowNumber: number;
  status: "accepted" | "committed" | "rejected";
  componentId?: string;
  message?: string;
}

export interface LibraryIngestResult {
  jobId: string;
  dryRun: boolean;
  summary: {
    received: number;
    accepted: number;
    rejected: number;
    committed: number;
  };
  results: LibraryIngestResultRow[];
}

export type LibraryReviewQueueRecord = PartWithAttributes & {
  enteredByUserId: string;
  enteredAt: string;
};

/** @deprecated Use PartWithAttributes. Kept as alias during migration of call sites. */
export type LibraryComponentRecord = PartWithAttributes;

export function resolveLibraryLifecycleStatus(component: {
  isReviewed: boolean;
  isActive: boolean;
  isArchived?: boolean;
}): LibraryLifecycleStatus {
  if (component.isArchived) {
    return "archived";
  }
  if (!component.isReviewed) {
    return "draft";
  }
  if (!component.isActive) {
    return "inactive";
  }
  return "reviewed_active";
}

export function emptyAttributesForCategory(category: LibraryCategory): CategoryAttributesMap[LibraryCategory] {
  switch (category) {
    case "module":
      return { pinIds: [], contactPositions: [], simSlotSections: [] };
    case "contact":
      return { acceptedFamilies: [], acceptedGauges: [] };
    case "wire":
      return { awg: "", color: "" };
    case "label":
      return {};
    case "sleeve-tube-braid":
      return { sizeRanges: [] };
    case "backshell":
      return { fitments: [] };
    case "strain-relief":
      return {};
    case "splice":
      return {};
    case "frame":
      return { slotIds: [] };
  }
}

/** Natural key at the Excel COMPATIBILITY grain: one row per rule, children grouped. */
export function partRelationshipNaturalKey(row: {
  parentPartId: string;
  relationshipType: string;
  positionType?: string;
  parentPositions: string[];
  status: CompatStatus;
  legacyPairKey?: string;
}): string {
  return row.legacyPairKey ?? `${row.parentPartId}::${row.relationshipType}::${row.positionType ?? ""}::${row.parentPositions.join(",")}::${row.status}`;
}

export type PartRelationshipInput = Omit<PartRelationship, "id" | "compatibleParts"> & {
  id?: string;
  /** Accepts an array of part numbers or a single comma-separated string. */
  compatibleParts?: string[] | string;
};

function trimToUndefined(value?: string): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

function objectOrUndefined(value?: Record<string, unknown>): Record<string, unknown> | undefined {
  if (!value || Object.keys(value).length === 0) {
    return undefined;
  }
  return value;
}

function normalizeStringList(value?: string[] | string): string[] {
  const entries = Array.isArray(value) ? value : (value ?? "").split(",");
  return entries.map((entry) => String(entry).trim()).filter((entry) => entry.length > 0);
}

export function normalizePartRelationship(input: PartRelationshipInput): PartRelationship {
  const parentPositions = normalizeStringList(input.parentPositions);
  return {
    id: input.id?.trim() || `rel-${crypto.randomUUID()}`,
    parentPartId: input.parentPartId.trim(),
    compatibleParts: normalizeStringList(input.compatibleParts),
    targetPartIds: input.targetPartIds ? [...new Set(input.targetPartIds)] : undefined,
    relationshipType: input.relationshipType.trim().toUpperCase(),
    positionType: trimToUndefined(input.positionType),
    parentPositions,
    status: input.status,
    sourceStatus: trimToUndefined(input.sourceStatus),
    notes: trimToUndefined(input.notes),
    extra: objectOrUndefined(input.extra),
    isExhaustive: input.isExhaustive,
    source: trimToUndefined(input.source),
    legacyPairKey: input.legacyPairKey,
    unresolvedParts: input.unresolvedParts
  };
}

/** Canvas slot modules: mount in a frame, not SIM inserts or frames. */
export function isCanvasConnectorPart(part: { category: string; partType?: string }): boolean {
  if (part.category !== "module") {
    return false;
  }
  const partType = (part.partType ?? "MODULE").trim().toUpperCase();
  return partType === "MODULE" || partType === "";
}

/** ITA / Receiver housings selectable as a canvas connector node. */
export function isCanvasFramePart(part: { category: string; partType?: string }): boolean {
  if (part.category !== "frame") {
    return false;
  }
  const partType = (part.partType ?? "").trim().toUpperCase();
  return partType === "ITA" || partType === "RECEIVER" || partType === "RCV" || partType === "";
}

/** Parts that can be chosen in Define Connector (standalone modules or frames). */
export function isCanvasDefinablePart(part: { category: string; partType?: string }): boolean {
  return isCanvasConnectorPart(part) || isCanvasFramePart(part);
}

/** UI label for catalog partType; Receiver frames are shown as RCV. */
export function displayPartType(partType?: string): string {
  const normalized = (partType ?? "").trim().toUpperCase();
  if (normalized === "RECEIVER") {
    return "RCV";
  }
  return normalized;
}

export function isWirePart(
  part: PartWithAttributes
): part is PartRecord & { category: "wire"; attributes: WireAttributes } {
  return part.category === "wire";
}

export function isModulePart(
  part: PartWithAttributes
): part is PartRecord & { category: "module"; attributes: ModuleAttributes } {
  return part.category === "module";
}

export function isContactPart(
  part: PartWithAttributes
): part is PartRecord & { category: "contact"; attributes: ContactAttributes } {
  return part.category === "contact";
}

export function isSleeveTubeBraidPart(
  part: PartWithAttributes
): part is PartRecord & { category: "sleeve-tube-braid"; attributes: SleeveTubeBraidAttributes } {
  return part.category === "sleeve-tube-braid";
}

export function isLabelPart(
  part: PartWithAttributes
): part is PartRecord & { category: "label"; attributes: LabelAttributes } {
  return part.category === "label";
}

export function isFramePart(
  part: PartWithAttributes
): part is PartRecord & { category: "frame"; attributes: FrameAttributes } {
  return part.category === "frame";
}
