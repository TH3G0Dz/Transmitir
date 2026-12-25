import assert from "node:assert/strict";
import test from "node:test";
import { identity, RoomSignal } from "../../public/js/webrtc/room-signal.js";

test("convite mantém a identidade do host e separa a negociação de cada espectador", async () => {
  const host = await identity();
  const viewer = await identity();
  const original = new RoomSignal();
  original.me = viewer;
  original.remote = host.id;
  const packets = [];
  original.broadcast = packet => packets.push(packet);
  original.send({ type: "join" });
  await original.outbox;
  assert.ok(!JSON.stringify(packets).includes(host.id));
  assert.equal(host.key.extractable, false);

  const resumed = new RoomSignal(host);
  resumed.connected = true;
  resumed.me = host;
  let joined;
  resumed.addEventListener("signal", event => { joined = event.detail; });
  await resumed.receive(packets[0]);
  assert.equal(joined.viewerId, viewer.id);
  const other = new RoomSignal(await identity());
  other.connected = true;
  other.me = other.host;
  await assert.rejects(other.receive(packets[0]));

  resumed.broadcast = packet => packets.push(packet);
  resumed.send({ type: "offer", target: viewer.id, description: { sdp: "private-sdp" } });
  await resumed.outbox;
  assert.ok(!JSON.stringify(packets).includes("private-sdp"));
  let offer;
  original.connected = true;
  original.addEventListener("signal", event => { offer = event.detail; });
  await original.receive(packets[1]);
  assert.equal(offer.description.sdp, "private-sdp");
  const tampered = { ...packets[1], body: "AA" };
  await assert.rejects(original.receive(tampered));
});
