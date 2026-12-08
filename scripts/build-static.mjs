import { cp, mkdir, rm } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const output = join(root, "dist");

const rootFiles = [
  "index.html",
  "app.js",
  "styles.css",
  "favicon.svg",
];

const runtimeDirectories = ["js", "vendor"];

await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });

for (const file of rootFiles) {
  await cp(join(root, file), join(output, file));
}

for (const directory of runtimeDirectories) {
  await cp(join(root, directory), join(output, directory), { recursive: true });
}

console.log(`Static release created at ${output}`);
