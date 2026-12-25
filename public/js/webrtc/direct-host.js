import { applyCaptureProfile } from "./media-capture.js";

// Single NVENC session. Only upgraded viewers switch away from the RTP track.
export function directHost(desktop, peers, getSource, getQuality) {
  let session = 0, running = false, frames = 0, bytes = 0, size, started;
  let watchdog;
  let reduced;
  function updatePreview() {
    const source = getSource();
    const track = source?.getVideoTracks()[0];
    if (!track?.applyConstraints) return;
    const nativeOnly = running && peers.size && [...peers.values()].every(p => p.native);
    if (nativeOnly && reduced !== source) {
      reduced = source;
      track.applyConstraints({ frameRate: { max: 8 }, width: { max: 960 } }).catch(() => {});
    } else if (!nativeOnly && reduced === source) {
      reduced = null;
      void applyCaptureProfile(source, getQuality());
    }
  }
  function stop() {
    if (running) desktop.directVideo(null, ++session);
    running = false;
    clearTimeout(watchdog);
    updatePreview();
  }

  function fallback(peer) {
    const channel = peer.direct;
    if (!channel) return updatePreview();
    peer.direct = null;
    channel.close();
    if (peer.native && peer.pc.signalingState !== "closed") {
      const track = getSource()?.getVideoTracks()[0];
      if (track) peer.sender.replaceTrack(track).catch(() => peer.pc.close());
    }
    peer.native = false;
    peer.received = null;
    updatePreview();
    if (![...peers.values()].some(p => p.direct)) stop();
  }

  function reset() {
    stop();
    for (const peer of peers.values()) fallback(peer);
  }

  function start() {
    frames = bytes = 0;
    started = performance.now();
    running = true;
    desktop.directVideo(getQuality(), ++session);
    watchdog = setTimeout(reset, 5000);
  }

  function connect(peer) {
    const track = getSource()?.getVideoTracks()[0];
    if (peer.direct || !desktop?.directVideo || !track || track.getSettings().displaySurface !== "monitor") return;
    if (peer.pc.connectionState !== "connected" || !peer.upgraded) return;
    const channel = peer.direct = peer.pc.createDataChannel("th-h264");
    peer.needsKey = true;
    channel.onopen = () => {
      if (peer.direct !== channel) return;
      if (running) desktop.requestIDR();
      else start();
    };
    channel.onclose = channel.onerror = () => {
      if (channel === peer.direct) fallback(peer);
    };
    channel.onmessage = ({data}) => {
      if (peer.direct !== channel || data !== "playing" || peer.native) return;
      peer.native = true;
      updatePreview();
      peer.sender.replaceTrack(null).catch(() => fallback(peer));
    };
  }

  desktop?.onVideoFrame?.((id, packet) => {
    if (!running || id !== session) return;
    if (!packet) return reset();
    clearTimeout(watchdog);
    watchdog = setTimeout(reset, 3000);
    const view = new DataView(packet.buffer, packet.byteOffset, packet.byteLength);
    if (view.getUint32(4, true)) {
      size = view.getUint32(16, true) + "×" + view.getUint32(20, true);
    }
    frames++;
    for (const peer of peers.values()) {
      const channel = peer.direct;
      if (channel?.readyState !== "open") continue;
      if (peer.needsKey && !view.getUint32(4, true)) continue;
      peer.needsKey = false;
      if (channel.bufferedAmount > 512 * 1024) { fallback(peer); continue; }
      try {
        // Ordered chunks keep large IDRs below the negotiated SCTP message limit.
        for (let offset = 0; offset < packet.length; offset += 16384) {
          channel.send(packet.subarray(offset, offset + 16384));
        }
        bytes += packet.length;
      } catch { fallback(peer); }
    }
  });

  function stats() {
    if (!running || ![...peers.values()].some(p => p.native)) return null;
    const now = performance.now(), elapsed = Math.max(1, now - started);
    const sample = { fps: frames * 1000 / elapsed, bitrate: bytes * 8000 / elapsed, size };
    started = now;
    frames = bytes = 0;
    return sample;
  }
  return { connect, reset, fallback, stats, updatePreview };
}
