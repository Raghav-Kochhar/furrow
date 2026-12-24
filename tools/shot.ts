// Takes a screenshot of the app with the sample workspace after pressing some keys.
//
//   bun tools/shot.ts --keys "g a j j space" --size 140x40 --theme loam --out .shots/list.png
//
// Keys are separated by spaces, as in "ctrl+k return shift+p". "text:hello_world" types "hello world".
// "wait:500" lets half a second pass. --text also prints the screen as text.

import { mkdirSync } from "node:fs"
import { dirname } from "node:path"
import { parseArgs } from "node:util"
import { openApp } from "./harness.tsx"
import { rasterize } from "./raster.ts"

const { values } = parseArgs({
  options: {
    keys: { type: "string", default: "" },
    size: { type: "string", default: "140x40" },
    theme: { type: "string", default: "loam" },
    out: { type: "string", default: ".shots/shot.png" },
    font: { type: "string", default: "16" },
    text: { type: "boolean", default: false },
  },
})
const [width, height] = values.size.split("x").map(Number)
const app = await openApp({ width, height, theme: values.theme })
for (const key of values.keys.split(" ").filter(Boolean)) {
  if (key.startsWith("text:")) await app.type(key.slice(5).replaceAll("_", " "))
  else if (key.startsWith("wait:")) await app.advance(Number(key.slice(5)))
  else await app.press(key)
}
mkdirSync(dirname(values.out), { recursive: true })
await Bun.write(values.out, rasterize(app.capture(), { size: Number(values.font), padding: 8 }).toBuffer("image/png"))
if (values.text) console.log(app.frame())
await app.close()
