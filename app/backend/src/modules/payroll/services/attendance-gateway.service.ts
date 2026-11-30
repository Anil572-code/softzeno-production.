import {
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import {
  Prisma,
  WorkforceAttendanceDeviceStatus,
  WorkforceAttendanceDeviceType,
  WorkforceAttendancePunchDirection,
  WorkforceAttendancePunchResolution,
  WorkforceAttendancePunchSource,
  WorkforceBiometricMappingStatus,
} from '@prisma/client';
import {
  createHash,
  randomUUID,
  timingSafeEqual,
} from 'crypto';
import { PrismaService } from '../../../database/prisma/prisma.service';
import {
  AttendanceGatewayHeartbeatDto,
  AttendanceGatewayPunchBatchDto,
  AttendanceGatewayPunchEventDto,
} from '../dto/payroll.dto';

@Injectable()
export class AttendanceGatewayService {
  constructor(
    private readonly prisma: PrismaService,
  ) {}

  private cleanText(
    value: unknown,
    maxLength: number,
  ) {
    return String(value ?? '')
      .trim()
      .slice(0, maxLength);
  }

  private secretHash(
    secret: string,
  ) {
    return createHash('sha256')
      .update(secret)
      .digest('hex');
  }

  private secureEqualHex(
    left: string,
    right: string,
  ) {
    try {
      const leftBuffer =
        Buffer.from(left, 'hex');

      const rightBuffer =
        Buffer.from(right, 'hex');

      return (
        leftBuffer.length > 0 &&
        leftBuffer.length ===
          rightBuffer.length &&
        timingSafeEqual(
          leftBuffer,
          rightBuffer,
        )
      );
    } catch {
      return false;
    }
  }

  private stableJson(
    value: unknown,
  ): string {
    if (
      value === null ||
      typeof value !== 'object'
    ) {
      return JSON.stringify(value);
    }

    if (Array.isArray(value)) {
      return `[${value
        .map((item) =>
          this.stableJson(item),
        )
        .join(',')}]`;
    }

    const record =
      value as Record<
        string,
        unknown
      >;

    const keys =
      Object.keys(record).sort();

    return `{${keys
      .map(
        (key) =>
          `${JSON.stringify(
            key,
          )}:${this.stableJson(
            record[key],
          )}`,
      )
      .join(',')}}`;
  }

  private async authenticate(
    db:
      | Prisma.TransactionClient
      | PrismaService,
    deviceId?: string,
    deviceSecret?: string,
  ) {
    const cleanId =
      this.cleanText(
        deviceId,
        80,
      );

    const cleanSecret =
      this.cleanText(
        deviceSecret,
        300,
      );

    if (
      !cleanId ||
      !cleanSecret
    ) {
      throw new UnauthorizedException(
        'Attendance gateway credentials are required.',
      );
    }

    const device =
      await db.workforceAttendanceDevice.findUnique({
        where: {
          id: cleanId,
        },
      });

    const suppliedHash =
      this.secretHash(
        cleanSecret,
      );

    if (
      !device ||
      device.type !==
        WorkforceAttendanceDeviceType.BIOMETRIC_GATEWAY ||
      device.status !==
        WorkforceAttendanceDeviceStatus.ACTIVE ||
      !device.gatewaySecretHash ||
      !this.secureEqualHex(
        device.gatewaySecretHash,
        suppliedHash,
      )
    ) {
      throw new UnauthorizedException(
        'Invalid attendance gateway credentials.',
      );
    }

    return device;
  }

  async heartbeat(
    deviceId: string | undefined,
    deviceSecret: string | undefined,
    dto:
      AttendanceGatewayHeartbeatDto,
  ) {
    const now = new Date();

    const device =
      await this.authenticate(
        this.prisma,
        deviceId,
        deviceSecret,
      );

    const updated =
      await this.prisma.workforceAttendanceDevice.update({
        where: {
          id: device.id,
        },
        data: {
          lastSeenAt: now,
          gatewayLastAuthenticatedAt:
            now,
          gatewayAgentVersion:
            this.cleanText(
              dto.agentVersion,
              80,
            ) || null,
          gatewayMachineName:
            this.cleanText(
              dto.machineName,
              160,
            ) || null,
        },
        select: {
          id: true,
          code: true,
          name: true,
          businessId: true,
          outletId: true,
          status: true,
          clockSkewToleranceSeconds:
            true,
          lastSeenAt: true,
          gatewayLastAuthenticatedAt:
            true,
        },
      });

    return {
      authenticated: true,
      device: updated,
      serverTime:
        now.toISOString(),
      ingestion: {
        maxBatchEvents: 200,
        exactReplaySafe: true,
        conflictingReplayRejected: true,
        attendanceMutation: false,
      },
    };
  }

  private eventFingerprint(
    businessId: string,
    deviceId: string,
    event:
      AttendanceGatewayPunchEventDto,
  ) {
    return createHash('sha256')
      .update(
        this.stableJson({
          authority:
            'P1E-C',
          source:
            WorkforceAttendancePunchSource.DEVICE_GATEWAY,
          businessId,
          deviceId,
          externalEventId:
            event.externalEventId,
          externalTemplateId:
            event.externalTemplateId,
          direction:
            event.direction,
          capturedAt:
            new Date(
              event.capturedAt,
            ).toISOString(),
          rawPayload:
            event.rawPayload ??
            null,
        }),
      )
      .digest('hex');
  }

  async ingestBatch(
    deviceId: string | undefined,
    deviceSecret: string | undefined,
    dto:
      AttendanceGatewayPunchBatchDto,
  ) {
    const batchId =
      this.cleanText(
        dto.batchId,
        120,
      );

    const now = new Date();

    return this.prisma.$transaction(
      async (
        tx:
          Prisma.TransactionClient,
      ) => {
        const device =
          await this.authenticate(
            tx,
            deviceId,
            deviceSecret,
          );

        const lockKey =
          `SOFTZENO:ATTENDANCE_GATEWAY_INGRESS:${device.businessId}:${device.id}`;

        await tx.$executeRaw(
          Prisma.sql`
            SELECT pg_advisory_xact_lock(
              hashtext(${lockKey})
            )
          `,
        );

        const results:
          Array<{
            externalEventId:
              string;
            sequence: number;
            duplicateReplay:
              boolean;
            punchId: string;
            resolution:
              WorkforceAttendancePunchResolution;
          }> = [];

        let acceptedCount = 0;
        let duplicateCount = 0;

        const byResolution:
          Record<
            string,
            number
          > = {};

        const orderedEvents =
          [...dto.events].sort(
            (
              left,
              right,
            ) =>
              left.sequence -
              right.sequence,
          );

        for (
          const event of
          orderedEvents
        ) {
          const externalEventId =
            this.cleanText(
              event.externalEventId,
              160,
            );

          const externalTemplateId =
            this.cleanText(
              event.externalTemplateId,
              120,
            );

          const capturedAt =
            new Date(
              event.capturedAt,
            );

          const payloadFingerprint =
            this.eventFingerprint(
              device.businessId,
              device.id,
              {
                ...event,
                externalEventId,
                externalTemplateId,
              },
            );

          const existing =
            await tx.workforceAttendancePunch.findFirst({
              where: {
                businessId:
                  device.businessId,
                deviceId:
                  device.id,
                externalEventId,
              },
            });

          if (existing) {
            if (
              existing.payloadFingerprint !==
              payloadFingerprint
            ) {
              throw new ConflictException(
                `Gateway event ${externalEventId} was replayed with different evidence. The entire batch was rejected.`,
              );
            }

            duplicateCount += 1;

            byResolution[
              existing.resolution
            ] =
              (byResolution[
                existing.resolution
              ] ?? 0) + 1;

            results.push({
              externalEventId,
              sequence:
                event.sequence,
              duplicateReplay:
                true,
              punchId:
                existing.id,
              resolution:
                existing.resolution,
            });

            continue;
          }

          const mapping =
            await tx.workforceBiometricMapping.findFirst({
              where: {
                businessId:
                  device.businessId,
                deviceId:
                  device.id,
                externalTemplateId,
              },
              include: {
                employee: {
                  select: {
                    id: true,
                    status: true,
                  },
                },
              },
            });

          const receivedAt =
            new Date();

          const clockSkewSeconds =
            Math.round(
              Math.abs(
                receivedAt.getTime() -
                  capturedAt.getTime(),
              ) / 1000,
            );

          let resolution:
            WorkforceAttendancePunchResolution;

          if (!mapping) {
            resolution =
              WorkforceAttendancePunchResolution.UNMAPPED;
          } else if (
            mapping.status !==
            WorkforceBiometricMappingStatus.ACTIVE
          ) {
            resolution =
              WorkforceAttendancePunchResolution.MAPPING_INACTIVE;
          } else if (
            mapping.employee.status !==
            'ACTIVE'
          ) {
            resolution =
              WorkforceAttendancePunchResolution.EMPLOYEE_INACTIVE;
          } else if (
            clockSkewSeconds >
            device.clockSkewToleranceSeconds
          ) {
            resolution =
              WorkforceAttendancePunchResolution.CLOCK_SKEW_EXCEEDED;
          } else {
            resolution =
              WorkforceAttendancePunchResolution.MAPPED;
          }

          const punch =
            await tx.workforceAttendancePunch.create({
              data: {
                id:
                  randomUUID(),
                businessId:
                  device.businessId,
                outletId:
                  device.outletId,
                deviceId:
                  device.id,
                mappingId:
                  mapping?.id ??
                  undefined,
                employeeId:
                  mapping?.employeeId ??
                  undefined,
                externalEventId,
                externalTemplateId,
                direction:
                  event.direction as
                    WorkforceAttendancePunchDirection,
                source:
                  WorkforceAttendancePunchSource.DEVICE_GATEWAY,
                resolution,
                capturedAt,
                receivedAt,
                clockSkewSeconds,
                payloadFingerprint,
                rawPayload: {
                  gateway: {
                    authority:
                      'P1E-C',
                    batchId,
                    sequence:
                      event.sequence,
                    agentVersion:
                      this.cleanText(
                        dto.agentVersion,
                        80,
                      ) || null,
                    machineName:
                      this.cleanText(
                        dto.machineName,
                        160,
                      ) || null,
                  },
                  payload:
                    event.rawPayload ??
                    null,
                } as
                  Prisma.InputJsonValue,
                createdByUserId:
                  null,
              },
            });

          acceptedCount += 1;

          byResolution[
            resolution
          ] =
            (byResolution[
              resolution
            ] ?? 0) + 1;

          results.push({
            externalEventId,
            sequence:
              event.sequence,
            duplicateReplay:
              false,
            punchId:
              punch.id,
            resolution,
          });
        }

        await tx.workforceAttendanceDevice.update({
          where: {
            id: device.id,
          },
          data: {
            lastSeenAt: now,
            gatewayLastAuthenticatedAt:
              now,
            gatewayAgentVersion:
              this.cleanText(
                dto.agentVersion,
                80,
              ) || null,
            gatewayMachineName:
              this.cleanText(
                dto.machineName,
                160,
              ) || null,
          },
        });

        return {
          batchId,
          deviceId:
            device.id,
          acceptedCount,
          duplicateCount,
          eventCount:
            dto.events.length,
          byResolution,
          results,
          serverTime:
            now.toISOString(),
          replay: {
            exactReplaySafe:
              true,
            conflictingReplayRejected:
              true,
            entireBatchAtomic:
              true,
          },
          authority: {
            rawPunchEvidenceImmutable:
              true,
            attendanceMutation:
              false,
            payrollMutation:
              false,
          },
        };
      },
      {
        maxWait: 10000,
        timeout: 60000,
        isolationLevel:
          Prisma.TransactionIsolationLevel.Serializable,
      },
    );
  }
}
