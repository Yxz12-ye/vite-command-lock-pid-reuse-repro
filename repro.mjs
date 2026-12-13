// Deterministic, Windows-only reproduction of:
//   vite:command-lock blocks forever when a lock record's PID was reused by a
//   process the current user is not allowed to query (e.g. a SYSTEM service).
//
// It plants the exact record Vite writes on the first `vite` run, except the PID
// points at PID 4 (System) — present on every Windows machine and never
// openable by a normal user — plus a non-empty `startTime`, which is what makes
// the PID-reuse guard short-circuit.
//
// Vite is *not* running when this script writes the record.

import fs from 'node:fs'
import path from 'node:path'

const PID = 4 // System; any protected/SYSTEM process works
const root = process.cwd()
const configFile = path.resolve('vite.config.js')
const lockDir = path.join(root, 'node_modules/.vite/lock')
const lockFile = path.join(lockDir, 'stale.json') // name does not need to be the content hash
const fwd = (p) => p.replaceAll('\\', '/')

// ---------------------------------------------------------------- diagnostics
let killResult
try {
  process.kill(PID, 0)
  killResult = 'no throw -> isProcessAlive() returns true'
} catch (e) {
  killResult =
    e.code === 'ESRCH'
      ? 'ESRCH -> isProcessAlive() returns false (would be pruned)'
      : `${e.code} -> isProcessAlive() returns true (treated as alive)`
}

let startTimeResult
try {
  const { getProcessStartTime } = await import('napi-windows-process-start-time')
  startTimeResult = JSON.stringify(getProcessStartTime(PID))
} catch {
  startTimeResult = '(addon not resolvable; Vite falls back to powershell.exe)'
}

const record = {
  command: 'dev',
  root: fwd(root),
  configFile: fwd(configFile),
  mode: 'development',
  pid: PID,
  startTime: 'win32:133700000000000000', // any non-empty string; mismatch is never compared when null
  urls: { local: ['http://localhost:5180/'], network: [] },
}

fs.mkdirSync(lockDir, { recursive: true })
fs.writeFileSync(lockFile, JSON.stringify(record, null, 2) + '\n')

let viteVersion = '(not installed yet — run `npm i` first)'
try {
  viteVersion = JSON.parse(fs.readFileSync('node_modules/vite/package.json', 'utf8')).version
} catch {}

console.log(`
platform         : ${process.platform} (${process.arch})
node             : ${process.versions.node}
vite             : ${viteVersion}

planted          : ${lockFile}
record.pid       : ${PID}
  process.kill(4,0)      -> ${killResult}
  getProcessStartTime(4) -> ${startTimeResult}

next             : run \`npx vite\`
`)