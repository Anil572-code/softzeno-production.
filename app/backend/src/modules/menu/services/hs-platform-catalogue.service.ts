import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  HsClassificationScope,
  HsClassificationSourceType,
  Prisma,
} from "@prisma/client";
import { createHash, randomUUID } from "crypto";
import { PrismaService } from "../../../database/prisma/prisma.service";
import {
  PlatformHsCatalogueImportRowDto,
  PlatformHsCatalogueEntriesQueryDto,
  StartPlatformHsCatalogueImportDto,
  UploadPlatformHsCatalogueChunkDto,
} from "../dto/hs-platform-catalogue.dto";

type PlatformActor = {
  userId?: string | null;
  email?: string | null;
  businessId?: string | null;
  platformMembership?: {
    role?: string | null;
  } | null;
};

type ImportMetadata = {
  importId: string;
  tariffVersion: string;
  title: string;
  sourceName: string;
  sourceReference: string;
  expectedRowCount: number;
  contentHash: string;
  status: "DRAFT" | "ACTIVE" | "CANCELLED";
};

@Injectable()
export class HsPlatformCatalogueService {
  constructor(private readonly prisma: PrismaService) {}

  private requirePlatformActor(user: PlatformActor) {
    const userId = String(user?.userId || "").trim();
    if (!userId || user?.businessId) {
      throw new BadRequestException(
        "A platform administrator account is required.",
      );
    }
    return userId;
  }

  private cleanText(value: unknown) {
    return String(value ?? "").replace(/\s+/g, " ").trim();
  }

  private normalizeCode(value: unknown) {
    const code = this.cleanText(value).replace(/\s+/g, "");
    if (!/^[0-9]+(?:\.[0-9]+)*$/.test(code)) {
      throw new BadRequestException(
        `Invalid HS Code "${code || "(blank)"}". Use digits with optional dot separators.`,
      );
    }
    const digits = code.replace(/\D/g, "");
    if (digits.length < 4 || digits.length > 12) {
      throw new BadRequestException(
        `Invalid HS Code "${code}". HS Codes must contain 4 to 12 digits.`,
      );
    }
    return code;
  }

  private normalizeAliases(values?: string[]) {
    return Array.from(
      new Set(
        (values || [])
          .map((value) => this.cleanText(value))
          .filter(Boolean),
      ),
    )
      .slice(0, 20)
      .sort((left, right) => left.localeCompare(right));
  }

  private normalizeRelevanceTags(values?: string[]) {
    return Array.from(
      new Set(
        (values || [])
          .map((value) => this.cleanText(value).toUpperCase())
          .filter((value) => value === "HOSPITALITY"),
      ),
    ).sort((left, right) => left.localeCompare(right));
  }

  private normalizeRow(row: PlatformHsCatalogueImportRowDto) {
    const code = this.normalizeCode(row.code);
    const description = this.cleanText(row.description);
    if (description.length < 3) {
      throw new BadRequestException(
        `HS Code ${code} requires an official description.`,
      );
    }
    return {
      code,
      description,
      aliases: this.normalizeAliases(row.aliases),
      relevanceTags: this.normalizeRelevanceTags(row.relevanceTags),
    };
  }

  private canonicalLine(row: {
    code: string;
    description: string;
    aliases: string[];
    relevanceTags: string[];
  }) {
    return `${row.code}\t${row.description}\t${[...row.aliases]
      .sort((left, right) => left.localeCompare(right))
      .join("|")}\t${[...row.relevanceTags]
      .sort((left, right) => left.localeCompare(right))
      .join("|")}`;
  }

  private contentHash(
    rows: Array<{
      code: string;
      description: string;
      aliases: string[];
      relevanceTags: string[];
    }>,
  ) {
    const canonical =
      [...rows]
        .sort((left, right) => left.code.localeCompare(right.code))
        .map((row) => this.canonicalLine(row))
        .join("\n") + "\n";
    return createHash("sha256").update(canonical, "utf8").digest("hex");
  }

  private batchPrefix(importId: string) {
    return `hsp_${importId}_`;
  }

  private rowId(importId: string, code: string) {
    const suffix = createHash("sha256")
      .update(code, "utf8")
      .digest("hex")
      .slice(0, 16);
    return `${this.batchPrefix(importId)}${suffix}`;
  }

  private importMetadata(value: Prisma.JsonValue | null): ImportMetadata {
    const raw = (value || {}) as Record<string, unknown>;
    const metadata: ImportMetadata = {
      importId: this.cleanText(raw.importId),
      tariffVersion: this.cleanText(raw.tariffVersion),
      title: this.cleanText(raw.title),
      sourceName: this.cleanText(raw.sourceName),
      sourceReference: this.cleanText(raw.sourceReference),
      expectedRowCount: Number(raw.expectedRowCount || 0),
      contentHash: this.cleanText(raw.contentHash).toLowerCase(),
      status: (this.cleanText(raw.status) || "DRAFT") as ImportMetadata["status"],
    };
    if (
      !metadata.importId ||
      !metadata.tariffVersion ||
      !metadata.sourceReference ||
      !metadata.expectedRowCount ||
      !/^[a-f0-9]{64}$/.test(metadata.contentHash)
    ) {
      throw new ConflictException(
        "The HS catalogue import session metadata is incomplete.",
      );
    }
    return metadata;
  }

  private async requireDraftImport(importId: string) {
    const log = await this.prisma.platformAuditLog.findFirst({
      where: {
        entityType: "HsTariffImport",
        entityId: importId,
        action: "HS_TARIFF_IMPORT_STARTED",
      },
      orderBy: {
        createdAt: "desc",
      },
    });

    if (!log) {
      throw new NotFoundException("HS catalogue import session not found.");
    }

    const metadata = this.importMetadata(log.metadata);
    if (metadata.status !== "DRAFT") {
      throw new ConflictException(
        "This HS catalogue import session is no longer editable.",
      );
    }

    const terminal = await this.prisma.platformAuditLog.findFirst({
      where: {
        entityType: "HsTariffImport",
        entityId: importId,
        action: {
          in: [
            "HS_TARIFF_IMPORT_ACTIVATED",
            "HS_TARIFF_IMPORT_CANCELLED",
          ],
        },
      },
      orderBy: {
        createdAt: "desc",
      },
    });

    if (terminal) {
      throw new ConflictException(
        "This HS catalogue import session is already closed.",
      );
    }

    return metadata;
  }

  async summary(user: PlatformActor) {
    this.requirePlatformActor(user);

    const [
      activePlatformCount,
      activeHospitalityCount,
      businessClassificationCount,
      activeEntry,
      history,
    ] = await Promise.all([
      this.prisma.hsClassification.count({
        where: {
          scope: HsClassificationScope.PLATFORM,
          isActive: true,
        },
      }),
      this.prisma.hsClassification.count({
        where: {
          scope: HsClassificationScope.PLATFORM,
          isActive: true,
          relevanceTags: { has: "HOSPITALITY" },
        },
      }),
      this.prisma.hsClassification.count({
        where: {
          scope: HsClassificationScope.BUSINESS,
          isActive: true,
        },
      }),
      this.prisma.hsClassification.findFirst({
        where: {
          scope: HsClassificationScope.PLATFORM,
          isActive: true,
        },
        orderBy: {
          updatedAt: "desc",
        },
        select: {
          tariffVersion: true,
          sourceReference: true,
          confirmedAt: true,
        },
      }),
      this.prisma.platformAuditLog.findMany({
        where: {
          entityType: "HsTariffImport",
          action: "HS_TARIFF_IMPORT_ACTIVATED",
        },
        orderBy: {
          createdAt: "desc",
        },
        take: 20,
        select: {
          entityId: true,
          createdAt: true,
          metadata: true,
          actorUserId: true,
        },
      }),
    ]);

    return {
      authority: "SOFTZENO_PLATFORM_HS_MASTER_CATALOGUE",
      active: activeEntry
        ? {
            tariffVersion: activeEntry.tariffVersion,
            sourceReference: activeEntry.sourceReference,
            activatedAt:
              activeEntry.confirmedAt?.toISOString() ?? null,
            rowCount: activePlatformCount,
          }
        : null,
      counts: {
        activePlatform: activePlatformCount,
        activeHospitality: activeHospitalityCount,
        activeBusiness: businessClassificationCount,
      },
      history: history.map((entry) => {
        const metadata = (entry.metadata || {}) as Record<string, unknown>;
        return {
          importId: entry.entityId,
          tariffVersion: this.cleanText(metadata.tariffVersion),
          title: this.cleanText(metadata.title),
          sourceName: this.cleanText(metadata.sourceName),
          sourceReference: this.cleanText(metadata.sourceReference),
          rowCount: Number(metadata.rowCount || 0),
          hospitalityRowCount: Number(metadata.hospitalityRowCount || 0),
          contentHash: this.cleanText(metadata.contentHash),
          activatedAt: entry.createdAt.toISOString(),
          actorUserId: entry.actorUserId,
        };
      }),
    };
  }

  async entries(
    user: PlatformActor,
    query: PlatformHsCatalogueEntriesQueryDto,
  ) {
    this.requirePlatformActor(user);
    const page = Math.max(Number(query.page || 1), 1);
    const pageSize = Math.min(Math.max(Number(query.pageSize || 25), 1), 100);
    const search = this.cleanText(query.search).slice(0, 100);
    const domain = query.domain === "ALL" ? "ALL" : "HOSPITALITY";

    const where: Prisma.HsClassificationWhereInput = {
      scope: HsClassificationScope.PLATFORM,
      isActive: true,
      ...(domain === "HOSPITALITY"
        ? { relevanceTags: { has: "HOSPITALITY" } }
        : {}),
      ...(search
        ? {
            OR: [
              { code: { contains: search, mode: "insensitive" } },
              { description: { contains: search, mode: "insensitive" } },
              { searchText: { contains: search, mode: "insensitive" } },
            ],
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.hsClassification.findMany({
        where,
        orderBy: [{ code: "asc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: {
          id: true,
          code: true,
          description: true,
          aliases: true,
          relevanceTags: true,
          tariffVersion: true,
          sourceReference: true,
          confirmedAt: true,
        },
      }),
      this.prisma.hsClassification.count({ where }),
    ]);

    return {
      items: items.map((item) => ({
        ...item,
        confirmedAt: item.confirmedAt?.toISOString() ?? null,
      })),
      domain,
      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.max(Math.ceil(total / pageSize), 1),
      },
    };
  }

  async startImport(
    user: PlatformActor,
    dto: StartPlatformHsCatalogueImportDto,
  ) {
    const actorUserId = this.requirePlatformActor(user);

    if (!dto.confirmed) {
      throw new BadRequestException(
        "Confirm that the import file was prepared from an authoritative tariff source.",
      );
    }

    const tariffVersion = this.cleanText(dto.tariffVersion);
    const title = this.cleanText(dto.title);
    const sourceName = this.cleanText(dto.sourceName);
    const sourceReference = this.cleanText(dto.sourceReference);
    const contentHash = this.cleanText(dto.contentHash).toLowerCase();

    if (!/^[a-f0-9]{64}$/.test(contentHash)) {
      throw new BadRequestException("A valid SHA-256 content hash is required.");
    }

    if (dto.expectedRowCount > 20000) {
      throw new BadRequestException(
        "One HS catalogue import cannot exceed 20,000 rows.",
      );
    }

    const importId = randomUUID();
    const metadata: ImportMetadata = {
      importId,
      tariffVersion,
      title,
      sourceName,
      sourceReference,
      expectedRowCount: dto.expectedRowCount,
      contentHash,
      status: "DRAFT",
    };

    await this.prisma.platformAuditLog.create({
      data: {
        actorUserId,
        action: "HS_TARIFF_IMPORT_STARTED",
        entityType: "HsTariffImport",
        entityId: importId,
        description: `Platform HS tariff import ${tariffVersion} started.`,
        afterState: metadata as unknown as Prisma.InputJsonValue,
        metadata: metadata as unknown as Prisma.InputJsonValue,
      },
    });

    return {
      importId,
      tariffVersion,
      expectedRowCount: dto.expectedRowCount,
      contentHash,
      chunkSize: 250,
      status: "DRAFT",
    };
  }

  async uploadChunk(
    user: PlatformActor,
    importId: string,
    dto: UploadPlatformHsCatalogueChunkDto,
  ) {
    const actorUserId = this.requirePlatformActor(user);
    const metadata = await this.requireDraftImport(importId);

    const normalized = dto.rows.map((row) => this.normalizeRow(row));
    const codes = new Set<string>();
    for (const row of normalized) {
      if (codes.has(row.code)) {
        throw new BadRequestException(
          `Duplicate HS Code ${row.code} exists in this upload chunk.`,
        );
      }
      codes.add(row.code);
    }

    await this.prisma.$transaction(async (tx) => {
      for (const row of normalized) {
        const id = this.rowId(importId, row.code);
        await tx.hsClassification.upsert({
          where: { id },
          create: {
            id,
            businessId: null,
            scope: HsClassificationScope.PLATFORM,
            code: row.code,
            description: row.description,
            aliases: row.aliases,
            relevanceTags: row.relevanceTags,
            searchText: [row.code, row.description, ...row.aliases]
              .join(" ")
              .toLocaleLowerCase(),
            tariffVersion: metadata.tariffVersion,
            sourceType: HsClassificationSourceType.NEPAL_CUSTOMS_TARIFF,
            sourceReference: metadata.sourceReference,
            confirmedByUserId: actorUserId,
            confirmedAt: new Date(),
            isActive: false,
          },
          update: {
            description: row.description,
            aliases: row.aliases,
            relevanceTags: row.relevanceTags,
            searchText: [row.code, row.description, ...row.aliases]
              .join(" ")
              .toLocaleLowerCase(),
            tariffVersion: metadata.tariffVersion,
            sourceType: HsClassificationSourceType.NEPAL_CUSTOMS_TARIFF,
            sourceReference: metadata.sourceReference,
            confirmedByUserId: actorUserId,
            confirmedAt: new Date(),
            isActive: false,
          },
        });
      }
    });

    const stagedRowCount = await this.prisma.hsClassification.count({
      where: {
        scope: HsClassificationScope.PLATFORM,
        id: {
          startsWith: this.batchPrefix(importId),
        },
      },
    });

    return {
      importId,
      acceptedRows: normalized.length,
      stagedRowCount,
      expectedRowCount: metadata.expectedRowCount,
      status: "DRAFT",
    };
  }

  async finalizeImport(
    user: PlatformActor,
    importId: string,
    confirmed: boolean,
  ) {
    const actorUserId = this.requirePlatformActor(user);

    if (!confirmed) {
      throw new BadRequestException(
        "Confirm activation of the imported platform HS catalogue.",
      );
    }

    const metadata = await this.requireDraftImport(importId);
    const rows = await this.prisma.hsClassification.findMany({
      where: {
        scope: HsClassificationScope.PLATFORM,
        id: {
          startsWith: this.batchPrefix(importId),
        },
      },
      orderBy: {
        code: "asc",
      },
      select: {
        code: true,
        description: true,
        aliases: true,
        relevanceTags: true,
      },
    });

    if (rows.length !== metadata.expectedRowCount) {
      throw new ConflictException({
        code: "HS_TARIFF_IMPORT_ROW_COUNT_MISMATCH",
        expected: metadata.expectedRowCount,
        actual: rows.length,
        message:
          "The staged HS catalogue row count does not match the confirmed import file.",
      });
    }

    const actualHash = this.contentHash(rows);
    if (actualHash !== metadata.contentHash) {
      throw new ConflictException({
        code: "HS_TARIFF_IMPORT_HASH_MISMATCH",
        expected: metadata.contentHash,
        actual: actualHash,
        message:
          "The staged HS catalogue content hash does not match the confirmed import file.",
      });
    }

    const hospitalityRowCount = rows.filter((row) =>
      row.relevanceTags.includes("HOSPITALITY"),
    ).length;
    const now = new Date();

    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw<Array<{ acquired: number }>>(Prisma.sql`
        WITH advisory_lock AS (
          SELECT pg_advisory_xact_lock(hashtext('softzeno:platform-hs-catalogue-activate'))
        )
        SELECT 1::int AS "acquired"
        FROM advisory_lock
      `);

      await tx.hsClassification.updateMany({
        where: {
          scope: HsClassificationScope.PLATFORM,
          isActive: true,
        },
        data: {
          isActive: false,
        },
      });

      await tx.hsClassification.updateMany({
        where: {
          scope: HsClassificationScope.PLATFORM,
          id: {
            startsWith: this.batchPrefix(importId),
          },
        },
        data: {
          isActive: true,
          confirmedByUserId: actorUserId,
          confirmedAt: now,
        },
      });

      await tx.platformAuditLog.create({
        data: {
          actorUserId,
          action: "HS_TARIFF_IMPORT_ACTIVATED",
          entityType: "HsTariffImport",
          entityId: importId,
          description: `Platform HS tariff ${metadata.tariffVersion} activated with ${rows.length} rows.`,
          afterState: {
            ...metadata,
            status: "ACTIVE",
            rowCount: rows.length,
            hospitalityRowCount,
            activatedAt: now.toISOString(),
          } as unknown as Prisma.InputJsonValue,
          metadata: {
            ...metadata,
            status: "ACTIVE",
            rowCount: rows.length,
            hospitalityRowCount,
            activatedAt: now.toISOString(),
          } as unknown as Prisma.InputJsonValue,
        },
      });
    });

    return {
      importId,
      tariffVersion: metadata.tariffVersion,
      rowCount: rows.length,
      hospitalityRowCount,
      contentHash: actualHash,
      status: "ACTIVE",
      activatedAt: now.toISOString(),
    };
  }

  async cancelImport(user: PlatformActor, importId: string) {
    const actorUserId = this.requirePlatformActor(user);
    const metadata = await this.requireDraftImport(importId);

    const result = await this.prisma.$transaction(async (tx) => {
      const deleted = await tx.hsClassification.deleteMany({
        where: {
          scope: HsClassificationScope.PLATFORM,
          isActive: false,
          id: {
            startsWith: this.batchPrefix(importId),
          },
        },
      });

      await tx.platformAuditLog.create({
        data: {
          actorUserId,
          action: "HS_TARIFF_IMPORT_CANCELLED",
          entityType: "HsTariffImport",
          entityId: importId,
          description: `Platform HS tariff import ${metadata.tariffVersion} cancelled.`,
          metadata: {
            ...metadata,
            status: "CANCELLED",
            deletedStagedRows: deleted.count,
          } as unknown as Prisma.InputJsonValue,
        },
      });

      return deleted.count;
    });

    return {
      importId,
      deletedStagedRows: result,
      status: "CANCELLED",
    };
  }
}
