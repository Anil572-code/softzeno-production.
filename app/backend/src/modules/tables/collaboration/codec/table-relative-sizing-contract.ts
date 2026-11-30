export const TABLE_LABEL_SIZE_PERCENT_MIN = 10;
export const TABLE_LABEL_SIZE_PERCENT_MAX = 42;
export const TABLE_LABEL_SIZE_PERCENT_DEFAULT = 22;

export const TABLE_STATUS_BOUNDARY_PERCENT_MIN = 1;
export const TABLE_STATUS_BOUNDARY_PERCENT_MAX = 30;
export const TABLE_STATUS_BOUNDARY_PERCENT_DEFAULT = 2;

function clamp(value: number, minimum: number, maximum: number) {
  return Math.max(minimum, Math.min(maximum, value));
}

function safeShortSide(tableWidth: number, tableHeight: number) {
  const width = Math.max(1, Number(tableWidth) || 1);
  const height = Math.max(1, Number(tableHeight) || 1);
  return Math.min(width, height);
}

export function normalizeTableLabelSizePercent(
  value: unknown,
  fallback = TABLE_LABEL_SIZE_PERCENT_DEFAULT,
) {
  const numeric = Number(value);
  const resolved = Number.isFinite(numeric) ? numeric : fallback;
  return Math.round(
    clamp(resolved, TABLE_LABEL_SIZE_PERCENT_MIN, TABLE_LABEL_SIZE_PERCENT_MAX),
  );
}

export function normalizeTableStatusBoundaryPercent(
  value: unknown,
  fallback = TABLE_STATUS_BOUNDARY_PERCENT_DEFAULT,
) {
  const numeric = Number(value);
  const resolved = Number.isFinite(numeric) ? numeric : fallback;
  return Math.round(
    clamp(
      resolved,
      TABLE_STATUS_BOUNDARY_PERCENT_MIN,
      TABLE_STATUS_BOUNDARY_PERCENT_MAX,
    ),
  );
}

export function resolveTableLabelPixelsFromPercent(
  percent: unknown,
  tableWidth: number,
  tableHeight: number,
) {
  const value = normalizeTableLabelSizePercent(percent);
  const pixels = safeShortSide(tableWidth, tableHeight) * (value / 100);
  return Math.round(clamp(pixels, 8, 72));
}

export function inferTableLabelPercentFromPixels(
  pixels: unknown,
  tableWidth: number,
  tableHeight: number,
) {
  const numeric = Number(pixels);
  if (!Number.isFinite(numeric)) return TABLE_LABEL_SIZE_PERCENT_DEFAULT;
  return normalizeTableLabelSizePercent(
    (numeric / safeShortSide(tableWidth, tableHeight)) * 100,
  );
}

export function resolveTableStatusBoundaryPixelsFromPercent(
  percent: unknown,
  tableWidth: number,
  tableHeight: number,
) {
  const value = normalizeTableStatusBoundaryPercent(percent);
  const shortSide = safeShortSide(tableWidth, tableHeight);
  const pixels = shortSide * (value / 100);
  // E4-R8R: preserve 1–16% exactly (including the historical 24px cap).
  // Larger values are opt-in. The short side itself already provides the
  // size-aware protection; never silently flatten 25% and 30% to one width.
  // Only the visual contract changes: no saved design value is rewritten.
  const limit = value <= 16 ? 24 : Math.max(24, shortSide * 0.30);
  return Math.round(clamp(pixels, 0.75, limit) * 10) / 10;
}

export function inferTableStatusBoundaryPercentFromPixels(
  pixels: unknown,
  tableWidth: number,
  tableHeight: number,
) {
  const numeric = Number(pixels);
  if (!Number.isFinite(numeric)) return TABLE_STATUS_BOUNDARY_PERCENT_DEFAULT;
  return normalizeTableStatusBoundaryPercent(
    (numeric / safeShortSide(tableWidth, tableHeight)) * 100,
  );
}

export function resolveTableWorldDimensions(
  tableWidthPercent: unknown,
  tableHeightPercent: unknown,
  canvasWidth: unknown,
  canvasHeight: unknown,
) {
  const widthPercent = Math.max(0, Number(tableWidthPercent) || 0);
  const heightPercent = Math.max(0, Number(tableHeightPercent) || 0);
  const width = Math.max(1, Number(canvasWidth) || 1);
  const height = Math.max(1, Number(canvasHeight) || 1);

  return {
    width: Math.max(1, width * (widthPercent / 100)),
    height: Math.max(1, height * (heightPercent / 100)),
  };
}
