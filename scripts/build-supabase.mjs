import { build, version as esbuildVersion } from "esbuild";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const modules = path.join(root, "node_modules");
const sdk = JSON.parse(await readFile(path.join(modules, "@supabase/supabase-js/package.json"), "utf8"));
const directory = path.join(root, "vendor/supabase");
const filename = `supabase-js-${sdk.version}.min.js`;
await mkdir(directory, { recursive: true });
const result = await build({
  absWorkingDir: root,
  stdin: { contents: 'export { createClient } from "@supabase/supabase-js";', resolveDir: root, sourcefile: "supabase-browser-entry.js" },
  outfile: path.join(directory, filename),
  bundle: true, minify: true, format: "esm", platform: "browser", target: "es2020",
  legalComments: "linked", metafile: true,
  banner: { js: `/*! @supabase/supabase-js ${sdk.version} | Local browser bundle | See LICENSES.txt */` },
});
if (Object.values(result.metafile.outputs).some(output => output.imports.some(entry => entry.external))) {
  throw new Error("Supabase bundle must not contain external imports");
}

const names = new Set(["@supabase/supabase-js"]);
for (const input of Object.keys(result.metafile.inputs)) {
  const relative = path.relative(modules, path.resolve(root, input));
  if (relative.startsWith("..") || path.isAbsolute(relative)) continue;
  const parts = relative.split(path.sep);
  names.add(parts.slice(0, parts[0].startsWith("@") ? 2 : 1).join("/"));
}
const packages = [];
const licenses = [];
for (const name of [...names].sort()) {
  const location = path.join(modules, name);
  const metadata = JSON.parse(await readFile(path.join(location, "package.json"), "utf8"));
  let license;
  for (const candidate of ["LICENSE", "LICENSE.md", "LICENSE.txt", "LICENSE-MIT", "LICENSE.MD"]) {
    try { license = await readFile(path.join(location, candidate), "utf8"); break; }
    catch (error) { if (error.code !== "ENOENT") throw error; }
  }
  if (!license) throw new Error(`Missing license notice for ${name}`);
  packages.push({ name, version: metadata.version, license: metadata.license });
  licenses.push(`${name}@${metadata.version}\n${license.trim().replace(/\r\n/g, "\n")}`);
}
const bundle = await readFile(path.join(directory, filename));
await writeFile(path.join(directory, "LICENSES.txt"), licenses.join("\n\n--------------------\n\n") + "\n");
await writeFile(path.join(directory, "manifest.json"), JSON.stringify({
  name: sdk.name, version: sdk.version, file: filename, esbuildVersion,
  sha256: createHash("sha256").update(bundle).digest("hex"), bytes: bundle.length, packages,
}, null, 2) + "\n");
console.log(`Local Supabase ${sdk.version}: ${bundle.length} bytes, no external imports.`);
