export const CABLE_LABEL_STYLES = ["Wrap", "Wraptor", "Shrink", "Zip tie"] as const;
export type CableLabelStyle = (typeof CABLE_LABEL_STYLES)[number];

export interface LabelCatalogCandidateInput {
  id: string;
  category: string;
  family?: string;
  partNumber: string;
  description?: string;
  isActive?: boolean;
  attributes?: Record<string, unknown> | null;
}

export interface CableLabelCandidate {
  id: string;
  partNumber: string;
  family: string;
  labelStyle: string;
  description: string;
  fitDiameterMinIn: number;
  fitDiameterMaxIn: number;
  maxLines: number;
  maxCharactersPerLine: number;
  maxTotalCharacters: number;
  lengthIn?: number;
}

export interface CableLabelSelectionResult {
  candidates: CableLabelCandidate[];
  selected: CableLabelCandidate | null;
  largest: CableLabelCandidate | null;
  wrappedLines: string[];
  fitsSelected: boolean;
  overflow: boolean;
}

function readFiniteNumber(value: unknown): number | null {
  const num = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : Number.NaN;
  return Number.isFinite(num) ? num : null;
}

function normalizeStyle(value: string | undefined): string {
  return (value ?? "").trim().toLowerCase().replace(/[\s_-]+/g, " ");
}

/**
 * Wraps label text into printable lines using explicit line breaks and
 * automatic wrapping at `maxCharactersPerLine`.
 */
export function wrapLabelText(text: string, maxCharactersPerLine: number): string[] {
  if (!Number.isInteger(maxCharactersPerLine) || maxCharactersPerLine <= 0) {
    return [];
  }
  const normalized = text.replace(/\r\n?/g, "\n");
  if (normalized.length === 0) {
    return [];
  }
  const paragraphs = normalized.split("\n");
  const lines: string[] = [];
  for (const paragraph of paragraphs) {
    if (paragraph.length === 0) {
      lines.push("");
      continue;
    }
    let remaining = paragraph;
    while (remaining.length > maxCharactersPerLine) {
      const breakAt = remaining.lastIndexOf(" ", maxCharactersPerLine);
      if (breakAt > 0 && breakAt < remaining.length - 1) {
        lines.push(remaining.slice(0, breakAt));
        remaining = remaining.slice(breakAt + 1);
      } else {
        lines.push(remaining.slice(0, maxCharactersPerLine));
        remaining = remaining.slice(maxCharactersPerLine);
      }
    }
    lines.push(remaining);
  }
  return lines;
}

export function textFitsLabel(text: string, maxLines: number, maxCharactersPerLine: number): boolean {
  if (!Number.isInteger(maxLines) || maxLines <= 0 || !Number.isInteger(maxCharactersPerLine) || maxCharactersPerLine <= 0) {
    return false;
  }
  return wrapLabelText(text, maxCharactersPerLine).length <= maxLines;
}

export function textFitsAnyCandidate(text: string, candidates: readonly CableLabelCandidate[]): boolean {
  return candidates.some((candidate) => textFitsLabel(text, candidate.maxLines, candidate.maxCharactersPerLine));
}

/**
 * Clamps text to the longest prefix that fits within at least one candidate's
 * `(maxLines, maxCharactersPerLine)` limit.
 */
export function clampLabelTextToCandidates(text: string, candidates: readonly CableLabelCandidate[]): string {
  if (candidates.length === 0) {
    return text;
  }
  const normalized = text.replace(/\r\n?/g, "\n");
  if (textFitsAnyCandidate(normalized, candidates)) {
    return normalized;
  }
  let low = 0;
  let high = normalized.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (textFitsAnyCandidate(normalized.slice(0, mid), candidates)) {
      low = mid;
    } else {
      high = mid - 1;
    }
  }
  return normalized.slice(0, low);
}

/**
 * Applies a user text edit against the fitting candidates:
 * - Always allows edits that fit at least one candidate.
 * - If existing text already overflowed (for example after a diameter or style change),
 *   allows edits that shorten text without silently discarding user content.
 * - If existing text fit and a single insertion in the middle overflows, keeps `previousText`
 *   so tail characters are not unexpectedly truncated.
 * - Otherwise clamps to the longest fitting prefix (typing at end or pasting).
 */
export function applyCableLabelTextEdit(
  previousText: string,
  nextText: string,
  candidates: readonly CableLabelCandidate[]
): string {
  const normalizedNext = nextText.replace(/\r\n?/g, "\n");
  if (candidates.length === 0) {
    return normalizedNext;
  }
  if (textFitsAnyCandidate(normalizedNext, candidates)) {
    return normalizedNext;
  }
  const normalizedPrev = previousText.replace(/\r\n?/g, "\n");
  if (!textFitsAnyCandidate(normalizedPrev, candidates)) {
    return normalizedNext.length <= normalizedPrev.length ? normalizedNext : normalizedPrev;
  }
  if (normalizedNext.length > normalizedPrev.length && !normalizedNext.startsWith(normalizedPrev)) {
    const addedLength = normalizedNext.length - normalizedPrev.length;
    if (addedLength === 1) {
      return normalizedPrev;
    }
  }
  return clampLabelTextToCandidates(normalizedNext, candidates);
}

export function extractCableLabelCandidate(part: LabelCatalogCandidateInput): CableLabelCandidate | null {
  if (part.category !== "label" || part.isActive === false) {
    return null;
  }
  const attrs = part.attributes ?? {};
  const fitDiameterMinIn = readFiniteNumber(attrs.fitDiameterMinIn);
  const fitDiameterMaxIn = readFiniteNumber(attrs.fitDiameterMaxIn);
  const maxLines = readFiniteNumber(attrs.maxLines);
  const maxCharactersPerLine = readFiniteNumber(attrs.maxCharactersPerLine);
  if (
    fitDiameterMinIn === null ||
    fitDiameterMaxIn === null ||
    maxLines === null ||
    maxCharactersPerLine === null ||
    fitDiameterMinIn < 0 ||
    fitDiameterMaxIn <= 0 ||
    fitDiameterMinIn > fitDiameterMaxIn ||
    !Number.isInteger(maxLines) ||
    maxLines <= 0 ||
    !Number.isInteger(maxCharactersPerLine) ||
    maxCharactersPerLine <= 0
  ) {
    return null;
  }
  const rawStyle = typeof attrs.labelStyle === "string" && attrs.labelStyle.trim()
    ? attrs.labelStyle.trim()
    : (part.family ?? "").trim() || "Label";
  const lengthIn = readFiniteNumber(attrs.lengthIn);
  return {
    id: part.id,
    partNumber: part.partNumber,
    family: (part.family ?? rawStyle).trim() || rawStyle,
    labelStyle: rawStyle,
    description: part.description ?? "",
    fitDiameterMinIn,
    fitDiameterMaxIn,
    maxLines,
    maxCharactersPerLine,
    maxTotalCharacters: maxLines * maxCharactersPerLine,
    ...(lengthIn !== null && lengthIn > 0 ? { lengthIn } : {})
  };
}

export function listAvailableLabelStyles(labels: readonly LabelCatalogCandidateInput[]): string[] {
  const seen = new Map<string, string>();
  for (const part of labels) {
    const candidate = extractCableLabelCandidate(part);
    if (!candidate) {
      continue;
    }
    const key = normalizeStyle(candidate.labelStyle);
    if (key && !seen.has(key)) {
      seen.set(key, candidate.labelStyle);
    }
  }
  return [...seen.values()];
}

function compareCandidates(left: CableLabelCandidate, right: CableLabelCandidate): number {
  if (left.maxTotalCharacters !== right.maxTotalCharacters) {
    return left.maxTotalCharacters - right.maxTotalCharacters;
  }
  if (left.maxLines !== right.maxLines) {
    return left.maxLines - right.maxLines;
  }
  if (left.maxCharactersPerLine !== right.maxCharactersPerLine) {
    return left.maxCharactersPerLine - right.maxCharactersPerLine;
  }
  const leftSpan = left.fitDiameterMaxIn - left.fitDiameterMinIn;
  const rightSpan = right.fitDiameterMaxIn - right.fitDiameterMinIn;
  if (leftSpan !== rightSpan) {
    return leftSpan - rightSpan;
  }
  return left.partNumber.localeCompare(right.partNumber);
}

/**
 * Selects the smallest-capacity cable label that fits `bundleDiameterIn` (inches)
 * and holds `text`. Automatically upgrades to larger labels as text grows, and
 * falls back to the largest fitting candidate (marking `overflow: true`) if text
 * exceeds all fitting labels.
 */
export function selectCableLabelForBundle(input: {
  bundleDiameterIn: number | null;
  text: string;
  labelStyle?: string;
  labels: readonly LabelCatalogCandidateInput[];
}): CableLabelSelectionResult {
  const { bundleDiameterIn, text, labelStyle, labels } = input;
  if (bundleDiameterIn === null || !Number.isFinite(bundleDiameterIn) || bundleDiameterIn < 0) {
    return {
      candidates: [],
      selected: null,
      largest: null,
      wrappedLines: [],
      fitsSelected: false,
      overflow: false
    };
  }
  const styleFilter = normalizeStyle(labelStyle);
  const candidates = labels
    .map(extractCableLabelCandidate)
    .filter((candidate): candidate is CableLabelCandidate => {
      if (!candidate) {
        return false;
      }
      if (bundleDiameterIn < candidate.fitDiameterMinIn || bundleDiameterIn > candidate.fitDiameterMaxIn) {
        return false;
      }
      if (styleFilter && normalizeStyle(candidate.labelStyle) !== styleFilter && normalizeStyle(candidate.family) !== styleFilter) {
        return false;
      }
      return true;
    })
    .sort(compareCandidates);

  if (candidates.length === 0) {
    return {
      candidates: [],
      selected: null,
      largest: null,
      wrappedLines: [],
      fitsSelected: false,
      overflow: false
    };
  }

  const largest = candidates[candidates.length - 1];
  const fitting = candidates.find((candidate) =>
    textFitsLabel(text, candidate.maxLines, candidate.maxCharactersPerLine)
  );
  const selected = fitting ?? largest;
  const wrappedLines = wrapLabelText(text, selected.maxCharactersPerLine);
  const fitsSelected = wrappedLines.length <= selected.maxLines;
  return {
    candidates,
    selected,
    largest,
    wrappedLines,
    fitsSelected,
    overflow: !fitsSelected
  };
}
