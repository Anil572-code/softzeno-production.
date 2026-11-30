const fs = require("fs");
const path = require("path");

const envFile = path.join(process.cwd(), ".env");

if (!fs.existsSync(envFile)) {
  throw new Error("Cannot find app/backend/.env");
}

const databaseUrl = String(process.env.DATABASE_URL || "").trim();
const shadowDatabaseUrl = String(
  process.env.SHADOW_DATABASE_URL || "",
).trim();

if (!databaseUrl || !shadowDatabaseUrl) {
  throw new Error(
    "DATABASE_URL and SHADOW_DATABASE_URL must be supplied through the process environment. Credentials are never embedded in this script.",
  );
}

const backup = `${envFile}.bak-clean-shadow-url-${new Date()
  .toISOString()
  .replace(/[:.]/g, "-")}`;

const currentText = fs.readFileSync(envFile, "utf8");
fs.copyFileSync(envFile, backup);

const lines = currentText
  .split(/\r?\n/)
  .filter((line) => {
    const trimmed = line.trim();
    return (
      trimmed &&
      !trimmed.startsWith("DATABASE_URL=") &&
      !trimmed.startsWith("SHADOW_DATABASE_URL=")
    );
  });

lines.unshift(`SHADOW_DATABASE_URL="${shadowDatabaseUrl}"`);
lines.unshift(`DATABASE_URL="${databaseUrl}"`);

fs.writeFileSync(envFile, `${lines.join("\r\n")}\r\n`, "utf8");

console.log(
  "DATABASE_URL and SHADOW_DATABASE_URL were refreshed from the process environment.",
);
console.log("Backup created:");
console.log(backup);
