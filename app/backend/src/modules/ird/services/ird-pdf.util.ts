import { spawn } from "node:child_process";
import { constants } from "node:fs";
import { access, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { pathToFileURL } from "node:url";

export const PDF_ROW_LIMIT = 1000;
const MAX_HTML_BYTES = 4 * 1024 * 1024;
const MAX_PDF_BYTES = 16 * 1024 * 1024;
let rendering = false;
let rendererQuarantined = false;

// All paths originate from the server OS, never from a report request.
async function installedBrowser(): Promise<string> {
  const candidates = process.platform === "win32"
    ? [process.env.ProgramFiles, process.env["ProgramFiles(x86)"]]
        .filter((p): p is string => !!p && isAbsolute(p))
        .flatMap(p => [join(p, "Microsoft", "Edge", "Application", "msedge.exe"), join(p, "Google", "Chrome", "Application", "chrome.exe")])
    : process.platform === "linux" ? ["/usr/bin/chromium", "/usr/bin/google-chrome"] : [];
  for (const browser of candidates) {
    try { await access(browser, constants.X_OK); if ((await stat(browser)).isFile()) return browser; } catch { /* Try next known installation. */ }
  }
  throw new Error("PDF_RENDERER_UNAVAILABLE");
}

export function fiscalPdfHtml(html: string): string {
  if (Buffer.byteLength(html, "utf8") > MAX_HTML_BYTES) throw new Error("PDF_HTML_LIMIT");
  if (!/^<!doctype html>/i.test(html) || !/<head>/i.test(html) || !/<\/head>/i.test(html)) throw new Error("PDF_INVALID_HTML");
  // Input is the existing escaped server report, not arbitrary user HTML.
  // No network, scripts, frames, external fonts, objects or external images.
  const csp = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">`;
  const css = `<style>body{font-family:"Nirmala UI","Mangal","Noto Sans Devanagari",Arial,sans-serif!important}th,td{overflow-wrap:anywhere;word-break:normal}table{table-layout:fixed}thead{display:table-header-group}tr{break-inside:avoid} @media print{.scroll{overflow:visible}html,body{print-color-adjust:exact;-webkit-print-color-adjust:exact}}</style>`;
  return html.replace(/<head>/i, `<head>${csp}`).replace(/<\/head>/i, `${css}</head>`)
    .replace('Verified output SHA-256</span>', 'PDF output verification</span>')
    .replace('__SOFTZENO_OUTPUT_SHA256__</strong>', 'See the export receipt for the PDF byte SHA-256.</strong>');
}

function browserEnvironment(): NodeJS.ProcessEnv {
  const allowed = new Set(["SYSTEMROOT", "WINDIR", "SYSTEMDRIVE", "TEMP", "TMP", "TMPDIR", "USERPROFILE", "LOCALAPPDATA", "APPDATA", "PROGRAMFILES", "PROGRAMFILES(X86)", "PROGRAMDATA", "PATH", "HOME", "LANG", "LC_ALL", "XDG_RUNTIME_DIR", "DISPLAY"]);
  return Object.fromEntries(Object.entries(process.env).filter(([key]) => allowed.has(key.toUpperCase())));
}

export async function fiscalReportPdf(html: string): Promise<Buffer> {
  const source = fiscalPdfHtml(html);
  if (rendererQuarantined) throw new Error("PDF_RENDERER_QUARANTINED");
  if (rendering) throw new Error("PDF_RENDERER_BUSY");
  rendering = true;
  let directory: string | undefined;
  try {
    const browser = await installedBrowser();
    directory = await mkdtemp(join(tmpdir(), "softzeno-fiscal-pdf-"));
    const input = join(directory, "report.html");
    const output = join(directory, "report.pdf");
    await writeFile(input, source, { encoding: "utf8", mode: 0o600, flag: "wx" });
    const args = ["--headless", "--disable-gpu", "--disable-extensions", "--disable-background-networking", "--disable-component-update", "--disable-sync", "--no-first-run", "--no-default-browser-check", "--no-pdf-header-footer", "--host-resolver-rules=MAP * ~NOTFOUND", "--proxy-server=http://127.0.0.1:1", "--proxy-bypass-list=<-loopback>", `--user-data-dir=${join(directory, "profile")}`, `--print-to-pdf=${output}`, pathToFileURL(input).href];
    // Retain the browser sandbox; no --no-sandbox, remote debugging port, or shell.
    await new Promise<void>((resolve, reject) => {
      const child = spawn(browser, args, { cwd: directory!, env: browserEnvironment(), windowsHide: true, stdio: "ignore", shell: false });
      const timer = setTimeout(() => {
        // Do not wait on pipes that could be held open by renderer descendants.
        // A timeout requires maintenance before further PDF jobs are permitted.
        rendererQuarantined = true;
        try { child.kill("SIGKILL"); } catch { /* Private profile cleanup still required. */ }
        reject(new Error("PDF_RENDER_TIMEOUT"));
      }, 45000);
      child.once("error", () => { clearTimeout(timer); reject(new Error("PDF_RENDER_FAILED")); });
      child.once("exit", (code) => { clearTimeout(timer); code === 0 ? resolve() : reject(new Error("PDF_RENDER_FAILED")); });
    });
    const size = (await stat(output)).size;
    if (size < 100 || size > MAX_PDF_BYTES) throw new Error("PDF_OUTPUT_LIMIT");
    const pdf = await readFile(output);
    if (pdf.length !== size || !pdf.subarray(0, 5).equals(Buffer.from("%PDF-")) || !/%%EOF\s*$/.test(pdf.subarray(-1024).toString("latin1"))) throw new Error("PDF_INVALID_OUTPUT");
    return pdf;
  } catch (error) {
    if (error instanceof Error && /^PDF_[A-Z_]+$/.test(error.message)) throw error;
    throw new Error("PDF_RENDER_FAILED");
  } finally {
    if (directory) {
      try { await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 250 }); }
      catch { /* Keep renderer blocked until maintenance resolves retained private files. */ throw new Error("PDF_PRIVATE_CLEANUP_FAILED"); }
    }
    rendering = false;
  }
}
