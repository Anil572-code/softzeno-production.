import { BadRequestException } from "@nestjs/common";

const MIN_SINGLE_FACTOR_PASSWORD_LENGTH = 15;
const MAX_PASSWORD_LENGTH = 128;

const BLOCKED_PASSWORDS = new Set(
  [
    "password",
    "password123",
    "password123!",
    "123456789",
    "1234567890",
    "123456789012345",
    "qwerty",
    "qwerty123",
    "letmein",
    "welcome",
    "welcome123",
    "admin",
    "administrator",
    "softzeno",
    "softzenopos",
    "softzeno pos",
  ].map((value) => value.toLowerCase()),
);

function normalizedPassword(value: string) {
  return value.normalize("NFKC").toLowerCase();
}

function compactIdentity(value: string) {
  return normalizedPassword(value).replace(/[^a-z0-9]/g, "");
}

export function assertPasswordPolicy(
  password: string,
  email: string,
  name: string,
  label = "Password",
) {
  const length = Array.from(password.normalize("NFC")).length;

  if (length < MIN_SINGLE_FACTOR_PASSWORD_LENGTH) {
    throw new BadRequestException(
      `${label} must contain at least ${MIN_SINGLE_FACTOR_PASSWORD_LENGTH} characters.`,
    );
  }

  if (length > MAX_PASSWORD_LENGTH) {
    throw new BadRequestException(
      `${label} must not exceed ${MAX_PASSWORD_LENGTH} characters.`,
    );
  }

  const normalized = normalizedPassword(password).trim();
  const compact = compactIdentity(password);
  const emailLocal = compactIdentity(String(email || "").split("@")[0] || "");
  const nameToken = compactIdentity(name);

  if (
    BLOCKED_PASSWORDS.has(normalized) ||
    BLOCKED_PASSWORDS.has(compact) ||
    compact.includes("softzeno")
  ) {
    throw new BadRequestException(
      `${label} is too common or too closely related to SoftZeno. Choose a longer unique passphrase.`,
    );
  }

  if (
    (emailLocal.length >= 4 && compact.includes(emailLocal)) ||
    (nameToken.length >= 4 && compact.includes(nameToken))
  ) {
    throw new BadRequestException(
      `${label} must not contain the staff name or email identity.`,
    );
  }
}
