const fs = require("fs");
const path = require("path");

const projectRoot = path.resolve(process.cwd(), "..", "..");
const activeSourceRoots = [
  path.join(projectRoot, "app", "backend", "src"),
  path.join(projectRoot, "app", "frontend", "src"),
];

const forbiddenNames = [
  /(^|[\\/])page copy\.tsx$/i,
  /(^|[\\/])page copy\.ts$/i,
  /(^|[\\/])page-backup\.tsx$/i,
  /(^|[\\/])page-backup\.ts$/i,
];

const credentialPatterns = [
  /postgres(?:ql)?:\/\/[^"'\s]+:[^@"'\s]+@/i,
  /-----BEGIN (?:RSA |OPENSSH |EC )?PRIVATE KEY-----/,
];

const violations = [];

function inspectFile(fullPath) {
  const relativePath = path.relative(projectRoot, fullPath);

  if (forbiddenNames.some((pattern) => pattern.test(fullPath))) {
    violations.push(
      `${relativePath}: forbidden active-source backup/copy file`,
    );
  }

  if (!/\.(?:ts|tsx|js|jsx|cjs|mjs|json|md|ps1)$/i.test(fullPath)) {
    return;
  }

  const text = fs.readFileSync(fullPath, "utf8");
  for (const pattern of credentialPatterns) {
    if (pattern.test(text)) {
      violations.push(
        `${relativePath}: possible embedded credential or private key`,
      );
    }
  }
}

function walk(directory) {
  if (!fs.existsSync(directory)) return;

  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const fullPath = path.join(directory, entry.name);

    if (entry.isDirectory()) {
      walk(fullPath);
    } else {
      inspectFile(fullPath);
    }
  }
}

for (const sourceRoot of activeSourceRoots) {
  walk(sourceRoot);
}

for (const relativePath of [
  "app/backend/clean-shadow-env.cjs",
  "app/backend/fix-shadow-env.cjs",
]) {
  const fullPath = path.join(projectRoot, relativePath);
  if (fs.existsSync(fullPath)) inspectFile(fullPath);
}

if (violations.length) {
  console.error("SoftZeno source hygiene verification failed:");
  for (const violation of violations) {
    console.error(`- ${violation}`);
  }
  process.exit(1);
}

console.log("SoftZeno source hygiene verification passed.");
