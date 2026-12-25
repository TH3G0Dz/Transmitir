import { spawn } from "node:child_process";
import { QUALITY_PROFILES } from "../public/js/webrtc/media-capture.js";

export function monitorPoint(screen, source) {
  if (!source.id.startsWith("screen:") || !source.display_id) return null;
  const display = screen.getAllDisplays().find(item => String(item.id) === source.display_id);
  if (!display || display.rotation) return null;
  const { x, y, width, height } = display.bounds;
  return screen.dipToScreenPoint({ x: x + Math.floor(width / 2), y: y + Math.floor(height / 2) });
}

// The renderer cannot supply a monitor handle or coordinates.
export function installDirectVideo(ipcMain, screen, executable, trusted) {
  let point, child;
  function stop() {
    child?.kill();
    child = null;
  }
  function grant(source) {
    stop();
    point = source && monitorPoint(screen, source);
  }
  ipcMain.on("desktop:idr", event => {
    if (trusted(event.senderFrame) && child?.stdin.writable) child.stdin.write("i");
  });
  for (const event of ["display-added", "display-removed", "display-metrics-changed"]) {
    screen.on(event, () => grant(null));
  }
  ipcMain.on("desktop:direct", (event, key, session) => {
    if (!trusted(event.senderFrame)) return;
    stop();
    if (!key) return;
    const frame = event.senderFrame;
    const send = data => {
      if (!frame.detached && trusted(frame)) frame.send("desktop:h264", session, data);
    };
    if (!point || !Object.hasOwn(QUALITY_PROFILES, key)) return send(null);
    const {width, height, fps, bitrate} = QUALITY_PROFILES[key];
    const proc = child = spawn(executable, [point.x, point.y, width, height, fps, bitrate].map(String),
      { windowsHide: true, stdio: ["pipe", "pipe", "inherit"] });
    proc.stdin.on("error", () => proc.kill());
    let buffer = Buffer.alloc(0);
    proc.stdout.on("data", chunk => {
      if (proc !== child) return;
      buffer = buffer.length ? Buffer.concat([buffer, chunk]) : chunk;
      while (buffer.length >= 24) {
        const size = buffer.readUInt32LE() + 24;
        if (size <= 24 || size > 2097152) return proc.kill();
        if (buffer.length < size) break;
        send(buffer.subarray(0, size));
        buffer = buffer.subarray(size);
      }
    });
    proc.on("error", () => {}); // A failed spawn also emits close.
    proc.once("close", () => {
      if (child === proc) { child = null; send(null); }
    });
  });
  return grant;
}
