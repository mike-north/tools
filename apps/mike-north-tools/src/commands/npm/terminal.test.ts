// Regression test for terminal contention: npm's "Press ENTER to open in
// the browser" prompt must get the Enter key, and the command must exit
// without an extra keypress. Runs the real CLI in a pseudo-terminal against
// a fake npm on PATH.
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const BIN = fileURLToPath(new URL("../../bin.ts", import.meta.url));

const FAKE_NPM = `#!/usr/bin/env node
const fs = require("node:fs");
const path = require("node:path");
const state = path.join(process.env.FAKE_NPM_STATE, "published");
const args = process.argv.slice(2);
if (args[0] === "--version") console.log("11.16.0");
else if (args[0] === "whoami") console.log("mike");
else if (args[0] === "view") {
  if (!fs.existsSync(state)) {
    console.error("npm error code E404");
    process.exit(1);
  }
  console.log(JSON.stringify(["0.0.0-development.0"]));
} else if (args[0] === "publish") {
  process.stdout.write("Press ENTER to open in the browser...\\n");
  const buffer = Buffer.alloc(16);
  fs.readSync(0, buffer, 0, 16, null);
  fs.writeFileSync(state, "");
  console.log("+ published");
} else process.exit(1);
`;

// Echoes the child's terminal output, presses Enter once npm asks, and
// gives up after 20 seconds (exit 124), which is what a swallowed Enter
// looks like.
const PTY = `
import os, pty, select, sys, time, signal
pid, fd = pty.fork()
if pid == 0:
    os.execvp(sys.argv[1], sys.argv[1:])
out, sent, deadline = b"", False, time.time() + 20
while True:
    done, status = os.waitpid(pid, os.WNOHANG)
    if done:
        break
    if time.time() > deadline:
        os.kill(pid, signal.SIGKILL)
        os.waitpid(pid, 0)
        sys.stdout.buffer.write(out)
        sys.exit(124)
    ready, _, _ = select.select([fd], [], [], 0.1)
    if ready:
        try:
            data = os.read(fd, 1024)
        except OSError:
            data = b""
        out += data
        if not sent and b"Press ENTER" in out:
            os.write(fd, b"\\n")
            sent = True
sys.stdout.buffer.write(out)
sys.exit(os.waitstatus_to_exitcode(status))
`;

const hasPty =
  process.platform !== "win32" &&
  spawnSync("python3", ["-c", "import pty"]).status === 0;

describe.runIf(hasPty)("npm bootstrap in a terminal", () => {
  it("lets npm read the Enter key and exits without another one", () => {
    const dir = mkdtempSync(join(tmpdir(), "npm-claim-pty-"));
    const bin = join(dir, "bin");
    const project = join(dir, "project");
    mkdirSync(bin);
    mkdirSync(project);
    writeFileSync(join(bin, "npm"), FAKE_NPM);
    chmodSync(join(bin, "npm"), 0o755);
    writeFileSync(
      join(project, "package.json"),
      JSON.stringify({ name: "solo", repository: "github:acme/solo" }),
    );
    const result = spawnSync(
      "python3",
      [
        "-c",
        PTY,
        process.execPath,
        "--conditions=@mike-north-tools/source",
        BIN,
        "npm",
        "bootstrap",
        "--all",
        "--format",
        "human",
      ],
      {
        cwd: project,
        encoding: "utf8",
        timeout: 30_000,
        env: {
          ...process.env,
          PATH: `${bin}:${process.env["PATH"] ?? ""}`,
          FAKE_NPM_STATE: dir,
          MIKE_NORTH_TOOLS_NO_LOCAL: "1",
        },
      },
    );
    expect(result.stdout).toContain("+ published");
    expect(result.stdout).toContain("✓ solo: created");
    expect(result.status).toBe(0);
  }, 40_000);
});
