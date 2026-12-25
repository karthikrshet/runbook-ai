/** Builds the program into dist, or the page into site-dist: node scripts/build.mjs [site] */
import { execFileSync } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const at = (...p) => path.join(root, ...p);

// The demo has the runbook inside, so that it also works without the file.
const runbook = readFileSync(at("runbooks/checkout-errors.md"), "utf8").replace(/\r\n/g, "\n");
const embedded = `/** Made from runbooks/checkout-errors.md by scripts/build.mjs. A test compares them. */\nexport default ${JSON.stringify(runbook)};\n`;
if (readFileSync(at("src/demo/runbook.ts"), "utf8").replace(/\r\n/g, "\n") !== embedded) writeFileSync(at("src/demo/runbook.ts"), embedded);

if (process.argv[2] === "site") {
  const out = at("site-dist");
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out);
  await build({ entryPoints: { app: at("site/app.tsx"), style: at("site/app.css") }, outdir: out, bundle: true, format: "esm", platform: "browser", target: ["es2022"], minify: true, sourcemap: false, legalComments: "none", jsx: "automatic", jsxImportSource: "preact", loader: { ".woff2": "file", ".woff": "empty" }, logLevel: "warning" });
  copyFileSync(at("site-dist/style.css"), at("site-dist/app.css"));
  rmSync(at("site-dist/style.css"));
  for (const f of ["index.html", "icon.svg", "preview.png"]) if (existsSync(at("site", f))) copyFileSync(at("site", f), path.join(out, f));
  copyFileSync(at("node_modules/@fontsource/overpass/LICENSE"), path.join(out, "fonts-license.txt"));
} else {
  const shared = { bundle: true, platform: "node", target: "node22", format: "esm", packages: "external", logLevel: "warning" };
  rmSync(at("dist"), { recursive: true, force: true });
  await build({ ...shared, entryPoints: { cli: at("src/cli/main.ts"), index: at("src/index.ts"), judge: at("src/judge/judge.ts") }, outdir: at("dist"), splitting: true, chunkNames: "part-[hash]" });
  chmodSync(at("dist/cli.js"), 0o755);
  // The types. Node wants the ending ".js" in every import, also there.
  execFileSync(process.execPath, [at("node_modules/typescript/bin/tsc"), "-p", at("tsconfig.types.json")], { stdio: "inherit", cwd: root });
  for (const file of readdirSync(at("dist/types"), { recursive: true, withFileTypes: true })) {
    if (!file.isFile()) continue;
    const full = path.join(file.parentPath, file.name);
    writeFileSync(full, readFileSync(full, "utf8").replace(/(from |import\()"(\.[^"]*)"/g, (_, before, to) => `${before}"${to}${existsSync(path.join(path.dirname(full), `${to}.d.ts`)) ? "" : "/index"}.js"`));
  }
}
