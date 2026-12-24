// Builds one program that runs without Bun: dist/furrow, or dist/furrow.exe on Windows.

import { join } from "node:path"
import { version } from "../package.json"

const outfile = join("dist", process.platform === "win32" ? "furrow.exe" : "furrow")
const result = await Bun.build({
  entrypoints: ["src/main.ts"],
  minify: true,
  // Precompiled code needs a third less processor time to start, for 10 MB more.
  bytecode: true,
  format: "esm",
  // React picks its fast build when this is known at build time.
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  compile: { outfile },
})
if (!result.success) {
  for (const message of result.logs) console.error(message)
  process.exit(1)
}

// A program that starts and answers proves more than a file that exists.
const check = Bun.spawn([outfile, "version"], { stdout: "pipe", stderr: "inherit" })
const answer = (await new Response(check.stdout).text()).trim()
if ((await check.exited) !== 0 || answer !== version) {
  console.error(`The program was built but does not run. It answered "${answer}" instead of "${version}"`)
  process.exit(1)
}
console.log(`${outfile} ${version}, ${Math.round(Bun.file(outfile).size / 1e6)} MB`)
