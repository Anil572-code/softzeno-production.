const fs = require("fs");
const path = require("path");
const envFile = path.join(process.cwd(), ".env");
if (!fs.existsSync(envFile)) {
  throw new Error("Cannot find app/backend/.env");
}
let text = fs.readFileSync(envFile, "utf8");
const backup = `${envFile}.bak-fix-shadow-env-${new Date()
  .toISOString()
  .replace(/[:.]/g, "-")}`;
fs.copyFileSync(envFile, backup);
const databaseLine = text
  .split(/\r?\n/)
  .find((line) => line.trim().startsWith("DATABASE_URL="));
if (!databaseLine) {
  throw new Error("DATABASE_URL not found in .env");
}
let databaseUrl = databaseLine.replace(/^DATABASE_URL=/, "").trim();
databaseUrl = databaseUrl.replace(/^["']|["']$/g, "");
const shadowUrl = databaseUrl.replace(/\/([^/?]+)(\?.*)?$/, "/softzeno_shadow$2");
if (shadowUrl === databaseUrl) {
  throw new Error("Could not create SHADOW_DATABASE_URL from DATABASE_URL");
}
const shadowLine = `SHADOW_DATABASE_URL="${shadowUrl}"`;
if (/^SHADOW_DATABASE_URL=/m.test(text)) {
  text = text.replace(/^SHADOW_DATABASE_URL=.*$/m, shadowLine);
} else {
  text = text.trimEnd() + "\r\n" + shadowLine + "\r\n";
}
fs.writeFileSync(envFile, text, "utf8");
console.log("SHADOW_DATABASE_URL added to .env");
console.log("Backup created:");
console.log(backup);
