// Running other programs. Arguments always travel as an array, so no shell ever reads them.

/** Runs a program and returns what it printed. A failure carries the program's own error text as its message. */
export async function runCommand(command: string[], timeoutMs: number): Promise<string> {
  const child = Bun.spawn(command, { stdin: "ignore", stdout: "pipe", stderr: "pipe", windowsHide: true })
  let timer: Timer | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      child.kill()
      reject(new DOMException(`${command[0]} took longer than ${timeoutMs} ms`, "TimeoutError"))
    }, timeoutMs)
  })
  const finished = Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited])
  try {
    const [output, problem, code] = await Promise.race([finished, timeout])
    if (code !== 0) throw new Error(problem.trim() || `${command[0]} stopped with code ${code}`)
    return output
  } finally {
    clearTimeout(timer)
  }
}

/** The command that opens a web address in the default browser, or null for anything but http and https. */
export function browserCommand(address: string, platform: NodeJS.Platform): string[] | null {
  const url = URL.parse(address)
  if (url?.protocol !== "http:" && url?.protocol !== "https:") return null
  if (platform === "win32") return ["rundll32.exe", "url.dll,FileProtocolHandler", url.href]
  return [platform === "darwin" ? "open" : "xdg-open", url.href]
}
