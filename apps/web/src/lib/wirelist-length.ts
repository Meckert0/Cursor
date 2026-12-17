import { parsePatchcordPartNumber } from "../../../../src/domain/tubing-rules";
import type { LibraryComponentDto, RevisionDto } from "./api";
import { cableSectionIdsBetween } from "./bundle-diameter";
import { normalizeCatalogSide } from "./connector-frames";
import { partitionSnapshotPaths } from "./path-roles";
import {
  parseWirelistLength,
  parseWirelistLocation,
  resolveWirelistEndpoint,
  verifyWirelistWire,
  type WirelistLocationVerification,
  type WirelistRow
} from "./wirelist-utils";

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
  const actual = length.trim() ? `Length ${length.trim()} in` : "Length is blank";
  if (estimate.inches === undefined) {
    return { state: "partial", message: `Unchecked — ${actual}. ${estimate.message}` };
  }
  const matches = length.trim() !== "" && Number(length) === estimate.inches;
  return {
    state: matches ? "valid" : "invalid",
    message: `${matches ? "Pass" : "Fail"} — ${actual}. ${estimate.message}`
  };
}

export function verifyWireMeasurements(
  row: Pick<WirelistRow, "wireComponentId" | "wirePartNumber" | "wireAwg" | "wireColor" | "length">,
  wireCatalog: LibraryComponentDto[],
  estimate: LengthEstimate
): {
  part: WirelistLocationVerification;
  awg: WirelistLocationVerification;
  color: WirelistLocationVerification;
  length?: WirelistLocationVerification;
} {
  const patchcord = parsePatchcordPartNumber(row.wirePartNumber);
  const { diameter, awg, color } = verifyWirelistWire(row, wireCatalog);
  if (!patchcord) return { part: diameter, awg, color, length: verifyWireLength(row.length, estimate) };

  // A patchcord carries its own length. Check both values independently so a
  // missing diameter never hides a length result, or vice versa.
  const length = verifyWireLength(String(patchcord.lengthIn), estimate);
  return {
    awg,
    color,
    part: {
      state: diameter.state === "invalid" ? "invalid" : length.state,
      message: `${diameter.message}\n${length.message}`
    },
    length: parseWirelistLength(row.length) !== undefined
      ? { state: "invalid", message: "Fail — Duplicate info. The patchcord part number already includes the length." }
      : undefined
  };
}
