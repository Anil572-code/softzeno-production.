import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  ServiceUnavailableException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  randomUUID,
} from "crypto";
import { getRuntimeEnvironment } from "../../../config/environment";
import { cbmsOfficialDocumentDateAuthoritySummary } from "../../../common/utils/fiscal-year.util";
import { PrismaService } from "../../../database/prisma/prisma.service";
import {
  IrdCbmsCredentialConfigureDto,
  IrdCbmsCredentialRemoveDto,
  IrdCbmsTransportDisableDto,
  IrdCbmsTransportEnableDto,
} from "../dto/ird-query.dto";

type CbmsCredentialActor = {
  userId: string;
  email: string;
  role: string;
  businessId?: string | null;
};

type StoredCredentialRow = {
  id: string;
  businessId: string;
  encryptedUsername: string;
  usernameIv: string;
  usernameAuthTag: string;
  encryptedPassword: string;
  passwordIv: string;
  passwordAuthTag: string;
  encryptionKeyVersion: number;
  usernameHint: string | null;
  credentialFingerprint: string;
  configuredAt: Date;
  configuredByUserId: string | null;
  configuredByEmail: string | null;
  rotatedAt: Date | null;
  disabledAt: Date | null;
  disabledReason: string | null;
  liveEnabled: boolean;
  lastUsedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

@Injectable()
export class CbmsCredentialVaultService {
  constructor(private readonly prisma: PrismaService) {}

  private requireBusinessId(actor: CbmsCredentialActor) {
    const businessId = String(actor.businessId ?? "").trim();
    if (!businessId) {
      throw new BadRequestException(
        "CBMS credential management requires a business account.",
      );
    }
    return businessId;
  }

  private assertCredentialAuthority(actor: CbmsCredentialActor) {
    const role = String(actor.role ?? "").trim().toUpperCase();
    if (!["OWNER", "SUPER_ADMIN"].includes(role)) {
      throw new ForbiddenException(
        "CBMS taxpayer credentials can only be managed by an OWNER or SUPER_ADMIN.",
      );
    }
  }

  private encryptionAuthority() {
    const environment = getRuntimeEnvironment();
    const key = environment.cbmsCredentialEncryptionKey;

    if (!key) {
      throw new ServiceUnavailableException(
        "CBMS credential encryption is not configured. Configure CBMS_CREDENTIAL_ENCRYPTION_KEY locally before storing taxpayer credentials.",
      );
    }

    return {
      key,
      version: environment.cbmsCredentialEncryptionKeyVersion,
    };
  }

  private encryptField(
    plaintext: string,
    businessId: string,
    field: "username" | "password",
  ) {
    const authority = this.encryptionAuthority();
    const iv = randomBytes(12);
    const cipher = createCipheriv(
      "aes-256-gcm",
      authority.key,
      iv,
    );
    cipher.setAAD(
      Buffer.from(
        `softzeno:cbms:${businessId}:${field}:v1`,
        "utf8",
      ),
    );

    const encrypted = Buffer.concat([
      cipher.update(plaintext, "utf8"),
      cipher.final(),
    ]);

    return {
      ciphertext: encrypted.toString("base64"),
      iv: iv.toString("base64"),
      authTag: cipher.getAuthTag().toString("base64"),
      keyVersion: authority.version,
    };
  }

  private decryptField(
    input: {
      ciphertext: string;
      iv: string;
      authTag: string;
      keyVersion: number;
    },
    businessId: string,
    field: "username" | "password",
  ) {
    const authority = this.encryptionAuthority();

    if (input.keyVersion !== authority.version) {
      throw new ForbiddenException(
        "CBMS credential encryption-key version mismatch. Use the controlled credential-rotation procedure.",
      );
    }

    try {
      const decipher = createDecipheriv(
        "aes-256-gcm",
        authority.key,
        Buffer.from(input.iv, "base64"),
      );
      decipher.setAAD(
        Buffer.from(
          `softzeno:cbms:${businessId}:${field}:v1`,
          "utf8",
        ),
      );
      decipher.setAuthTag(
        Buffer.from(input.authTag, "base64"),
      );

      return Buffer.concat([
        decipher.update(
          Buffer.from(input.ciphertext, "base64"),
        ),
        decipher.final(),
      ]).toString("utf8");
    } catch {
      throw new ForbiddenException(
        "CBMS taxpayer credentials could not be decrypted. Use the controlled credential-recovery/rotation procedure.",
      );
    }
  }

  private credentialFingerprint(
    sellerPan: string,
    username: string,
  ) {
    return createHash("sha256")
      .update(
        `softzeno:cbms-credential:v1:${sellerPan}:${username}`,
        "utf8",
      )
      .digest("hex");
  }

  private usernameHint(username: string) {
    const value = String(username ?? "").trim();
    if (value.length <= 4) {
      return "*".repeat(Math.max(1, value.length));
    }
    return `${value.slice(0, 2)}${"*".repeat(
      Math.min(8, Math.max(2, value.length - 4)),
    )}${value.slice(-2)}`;
  }

  private async storedCredential(
    businessId: string,
  ) {
    const rows = await this.prisma.$queryRaw<
      StoredCredentialRow[]
    >(Prisma.sql`
      SELECT
        c."id",
        c."businessId",
        c."encryptedUsername",
        c."usernameIv",
        c."usernameAuthTag",
        c."encryptedPassword",
        c."passwordIv",
        c."passwordAuthTag",
        c."encryptionKeyVersion",
        c."usernameHint",
        c."credentialFingerprint",
        c."configuredAt",
        c."configuredByUserId",
        c."configuredByEmail",
        c."rotatedAt",
        c."disabledAt",
        c."disabledReason",
        c."liveEnabled",
        c."lastUsedAt",
        c."createdAt",
        c."updatedAt"
      FROM "CbmsConnectionCredential" c
      WHERE c."businessId" = ${businessId}
      LIMIT 1
    `);

    return rows[0] ?? null;
  }

  private async sellerPan(businessId: string) {
    const profile =
      await this.prisma.businessTaxProfile.findUnique({
        where: { businessId },
        select: {
          panVatNo: true,
        },
      });

    const pan = String(profile?.panVatNo ?? "").trim();
    if (!/^\d{9}$/.test(pan)) {
      throw new BadRequestException(
        "A valid 9-digit PAN/VAT number must be configured in Business / IRD Profile before CBMS taxpayer credentials can be stored.",
      );
    }

    return pan;
  }

  private async writeAudit(input: {
    businessId: string;
    actor: CbmsCredentialActor;
    action:
      | "CBMS_CREDENTIAL_CONFIGURED"
      | "CBMS_CREDENTIAL_ROTATED"
      | "CBMS_CREDENTIAL_REMOVED"
      | "CBMS_TRANSPORT_ENABLED"
      | "CBMS_TRANSPORT_DISABLED";
    entityId: string;
    description: string;
    metadata: Record<string, unknown>;
    tx: Prisma.TransactionClient;
  }) {
    await input.tx.$executeRaw(Prisma.sql`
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
        ${input.businessId},
        ${input.actor.userId || null},
        CAST(${input.action} AS "AuditAction"),
        'CbmsConnectionCredential',
        ${input.entityId},
        ${input.description},
        CAST(${JSON.stringify(input.metadata)} AS jsonb),
        CURRENT_TIMESTAMP
      )
    `);
  }

  private async approvalState(businessId: string) {
    const rows = await this.prisma.$queryRaw<
      Array<{
        status: string;
        approvedAt: Date | null;
        expiresAt: Date | null;
        decisionReference: string | null;
      }>
    >(Prisma.sql`
      SELECT
        a."status"::text AS "status",
        a."approvedAt",
        a."expiresAt",
        a."decisionReference"
      FROM "IrdSoftwareApproval" a
      WHERE a."businessId" = ${businessId}
      LIMIT 1
    `);

    return rows[0] ?? null;
  }

  private async activationState(
    businessId: string,
    credential: StoredCredentialRow | null,
  ) {
    const environment = getRuntimeEnvironment();
    const [taxProfile, approval] = await Promise.all([
      this.prisma.businessTaxProfile.findUnique({
        where: { businessId },
        select: {
          cbmsEnabled: true,
        },
      }),
      this.approvalState(businessId),
    ]);

    const now = new Date();
    const approvalActive =
      approval?.status === "APPROVED" &&
      Boolean(approval.approvedAt) &&
      (!approval.expiresAt ||
        approval.expiresAt.getTime() > now.getTime());

    const blockers: string[] = [];

    if (!environment.cbmsCredentialEncryptionKey) {
      blockers.push("CBMS_CREDENTIAL_ENCRYPTION_KEY");
    }
    if (!credential || credential.disabledAt) {
      blockers.push("CBMS_TAXPAYER_CREDENTIALS");
    }
    if (taxProfile?.cbmsEnabled !== true) {
      blockers.push("BUSINESS_IRD_CBMS_ENABLED");
    }
    if (!approvalActive) {
      blockers.push("FORMAL_IRD_SOFTWARE_APPROVAL");
    }
    if (!environment.cbmsLiveTransportEnabled) {
      blockers.push("GLOBAL_CBMS_LIVE_TRANSPORT_SWITCH");
    }

    return {
      environment,
      taxProfile,
      approval,
      approvalActive,
      blockers,
    };
  }

  async connectionStatus(actor: CbmsCredentialActor) {
    const businessId = this.requireBusinessId(actor);
    const credential = await this.storedCredential(
      businessId,
    );
    const activation = await this.activationState(
      businessId,
      credential,
    );

    const configured = Boolean(
      credential && !credential.disabledAt,
    );
    const businessLiveEnabled = Boolean(
      configured && credential?.liveEnabled,
    );
    const outboundNetworkEnabled =
      businessLiveEnabled &&
      activation.blockers.length === 0;

    return {
      status: outboundNetworkEnabled
        ? "LIVE_ENABLED"
        : activation.blockers.length === 0
          ? "READY_FOR_CONTROLLED_ACTIVATION"
          : configured
            ? "CREDENTIALS_CONFIGURED_ACTIVATION_BLOCKED"
            : "NOT_CONFIGURED",
      configured,
      keyConfigured:
        activation.environment
          .cbmsCredentialEncryptionKey !== null,
      usernameHint:
        credential?.disabledAt
          ? null
          : credential?.usernameHint ?? null,
      encryptionKeyVersion:
        credential?.disabledAt
          ? null
          : credential?.encryptionKeyVersion ?? null,
      configuredAt:
        credential?.disabledAt
          ? null
          : credential?.configuredAt ?? null,
      rotatedAt:
        credential?.disabledAt
          ? null
          : credential?.rotatedAt ?? null,
      globalLiveTransportSwitch:
        activation.environment.cbmsLiveTransportEnabled,
      transportTimeoutMs:
        activation.environment.cbmsTransportTimeoutMs,
      businessLiveEnabled,
      liveTransportEnabled: outboundNetworkEnabled,
      outboundNetworkEnabled,
      formalIrdApproval: {
        status:
          activation.approval?.status ??
          "NOT_SUBMITTED",
        active: activation.approvalActive,
        approvedAt:
          activation.approval?.approvedAt ?? null,
        expiresAt:
          activation.approval?.expiresAt ?? null,
        decisionReference:
          activation.approval?.decisionReference ?? null,
      },
      businessCbmsEnabled:
        activation.taxProfile?.cbmsEnabled === true,
      documentDateAuthority:
        cbmsOfficialDocumentDateAuthoritySummary(),
      fiscalYearSerialization: {
        supportedInternalFiscalYear: "2083/84",
        officialCbmsValue: "2083.084",
        hardBlockOutsideCertifiedFiscalYear: true,
      },
      activationBlockedBy:
        activation.blockers,
      secretsReturnedByApi: false,
      managedBy: "OWNER_OR_SUPER_ADMIN",
      officialEndpoints: {
        invoice:
          "https://cbapi.ird.gov.np/api/bill",
        billReturn:
          "https://cbapi.ird.gov.np/api/billreturn",
      },
    };
  }

  async enableLiveTransport(
    actor: CbmsCredentialActor,
    dto: IrdCbmsTransportEnableDto,
  ) {
    const businessId = this.requireBusinessId(actor);
    this.assertCredentialAuthority(actor);

    if (
      dto.confirmText !==
      "ENABLE_LIVE_CBMS_TRANSPORT"
    ) {
      throw new BadRequestException(
        "Explicit live CBMS transport confirmation is required.",
      );
    }

    const credential = await this.storedCredential(
      businessId,
    );
    if (!credential || credential.disabledAt) {
      throw new BadRequestException(
        "CBMS taxpayer credentials must be configured before live transport can be enabled.",
      );
    }

    const activation = await this.activationState(
      businessId,
      credential,
    );

    if (activation.blockers.length > 0) {
      throw new BadRequestException(
        `Live CBMS transport cannot be enabled. Blockers: ${activation.blockers.join(
          ", ",
        )}.`,
      );
    }

    const reason = String(dto.reason ?? "").trim();

    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw(Prisma.sql`
        UPDATE "CbmsConnectionCredential"
        SET
          "liveEnabled" = TRUE,
          "updatedAt" = CURRENT_TIMESTAMP
        WHERE "id" = ${credential.id}
          AND "businessId" = ${businessId}
      `);

      await this.writeAudit({
        businessId,
        actor,
        action: "CBMS_TRANSPORT_ENABLED",
        entityId: credential.id,
        description:
          "Live IRD CBMS transport enabled after all activation gates passed.",
        metadata: {
          reason,
          globalLiveTransportSwitch: true,
          formalIrdApproval:
            activation.approval?.status ?? null,
          formalIrdApprovalActive:
            activation.approvalActive,
          businessCbmsEnabled:
            activation.taxProfile?.cbmsEnabled === true,
          documentDateAuthority:
            "NEPAL_BS_FY_2083_84_V1",
          fiscalYearSerialization:
            "2083/84 -> 2083.084",
          credentialsReturned: false,
        },
        tx,
      });
    });

    return this.connectionStatus(actor);
  }

  async disableLiveTransport(
    actor: CbmsCredentialActor,
    dto: IrdCbmsTransportDisableDto,
  ) {
    const businessId = this.requireBusinessId(actor);
    this.assertCredentialAuthority(actor);

    if (
      dto.confirmText !==
      "DISABLE_LIVE_CBMS_TRANSPORT"
    ) {
      throw new BadRequestException(
        "Explicit live CBMS transport disable confirmation is required.",
      );
    }

    const credential = await this.storedCredential(
      businessId,
    );

    if (!credential) {
      return this.connectionStatus(actor);
    }

    const reason = String(dto.reason ?? "").trim();

    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw(Prisma.sql`
        UPDATE "CbmsConnectionCredential"
        SET
          "liveEnabled" = FALSE,
          "updatedAt" = CURRENT_TIMESTAMP
        WHERE "id" = ${credential.id}
          AND "businessId" = ${businessId}
      `);

      await this.writeAudit({
        businessId,
        actor,
        action: "CBMS_TRANSPORT_DISABLED",
        entityId: credential.id,
        description:
          "Live IRD CBMS transport disabled.",
        metadata: {
          reason,
          credentialsDeleted: false,
          credentialsReturned: false,
        },
        tx,
      });
    });

    return this.connectionStatus(actor);
  }

  async resolveLiveCredentialsForTransport(
    businessId: string,
  ) {
    const credential = await this.storedCredential(
      businessId,
    );

    if (!credential || credential.disabledAt) {
      throw new ServiceUnavailableException(
        "CBMS taxpayer credentials are not configured.",
      );
    }

    const activation = await this.activationState(
      businessId,
      credential,
    );

    if (
      !credential.liveEnabled ||
      activation.blockers.length > 0
    ) {
      throw new ServiceUnavailableException(
        "Live CBMS transport is not enabled for this business or an activation prerequisite is blocked.",
      );
    }

    const credentials =
      await this.resolveCredentialsForTransport(
        businessId,
      );

    return {
      ...credentials,
      transportTimeoutMs:
        activation.environment.cbmsTransportTimeoutMs,
    };
  }

  async configureCredentials(
    actor: CbmsCredentialActor,
    dto: IrdCbmsCredentialConfigureDto,
  ) {
    const businessId = this.requireBusinessId(actor);
    this.assertCredentialAuthority(actor);

    if (dto.confirmText !== "STORE_CBMS_CREDENTIALS") {
      throw new BadRequestException(
        "Explicit CBMS credential-storage confirmation is required.",
      );
    }

    const username = String(dto.username ?? "").trim();
    const password = String(dto.password ?? "");

    if (!username) {
      throw new BadRequestException(
        "Taxpayer Login UserID is required.",
      );
    }
    if (!password) {
      throw new BadRequestException(
        "Taxpayer Login password is required.",
      );
    }

    const sellerPan = await this.sellerPan(
      businessId,
    );
    const before = await this.storedCredential(
      businessId,
    );

    const encryptedUsername = this.encryptField(
      username,
      businessId,
      "username",
    );
    const encryptedPassword = this.encryptField(
      password,
      businessId,
      "password",
    );

    if (
      encryptedUsername.keyVersion !==
      encryptedPassword.keyVersion
    ) {
      throw new ServiceUnavailableException(
        "CBMS credential encryption authority changed during the operation. Retry after the key configuration is stable.",
      );
    }

    const now = new Date();
    const credentialId = before?.id ?? randomUUID();
    const action = before
      ? "CBMS_CREDENTIAL_ROTATED"
      : "CBMS_CREDENTIAL_CONFIGURED";

    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw(Prisma.sql`
        INSERT INTO "CbmsConnectionCredential" (
          "id",
          "businessId",
          "encryptedUsername",
          "usernameIv",
          "usernameAuthTag",
          "encryptedPassword",
          "passwordIv",
          "passwordAuthTag",
          "encryptionKeyVersion",
          "usernameHint",
          "credentialFingerprint",
          "configuredAt",
          "configuredByUserId",
          "configuredByEmail",
          "rotatedAt",
          "disabledAt",
          "disabledReason",
          "liveEnabled",
          "lastUsedAt",
          "createdAt",
          "updatedAt"
        )
        VALUES (
          ${credentialId},
          ${businessId},
          ${encryptedUsername.ciphertext},
          ${encryptedUsername.iv},
          ${encryptedUsername.authTag},
          ${encryptedPassword.ciphertext},
          ${encryptedPassword.iv},
          ${encryptedPassword.authTag},
          ${encryptedUsername.keyVersion},
          ${this.usernameHint(username)},
          ${this.credentialFingerprint(
            sellerPan,
            username,
          )},
          ${now},
          ${actor.userId || null},
          ${actor.email || null},
          ${before ? now : null},
          NULL,
          NULL,
          FALSE,
          NULL,
          ${before?.createdAt ?? now},
          ${now}
        )
        ON CONFLICT ("businessId")
        DO UPDATE SET
          "encryptedUsername" = EXCLUDED."encryptedUsername",
          "usernameIv" = EXCLUDED."usernameIv",
          "usernameAuthTag" = EXCLUDED."usernameAuthTag",
          "encryptedPassword" = EXCLUDED."encryptedPassword",
          "passwordIv" = EXCLUDED."passwordIv",
          "passwordAuthTag" = EXCLUDED."passwordAuthTag",
          "encryptionKeyVersion" = EXCLUDED."encryptionKeyVersion",
          "usernameHint" = EXCLUDED."usernameHint",
          "credentialFingerprint" = EXCLUDED."credentialFingerprint",
          "configuredAt" = EXCLUDED."configuredAt",
          "configuredByUserId" = EXCLUDED."configuredByUserId",
          "configuredByEmail" = EXCLUDED."configuredByEmail",
          "rotatedAt" = EXCLUDED."rotatedAt",
          "disabledAt" = NULL,
          "disabledReason" = NULL,
          "liveEnabled" = FALSE,
          "lastUsedAt" = NULL,
          "updatedAt" = EXCLUDED."updatedAt"
      `);

      await this.writeAudit({
        businessId,
        actor,
        action,
        entityId: credentialId,
        description: before
          ? "CBMS taxpayer credentials rotated securely."
          : "CBMS taxpayer credentials configured securely.",
        metadata: {
          sellerPan,
          usernameHint: this.usernameHint(username),
          reason: String(dto.reason ?? "").trim(),
          encryptionKeyVersion:
            encryptedUsername.keyVersion,
          secretPersistedPlaintext: false,
          passwordIncludedInAudit: false,
          usernameIncludedInAudit: false,
          liveTransportEnabled: false,
        },
        tx,
      });
    });

    return this.connectionStatus(actor);
  }

  async removeCredentials(
    actor: CbmsCredentialActor,
    dto: IrdCbmsCredentialRemoveDto,
  ) {
    const businessId = this.requireBusinessId(actor);
    this.assertCredentialAuthority(actor);

    if (dto.confirmText !== "REMOVE_CBMS_CREDENTIALS") {
      throw new BadRequestException(
        "Explicit CBMS credential-removal confirmation is required.",
      );
    }

    const before = await this.storedCredential(
      businessId,
    );

    if (!before) {
      return this.connectionStatus(actor);
    }

    await this.prisma.$transaction(async (tx) => {
      await this.writeAudit({
        businessId,
        actor,
        action: "CBMS_CREDENTIAL_REMOVED",
        entityId: before.id,
        description:
          "CBMS taxpayer credentials removed securely.",
        metadata: {
          usernameHint: before.usernameHint,
          reason: String(dto.reason ?? "").trim(),
          encryptionKeyVersion:
            before.encryptionKeyVersion,
          credentialCiphertextDeleted: true,
          liveTransportEnabled: false,
        },
        tx,
      });

      await tx.$executeRaw(Prisma.sql`
        DELETE FROM "CbmsConnectionCredential"
        WHERE "id" = ${before.id}
          AND "businessId" = ${businessId}
      `);
    });

    return this.connectionStatus(actor);
  }

  /**
   * Internal-only transport credential resolution for future T2B.
   * No controller exposes plaintext values.
   */
  async resolveCredentialsForTransport(
    businessId: string,
  ) {
    const credential = await this.storedCredential(
      businessId,
    );

    if (!credential || credential.disabledAt) {
      throw new ServiceUnavailableException(
        "CBMS taxpayer credentials are not configured.",
      );
    }

    const sellerPan = await this.sellerPan(
      businessId,
    );

    const username = this.decryptField(
      {
        ciphertext:
          credential.encryptedUsername,
        iv: credential.usernameIv,
        authTag:
          credential.usernameAuthTag,
        keyVersion:
          credential.encryptionKeyVersion,
      },
      businessId,
      "username",
    );

    const password = this.decryptField(
      {
        ciphertext:
          credential.encryptedPassword,
        iv: credential.passwordIv,
        authTag:
          credential.passwordAuthTag,
        keyVersion:
          credential.encryptionKeyVersion,
      },
      businessId,
      "password",
    );

    const expectedFingerprint =
      this.credentialFingerprint(
        sellerPan,
        username,
      );

    if (
      expectedFingerprint !==
      credential.credentialFingerprint
    ) {
      throw new ForbiddenException(
        "The Business / IRD PAN changed after CBMS credentials were configured. Reconfigure taxpayer credentials before transport activation.",
      );
    }

    return {
      username,
      password,
      sellerPan,
      credentialId: credential.id,
      encryptionKeyVersion:
        credential.encryptionKeyVersion,
    };
  }
}