import type { LibraryComponentDto, RevisionDto } from "./api";
import { cableSectionIdsBetween } from "./bundle-diameter";
import { normalizeCatalogSide } from "./connector-frames";
import { partitionSnapshotPaths } from "./path-roles";
import { parseWirelistLocation, resolveWirelistEndpoint, type WirelistLocationVerification } from "./wirelist-utils";

type Snapshot = RevisionDto["snapshot"];
type CatalogPart = Pick<LibraryComponentDto, "id" | "partNumber" | "category" | "family" | "side" | "partType">;
type Run = Pick<Snapshot["paths"][number], "id" | "fromLocation" | "toLocation">;
type LengthEstimate = { inches?: number; message: string };

function frameAllowance(part: CatalogPart | undefined): number {
  if (part?.category !== "frame") return 0;
  const side = normalizeCatalogSide(part.side) || normalizeCatalogSide(part.partType);
  if (side !== "ITA") return 0;
  const family = part.family.trim();
  if (/^i1\b/i.test(family)) return 6;
  if (/^i2[ -]?mx\b/i.test(family)) return 10;
  if (/^i2\b/i.test(family)) return 7;
  if (/^icon\b/i.test(family)) return 10;
  if (/^g(?:\b|\d|series\b)/i.test(family)) return 12;
  return 0;
}

// Each slot resolves to its parent canvas node. Only that node's frame can
// contribute an allowance, regardless of the installed module's family or side.
export function buildWireLengthCalculator(
  snapshot: Snapshot,
  catalog: CatalogPart[],
  canvas: Pick<Snapshot, "connectors" | "junctions" | "paths"> = snapshot
) {
  const byId = new Map(catalog.map(part => [part.id, part]));
  const byNumber = new Map(catalog.map(part => [part.partNumber.trim().toLowerCase(), part]));
  const nodes = new Set((canvas.junctions ?? []).map(junction => junction.id));
  const allowances = new Map<string, { inches: number; label: string }>();
  for (const connector of canvas.connectors) {
    nodes.add(connector.id);
    const part = byId.get(connector.libraryComponentId ?? "") ??
      byNumber.get(connector.partNumber?.trim().toLowerCase() ?? "");
    const inches = frameAllowance(part);
    if (inches) {
      allowances.set(connector.id, { inches, label: `${connector.reference} ${part?.family} ITA` });
    }
  }

  const { cablePaths, wireRunPaths } = partitionSnapshotPaths(snapshot.paths, snapshot.pinMappings);
  const sections = canvas === snapshot ? cablePaths : partitionSnapshotPaths(canvas.paths, snapshot.pinMappings).cablePaths;
  const measured = sections.filter(path => Number.isFinite(path.length) && (path.length ?? 0) > 0);
  const lengths = new Map(measured.map(path => [path.id, path.length!]));
  const stored = new Map(wireRunPaths.map(path => [path.id, path]));
  const endpointIds = new Map<string, string>();
  const estimates = new Map<string, LengthEstimate>();

  function endpoint(location: string | undefined, storedLocation?: string, storedId?: string) {
    // Older snapshots can have endpoint IDs without wirelist text.
    if (!location?.trim() && !storedLocation && storedId && nodes.has(storedId)) return storedId;
    if (!location) return "";
    const { connectorRef } = parseWirelistLocation(location);
    const cached = endpointIds.get(connectorRef);
    if (cached !== undefined) return cached;
    const resolved = resolveWirelistEndpoint(location, canvas);
    const id = resolved.kind === "unresolved" ? "" : resolved.nodeId;
    endpointIds.set(connectorRef, id);
    return id;
  }

  return (run: Run): LengthEstimate => {
    const previous = stored.get(run.id);
    const from = endpoint(run.fromLocation, previous?.fromLocation, previous?.fromConnectorId);
    const to = endpoint(run.toLocation, previous?.toLocation, previous?.toConnectorId);
    if (!from || !to) return { message: "Cannot verify length. Both endpoints must be on the canvas." };
    const key = JSON.stringify([from, to]);
    const cached = estimates.get(key);
    if (cached) return cached;
    const route = cableSectionIdsBetween(measured, nodes, from, to);
    if (!route?.length) {
      return { message: "Cannot verify length. No measured cable route connects these endpoints." };
    }
    const clampLength = Number(route.reduce((sum, id) => sum + lengths.get(id)!, 0).toFixed(6));
    const terms = [`${clampLength} in on the canvas`];
    let inches = clampLength;
    for (const id of [from, to]) {
      const allowance = allowances.get(id);
      if (!allowance) continue;
      inches += allowance.inches;
      terms.push(`${allowance.inches} in for ${allowance.label}`);
    }
    inches = Number(inches.toFixed(6));
    const result = { inches, message: `Expected ${inches} in (${terms.join(" + ")}).` };
    estimates.set(key, result);
    return result;
  };
}

export function verifyWireLength(length: string, estimate: LengthEstimate): WirelistLocationVerification {
  if (estimate.inches === undefined) return { state: "partial", message: estimate.message };
  const matches = length.trim() !== "" && Number(length) === estimate.inches;
  return { state: matches ? "valid" : "invalid", message: estimate.message };
}

// Refresh saved lengths for downstream consumers (BOM and exports) without
// overwriting entered values, including numeric lengths from older revisions.
export function refreshCanvasWireLengths(snapshot: Snapshot, catalog: CatalogPart[]): Snapshot {
  const calculate = buildWireLengthCalculator(snapshot, catalog);
  const { wireRunPaths } = partitionSnapshotPaths(snapshot.paths, snapshot.pinMappings);
  const runs = new Set(wireRunPaths);
  return {
    ...snapshot,
    paths: snapshot.paths.map(path => {
      if (!runs.has(path) || (path.length !== undefined && !path.lengthFromCanvas)) return path;
      const length = calculate(path).inches;
      if (length === path.length) return path;
      return { ...path, length, lengthFromCanvas: true };
    })
  };
}
