const fs = require("fs");
const path = require("path");
const envFile = path.join(process.cwd(), ".env");
if (!fs.existsSync(envFile)) {
  throw new Error("Cannot find .env");
}
let text = fs.readFileSync(envFile, "utf8");
const backup = `${envFile}.bak-clean-shadow-url-${new Date()
  .toISOString()
  .replace(/[:.]/g, "-")}`;
fs.copyFileSync(envFile, backup);
const databaseUrl =
  "postgresql://postgres:S7*$jEkc@127.0.0.1:5432/softzeno_production";
const shadowDatabaseUrl =
  "postgresql://postgres:S7*$jEkc@127.0.0.1:5432/softzeno_shadow";
const lines = text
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
fs.writeFileSync(envFile, lines.join("\r\n") + "\r\n", "utf8");
console.log("Cleaned DATABASE_URL and SHADOW_DATABASE_URL.");
console.log("Backup created:");
console.log(backup);
