import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { CbmsSyncStatus, Prisma } from "@prisma/client";
import { createHash, randomUUID } from "crypto";
import { request as httpsRequest } from "https";
import { PrismaService } from "../../../database/prisma/prisma.service";
import {
  IrdCbmsAmbiguousNotReceivedDto,
  IrdCbmsTransmitDto,
} from "../dto/ird-query.dto";
import { CbmsCredentialVaultService } from "./cbms-credential-vault.service";
import {
  CBMS_OFFICIAL_ENDPOINTS,
  classifyCbmsOfficialCode,
  prepareCbmsOfficialRequest,
  type CbmsOfficialDocumentType,
} from "./cbms-official-contract";

type TransportActor = {
  userId: string;
  email: string;
  role: string;
  businessId?: string | null;
};

type TransportStateRow = {
  id: string;
  status: string;
  idempotencyKey: string | null;
  ambiguousSince: Date | null;
  lastAttemptAt: Date | null;
};

type IncompleteAttemptRow = {
  id: string;
  startedAt: Date;
};

const TRANSPORT_VERSION = "T2B2_OFFICIAL_HTTPS_V1";
const MAX_RESPONSE_BYTES = 64 * 1024;

@Injectable()
export class CbmsLiveTransportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly credentialVault:
      CbmsCredentialVaultService,
  ) {}

  private requireBusinessId(actor: TransportActor) {
    const businessId = String(actor.businessId ?? "").trim();
    if (!businessId) {
      throw new BadRequestException(
        "CBMS live transport requires a business account.",
      );
    }
    return businessId;
  }

  private responseSha256(value: unknown) {
    return createHash("sha256")
      .update(JSON.stringify(value))
      .digest("hex");
  }

  private requestSha256(value: unknown) {
    return createHash("sha256")
      .update(JSON.stringify(value))
      .digest("hex");
  }

  private ensureOfficialEndpoint(
    documentType: CbmsOfficialDocumentType,
    endpoint: string,
  ) {
    const expected =
      documentType === "BILL"
        ? CBMS_OFFICIAL_ENDPOINTS.BILL
        : CBMS_OFFICIAL_ENDPOINTS.BILL_RETURN;

    if (endpoint !== expected) {
      throw new ServiceUnavailableException(
        "CBMS transport endpoint does not match the certified official endpoint.",
      );
    }

    const parsed = new URL(endpoint);

    if (
      parsed.protocol !== "https:" ||
      parsed.hostname !== "cbapi.ird.gov.np" ||
      !["/api/bill", "/api/billreturn"].includes(
        parsed.pathname,
      )
    ) {
      throw new ServiceUnavailableException(
        "CBMS transport endpoint failed HTTPS/hostname/path validation.",
      );
    }

    return parsed;
  }

  private parseOfficialCode(rawBody: string) {
    const trimmed = rawBody.trim();

    if (/^\d{3}$/.test(trimmed)) {
      return Number(trimmed);
    }

    try {
      const parsed = JSON.parse(trimmed);

      if (
        typeof parsed === "number" &&
        Number.isInteger(parsed)
      ) {
        return parsed;
      }

      if (
        typeof parsed === "string" &&
        /^\d{3}$/.test(parsed.trim())
      ) {
        return Number(parsed.trim());
      }
    } catch {
      // A non-numeric response is intentionally treated as ambiguous.
    }

    return null;
  }

  private redactResponse(
    rawBody: string,
    credentials: {
      username: string;
      password: string;
    },
  ) {
    let redacted = rawBody.slice(0, 4096);

    for (const secret of [
      credentials.password,
      credentials.username,
    ]) {
      if (secret) {
        redacted = redacted.split(secret).join("[REDACTED]");
      }
    }

    return redacted;
  }

  private postJson(input: {
    endpoint: URL;
    payload: unknown;
    timeoutMs: number;
  }): Promise<{
    httpStatus: number;
    rawBody: string;
    durationMs: number;
  }> {
    const startedAt = Date.now();
    const body = Buffer.from(
      JSON.stringify(input.payload),
      "utf8",
    );

    return new Promise((resolve, reject) => {
      const req = httpsRequest(
        input.endpoint,
        {
          method: "POST",
          headers: {
            Accept: "application/json",
            "Content-Type": "application/json",
            "Content-Length": body.length,
            "User-Agent":
              "Softzeno-CBMS-T2B2-Official-Transport",
          },
          rejectUnauthorized: true,
        },
        (res) => {
          const chunks: Buffer[] = [];
          let receivedBytes = 0;

          res.on("data", (chunk: Buffer | string) => {
            const buffer = Buffer.isBuffer(chunk)
              ? chunk
              : Buffer.from(chunk);

            receivedBytes += buffer.length;

            if (receivedBytes > MAX_RESPONSE_BYTES) {
              req.destroy(
                new Error(
                  "CBMS response exceeded the controlled response-size limit.",
                ),
              );
              return;
            }

            chunks.push(buffer);
          });

          res.on("end", () => {
            resolve({
              httpStatus: Number(res.statusCode ?? 0),
              rawBody: Buffer.concat(chunks).toString(
                "utf8",
              ),
              durationMs: Date.now() - startedAt,
            });
          });
        },
      );

      req.setTimeout(input.timeoutMs, () => {
        req.destroy(
          new Error(
            `CBMS transport timed out after ${input.timeoutMs} ms.`,
          ),
        );
      });

      req.on("error", (error) => {
        reject({
          error:
            error instanceof Error
              ? error
              : new Error("CBMS transport failed."),
          durationMs: Date.now() - startedAt,
        });
      });

      req.write(body);
      req.end();
    });
  }

  private async findQueueRecord(
    businessId: string,
    logId: string,
    selectedOutletId?: string | null,
  ) {
    const log = await this.prisma.cbmsSyncLog.findFirst({
      where: {
        id: logId,
        businessId,
        ...(selectedOutletId
          ? {
              taxInvoice: {
                businessDay: {
                  is: {
                    outletId: selectedOutletId,
                  },
                },
              },
            }
          : {}),
      },
      include: {
        taxInvoice: {
          include: {
            businessDay: {
              include: {
                outlet: {
                  select: {
                    id: true,
                    timezone: true,
                  },
                },
              },
            },
          },
        },
      },
    });

    if (!log) {
      throw new NotFoundException(
        "CBMS queue record was not found for this business/outlet.",
      );
    }

    return log;
  }

  private async prepareAttempt(input: {
    businessId: string;
    logId: string;
    actor: TransportActor;
    prepared: ReturnType<
      typeof prepareCbmsOfficialRequest
    >;
    reason: string;
  }) {
    const requestEvidence = {
      endpoint: input.prepared.endpoint,
      idempotencyKey:
        input.prepared.idempotencyKey,
      documentType:
        input.prepared.documentType,
      documentDateAuthority:
        input.prepared.documentDateAuthority,
      payload:
        input.prepared.sanitizedPayload,
    };
    const requestSha256 =
      this.requestSha256(requestEvidence);
    const attemptId = randomUUID();

    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw(Prisma.sql`
        SELECT "id"
        FROM "CbmsSyncLog"
        WHERE "id" = ${input.logId}
          AND "businessId" = ${input.businessId}
        FOR UPDATE
      `);

      const stateRows =
        await tx.$queryRaw<TransportStateRow[]>(
          Prisma.sql`
            SELECT
              "id",
              "status"::text AS "status",
              "idempotencyKey",
              "ambiguousSince",
              "lastAttemptAt"
            FROM "CbmsSyncLog"
            WHERE "id" = ${input.logId}
              AND "businessId" = ${input.businessId}
            LIMIT 1
          `,
        );

      const state = stateRows[0];
      if (!state) {
        throw new NotFoundException(
          "CBMS queue record disappeared before transport preparation.",
        );
      }

      if (
        state.status === CbmsSyncStatus.SUCCESS ||
        state.status ===
          CbmsSyncStatus.MANUALLY_VERIFIED
      ) {
        throw new BadRequestException(
          "Officially successful or manually verified CBMS records cannot be transmitted again.",
        );
      }

      if (state.ambiguousSince) {
        throw new ConflictException(
          "This CBMS record has an unresolved ambiguous/lost-response state. Reconcile it against IRD before any retransmission.",
        );
      }

      const incomplete =
        await tx.$queryRaw<
          IncompleteAttemptRow[]
        >(Prisma.sql`
          SELECT
            "id",
            "startedAt"
          FROM "CbmsSubmissionAttempt"
          WHERE "cbmsSyncLogId" = ${input.logId}
            AND "completedAt" IS NULL
            AND "outcome" =
              CAST('PREPARED' AS "CbmsSubmissionAttemptOutcome")
          ORDER BY "startedAt" DESC
          LIMIT 1
        `);

      if (incomplete[0]) {
        throw new ConflictException(
          "A CBMS submission attempt is already in progress or ended without a recorded response. Reconcile that attempt before retrying.",
        );
      }

      if (
        state.idempotencyKey &&
        state.idempotencyKey !==
          input.prepared.idempotencyKey
      ) {
        throw new ConflictException(
          "The persisted CBMS idempotency identity does not match the immutable document identity.",
        );
      }

      const attemptNumberRows =
        await tx.$queryRaw<
          Array<{ nextAttemptNumber: number }>
        >(Prisma.sql`
          SELECT
            COALESCE(MAX("attemptNumber"), 0) + 1
              AS "nextAttemptNumber"
          FROM "CbmsSubmissionAttempt"
          WHERE "cbmsSyncLogId" = ${input.logId}
        `);

      const attemptNumber = Number(
        attemptNumberRows[0]
          ?.nextAttemptNumber ?? 1,
      );

      await tx.$executeRaw(Prisma.sql`
        UPDATE "CbmsSyncLog"
        SET
          "officialDocumentType" =
            CAST(
              ${input.prepared.documentType}
              AS "CbmsOfficialDocumentType"
            ),
          "idempotencyKey" =
            ${input.prepared.idempotencyKey},
          "lastAttemptAt" = CURRENT_TIMESTAMP,
          "transportVersion" =
            ${TRANSPORT_VERSION},
          "nextRetryAt" = NULL
        WHERE "id" = ${input.logId}
          AND "businessId" = ${input.businessId}
      `);

      await tx.$executeRaw(Prisma.sql`
        INSERT INTO "CbmsSubmissionAttempt" (
          "id",
          "businessId",
          "cbmsSyncLogId",
          "attemptNumber",
          "documentType",
          "endpoint",
          "idempotencyKey",
          "requestSha256",
          "sanitizedRequestPayload",
          "startedAt",
          "outcome",
          "createdAt",
          "initiatedByUserId",
          "initiatedByEmail",
          "initiatedByRole",
          "documentDateAuthorityVersion",
          "officialFiscalYear"
        )
        VALUES (
          ${attemptId},
          ${input.businessId},
          ${input.logId},
          ${attemptNumber},
          CAST(
            ${input.prepared.documentType}
            AS "CbmsOfficialDocumentType"
          ),
          ${input.prepared.endpoint},
          ${input.prepared.idempotencyKey},
          ${requestSha256},
          CAST(
            ${JSON.stringify(
              input.prepared.sanitizedPayload,
            )}
            AS jsonb
          ),
          CURRENT_TIMESTAMP,
          CAST(
            'PREPARED'
            AS "CbmsSubmissionAttemptOutcome"
          ),
          CURRENT_TIMESTAMP,
          ${input.actor.userId || null},
          ${input.actor.email || null},
          ${input.actor.role || null},
          ${input.prepared.documentDateAuthority.authorityVersion},
          ${String(
            input.prepared.sanitizedPayload
              .fiscal_year,
          )}
        )
      `);

      return {
        attemptId,
        attemptNumber,
        requestSha256,
        reason: input.reason,
      };
    });
  }

  private async completeAttempt(input: {
    businessId: string;
    logId: string;
    attemptId: string;
    outcome:
      | "ACCEPTED"
      | "REJECTED"
      | "AMBIGUOUS";
    httpStatus: number | null;
    officialCode: number | null;
    responsePayload: Record<string, unknown>;
    durationMs: number;
    lastError: string | null;
    retryable: boolean;
  }) {
    const responseSha256 =
      this.responseSha256(input.responsePayload);
    const completedAt = new Date();

    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw(Prisma.sql`
        UPDATE "CbmsSubmissionAttempt"
        SET
          "completedAt" = ${completedAt},
          "httpStatus" = ${input.httpStatus},
          "officialResponseCode" =
            ${input.officialCode},
          "outcome" =
            CAST(
              ${input.outcome}
              AS "CbmsSubmissionAttemptOutcome"
            ),
          "responsePayload" =
            CAST(
              ${JSON.stringify(
                input.responsePayload,
              )}
              AS jsonb
            ),
          "transportError" =
            ${input.lastError},
          "responseSha256" =
            ${responseSha256},
          "durationMs" =
            ${Math.max(
              0,
              Math.round(input.durationMs),
            )}
        WHERE "id" = ${input.attemptId}
          AND "businessId" = ${input.businessId}
          AND "cbmsSyncLogId" = ${input.logId}
      `);

      if (input.outcome === "ACCEPTED") {
        await tx.$executeRaw(Prisma.sql`
          UPDATE "CbmsSyncLog"
          SET
            "status" =
              CAST(
                'SUCCESS'
                AS "CbmsSyncStatus"
              ),
            "responsePayload" =
              CAST(
                ${JSON.stringify(
                  input.responsePayload,
                )}
                AS jsonb
              ),
            "officialResponseCode" =
              ${input.officialCode},
            "officialExternalReference" = NULL,
            "lastError" = NULL,
            "syncedAt" = ${completedAt},
            "ambiguousSince" = NULL,
            "nextRetryAt" = NULL,
            "lastLifecycleAction" =
              'OFFICIAL_TRANSPORT_ACCEPTED',
            "lastLifecycleReason" =
              'Official IRD CBMS response code 200.',
            "lastLifecycleAt" =
              ${completedAt}
          WHERE "id" = ${input.logId}
            AND "businessId" = ${input.businessId}
        `);

        await tx.$executeRaw(Prisma.sql`
          UPDATE "CbmsConnectionCredential"
          SET
            "lastUsedAt" = ${completedAt},
            "updatedAt" = ${completedAt}
          WHERE "businessId" = ${input.businessId}
        `);

        return;
      }

      if (input.outcome === "AMBIGUOUS") {
        await tx.$executeRaw(Prisma.sql`
          UPDATE "CbmsSyncLog"
          SET
            "status" =
              CAST(
                'FAILED'
                AS "CbmsSyncStatus"
              ),
            "responsePayload" =
              CAST(
                ${JSON.stringify(
                  input.responsePayload,
                )}
                AS jsonb
              ),
            "officialResponseCode" =
              ${input.officialCode},
            "lastError" =
              ${input.lastError},
            "syncedAt" = NULL,
            "ambiguousSince" =
              ${completedAt},
            "nextRetryAt" = NULL,
            "lastLifecycleAction" =
              'OFFICIAL_TRANSPORT_AMBIGUOUS',
            "lastLifecycleReason" =
              ${input.lastError},
            "lastLifecycleAt" =
              ${completedAt}
          WHERE "id" = ${input.logId}
            AND "businessId" = ${input.businessId}
        `);

        return;
      }

      await tx.$executeRaw(Prisma.sql`
        UPDATE "CbmsSyncLog"
        SET
          "status" =
            CAST(
              'FAILED'
              AS "CbmsSyncStatus"
            ),
          "responsePayload" =
            CAST(
              ${JSON.stringify(
                input.responsePayload,
              )}
              AS jsonb
            ),
          "officialResponseCode" =
            ${input.officialCode},
          "lastError" =
            ${input.lastError},
          "syncedAt" = NULL,
          "ambiguousSince" = NULL,
          "nextRetryAt" = NULL,
          "lastLifecycleAction" =
            ${input.retryable
              ? "OFFICIAL_TRANSPORT_REJECTED_RETRY_ELIGIBLE"
              : "OFFICIAL_TRANSPORT_REJECTED"},
          "lastLifecycleReason" =
            ${input.lastError},
          "lastLifecycleAt" =
            ${completedAt}
        WHERE "id" = ${input.logId}
          AND "businessId" = ${input.businessId}
      `);
    });

    return responseSha256;
  }

  async transmit(
    actor: TransportActor,
    logId: string,
    dto: IrdCbmsTransmitDto,
    selectedOutletId?: string | null,
  ) {
    const businessId =
      this.requireBusinessId(actor);

    if (
      dto.confirmText !==
      "TRANSMIT_TO_IRD_CBMS"
    ) {
      throw new BadRequestException(
        "Explicit IRD CBMS transmission confirmation is required.",
      );
    }

    const reason = String(dto.reason ?? "").trim();
    const log = await this.findQueueRecord(
      businessId,
      logId,
      selectedOutletId,
    );

    if (!log.requestPayload) {
      throw new BadRequestException(
        "CBMS queue record has no immutable/local request payload.",
      );
    }

    const timezone =
      log.taxInvoice.businessDay?.outlet
        ?.timezone;

    if (!timezone) {
      throw new BadRequestException(
        "CBMS live transmission requires an invoice business-day/outlet timezone.",
      );
    }

    const credentials =
      await this.credentialVault.resolveLiveCredentialsForTransport(
        businessId,
      );

    const prepared =
      prepareCbmsOfficialRequest({
        businessId,
        sourcePayload:
          log.requestPayload as Record<
            string,
            unknown
          >,
        credentials: {
          username: credentials.username,
          password: credentials.password,
          sellerPan: credentials.sellerPan,
        },
        sourceTimezone: timezone,
        clientDateTimeIso:
          new Date().toISOString(),
      });

    const endpoint =
      this.ensureOfficialEndpoint(
        prepared.documentType,
        prepared.endpoint,
      );

    const attempt = await this.prepareAttempt({
      businessId,
      logId,
      actor,
      prepared,
      reason,
    });

    try {
      const response = await this.postJson({
        endpoint,
        payload: prepared.payload,
        timeoutMs:
          credentials.transportTimeoutMs,
      });

      const rawBody = this.redactResponse(
        response.rawBody,
        credentials,
      );
      const officialCode =
        this.parseOfficialCode(rawBody);

      if (officialCode === null) {
        const responsePayload = {
          transportVersion: TRANSPORT_VERSION,
          httpStatus: response.httpStatus,
          officialCode: null,
          rawBody,
          interpretation:
            "AMBIGUOUS_NON_NUMERIC_IRD_RESPONSE",
          automaticRetryPerformed: false,
        };

        await this.completeAttempt({
          businessId,
          logId,
          attemptId: attempt.attemptId,
          outcome: "AMBIGUOUS",
          httpStatus: response.httpStatus,
          officialCode: null,
          responsePayload,
          durationMs: response.durationMs,
          lastError:
            "IRD response did not contain a documented numeric CBMS response code. Manual reconciliation is required before retry.",
          retryable: false,
        });

        return {
          status: "AMBIGUOUS",
          queueStatus: "FAILED",
          attemptNumber:
            attempt.attemptNumber,
          automaticRetryPerformed: false,
          manualReconciliationRequired: true,
        };
      }

      const classification =
        classifyCbmsOfficialCode(
          prepared.documentType,
          officialCode,
        );

      const transportHttpAccepted =
        response.httpStatus >= 200 &&
        response.httpStatus < 300;

      const safeAccepted =
        transportHttpAccepted &&
        classification.safeAutomaticSuccess;

      const outcome = safeAccepted
        ? "ACCEPTED"
        : classification.outcome ===
            "AMBIGUOUS" ||
          (classification.safeAutomaticSuccess &&
            !transportHttpAccepted)
          ? "AMBIGUOUS"
          : "REJECTED";

      const responsePayload = {
        transportVersion: TRANSPORT_VERSION,
        httpStatus: response.httpStatus,
        officialCode,
        officialClassification:
          classification.reason,
        rawBody,
        automaticRetryPerformed: false,
      };

      const lastError =
        outcome === "ACCEPTED"
          ? null
          : outcome === "AMBIGUOUS"
            ? `IRD CBMS response requires reconciliation: ${classification.reason}.`
            : `IRD CBMS rejected the submission: ${classification.reason}.`;

      await this.completeAttempt({
        businessId,
        logId,
        attemptId: attempt.attemptId,
        outcome,
        httpStatus: response.httpStatus,
        officialCode,
        responsePayload,
        durationMs: response.durationMs,
        lastError,
        retryable:
          classification.retryable &&
          outcome === "REJECTED",
      });

      return {
        status: outcome,
        queueStatus:
          outcome === "ACCEPTED"
            ? "SUCCESS"
            : "FAILED",
        attemptNumber:
          attempt.attemptNumber,
        officialCode,
        officialClassification:
          classification.reason,
        retryEligible:
          classification.retryable &&
          outcome === "REJECTED",
        automaticRetryPerformed: false,
        manualReconciliationRequired:
          outcome === "AMBIGUOUS",
      };
    } catch (caught) {
      const wrapped = caught as {
        error?: Error;
        durationMs?: number;
      };
      const error =
        wrapped?.error instanceof Error
          ? wrapped.error
          : caught instanceof Error
            ? caught
            : new Error(
                "CBMS transport failed without a documented response.",
              );
      const durationMs =
        Number(wrapped?.durationMs ?? 0);

      const responsePayload = {
        transportVersion: TRANSPORT_VERSION,
        httpStatus: null,
        officialCode: null,
        transportError: error.message,
        automaticRetryPerformed: false,
        interpretation:
          "AMBIGUOUS_TRANSPORT_OR_LOST_RESPONSE",
      };

      await this.completeAttempt({
        businessId,
        logId,
        attemptId: attempt.attemptId,
        outcome: "AMBIGUOUS",
        httpStatus: null,
        officialCode: null,
        responsePayload,
        durationMs,
        lastError:
          "CBMS transport ended without a verifiable official response. The request may have reached IRD; manual reconciliation is required before retry.",
        retryable: false,
      });

      return {
        status: "AMBIGUOUS",
        queueStatus: "FAILED",
        attemptNumber:
          attempt.attemptNumber,
        automaticRetryPerformed: false,
        manualReconciliationRequired: true,
        error:
          "No verifiable IRD response was received.",
      };
    }
  }

  async resolveAmbiguousAsNotReceived(
    actor: TransportActor,
    logId: string,
    dto: IrdCbmsAmbiguousNotReceivedDto,
    selectedOutletId?: string | null,
  ) {
    const businessId =
      this.requireBusinessId(actor);

    if (
      dto.confirmText !==
      "CONFIRM_NOT_RECEIVED_BY_IRD"
    ) {
      throw new BadRequestException(
        "Explicit IRD non-receipt confirmation is required.",
      );
    }

    await this.findQueueRecord(
      businessId,
      logId,
      selectedOutletId,
    );

    const actedAt = new Date();
    const reason = String(dto.reason ?? "").trim();
    const reference = String(
      dto.reference ?? "",
    ).trim();
    const evidenceSource = String(
      dto.evidenceSource ?? "",
    ).trim();
    const evidenceNote =
      String(dto.evidenceNote ?? "").trim() ||
      null;

    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw(Prisma.sql`
        SELECT "id"
        FROM "CbmsSyncLog"
        WHERE "id" = ${logId}
          AND "businessId" = ${businessId}
        FOR UPDATE
      `);

      const states =
        await tx.$queryRaw<
          TransportStateRow[]
        >(Prisma.sql`
          SELECT
            "id",
            "status"::text AS "status",
            "idempotencyKey",
            "ambiguousSince",
            "lastAttemptAt"
          FROM "CbmsSyncLog"
          WHERE "id" = ${logId}
            AND "businessId" = ${businessId}
          LIMIT 1
        `);

      const state = states[0];

      if (!state?.ambiguousSince) {
        throw new BadRequestException(
          "This CBMS record does not have an unresolved ambiguous transport state.",
        );
      }

      await tx.$executeRaw(Prisma.sql`
        UPDATE "CbmsSyncLog"
        SET
          "status" =
            CAST(
              'PENDING'
              AS "CbmsSyncStatus"
            ),
          "ambiguousSince" = NULL,
          "officialResponseCode" = NULL,
          "lastError" = NULL,
          "syncedAt" = NULL,
          "retryCount" =
            "retryCount" + 1,
          "lastLifecycleAction" =
            'AMBIGUITY_CONFIRMED_NOT_RECEIVED',
          "lastLifecycleReason" =
            ${reason},
          "lastLifecycleAt" =
            ${actedAt},
          "lastLifecycleByUserId" =
            ${actor.userId || null},
          "lastLifecycleByEmail" =
            ${actor.email || null}
        WHERE "id" = ${logId}
          AND "businessId" = ${businessId}
      `);

      await tx.$executeRaw(Prisma.sql`
        INSERT INTO "AuditLog" (
          "id",
          "businessId",
          "userId",
          "action",
          "entityType",
          "entityId",
          "description",
          "metadata",
          "createdAt"
        )
        VALUES (
          ${randomUUID()},
          ${businessId},
          ${actor.userId || null},
          CAST(
            'CBMS_AMBIGUITY_RESOLVED_NOT_RECEIVED'
            AS "AuditAction"
          ),
          'CbmsSyncLog',
          ${logId},
          'CBMS ambiguous/lost-response state resolved as not received after external verification.',
          CAST(
            ${JSON.stringify({
              reason,
              reference,
              evidenceSource,
              evidenceNote,
              confirmedNotReceived: true,
              automaticRetryPerformed: false,
              actorEmail: actor.email,
              actorRole: actor.role,
            })}
            AS jsonb
          ),
          ${actedAt}
        )
      `);
    });

    return {
      status: "PENDING",
      ambiguityResolved: true,
      confirmedNotReceivedByIrd: true,
      automaticRetryPerformed: false,
      nextAction:
        "A separate explicit transmit action is required.",
    };
  }
}