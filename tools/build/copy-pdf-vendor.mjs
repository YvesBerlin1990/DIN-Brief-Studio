import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const vendorDir = resolve(projectRoot, "public", "vendor");

const vendorFiles = [
  {
    source: resolve(projectRoot, "node_modules", "pdf-lib", "dist", "pdf-lib.min.js"),
    target: resolve(vendorDir, "pdf-lib-1.17.1.min.js"),
  },
  {
    source: resolve(projectRoot, "node_modules", "@pdf-lib", "fontkit", "dist", "fontkit.umd.min.js"),
    target: resolve(vendorDir, "fontkit-1.1.1.umd.min.js"),
  },
];

await mkdir(vendorDir, { recursive: true });
await Promise.all(vendorFiles.map(({ source, target }) => copyFile(source, target)));

const notices = [
  "# Drittanbieter-Hinweise",
  "",
  "Die lokal ausgelieferten PDF-Bibliotheken werden ausschließlich für den PDF-Export verwendet:",
  "",
  "- pdf-lib 1.17.1, Copyright (c) 2019 Andrew Dillon, MIT-Lizenz",
  "- @pdf-lib/fontkit 1.1.1, abgeleitet von fontkit, MIT-Lizenz",
  "",
  "Die vollständigen Lizenztexte stehen in den jeweiligen npm-Paketen.",
  "",
].join("\n");

await writeFile(resolve(vendorDir, "NOTICE.md"), notices, "utf8");

for (const { target } of vendorFiles) {
  const data = await readFile(target);
  if (data.byteLength < 10_000) {
    throw new Error(`Vendor-Datei ist unerwartet klein: ${target}`);
  }
}

console.log("Lokale PDF-Bibliotheken wurden aktualisiert.");
