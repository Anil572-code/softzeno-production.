import { BadRequestException, Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../../database/prisma/prisma.service";
import { PlatformAuditCenterQueryDto } from "../dto/platform-audit-center-query.dto";

/** An intentionally read-only, allowlisted view of existing platform evidence.
 * Never return beforeState, afterState, metadata, session tokens or raw IPs.
 * This does not invent events that older actions failed to record.
 */
type AuditFeedRow = {
  id: string;
  source: string;
  category: string;
  action: string;
  entityType: string;
  entityId: string;
  businessId: string | null;
  summary: string;
  actorName: string | null;
  actorEmail: string | null;
  occurredAt: Date;
};
type AuditFeedTotals = {
  total: bigint;
  administration: bigint;
  security: bigint;
  clients: bigint;
  commercial: bigint;
  modules: bigint;
  fiscal: bigint;
  lifecycle: bigint;
};

@Injectable()
export class PlatformAuditCenterService {
  constructor(private readonly prisma: PrismaService) {}

  async list(query: PlatformAuditCenterQueryDto) {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 25;
    const from = query.from ? new Date(query.from) : null;
    const to = query.to ? new Date(query.to) : null;
    if ((from && Number.isNaN(from.getTime())) || (to && Number.isNaN(to.getTime())) ||
        (from && to && from > to)) {
      throw new BadRequestException("Invalid audit date range.");
    }

    // Explicit projection keeps evidence privacy stable even if JSON fields grow.
    const feed = Prisma.sql`
      WITH "auditFeed" AS (
        SELECT a."id" AS "id", 'ADMINISTRATION'::text AS "source",
          CASE
            WHEN a."action" ILIKE '%MODULE%' OR a."entityType" ILIKE '%MODULE%' THEN 'MODULES'
            WHEN a."action" ILIKE '%FISCAL%' OR a."action" ILIKE '%INVOICE%' OR a."entityType" ILIKE '%FISCAL%' THEN 'FISCAL'
            WHEN a."action" ILIKE '%ARCHIV%' OR a."action" ILIKE '%PURGE%' OR a."action" ILIKE '%DELET%' OR a."action" ILIKE '%LIFECYCLE%' THEN 'LIFECYCLE'
            WHEN a."action" ILIKE '%SUBSCRIPTION%' OR a."action" ILIKE '%PLAN%' OR a."entityType" ILIKE '%SUBSCRIPTION%' OR a."entityType" ILIKE '%PLAN%' THEN 'COMMERCIAL'
            WHEN a."action" ILIKE '%SECURITY%' OR a."action" ILIKE '%PERMISSION%' OR a."entityType" ILIKE '%SESSION%' THEN 'SECURITY'
            WHEN a."targetBusinessId" IS NOT NULL OR a."entityType" ILIKE '%BUSINESS%' OR a."entityType" ILIKE '%CLIENT%' THEN 'CLIENTS'
            ELSE 'OTHER'
          END::text AS "category",
          a."action"::text AS "action", a."entityType"::text AS "entityType",
          a."entityId"::text AS "entityId", a."targetBusinessId" AS "businessId",
          COALESCE(a."description", '')::text AS "summary",
          u."name" AS "actorName", u."email" AS "actorEmail",
          a."createdAt" AS "occurredAt"
        FROM "PlatformAuditLog" a
        LEFT JOIN "User" u ON u."id" = a."actorUserId"
        UNION ALL
        SELECT e."id" AS "id", 'SECURITY'::text AS "source", 'SECURITY'::text AS "category",
          e."action"::text AS "action", 'PLATFORM_ACCESS'::text AS "entityType",
          COALESCE(e."targetMembershipId", e."targetUserId", '')::text AS "entityId",
          NULL::text AS "businessId", COALESCE(e."reason", '')::text AS "summary",
          au."name" AS "actorName", au."email" AS "actorEmail", e."createdAt" AS "occurredAt"
        FROM "PlatformAccessEvent" e
        LEFT JOIN "User" au ON au."id" = e."actorUserId"
      )
    `;
    const filters: Prisma.Sql[] = [];
    if (query.source && query.source !== "ALL") filters.push(Prisma.sql`"source" = ${query.source}`);
    if (query.category && query.category !== "ALL") filters.push(Prisma.sql`"category" = ${query.category}`);
    if (query.businessId?.trim()) filters.push(Prisma.sql`"businessId" = ${query.businessId.trim()}`);
    if (query.action?.trim()) filters.push(Prisma.sql`"action" ILIKE ${`%${query.action.trim()}%`}`);
    if (from) filters.push(Prisma.sql`"occurredAt" >= ${from}`);
    if (to) filters.push(Prisma.sql`"occurredAt" <= ${to}`);
    if (query.search?.trim()) {
      const pattern = `%${query.search.trim()}%`;
      filters.push(Prisma.sql`(
        "action" ILIKE ${pattern} OR "entityType" ILIKE ${pattern} OR
        "entityId" ILIKE ${pattern} OR "summary" ILIKE ${pattern} OR
        "actorName" ILIKE ${pattern} OR "actorEmail" ILIKE ${pattern}
      )`);
    }
    const where = filters.length ? Prisma.sql`WHERE ${Prisma.join(filters, " AND ")}` : Prisma.empty;

    // Counts and page rows share exactly the same parameterized filter.
    const totalsSql = Prisma.sql`${feed}
      SELECT COUNT(*)::bigint AS "total",
        COUNT(*) FILTER (WHERE "source" = 'ADMINISTRATION')::bigint AS "administration",
        COUNT(*) FILTER (WHERE "source" = 'SECURITY')::bigint AS "security",
        COUNT(*) FILTER (WHERE "category" = 'CLIENTS')::bigint AS "clients",
        COUNT(*) FILTER (WHERE "category" = 'COMMERCIAL')::bigint AS "commercial",
        COUNT(*) FILTER (WHERE "category" = 'MODULES')::bigint AS "modules",
        COUNT(*) FILTER (WHERE "category" = 'FISCAL')::bigint AS "fiscal",
        COUNT(*) FILTER (WHERE "category" = 'LIFECYCLE')::bigint AS "lifecycle"
      FROM "auditFeed" ${where}`;
    const rowsSql = Prisma.sql`${feed}
      SELECT "id", "source", "category", "action", "entityType", "entityId", "businessId",
             "summary", "actorName", "actorEmail", "occurredAt"
      FROM "auditFeed" ${where}
      ORDER BY "occurredAt" DESC, "source" DESC, "id" DESC
      LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`;
    const [counts, rows] = await this.prisma.$transaction([
      this.prisma.$queryRaw<AuditFeedTotals[]>(totalsSql),
      this.prisma.$queryRaw<AuditFeedRow[]>(rowsSql),
    ]);
    const countsRow = counts[0];
    const total = Number(countsRow?.total ?? 0);
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    return {
      items: rows.map((row) => ({
        id: row.id,
        source: row.source,
        category: row.category,
        action: row.action,
        entityType: row.entityType,
        entityId: row.entityId,
        businessId: row.businessId,
        summary: row.summary.slice(0, 320),
        actor: row.actorEmail ? { name: row.actorName || "Platform administrator", email: row.actorEmail } : null,
        occurredAt: row.occurredAt.toISOString(),
      })),
      pagination: {
        page, pageSize, total, totalPages,
        hasNextPage: page < totalPages,
        hasPreviousPage: page > 1,
      },
      counts: {
        administration: Number(countsRow?.administration ?? 0),
        security: Number(countsRow?.security ?? 0),
        clients: Number(countsRow?.clients ?? 0),
        commercial: Number(countsRow?.commercial ?? 0),
        modules: Number(countsRow?.modules ?? 0),
        fiscal: Number(countsRow?.fiscal ?? 0),
        lifecycle: Number(countsRow?.lifecycle ?? 0),
      },
      scope: "RECORDED_PLATFORM_EVIDENCE_ONLY",
      generatedAt: new Date().toISOString(),
    };
  }
}
