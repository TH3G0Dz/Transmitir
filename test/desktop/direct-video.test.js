import { test } from "node:test";
import assert from "node:assert/strict";
import { monitorPoint } from "../../desktop/direct-video.js";
import { assembleFrames } from "../../public/js/webrtc/direct-viewer.js";
import { directHost } from "../../public/js/webrtc/direct-host.js";

test("a captura nativa exige o monitor escolhido, inclusive com coordenadas negativas", () => {
  const screen = {
    getAllDisplays: () => [{id: 7, bounds: {x: -1920, y: 0, width: 1920, height: 1080}}],
    dipToScreenPoint: point => point
  };
  assert.deepEqual(monitorPoint(screen, {id: "screen:2:0", display_id: "7"}), {x:-960, y:540});
  assert.equal(monitorPoint(screen, {id: "window:2:0", display_id: "7"}), null);
  assert.equal(monitorPoint(screen, {id: "screen:2:0", display_id: "8"}), null);
});

test("remonta um IDR grande com timestamp de 64 bits e rejeita excessos", () => {
  const frame = new Uint8Array(78000);
  const v = new DataView(frame.buffer);
  v.setUint32(0, frame.length - 24, true);
  v.setUint32(4, 1, true);
  v.setBigUint64(8, 6000000000n, true);
  let count = 0;
  const receive = assembleFrames((data, key, timestamp) => {
    count++;
    assert.equal(data.length, frame.length - 24);
    assert.equal(key, true);
    assert.equal(timestamp, 6000000000);
  });
  for (let i = 0; i < frame.length; i += 16384) receive(frame.slice(i,i+16384).buffer);
  assert.equal(count, 1);
  assert.throws(() => receive(new Uint32Array([3000000]).buffer));
  assert.throws(() => receive(new ArrayBuffer(16385)));
});

test("só pausa RTP após confirmação e restaura a mesma fonte ao perder o encoder", () => {
  let deliver, session;
  const track = { getSettings: () => ({displaySurface: "monitor"}) };
  const changes = [];
  const channel = {readyState:"open", close(){}, send(){}};
  const peer = {
    pc: {connectionState:"connected", createDataChannel: () => channel},
    sender: {async replaceTrack(t){changes.push(t)}}
  };
  const host = directHost({
    onVideoFrame(cb){deliver = cb},
    directVideo(key, id){session = id}
  }, new Map([[1,peer]]), () => ({getVideoTracks: () => [track]}), () => "1080p60");
  host.connect(peer);
  assert.equal(peer.direct, undefined);
  peer.upgraded = true;
  host.connect(peer);
  channel.onopen();
  assert.deepEqual(changes, []);
  channel.onmessage({data:"playing"});
  assert.deepEqual(changes, [null]);
  deliver(session, null);
  assert.deepEqual(changes, [null,track]);
});
