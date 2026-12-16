import { describe, expect, it } from "vitest";
import {
  collectAttributesFromFormData,
  displayPartType,
  getPartFieldsForCategory,
  isCanvasConnectorPart,
  isCanvasDefinablePart,
  isCanvasFramePart,
  PART_FIELDS_BY_CATEGORY,
  readPartFieldRawValue
} from "./part-fields";

describe("part fields", () => {
  it("exposes fields for every library category", () => {
    expect(Object.keys(PART_FIELDS_BY_CATEGORY).sort()).toEqual([
      "backshell",
      "contact",
      "label",
      "module",
      "sleeve-tube-braid",
      "splice",
      "strain-relief",
      "wire",
      "frame"
    ].sort());
  });

  it("includes audit and review identity fields for contact", () => {
    const keys = getPartFieldsForCategory("contact").map((field) => field.key);
    expect(keys).toEqual(
      expect.arrayContaining([
        "createdByUserId",
        "createdAt",
        "isReviewed",
        "reviewedByUserId",
        "reviewedAt",
        "lastEditedByUserId",
        "lastEditedAt"
      ])
    );
  });

  it("displays three-digit contact codes as read-only item data", () => {
    const field = getPartFieldsForCategory("contact").find(field => field.key === "contactCode")!;
    expect(field).toMatchObject({ label: "Contact code", isVisibleInViewer: true, showOnAddForm: false });
    expect(readPartFieldRawValue({ category: "contact", attributes: { contactCode: "007" } }, field)).toBe("007");
    const data = new FormData();
    data.set("attr:contactCode", "123");
    expect(collectAttributesFromFormData(data, "contact")).not.toHaveProperty("contactCode");
  });

  it("places wire awg/color on attributes with search flags", () => {
    const fields = getPartFieldsForCategory("wire");
    const awg = fields.find((field) => field.key === "awg");
    const color = fields.find((field) => field.key === "color");
    expect(awg?.isIdentity).toBeUndefined();
    expect(awg?.showInSearch).toBe(true);
    expect(color?.showInSearch).toBe(true);
  });

  it("shows one gauge field and the catalog patchcord code without making it searchable", () => {
    const fields = getPartFieldsForCategory("wire");
    const combined = fields.find(field => field.key === "awg")!;
    expect(combined.label).toBe("AWG / cable designation");
    expect(fields.some(field => field.key === "cableDesignation")).toBe(false);
    const code = fields.find(field => field.key === "patchcordCode")!;
    expect(code).toMatchObject({ label: "Patchcord code", isVisibleInViewer: true, showInSearch: false });
    expect(readPartFieldRawValue({ category: "wire", attributes: { patchcordCode: "008" } }, code)).toBe("008");
    for (const [value, awg, cableDesignation] of [
      ["22", "22", null], ["1/0", "1/0", null], ["RG-316", "", "RG-316"],
      ["24 / RG-179", "24", "RG-179"], ["", "", null]
    ] as const) {
      const attributes = { awg: awg || undefined, cableDesignation, patchcordCode: "008" };
      expect(readPartFieldRawValue({ category: "wire", attributes }, combined)).toBe(value);
      const data = new FormData();
      data.set("attr:awg", value);
      data.set("attr:patchcordCode", "008");
      expect(collectAttributesFromFormData(data, "wire")).toEqual({ awg, cableDesignation });
    }
    expect(collectAttributesFromFormData(new FormData(), "wire")).toEqual({});
  });

  it("shows overall wire diameter in the item database", () => {
    const overallDia = getPartFieldsForCategory("wire").find((field) => field.key === "overallDia");
    expect(overallDia?.label).toBe("Overall diameter (in)");
    expect(overallDia?.inputType).toBe("number");
    expect(overallDia?.isVisibleInViewer).toBe(true);
    expect(overallDia?.showOnAddForm).toBe(true);
  });

  it("places module pinIds on attributes as a string-list", () => {
    const pinIds = getPartFieldsForCategory("module").find((field) => field.key === "pinIds");
    expect(pinIds?.inputType).toBe("string-list");
    expect(pinIds?.isIdentity).toBeUndefined();
  });

  it("exposes frame slot fields and identity part type", () => {
    const keys = getPartFieldsForCategory("frame").map((field) => field.key);
    expect(keys).toEqual(expect.arrayContaining(["partType", "side", "moduleCapacity", "slotIds"]));
  });

  it("treats only MODULE parts as canvas slot modules", () => {
    expect(isCanvasConnectorPart({ category: "module" })).toBe(true);
    expect(isCanvasConnectorPart({ category: "module", partType: "SIM_INSERT" })).toBe(false);
    expect(isCanvasConnectorPart({ category: "frame", partType: "ITA" })).toBe(false);
  });

  it("includes modules and ITA/RCV frames in the shared canvas catalog", () => {
    expect(isCanvasFramePart({ category: "frame", partType: "RECEIVER" })).toBe(true);
    expect(isCanvasDefinablePart({ category: "frame", partType: "ITA" })).toBe(true);
    expect(isCanvasDefinablePart({ category: "module", partType: "SIM_INSERT" })).toBe(false);
    expect(displayPartType("RECEIVER")).toBe("RCV");
  });
});
