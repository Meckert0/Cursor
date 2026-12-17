import { FLYING_LEAD_CODE, inspectWireDiameter, parsePatchcordCodes, parsePatchcordPartNumber, resolveWirePart } from "../../../../src/domain/tubing-rules";
import { isWireGauge } from "../../../../src/domain/catalog-attributes";
import { compatibilityStatus } from "../../../../src/domain/compatibility-rules";
import { isSimHost } from "./sim-modules";
import type { LibraryComponentDto, RevisionDto, SimInsertAssignmentDto } from "./api";
import {
  expandConnectorsForDetails,
  findSlotByReference,
  namespacedPinId
} from "./connector-frames";
import {
  mergeSnapshotPaths,
  partitionSnapshotPaths
} from "./path-roles";
import { buildConnectorPairTotals } from "./cable-canvas-utils";

export const WIRELIST_SLEEVING_OPTIONS = [
  "none",
  "expandable_sleeving",
  "wire_braid_under_expandable_sleeving"
] as const;

export type WirelistSleeving = (typeof WIRELIST_SLEEVING_OPTIONS)[number];

export type WirelistRow = {
  id: string;
  runNumber: string;
  fromLocation: string;
  fromContact: string;
  fromSignalDescription: string;
  assistedFields?: import("../../../../src/domain/types").WireAssistField[];
  assistHint?: string;
  wireAwg: string;
  wirePartNumber: string;
  length: string;
  wireColor: string;
  wireGroup: string;
  toLocation: string;
  toContact: string;
  toSignalDescription: string;
  labelComponentId?: string;
  labelPartNumber: string;
  labelText: string;
  notes: string;
  wireName: string;
  wireComponentId: string;
  sleeving: WirelistSleeving;
};

export const WIRELIST_TEMPLATE_HEADERS = [
  "Run #",
  "From Location (Conn - Pin)",
  "From Contact",
  "From Signal Desc",
  "Wire AWG",
  "Wire/Patchcord P/N",
  "Length (in)",
  "Wire Color",
  "Wire Group",
  "To Location (Conn-Pin)",
  "To Contact",
  "To Signal Desc",
  "Label P/N",
  "Label Text",
  "Notes"
] as const;

export type WirelistTemplateHeader = (typeof WIRELIST_TEMPLATE_HEADERS)[number];

type ConnectorCatalogEntry = {
  partNumber: string;
  electricalMode?: string;
  attributes?: Record<string, unknown> | null;
};

const HEADER_ALIASES: Record<string, WirelistTemplateHeader | "Sleeving"> = {
  "run#": "Run #",
  "run #": "Run #",
  "from location (conn - pin)": "From Location (Conn - Pin)",
  "from location (conn-pin)": "From Location (Conn - Pin)",
  "from location": "From Location (Conn - Pin)",
  "from contact": "From Contact",
  "from signal desc": "From Signal Desc",
  "wire awg": "Wire AWG",
  "wire/patchcord p/n": "Wire/Patchcord P/N",
  "wire part number": "Wire/Patchcord P/N",
  "wire p/n": "Wire/Patchcord P/N",
  "length (in)": "Length (in)",
  sleeving: "Sleeving",
  "wire color": "Wire Color",
  "wire group": "Wire Group",
  "to location (conn-pin)": "To Location (Conn-Pin)",
  "to location (conn - pin)": "To Location (Conn-Pin)",
  "to location": "To Location (Conn-Pin)",
  "to contact": "To Contact",
  "to signal desc": "To Signal Desc",
  "label p/n": "Label P/N",
  "label text": "Label Text",
  notes: "Notes",
  id: "Run #",
  wirename: "Label Text",
  fromnodeid: "From Location (Conn - Pin)",
  tonodeid: "To Location (Conn-Pin)",
  length: "Length (in)",
  wirepartnumber: "Wire/Patchcord P/N"
};

function toStringValue(value: unknown): string {
  if (value === null || value === undefined) {
    return "";
  }
  return String(value).trim();
}

function normalizeHeader(value: string): string {
  return value.toLowerCase().replace(/\s+/g, " ").trim();
}

function parseRunNumber(value: string, fallbackIndex: number): number {
  const parsed = Number(value);
  if (Number.isInteger(parsed) && parsed > 0) {
    return parsed;
  }
  return fallbackIndex + 1;
}

export type ParsedWirelistLocation = {
  connectorRef: string;
  pinNumber: string;
};

export function parseWirelistLocation(value: string): ParsedWirelistLocation {
  const trimmed = value.trim();
  if (!trimmed) {
    return { connectorRef: "", pinNumber: "" };
  }
  const separatorIndex = trimmed.lastIndexOf("-");
  if (separatorIndex < 0) {
    return { connectorRef: trimmed, pinNumber: "" };
  }
  return {
    connectorRef: trimmed.slice(0, separatorIndex).trim(),
    pinNumber: trimmed.slice(separatorIndex + 1).trim()
  };
}

export function formatWirelistLocation(reference: string, pinNumber: string): string {
  const ref = reference.trim();
  const pin = pinNumber.trim();
  if (!ref) {
    return "";
  }
  if (!pin) {
    return ref;
  }
  return `${ref} - ${pin}`;
}

type SnapshotConnector = RevisionDto["snapshot"]["connectors"][number];
type SnapshotJunction = NonNullable<RevisionDto["snapshot"]["junctions"]>[number];
type SnapshotPinMapping = RevisionDto["snapshot"]["pinMappings"][number];

/** Assign colors by installed module reference, independently of run order and pin number. */
export function buildWirelistLocationColor(connectors: SnapshotConnector[]) {
  const references = expandConnectorsForDetails(connectors)
    .filter(module => !module.slotId || module.libraryComponentId || module.partNumber?.trim() || module.pins.length)
    .map(module => module.reference.trim().toLowerCase())
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b, "en", { numeric: true }));

  const colors = new Map<string, string>();
  references.forEach((reference, index) => {
    // Spread the golden-angle sequence from amber to violet, keeping reds and pinks for verifier errors.
    const fraction = ((198 + index * 137.508) % 360) / 360;
    const hue = 36 + fraction * (288 - 36);
    const lightness = [84, 75, 90][Math.floor(index / 8) % 3];
    colors.set(reference, `hsl(${hue.toFixed(2)}, 76%, ${lightness}%)`);
  });

  return (location: string) => colors.get(parseWirelistLocation(location).connectorRef.toLowerCase());
}

export type ResolvedWirelistEndpoint = {
  nodeId: string;
  pinId: string;
  kind: "connector" | "junction" | "unresolved";
};

function buildEndpointLookups(snapshot: Pick<RevisionDto["snapshot"], "connectors" | "junctions">) {
  const connectorByReference = new Map<string, SnapshotConnector>();
  const connectorById = new Map<string, SnapshotConnector>();
  for (const connector of snapshot.connectors) {
    connectorByReference.set(connector.reference.trim().toLowerCase(), connector);
    connectorById.set(connector.id.trim().toLowerCase(), connector);
  }
  const junctionById = new Map<string, SnapshotJunction>();
  for (const junction of snapshot.junctions ?? []) {
    junctionById.set(junction.id.trim().toLowerCase(), junction);
  }
  return { connectorByReference, connectorById, junctionById };
}

function readModulePinIds(attributes: Record<string, unknown> | null | undefined): string[] {
  if (!attributes) {
    return [];
  }
  const pinIds = attributes.pinIds;
  if (!Array.isArray(pinIds)) {
    return [];
  }
  return pinIds.map((entry) => String(entry).trim()).filter((entry) => entry.length > 0);
}

function buildCatalogPinsByPartNumber(
  connectorCatalog: ConnectorCatalogEntry[] = []
): Map<string, string[]> {
  const catalogPinsByPartNumber = new Map<string, string[]>();
  for (const component of connectorCatalog) {
    if (isSimHost({ ...component, id: "catalog", category: "module" })) continue;
    const partKey = component.partNumber?.trim().toLowerCase();
    if (!partKey) {
      continue;
    }
    const pinIds = readModulePinIds(component.attributes);
    if (pinIds.length > 0) {
      catalogPinsByPartNumber.set(partKey, pinIds);
    }
  }
  return catalogPinsByPartNumber;
}

function catalogPinsForPartNumber(
  partNumber: string | undefined,
  catalogPinsByPartNumber: Map<string, string[]>
): string[] {
  const partKey = partNumber?.trim().toLowerCase();
  if (!partKey) {
    return [];
  }
  return catalogPinsByPartNumber.get(partKey) ?? [];
}

function resolvePinOnList(
  pins: Array<{ id: string; number: string }>,
  pinNumber: string,
  catalogPins: string[]
): string {
  const needle = pinNumber.trim().toLowerCase();
  if (!needle) {
    return "";
  }
  const byNumber = pins.find((pin) => pin.number.trim().toLowerCase() === needle);
  if (byNumber) {
    return byNumber.id;
  }
  const byId = pins.find((pin) => pin.id.trim().toLowerCase() === needle);
  if (byId) {
    return byId.id;
  }
  const catalogMatch = catalogPins.find((pin) => pin.toLowerCase() === needle);
  return catalogMatch ?? "";
}

function resolvePinId(
  connector: SnapshotConnector,
  pinNumber: string,
  catalogPinsByPartNumber: Map<string, string[]> = new Map()
): string {
  return resolvePinOnList(
    connector.pins,
    pinNumber,
    connector.simInserts !== undefined ? [] : catalogPinsForPartNumber(connector.partNumber, catalogPinsByPartNumber)
  );
}

export function resolveWirelistEndpoint(
  location: string,
  snapshot: Pick<RevisionDto["snapshot"], "connectors" | "junctions">,
  connectorCatalog: ConnectorCatalogEntry[] = []
): ResolvedWirelistEndpoint {
  const { connectorRef, pinNumber } = parseWirelistLocation(location);
  if (!connectorRef) {
    return { nodeId: "", pinId: "", kind: "unresolved" };
  }

  const { connectorByReference, connectorById, junctionById } = buildEndpointLookups(snapshot);
  const catalogPinsByPartNumber = buildCatalogPinsByPartNumber(connectorCatalog);
  const key = connectorRef.toLowerCase();

  const slotMatch = findSlotByReference(snapshot.connectors, connectorRef);
  if (slotMatch) {
    const localPinId = resolvePinOnList(
      slotMatch.slot.pins,
      pinNumber,
      slotMatch.slot.simInserts !== undefined ? [] : catalogPinsForPartNumber(slotMatch.slot.partNumber, catalogPinsByPartNumber)
    );
    return {
      nodeId: slotMatch.connector.id,
      pinId: localPinId ? namespacedPinId(slotMatch.slot.slotId, localPinId) : "",
      kind: "connector"
    };
  }

  // Prefer an exact connector reference match so "J1" stays a connector even when a
  // junction id lowercases to the same key (e.g. junction "j1").
  const exactConnector = snapshot.connectors.find(
    (connector) => connector.reference.trim() === connectorRef || connector.id.trim() === connectorRef
  );
  if (exactConnector) {
    return {
      nodeId: exactConnector.id,
      pinId: resolvePinId(exactConnector, pinNumber, catalogPinsByPartNumber),
      kind: "connector"
    };
  }

  const junction = junctionById.get(key) ?? snapshot.junctions?.find((entry) => entry.id.trim() === connectorRef);
  if (junction) {
    return { nodeId: junction.id, pinId: "", kind: "junction" };
  }

  const connector = connectorByReference.get(key) ?? connectorById.get(key);
  if (connector) {
    return {
      nodeId: connector.id,
      pinId: resolvePinId(connector, pinNumber, catalogPinsByPartNumber),
      kind: "connector"
    };
  }

  // Preserve raw ID passthrough for unknown literals (legacy / in-progress edits).
  return { nodeId: connectorRef, pinId: "", kind: "unresolved" };
}

type HeaderResolution = {
  resolved: Partial<Record<WirelistTemplateHeader | "Sleeving", string>>;
  missing: WirelistTemplateHeader[];
};

function resolveTemplateHeaders(records: Array<Record<string, unknown>>): HeaderResolution {
  const headerKeys = new Set<string>();
  for (const record of records) {
    for (const key of Object.keys(record)) {
      headerKeys.add(key);
    }
  }

  const resolved: Partial<Record<WirelistTemplateHeader | "Sleeving", string>> = {};
  for (const rawHeader of headerKeys) {
    const normalized = normalizeHeader(rawHeader);
    const canonical = HEADER_ALIASES[normalized];
    if (canonical && !resolved[canonical]) {
      resolved[canonical] = rawHeader;
    }
  }

  const missing = WIRELIST_TEMPLATE_HEADERS.filter((header) => !resolved[header]);
  return { resolved, missing };
}

function getValue(
  record: Record<string, unknown>,
  resolvedHeaders: Partial<Record<WirelistTemplateHeader | "Sleeving", string>>,
  header: WirelistTemplateHeader | "Sleeving"
): string {
  const key = resolvedHeaders[header];
  return key ? toStringValue(record[key]) : "";
}

export function parseWirelistLength(value: string): number | undefined {
  const inches = Number(value);
  return value.trim() && Number.isFinite(inches) ? inches : undefined;
}

export function snapshotToWirelistRows(snapshot: RevisionDto["snapshot"]): WirelistRow[] {
  const { wireRunPaths } = partitionSnapshotPaths(snapshot.paths, snapshot.pinMappings);

  return wireRunPaths.map((path, index) => ({
    id: path.id,
    runNumber: String(path.runNumber ?? index + 1),
    fromLocation: path.fromLocation ?? "",
    fromContact: path.fromContact ?? "",
    fromSignalDescription: path.fromSignalDescription ?? "",
    assistedFields: path.assistedFields,
    wireAwg: path.wireAwg ?? "",
    wirePartNumber: path.wirePartNumber ?? "",
    length: typeof path.length === "number" ? String(path.length) : (path.wireLengthText ?? ""),
    wireColor: path.wireColor ?? "",
    wireGroup: path.wireGroup ?? "",
    toLocation: path.toLocation ?? "",
    toContact: path.toContact ?? "",
    toSignalDescription: path.toSignalDescription ?? "",
    labelComponentId: path.labelComponentId,
    labelPartNumber: path.labelPartNumber ?? "",
    labelText: path.labelText ?? "",
    notes: path.notes ?? "",
    wireName: path.wireName ?? `wire${index + 1}`,
    sleeving: path.sleeving ?? "none",
    wireComponentId: path.wireComponentId ?? ""
  }));
}

function wirelistRowsMatch(left: WirelistRow[], right: WirelistRow[]): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

/**
 * Canvas edits may delete connectors, junctions, cables, pins, and modules.
 * Stored wirelist text stays exactly as entered. If that text would change,
 * the original wire-run paths and their pin mappings are restored. Nothing
 * here writes a connector or position into a cell. The verifier reports a
 * missing connector or position.
 */
export function preserveWirelistAcrossCanvasEdit(
  baseline: RevisionDto["snapshot"],
  next: RevisionDto["snapshot"]
): RevisionDto["snapshot"] {
  if (wirelistRowsMatch(snapshotToWirelistRows(baseline), snapshotToWirelistRows(next))) {
    return next;
  }

  const { wireRunPaths } = partitionSnapshotPaths(baseline.paths, baseline.pinMappings);
  const wireIds = new Set(wireRunPaths.map((path) => path.id));
  const cablePaths = next.paths.filter((path) => !wireIds.has(path.id));
  const paths = mergeSnapshotPaths(cablePaths, wireRunPaths);
  const pinMappings = [
    ...next.pinMappings.filter((mapping) => !wireIds.has(mapping.pathId)),
    ...baseline.pinMappings.filter((mapping) => wireIds.has(mapping.pathId))
  ];

  return {
    ...next,
    paths,
    pinMappings
  };
}

export function nextWireRowId(usedIds: Iterable<string>): string {
  const used = new Set(usedIds);
  let next = 1;
  while (used.has(`p_wire_${next}`)) {
    next += 1;
  }
  return `p_wire_${next}`;
}

export function wirelistRowsToSnapshot(
  baseline: RevisionDto["snapshot"],
  rows: WirelistRow[],
  connectorCatalog: ConnectorCatalogEntry[] = []
): RevisionDto["snapshot"] {
  const existingMappingByPathId = new Map(baseline.pinMappings.map((mapping) => [mapping.pathId, mapping]));
  const pinMappings: SnapshotPinMapping[] = [];
  const { cablePaths, wireRunPaths: baselineWireRuns } = partitionSnapshotPaths(
    baseline.paths,
    baseline.pinMappings
  );
  const cablePathIds = new Set(cablePaths.map((path) => path.id));
  const wireRunPathById = new Map(baselineWireRuns.map((path) => [path.id, path]));
  const usedPathIds = new Set(baseline.paths.map((path) => path.id));

  const wireRunPaths = rows.map((row, index) => {
    // Wirelist rows own wire-run paths only. A row id that collides with a
    // canvas cable section gets a fresh p_wire_* id instead of replacing it.
    const pathId = cablePathIds.has(row.id) ? nextWireRowId(usedPathIds) : row.id;
    usedPathIds.add(pathId);
    const replacedPath = wireRunPathById.get(pathId);
    const fromContact = row.fromContact.trim();
    const toContact = row.toContact.trim();
    const parsedLength = parseWirelistLength(row.length);
    const fromEndpoint = resolveWirelistEndpoint(row.fromLocation, baseline, connectorCatalog);
    const toEndpoint = resolveWirelistEndpoint(row.toLocation, baseline, connectorCatalog);

    if (
      fromEndpoint.kind === "connector" &&
      toEndpoint.kind === "connector" &&
      fromEndpoint.pinId &&
      toEndpoint.pinId
    ) {
      const existing = existingMappingByPathId.get(pathId);
      pinMappings.push({
        id: existing?.id ?? `pm_${pathId}`,
        pathId,
        fromConnectorId: fromEndpoint.nodeId,
        fromPinId: fromEndpoint.pinId,
        toConnectorId: toEndpoint.nodeId,
        toPinId: toEndpoint.pinId,
        mappingType: fromEndpoint.nodeId === toEndpoint.nodeId ? "loopback" : "one_to_one"
      });
    }

    return {
      id: pathId,
      runNumber: parseRunNumber(row.runNumber, index),
      wireName: row.wireName || `wire${index + 1}`,
      // Keep legacy endpoint IDs when a run never had location text.
      fromConnectorId: !row.fromLocation && !replacedPath?.fromLocation && replacedPath
        ? replacedPath.fromConnectorId : fromEndpoint.nodeId,
      toConnectorId: !row.toLocation && !replacedPath?.toLocation && replacedPath
        ? replacedPath.toConnectorId : toEndpoint.nodeId,
      pathType: "wire",
      wirelistManaged: true,
      length: parsedLength,
      assistedFields: row.assistedFields?.length ? row.assistedFields : undefined,
      // Preserve patchcord placeholders without treating them as measured wire.
      wireLengthText: parsedLength === undefined && row.length.trim() && parsePatchcordPartNumber(row.wirePartNumber)
        ? row.length : undefined,
      sleeving: row.sleeving !== "none" ? row.sleeving : (replacedPath?.sleeving ?? row.sleeving),
      wireComponentId: row.wireComponentId || undefined,
      fromContact: fromContact || undefined,
      fromSignalDescription: row.fromSignalDescription.trim() || undefined,
      wireAwg: row.wireAwg.trim() || undefined,
      wirePartNumber: row.wirePartNumber.trim() || undefined,
      wireColor: row.wireColor.trim() || undefined,
      wireGroup: row.wireGroup.trim() || undefined,
      toContact: toContact || undefined,
      toSignalDescription: row.toSignalDescription.trim() || undefined,
      labelComponentId: row.labelPartNumber.trim() === (replacedPath?.labelPartNumber ?? "").trim() ? row.labelComponentId ?? replacedPath?.labelComponentId : undefined,
      labelPartNumber: row.labelPartNumber.trim() || undefined,
      labelText: row.labelText.trim() || undefined,
      notes: row.notes.trim() || undefined,
      fromLocation: row.fromLocation || undefined,
      toLocation: row.toLocation || undefined
    };
  });

  // Canvas cable sections are never deleted or replaced by wirelist saves.
  return {
    ...baseline,
    paths: mergeSnapshotPaths(cablePaths, wireRunPaths),
    pinMappings
  };
}

export function buildWirelistNodeIds(snapshot: RevisionDto["snapshot"]): string[] {
  const logical = expandConnectorsForDetails(snapshot.connectors);
  return [
    ...snapshot.connectors.map((connector) => connector.id),
    ...logical.map((connector) => connector.reference),
    ...(snapshot.junctions ?? []).map((junction) => junction.id)
  ];
}

function validateWirelistLocationField(
  fieldLabel: string,
  value: string,
  validNodes: Set<string>,
  connectorsByRefOrId: Map<string, SnapshotConnector>,
  connectorPositions: Map<string, Set<string>>
): string | null {
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }
  const { connectorRef, pinNumber } = parseWirelistLocation(trimmed);
  if (!connectorRef) {
    return `${fieldLabel} is invalid.`;
  }
  const key = connectorRef.toLowerCase();
  if (!validNodes.has(key)) {
    return `${fieldLabel} references unknown connector "${connectorRef}".`;
  }
  if (pinNumber) {
    const positions = connectorPositions.get(key);
    const connector = connectorsByRefOrId.get(key);
    if (positions && !positions.has(pinNumber)) {
      const ref = connector?.reference ?? connectorRef;
      return `${fieldLabel} pin "${pinNumber}" not found on connector ${ref}.`;
    }
  }
  return null;
}

type ValidateWirelistRowsOptions = {
  includeLocationValidation?: boolean;
};

export function validateWirelistRows(
  rows: WirelistRow[],
  validNodeIds: string[],
  connectors: SnapshotConnector[] = [],
  connectorCatalog: ConnectorCatalogEntry[] = [],
  topology: Pick<RevisionDto["snapshot"], "connectors" | "junctions" | "paths" | "pinMappings"> | null = null,
  options: ValidateWirelistRowsOptions = {}
): string[] {
  const includeLocationValidation = options.includeLocationValidation ?? true;
  const validNodes = new Set(
    validNodeIds.map((id) => id.trim().toLowerCase()).filter((id) => id.length > 0)
  );
  const connectorsByRefOrId = new Map<string, SnapshotConnector>();
  for (const connector of connectors) {
    connectorsByRefOrId.set(connector.reference.trim().toLowerCase(), connector);
    connectorsByRefOrId.set(connector.id.trim().toLowerCase(), connector);
  }
  const connectorPositions = buildConnectorPositionLookup(connectors, connectorCatalog);
  const connectorPairTotals =
    topology === null
      ? []
      : buildConnectorPairTotals({
          connectors: topology.connectors,
          junctions: topology.junctions ?? [],
          paths: partitionSnapshotPaths(topology.paths, topology.pinMappings).cablePaths
        });
  const cablePathCount =
    topology === null ? 0 : partitionSnapshotPaths(topology.paths, topology.pinMappings).cablePaths.length;

  const errors: string[] = [];
  rows.forEach((row, index) => {
    const rowLabel = `Row ${index + 1}`;

    if (!row.id.trim()) {
      errors.push(`${rowLabel}: id is required.`);
    }
    if (!row.runNumber.trim()) {
      errors.push(`${rowLabel}: Run # is required.`);
    }

    if (includeLocationValidation) {
      const fromError = validateWirelistLocationField(
        `${rowLabel}: From Location`,
        row.fromLocation,
        validNodes,
        connectorsByRefOrId,
        connectorPositions
      );
      if (fromError) {
        errors.push(fromError);
      }

      const toError = validateWirelistLocationField(
        `${rowLabel}: To Location`,
        row.toLocation,
        validNodes,
        connectorsByRefOrId,
        connectorPositions
      );
      if (toError) {
        errors.push(toError);
      }
    }

    if (
      includeLocationValidation &&
      topology &&
      cablePathCount > 0 &&
      row.fromLocation.trim() &&
      row.toLocation.trim()
    ) {
      const fromEndpoint = resolveWirelistEndpoint(row.fromLocation, topology, connectorCatalog);
      const toEndpoint = resolveWirelistEndpoint(row.toLocation, topology, connectorCatalog);
      if (
        fromEndpoint.kind === "connector" &&
        toEndpoint.kind === "connector" &&
        !connectorPairTotals.some(
          (total) =>
            (total.fromConnectorId === fromEndpoint.nodeId && total.toConnectorId === toEndpoint.nodeId) ||
            (total.fromConnectorId === toEndpoint.nodeId && total.toConnectorId === fromEndpoint.nodeId)
        )
      ) {
        errors.push(
          `${rowLabel}: No cable route exists between the selected connectors on the canvas.`
        );
      }
    }
  });
  return errors;
}

export type WirelistLocationState = "empty" | "valid" | "partial" | "invalid";

export type WirelistLocationVerification = {
  state: WirelistLocationState;
  message: string | null;
};

export function parseConnectorPinsField(value: string | null | undefined): string[] {
  if (!value) {
    return [];
  }
  return value
    .split(/[\s,;]+/)
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
}

export function buildConnectorPositionLookup(
  connectors: Array<{
    id?: string;
    reference: string;
    partNumber?: string;
    pins: Array<{ id?: string; number: string }>;
    simInserts?: SimInsertAssignmentDto[];
    slots?: Array<{
      slotId: string;
      reference: string;
      partNumber?: string;
      libraryComponentId?: string;
      pins: Array<{ id: string; number: string }>;
      simInserts?: SimInsertAssignmentDto[];
    }>;
  }>,
  connectorCatalog: ConnectorCatalogEntry[] = []
): Map<string, Set<string>> {
  const catalogPinsByPartNumber = buildCatalogPinsByPartNumber(connectorCatalog);

  const lookup = new Map<string, Set<string>>();
  const simHosts = new Set(connectorCatalog.filter(part => isSimHost({ ...part, id: "catalog", category: "module" })).map(part => part.partNumber.trim().toLowerCase()));
  const logical = expandConnectorsForDetails(
    connectors.map((connector, index) => ({
      id: connector.id ?? `logical-${index}`,
      reference: connector.reference,
      partNumber: connector.partNumber,
      pins: connector.pins.map((pin, pinIndex) => ({
        id: pin.id ?? String(pinIndex + 1),
        number: pin.number
      })),
      slots: connector.slots,
      simInserts: connector.simInserts
    }))
  );
  for (const connector of logical) {
    const key = connector.reference.trim().toLowerCase();
    if (!key) {
      continue;
    }
    const catalogPins = catalogPinsForPartNumber(connector.partNumber, catalogPinsByPartNumber);
    const legacyHost = connector.simInserts === undefined && simHosts.has(connector.partNumber?.trim().toLowerCase() ?? "");
    const positions = legacyHost ? new Set<string>() :
      connector.simInserts === undefined && catalogPins.length > 0
        ? new Set(catalogPins)
        : new Set(connector.pins.map((pin) => pin.number.trim()).filter((number) => number.length > 0));
    lookup.set(key, positions);
  }
  return lookup;
}

export function normalizeWireGauge(value: string): string {
  const text = value.trim().toUpperCase();
  const gauge = text.replace(/^AWG\s*|\s*AWG$/g, "");
  if (!isWireGauge(gauge)) return text.replace(/^RG[ -]+(?=\d)/, "RG");
  // Zero gauges are distinct sizes (0, 00, 000, 0000).
  if (/^0{1,4}$/.test(gauge)) return `${gauge.length}/0`;
  return gauge.includes("/") ? gauge : String(Number(gauge));
}

export function normalizeWireColor(value: string): string {
  return value.toUpperCase().replace(/\s/g, "");
}

function verifyWireAttribute(
  field: "AWG" | "color", value: string, wire: LibraryComponentDto, code?: string
): WirelistLocationVerification {
  const source = `wire ${wire.partNumber}${code ? ` (patchcord wire code ${code})` : ""}`;
  const expected = field === "color"
    ? String(wire.attributes?.color ?? "").trim()
    : String(wire.attributes?.awg ?? "").trim() || String(wire.attributes?.cableDesignation ?? "").trim();
  if (!expected) {
    const missing = field === "color" ? "color" : "AWG or cable designation";
    return { state: "partial", message: `Unchecked — No ${missing} is listed for ${source} in the Item Database.` };
  }
  const normalize = field === "color" ? normalizeWireColor : normalizeWireGauge;
  const matches = normalize(value) === normalize(expected);
  const actual = `Wire ${field} is ${value.trim() || "blank"}`;
  return {
    state: matches ? "valid" : "invalid",
    message: `${matches ? "Pass" : "Fail"} — ${actual}. Expected ${expected} for ${source}.`
  };
}

function verifyWirelistDiameter(wire: LibraryComponentDto): WirelistLocationVerification {
  const result = inspectWireDiameter(wire);
  const fail = (message: string): WirelistLocationVerification => ({ state: "invalid", message: `Fail — ${message}` });
  switch (result.issue) {
    case null:
      return { state: "valid", message: `Pass — Diameter ${result.diameterIn} in` };
    case "unknown-part":
      return fail("Diameter unavailable. Wire or patchcord not found in the Item Database.");
    case "missing-diameter":
      return fail("The wire has no overall diameter in the Item Database.");
    case "zero-diameter":
      return fail("Diameter 0 in. Diameter must be greater than zero.");
    case "invalid-diameter":
      return fail("The wire’s overall diameter must be a positive number.");
  }
}

export function verifyWirelistWire(
  row: Pick<WirelistRow, "wireComponentId" | "wirePartNumber" | "wireAwg" | "wireColor">,
  wireCatalog: LibraryComponentDto[]
): { diameter: WirelistLocationVerification; awg: WirelistLocationVerification; color: WirelistLocationVerification } {
  const result = resolveWirePart(row, wireCatalog);
  const unavailable = (reason: string) => ({
    diameter: { state: "invalid" as const, message: `Fail — Diameter unavailable. ${reason}` },
    awg: { state: "partial" as const, message: `Unchecked — Cannot verify AWG. ${reason}` },
    color: { state: "partial" as const, message: `Unchecked — Cannot verify wire color. ${reason}` }
  });
  switch (result.issue) {
    case null:
      return {
        diameter: verifyWirelistDiameter(result.part),
        awg: verifyWireAttribute("AWG", row.wireAwg, result.part, result.code),
        color: verifyWireAttribute("color", row.wireColor, result.part, result.code)
      };
    case "undefined-wire":
      return unavailable("No wire or patchcord is defined for this run.");
    case "unknown-part":
      return unavailable("Wire or patchcord not found in the Item Database.");
    case "unknown-code":
      return unavailable(`No wire matches patchcord wire code ${result.code}.`);
    case "ambiguous-code":
      return unavailable(`More than one wire matches patchcord wire code ${result.code}.`);
  }
}

export function wirelistLocationTitle(check: WirelistLocationVerification): string | undefined {
  if (check.state === "empty") return undefined;
  if (check.state === "invalid") return `Fail — ${check.message}\nUnchecked — Position`;
  const position = check.state === "valid" ? "Pass — Position found" : `Fail — ${check.message}`;
  return `Pass — Connector found\n${position}`;
}

export function verifyWirelistLocation(
  value: string,
  connectorPositions: Map<string, Set<string>>
): WirelistLocationVerification {
  const trimmed = value.trim();
  if (!trimmed) {
    return { state: "empty", message: null };
  }
  const { connectorRef: connector, pinNumber: position } = parseWirelistLocation(trimmed);
  const positions = connectorPositions.get(connector.toLowerCase());
  if (!positions) {
    return { state: "invalid", message: "Connector name does not exist" };
  }
  if (position.length > 0) {
    const needle = position.toLowerCase();
    for (const candidate of positions) {
      if (candidate.trim().toLowerCase() === needle) {
        return { state: "valid", message: null };
      }
    }
  }
  return { state: "partial", message: "Connector position not correct" };
}

export type WirelistContactCompatRow = {
  modulePartId: string;
  contactPartId: string;
  status: "allowed" | "forbidden" | "review";
};

export type WirelistContactRelationshipRow = {
  parentPartId: string;
  /** Compatible contact part numbers (Excel-style list). */
  compatibleParts: string[];
  targetPartIds?: string[];
  isExhaustive?: boolean;
  relationshipType?: string;
  /** Module pin ids the contact may occupy; empty means every pin. */
  parentPositions: string[];
  status: "allowed" | "forbidden" | "review";
};

function findModuleForLocation(
  location: string,
  connectors: Array<{
    id: string;
    reference: string;
    libraryComponentId?: string;
    simInserts?: SimInsertAssignmentDto[];
    slots?: Array<{ slotId: string; reference: string; libraryComponentId?: string; simInserts?: SimInsertAssignmentDto[] }>;
  }>
): { libraryComponentId?: string; pinNumber?: string } | undefined {
  const { connectorRef, pinNumber } = parseWirelistLocation(location);
  const resolve = (module: { libraryComponentId?: string; simInserts?: SimInsertAssignmentDto[] } | undefined) => {
    if (module?.simInserts === undefined) return module;
    const separator = pinNumber.indexOf("/");
    if (separator <= 0) return undefined;
    const insert = module.simInserts.find(item => item.slotId.toLowerCase() === pinNumber.slice(0, separator).toLowerCase());
    return insert ? { libraryComponentId: insert.libraryComponentId, pinNumber: pinNumber.slice(separator + 1) } : undefined;
  };
  if (!connectorRef) {
    return undefined;
  }
  const slotMatch = findSlotByReference(connectors, connectorRef);
  if (slotMatch) {
    return resolve(slotMatch.slot);
  }
  const exact = connectors.find(
    (connector) => connector.reference.trim() === connectorRef || connector.id.trim() === connectorRef
  );
  if (exact) {
    return resolve(exact);
  }
  const key = connectorRef.toLowerCase();
  return resolve(connectors.find(
    (connector) => connector.reference.trim().toLowerCase() === key || connector.id.trim().toLowerCase() === key
  ));
}

const CONTACT_NOT_FOUND = "Contact part number not found";
const CONTACT_POSITION_MESSAGE = "Contact is not compatible with this position";
const PARENTHESIZED_CONTACT = /^\(([^()]+)\)$/;

export function isParenthesizedContact(value: string): boolean {
  return !!value.trim().match(PARENTHESIZED_CONTACT)?.[1].trim();
}

export function wirelistContactTitle(check: WirelistLocationVerification): string | undefined {
  if (check.state === "empty") return undefined;
  if (check.message === CONTACT_NOT_FOUND) return `Fail — ${CONTACT_NOT_FOUND}\nUnchecked — Compatibility`;
  const compatibility = check.state === "valid"
    ? "Pass — Contact is compatible"
    : `${check.state === "invalid" ? "Fail" : "Unchecked"} — ${check.message}`;
  return `Pass — Contact part number found\n${compatibility}`;
}

/** Check each end independently so a flying lead never exempts the opposite end. */
export function verifyWirelistContacts(
  row: Pick<WirelistRow, "wirePartNumber" | "fromContact" | "toContact" | "fromLocation" | "toLocation">,
  connectors: RevisionDto["snapshot"]["connectors"],
  contactCatalog: Array<{ id: string; partNumber: string }>,
  moduleContactCompat: WirelistContactCompatRow[],
  contactRelationships: WirelistContactRelationshipRow[]
) {
  const patch = parsePatchcordCodes(row.wirePartNumber);
  function checkEnd(value: string, location: string, code?: string): WirelistLocationVerification {
    const check = verifyWirelistContact(value, location, connectors, contactCatalog, moduleContactCompat, contactRelationships);
    const title = wirelistContactTitle(check);
    if (!code || code === FLYING_LEAD_CODE) return { state: check.state, message: title ?? null };

    const wrapped = isParenthesizedContact(value);
    const inclusion = wrapped
      ? "Pass — Parentheses exclude the included patchcord contact from the BOM."
      : `Fail — The patchcord includes contact code ${code}. Put the contact part number in parentheses so the BOM does not count it twice.`;
    return {
      state: wrapped ? check.state : "invalid",
      message: title ? `${title}\n${inclusion}` : inclusion
    };
  }

  return {
    from: checkEnd(row.fromContact, row.fromLocation, patch?.fromCode),
    to: checkEnd(row.toContact, row.toLocation, patch?.toCode)
  };
}

export function verifyWirelistContact(
  contactValue: string,
  locationValue: string,
  connectors: Array<{
    id: string;
    reference: string;
    libraryComponentId?: string;
    simInserts?: SimInsertAssignmentDto[];
    slots?: Array<{ slotId: string; reference: string; libraryComponentId?: string; simInserts?: SimInsertAssignmentDto[] }>;
  }>,
  contactCatalog: Array<{ id: string; partNumber: string }>,
  moduleContactCompat: WirelistContactCompatRow[],
  contactRelationships: WirelistContactRelationshipRow[] = []
): WirelistLocationVerification {
  const trimmedContact = contactValue.trim().replace(PARENTHESIZED_CONTACT, "$1").trim();
  if (!trimmedContact) {
    return { state: "empty", message: null };
  }
  const contact = contactCatalog.find(
    (entry) => entry.partNumber.trim().toLowerCase() === trimmedContact.toLowerCase()
  );
  if (!contact) {
    return { state: "invalid", message: CONTACT_NOT_FOUND };
  }
  const connector = findModuleForLocation(locationValue, connectors);
  const modulePartId = connector?.libraryComponentId?.trim();
  if (!modulePartId) {
    return { state: "partial", message: "Connector module is not defined" };
  }

  const moduleRelationships = contactRelationships.filter(
    (row) =>
      row.parentPartId === modulePartId &&
      (row.relationshipType ?? "CONTACT_ALLOWED").trim().toUpperCase() === "CONTACT_ALLOWED"
  );
  if (moduleRelationships.length > 0) {
    const status = compatibilityStatus({
      rules: moduleRelationships.map(row => ({ ...row, relationshipType: row.relationshipType ?? "CONTACT_ALLOWED" })),
      parentPartId: modulePartId, relationshipType: "CONTACT_ALLOWED", targetPartId: contact.id, targetPartNumber: contact.partNumber,
      position: connector?.pinNumber ?? parseWirelistLocation(locationValue).pinNumber,
      requireAllowance: moduleRelationships.some(row => row.isExhaustive !== false)
    });
    if (status === "forbidden") return { state: "invalid", message: CONTACT_POSITION_MESSAGE };
    if (status === "review") return { state: "partial", message: "Contact compatibility requires review" };
    if (status === "allowed") return { state: "valid", message: null };
    return { state: "partial", message: "Contact compatibility is unknown" };
  }

  const compat = moduleContactCompat.find(
    (row) => row.modulePartId === modulePartId && row.contactPartId === contact.id
  );
  if (!compat) {
    return { state: "partial", message: "Contact compatibility is unknown" };
  }
  if (compat.status === "allowed") {
    return { state: "valid", message: null };
  }
  if (compat.status === "forbidden") {
    return { state: "invalid", message: "Contact is not compatible with this module" };
  }
  return { state: "partial", message: "Contact compatibility requires review" };
}

export function parseImportedWirelistRows(input: {
  records: Array<Record<string, unknown>>;
  existingRows: WirelistRow[];
  wireCatalog: LibraryComponentDto[];
}): WirelistRow[] {
  const { resolved, missing } = resolveTemplateHeaders(input.records);
  if (missing.length > 0) {
    throw new Error(`Missing required wirelist column(s): ${missing.join(", ")}.`);
  }

  const byPartNumber = new Map(
    input.wireCatalog
      .filter((component) => component.category === "wire")
      .map((component) => [component.partNumber.trim().toLowerCase(), component.id])
  );
  const usedRowIds = new Set(input.existingRows.map((row) => row.id));
  const parsedRows = input.records.map((record, index) => {
    const existing = input.existingRows[index];
    const wirePartNumber = getValue(record, resolved, "Wire/Patchcord P/N");
    const mappedWireComponentId = wirePartNumber ? (byPartNumber.get(wirePartNumber.toLowerCase()) ?? "") : "";
    const sleevingRaw = getValue(record, resolved, "Sleeving") || toStringValue(record.sleeving);
    const sleeving = WIRELIST_SLEEVING_OPTIONS.includes(sleevingRaw as WirelistSleeving)
      ? (sleevingRaw as WirelistSleeving)
      : existing?.sleeving ?? "none";
    const rowId = existing?.id || nextWireRowId(usedRowIds);
    usedRowIds.add(rowId);
    return {
      id: rowId,
      runNumber: getValue(record, resolved, "Run #") || existing?.runNumber || String(index + 1),
      fromLocation: getValue(record, resolved, "From Location (Conn - Pin)") || existing?.fromLocation || "",
      fromContact: getValue(record, resolved, "From Contact") || existing?.fromContact || "",
      fromSignalDescription: getValue(record, resolved, "From Signal Desc") || existing?.fromSignalDescription || "",
      wireAwg: getValue(record, resolved, "Wire AWG") || existing?.wireAwg || "",
      wirePartNumber,
      length: getValue(record, resolved, "Length (in)"),
      wireColor: getValue(record, resolved, "Wire Color") || existing?.wireColor || "",
      wireGroup: getValue(record, resolved, "Wire Group") || existing?.wireGroup || "",
      toLocation: getValue(record, resolved, "To Location (Conn-Pin)") || existing?.toLocation || "",
      toContact: getValue(record, resolved, "To Contact") || existing?.toContact || "",
      toSignalDescription: getValue(record, resolved, "To Signal Desc") || existing?.toSignalDescription || "",
      labelPartNumber: getValue(record, resolved, "Label P/N") || existing?.labelPartNumber || "",
      labelText: getValue(record, resolved, "Label Text") || existing?.labelText || "",
      notes: getValue(record, resolved, "Notes") || existing?.notes || "",
      wireName: existing?.wireName || `wire${index + 1}`,
      sleeving,
      wireComponentId: mappedWireComponentId ||
        (existing?.wirePartNumber.trim().toLowerCase() === wirePartNumber.toLowerCase() ? existing.wireComponentId : "")
    };
  });
  return parsedRows.filter((row) =>
    [
      row.fromLocation,
      row.fromContact,
      row.fromSignalDescription,
      row.wireAwg,
      row.wirePartNumber,
      row.length,
      row.wireColor,
      row.wireGroup,
      row.toLocation,
      row.toContact,
      row.toSignalDescription,
      row.labelPartNumber,
      row.labelText,
      row.notes
    ].some((value) => value.trim().length > 0)
  );
}

export function filterPopulatedWirelistRows(rows: WirelistRow[]): WirelistRow[] {
  return rows.filter((row) =>
    [
      row.fromLocation,
      row.fromContact,
      row.fromSignalDescription,
      row.wireAwg,
      row.wirePartNumber,
      row.length,
      row.wireColor,
      row.wireGroup,
      row.toLocation,
      row.toContact,
      row.toSignalDescription,
      row.labelPartNumber,
      row.labelText,
      row.notes
    ].some((value) => value.trim().length > 0)
  );
}

export function wirelistRowsToTemplateRecords(rows: WirelistRow[]): Array<Record<WirelistTemplateHeader, string | number>> {
  return rows.map((row, index) => ({
    "Run #": parseRunNumber(row.runNumber, index),
    "From Location (Conn - Pin)": row.fromLocation,
    "From Contact": row.fromContact,
    "From Signal Desc": row.fromSignalDescription,
    "Wire AWG": row.wireAwg,
    "Wire/Patchcord P/N": row.wirePartNumber,
    "Length (in)": row.length,
    "Wire Color": row.wireColor,
    "Wire Group": row.wireGroup,
    "To Location (Conn-Pin)": row.toLocation,
    "To Contact": row.toContact,
    "To Signal Desc": row.toSignalDescription,
    "Label P/N": row.labelPartNumber,
    "Label Text": row.labelText,
    Notes: row.notes
  }));
}
