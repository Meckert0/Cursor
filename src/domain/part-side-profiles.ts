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

/** i1 receiver and ITA housings share the 3.06 in side-view height of 310128101. */
export const I1_FRAME_SIDE_HEIGHT_IN = 3.06;

export interface StrainReliefProfile {
  /** Side-elevation height, in inches, from the customer drawing. */
  heightIn: number;
  /** Side-elevation depth, in inches. This is how far the plate stands off the wiring face. */
  depthIn: number;
  /** Where the plate sits on the host artwork. 0.5 centers it. */
  align: number;
  pixelWidth: number;
  pixelHeight: number;
  fileName: string;
}

/**
 * Receiver strain reliefs that had no side profile. Depth and height follow the
 * VPC customer-drawing side elevation, so a plate stays smaller than its housing.
 * ITA-only plates are not included.
 */
export const STRAIN_RELIEF_PROFILES: Readonly<Record<string, StrainReliefProfile>> = {
  "310113531": { heightIn: 1.62, depthIn: 0.52, align: 0.5, pixelWidth: 99, pixelHeight: 275, fileName: "310113531.png" },
  "310113681": { heightIn: 3.88, depthIn: 0.16, align: 0.5, pixelWidth: 42, pixelHeight: 637, fileName: "310113681.png" },
  "510109116": { heightIn: 4.8, depthIn: 0.18, align: 0.5, pixelWidth: 45, pixelHeight: 784, fileName: "510109116.png" },
  "510109282": { heightIn: 2.75, depthIn: 0.62, align: 0.5, pixelWidth: 115, pixelHeight: 456, fileName: "510109282.png" },
  "510109348": { heightIn: 3.39, depthIn: 1.2, align: 0.5, pixelWidth: 208, pixelHeight: 558, fileName: "510109348.png" },
  "510109349": { heightIn: 3.39, depthIn: 0.53, align: 0.5, pixelWidth: 101, pixelHeight: 558, fileName: "510109349.png" },
  "510109475": { heightIn: 4.84, depthIn: 0.4, align: 0.5, pixelWidth: 80, pixelHeight: 790, fileName: "510109475.png" },
  "510109568": { heightIn: 4.84, depthIn: 0.1, align: 0.5, pixelWidth: 32, pixelHeight: 790, fileName: "510109568.png" },
  "510109598": { heightIn: 4.84, depthIn: 0.42, align: 0.5, pixelWidth: 83, pixelHeight: 790, fileName: "510109598.png" }
};

export function housingSideHeightInches(part: { category: string; family: string } | undefined): number | undefined {
  if (!part || part.category !== "frame") return undefined;
  return /^i1(?:\b|XL\b)/i.test(part.family.trim()) ? I1_FRAME_SIDE_HEIGHT_IN : undefined;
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
