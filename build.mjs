import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const LIB_DIR = path.join(ROOT, "lib");

fs.mkdirSync(LIB_DIR, { recursive: true });

// 0. Sync `assets/typst/starter-cn.typ` from single source of truth `src/shared/placeholders.ts`
const placeholdersEntry = path.join(ROOT, "src", "shared", "placeholders.ts");
const starterTypstOut = path.join(ROOT, "assets", "typst", "starter-cn.typ");
{
  const syncBuild = await esbuild.build({
    entryPoints: [placeholdersEntry],
    bundle: true,
    write: false,
    format: "esm",
    platform: "node",
    target: "node20",
  });
  const syncUrl = `data:text/javascript;base64,${Buffer.from(syncBuild.outputFiles[0].text, "utf8").toString("base64")}`;
  const { buildStarterTypst } = await import(syncUrl);
  const generatedStarter = buildStarterTypst();
  fs.mkdirSync(path.dirname(starterTypstOut), { recursive: true });
  fs.writeFileSync(starterTypstOut, generatedStarter, "utf8");
}

// 1. Build Host Bundle (`src/host/index.ts` -> `lib/index.js`)
const hostEntry = path.join(ROOT, "src", "host", "index.ts");
await esbuild.build({
  entryPoints: [hostEntry],
  outfile: path.join(LIB_DIR, "index.js"),
  bundle: true,
  format: "esm",
  platform: "node",
  target: "node20",
  sourcemap: true,
  external: [
    "@deepseek-ai/*",
    "@myriaddreamin/*",
    "unpdf",
    "mammoth",
    "fflate",
    "zod",
    "node:*",
  ],
});

// 2. Build Client Bundle (`src/client/index.tsx` -> `lib/client.js`)
const clientEntry = path.join(ROOT, "src", "client", "index.tsx");
const clientOutfile = path.join(LIB_DIR, "client.js");

if (fs.existsSync(clientEntry)) {
  const clientBuild = await esbuild.build({
    entryPoints: [clientEntry],
    bundle: true,
    write: false,
    format: "cjs",
    platform: "browser",
    target: "es2022",
    jsx: "automatic",
    external: [
      "react",
      "react-dom",
      "react/*",
      "react-dom/*",
      "@deepseek-ai/*",
    ],
  });

  const cjsCode = clientBuild.outputFiles[0].text.trimEnd();

  const wrappedClient = [
    "window.__ModuleLoader__.load({",
    '\tid: "dsh-reversume",',
    "\tfactory: (require) => {",
    "\t\tvar module = { exports: {} };",
    "\t\tvar exports = module.exports;",
    cjsCode,
    "\t\treturn module.exports;",
    "\t}",
    "});",
    "",
  ].join("\n");

  fs.writeFileSync(clientOutfile, wrappedClient, "utf8");
} else {
  const stubClient = [
    "window.__ModuleLoader__.load({",
    '\tid: "dsh-reversume",',
    "\tfactory: () => {",
    "\t\treturn { apply() {}, inject: [] };",
    "\t}",
    "});",
    "",
  ].join("\n");
  fs.writeFileSync(clientOutfile, stubClient, "utf8");
}

console.log("[build] Synced assets/typst/starter-cn.typ and emitted lib/index.js + lib/client.js successfully.");
