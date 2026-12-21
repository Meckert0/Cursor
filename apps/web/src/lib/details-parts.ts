import { wirelistLabelPartNumber } from "../../../../src/domain/wirelist-label";
import type { LibraryComponentDto } from "./api";
import type { resolveCableLabels } from "./cable-section-materials";
import type { ConnectorModuleEntry } from "./connector-contact-groups";
import type { WirelistRow } from "./wirelist-utils";

const order = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

export function connectorParts(entries: ConnectorModuleEntry[]) {
  const totals = new Map<string, { kind: string; partNumber: string; count: number }>();
  const definitions = entries.map(entry => {
    const parts = [
      { kind: entry.kind === "frame" ? "Frame" : "Module", partNumber: entry.partNumber },
      { kind: "Backshell", partNumber: entry.backshellPartNumber },
      { kind: "Strain relief", partNumber: entry.strainReliefPartNumber },
      ...(entry.simInserts ?? []).map(insert => ({ kind: "SIM insert", partNumber: insert.partNumber }))
    ].filter(part => part.partNumber);
    for (const part of parts) {
      const key = part.partNumber.toLowerCase();
      const current = totals.get(key);
      if (current) current.count++;
      else totals.set(key, { ...part, count: 1 });
    }
    return { entry, parts };
  });
  return {
    definitions,
    totals: [...totals.values()].sort((a, b) => order.compare(a.partNumber, b.partNumber))
  };
}

type LabelGroup = {
  partNumber: string | null;
  style: string | null;
  canvasCount: number;
  markings: { key: string; source: string; text: string }[];
};

export function groupLabelMarkings(
  canvas: ReturnType<typeof resolveCableLabels>,
  rows: WirelistRow[],
  catalog: LibraryComponentDto[]
) {
  const groups = new Map<string, LabelGroup>();
  const add = (partNumber: string | null, style: string | null, marking: LabelGroup["markings"][number]) => {
    const key = partNumber ? `pn:${partNumber.toLowerCase()}` : `unresolved:${style?.toLowerCase() ?? ""}`;
    let group = groups.get(key);
    if (!group) {
      group = { partNumber, style, canvasCount: 0, markings: [] };
      groups.set(key, group);
    }
    group.style ||= style;
    group.markings.push(marking);
    return group;
  };
  for (const label of canvas) {
    const group = add(label.partNumber, label.labelStyle, {
      key: `canvas:${label.id}`, source: label.section, text: label.text
    });
    group.canvasCount++;
  }
  const byId = new Map(catalog.map(part => [part.id, part.partNumber]));
  for (const row of rows) {
    const partNumber = wirelistLabelPartNumber(row.labelPartNumber);
    if (!partNumber) continue;
    const resolved = row.labelComponentId ? byId.get(row.labelComponentId) : undefined;
    add(resolved ?? partNumber, null, { key: `run:${row.id}`, source: `Run ${row.runNumber}`, text: row.labelText });
  }
  return [...groups.values()].sort((a, b) => {
    if (!a.partNumber || !b.partNumber) {
      return Number(!a.partNumber) - Number(!b.partNumber) || order.compare(a.style ?? "", b.style ?? "");
    }
    return order.compare(a.partNumber, b.partNumber);
  });
}
