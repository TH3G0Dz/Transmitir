import { identity, RoomSignal } from "./webrtc/room-signal.js";
import { playerOrigin } from "./webrtc/service.js";
import { captureScreen, applyCaptureProfile, setCaptureContentHint, stopMedia, QUALITY_PROFILES } from "./webrtc/media-capture.js";
import { SignalingClient } from "./webrtc/signaling-client.js";
import { applySenderBitrate, tunePeers } from "./webrtc/quality-controller.js";
import { createHostPeerConnection } from "./webrtc/peer-connection.js";
import { readPeerStats, fpsRange, viewerRate } from "./webrtc/stats-monitor.js";
import { directHost } from "./webrtc/direct-host.js";

const $ = (id) => document.getElementById(id);
const ui = { start: $("startButton"), changeSource: $("changeSourceButton"), stop: $("stopButton"), quality: $("quality"), contentMode: $("contentMode"), audio: $("audioToggle"), preview: $("preview"), empty: $("previewEmpty"), badge: $("liveBadge"), state: $("connectionState"), count: $("viewerCount"), link: $("shareLink"), share: $("sharePanel"), message: $("hostMessage"), copy: $("copyButton"), copyStatus: $("copyStatus"), resolutionStat: $("resolutionStat"), bitrateStat: $("bitrateStat"), rttStat: $("rttStat"), codecStat: $("codecStat") };
const fixed = Boolean(globalThis.desktopApp && new URLSearchParams(location.search).has("fixed"));
let viewerUrl = "";
let publicOrigin = null;
let lastInvite = "";

function updateInvite() {
  if (!viewerUrl) return;
  if (fixed) {
    ui.link.value = viewerUrl;
    ui.copy.disabled = false;
    ui.copyStatus.textContent = "Quem tiver o link pode assistir até o fim da transmissão.";
    return;
  }
  const local = new URL(viewerUrl);
  const url = publicOrigin ? publicOrigin + local.pathname + local.search + local.hash : viewerUrl;
  ui.copy.disabled = Boolean(globalThis.desktopApp && !publicOrigin);
  ui.link.value = ui.copy.disabled ? "" : url;
  if (globalThis.desktopApp && !publicOrigin) {
    ui.copyStatus.textContent = "Preparando o link público. Assim que estiver disponível, copie e envie aos espectadores.";
  } else {
    ui.copyStatus.textContent = lastInvite && lastInvite !== url
      ? "O endereço mudou. Copie e envie o novo link aos espectadores."
      : "Qualquer pessoa com o link pode entrar enquanto a sala estiver ativa.";
    lastInvite = url;
  }
}
globalThis.desktopApp?.onNetwork?.(state => {
  publicOrigin = state.origin ?? null;
  $("networkPanel").classList.remove("hidden");
  $("networkStatus").textContent = publicOrigin || fixed ? state.message : "Conectando à internet · " + state.message;
  $("retryNetwork").classList.toggle("hidden", !state.retry);
  updateInvite();
});
$("retryNetwork").addEventListener("click", () => globalThis.desktopApp.retryNetwork());

let stream = null;
let signal = null;
let roomId = null;
let hostToken = null;
let hostJoined = false;
let reconnectingSignal = false;
let reconnectGeneration = 0;
const peers = new Map();
const direct = directHost(globalThis.desktopApp, peers, () => stream, () => ui.quality.value);
const pendingPeers = new Map();
let viewerLimit = 10;

function refreshCount() {
  if (!peers.size) resetStats();
  updateCount(new Set([...peers.keys(), ...pendingPeers.keys()]).size);
}

function releasePeer(id, peer) {
  if (peers.get(id) !== peer) return;
  peers.delete(id);
  peer.pc.close();
  direct.fallback(peer);
  refreshCount();
  updateConnection();
}

// The public tunnel carries signaling. A live direct connection survives its loss.
function detachViewer(id) {
  pendingPeers.delete(id);
  const peer = peers.get(id);
  if (peer) {
    peer.detached = true;
    if (["closed", "closing"].includes(peer.control.readyState) ||
        (peer.control.readyState !== "open" && peer.pc.connectionState !== "connected")) releasePeer(id, peer);
  }
  refreshCount();
}

function finishPeer({ pc, control }) {
  if (control.readyState !== "open") return pc.close();
  try { control.send("ended"); } catch { return pc.close(); }
  // Give the end notification time to reach viewers without a WebSocket.
  setTimeout(() => pc.close(), 1500);
}

function showMessage(text, bad = false) { ui.message.textContent = text; ui.message.classList.toggle("error", bad); }
function updateCount(count) { ui.count.textContent = `${count} ${count === 1 ? "espectador" : "espectadores"}`; }
function updateConnection() {
  const states = [...peers.values()].map((item) => item.pc.connectionState);
  if (!stream) ui.state.textContent = "Nenhuma transmissão ativa";
  else if (!states.length) ui.state.textContent = "Aguardando espectadores";
  else if (states.includes("connected")) ui.state.textContent = "Conectado com espectador";
  else if (states.includes("failed")) ui.state.textContent = "Uma conexão falhou; tentando recuperar";
  else ui.state.textContent = "Negociando conexão…";
}

async function fetchIce(roomId, token, role) {
  if (fixed) token = null;
  const response = await fetch("/api/ice", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ roomId, token, role }), cache: "no-store" });
  if (!response.ok) throw new Error("Não foi possível carregar a configuração de rede.");
  return (await response.json()).iceServers;
}

async function makePeer(viewerId) {
  if (peers.has(viewerId) || pendingPeers.has(viewerId) || !stream || !signal?.connected) return;
  if (new Set([...peers.keys(), ...pendingPeers.keys()]).size >= viewerLimit) {
    signal.send({ type: "reject-viewer", target: viewerId });
    return;
  }
  const currentSignal = signal;
  const currentRoomId = roomId;
  const currentHostToken = hostToken;
  pendingPeers.set(viewerId, currentSignal);
  let peer;
  try {
    const iceServers = await fetchIce(currentRoomId, currentHostToken, "host");
    if (pendingPeers.get(viewerId) !== currentSignal || signal !== currentSignal || !stream || !currentSignal.connected) return;
    const { pc, sender, audioSender, preferredCodec } = createHostPeerConnection(stream, iceServers, {
      onIceCandidate: (candidate) => { if (peers.get(viewerId)?.pc === pc && !peer?.detached && signal?.connected) signal.send({ type: "ice", target: viewerId, candidate }); },
      onStateChange: updateConnection
    });
    if (preferredCodec) ui.codecStat.textContent = `${preferredCodec} priorizado`;
    const control = pc.createDataChannel("broadcast");
    control.onmessage = ({ data }) => {
      if (data === "leave") return releasePeer(viewerId, peer);
      if (data === "h264-ready" && !peer.upgraded) {
        peer.upgraded = true;
        direct.connect(peer);
        return;
      }
      const fps = viewerRate(data);
      if (fps !== null) peer.received = { fps, at: performance.now() };
    };
    control.onclose = () => { if (fixed || peer.detached) releasePeer(viewerId, peer); };
    pc.addEventListener("connectionstatechange", () => {
      if (pc.connectionState === "connected" && peer.upgraded) direct.connect(peer);
      if ((fixed || peer.detached) && ["failed", "closed"].includes(pc.connectionState)) releasePeer(viewerId, peer);
    });
    peer = { pc, control, sender, audioSender, lastStats: null, pendingCandidates: [] };
    peers.set(viewerId, peer);
    direct.updatePreview();
    if (fixed) {
      const timeout = setTimeout(() => releasePeer(viewerId, peer), 45000);
      control.onopen = () => clearTimeout(timeout);
    }
    await applySenderBitrate(sender, ui.quality.value);
    if (peers.get(viewerId) !== peer || signal !== currentSignal || !currentSignal.connected) return;
    const offer = await pc.createOffer();
    if (peers.get(viewerId) !== peer || signal !== currentSignal || !currentSignal.connected) return;
    await pc.setLocalDescription(offer);
    if (peers.get(viewerId) !== peer || signal !== currentSignal || !currentSignal.connected) return;
    currentSignal.send({ type: "offer", target: viewerId, description: pc.localDescription, ...(fixed ? { iceServers } : {}) });
    updateConnection();
  } catch (error) {
    if (peers.get(viewerId) === peer) peers.delete(viewerId);
    peer?.pc.close();
    if (pendingPeers.get(viewerId) === currentSignal) showMessage(`Falha ao negociar a conexão: ${error.message}`, true);
  } finally {
    if (pendingPeers.get(viewerId) === currentSignal) pendingPeers.delete(viewerId);
  }
}

async function handleSignal({ detail: message }) {
  try {
    if (message.type === "viewer-joined") {
      const creating = makePeer(message.viewerId);
      refreshCount();
      await creating;
      refreshCount();
    } else if (message.type === "viewer-left") {
      detachViewer(message.viewerId);
    } else if (message.type === "answer") {
      const peer = peers.get(message.from); if (peer) {
        await peer.pc.setRemoteDescription(message.description);
        await applySenderBitrate(peer.sender, ui.quality.value);
        for (const candidate of peer.pendingCandidates.splice(0)) await peer.pc.addIceCandidate(candidate);
      }
    } else if (message.type === "ice") {
      const peer = peers.get(message.from); if (peer && message.candidate) {
        if (peer.pc.remoteDescription) await peer.pc.addIceCandidate(message.candidate);
        else peer.pendingCandidates.push(message.candidate);
      }
    } else if (message.type === "error") {
      showMessage(friendlyError(message.code), true);
    }
  } catch (error) { showMessage(`Falha ao negociar a conexão: ${error.message}`, true); }
}

function friendlyError(code) {
  const messages = { target_unavailable: "Um espectador desconectou antes de concluir a conexão.", rate_limited: "Muitas mensagens em pouco tempo. Aguarde e tente novamente." };
  return messages[code] ?? `O servidor informou um problema (${code}).`;
}

function observeSignal(client) {
  client.addEventListener("signal", (event) => { if (signal === client) void handleSignal(event); });
  client.addEventListener("disconnected", () => {
    if (signal === client && hostJoined && stream) {
      ui.state.textContent = "Reconectando sinalização…";
      showMessage("Sinalização interrompida. Tentando reconectar à sala…");
      void reconnectSignal();
    }
  });
}

function connectSignal() {
  const client = fixed ? new RoomSignal(hostToken) : new SignalingClient();
  signal = client;
  observeSignal(client);
  return client.connect({ roomId, role: "host", token: hostToken });
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function reconnectSignal() {
  if (reconnectingSignal || !stream || !roomId || !hostToken) return;
  reconnectingSignal = true;
  hostJoined = false;
  const generation = ++reconnectGeneration;
  try {
    for (let attempt = 0; fixed || attempt < 5; attempt++) {
      const delay = attempt ? Math.min(15000, 500 * 2 ** (attempt - 1)) : 0;
      if (delay) await wait(delay);
      if (generation !== reconnectGeneration || !stream) return;
      const client = fixed ? new RoomSignal(hostToken) : new SignalingClient();
      signal = client;
      observeSignal(client);
      try {
        const joined = await client.connect({ roomId, role: "host", token: hostToken, timeoutMs: fixed ? 15000 : 3500 });
        if (generation !== reconnectGeneration || !stream) { client.close(); return; }
        if (!client.connected) { if (signal === client) signal = null; client.close(); continue; }
        hostJoined = true;
        const present = new Set(joined.viewerIds);
        for (const [id, existing] of peers) {
          if (fixed && existing.pc.connectionState === "connected") continue;
          if (!present.has(id)) detachViewer(id);
          else if (existing.pc.connectionState !== "connected") releasePeer(id, existing);
        }
        pendingPeers.clear();
        ui.badge.classList.add("live"); ui.badge.innerHTML = "<i></i> Ao vivo";
        refreshCount();
        updateConnection();
        await Promise.all((joined.viewerIds ?? []).map(makePeer));
        refreshCount();
        if (!client.connected) { hostJoined = false; continue; }
        if (generation === reconnectGeneration) showMessage("Conexão restabelecida. O convite continua válido.");
        return;
      } catch {
        if (signal === client) signal = null;
        client.close();
      }
    }
    if (generation === reconnectGeneration && stream) {
      ui.badge.classList.remove("live"); ui.badge.innerHTML = "<i></i> Sinalização desconectada";
      ui.state.textContent = "Sem conexão com a sala";
      showMessage("Não foi possível reconectar. A captura continua neste computador, mas a sala pode ter sido encerrada. Encerre e inicie uma nova transmissão.", true);
    }
  } finally {
    if (generation === reconnectGeneration) reconnectingSignal = false;
  }
}

function watchVideoTrack(track) {
  track.addEventListener("ended", () => {
    if (stream?.getVideoTracks()[0] === track) stop();
  });
}

function resetStats() {
  $("encoderStat").title = "";
  for (const id of ["captureFps", "encodeFps", "receiveFps", "encoderStat"]) $(id).textContent = "—";
  ui.bitrateStat.textContent = ui.rttStat.textContent = ui.codecStat.textContent = "—";
  const settings = stream?.getVideoTracks()[0]?.getSettings();
  ui.resolutionStat.textContent = settings?.width
    ? `${settings.width}×${settings.height}`
    : "—";
}

function updatePreviewDetails(source) {
  function updateAudio() {
    if (stream !== source) return;
    $("captureAudioStatus").textContent = source.getAudioTracks().some((track) => track.readyState === "live")
      ? (globalThis.desktopApp ? "Áudio do aplicativo" : "Áudio da guia") : "Sem áudio";
  }
  updateAudio();
  source.addEventListener("captureaudiochange", updateAudio);
  source.getAudioTracks()[0]?.addEventListener("ended", updateAudio, { once: true });
  ui.preview.srcObject = source;
  ui.empty.classList.add("hidden");
  for (const peer of peers.values()) peer.received = peer.lastStats = peer.lastSource = null;
  resetStats();
}

async function replacePeerSource(peer, videoTrack, audioTrack) {
  if (peer.pc.signalingState === "closed") return;
  await Promise.all([
    peer.sender.replaceTrack(videoTrack),
    peer.audioSender.replaceTrack(audioTrack)
  ]);
}

async function changeSource() {
  if (!stream || ui.changeSource.disabled) return;
  ui.changeSource.disabled = true;
  showMessage("Escolha a nova tela ou janela no aplicativo…");
  let nextStream;
  const previousStream = stream;
  try {
    // getDisplayMedia must be called directly from this button gesture.
    nextStream = await captureScreen(ui.quality.value, ui.audio.checked);
    if (stream !== previousStream) { stopMedia(nextStream); return; }
    const nextVideo = nextStream.getVideoTracks()[0];
    if (!nextVideo) throw new Error("A fonte escolhida não forneceu vídeo.");
    const nextAudio = nextStream.getAudioTracks()[0] ?? null;
    direct.reset();
    setCaptureContentHint(nextStream, ui.contentMode.value);
    stream = nextStream;
    watchVideoTrack(nextVideo);
    updatePreviewDetails(nextStream);
    // End the old source before a peer can receive new video alongside its old audio.
    stopMedia(previousStream);
    await Promise.all([...peers].map(async ([id, peer]) => {
      try {
        await replacePeerSource(peer, nextVideo, nextAudio);
        if (stream === nextStream) direct.connect(peer);
      }
      catch {
        if (peers.get(id) !== peer || stream !== nextStream) return;
        peer.pc.close();
        peers.delete(id);
        pendingPeers.delete(id);
        await makePeer(id);
        refreshCount();
      }
    }));
    if (stream === nextStream) showMessage("Fonte alterada. A sala e o link continuam os mesmos.");
  } catch (error) {
    if (stream !== previousStream) return;
    stopMedia(nextStream);
    if (error.name === "NotAllowedError" || error.name === "AbortError") {
      showMessage("Seleção cancelada. A transmissão atual continua.");
    } else {
      showMessage(`Não foi possível mudar a fonte: ${error.message}`, true);
    }
  } finally {
    ui.changeSource.disabled = false;
  }
}

async function start() {
  if (stream) return;
  ui.start.disabled = true;
  showMessage("Aguardando sua escolha de tela…");
  let capturePromise;
  try { capturePromise = captureScreen(ui.quality.value, ui.audio.checked); }
  catch (error) { ui.start.disabled = false; showMessage(error.message, true); return; }
  try {
    stream = await capturePromise;
    setCaptureContentHint(stream, ui.contentMode.value);
    updatePreviewDetails(stream);
    if (fixed) {
      hostToken = await identity();
      roomId = crypto.randomUUID();
      const config = await (await fetch("/api/config")).json();
      viewerLimit = Math.min(config.maxViewers ?? 10, 10);
      viewerUrl = playerOrigin + "/#room=" + roomId + "&key=" + hostToken.id;
    } else {
      const response = await fetch("/api/rooms", { method: "POST" });
      if (!response.ok) throw new Error("Não foi possível criar uma sala. Verifique o serviço e tente novamente.");
      const room = await response.json(); roomId = room.roomId; hostToken = room.hostToken;
      viewerUrl = room.viewerUrl;
    }
    const joined = await connectSignal();
    if (stream.getVideoTracks()[0]?.readyState !== "live") throw Error("A fonte parou durante a conexão.");
    if (!fixed) viewerLimit = Math.min(joined.maxViewers ?? 10, 10);
    updateInvite(); ui.share.classList.remove("hidden");
    hostJoined = true;
    updateCount(joined.viewerCount);
    watchVideoTrack(stream.getVideoTracks()[0]);
    ui.start.classList.add("hidden"); ui.stop.disabled = false; ui.stop.classList.remove("hidden");
    ui.changeSource.classList.remove("hidden");
    if (!ui.copy.disabled) ui.copy.focus();
    ui.badge.classList.add("live"); ui.badge.innerHTML = "<i></i> Ao vivo";
    globalThis.desktopApp?.setBroadcasting(true);
    showMessage(stream.getAudioTracks().length ? "Transmissão ativa com áudio disponível." : ui.audio.checked ? "Transmissão ativa. A fonte escolhida não forneceu áudio." : "Transmissão ativa sem áudio.");
  } catch (error) {
    stopMedia(stream); stream = null; globalThis.desktopApp?.setBroadcasting(false); ui.preview.srcObject = null; ui.empty.classList.remove("hidden");
    $("captureAudioStatus").textContent = "Sem áudio";
    ui.share.classList.add("hidden"); viewerUrl = lastInvite = ui.link.value = "";
    signal?.close(); signal = null; hostJoined = false; roomId = null; hostToken = null; ui.start.disabled = false;
    resetStats();
    showMessage(error.message, true);
  }
}

function stop() {
  if (!stream && !signal) return;
  direct.reset();
  reconnectGeneration += 1; reconnectingSignal = false; hostJoined = false;
  try { signal?.send({ type: "end", target: "" }); } catch { /* Socket pode já ter caído. */ }
  for (const peer of peers.values()) finishPeer(peer); peers.clear();
  pendingPeers.clear();
  signal?.close(); signal = null;
  stopMedia(stream); stream = null; roomId = null; hostToken = null;
  globalThis.desktopApp?.setBroadcasting(false);
  ui.preview.srcObject = null; ui.empty.classList.remove("hidden");
  $("captureAudioStatus").textContent = "Sem áudio";
  ui.share.classList.add("hidden"); viewerUrl = lastInvite = ui.link.value = "";
  ui.start.classList.remove("hidden"); ui.start.disabled = false; ui.changeSource.disabled = false; ui.changeSource.classList.add("hidden"); ui.stop.disabled = true; ui.stop.classList.add("hidden");
  ui.badge.classList.remove("live"); ui.badge.innerHTML = "<i></i> Encerrado";
  resetStats();
  ui.start.focus();
  updateCount(0); updateConnection(); showMessage("Transmissão encerrada. Sua tela foi liberada.");
}

ui.start.addEventListener("click", start);
ui.changeSource.addEventListener("click", () => { void changeSource(); });
ui.stop.addEventListener("click", stop);
ui.copy.addEventListener("click", async () => {
  try { await navigator.clipboard.writeText(ui.link.value); ui.copyStatus.textContent = "Link copiado."; }
  catch { ui.link.select(); ui.copyStatus.textContent = "Copie o link selecionado."; }
});
ui.quality.addEventListener("change", async () => {
  if (!stream) return;
  const source = stream, requested = ui.quality.value;
  const applied = await applyCaptureProfile(source, requested);
  if (source !== stream || requested !== ui.quality.value) return;
  direct.reset();
  if (applied) ui.quality.value = applied;
  await tunePeers(peers, ui.quality.value);
  if (source === stream) for (const peer of peers.values()) direct.connect(peer);
  if (!applied) return showMessage("A fonte não aceitou o ajuste de captura.", true);
  if (requested !== applied) return showMessage("A fonte recusou a taxa solicitada. Ajustado para até 60 FPS.");
  showMessage(`Perfil solicitado: ${QUALITY_PROFILES[ui.quality.value].label}. O resultado depende do dispositivo e da rede.`);
});
ui.contentMode.addEventListener("change", async () => {
  if (!stream) return;
  const applied = setCaptureContentHint(stream, ui.contentMode.value);
  await tunePeers(peers, ui.quality.value);
  showMessage(applied
    ? "Preferência de fluidez ou nitidez atualizada."
    : "Este aplicativo não permite ajustar a otimização da captura.");
});

setInterval(async () => {
  if (!peers.size) return;
  try {
    const source = stream;
    const snapshot = [...peers];
    const statsList = await Promise.all(snapshot.map(([, peer]) => readPeerStats(peer)));
    if (source !== stream || snapshot.some(([id, peer]) => peers.get(id) !== peer)) return;
    const native = direct.stats();
    const rtp = statsList.filter((_, i) => !snapshot[i][1].native);
    const totalBps = rtp.reduce((sum, stats) => sum + (stats.bitrateBps ?? 0), native?.bitrate ?? 0);
    ui.bitrateStat.textContent = totalBps ? `${(totalBps / 1_000_000).toFixed(1)} Mbps` : "—";
    const rtts = statsList.map((stats) => stats.rttMs).filter((value) => value != null);
    ui.rttStat.textContent = rtts.length ? `${Math.round(rtts.reduce((sum, value) => sum + value, 0) / rtts.length)} ms méd.` : "—";
    ui.codecStat.textContent = [...new Set([native && "H264", ...rtp.map(s => s.codec)].filter(Boolean))].join(", ") || "Negociando";
    const settings = stream?.getVideoTracks()[0]?.getSettings();
    if (settings?.width) ui.resolutionStat.textContent = `${settings.width}×${settings.height}`;
    if (native?.size) ui.resolutionStat.textContent = native.size;
    $("captureFps").textContent = fpsRange([native?.fps, ...rtp.map(s => s.captureFps)]);
    $("encodeFps").textContent = fpsRange([native?.fps, ...rtp.map(s => s.fps)]);
    $("receiveFps").textContent = fpsRange(snapshot.map(([, { received }]) =>
      received && performance.now() - received.at < 6500 ? received.fps : null));
    const encoders = [...new Set([native && "DXGI + NVENC", ...rtp.map(s => s.encoder)].filter(Boolean))];
    $("encoderStat").title = encoders.join(", ");
    $("encoderStat").textContent = encoders.map(name => /NVIDIA/i.test(name) ? "NVIDIA" : name).join(", ") || "—";
  } catch { /* Estatísticas podem não estar disponíveis durante a negociação. */ }
}, 2000);

updateCount(0);
$("audioHelp").textContent = globalThis.desktopApp
  ? "Inclui todas as janelas do aplicativo escolhido. Tela inteira fica sem áudio."
  : "Escolha uma guia e permita o áudio. Janelas e telas inteiras ficam sem áudio.";
