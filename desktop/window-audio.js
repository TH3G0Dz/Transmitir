import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";

export function selectedWindowHandle(sourceId) {
  return /^window:([1-9]\d*):\d+$/.exec(sourceId)?.[1] ?? null;
}

export function startWindowAudio(executable, handle, send) {
  const id = randomUUID();
  const child = spawn(executable, [handle], { windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
  const stop = () => child.kill();
  const ready = new Promise((resolve) => {
    const timeout = setTimeout(() => { stop(); resolve(false); }, 6500);
    let status = "";
    child.stderr.on("data", (bytes) => {
      status = (status + bytes.toString()).slice(-80);
      if (status.includes("READY\n") || status.includes("READY\r\n")) {
        clearTimeout(timeout);
        resolve(true);
      }
    });
    child.once("error", () => { clearTimeout(timeout); resolve(false); });
    child.once("close", () => { clearTimeout(timeout); resolve(false); send(id, null); });
  });
  // IPC packets contain exactly 20 ms of stereo PCM, even across pipe read boundaries.
  const packetSize = 3840;
  let pending = Buffer.alloc(0);
  child.stdout.on("data", (chunk) => {
    pending = pending.length ? Buffer.concat([pending, chunk]) : chunk;
    while (pending.length >= packetSize) {
      send(id, Uint8Array.from(pending.subarray(0, packetSize)));
      pending = pending.subarray(packetSize);
    }
  });
  return { id, ready, stop };
}
