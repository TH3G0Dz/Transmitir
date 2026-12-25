import { launchPublicTunnel } from "./public-tunnel.js";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { createServer } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { app, BrowserWindow, desktopCapturer, dialog, ipcMain, Menu, nativeImage, session, Tray, powerSaveBlocker } from "electron";
import { manageTunnel, proxyOrigin, sameOrigin, waitForHealth } from "./runtime.js";
import { selectedWindowHandle, startWindowAudio } from "./window-audio.js";
import { configureVideo } from "./video.js";
import { screen } from "electron";
import { installDirectVideo } from "./direct-video.js";

configureVideo(app);
const here = path.dirname(fileURLToPath(import.meta.url));
const preload = path.join(here, "preload.cjs");
const icon = path.join(here, "assets", "icon.png");
let mainWindow;
let pickerWindow;
let pickerResolve;
let pickerSources = new Map();
let serverProcess;
let tunnel;
let network = { message: "Preparando acesso público…" };
let tray;
let localOrigin;
let broadcasting = false;
let quitting = false;
let balloonShown = false;
let audioGrant = null;
let windowAudio = null;
let grantVideo;

function releaseAudio() {
  audioGrant = null;
  windowAudio?.stop();
  windowAudio = null;
}

const hasSingleInstanceLock = app.requestSingleInstanceLock();
if (!hasSingleInstanceLock) app.quit();


async function availablePort() {
  const probe = createServer();
  await new Promise((resolve, reject) => probe.once("error", reject).listen(0, "127.0.0.1", (error) => error ? reject(error) : resolve()));
  const { port } = probe.address();
  await new Promise((resolve, reject) => probe.close((error) => error ? reject(error) : resolve()));
  return port;
}

function cloudflaredPath() {
  if (app.isPackaged) return path.join(process.resourcesPath, "cloudflared.exe");
  const candidates = [
    path.join(app.getAppPath(), "vendor", "cloudflared.exe"),
    process.env.CLOUDFLARED_PATH,
    process.env["ProgramFiles(x86)"] && path.join(process.env["ProgramFiles(x86)"], "cloudflared", "cloudflared.exe"),
    process.env.ProgramFiles && path.join(process.env.ProgramFiles, "cloudflared", "cloudflared.exe")
  ].filter(Boolean);
  return candidates.find(existsSync);
}

let sleepBlocker;
function setBroadcasting(active) {
  if (active && sleepBlocker === undefined) sleepBlocker = powerSaveBlocker.start("prevent-app-suspension");
  if (!active && sleepBlocker !== undefined) {
    powerSaveBlocker.stop(sleepBlocker);
    sleepBlocker = undefined;
  }
  broadcasting = active;
  const status = broadcasting ? "Transmitindo em segundo plano" : "Pronto";
  tray?.setContextMenu(Menu.buildFromTemplate([
    { label: "Abrir TH Transmissões", click: showWindow },
    { label: status, enabled: false },
    { type: "separator" },
    { label: "Sair", click: requestQuit }
  ]));
}

function showWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.show();
  mainWindow.focus();
}

async function requestQuit() {
  if (broadcasting) {
    const { response } = await dialog.showMessageBox(mainWindow, {
      type: "warning",
      buttons: ["Continuar transmitindo", "Encerrar e sair"],
      defaultId: 0,
      cancelId: 0,
      title: "Transmissão ativa",
      message: "Sair encerrará a transmissão para todos os espectadores."
    });
    if (response === 0) return;
  }
  quitting = true;
  app.quit();
}

function finishPicker(sourceId) {
  if (!pickerResolve) return;
  const resolve = pickerResolve;
  pickerResolve = null;
  const window = pickerWindow;
  pickerWindow = null;
  if (window && !window.isDestroyed()) window.destroy();
  const source = pickerSources.get(sourceId) ?? null;
  pickerSources.clear();
  resolve(source);
}

async function captureSources() {
  const pickerId = pickerWindow?.getMediaSourceId();
  const sources = (await desktopCapturer.getSources({ types: ["screen", "window"], thumbnailSize: { width: 320, height: 180 } }))
    .filter((source) => source.id !== pickerId);
  pickerSources = new Map(sources.map((source) => [source.id, source]));
  return sources.map((source) => ({ id: source.id, name: source.name, thumbnail: source.thumbnail.toDataURL() }));
}

async function chooseSource() {
  if (pickerResolve) return null;
  const sources = await captureSources();
  pickerWindow = new BrowserWindow({
    parent: mainWindow,
    modal: true,
    width: 900,
    height: 650,
    minWidth: 620,
    minHeight: 420,
    show: false,
    title: "Escolher tela ou janela",
    webPreferences: { preload, contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  pickerWindow.setMenuBarVisibility(false);
  pickerWindow.on("closed", () => finishPicker(null));
  pickerWindow.once("ready-to-show", () => pickerWindow?.show());
  pickerWindow.webContents.once("did-finish-load", () => {
    pickerWindow?.webContents.send("desktop:sources", sources);
  });
  const choice = new Promise((resolve) => { pickerResolve = resolve; });
  await pickerWindow.loadFile(path.join(here, "picker.html"));
  return choice;
}

function configureCapture() {
  const encoder = path.join(app.isPackaged ? process.resourcesPath : path.join(here, "..", "vendor"), "dxgi-nvenc.exe");
  grantVideo = installDirectVideo(ipcMain, screen, encoder, frame =>
    frame && frame === mainWindow?.webContents.mainFrame && sameOrigin(frame.url, localOrigin));
  const trusted = (webContents, origin) => webContents === mainWindow?.webContents && sameOrigin(origin, localOrigin);
  session.defaultSession.setPermissionCheckHandler((webContents, permission, origin) =>
    ["display-capture", "clipboard-sanitized-write"].includes(permission) && trusted(webContents, origin));
  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback, details) =>
    callback(["display-capture", "clipboard-sanitized-write"].includes(permission) && trusted(webContents, details.requestingUrl)));
  session.defaultSession.setDisplayMediaRequestHandler(async (request, callback) => {
    if (!sameOrigin(request.securityOrigin, localOrigin) || request.frame !== mainWindow?.webContents.mainFrame || !request.userGesture) return callback({});
    try {
      const source = await chooseSource();
      if (!source || request.frame !== mainWindow?.webContents.mainFrame) return callback({});
      releaseAudio();
      grantVideo(source);
      audioGrant = request.audioRequested ? selectedWindowHandle(source.id) : null;
      callback({ video: source });
    } catch { callback({}); }
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 900,
    minHeight: 650,
    show: false,
    title: "TH Transmissões",
    icon,
    backgroundColor: "#101419",
    webPreferences: { preload, contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false }
  });
  mainWindow.setMenuBarVisibility(false);
  mainWindow.loadFile(path.join(here, "loading.html"));
  mainWindow.once("ready-to-show", () => mainWindow.show());
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  mainWindow.webContents.on("did-start-navigation", (details) => {
    if (details.isMainFrame && !details.isSameDocument) { grantVideo?.(null); releaseAudio(); setBroadcasting(false); }
  });
  mainWindow.webContents.on("render-process-gone", () => { grantVideo?.(null); releaseAudio(); setBroadcasting(false); });
  const hideToTray = (event) => {
    event.preventDefault();
    mainWindow.hide();
    if (!balloonShown) {
      tray.displayBalloon({ title: "TH Transmissões", content: "A transmissão continua ativa na bandeja." });
      balloonShown = true;
    }
  };
  mainWindow.on("minimize", (event) => { if (broadcasting) hideToTray(event); });
  mainWindow.on("close", (event) => {
    if (quitting) return;
    if (broadcasting) {
      hideToTray(event);
      return;
    }
    quitting = true;
    app.quit();
  });
}

async function startServices() {
  const proxy = proxyOrigin(process.env.TH_PROXY_ORIGIN);
  const fixed = !proxy && process.env.TH_TEMPORARY_TUNNEL !== "true";
  const port = proxy ? Number(process.env.TH_PROXY_PORT || 18364) : await availablePort();
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Porta do proxy inválida.");
  const instance = crypto.randomUUID();
  localOrigin = `http://127.0.0.1:${port}`;
  const serverEntry = path.join(app.getAppPath(), "server", "index.js");
  serverProcess = spawn(process.execPath, [serverEntry], {
    cwd: app.isPackaged ? app.getPath("userData") : app.getAppPath(),
    windowsHide: true,
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: "1",
      NODE_ENV: "development",
      HOST: "127.0.0.1",
      PORT: String(port),
      PUBLIC_ORIGIN: localOrigin,
      TH_INSTANCE: instance,
      TH_PROXY_ORIGIN: proxy ?? "",
      TRUST_PROXY_HOPS: "1",
      TH_FIXED_PLAYER: String(fixed),
      ALLOW_QUICK_TUNNEL: String(!proxy && !fixed)
    },
    stdio: "ignore"
  });
  const startup = new AbortController();
  serverProcess.once("error", error => startup.abort(error));
  serverProcess.once("exit", () => startup.abort(new Error("O servidor local encerrou. Verifique se a porta está livre.")));
  try { await waitForHealth(localOrigin, 30_000, startup.signal, instance); }
  catch (error) { throw startup.signal.reason ?? error; }
  if (fixed) network = { fixed, message: "Convite único por transmissão" };
  await mainWindow.loadURL(localOrigin + (fixed ? "/host.html?fixed=1" : "/host.html"));
  if (quitting || fixed) return;
  tunnel = manageTunnel({
    proxy, instance,
    launch(attempt) {
      if (attempt % 2 === 1) return launchPublicTunnel(port, app.isPackaged ? process.resourcesPath : here);
      const executable = cloudflaredPath();
      if (!executable || !existsSync(executable)) throw new Error("cloudflared.exe não encontrado.");
      return spawn(executable, ["tunnel", "--no-autoupdate", "--url", localOrigin], {
        cwd: app.getPath("userData"), windowsHide: true, stdio: ["ignore", "pipe", "pipe"]
      });
    },
    publish(state) {
      network = state;
      if (!mainWindow.isDestroyed()) mainWindow.webContents.send("desktop:network", state);
    }
  });
  void tunnel.connect();
}

ipcMain.on("desktop:network-request", (event, retry) => {
  const frame = event.senderFrame;
  if (!frame || frame !== mainWindow?.webContents.mainFrame || !sameOrigin(frame.url, localOrigin)) return;
  if (retry && network.retry) void tunnel?.connect();
  else event.reply("desktop:network", network);
});

function stopServices() {
  grantVideo?.(null);
  releaseAudio();
  finishPicker(null);
  tunnel?.stop();
  serverProcess?.kill();
}

ipcMain.on("desktop:broadcasting", (event, active) => {
  if (event.sender === mainWindow?.webContents) {
    if (!active) { grantVideo?.(null); releaseAudio(); }
    setBroadcasting(active === true);
  }
});
ipcMain.handle("desktop:start-window-audio", async (event) => {
  const frame = event.senderFrame;
  if (!frame || frame !== mainWindow?.webContents.mainFrame || !sameOrigin(frame.url, localOrigin) || !audioGrant) return null;
  const handle = audioGrant;
  audioGrant = null;
  const executable = app.isPackaged ? path.join(process.resourcesPath, "window-audio.exe") : path.join(app.getAppPath(), "vendor", "window-audio.exe");
  const capture = startWindowAudio(executable, handle, (id, data) => {
    if (frame.detached || mainWindow?.isDestroyed() || frame !== mainWindow?.webContents.mainFrame) return;
    frame.send("desktop:window-audio", id, data);
  });
  windowAudio = capture;
  return await capture.ready && windowAudio === capture ? capture.id : null;
});
ipcMain.on("desktop:stop-window-audio", (event, id) => {
  if (event.sender === mainWindow?.webContents && windowAudio?.id === id) releaseAudio();
});
ipcMain.on("desktop:source-selected", (event, id) => {
  if (event.sender === pickerWindow?.webContents) finishPicker(typeof id === "string" ? id : null);
});
ipcMain.handle("desktop:refresh-sources", async (event) => {
  if (event.sender !== pickerWindow?.webContents) return [];
  return captureSources();
});

if (hasSingleInstanceLock) app.on("second-instance", showWindow);
app.on("before-quit", () => { quitting = true; stopServices(); });
app.on("activate", showWindow);

if (hasSingleInstanceLock) app.whenReady().then(async () => {
  app.setAppUserModelId("br.com.thtransmissoes.app");
  createWindow();
  configureCapture();
  const image = nativeImage.createFromPath(icon).resize({ width: 16, height: 16 });
  tray = new Tray(image);
  tray.setToolTip("TH Transmissões");
  tray.on("click", showWindow);
  setBroadcasting(false);
  try { await startServices(); }
  catch (error) {
    await dialog.showMessageBox(mainWindow, { type: "error", title: "TH Transmissões", message: "Não foi possível iniciar o aplicativo.", detail: error.message });
    quitting = true;
    app.quit();
  }
});
