/** The user-approved shared side view is only for standalone iSeries modules. */
export const ISERIES_SIDE_PROFILE_PART_NUMBER = "510161101";

export function isISeriesModule(part: { category: string; family: string; partType?: string }): boolean {
  return part.category === "module" && part.partType?.trim().toUpperCase() !== "SIM_INSERT" &&
    /(?:^|[^a-z0-9])(?:iseries|icon|i1|i2)(?:$|[^a-z0-9])/i.test(part.family);
}

type ProfilePart = { category: string; family: string; partType?: string };

/** Relative canvas size; a compatible strain relief follows its parent assembly. */
export function sideProfileScale(part: ProfilePart | undefined, compatibleParent?: ProfilePart): number {
  const host = part?.category === "strain-relief" ? compatibleParent : part;
  if (!host) return 1;
  if (isISeriesModule(host) || (host.category === "frame" && /^i1(?:\b|XL\b)/i.test(host.family.trim()))) return 0.6561;
  return 1;
}

/** Receiver housing side-view heights, in inches, used to scale attached strain-relief plates. */
export const I1_FRAME_SIDE_HEIGHT_IN = 3.06;
export const I2_FRAME_SIDE_HEIGHT_IN = 4.24;
export const ICON_FRAME_SIDE_HEIGHT_IN = 5.63;

export interface StrainReliefProfile {
  /** Broad-side height along the host wiring face, in inches, from the customer drawing. */
  heightIn: number;
  /** Broad-side depth extending outward from the wiring face, in inches. */
  depthIn: number;
  /** Where the plate sits on the host artwork. 0.5 centers it. */
  align: number;
  pixelWidth: number;
  pixelHeight: number;
  fileName: string;
}

/**
 * Receiver strain reliefs that had no side profile. Height and depth follow the
 * broad side view (the tie-wrap plate face extending out the wiring side),
 * matching the VPC customer drawings and assembly side views.
 * ITA-only plates are not included.
 */
export const STRAIN_RELIEF_PROFILES: Readonly<Record<string, StrainReliefProfile>> = {
  "310113456": { heightIn: 4.95, depthIn: 2.19, align: 0.5, pixelWidth: 212, pixelHeight: 480, fileName: "310113456.png" },
  "310113531": { heightIn: 2.44, depthIn: 1.62, align: 0.5, pixelWidth: 292, pixelHeight: 440, fileName: "310113531.png" },
  "310113681": { heightIn: 3.88, depthIn: 2.6, align: 0.5, pixelWidth: 322, pixelHeight: 480, fileName: "310113681.png" },
  "510109116": { heightIn: 5.5, depthIn: 3.1, align: 0.5, pixelWidth: 293, pixelHeight: 520, fileName: "510109116.png" },
  "510109282": { heightIn: 4.96, depthIn: 2.75, align: 0.5, pixelWidth: 277, pixelHeight: 500, fileName: "510109282.png" },
  "510109298": { heightIn: 5.55, depthIn: 2.57, align: 0.5, pixelWidth: 241, pixelHeight: 520, fileName: "510109298.png" },
  "510109348": { heightIn: 4.77, depthIn: 3.39, align: 0.5, pixelWidth: 355, pixelHeight: 500, fileName: "510109348.png" },
  "510109349": { heightIn: 4.77, depthIn: 3.39, align: 0.5, pixelWidth: 355, pixelHeight: 500, fileName: "510109349.png" },
  "510109475": { heightIn: 4.84, depthIn: 3.46, align: 0.5, pixelWidth: 357, pixelHeight: 500, fileName: "510109475.png" },
  "510109568": { heightIn: 4.84, depthIn: 2.56, align: 0.5, pixelWidth: 264, pixelHeight: 500, fileName: "510109568.png" },
  "510109598": { heightIn: 4.84, depthIn: 3.01, align: 0.5, pixelWidth: 311, pixelHeight: 500, fileName: "510109598.png" }
};

export function housingSideHeightInches(part: { category: string; family: string } | undefined): number | undefined {
  if (!part || part.category !== "frame") return undefined;
  const family = part.family.trim();
  if (/^i1(?:\b|XL\b)/i.test(family)) return I1_FRAME_SIDE_HEIGHT_IN;
  if (/^i2\b/i.test(family)) return I2_FRAME_SIDE_HEIGHT_IN;
  if (/^icon\b/i.test(family)) return ICON_FRAME_SIDE_HEIGHT_IN;
  return undefined;
}

export interface DrawnRect { x: number; y: number; width: number; height: number }

/** The image rectangle after object-fit: contain inside a box. */
export function containedProfileRect(boxWidth: number, boxHeight: number, imageWidth: number, imageHeight: number): DrawnRect {
  const scale = Math.min(boxWidth / imageWidth, boxHeight / imageHeight);
  const width = imageWidth * scale;
  const height = imageHeight * scale;
  return { x: (boxWidth - width) / 2, y: (boxHeight - height) / 2, width, height };
}

/** Place a strain-relief side view on the host's wiring face, in host inches. */
export function placeStrainRelief(
  profile: StrainReliefProfile,
  hostHeightIn: number,
  hostDrawn: DrawnRect,
  exitX: number
): { left: number; top: number; width: number; height: number } | undefined {
  if (!(hostHeightIn > 0) || !(hostDrawn.height > 0)) return undefined;
  const height = hostDrawn.height * profile.heightIn / hostHeightIn;
  const width = hostDrawn.height * profile.depthIn / hostHeightIn;
  if (!(height > 0) || !(width > 0)) return undefined;
  return {
    left: exitX,
    top: Math.max(0, hostDrawn.y + (hostDrawn.height - height) * profile.align),
    width,
    height
  };
}

/** Coordinates refer to the normalized, upright image with its cable exit on the right. */
export const SIDE_PROFILE_EXITS: Readonly<Record<string, { x: number; y: number }>> = {
  "310123101": { x: 0.85, y: 0.5 },
  "310123102": { x: 0.92, y: 0.5 },
  "310123103": { x: 0.85, y: 0.5 },
  "310128101": { x: 0.93, y: 0.5 },
  "410123101": { x: 0.96, y: 0.24 },
  "410123102": { x: 0.97, y: 0.23 },
  "410123232": { x: 0.86, y: 0.24 },
  "410128101": { x: 0.85, y: 0.27 },
  "410128102": { x: 0.89, y: 0.27 },
  "410128106": { x: 0.85, y: 0.27 },
  "510161101": { x: 0.94, y: 0.5 }
};
