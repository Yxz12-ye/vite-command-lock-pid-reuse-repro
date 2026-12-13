# Repro: `vite:command-lock` never releases when the recorded PID was reused by a protected (SYSTEM) process

Windows-only, deterministic, ~10 seconds. No need to wait for a real PID to be recycled.

Tracked in [vitejs/vite](https://github.com/vitejs/vite) — see the linked issue.

## Why a hosted sandbox (StackBlitz / CodeSandbox / `vite.new`) cannot show this

The check only misbehaves when **the PID in the lock record is alive but not queryable by the
current user**. Hosted sandboxes are Linux containers: there `getProcessStartTime()` reads
`/proc/<pid>/stat` (world-readable), so the PID-reuse guard fires normally and the stale record is
pruned. This needs Windows + a process we may not open — `PID 4` (`System`) is always present there,
which makes this reproduction deterministic on any Windows machine, including CI runners
(`windows-latest`).

## Run

```powershell
npm i
node repro.mjs   # plants node_modules/.vite/lock/stale.json pointing at PID 4
npx vite         # or: npm run dev / npm start
```

`repro.mjs` prints the two probes Vite relies on, e.g.:

```
platform         : win32 (x64)
node             : 24.22.1
vite             : 8.4.2

planted          : …\vite-command-lock-repro\node_modules\.vite\lock\stale.json
record.pid       : 4
  process.kill(4,0)      -> EPERM -> isProcessAlive() returns true (treated as alive)
  getProcessStartTime(4) -> null
```

`process.kill(4, 0)` throwing `EPERM` (not `ESRCH`) makes Vite consider the stale record "alive";
`getProcessStartTime(4) === null` makes the PID-reuse guard short-circuit
(`if (actualStartTime && …)`), so the lock is never pruned.

## Expected

The stale record is recognised as not-Vite, deleted, and the dev server starts on the configured
port (`http://localhost:5199/`).

## Actual

```
error when starting dev server:
  Plugin: vite:command-lock
  Error: Found another Vite dev process for this project at http://localhost:5180/ (PID 4).
  Pass --bypass-lock to bypass this check.
      at scanCommandLocks (…/vite/dist/node/cli.js:741:9)
      at async Object.publish (…/vite/dist/node/cli.js:808:4)
      at async BasicMinimalPluginContext.configureServer (…/vite/dist/node/cli.js:852:3)
      at async applyMiddlewares (…/vite/dist/node/chunks/node.js:26114:84)
      at async _createServer (…/vite/dist/node/chunks/node.js:26026:3)
      at async CAC.<anonymous> (…/vite/dist/node/cli.js:965:18)
```

Two details worth noting:

- The printed URL (`5180`) comes from `record.urls.local[0]` in the stale record, **not** from this
  run — this is what makes the failure look like "`--port` was ignored".
- The failure happens in `configureServer`, i.e. before `listen()`, so **no port value can avoid it**.

## Control (shows the guard itself works)

Replace `pid: 4` with the PID of any live process the current user *can* query (and keep the bogus
`startTime`): `stale.json` gets deleted and the server starts — the `startTime !== record.startTime`
branch fires. Only the "cannot query" case is broken.

## Workaround

```powershell
Remove-Item -Force node_modules\.vite\lock\*.json
# or
npx vite --bypass-lock
```

## How this was hit in the wild

A dev server was killed (terminal closed); Windows later reused its PID for `ipf_uf.exe` (Intel
Innovation Platform Framework service, runs as `SYSTEM`). From then on every `npm run dev` for that
project aborted, on every port, until `node_modules/.vite/lock/` was cleared by hand.

## Cleanup

```powershell
Remove-Item -Recurse -Force node_modules\.vite
```