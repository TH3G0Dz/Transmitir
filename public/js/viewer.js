import { RoomSignal } from "./webrtc/room-signal.js";
import { SignalingClient } from "./webrtc/signaling-client.js";
import { createViewerPeerConnection } from "./webrtc/peer-connection.js";
import { rate } from "./webrtc/stats-monitor.js";
import { playDirect } from "./webrtc/direct-viewer.js";
const $ = (id) => document.getElementById(id);
const video = $("remoteVideo");
const overlay = $("viewerOverlay");
const status = $("viewerStatus");
const playButton = $("playButton");
const soundButton = $("soundButton");
const fullscreenButton = $("fullscreenButton");
const audioStatus = $("audioStatus");
let signal = null;
let peer = null;
let statsChannel;
let lastInbound;
let closeDirect;
const canvas = $("nativeVideo");
setInterval(async () => {
  const current = peer;
  if (!current || !canvas.hidden) return;
  try {
    const report = await current.getStats();
    if (current !== peer || !canvas.hidden) return;
    const inbound = [...report.values()].find(s => s.type === "inbound-rtp" && (s.kind ?? s.mediaType) === "video");
    if (!inbound) return;
    const received = rate(inbound, lastInbound, "framesReceived");
    const decoded = rate(inbound, lastInbound, "framesDecoded");
    lastInbound = inbound;
    if (received == null) return;
    const fps = Math.round(received);
    $("videoStats").textContent = `Recepção: ${fps} FPS` + (decoded == null ? "" : ` · Decodificação: ${Math.round(decoded)} FPS`);
    if (statsChannel?.readyState === "open" && !statsChannel.bufferedAmount) statsChannel.send("fps:" + fps);
  } catch { /* O espectador pode ter saído durante a leitura. */ }
}, 2000);
let retrying = false;
let retryTimer;
let recoveryAttempts = 0;
let wasLive = false;
let offerTimer;
const fragment = new URLSearchParams(location.hash.slice(1));
const fixed = fragment.has("key");

function recover() {
  if (retryTimer || overlay.classList.contains("ended")) return;
  const delay = Math.min(30000, 1500 * 2 ** recoveryAttempts++);
  setStatus("Reconectando…");
  setOverlay("Reconectando", "Tentando voltar à mesma sala automaticamente.", false, true);
  retryTimer = setTimeout(() => {
    retryTimer = undefined;
    if (peer?.connectionState === "connected") {
      if (!playbackBlocked) overlay.classList.add("hidden");
      setStatus("Ao vivo", true);
      return;
    }
    cleanup();
    void connect();
  }, delay);
}

function endBroadcast(reason) {
  wasLive = false;
  cleanup();
  setStatus("Transmissão encerrada");
  setOverlay("Transmissão encerrada", reason, true);
}
let playbackBlocked = false;
let pendingCandidates = [];
let peerGeneration = 0;

function setOverlay(title, text, ended = false, retry = false) {
  $("overlayTitle").textContent = title;
  $("overlayText").textContent = text;
  overlay.classList.toggle("ended", ended);
  audioStatus.hidden = ended;
  if (ended) playButton.classList.add("hidden");
  $("retryButton").classList.toggle("hidden", !retry);
  overlay.classList.remove("hidden");
}
function setStatus(text, connected = false) {
  status.innerHTML = "<i></i>";
  status.append(document.createTextNode(` ${text}`));
  status.classList.toggle("connected", connected);
}
function updateAudioStatus() {
  const tracks = video.srcObject?.getAudioTracks() ?? [];
  const available = tracks.some((track) => track.readyState === "live" && !track.muted);
  soundButton.disabled = !available;
  soundButton.textContent = available ? (video.muted ? "Ativar som" : "Silenciar") : "Sem áudio";
  soundButton.setAttribute("aria-label", available ? (video.muted ? "Ativar áudio" : "Silenciar áudio") : "Nenhuma faixa de áudio recebida");
  audioStatus.textContent = available
    ? (video.muted ? "Áudio recebido. Toque em “Ativar som” se estiver mudo." : "Áudio ativo.")
    : "A transmissão está sem áudio.";
}
function credentials() {
  if (fixed) {
    const roomId = fragment.get("room"), token = fragment.get("key");
    if (!/^[a-f0-9-]{36}$/.test(roomId) || !/^[\w-]{87}$/.test(token)) throw Error("Convite inválido");
    return { roomId, token };
  }
  const roomId = new URLSearchParams(location.search).get("room");
  const token = new URLSearchParams(location.hash.slice(1)).get("token");
  if (!roomId || !token) throw new Error("O link da sala está incompleto.");
  return { roomId, token };
}
async function getIceServers(roomId, token, role) {
  const response = await fetch("/api/ice", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ roomId, token, role }), cache: "no-store" });
  if (!response.ok) throw new Error("Não foi possível carregar a configuração de rede.");
  return (await response.json()).iceServers;
}

async function connect() {
  if (retrying) return;
  let invite;
  try { invite = credentials(); }
  catch {
    setStatus("Sem conexão");
    setOverlay("Link incompleto", "Peça ao transmissor que copie o link completo no estúdio e envie novamente.", true);
    return;
  }
  retrying = true;
  $("retryButton").disabled = true;
  setOverlay("Conectando", "Aguarde enquanto estabelecemos uma conexão segura."); setStatus("Conectando à sala…");
  try {
    const { roomId, token } = invite;
    const client = fixed ? new RoomSignal() : new SignalingClient();
    signal = client;
    client.addEventListener("signal", event => { if (signal === client) void onSignal(event); });
    client.addEventListener("disconnected", () => {
      if (signal !== client || overlay.classList.contains("ended")) return;
      if (peer?.connectionState === "connected") return;
      if (fixed || wasLive) recover();
      else if (!retrying) fail("Conexão interrompida. Tente novamente.");
    });
    await client.connect({ roomId, role: "viewer", token });
    if (fixed) offerTimer = setTimeout(() => {
      if (client === signal && peer?.connectionState !== "connected") recover();
    }, 18000);
    setOverlay("Aguardando transmissão", "Você entrou na sala. A conexão de vídeo está sendo negociada.");
  } catch (error) {
    const unavailable = error.message === "room_unavailable";
    const message = unavailable
      ? "A transmissão não está disponível. Verifique se o link está correto e se o transmissor iniciou a sala."
      : error.message === "room_full_or_offline" ? "A sala está cheia ou o transmissor não está conectado." : error.message;
    if ((fixed || wasLive) && !unavailable) recover();
    else fail(message, unavailable);
  } finally { retrying = false; $("retryButton").disabled = false; }
}

async function onSignal(event) {
  const message = event.detail;
  try {
    if (message.type === "offer") await acceptOffer(message);
    else if (message.type === "ice" && message.candidate) {
      if (peer?.remoteDescription) await peer.addIceCandidate(message.candidate);
      else pendingCandidates.push(message.candidate);
    }
    else if (message.type === "room-ended") {
      const reason = message.reason === "host_disconnected" ? "O transmissor não conseguiu reconectar à sala." : message.reason === "expired" ? "A sala expirou por inatividade." : "O transmissor encerrou a sala.";
      endBroadcast(reason);
    } else if (message.type === "error") {
      clearTimeout(offerTimer);
      const text = message.code === "room_full_or_offline" ? "A sala está cheia ou o transmissor não está conectado." : `Não foi possível entrar na sala (${message.code}).`;
      if (peer?.connectionState === "connected") return;
      fail(text, message.code === "room_unavailable");
    }
  } catch (error) { if (fixed || wasLive) recover(); else fail(`Falha ao iniciar o vídeo: ${error.message}`); }
}

async function acceptOffer(message) {
  const generation = ++peerGeneration;
  cleanupPeer(true);
  const client = signal;
  try {
    const { roomId, token } = credentials();
    const iceServers = fixed ? message.iceServers : await getIceServers(roomId, token, "viewer");
    if (generation !== peerGeneration || signal !== client || !client?.connected) return;
    let newPeer;
    newPeer = createViewerPeerConnection(iceServers, {
      onTrack: async ({ streams, track }) => {
        if (peer !== newPeer) return;
        if (streams[0]) video.srcObject = streams[0];
        track.addEventListener("mute", updateAudioStatus);
        track.addEventListener("unmute", updateAudioStatus);
        updateAudioStatus();
        try { await video.play(); } catch {
          playbackBlocked = true;
          setOverlay("Toque para reproduzir", "O navegador precisa de um toque para iniciar o vídeo.", false);
          playButton.classList.remove("hidden");
        }
      },
      onIceCandidate: (candidate) => { if (peer === newPeer && signal === client && client.connected) client.send({ type: "ice", target: message.from, candidate }); },
      onStateChange: (connectionState) => {
        if (peer !== newPeer) return;
        if (connectionState === "connected") {
          clearTimeout(retryTimer); retryTimer = undefined;
          clearTimeout(offerTimer);
          wasLive = true; recoveryAttempts = 0;
          updateAudioStatus();
          if (!playbackBlocked) overlay.classList.add("hidden");
          setStatus("Ao vivo", true);
        } else if (connectionState === "failed") recover();
        else if (connectionState === "disconnected") { setStatus("Reconectando…"); setOverlay("Reconectando", "A conexão foi interrompida temporariamente."); }
        else if (connectionState === "closed") recover();
      }
    });
    newPeer.ondatachannel = ({ channel }) => {
      if (channel.label === "th-h264" && peer === newPeer) {
        closeDirect?.();
        closeDirect = playDirect(channel, canvas, (fps, decoded, drawn, p95) => {
          $("videoStats").textContent = `NVENC · Recepção: ${fps} FPS · Decodificação: ${decoded} FPS · Desenho: ${drawn} FPS · P95: ${p95 ?? "—"} ms`;
          if (statsChannel?.readyState === "open") statsChannel.send("fps:" + fps);
        }, playing => {
          lastInbound = null;
          $("videoStats").textContent = playing ? "DXGI + NVENC" : "";
          if (playing) overlay.classList.add("hidden");
        });
        return;
      }
      if (channel.label !== "broadcast" || peer !== newPeer) return;
      statsChannel = channel;
      if (globalThis.VideoDecoder && globalThis.EncodedVideoChunk && !video.webkitEnterFullscreen) {
        const ready = () => channel.send("h264-ready");
        if (channel.readyState === "open") ready();
        else channel.onopen = ready;
      }
      const leave = () => {
        if (peer === newPeer && channel.readyState === "open") channel.send("leave");
      };
      window.addEventListener("pagehide", leave, { once: true });
      channel.onmessage = ({ data }) => {
        if (peer === newPeer && data === "ended") endBroadcast("O transmissor encerrou a sala.");
      };
      channel.onclose = () => {
        window.removeEventListener("pagehide", leave);
        if (peer === newPeer && !signal?.connected && newPeer.connectionState !== "connected") recover();
      };
    };
    peer = newPeer;
    await newPeer.setRemoteDescription(message.description);
    if (peer !== newPeer || generation !== peerGeneration || signal !== client) return;
    for (const candidate of pendingCandidates.splice(0)) await newPeer.addIceCandidate(candidate);
    const answer = await newPeer.createAnswer();
    if (peer !== newPeer || generation !== peerGeneration || signal !== client) return;
    await newPeer.setLocalDescription(answer);
    if (peer !== newPeer || generation !== peerGeneration || signal !== client || !client.connected) return;
    client.send({ type: "answer", target: message.from, description: newPeer.localDescription });
  } catch (error) {
    if (generation === peerGeneration && signal === client) throw error;
  }
}

function cleanupPeer(keepCandidates = false) {
  closeDirect?.();
  closeDirect = null;
  const previous = peer;
  peer = statsChannel = lastInbound = null;
  $("videoStats").textContent = "";
  if (!keepCandidates) pendingCandidates = [];
  video.srcObject = null;
  previous?.close();
}
function cleanup() { clearTimeout(offerTimer); clearTimeout(retryTimer); retryTimer = undefined; peerGeneration += 1; cleanupPeer(); const previous = signal; signal = null; previous?.close(); }
function fail(message, ended = false) {
  setStatus("Desconectado");
  setOverlay(ended ? "Sala indisponível" : "Conexão interrompida", message, ended, !ended);
}

$("retryButton").addEventListener("click", () => { cleanup(); connect(); });
soundButton.addEventListener("click", async () => {
  if (!video.srcObject?.getAudioTracks().some((track) => track.readyState === "live")) return;
  video.muted = !video.muted;
  updateAudioStatus();
  if (!video.muted) { try { await video.play(); } catch { /* O navegador pode exigir novo gesto. */ } }
});
playButton.addEventListener("click", async () => {
  video.muted = true;
  try { await video.play(); playbackBlocked = false; }
  catch { setOverlay("Reprodução bloqueada", "Toque novamente ou verifique se o navegador permite reproduzir este vídeo.", false); }
});
function setFullscreenLabel(fullscreen) {
  fullscreenButton.textContent = fullscreen ? "Sair da tela cheia" : "Tela cheia";
  fullscreenButton.setAttribute("aria-label", fullscreen ? "Sair da tela cheia" : "Entrar em tela cheia");
}
async function toggleFullscreen() {
  const target = document.querySelector(".viewer-video-wrap");
  const fullscreen = document.fullscreenElement || document.webkitFullscreenElement || target.classList.contains("immersive");
  if (fullscreen) {
    target.classList.remove("immersive");
    document.body.classList.remove("viewer-immersive");
    try {
      if (document.exitFullscreen) await document.exitFullscreen();
      else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
    } catch { /* Sai do modo visual local mesmo se o navegador negar a API. */ }
    setFullscreenLabel(false);
    return;
  }

  // iPhone Safari supports fullscreen playback on the video, but not arbitrary page elements.
  if (!document.fullscreenEnabled && typeof video.webkitEnterFullscreen === "function") {
    try { video.controls = true; video.webkitEnterFullscreen(); setFullscreenLabel(true); return; } catch { video.controls = false; /* Tenta o modo visual abaixo. */ }
  }
  if (typeof target.requestFullscreen === "function") {
    try { await target.requestFullscreen(); setFullscreenLabel(true); return; } catch { /* Usa a alternativa de tela expandida. */ }
  }
  if (typeof video.webkitEnterFullscreen === "function") {
    try { video.controls = true; video.webkitEnterFullscreen(); setFullscreenLabel(true); return; } catch { video.controls = false; /* Usa a alternativa de tela expandida. */ }
  }
  target.classList.add("immersive");
  document.body.classList.add("viewer-immersive");
  setFullscreenLabel(true);
}
fullscreenButton.addEventListener("click", () => { void toggleFullscreen(); });
document.addEventListener("fullscreenchange", () => setFullscreenLabel(Boolean(document.fullscreenElement)));
document.addEventListener("webkitfullscreenchange", () => setFullscreenLabel(Boolean(document.webkitFullscreenElement)));
video.addEventListener("webkitendfullscreen", () => { video.controls = false; setFullscreenLabel(false); });
video.addEventListener("playing", () => { playbackBlocked = false; playButton.classList.add("hidden"); overlay.classList.add("hidden"); setStatus("Ao vivo", true); });
window.addEventListener("pageshow", event => {
  if (event.persisted) { cleanup(); void connect(); }
});
connect();
