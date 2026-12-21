/** Keep the original cell for display, but only count or validate actual label parts. */
export function wirelistLabelPartNumber(value?: string): string | undefined {
  const partNumber = value?.trim();
  if (!partNumber || partNumber === "-" || partNumber === "↑" || partNumber.toUpperCase() === "N/A") {
    return undefined;
  }
  return partNumber;
}
