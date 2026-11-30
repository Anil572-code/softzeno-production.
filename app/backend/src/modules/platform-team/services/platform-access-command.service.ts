import {
  BadRequestException,
  ConflictException,
  Injectable,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { createHash } from "crypto";
import { PrismaService } from "../../../database/prisma/prisma.service";

export type PlatformTeamActor = {
  userId: string;
  email: string;
  role: string;
  businessId: string | null;
  platformMembership?: {
    id: string;
    reference: string;
    role: string;
    status: string;
    accessExpiresAt: Date | string | null;
    securityVersion: number;
    version: number;
  } | null;
};

export type PlatformAccessCommandLinks = {
  targetUserId?: string | null;
  targetMembershipId?: string | null;
};

const MAX_IDEMPOTENCY_KEY_LENGTH = 160;

@Injectable()
export class PlatformAccessCommandService {
  constructor(private readonly prisma: PrismaService) {}

  async execute<T>(input: {
    actor: PlatformTeamActor;
    idempotencyKeyHeader?: string;
    action: string;
    links?: PlatformAccessCommandLinks;
    payload: Record<string, unknown>;
    handler: (tx: Prisma.TransactionClient) => Promise<T>;
  }): Promise<T> {
    const idempotencyKey = this.requireIdempotencyKey(
      input.idempotencyKeyHeader,
    );
    const requestFingerprint = this.fingerprintPayload({
      action: input.action,
      actorUserId: input.actor.userId,
      links: input.links ?? {},
      payload: input.payload,
    });

    const replay = await this.prisma.platformAccessCommandReceipt.findUnique({
      where: { idempotencyKey },
      select: {
        actorUserId: true,
        requestFingerprint: true,
        response: true,
      },
    });

    if (replay) {
      this.assertReplayMatches(
        replay,
        input.actor.userId,
        requestFingerprint,
      );
      return replay.response as unknown as T;
    }

    return this.prisma.$transaction(
      async (tx) => {
        const transactionReplay =
          await tx.platformAccessCommandReceipt.findUnique({
            where: { idempotencyKey },
            select: {
              actorUserId: true,
              requestFingerprint: true,
              response: true,
            },
          });

        if (transactionReplay) {
          this.assertReplayMatches(
            transactionReplay,
            input.actor.userId,
            requestFingerprint,
          );
          return transactionReplay.response as unknown as T;
        }

        const response = await input.handler(tx);
        const serializableResponse = JSON.parse(
          JSON.stringify(response),
        ) as Prisma.InputJsonValue;

        await tx.platformAccessCommandReceipt.create({
          data: {
            idempotencyKey,
            requestFingerprint,
            action: input.action,
            actorUserId: input.actor.userId,
            targetUserId: input.links?.targetUserId ?? null,
            targetMembershipId:
              input.links?.targetMembershipId ?? null,
            response: serializableResponse,
          },
        });

        return response;
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        timeout: 20_000,
      },
    );
  }

  requireIdempotencyKey(value?: string) {
    const key = String(value || "").trim();

    if (!key) {
      throw new BadRequestException(
        "An idempotency-key header is required.",
      );
    }

    if (key.length > MAX_IDEMPOTENCY_KEY_LENGTH) {
      throw new BadRequestException(
        `The idempotency key must not exceed ${MAX_IDEMPOTENCY_KEY_LENGTH} characters.`,
      );
    }

    return key;
  }

  fingerprintPayload(payload: Record<string, unknown>) {
    return createHash("sha256")
      .update(JSON.stringify(payload))
      .digest("hex");
  }

  assertReplayMatches(
    replay: {
      actorUserId: string | null;
      requestFingerprint: string;
    },
    actorUserId: string,
    requestFingerprint: string,
  ) {
    if (
      replay.actorUserId !== actorUserId ||
      replay.requestFingerprint !== requestFingerprint
    ) {
      throw new ConflictException({
        code: "IDEMPOTENCY_KEY_REUSED",
        message:
          "This idempotency key was already used for a different platform-access request.",
      });
    }
  }
}
