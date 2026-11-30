type NodeEnvironment =
  | "development"
  | "test"
  | "production";

export type SoftzenoDeploymentMode =
  | "local"
  | "staging"
  | "production";

export type PlatformMfaEnforcement =
  | "disabled"
  | "required";

export type SoftzenoRuntimeEnvironment = {
  nodeEnv: NodeEnvironment;
  deploymentMode: SoftzenoDeploymentMode;
  isProduction: boolean;
  isPublicDeployment: boolean;
  port: number;
  databaseUrl: string;
  jwtSecret: string;
  jwtExpiresInSeconds: number;
  platformMfaEncryptionKey: Buffer;
  platformMfaEncryptionKeyVersion: number;
  platformMfaEnforcement: PlatformMfaEnforcement;
  cbmsCredentialEncryptionKey: Buffer | null;
  cbmsCredentialEncryptionKeyVersion: number;
  cbmsLiveTransportEnabled: boolean;
  cbmsTransportTimeoutMs: number;
  corsOrigins: string[];
  defaultJsonBodyLimit: string;
  floorLayoutBodyLimit: string;
  externalAiEnabled: boolean;
};

let cachedEnvironment: SoftzenoRuntimeEnvironment | null = null;

function readString(name: string, fallback = "") {
  return String(process.env[name] ?? fallback).trim();
}

function readBoolean(name: string, fallback: boolean) {
  const value = readString(name);

  if (!value) return fallback;
  if (value === "true") return true;
  if (value === "false") return false;

  throw new Error(`${name} must be either true or false.`);
}

function readPort(value: string) {
  const parsed = Number(value);

  if (
    !Number.isInteger(parsed) ||
    parsed < 1 ||
    parsed > 65535
  ) {
    throw new Error(
      "PORT must be an integer between 1 and 65535.",
    );
  }

  return parsed;
}

function readPositiveInteger(
  name: string,
  value: string,
  minimum: number,
  maximum: number,
) {
  const parsed = Number(value);

  if (
    !Number.isInteger(parsed) ||
    parsed < minimum ||
    parsed > maximum
  ) {
    throw new Error(
      `${name} must be an integer between ${minimum} and ${maximum}.`,
    );
  }

  return parsed;
}

function readDeploymentMode(
  nodeEnv: NodeEnvironment,
): SoftzenoDeploymentMode {
  const explicitMode = readString("SOFTZENO_DEPLOYMENT_MODE");

  // Production builds must declare their intended deployment explicitly.
  // Existing local production installations remain supported via "local".
  if (!explicitMode && nodeEnv === "production") {
    throw new Error(
      "SOFTZENO_DEPLOYMENT_MODE must be explicitly set to local, staging, or production when NODE_ENV=production.",
    );
  }

  const configured = (explicitMode || "local").toLowerCase();

  if (
    configured === "local" ||
    configured === "staging" ||
    configured === "production"
  ) {
    return configured;
  }

  throw new Error(
    "SOFTZENO_DEPLOYMENT_MODE must be local, staging, or production.",
  );
}

function parseHttpOrigin(
  name: string,
  value: string,
  requiresPublicHttps: boolean,
) {
  let parsed: URL;

  try {
    parsed = new URL(value);
  } catch {
    throw new Error(`${name} must be a valid absolute URL.`);
  }

  if (!["http:", "https:"].includes(parsed.protocol)) {
    throw new Error(`${name} must use HTTP or HTTPS.`);
  }

  const hostname = parsed.hostname.toLowerCase();
  const isLocal =
    hostname === "localhost" ||
    hostname === "127.0.0.1" ||
    hostname === "::1";

  if (requiresPublicHttps && isLocal) {
    throw new Error(
      `${name} cannot use localhost in staging or production deployment mode.`,
    );
  }

  if (
    requiresPublicHttps &&
    parsed.protocol !== "https:"
  ) {
    throw new Error(
      `${name} must use HTTPS in staging or production deployment mode.`,
    );
  }

  return parsed.origin;
}

function parseCorsOrigins(
  raw: string,
  requiresPublicHttps: boolean,
) {
  const origins = raw
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean)
    .map((value) =>
      parseHttpOrigin(
        "CORS_ORIGINS",
        value,
        requiresPublicHttps,
      ),
    );

  if (
    requiresPublicHttps &&
    origins.length === 0
  ) {
    throw new Error(
      "CORS_ORIGINS is required in staging and production deployment mode.",
    );
  }

  return origins.length
    ? [...new Set(origins)]
    : [
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://localhost:3001",
        "http://127.0.0.1:3001",
      ];
}

function validateJwtSecret(
  secret: string,
  requiresPublicSecurity: boolean,
) {
  if (!secret) {
    throw new Error("JWT_SECRET is required.");
  }

  if (
    requiresPublicSecurity &&
    secret.length < 48
  ) {
    throw new Error(
      "JWT_SECRET must be at least 48 characters in staging and production deployment mode.",
    );
  }

  const weakValues = new Set([
    "secret",
    "changeme",
    "change-me",
    "development",
    "softzeno",
    "jwt-secret",
  ]);

  if (weakValues.has(secret.toLowerCase())) {
    throw new Error(
      "JWT_SECRET is using a known weak placeholder.",
    );
  }

  return secret;
}

function readPlatformMfaEnforcement(
  deploymentMode: SoftzenoDeploymentMode,
): PlatformMfaEnforcement {
  const defaultValue: PlatformMfaEnforcement =
    deploymentMode === "local" ? "disabled" : "required";
  const configured = readString(
    "PLATFORM_MFA_ENFORCEMENT",
    defaultValue,
  ).toLowerCase();

  if (configured !== "disabled" && configured !== "required") {
    throw new Error(
      "PLATFORM_MFA_ENFORCEMENT must be disabled or required.",
    );
  }

  if (
    deploymentMode !== "local" &&
    configured !== "required"
  ) {
    throw new Error(
      "PLATFORM_MFA_ENFORCEMENT must be required in staging and production deployment mode.",
    );
  }

  return configured;
}

function readPlatformMfaEncryptionKey() {
  const raw = readString("PLATFORM_MFA_ENCRYPTION_KEY");

  if (!raw) {
    throw new Error(
      "PLATFORM_MFA_ENCRYPTION_KEY is required after PTA1D.1A. Run the certified installer or configure a 32-byte base64 key.",
    );
  }

  let decoded: Buffer;

  try {
    decoded = Buffer.from(raw, "base64");
  } catch {
    throw new Error(
      "PLATFORM_MFA_ENCRYPTION_KEY must be valid base64.",
    );
  }

  if (decoded.length !== 32) {
    throw new Error(
      "PLATFORM_MFA_ENCRYPTION_KEY must decode to exactly 32 bytes.",
    );
  }

  return decoded;
}

function readOptionalCbmsCredentialEncryptionKey() {
  const raw = readString("CBMS_CREDENTIAL_ENCRYPTION_KEY");

  if (!raw) {
    return null;
  }

  let decoded: Buffer;

  try {
    decoded = Buffer.from(raw, "base64");
  } catch {
    throw new Error(
      "CBMS_CREDENTIAL_ENCRYPTION_KEY must be valid base64.",
    );
  }

  if (decoded.length !== 32) {
    throw new Error(
      "CBMS_CREDENTIAL_ENCRYPTION_KEY must decode to exactly 32 bytes.",
    );
  }

  return decoded;
}

export function getRuntimeEnvironment(): SoftzenoRuntimeEnvironment {
  if (cachedEnvironment) return cachedEnvironment;

  const rawNodeEnv = readString(
    "NODE_ENV",
    "development",
  ).toLowerCase();

  if (
    !["development", "test", "production"].includes(
      rawNodeEnv,
    )
  ) {
    throw new Error(
      "NODE_ENV must be development, test or production.",
    );
  }

  const nodeEnv = rawNodeEnv as NodeEnvironment;
  const deploymentMode = readDeploymentMode(nodeEnv);
  const isProduction = nodeEnv === "production";
  const isPublicDeployment =
    deploymentMode === "staging" ||
    deploymentMode === "production";

  const databaseUrl = readString("DATABASE_URL");

  if (!databaseUrl) {
    throw new Error("DATABASE_URL is required.");
  }

  if (!/^postgres(?:ql)?:\/\//i.test(databaseUrl)) {
    throw new Error(
      "DATABASE_URL must be a PostgreSQL connection URL.",
    );
  }

  const corsRaw =
    readString("CORS_ORIGINS") ||
    readString("FRONTEND_ORIGINS") ||
    readString("FRONTEND_URL");

  cachedEnvironment = Object.freeze({
    nodeEnv,
    deploymentMode,
    isProduction,
    isPublicDeployment,
    port: readPort(readString("PORT", "5000")),
    databaseUrl,
    jwtSecret: validateJwtSecret(
      readString("JWT_SECRET"),
      isPublicDeployment,
    ),
    jwtExpiresInSeconds: readPositiveInteger(
      "JWT_EXPIRES_IN_SECONDS",
      readString(
        "JWT_EXPIRES_IN_SECONDS",
        isProduction ? "28800" : "43200",
      ),
      300,
      86400,
    ),
    platformMfaEncryptionKey: readPlatformMfaEncryptionKey(),
    platformMfaEncryptionKeyVersion: readPositiveInteger(
      "PLATFORM_MFA_ENCRYPTION_KEY_VERSION",
      readString("PLATFORM_MFA_ENCRYPTION_KEY_VERSION", "1"),
      1,
      1000000,
    ),
    platformMfaEnforcement: readPlatformMfaEnforcement(
      deploymentMode,
    ),
    cbmsCredentialEncryptionKey:
      readOptionalCbmsCredentialEncryptionKey(),
    cbmsCredentialEncryptionKeyVersion:
      readPositiveInteger(
        "CBMS_CREDENTIAL_ENCRYPTION_KEY_VERSION",
        readString(
          "CBMS_CREDENTIAL_ENCRYPTION_KEY_VERSION",
          "1",
        ),
        1,
        1000000,
      ),
    cbmsLiveTransportEnabled: readBoolean(
      "CBMS_LIVE_TRANSPORT_ENABLED",
      false,
    ),
    cbmsTransportTimeoutMs: readPositiveInteger(
      "CBMS_TRANSPORT_TIMEOUT_MS",
      readString("CBMS_TRANSPORT_TIMEOUT_MS", "10000"),
      1000,
      30000,
    ),
    corsOrigins: parseCorsOrigins(
      corsRaw,
      isPublicDeployment,
    ),
    defaultJsonBodyLimit: readString(
      "JSON_BODY_LIMIT",
      "100kb",
    ),
    floorLayoutBodyLimit: readString(
      "FLOOR_LAYOUT_BODY_LIMIT",
      "2mb",
    ),
    externalAiEnabled: readBoolean(
      "SOFTZENO_EXTERNAL_AI_ENABLED",
      !isProduction && deploymentMode === "local",
    ),
  });

  return cachedEnvironment;
}

export function isExternalAiProviderEnabled() {
  return getRuntimeEnvironment().externalAiEnabled;
}

export function isPlatformMfaEnforced() {
  return getRuntimeEnvironment().platformMfaEnforcement === "required";
}
