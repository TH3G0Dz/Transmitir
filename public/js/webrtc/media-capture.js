export const QUALITY_PROFILES = Object.freeze({
  "720p60": { label: "720p · 60 FPS", width: 1280, height: 720, fps: 60, bitrate: 6_000_000 },
  "1080p30": { label: "1080p · 30 FPS", width: 1920, height: 1080, fps: 30, bitrate: 8_000_000 },
  "1080p60": { label: "1080p · 60 FPS", width: 1920, height: 1080, fps: 60, bitrate: 12_000_000 },
  "1080p120": { label: "1080p · até 120 FPS", width: 1920, height: 1080, fps: 120, bitrate: 24_000_000 },
  "1080p180": { label: "1080p · até 180 FPS", width: 1920, height: 1080, fps: 180, bitrate: 36_000_000 },
  "1440p60": { label: "1440p · 60 FPS", width: 2560, height: 1440, fps: 60, bitrate: 20_000_000 }
});

const audioCleanups = new WeakMap();

async function attachWindowAudio(stream, desktop) {
  if (!globalThis.MediaStreamTrackGenerator || !globalThis.AudioData) return;
  const id = await desktop.startWindowAudio();
  if (!id) return;
  const video = stream.getVideoTracks()[0];
  let unsubscribe, writer, track;
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    unsubscribe?.();
    video?.removeEventListener("ended", close);
    desktop.stopWindowAudio(id);
    writer?.close().catch(() => {});
    if (track) { track.stop(); stream.removeTrack(track); }
    audioCleanups.delete(stream);
    stream.dispatchEvent(new Event("captureaudiochange"));
  };
  try {
    if (!video || video.readyState !== "live") { close(); return; }
    track = new MediaStreamTrackGenerator({ kind: "audio" });
    writer = track.writable.getWriter();
    let timestamp = Math.round(performance.now() * 1000);
    unsubscribe = desktop.onWindowAudio((packetId, data) => {
      if (packetId !== id || closed) return;
      if (!data) { close(); return; }
      const numberOfFrames = data.byteLength / 4;
      const packetTime = timestamp;
      timestamp = Math.max(timestamp + numberOfFrames / 48000 * 1e6, Math.round(performance.now() * 1000));
      if (writer.desiredSize <= 0) return;
      const packet = new AudioData({ format: "s16", sampleRate: 48000, numberOfChannels: 2, numberOfFrames, timestamp: packetTime, data });
      writer.write(packet).catch(close).finally(() => packet.close());
    });
    stream.addTrack(track);
    audioCleanups.set(stream, close);
    video.addEventListener("ended", close, { once: true });
  } catch { close(); }
}

export async function captureScreen(profileKey, includeAudio) {
  const profile = QUALITY_PROFILES[profileKey] ?? QUALITY_PROFILES["1080p30"];
  if (!navigator.mediaDevices?.getDisplayMedia) throw new Error("Este dispositivo não oferece captura de tela compatível.");
  // A chamada começa diretamente após o clique do usuário, como exige a plataforma.
  const stream = await navigator.mediaDevices.getDisplayMedia({
    video: videoConstraints(profile),
    audio: includeAudio,
    systemAudio: "exclude",
    windowAudio: "exclude",
    surfaceSwitching: "exclude"
  });
  const desktop = globalThis.desktopApp;
  // Browsers may ignore picker hints. Only a confirmed browser tab keeps its native audio.
  if (desktop || !includeAudio || stream.getVideoTracks()[0]?.getSettings().displaySurface !== "browser") {
    for (const track of stream.getAudioTracks()) { track.stop(); stream.removeTrack(track); }
  }
  if (desktop && includeAudio) {
    try { await attachWindowAudio(stream, desktop); } catch { /* Video remains usable without process audio. */ }
  }
  return stream;
}

export function setCaptureContentHint(stream, hint) {
  const track = stream?.getVideoTracks()[0];
  if (!track || !["detail", "motion", "text"].includes(hint) || !("contentHint" in track)) return false;
  try { track.contentHint = hint; return track.contentHint === hint; }
  catch { return false; }
}

function videoConstraints({ width, height, fps }) {
  return { width: { ideal: width }, height: { ideal: height }, frameRate: { ideal: fps, max: fps } };
}

export async function applyCaptureProfile(stream, profileKey) {
  const track = stream.getVideoTracks()[0];
  if (!track) return;
  const profile = QUALITY_PROFILES[profileKey] ?? QUALITY_PROFILES["1080p30"];
  try {
    await track.applyConstraints(videoConstraints(profile));
    return profileKey;
  } catch {
    // A fonte e a plataforma podem ignorar ajustes após a escolha inicial.
    if (profile.fps > 60 && track.readyState === "live") return applyCaptureProfile(stream, "1080p60");
    return null;
  }
}

export function stopMedia(stream) {
  audioCleanups.get(stream)?.();
  for (const track of stream?.getTracks() ?? []) track.stop();
}
