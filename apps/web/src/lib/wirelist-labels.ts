import type { LibraryComponentDto } from "@/lib/api";
import type { WirelistLocationVerification, WirelistRow } from "@/lib/wirelist-utils";
import {
  applyCableLabelTextEdit,
  extractCableLabelCandidate,
  selectCableLabelForBundle,
  textFitsLabel,
  type CableLabelCandidate
} from "../../../../src/domain/cable-label-selection";
import { parseWireAwg } from "../../../../src/domain/library-compatibility";
import { lookupWireOverallDiameterIn, readWireOverallDiameterIn, resolveWirePart } from "../../../../src/domain/tubing-rules";
import { wirelistLabelPartNumber } from "../../../../src/domain/wirelist-label";

type LabelChecks = {
  part?: WirelistLocationVerification;
  text?: WirelistLocationVerification;
  limit?: string;
};

export function buildWirelistLabels(wires: LibraryComponentDto[], labels: LibraryComponentDto[]) {
  const byNumber = new Map<string, CableLabelCandidate>();
  const byId = new Map<string, CableLabelCandidate>();
  const wraps: LibraryComponentDto[] = [];
  for (const part of labels) {
    const label = extractCableLabelCandidate(part);
    if (!label || !part.isReviewed || part.isArchived || !/^(wrap|wraptor)$/i.test(label.labelStyle)) continue;
    byNumber.set(label.partNumber.trim().toLowerCase(), label);
    byId.set(label.id, label);
    wraps.push(part);
  }

  function lookup(row: WirelistRow) {
    const number = wirelistLabelPartNumber(row.labelPartNumber);
    if (!number) return undefined;
    const label = byId.get(row.labelComponentId ?? "") ?? byNumber.get(number.toLowerCase());
    if (!label) return undefined;

    const resolved = resolveWirePart(row, wires);
    const wire = resolved.issue === null ? resolved.part : undefined;
    const awg = parseWireAwg(row.wireAwg) ?? parseWireAwg(String(wire?.attributes.awg ?? ""));
    // Higher AWG numbers mean thinner wires. The label's own limit always applies.
    const maxLines = Math.min(label.maxLines, awg !== undefined && awg >= 26 ? 1 : 2);
    return {
      label: { ...label, maxLines, maxTotalCharacters: maxLines * label.maxCharactersPerLine },
      diameter: readWireOverallDiameterIn(wire)
    };
  }

  function assist(previous: WirelistRow, edited: WirelistRow): WirelistRow {
    let row = edited;
    // A filled cell, including an explicit no-label marker, belongs to the user.
    if (!row.labelPartNumber.trim()) {
      const { selected } = selectCableLabelForBundle({
        bundleDiameterIn: lookupWireOverallDiameterIn(row, wires),
        labels: wraps,
        text: ""
      });
      if (selected) row = { ...row, labelPartNumber: selected.partNumber, labelComponentId: selected.id };
    }
    if (row.labelText === previous.labelText) return row;
    const label = lookup(row)?.label;
    if (!label) return row;
    return { ...row, labelText: applyCableLabelTextEdit(previous.labelText, row.labelText, [label]) };
  }

  function check(row: WirelistRow, verify: boolean): LabelChecks {
    if (!wirelistLabelPartNumber(row.labelPartNumber)) return {};
    const run = lookup(row);
    if (!run) {
      if (!verify) return {};
      return {
        part: { state: "invalid", message: "Fail — Choose a catalog Wrap or Wraptor label." },
        text: row.labelText.trim() ? { state: "partial", message: "Unchecked — No wrap label limits available." } : undefined
      };
    }
    const { label, diameter } = run;
    const { fitDiameterMinIn: min, fitDiameterMaxIn: max, maxLines, maxCharactersPerLine } = label;
    const limit = maxLines === 1
      ? `1 line, ${maxCharactersPerLine} characters maximum`
      : `2 lines, ${maxCharactersPerLine} characters per line`;
    if (!verify) return { limit };
    const range = `${min}–${max} in`;
    const result: LabelChecks = { limit };
    if (diameter === null) {
      result.part = { state: "partial", message: `Unchecked — Wire diameter unknown. Label fits ${range}.` };
    } else if (diameter < min || diameter > max) {
      result.part = { state: "invalid", message: `Fail — Wire diameter ${diameter} in is outside ${range}.` };
    } else {
      result.part = { state: "valid", message: `Pass — Wire diameter ${diameter} in fits ${range}.` };
    }
    if (row.labelText.trim()) {
      result.text = textFitsLabel(row.labelText, maxLines, maxCharactersPerLine)
        ? { state: "valid", message: `Pass — Text fits ${limit}.` }
        : { state: "invalid", message: `Fail — Text exceeds ${limit}.` };
    }
    return result;
  }

  return { assist, check };
}
