import { compatibilityStatus, type CompatibilityRule } from "../../../../src/domain/compatibility-rules";
import type { WireAttributes } from "../../../../src/domain/library";
import { contactWireFit, parseWireAwg, wireConstruction, type LibraryCompatibility } from "../../../../src/domain/library-compatibility";
import { FLYING_LEAD_CODE, parsePatchcordCodes } from "../../../../src/domain/tubing-rules";
import type { WireAssistField } from "../../../../src/domain/types";
import type { LibraryComponentDto as Part, RevisionDto } from "./api";
import {
  normalizeWireGauge, verifyWirelistContact, verifyWirelistLocation,
  type WirelistContactCompatRow, type WirelistContactRelationshipRow, type WirelistRow
} from "./wirelist-utils";

export type GaugePreference = "largest" | "smallest";

type AssistInputs = {
  connectors: RevisionDto["snapshot"]["connectors"];
  positions: Map<string, Set<string>>;
  contacts: Part[];
  wires: Part[];
  moduleContactCompat: WirelistContactCompatRow[];
  contactRelationships: WirelistContactRelationshipRow[];
  wireRelationships: CompatibilityRule[];
  calculateLength: (row: WirelistRow) => { inches?: number; message: string };
  preference: GaugePreference;
};

const constructionOrder = ["single", "T/P", "ST/P", "coax", "twinax", "other"];
const preferredColors: Partial<Record<ReturnType<typeof wireConstruction>, string>> = { single: "White", "T/P": "White/Black", "ST/P": "White/White-Blue" };
const compare = new Intl.Collator("en", { numeric: true, sensitivity: "base" }).compare;
const available = (part: Part) => part.isActive && part.isReviewed && !part.isArchived;
const key = (value: string) => value.trim().toUpperCase();
const colorKey = (color: string) => key(color).replace(/\s/g, "");

function wireOption(part: Part) {
  const attrs = part.attributes as unknown as WireAttributes;
  const kind = wireConstruction(attrs);
  const color = attrs.color?.trim() ?? "";
  const preferred = preferredColors[kind];
  return {
    part, attrs, color, kind,
    gauge: attrs.awg?.trim() || attrs.cableDesignation?.trim() || "",
    awg: parseWireAwg(attrs.awg),
    preferred: preferred && colorKey(color) === colorKey(preferred)
  };
}

function fits(contact: Part, wire: ReturnType<typeof wireOption>, rules: CompatibilityRule[]) {
  const status = compatibilityStatus({
    rules, parentPartId: contact.id, relationshipType: "WIRE_ALLOWED",
    targetPartId: wire.part.id, targetPartNumber: wire.part.partNumber
  });
  if (status === "forbidden" || status === "review") return false;
  const profile: LibraryCompatibility = contact.attributes;
  const hasGauge = profile.acceptedGauges?.length || profile.acceptedAwgMin != null || profile.acceptedAwgMax != null;
  // No restrictions on an incomplete catalog record is not evidence of fit.
  if (!hasGauge && status !== "allowed") return false;
  return contactWireFit(profile, wire.attrs, wire.part.family) === "fits";
}

function uniqueCode(parts: Part[], field: "contactCode" | "patchcordCode", code: unknown): code is string {
  if (field === "contactCode" && code === FLYING_LEAD_CODE) return false;
  return typeof code === "string" && /^\d{3}$/.test(code) &&
    parts.filter(part => part.attributes[field] === code).length === 1;
}

/** Cache position-specific lists, then test each actual wire against BOTH ends. */
export function buildWireAssist(input: AssistInputs) {
  const contacts = input.contacts.filter(available).sort((a, b) => compare(a.partNumber, b.partNumber));
  const options = input.wires.filter(available).map(wireOption).filter(w => w.gauge && w.color)
    .sort((a, b) => {
      const byType = constructionOrder.indexOf(a.kind) - constructionOrder.indexOf(b.kind);
      if (byType) return byType;
      if (a.awg !== undefined && b.awg !== undefined && a.awg !== b.awg) {
        return input.preference === "largest" ? a.awg - b.awg : b.awg - a.awg;
      }
      return Number(!!b.preferred) - Number(!!a.preferred) ||
        compare(a.color, b.color) || compare(a.part.partNumber, b.part.partNumber);
    });
  const contactsByPosition = new Map<string, Part[]>();
  function choices(location: string, manual: string, code?: string) {
    // A flying lead may be left bare or fitted with a separately purchased contact.
    if (code === FLYING_LEAD_CODE) {
      if (!manual.trim()) return undefined;
      code = undefined;
    }
    const ref = key(location);
    let allowed = contactsByPosition.get(ref);
    if (!allowed) {
      allowed = contacts.filter(contact => verifyWirelistContact(
        contact.partNumber, location, input.connectors, [contact],
        input.moduleContactCompat, input.contactRelationships
      ).state === "valid");
      contactsByPosition.set(ref, allowed);
    }
    const number = key(manual).replace(/^\(([^()]+)\)$/, "$1").trim();
    return allowed.filter(c => (!number || key(c.partNumber) === number) && (!code || c.attributes.contactCode === code));
  }

  return (source: WirelistRow, editing?: keyof WirelistRow): WirelistRow => {
    const row = { ...source, assistHint: undefined, assistedFields: [] as WireAssistField[] };
    // A user edit removes ownership before this function runs. Never infer ownership
    // from whether a typed value happens to match the previous recommendation.
    for (const field of source.assistedFields ?? []) {
      row[field] = "";
      if (field === "wirePartNumber") row.wireComponentId = "";
    }
    function fill(field: WireAssistField, value: string) {
      if (row[field].trim() || field === editing) return;
      row[field] = value;
      row.assistedFields.push(field);
    }
    const incomplete = (reason: string) => ({ ...row, assistHint: reason });
    if ([row.fromLocation, row.toLocation].some(location => verifyWirelistLocation(location, input.positions).state !== "valid")) {
      return incomplete("Enter valid From and To positions to use User Assist.");
    }

    const manualPart = key(row.wirePartNumber);
    const patch = parsePatchcordCodes(manualPart);
    const { inches, message } = input.calculateLength(row);
    const setLength = (isPatch: boolean) => {
      if (isPatch) fill("length", "-");
      else if (inches !== undefined) fill("length", String(inches));
    };
    const from = choices(row.fromLocation, row.fromContact, patch?.fromCode);
    const to = choices(row.toLocation, row.toContact, patch?.toCode);
    const manualGauge = normalizeWireGauge(row.wireAwg);
    for (const wire of options) {
      const wireCode = wire.attrs.patchcordCode;
      if (patch ? wireCode !== patch.wireCode || !uniqueCode(input.wires, "patchcordCode", wireCode)
                : manualPart && manualPart !== key(wire.part.partNumber)) continue;
      if (manualGauge && manualGauge !== normalizeWireGauge(wire.gauge)) continue;
      if (row.wireColor.trim() && colorKey(row.wireColor) !== colorKey(wire.color)) continue;

      const first = from?.find(c => fits(c, wire, input.wireRelationships));
      if (from && !first) continue;
      const last = to?.find(c => fits(c, wire, input.wireRelationships));
      if (to && !last) continue;

      const fromCode = first?.attributes.contactCode;
      const toCode = last?.attributes.contactCode;
      const canBuild = !manualPart && editing !== "wirePartNumber" &&
        (row.length.trim() === "-" || (!row.length.trim() && editing !== "length")) &&
        inches !== undefined && Number.isInteger(inches) && inches > 0 && inches <= 999 &&
        uniqueCode(input.contacts, "contactCode", fromCode) && uniqueCode(input.contacts, "contactCode", toCode) &&
        uniqueCode(input.wires, "patchcordCode", wireCode);
      const isPatch = !!patch || canBuild;
      fill("wireAwg", wire.gauge);
      fill("wireColor", wire.color);
      if (first) fill("fromContact", isPatch ? `(${first.partNumber})` : first.partNumber);
      if (last) fill("toContact", isPatch ? `(${last.partNumber})` : last.partNumber);
      fill("wirePartNumber", canBuild
        ? `7-${fromCode}${wireCode}${toCode}-${String(inches).padStart(3, "0")}`
        : wire.part.partNumber);
      row.wireComponentId = isPatch || !row.wirePartNumber ? "" : wire.part.id;
      setLength(isPatch);
      return inches === undefined && !isPatch ? incomplete(message) : row;
    }
    setLength(!!patch);
    return incomplete(from?.length === 0 || to?.length === 0
      ? "No approved contact matches one or both positions and the entered values."
      : "No compatible wire matches both contacts and the entered values.");
  };
}
