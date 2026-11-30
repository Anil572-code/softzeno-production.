export type PaginationQueryLike = {
  page?: unknown;
  pageSize?: unknown;
  limit?: unknown;
  take?: unknown;
};

export type ParsedPagination = {
  page: number;
  pageSize: number;
  skip: number;
};

export type PaginationMeta = {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  firstRecord: number;
  lastRecord: number;
  hasPreviousPage: boolean;
  hasNextPage: boolean;
};

export type ParsePaginationOptions = {
  defaultPage?: number;
  defaultPageSize?: number;
  maxPage?: number;
  maxPageSize?: number;
  allowLegacyLimit?: boolean;
  allowLegacyTake?: boolean;
};

export type BuildPaginationMetaOptions = {
  emptyTotalPages?: 0 | 1;
  clampPageToTotal?: boolean;
};

const DEFAULT_MAX_PAGE = 1_000_000;
const DEFAULT_MAX_PAGE_SIZE = 250;

export function clampPositiveInteger(
  value: unknown,
  fallback: number,
  max = Number.MAX_SAFE_INTEGER,
): number {
  const parsed = Number(value ?? fallback);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return Math.max(1, Math.trunc(fallback));
  }
  return Math.min(Math.max(1, Math.trunc(parsed)), Math.max(1, Math.trunc(max)));
}

function requestedPageSize(
  query: PaginationQueryLike,
  options: ParsePaginationOptions,
): unknown {
  if (query.pageSize !== undefined && query.pageSize !== null) {
    return query.pageSize;
  }
  if ((options.allowLegacyLimit ?? true) && query.limit !== undefined) {
    return query.limit;
  }
  if ((options.allowLegacyTake ?? true) && query.take !== undefined) {
    return query.take;
  }
  return undefined;
}

export function parsePagination(
  query: PaginationQueryLike = {},
  options: ParsePaginationOptions = {},
): ParsedPagination {
  const page = clampPositiveInteger(
    query.page,
    options.defaultPage ?? 1,
    options.maxPage ?? DEFAULT_MAX_PAGE,
  );
  const pageSize = clampPositiveInteger(
    requestedPageSize(query, options),
    options.defaultPageSize ?? 25,
    options.maxPageSize ?? DEFAULT_MAX_PAGE_SIZE,
  );
  return {
    page,
    pageSize,
    skip: (page - 1) * pageSize,
  };
}

export function calculateTotalPages(
  total: number,
  pageSize: number,
  emptyTotalPages: 0 | 1 = 1,
): number {
  const safeTotal = Math.max(0, Math.trunc(Number(total) || 0));
  const safePageSize = Math.max(1, Math.trunc(Number(pageSize) || 1));
  return safeTotal === 0
    ? emptyTotalPages
    : Math.max(1, Math.ceil(safeTotal / safePageSize));
}

export function resolvePaginationForTotal(
  parsed: ParsedPagination,
  total: number,
  options: BuildPaginationMetaOptions = {},
): ParsedPagination & { totalPages: number } {
  const emptyTotalPages = options.emptyTotalPages ?? 1;
  const totalPages = calculateTotalPages(total, parsed.pageSize, emptyTotalPages);
  const maxPage = totalPages > 0 ? totalPages : 1;
  const page = options.clampPageToTotal === false
    ? parsed.page
    : Math.min(parsed.page, maxPage);
  return {
    page,
    pageSize: parsed.pageSize,
    skip: (page - 1) * parsed.pageSize,
    totalPages,
  };
}

export function buildPaginationMeta(
  input: {
    page: number;
    pageSize: number;
    total: number;
    itemCount: number;
  },
  options: BuildPaginationMetaOptions = {},
): PaginationMeta {
  const total = Math.max(0, Math.trunc(Number(input.total) || 0));
  const pageSize = Math.max(1, Math.trunc(Number(input.pageSize) || 1));
  const emptyTotalPages = options.emptyTotalPages ?? 1;
  const totalPages = calculateTotalPages(total, pageSize, emptyTotalPages);
  const maximumPage = totalPages > 0 ? totalPages : 1;
  const requestedPage = Math.max(1, Math.trunc(Number(input.page) || 1));
  const page = options.clampPageToTotal === false
    ? requestedPage
    : Math.min(requestedPage, maximumPage);
  const skip = (page - 1) * pageSize;
  const itemCount = Math.max(0, Math.trunc(Number(input.itemCount) || 0));
  const firstRecord = total === 0 ? 0 : skip + 1;
  const lastRecord = total === 0
    ? 0
    : Math.min(skip + itemCount, total);
  return {
    page,
    pageSize,
    total,
    totalPages,
    firstRecord,
    lastRecord,
    hasPreviousPage: total > 0 && page > 1,
    hasNextPage: total > 0 && page < totalPages,
  };
}
