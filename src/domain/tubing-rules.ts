import { isCableSectionPath, isWireRunPath, pinMappedPathIds } from "./path-roles.ts";
import type { DesignSnapshot, SnapshotConnector } from "./types.ts";

export const DEFAULT_TUBING_LENGTH_IN = 2;
export const CABLE_CLAMP_TUBING_LENGTH_IN = 4;
export const BREAKOUT_JUNCTION_TUBING_LENGTH_IN = 4;
export const SHRINK_TUBING_FAMILY = "shrink_tubing";

const BUNDLE_DIAMETER_PACKING_FACTOR = 1.155;
const DEFAULT_EMPTY_BUNDLE_DIAMETER_IN = 0.001;

export interface TubingCatalogPart {
  id: string;
  category: string;
  family?: string;
  partNumber: string;
  description?: string;
  partType?: string;
  side?: string;
  notes?: string;
  isActive?: boolean;
  isArchived?: boolean;
  attributes?: object | null;
  extraAttributes?: Record<string, unknown> | null;
}

export interface SelectedShrinkTubingPart {
  id: string;
  partNumber: string;
  description?: string;
  family?: string;
}

export interface SectionTubingEnd {
  nodeId: string;
  lengthIn: number;
  reason: "default" | "cable_clamp";
}

export interface SectionTubingItem {
  pathId: string;
  wireName: string;
  lengthIn: number;
  bundleDiameterIn: number | null;
  part: SelectedShrinkTubingPart | null;
  ends: SectionTubingEnd[];
}

export interface JunctionTubingItem {
  junctionId: string;
  label: string;
  lengthIn: number;
  bundleDiameterIn: number | null;
  part: SelectedShrinkTubingPart | null;
  reason: "junction_breakout";
}

export interface HarnessShrinkTubingPlan {
  bySection: Map<string, SectionTubingItem>;
  junctions: JunctionTubingItem[];
  totalLengthIn: number;
}

export interface CableSectionTubingInput {
  pathId: string;
  wireName: string;
  fromNodeId: string;
  toNodeId: string;
  sleeving: "none" | "expandable_sleeving" | "wire_braid_under_expandable_sleeving";
}

const ISERIES_OR_GSERIES_RE =
  /(?:^|[^a-z0-9])(?:i[- ]?series|icon|i1(?:xl)?|i2(?:mx)?|i4|g[- ]?series|g12x?|g20x?|g40x?)(?:$|[^a-z0-9])/i;
const CLAMP_TEXT_RE = /\bcable\s+clamp\b|\bclamp\b/i;
const PLATE_OR_STANDOFF_TEXT_RE = /\bplate\b|\bstand[- ]?off\b/i;
const NON_CLAMP_SR_TYPE_RE = /^(?:PLATE|STANDOFF|MODULE_KIT)$/i;
const NON_CLAMP_PART_TYPE_RE = /^(?:STRAIN_RELIEF_PLATE|STRAIN_RELIEF_STANDOFF_KIT|HIGH_POWER_STRAIN_RELIEF_KIT)$/i;
const CLAMP_SR_TYPE_RE = /CLAMP|THREADED|BACKSHELL/i;

function normalizeText(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function normalizeUpper(value: unknown): string {
  return normalizeText(value).toUpperCase();
}

function normalizeFamily(value: string | undefined): string {
  return (value ?? "").trim().toLowerCase().replace(/[\s-]+/g, "_");
}

function readAttr(attributes: object | null | undefined, key: string): unknown {
  if (!attributes || typeof attributes !== "object") {
    return undefined;
  }
  return (attributes as Record<string, unknown>)[key];
}

function readFitments(part: TubingCatalogPart): Array<{ familyType?: string; gender?: string }> {
  const raw = readAttr(part.attributes, "fitments");
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw.filter((entry): entry is { familyType?: string; gender?: string } => Boolean(entry && typeof entry === "object"));
}

export function isISeriesOrGSeriesPart(part: TubingCatalogPart | undefined): boolean {
  if (!part) {
    return false;
  }
  const fields: string[] = [
    normalizeText(part.family),
    normalizeText(part.description),
    normalizeText(part.notes),
    ...readFitments(part).map((fitment) => normalizeText(fitment.familyType))
  ].filter(Boolean);
  return fields.some((field) => ISERIES_OR_GSERIES_RE.test(field));
}

function isItaSidePart(part: TubingCatalogPart): boolean {
  const direct = [
    normalizeUpper(part.side),
    normalizeUpper(part.partType),
    normalizeUpper(readAttr(part.attributes, "gender"))
  ];
  if (direct.includes("ITA")) {
    return true;
  }
  return readFitments(part).some((fitment) => normalizeUpper(fitment.gender) === "ITA");
}

function findCatalogPart(
  parts: readonly TubingCatalogPart[],
  id: string | undefined,
  partNumber: string | undefined,
  categories?: readonly string[]
): TubingCatalogPart | undefined {
  const trimmedId = id?.trim();
  if (trimmedId) {
    const byId = parts.find((part) => part.id === trimmedId);
    if (byId) {
      return byId;
    }
  }
  const needle = partNumber?.trim().toLowerCase();
  if (!needle) {
    return undefined;
  }
  const matches = parts.filter((part) => part.partNumber.trim().toLowerCase() === needle);
  if (!categories || categories.length === 0) {
    return matches[0];
  }
  return matches.find((part) => categories.includes(part.category)) ?? matches[0];
}

function isBackshellCableClamp(part: TubingCatalogPart, hostIsIG: boolean): boolean {
  if (!(isISeriesOrGSeriesPart(part) || hostIsIG)) {
    return false;
  }
  const srType = normalizeText(part.extraAttributes?.strainReliefType);
  const text = [normalizeText(part.description), normalizeText(part.notes), normalizeText(part.family)].join(" ");
  if (
    part.extraAttributes?.strainReliefIntegrated === true ||
    CLAMP_TEXT_RE.test(text) ||
    CLAMP_SR_TYPE_RE.test(srType)
  ) {
    return true;
  }
  return isItaSidePart(part);
}

function isStrainReliefCableClamp(part: TubingCatalogPart, hostIsIG: boolean): boolean {
  if (!(isISeriesOrGSeriesPart(part) || hostIsIG)) {
    return false;
  }
  const srType = normalizeText(part.extraAttributes?.strainReliefType);
  const partType = normalizeText(part.partType);
  const text = [normalizeText(part.description), normalizeText(part.notes), normalizeText(part.family)].join(" ");
  if (
    NON_CLAMP_PART_TYPE_RE.test(partType) ||
    NON_CLAMP_SR_TYPE_RE.test(srType) ||
    PLATE_OR_STANDOFF_TEXT_RE.test(text)
  ) {
    return false;
  }
  return (
    part.extraAttributes?.strainReliefIntegrated === true ||
    CLAMP_TEXT_RE.test(text) ||
    CLAMP_SR_TYPE_RE.test(srType)
  );
}

/**
 * Returns true when sleeving entering `connector` goes into an i-Series or
 * G-Series cable clamp (primarily ITA frames and i-Series/G-Series cable-clamp
 * backshells/strain reliefs). Vendor connectors, 90 Series strain reliefs, and
 * receiver tie-wrap plates return false and use the 2" default.
 */
export function isISeriesOrGSeriesCableClampConnector(
  connector: SnapshotConnector,
  catalog: readonly TubingCatalogPart[]
): boolean {
  const primaryPart = findCatalogPart(catalog, connector.libraryComponentId, connector.partNumber, ["frame", "module"]);
  const slotEntries = (connector.slots ?? []).filter(
    (slot) => Boolean(slot.libraryComponentId || slot.partNumber?.trim())
  );
  const slotModuleParts = slotEntries
    .map((slot) => findCatalogPart(catalog, slot.libraryComponentId, slot.partNumber, ["module"]))
    .filter((part): part is TubingCatalogPart => Boolean(part));

  const primaryIsIG = isISeriesOrGSeriesPart(primaryPart);
  const anySlotIsIG = slotModuleParts.some((part) => isISeriesOrGSeriesPart(part));
  const hostIsIG = primaryIsIG || anySlotIsIG;

  if (primaryPart && (primaryPart.category === "frame" || Array.isArray(connector.slots))) {
    const srType = normalizeText(primaryPart.extraAttributes?.strainReliefType);
    const integrated = primaryPart.extraAttributes?.strainReliefIntegrated;
    const text = [normalizeText(primaryPart.description), normalizeText(primaryPart.notes)].join(" ");
    if (hostIsIG) {
      if (integrated === true || CLAMP_TEXT_RE.test(text)) {
        return true;
      }
      if (isItaSidePart(primaryPart) && integrated !== false && !NON_CLAMP_SR_TYPE_RE.test(srType)) {
        return true;
      }
    }
  }

  const connectorBackshell = findCatalogPart(
    catalog,
    connector.backshellLibraryComponentId,
    connector.backshellPartNumber,
    ["backshell"]
  );
  if (connectorBackshell && isBackshellCableClamp(connectorBackshell, hostIsIG)) {
    return true;
  }

  const connectorStrainRelief = findCatalogPart(
    catalog,
    connector.strainReliefLibraryComponentId,
    connector.strainReliefPartNumber,
    ["strain-relief"]
  );
  if (connectorStrainRelief && isStrainReliefCableClamp(connectorStrainRelief, hostIsIG)) {
    return true;
  }

  for (const slot of slotEntries) {
    const slotModule = findCatalogPart(catalog, slot.libraryComponentId, slot.partNumber, ["module"]);
    const slotHostIsIG = primaryIsIG || isISeriesOrGSeriesPart(slotModule);
    const slotBackshell = findCatalogPart(
      catalog,
      slot.backshellLibraryComponentId,
      slot.backshellPartNumber,
      ["backshell"]
    );
    if (slotBackshell && isBackshellCableClamp(slotBackshell, slotHostIsIG)) {
      return true;
    }
    const slotStrainRelief = findCatalogPart(
      catalog,
      slot.strainReliefLibraryComponentId,
      slot.strainReliefPartNumber,
      ["strain-relief"]
    );
    if (slotStrainRelief && isStrainReliefCableClamp(slotStrainRelief, slotHostIsIG)) {
      return true;
    }
  }

  return false;
}

type SleeveRange = {
  minDia: number;
  maxDia: number;
  minInclusive: boolean;
};

function readFiniteNumber(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function readSleeveSizeRanges(attributes: object | null | undefined): SleeveRange[] {
  const raw = readAttr(attributes, "sizeRanges");
  if (!Array.isArray(raw)) {
    return [];
  }
  const ranges: SleeveRange[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") {
      continue;
    }
    const minDia = readFiniteNumber((entry as { minDia?: unknown }).minDia);
    const maxDia = readFiniteNumber((entry as { maxDia?: unknown }).maxDia);
    if (minDia === null || maxDia === null || maxDia < minDia) {
      continue;
    }
    ranges.push({ minDia, maxDia, minInclusive: (entry as { minInclusive?: unknown }).minInclusive !== false });
  }
  return ranges;
}

function pickBestShrinkTubing(
  diameter: number,
  candidates: readonly TubingCatalogPart[]
): SelectedShrinkTubingPart | null {
  let best: { part: TubingCatalogPart; span: number; maxDia: number } | null = null;
  for (const part of candidates) {
    for (const range of readSleeveSizeRanges(part.attributes)) {
      if (diameter < range.minDia || (!range.minInclusive && diameter === range.minDia) || diameter > range.maxDia) {
        continue;
      }
      const span = range.maxDia - range.minDia;
      if (
        !best ||
        span < best.span ||
        (span === best.span && range.maxDia < best.maxDia) ||
        (span === best.span && range.maxDia === best.maxDia && part.partNumber.localeCompare(best.part.partNumber) < 0)
      ) {
        best = { part, span, maxDia: range.maxDia };
      }
    }
  }
  if (!best) {
    return null;
  }
  return {
    id: best.part.id,
    partNumber: best.part.partNumber,
    description: best.part.description,
    family: best.part.family
  };
}

/**
 * Selects the tightest `sleeve-tube-braid` catalog part matching `family`
 * whose diameter range covers `bundleDiameterIn`. Active parts take precedence
 * over inactive ones.
 */
export function selectSleeveTubeBraidForBundleDiameter(
  family: string,
  bundleDiameterIn: number | null,
  sleeveCatalog: readonly TubingCatalogPart[]
): SelectedShrinkTubingPart | null {
  if (!family || family === "none" || bundleDiameterIn === null || !Number.isFinite(bundleDiameterIn) || bundleDiameterIn < 0) {
    return null;
  }
  const normalizedFamily = normalizeFamily(family);
  const matchingParts = sleeveCatalog.filter(
    (part) =>
      part.category === "sleeve-tube-braid" &&
      !part.isArchived &&
      normalizeFamily(part.family) === normalizedFamily
  );
  const active = matchingParts.filter((part) => part.isActive !== false);
  return (
    pickBestShrinkTubing(bundleDiameterIn, active) ??
    pickBestShrinkTubing(bundleDiameterIn, matchingParts.filter((part) => part.isActive === false))
  );
}

/**
 * Selects the tightest shrink tubing catalog part whose diameter range covers
 * `bundleDiameterIn`. Active parts take precedence over inactive ones.
 */
export function selectShrinkTubingForBundleDiameter(
  bundleDiameterIn: number | null,
  sleeveCatalog: readonly TubingCatalogPart[]
): SelectedShrinkTubingPart | null {
  return selectSleeveTubeBraidForBundleDiameter(SHRINK_TUBING_FAMILY, bundleDiameterIn, sleeveCatalog);
}

/**
 * Computes shrink tubing lengths and part numbers for all sleeved cable
 * sections and multi-leg breakout junctions in a harness.
 */
export function calculateHarnessShrinkTubing(input: {
  connectors: readonly SnapshotConnector[];
  junctions?: DesignSnapshot["junctions"];
  cableSections: readonly CableSectionTubingInput[];
  bundleDiameters: ReadonlyMap<string, number | null>;
  sleeveCatalog: readonly TubingCatalogPart[];
  endpointCatalog?: readonly TubingCatalogPart[];
}): HarnessShrinkTubingPlan {
  const endpointCatalog = input.endpointCatalog ?? [];
  const connectorById = new Map(input.connectors.map((connector) => [connector.id, connector]));
  const junctionList = input.junctions ?? [];
  const junctionById = new Map(junctionList.map((junction) => [junction.id, junction]));

  const incidentByJunction = new Map<string, CableSectionTubingInput[]>();
  for (const junction of junctionList) {
    incidentByJunction.set(junction.id, []);
  }
  for (const section of input.cableSections) {
    if (junctionById.has(section.fromNodeId)) {
      incidentByJunction.get(section.fromNodeId)?.push(section);
    }
    if (section.toNodeId !== section.fromNodeId && junctionById.has(section.toNodeId)) {
      incidentByJunction.get(section.toNodeId)?.push(section);
    }
  }

  const multiLegJunctionIds = new Set<string>();
  const junctions: JunctionTubingItem[] = [];

  for (const junction of junctionList) {
    const incident = incidentByJunction.get(junction.id) ?? [];
    if (incident.length < 2) {
      continue;
    }
    multiLegJunctionIds.add(junction.id);
    if (!incident.some((section) => section.sleeving !== "none")) {
      continue;
    }
    let maxDiameter: number | null = 0;
    for (const section of incident) {
      const diameter = input.bundleDiameters.get(section.pathId) ?? null;
      if (diameter === null || !Number.isFinite(diameter)) {
        maxDiameter = null;
        break;
      }
      if (diameter > maxDiameter) {
        maxDiameter = diameter;
      }
    }
    junctions.push({
      junctionId: junction.id,
      label: junction.label?.trim() || junction.id,
      lengthIn: BREAKOUT_JUNCTION_TUBING_LENGTH_IN,
      bundleDiameterIn: maxDiameter,
      part: selectShrinkTubingForBundleDiameter(maxDiameter, input.sleeveCatalog),
      reason: "junction_breakout"
    });
  }

  const bySection = new Map<string, SectionTubingItem>();
  let totalLengthIn = junctions.reduce((sum, item) => sum + item.lengthIn, 0);

  for (const section of input.cableSections) {
    if (section.sleeving === "none") {
      continue;
    }
    const ends: SectionTubingEnd[] = [];
    for (const nodeId of [section.fromNodeId, section.toNodeId]) {
      if (multiLegJunctionIds.has(nodeId)) {
        continue;
      }
      const connector = connectorById.get(nodeId);
      const isClamp = connector ? isISeriesOrGSeriesCableClampConnector(connector, endpointCatalog) : false;
      ends.push({
        nodeId,
        lengthIn: isClamp ? CABLE_CLAMP_TUBING_LENGTH_IN : DEFAULT_TUBING_LENGTH_IN,
        reason: isClamp ? "cable_clamp" : "default"
      });
    }
    const lengthIn = ends.reduce((sum, end) => sum + end.lengthIn, 0);
    if (lengthIn <= 0) {
      continue;
    }
    const bundleDiameterIn = input.bundleDiameters.get(section.pathId) ?? null;
    bySection.set(section.pathId, {
      pathId: section.pathId,
      wireName: section.wireName,
      lengthIn,
      bundleDiameterIn,
      part: selectShrinkTubingForBundleDiameter(bundleDiameterIn, input.sleeveCatalog),
      ends
    });
    totalLengthIn += lengthIn;
  }

  return {
    bySection,
    junctions,
    totalLengthIn
  };
}

// --- Shared bundle diameter calculation for backend BOM & frontend alignment ---

type RouteEdge = {
  pathId: string;
  nodeId: string;
  weight: number;
};

function shortestCableSectionRoute(
  cablePaths: ReadonlyArray<Pick<DesignSnapshot["paths"][number], "id" | "fromConnectorId" | "toConnectorId" | "length">>,
  nodeIds: ReadonlySet<string>,
  fromNodeId: string,
  toNodeId: string
): string[] | null {
  if (!fromNodeId || !toNodeId || !nodeIds.has(fromNodeId) || !nodeIds.has(toNodeId)) {
    return null;
  }
  if (fromNodeId === toNodeId) {
    return [];
  }
  const adjacency = new Map<string, RouteEdge[]>();
  for (const nodeId of nodeIds) {
    adjacency.set(nodeId, []);
  }
  for (const path of cablePaths) {
    if (!nodeIds.has(path.fromConnectorId) || !nodeIds.has(path.toConnectorId) || path.fromConnectorId === path.toConnectorId) {
      continue;
    }
    const weight = typeof path.length === "number" && Number.isFinite(path.length) && path.length >= 0 ? path.length : 0;
    adjacency.get(path.fromConnectorId)?.push({ pathId: path.id, nodeId: path.toConnectorId, weight });
    adjacency.get(path.toConnectorId)?.push({ pathId: path.id, nodeId: path.fromConnectorId, weight });
  }

  const distances = new Map<string, number>();
  const hops = new Map<string, number>();
  const previous = new Map<string, { nodeId: string; pathId: string }>();
  const visited = new Set<string>();
  for (const nodeId of nodeIds) {
    distances.set(nodeId, Number.POSITIVE_INFINITY);
    hops.set(nodeId, Number.POSITIVE_INFINITY);
  }
  distances.set(fromNodeId, 0);
  hops.set(fromNodeId, 0);

  while (visited.size < nodeIds.size) {
    let currentId: string | null = null;
    let currentDistance = Number.POSITIVE_INFINITY;
    for (const nodeId of nodeIds) {
      if (visited.has(nodeId)) {
        continue;
      }
      const distance = distances.get(nodeId) ?? Number.POSITIVE_INFINITY;
      if (distance < currentDistance) {
        currentDistance = distance;
        currentId = nodeId;
      }
    }
    if (!currentId || !Number.isFinite(currentDistance) || currentId === toNodeId) {
      break;
    }
    visited.add(currentId);
    for (const edge of adjacency.get(currentId) ?? []) {
      if (visited.has(edge.nodeId)) {
        continue;
      }
      const nextDistance = currentDistance + edge.weight;
      const nextHops = (hops.get(currentId) ?? 0) + 1;
      const previousDistance = distances.get(edge.nodeId) ?? Number.POSITIVE_INFINITY;
      const previousHops = hops.get(edge.nodeId) ?? Number.POSITIVE_INFINITY;
      const previousEdge = previous.get(edge.nodeId);
      const better =
        nextDistance < previousDistance ||
        (nextDistance === previousDistance && nextHops < previousHops) ||
        (nextDistance === previousDistance &&
          nextHops === previousHops &&
          (previousEdge === undefined || edge.pathId < previousEdge.pathId));
      if (better) {
        distances.set(edge.nodeId, nextDistance);
        hops.set(edge.nodeId, nextHops);
        previous.set(edge.nodeId, { nodeId: currentId, pathId: edge.pathId });
      }
    }
  }

  if (!Number.isFinite(distances.get(toNodeId) ?? Number.POSITIVE_INFINITY)) {
    return null;
  }

  const pathIds: string[] = [];
  let cursor = toNodeId;
  const guard = nodeIds.size + 1;
  let steps = 0;
  while (cursor !== fromNodeId) {
    const step = previous.get(cursor);
    if (!step || steps > guard) {
      return null;
    }
    pathIds.push(step.pathId);
    cursor = step.nodeId;
    steps += 1;
  }
  pathIds.reverse();
  return pathIds;
}

function parseLocationRef(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) {
    return "";
  }
  const separatorMatch = /^(.*?)[-:\s]+[^-:\s]+$/.exec(trimmed);
  return separatorMatch?.[1]?.trim() || trimmed;
}

function resolveSnapshotEndpointNodeId(
  directId: string | undefined,
  location: string | undefined,
  known: ReadonlySet<string>,
  connectors: readonly SnapshotConnector[],
  junctions: NonNullable<DesignSnapshot["junctions"]>
): string {
  const direct = directId?.trim() ?? "";
  if (direct && known.has(direct)) {
    return direct;
  }
  const candidates = [location?.trim() ?? "", direct].filter((value) => value.length > 0);
  for (const candidate of candidates) {
    const ref = parseLocationRef(candidate);
    if (!ref) {
      continue;
    }
    const lower = ref.toLowerCase();
    for (const connector of connectors) {
      const slots = connector.slots ?? [];
      if (slots.some((slot) => slot.reference.trim().toLowerCase() === lower)) {
        if (known.has(connector.id)) {
          return connector.id;
        }
      }
      if (slots.length === 1 && connector.reference.trim().toLowerCase() === lower) {
        if (known.has(connector.id)) {
          return connector.id;
        }
      }
    }
    const exactConnector = connectors.find(
      (connector) => connector.reference.trim() === ref || connector.id.trim() === ref
    );
    if (exactConnector && known.has(exactConnector.id)) {
      return exactConnector.id;
    }
    const junction = junctions.find(
      (entry) =>
        entry.id.trim().toLowerCase() === lower ||
        entry.id.trim() === ref ||
        (entry.label?.trim().toLowerCase() ?? "") === lower
    );
    if (junction && known.has(junction.id)) {
      return junction.id;
    }
    const ciConnector = connectors.find(
      (connector) => connector.reference.trim().toLowerCase() === lower || connector.id.trim().toLowerCase() === lower
    );
    if (ciConnector && known.has(ciConnector.id)) {
      return ciConnector.id;
    }
  }
  return "";
}

type DiameterPart = { category?: string; attributes?: object | null };
type WireRun = { wireComponentId?: string; wirePartNumber?: string };
type WireResolver = (wire: WireRun) => DiameterPart | undefined;

type WireLookupError =
  | { issue: "undefined-wire" | "unknown-part" }
  | { issue: "unknown-code" | "ambiguous-code"; code: string };

type WireDiameterResult =
  | { diameterIn: number; issue: null }
  | { diameterIn: null; issue: "unknown-part" | "missing-diameter" | "zero-diameter" | "invalid-diameter" };

export function inspectWireDiameter(part: DiameterPart | undefined): WireDiameterResult {
  if (part?.category !== "wire") {
    return { diameterIn: null, issue: "unknown-part" };
  }
  const raw = readAttr(part.attributes, "overallDia");
  if (raw == null || (typeof raw === "string" && !raw.trim())) {
    return { diameterIn: null, issue: "missing-diameter" };
  }
  const value = typeof raw === "number" ? raw : typeof raw === "string" ? Number(raw) : Number.NaN;
  if (value === 0) {
    return { diameterIn: null, issue: "zero-diameter" };
  }
  return Number.isFinite(value) && value > 0
    ? { diameterIn: value, issue: null }
    : { diameterIn: null, issue: "invalid-diameter" };
}

export function readWireOverallDiameterIn(part: DiameterPart | undefined): number | null {
  return inspectWireDiameter(part).diameterIn;
}

/** Only a contact position can designate an unterminated end. */
export const FLYING_LEAD_CODE = "000";

/** Keep the three-digit catalog code intact while interpreting the suffix in inches. */
export function parsePatchcordCodes(partNumber?: string) {
  const bare = partNumber?.trim().replace(/^\((.*)\)$/, "$1").trim();
  const match = bare?.match(/^7-(\d{3})(\d{3})(\d{3})-(\d{3})(?:\s*\(half\))?$/i);
  return match ? { fromCode: match[1], wireCode: match[2], toCode: match[3], lengthIn: Number(match[4]) } : undefined;
}

export function parsePatchcordPartNumber(partNumber?: string) {
  const parsed = parsePatchcordCodes(partNumber);
  return parsed && { wireCode: parsed.wireCode, lengthIn: parsed.lengthIn };
}

/** The wirelist verifier and bundle sizing must resolve the same wire. */
export function resolveWirePart<T extends TubingCatalogPart>(
  wire: WireRun,
  catalog: readonly T[]
): { issue: null; part: T; code?: string } | WireLookupError {
  const partNumber = wire.wirePartNumber?.trim().toLowerCase();
  const code = parsePatchcordPartNumber(partNumber)?.wireCode;
  if (code) {
    // Imported rows can retain an old wire id. Only the middle three digits identify the wire.
    const matches = catalog.filter(
      (part) => part.category === "wire" && readAttr(part.attributes, "patchcordCode") === code
    );
    if (matches.length > 1) {
      return { issue: "ambiguous-code", code };
    }
    if (matches.length === 1) {
      return { issue: null, part: matches[0], code };
    }
  } else {
    const id = wire.wireComponentId?.trim();
    const linked = id && catalog.find((part) => part.id === id);
    if (linked) {
      return linked.category === "wire" ? { issue: null, part: linked } : { issue: "unknown-part" };
    }
  }
  if (!partNumber) {
    return { issue: wire.wireComponentId?.trim() ? "unknown-part" : "undefined-wire" };
  }
  const exact = catalog.find((part) => part.category === "wire" && part.partNumber.trim().toLowerCase() === partNumber);
  if (exact) return { issue: null, part: exact };
  return code ? { issue: "unknown-code", code } : { issue: "unknown-part" };
}

export function resolveWireDiameter(
  wire: WireRun,
  catalog: readonly TubingCatalogPart[],
  resolveWire?: WireResolver
): WireDiameterResult | (WireLookupError & { diameterIn: null }) {
  if (resolveWire && !parsePatchcordPartNumber(wire.wirePartNumber)) {
    return inspectWireDiameter(resolveWire(wire));
  }
  const result = resolveWirePart(wire, catalog);
  return result.issue === null ? inspectWireDiameter(result.part) : { ...result, diameterIn: null };
}

export function lookupWireOverallDiameterIn(
  wire: WireRun,
  catalog: readonly TubingCatalogPart[],
  resolveWire?: WireResolver
): number | null {
  return resolveWireDiameter(wire, catalog, resolveWire).diameterIn;
}

function computeBundleDiameterIn(wireDiameters: ReadonlyArray<number | null>): number | null {
  if (wireDiameters.length === 0) {
    return DEFAULT_EMPTY_BUNDLE_DIAMETER_IN;
  }
  let sumOfSquares = 0;
  for (const diameter of wireDiameters) {
    if (typeof diameter !== "number" || !Number.isFinite(diameter) || diameter <= 0) {
      return null;
    }
    sumOfSquares += diameter * diameter;
  }
  return BUNDLE_DIAMETER_PACKING_FACTOR * Math.sqrt(sumOfSquares);
}

/**
 * Pure domain bundle-diameter calculation for each cable section in a snapshot,
 * matching the frontend's `cableSectionBundleDiameters` so BOM totals and UI
 * details always agree.
 */
export function computeCableSectionBundleDiameters(input: {
  snapshot: Pick<DesignSnapshot, "connectors" | "junctions" | "paths" | "pinMappings">;
  wireCatalog: readonly TubingCatalogPart[];
  resolveWire?: WireResolver;
}): Map<string, number | null> {
  const junctions = input.snapshot.junctions ?? [];
  const mappedPathIds = pinMappedPathIds(input.snapshot.pinMappings);
  const cablePaths = input.snapshot.paths.filter((path) => isCableSectionPath(path, mappedPathIds));
  const wireRuns = input.snapshot.paths.filter((path) => isWireRunPath(path, mappedPathIds));
  const known = new Set<string>([
    ...input.snapshot.connectors.map((connector) => connector.id),
    ...junctions.map((junction) => junction.id)
  ]);

  const diametersBySection = new Map<string, Array<number | null>>();
  for (const path of cablePaths) {
    diametersBySection.set(path.id, []);
  }

  for (const wire of wireRuns) {
    const fromNodeId = resolveSnapshotEndpointNodeId(
      wire.fromConnectorId,
      wire.fromLocation,
      known,
      input.snapshot.connectors,
      junctions
    );
    const toNodeId = resolveSnapshotEndpointNodeId(
      wire.toConnectorId,
      wire.toLocation,
      known,
      input.snapshot.connectors,
      junctions
    );
    const sectionIds = shortestCableSectionRoute(cablePaths, known, fromNodeId, toNodeId);
    if (!sectionIds) {
      continue;
    }
    const diameter = lookupWireOverallDiameterIn(wire, input.wireCatalog, input.resolveWire);
    for (const sectionId of sectionIds) {
      diametersBySection.get(sectionId)?.push(diameter);
    }
  }

  const result = new Map<string, number | null>();
  for (const [sectionId, diameters] of diametersBySection) {
    result.set(sectionId, computeBundleDiameterIn(diameters));
  }
  return result;
}
