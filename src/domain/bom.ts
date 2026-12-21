import type { LibraryCategory, PartAlias, PartWithAttributes } from "./library.js";
import { isContactPart, isSleeveTubeBraidPart, isWirePart } from "./library.js";
import { selectCableLabelForBundle } from "./cable-label-selection.js";
import { isFrameHousingConnector, isSlotPopulated, slotModuleName } from "./connector-frames.js";
import { isCableSectionPath, isWireRunPath, pinMappedPathIds } from "./path-roles.js";
import {
  calculateHarnessShrinkTubing,
  computeCableSectionBundleDiameters,
  FLYING_LEAD_CODE,
  lookupWireOverallDiameterIn,
  parsePatchcordCodes,
  selectSleeveTubeBraidForBundleDiameter
} from "./tubing-rules.js";
import type { DesignSnapshot, Revision } from "./types.js";
import { wirelistLabelPartNumber } from "./wirelist-label.js";

export type BomResolution = "resolved" | "not_found" | "inactive" | "unreviewed";
export type BomUnit = "ea" | "in";
export type BomCategory = LibraryCategory | "connector" | "sleeving" | "unknown";

export interface BomLine {
  category: BomCategory;
  partNumber: string;
  description: string;
  family?: string;
  quantity: number;
  unit: BomUnit;
  resolution: BomResolution;
  libraryComponentId?: string;
  designRefs: string[];
  notes?: string;
  awg?: string;
  color?: string;
}

export interface BomResult {
  revisionId: string;
  libraryVersion: string;
  lines: BomLine[];
  summary: {
    totalLines: number;
    resolved: number;
    unresolved: number;
  };
}

export interface LibraryLookup {
  byId(id: string): PartWithAttributes | undefined;
  byPartNumber(partNumber: string, category?: LibraryCategory | LibraryCategory[]): PartWithAttributes | undefined;
  listByCategory?(category: LibraryCategory): PartWithAttributes[];
}

export function createLibraryLookup(
  components: PartWithAttributes[],
  aliases: PartAlias[] = []
): LibraryLookup {
  const byId = new Map(components.map((component) => [component.id, component]));
  const byPartNumber = new Map<string, PartWithAttributes[]>();
  const byCategory = new Map<LibraryCategory, PartWithAttributes[]>();
  const byAliasCode = new Map<string, PartWithAttributes[]>();
  for (const component of components) {
    const key = normalizePartNumber(component.partNumber);
    if (key) {
      const existing = byPartNumber.get(key) ?? [];
      existing.push(component);
      byPartNumber.set(key, existing);
    }
    const categoryItems = byCategory.get(component.category) ?? [];
    categoryItems.push(component);
    byCategory.set(component.category, categoryItems);
  }
  for (const alias of aliases) {
    const part = byId.get(alias.partId);
    if (!part) {
      continue;
    }
    const key = normalizePartNumber(alias.code);
    if (!key) {
      continue;
    }
    const existing = byAliasCode.get(key) ?? [];
    existing.push(part);
    byAliasCode.set(key, existing);
  }

  function pickMatch(
    matches: PartWithAttributes[],
    category?: LibraryCategory | LibraryCategory[]
  ): PartWithAttributes | undefined {
    if (!category) {
      return matches[0];
    }
    const categories = Array.isArray(category) ? category : [category];
    return matches.find((component) => categories.includes(component.category));
  }

  return {
    byId(id: string) {
      return byId.get(id);
    },
    byPartNumber(partNumber: string, category?: LibraryCategory | LibraryCategory[]) {
      const key = normalizePartNumber(partNumber);
      if (!key) {
        return undefined;
      }
      const byPn = pickMatch(byPartNumber.get(key) ?? [], category);
      if (byPn) {
        return byPn;
      }
      return pickMatch(byAliasCode.get(key) ?? [], category);
    },
    listByCategory(category: LibraryCategory) {
      return byCategory.get(category) ?? [];
    }
  };
}

/** A custom 7- assembly includes the wire and any factory-terminated ends. */
export function resolvePatchcordAssembly(lookup: LibraryLookup, partNumber?: string) {
  const codes = parsePatchcordCodes(partNumber);
  if (!codes || !lookup.listByCategory) return undefined;
  const wires = lookup.listByCategory("wire").filter(isWirePart)
    .filter(w => w.attributes.patchcordCode === codes.wireCode);
  if (wires.length !== 1) return undefined;
  const contacts = lookup.listByCategory("contact").filter(isContactPart);
  const includedContacts = [];
  for (const code of [codes.fromCode, codes.toCode]) {
    if (code === FLYING_LEAD_CODE) continue;
    const matches = contacts.filter(c => c.attributes.contactCode === code);
    if (matches.length !== 1) return undefined;
    includedContacts.push(matches[0]);
  }
  return { wire: wires[0], includedContacts, lengthIn: codes.lengthIn };
}

function normalizePartNumber(value: string | undefined): string {
  return (value ?? "").trim().toLowerCase();
}

function resolutionFor(component: PartWithAttributes | undefined): BomResolution {
  if (!component) {
    return "not_found";
  }
  if (!component.isActive) {
    return "inactive";
  }
  if (!component.isReviewed) {
    return "unreviewed";
  }
  return "resolved";
}

type AggregateKey = string;

interface AggregateLine {
  category: BomCategory;
  partNumber: string;
  description: string;
  family?: string;
  quantity: number;
  unit: BomUnit;
  resolution: BomResolution;
  libraryComponentId?: string;
  designRefs: Set<string>;
  notes?: string;
  awg?: string;
  color?: string;
}

function aggregateKey(category: BomCategory, partNumber: string, unit: BomUnit, resolution: BomResolution): AggregateKey {
  return `${category}|${normalizePartNumber(partNumber)}|${unit}|${resolution}`;
}

function upsertAggregate(
  aggregates: Map<AggregateKey, AggregateLine>,
  input: {
    category: BomCategory;
    partNumber: string;
    description: string;
    family?: string;
    quantity: number;
    unit: BomUnit;
    resolution: BomResolution;
    libraryComponentId?: string;
    designRef: string;
    notes?: string;
    awg?: string;
    color?: string;
  }
) {
  const key = aggregateKey(input.category, input.partNumber, input.unit, input.resolution);
  const existing = aggregates.get(key);
  if (!existing) {
    aggregates.set(key, {
      category: input.category,
      partNumber: input.partNumber,
      description: input.description,
      family: input.family,
      quantity: input.quantity,
      unit: input.unit,
      resolution: input.resolution,
      libraryComponentId: input.libraryComponentId,
      designRefs: new Set([input.designRef]),
      notes: input.notes,
      awg: input.awg,
      color: input.color
    });
    return;
  }
  existing.quantity += input.quantity;
  existing.designRefs.add(input.designRef);
  if (!existing.description && input.description) {
    existing.description = input.description;
  }
  if (!existing.family && input.family) {
    existing.family = input.family;
  }
  if (!existing.libraryComponentId && input.libraryComponentId) {
    existing.libraryComponentId = input.libraryComponentId;
  }
  if (!existing.notes && input.notes) {
    existing.notes = input.notes;
  }
  if (!existing.awg && input.awg) {
    existing.awg = input.awg;
  }
  if (!existing.color && input.color) {
    existing.color = input.color;
  }
}

function resolveComponent(
  lookup: LibraryLookup,
  input: {
    libraryComponentId?: string;
    partNumber?: string;
    categories?: LibraryCategory | LibraryCategory[];
  }
): PartWithAttributes | undefined {
  if (input.libraryComponentId) {
    const byId = lookup.byId(input.libraryComponentId);
    if (byId) {
      return byId;
    }
  }
  if (input.partNumber) {
    return lookup.byPartNumber(input.partNumber, input.categories);
  }
  return undefined;
}

const SLEEVING_LABELS: Record<string, string> = {
  expandable_sleeving: "Expandable sleeving",
  wire_braid_under_expandable_sleeving: "Wire braid under expandable sleeving"
};

function formatWireAwgColorNote(awg?: string, color?: string): string | undefined {
  const parts: string[] = [];
  if (awg?.trim()) {
    parts.push(`${awg.trim()} AWG`);
  }
  if (color?.trim()) {
    parts.push(color.trim());
  }
  return parts.length > 0 ? parts.join(", ") : undefined;
}

function emitAccessoryLine(
  aggregates: Map<AggregateKey, AggregateLine>,
  input: {
    connectorReference: string;
    category: LibraryCategory;
    partNumber?: string;
    libraryComponentId?: string;
    lookup: LibraryLookup;
    missingLabel: string;
  }
) {
  const partNumber = input.partNumber?.trim();
  if (!partNumber && !input.libraryComponentId) {
    return;
  }
  const component = resolveComponent(input.lookup, {
    libraryComponentId: input.libraryComponentId,
    partNumber,
    categories: input.category
  });
  const resolvedPartNumber = component?.partNumber ?? partNumber ?? input.libraryComponentId ?? "UNKNOWN";
  upsertAggregate(aggregates, {
    category: component?.category ?? input.category,
    partNumber: resolvedPartNumber,
    description: component?.description ?? `${input.missingLabel} ${resolvedPartNumber}`,
    family: component?.family,
    quantity: 1,
    unit: "ea",
    resolution: resolutionFor(component),
    libraryComponentId: component?.id ?? input.libraryComponentId,
    designRef: input.connectorReference
  });
}

function resolveSleevingComponent(
  lookup: LibraryLookup,
  sleeving: NonNullable<DesignSnapshot["paths"][number]["sleeving"]>
): PartWithAttributes | undefined {
  const styleNeedle = sleeving.toLowerCase();
  return (lookup.listByCategory?.("sleeve-tube-braid") ?? []).find((component) => {
    if (!isSleeveTubeBraidPart(component)) {
      return false;
    }
    // Sleeve style lives on parts.family after migration 028 (no sleeve_style column).
    const style = component.family?.trim().toLowerCase();
    if (!style) {
      return false;
    }
    return style === styleNeedle || style.includes(styleNeedle) || styleNeedle.includes(style);
  });
}

function emitConnectorPartLine(
  aggregates: Map<AggregateKey, AggregateLine>,
  input: {
    designRef: string;
    partNumber?: string;
    libraryComponentId?: string;
    categories: LibraryCategory | LibraryCategory[];
    missingLabel: string;
    lookup: LibraryLookup;
  }
) {
  const partNumber = input.partNumber?.trim();
  if (!partNumber && !input.libraryComponentId) {
    upsertAggregate(aggregates, {
      category: "connector",
      partNumber: `(unspecified:${input.designRef})`,
      description: `${input.missingLabel} ${input.designRef} has no part number`,
      quantity: 1,
      unit: "ea",
      resolution: "not_found",
      designRef: input.designRef,
      notes: `Missing ${input.missingLabel.toLowerCase()} part number`
    });
    return;
  }
  const component = resolveComponent(input.lookup, {
    libraryComponentId: input.libraryComponentId,
    partNumber,
    categories: input.categories
  });
  const resolvedPartNumber = component?.partNumber ?? partNumber ?? input.libraryComponentId ?? "UNKNOWN";
  upsertAggregate(aggregates, {
    category: component?.category ?? "connector",
    partNumber: resolvedPartNumber,
    description: component?.description ?? `${input.missingLabel} ${input.designRef}`,
    family: component?.family,
    quantity: 1,
    unit: "ea",
    resolution: resolutionFor(component),
    libraryComponentId: component?.id ?? input.libraryComponentId,
    designRef: input.designRef
  });
}

const DEFAULT_EMPTY_BUNDLE_DIAMETER_IN = 0.001;
const BUNDLE_DIAMETER_PACKING_FACTOR = 1.155;

function parseLocationRef(raw: string | undefined): string {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) {
    return "";
  }
  const dashIndex = trimmed.indexOf("-");
  return (dashIndex > 0 ? trimmed.slice(0, dashIndex) : trimmed).trim();
}

function resolveSnapshotNodeId(
  snapshot: DesignSnapshot,
  directId: string | undefined,
  location: string | undefined,
  knownNodeIds: Set<string>
): string {
  const direct = (directId ?? "").trim();
  if (direct && knownNodeIds.has(direct)) {
    return direct;
  }
  const ref = parseLocationRef(location) || direct;
  if (!ref) {
    return "";
  }
  const lower = ref.toLowerCase();
  for (const connector of snapshot.connectors) {
    if (connector.id === ref || connector.reference.trim().toLowerCase() === lower) {
      return connector.id;
    }
    for (const slot of connector.slots ?? []) {
      if (slot.reference.trim().toLowerCase() === lower) {
        return connector.id;
      }
    }
  }
  for (const junction of snapshot.junctions ?? []) {
    if (junction.id === ref || junction.id.trim().toLowerCase() === lower) {
      return junction.id;
    }
  }
  return "";
}

function shortestCablePathIds(
  cablePaths: DesignSnapshot["paths"],
  nodeIds: Set<string>,
  fromNodeId: string,
  toNodeId: string
): string[] | null {
  if (!fromNodeId || !toNodeId || !nodeIds.has(fromNodeId) || !nodeIds.has(toNodeId)) {
    return null;
  }
  if (fromNodeId === toNodeId) {
    return [];
  }
  const adjacency = new Map<string, Array<{ pathId: string; nodeId: string; weight: number }>>();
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
      const prevDistance = distances.get(edge.nodeId) ?? Number.POSITIVE_INFINITY;
      const prevHops = hops.get(edge.nodeId) ?? Number.POSITIVE_INFINITY;
      const prevEdge = previous.get(edge.nodeId);
      const better =
        nextDistance < prevDistance ||
        (nextDistance === prevDistance && nextHops < prevHops) ||
        (nextDistance === prevDistance && nextHops === prevHops && (prevEdge === undefined || edge.pathId < prevEdge.pathId));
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
  const result: string[] = [];
  let cursor = toNodeId;
  let steps = 0;
  while (cursor !== fromNodeId) {
    const step = previous.get(cursor);
    if (!step || steps > nodeIds.size + 1) {
      return null;
    }
    result.push(step.pathId);
    cursor = step.nodeId;
    steps += 1;
  }
  result.reverse();
  return result;
}

function computeSectionBundleDiameters(snapshot: DesignSnapshot, lookup: LibraryLookup): Map<string, number | null> {
  const mappedPathIds = pinMappedPathIds(snapshot.pinMappings);
  const cablePaths = snapshot.paths.filter((path) => isCableSectionPath(path, mappedPathIds));
  const wireRuns = snapshot.paths.filter((path) => isWireRunPath(path, mappedPathIds));
  const knownNodeIds = new Set<string>([
    ...snapshot.connectors.map((connector) => connector.id),
    ...(snapshot.junctions ?? []).map((junction) => junction.id)
  ]);
  const wires = lookup.listByCategory?.("wire") ?? [];
  const diametersBySection = new Map<string, Array<number | null>>(cablePaths.map((path) => [path.id, []]));

  for (const wire of wireRuns) {
    const fromNodeId = resolveSnapshotNodeId(snapshot, wire.fromConnectorId, wire.fromLocation, knownNodeIds);
    const toNodeId = resolveSnapshotNodeId(snapshot, wire.toConnectorId, wire.toLocation, knownNodeIds);
    const sectionIds = shortestCablePathIds(cablePaths, knownNodeIds, fromNodeId, toNodeId);
    if (!sectionIds) {
      continue;
    }
    const diameter = lookupWireOverallDiameterIn(wire, wires, (run) =>
      resolveComponent(lookup, {
        libraryComponentId: run.wireComponentId,
        partNumber: run.wirePartNumber,
        categories: "wire"
      })
    );
    for (const sectionId of sectionIds) {
      diametersBySection.get(sectionId)?.push(diameter);
    }
  }

  const result = new Map<string, number | null>();
  for (const [sectionId, diameters] of diametersBySection) {
    if (diameters.length === 0) {
      result.set(sectionId, DEFAULT_EMPTY_BUNDLE_DIAMETER_IN);
      continue;
    }
    let sumSq = 0;
    let valid = true;
    for (const value of diameters) {
      if (value === null) {
        valid = false;
        break;
      }
      sumSq += value * value;
    }
    result.set(sectionId, valid ? BUNDLE_DIAMETER_PACKING_FACTOR * Math.sqrt(sumSq) : null);
  }
  return result;
}

export function buildBom(revision: Revision, lookup: LibraryLookup): BomResult {
  const aggregates = new Map<AggregateKey, AggregateLine>();
  const snapshot: DesignSnapshot = revision.snapshot;
  const emitSimInserts = (module: { simInserts?: import("./types.js").SimInsertAssignment[] }, reference: string) => {
    for (const insert of module.simInserts ?? []) {
      emitConnectorPartLine(aggregates, {
        designRef: `${reference} / SIM ${insert.slotId}`,
        partNumber: insert.partNumber,
        libraryComponentId: insert.libraryComponentId,
        categories: "module",
        missingLabel: "SIM insert",
        lookup
      });
    }
  };

  for (const connector of snapshot.connectors) {
    if (isFrameHousingConnector(connector)) {
      emitConnectorPartLine(aggregates, {
        designRef: connector.reference,
        partNumber: connector.partNumber,
        libraryComponentId: connector.libraryComponentId,
        categories: "frame",
        missingLabel: "Frame",
        lookup
      });
      emitAccessoryLine(aggregates, {
        connectorReference: connector.reference,
        category: "strain-relief",
        partNumber: connector.strainReliefPartNumber,
        libraryComponentId: connector.strainReliefLibraryComponentId,
        lookup,
        missingLabel: "Strain relief"
      });
      for (const slot of connector.slots ?? []) {
        if (!isSlotPopulated(slot)) {
          continue;
        }
        const moduleReference = slotModuleName(connector, slot);
        emitSimInserts(slot, moduleReference);
        emitConnectorPartLine(aggregates, {
          designRef: moduleReference,
          partNumber: slot.partNumber,
          libraryComponentId: slot.libraryComponentId,
          categories: ["module", "contact"],
          missingLabel: "Module",
          lookup
        });
        emitAccessoryLine(aggregates, {
          connectorReference: moduleReference,
          category: "backshell",
          partNumber: slot.backshellPartNumber,
          libraryComponentId: slot.backshellLibraryComponentId,
          lookup,
          missingLabel: "Backshell"
        });
        emitAccessoryLine(aggregates, {
          connectorReference: moduleReference,
          category: "strain-relief",
          partNumber: slot.strainReliefPartNumber,
          libraryComponentId: slot.strainReliefLibraryComponentId,
          lookup,
          missingLabel: "Strain relief"
        });
      }
      continue;
    }

    emitSimInserts(connector, connector.reference);
    emitConnectorPartLine(aggregates, {
      designRef: connector.reference,
      partNumber: connector.partNumber,
      libraryComponentId: connector.libraryComponentId,
      categories: ["module", "contact"],
      missingLabel: "Connector",
      lookup
    });
    emitAccessoryLine(aggregates, {
      connectorReference: connector.reference,
      category: "backshell",
      partNumber: connector.backshellPartNumber,
      libraryComponentId: connector.backshellLibraryComponentId,
      lookup,
      missingLabel: "Backshell"
    });
    emitAccessoryLine(aggregates, {
      connectorReference: connector.reference,
      category: "strain-relief",
      partNumber: connector.strainReliefPartNumber,
      libraryComponentId: connector.strainReliefLibraryComponentId,
      lookup,
      missingLabel: "Strain relief"
    });
  }

  for (const path of snapshot.paths) {
    if (!isWireRunPath(path, pinMappedPathIds(snapshot.pinMappings))) {
      continue;
    }
    const wirePartNumber = path.wirePartNumber?.trim();
    if (wirePartNumber || path.wireComponentId) {
      const assembly = resolvePatchcordAssembly(lookup, wirePartNumber);
      const component = assembly?.wire ?? resolveComponent(lookup, {
        libraryComponentId: path.wireComponentId,
        partNumber: wirePartNumber,
        categories: "wire"
      });
      const resolvedPartNumber = assembly ? wirePartNumber! : component?.partNumber ?? wirePartNumber ?? path.wireComponentId ?? "UNKNOWN";
      const hasLength = !assembly && typeof path.length === "number" && Number.isFinite(path.length);
      const quantity = hasLength ? path.length! : 1;
      const unit: BomUnit = hasLength ? "in" : "ea";
      const awg =
        path.wireAwg?.trim() ||
        (component && isWirePart(component) ? component.attributes.awg?.trim() : undefined) ||
        undefined;
      const color =
        path.wireColor?.trim() ||
        (component && isWirePart(component) ? component.attributes.color.trim() : undefined) ||
        undefined;
      const awgColorNote = formatWireAwgColorNote(awg, color);
      const lengthNote = assembly ? `${assembly.lengthIn} in` : hasLength ? undefined : "Path length missing; counted as 1 ea";
      const notes = [awgColorNote, lengthNote].filter(Boolean).join("; ") || undefined;
      upsertAggregate(aggregates, {
        category: "wire",
        partNumber: resolvedPartNumber,
        description: assembly ? `Patchcord, ${assembly.wire.description}` : component?.description ?? `Wire ${resolvedPartNumber}`,
        family: component?.family,
        quantity,
        unit,
        resolution: assembly
          ? [assembly.wire, ...assembly.includedContacts].map(resolutionFor).find(value => value !== "resolved") ?? "resolved"
          : resolutionFor(component),
        libraryComponentId: assembly ? undefined : component?.id ?? path.wireComponentId,
        designRef: `run:${path.runNumber ?? path.id}`,
        notes,
        awg,
        color
      });
    }

    const labelPartNumber = wirelistLabelPartNumber(path.labelPartNumber);
    if (labelPartNumber) {
      const component = resolveComponent(lookup, {
        libraryComponentId: path.labelComponentId,
        partNumber: labelPartNumber,
        categories: "label"
      });
      upsertAggregate(aggregates, {
        category: "label",
        partNumber: component?.partNumber ?? labelPartNumber,
        description: component?.description ?? `Label ${labelPartNumber}`,
        family: component?.family,
        quantity: 1,
        unit: "ea",
        resolution: resolutionFor(component),
        libraryComponentId: component?.id,
        designRef: `run:${path.runNumber ?? path.id}`
      });
    }

    for (const contactValue of [path.fromContact, path.toContact]) {
      const contactPartNumber = contactValue?.trim();
      if (!contactPartNumber || /^\([^()]+\)$/.test(contactPartNumber)) {
        continue;
      }
      const component = resolveComponent(lookup, {
        partNumber: contactPartNumber,
        categories: "contact"
      });
      upsertAggregate(aggregates, {
        category: "contact",
        partNumber: component?.partNumber ?? contactPartNumber,
        description: component?.description ?? `Contact ${contactPartNumber}`,
        family: component?.family,
        quantity: 1,
        unit: "ea",
        resolution: resolutionFor(component),
        libraryComponentId: component?.id,
        designRef: `run:${path.runNumber ?? path.id}`
      });
    }

    if (path.sleeving && path.sleeving !== "none") {
      const hasLength = typeof path.length === "number" && Number.isFinite(path.length);
      const quantity = hasLength ? path.length! : 1;
      const unit: BomUnit = hasLength ? "in" : "ea";
      const component = resolveSleevingComponent(lookup, path.sleeving);
      if (component) {
        upsertAggregate(aggregates, {
          category: "sleeve-tube-braid",
          partNumber: component.partNumber,
          description: component.description,
          family: component.family,
          quantity,
          unit,
          resolution: resolutionFor(component),
          libraryComponentId: component.id,
          designRef: `run:${path.runNumber ?? path.id}`,
          notes: hasLength ? undefined : "Path length missing; counted as 1 ea"
        });
      } else {
        upsertAggregate(aggregates, {
          category: "sleeving",
          partNumber: path.sleeving,
          description: SLEEVING_LABELS[path.sleeving] ?? path.sleeving,
          quantity,
          unit,
          resolution: "not_found",
          designRef: `run:${path.runNumber ?? path.id}`,
          notes: hasLength
            ? "No sleeve-tube-braid library part mapped for this sleeving type"
            : "Path length missing; counted as 1 ea. No sleeve-tube-braid library part mapped for this sleeving type"
        });
      }
    }
  }

  const sectionNameByPathId = new Map(
    snapshot.paths.map((path) => [path.id, path.wireName?.trim() || path.id])
  );
  const snappedCableLabels = (snapshot.cableLabels ?? []).filter(
    (cableLabel) => Boolean(cableLabel.pathId && sectionNameByPathId.has(cableLabel.pathId))
  );
  if (snappedCableLabels.length > 0) {
    const bundleDiameters = computeSectionBundleDiameters(snapshot, lookup);
    const activeLabelCatalog = (lookup.listByCategory?.("label") ?? [])
      .filter((part) => part.isActive)
      .map((part) => ({
        id: part.id,
        category: part.category,
        family: part.family,
        partNumber: part.partNumber,
        description: part.description,
        isActive: part.isActive,
        attributes: part.attributes as unknown as Record<string, unknown>
      }));
    for (const cableLabel of snappedCableLabels) {
      const pathId = cableLabel.pathId!;
      const sectionRef = sectionNameByPathId.get(pathId) ?? pathId;
      const bundleDiameterIn = bundleDiameters.get(pathId) ?? DEFAULT_EMPTY_BUNDLE_DIAMETER_IN;
      const dynamicSelection =
        activeLabelCatalog.length > 0
          ? selectCableLabelForBundle({
              bundleDiameterIn,
              text: cableLabel.text,
              labelStyle: cableLabel.labelStyle,
              labels: activeLabelCatalog
            })
          : null;
      const resolvedComponentId = dynamicSelection?.selected?.id ?? cableLabel.labelComponentId?.trim();
      const labelPartNumber =
        dynamicSelection?.selected?.partNumber ??
        cableLabel.labelPartNumber?.trim() ??
        resolvedComponentId;

      if (!labelPartNumber) {
        upsertAggregate(aggregates, {
          category: "label",
          partNumber: `(unresolved-label:${sectionRef})`,
          description: `Cable label on ${sectionRef} has no matching size`,
          quantity: 1,
          unit: "ea",
          resolution: "not_found",
          designRef: `section:${sectionRef}`,
          notes: cableLabel.labelStyle
            ? `No matching ${cableLabel.labelStyle} label for section bundle diameter`
            : "No matching label for section bundle diameter"
        });
        continue;
      }

      const component = resolveComponent(lookup, {
        libraryComponentId: resolvedComponentId,
        partNumber: labelPartNumber,
        categories: "label"
      });
      upsertAggregate(aggregates, {
        category: "label",
        partNumber: component?.partNumber ?? labelPartNumber,
        description: component?.description ?? `Label ${labelPartNumber}`,
        family: component?.family,
        quantity: 1,
        unit: "ea",
        resolution: resolutionFor(component),
        libraryComponentId: component?.id ?? resolvedComponentId,
        designRef: `section:${sectionRef}`
      });
    }
  }

  const mappedPathIds = pinMappedPathIds(snapshot.pinMappings);
  const cablePaths = snapshot.paths.filter((path) => isCableSectionPath(path, mappedPathIds));
  if (cablePaths.some((path) => path.sleeving && path.sleeving !== "none")) {
    const wires = lookup.listByCategory?.("wire") ?? [];
    const sleeves = lookup.listByCategory?.("sleeve-tube-braid") ?? [];
    const endpointCatalog = [
      ...(lookup.listByCategory?.("frame") ?? []),
      ...(lookup.listByCategory?.("module") ?? []),
      ...(lookup.listByCategory?.("backshell") ?? []),
      ...(lookup.listByCategory?.("strain-relief") ?? [])
    ];
    const bundleDiameters = computeCableSectionBundleDiameters({
      snapshot,
      wireCatalog: wires,
      resolveWire: (wire) =>
        resolveComponent(lookup, {
          libraryComponentId: wire.wireComponentId,
          partNumber: wire.wirePartNumber,
          categories: "wire"
        })
    });
    const cableSections = cablePaths.map((path) => ({
      pathId: path.id,
      wireName: path.wireName?.trim() || path.id,
      fromNodeId: path.fromConnectorId,
      toNodeId: path.toConnectorId,
      sleeving: path.sleeving ?? "none"
    }));
    const tubingPlan = calculateHarnessShrinkTubing({
      connectors: snapshot.connectors,
      junctions: snapshot.junctions,
      cableSections,
      bundleDiameters,
      sleeveCatalog: sleeves,
      endpointCatalog
    });
    const emitCoveringMaterialLine = (entry: {
      family: "expandable_sleeving" | "wire_braid" | "shrink_tubing";
      label: string;
      quantity: number;
      unit: BomUnit;
      bundleDiameterIn: number | null;
      part: { id: string; partNumber: string } | null;
      designRef: string;
      extraNote?: string;
    }) => {
      if (entry.quantity <= 0) {
        return;
      }
      const component = entry.part
        ? resolveComponent(lookup, {
            libraryComponentId: entry.part.id,
            partNumber: entry.part.partNumber,
            categories: "sleeve-tube-braid"
          })
        : undefined;
      if (component) {
        upsertAggregate(aggregates, {
          category: "sleeve-tube-braid",
          partNumber: component.partNumber,
          description: component.description,
          family: component.family,
          quantity: entry.quantity,
          unit: entry.unit,
          resolution: resolutionFor(component),
          libraryComponentId: component.id,
          designRef: entry.designRef,
          notes: entry.extraNote
        });
      } else {
        const reasonNote =
          entry.bundleDiameterIn === null
            ? `Bundle diameter unavailable; unable to select ${entry.label.toLowerCase()} part number`
            : `No ${entry.family} library part matches this bundle diameter`;
        upsertAggregate(aggregates, {
          category: "sleeving",
          partNumber: entry.family,
          description: entry.label,
          family: entry.family,
          quantity: entry.quantity,
          unit: entry.unit,
          resolution: "not_found",
          designRef: entry.designRef,
          notes: [entry.extraNote, reasonNote].filter(Boolean).join(". ")
        });
      }
    };

    for (const path of cablePaths) {
      const sleeving = path.sleeving ?? "none";
      if (sleeving === "none") {
        continue;
      }
      const sectionName = path.wireName?.trim() || path.id;
      const bundleDiameterIn = bundleDiameters.get(path.id) ?? null;
      const hasExplicitLength = typeof path.length === "number" && Number.isFinite(path.length);
      if (hasExplicitLength && path.length! <= 0) {
        continue;
      }
      const quantity = hasExplicitLength ? path.length! : 1;
      const unit: BomUnit = hasExplicitLength ? "in" : "ea";
      const extraNote = hasExplicitLength ? undefined : "Section length missing; counted as 1 ea";
      const layers: Array<{ family: "expandable_sleeving" | "wire_braid"; label: string }> = [
        { family: "expandable_sleeving", label: "Expandable sleeving" }
      ];
      if (sleeving === "wire_braid_under_expandable_sleeving") {
        layers.push({ family: "wire_braid", label: "Wire braid" });
      }
      for (const layer of layers) {
        const selected = selectSleeveTubeBraidForBundleDiameter(layer.family, bundleDiameterIn, sleeves);
        emitCoveringMaterialLine({
          family: layer.family,
          label: layer.label,
          quantity,
          unit,
          bundleDiameterIn,
          part: selected,
          designRef: `section:${sectionName}`,
          extraNote
        });
      }
    }

    for (const sectionTubing of tubingPlan.bySection.values()) {
      emitCoveringMaterialLine({
        family: "shrink_tubing",
        label: "Shrink tubing",
        quantity: sectionTubing.lengthIn,
        unit: "in",
        bundleDiameterIn: sectionTubing.bundleDiameterIn,
        part: sectionTubing.part,
        designRef: `section:${sectionTubing.wireName}`
      });
    }
    for (const junctionTubing of tubingPlan.junctions) {
      emitCoveringMaterialLine({
        family: "shrink_tubing",
        label: "Shrink tubing",
        quantity: junctionTubing.lengthIn,
        unit: "in",
        bundleDiameterIn: junctionTubing.bundleDiameterIn,
        part: junctionTubing.part,
        designRef: `junction:${junctionTubing.label}`
      });
    }
  }

  const lines = Array.from(aggregates.values())
    .map((line) => ({
      category: line.category,
      partNumber: line.partNumber,
      description: line.description,
      family: line.family,
      quantity: Number(line.quantity.toFixed(4)),
      unit: line.unit,
      resolution: line.resolution,
      libraryComponentId: line.libraryComponentId,
      designRefs: Array.from(line.designRefs).sort((left, right) => left.localeCompare(right)),
      notes: line.notes,
      awg: line.awg,
      color: line.color
    }))
    .sort((left, right) => {
      const leftKey = `${left.category}|${left.partNumber}|${left.unit}|${left.resolution}`;
      const rightKey = `${right.category}|${right.partNumber}|${right.unit}|${right.resolution}`;
      return leftKey.localeCompare(rightKey);
    });

  const unresolved = lines.filter((line) => line.resolution !== "resolved").length;
  return {
    revisionId: revision.id,
    libraryVersion: revision.libraryVersion,
    lines,
    summary: {
      totalLines: lines.length,
      resolved: lines.length - unresolved,
      unresolved
    }
  };
}
