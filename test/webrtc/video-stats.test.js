import test from "node:test";
import assert from "node:assert/strict";
import { rate, fpsRange, viewerRate, readPeerStats } from "../../public/js/webrtc/stats-monitor.js";
import { applyCaptureProfile } from "../../public/js/webrtc/media-capture.js";

test("separa a captura, a codificação e a recepção", async () => {
  const report = new Map([
    ["camera", { id: "camera", type: "media-source", frames: 30, timestamp: 100 }],
    ["send", { id: "send", type: "outbound-rtp", kind: "video", mediaSourceId: "camera",
      bytesSent: 100, framesEncoded: 20, timestamp: 100, encoderImplementation: "ExternalEncoder" }]
  ]);
  const peer = { pc: { getStats: () => structuredClone(report) } };
  assert.equal((await readPeerStats(peer)).fps, null);
  Object.assign(report.get("camera"), { frames: 310, timestamp: 2100 });
  Object.assign(report.get("send"), { framesEncoded: 260, timestamp: 2100, bytesSent: 1100 });
  const stats = await readPeerStats(peer);
  assert.equal(stats.captureFps, 140);
  assert.equal(stats.fps, 120);
  assert.equal(stats.encoder, "ExternalEncoder");
  assert.equal(stats.bitrateBps, 4000);
  assert.equal(rate({ timestamp: 2100, framesReceived: 225 }, { timestamp: 100, framesReceived: 5 }, "framesReceived"), 110);
});

test("mede zero, descarta dados inválidos e separa conexões", () => {
  assert.equal(fpsRange([null, undefined]), "—");
  assert.equal(fpsRange([59.7, 119.8, null]), "60–120");
  assert.equal(viewerRate("fps:0"), 0);
  for (const input of ["leave", "fps:-1", "fps:9999", "fps:60.5", {}]) assert.equal(viewerRate(input), null);
  const sample = { id: "a", timestamp: 10, frames: 9 };
  for (const change of [{ id: "b" }, { timestamp: 10 }, { frames: 0 }]) {
    assert.equal(rate({ ...sample, timestamp: 20, ...change }, sample, "frames"), null);
  }
});

test("mantém a fonte ao recuar de 180 para 60 FPS", async () => {
  const attempts = [];
  const track = { readyState: "live", async applyConstraints({frameRate}) {
    attempts.push(frameRate.max);
    if (frameRate.max > 60) throw Error("unsupported");
  }};
  assert.equal(await applyCaptureProfile({ getVideoTracks: () => [track] }, "1080p180"), "1080p60");
  assert.deepEqual(attempts, [180, 60]);
});
