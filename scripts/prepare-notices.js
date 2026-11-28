import { readFile, readdir, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";

const tunnelNotices = await readFile("licenses/cloudflared-third-party.txt", "utf8");
const hash = createHash("sha256").update(await readFile("vendor/cloudflared.exe")).digest("hex");
if (!tunnelNotices.includes(`SHA-256: ${hash}\n`) && !tunnelNotices.includes(`SHA-256: ${hash}\r\n`)) {
  throw new Error("Atualize os avisos em licenses/ para a versão de cloudflared que será distribuída.");
}
const lock = JSON.parse(await readFile("package-lock.json", "utf8"));
const notices = [];
for (const [directory, pkg] of Object.entries(lock.packages)) {
  if (!directory || pkg.dev) continue;
  const files = (await readdir(directory)).filter((name) => /^(licen[cs]e|copying|notice)(?:$|[.\-])/i.test(name));
  if (!files.length) throw new Error(`Aviso de licença ausente em ${directory}`);
  for (const file of files.sort()) {
    notices.push(`${directory} @ ${pkg.version} — ${file}\n\n${await readFile(`${directory}/${file}`, "utf8")}`);
  }
}
await writeFile("vendor/npm-notices.txt", notices.join("\n\n"));
