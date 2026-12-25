const mbps = (bits) => `${(bits / 1_000_000).toFixed(1)} Mbps`;

export function rate(now, prior, key) {
  if (!prior || now.id !== prior.id || now.timestamp <= prior.timestamp) return null;
  const delta = now[key] - prior[key];
  return Number.isFinite(delta) && delta >= 0 ? delta * 1000 / (now.timestamp - prior.timestamp) : null;
}

export function fpsRange(values) {
  const rates = values.filter(Number.isFinite).map(Math.round);
  if (!rates.length) return "—";
  const min = Math.min(...rates), max = Math.max(...rates);
  return min === max ? String(min) : `${min}–${max}`;
}

export function viewerRate(message) {
  return typeof message === "string" && /^fps:\d{1,3}$/.test(message) ? Number(message.slice(4)) : null;
}

export async function readPeerStats(peer) {
  const report = await peer.pc.getStats();
  let bitrate = null;
  let rtt = null;
  let lossRatio = null;
  let fps = null;
  let codecId = null;
  let codec = null;
  let captureFps = null;
  let encoder = null;
  for (const item of report.values()) {
    if (item.type === "outbound-rtp" && (item.kind ?? item.mediaType) === "video" && item.bytesSent != null) {
      const prior = peer.lastStats;
      const bytes = rate(item, prior, "bytesSent");
      if (bytes != null) bitrate = bytes * 8;
      fps = rate(item, prior, "framesEncoded") ?? item.framesPerSecond ?? null;
      const source = report.get(item.mediaSourceId);
      if (source) captureFps = rate(source, peer.lastSource, "frames") ?? source.framesPerSecond ?? null;
      peer.lastSource = source;
      peer.lastStats = item;
      encoder = item.encoderImplementation;
      codecId = item.codecId ?? codecId;
    }
    if (item.type === "remote-inbound-rtp" && (item.kind ?? item.mediaType) === "video") {
      if (item.roundTripTime != null) rtt = item.roundTripTime * 1000;
      if (item.fractionLost != null) lossRatio = item.fractionLost;
    }
  }
  if (codecId) codec = report.get(codecId)?.mimeType?.replace("video/", "") ?? null;
  return { bitrate: bitrate == null ? "—" : mbps(bitrate), bitrateBps: bitrate, rtt: rtt == null ? "—" : `${Math.round(rtt)} ms`, rttMs: rtt, lossRatio, fps, codec, captureFps, encoder };
}
