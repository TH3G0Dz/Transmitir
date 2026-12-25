// Run with node_modules/.bin/electron scripts/check-video.cjs on Windows.
// Only the unique test window is selected. No public room or STUN server.
const { app, BrowserWindow, desktopCapturer, session } = require("electron");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { mkdtempSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");
const { pathToFileURL } = require("node:url");
const assert = require("node:assert/strict");
const { setTimeout: wait } = require("node:timers/promises");
const { randomUUID } = require("node:crypto");
const root = join(__dirname, "..");
const tmp = mkdtempSync(join(app.getPath("temp"), "th-video-"));
app.setPath("userData", join(tmp, "app"));
const name = "TH-" + randomUUID();
const run = (win, js) => win.webContents.executeJavaScript(js, true);
let browser, server;
async function until(check, reason) {
  for (let i = 0; i < 90; i++) {
    const value = await check();
    if (value) return value;
    await wait(150);
  }
  throw Error(reason);
}

async function check() {
  require("../desktop/video.js").configureVideo(app);
  await app.whenReady();
  const probe = require("node:net").createServer();
  probe.listen(0, "127.0.0.1");
  await once(probe, "listening");
  const port = String(probe.address().port);
  const origin = "http://127.0.0.1:" + port;
  await new Promise(resolve => probe.close(resolve));
  server = spawn(process.execPath, [join(root, "server/index.js")], { windowsHide: true, env: {
    ...process.env, ELECTRON_RUN_AS_NODE: "1", PUBLIC_ORIGIN: origin, HOST: "127.0.0.1",
    PORT: port, STUN_URLS: "", TURN_URLS: "", TH_FIXED_PLAYER: "false", NODE_ENV: "development"
  }});
  await once(server.stdout, "data");
  const page = join(tmp, "source.html");
  writeFileSync(page, `<!doctype html><style>body{margin:0}canvas{display:block;width:100vw;height:100vh}</style>
    <canvas width="1280" height="720"></canvas><script>
    const gl = document.querySelector('canvas').getContext('webgl');
    if(!gl) document.title="No WebGL";\n    const info = gl.getExtension("WEBGL_debug_renderer_info");
    const renderer = info && gl.getParameter(info.UNMASKED_RENDERER_WEBGL);
    document.title = "${name} " + renderer;
    let i = 0;
    function draw() {
      gl.clearColor(0.03, 0.12, 0.2, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor((i++ * 8) % 1120, 0, 160, 720);
      gl.clearColor(1, 0.1, 0.03, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.disable(gl.SCISSOR_TEST);
      requestAnimationFrame(draw);
    }
    draw();
    </script>`);
  browser = spawn(join(process.env.ProgramFiles, "Google/Chrome/Application/chrome.exe"),
    ["--user-data-dir=" + join(tmp, "chrome"), "--no-first-run", "--disable-background-networking",
     "--window-size=1280,720", "--app=" + pathToFileURL(page).href], { windowsHide: false });
  await wait(2000);
  const source = await until(async () => (await desktopCapturer.getSources({
    types: ["window"], thumbnailSize: {width: 0, height: 0}
  })).find(s => s.name.startsWith(name + " ")), "Chrome WebGL window missing");
  console.log(source.name.slice(name.length));
  assert.match(source.name, /NVIDIA/i);
  const win = () => new BrowserWindow({ show: false, webPreferences: { backgroundThrottling: false } });
  const host = win(), viewer = win();
  session.defaultSession.setDisplayMediaRequestHandler((req, cb) => {
    cb(req.frame === host.webContents.mainFrame && req.userGesture ? {video: source} : {});
  });
  await host.loadURL(origin + "/host.html");
  await run(host, "quality.value='1080p180';startButton.click()");
  await until(() => run(host, "shareLink.value.length>0"), "capture failed").catch(async e => {
    console.error(await run(host, "hostMessage.textContent")); throw e;
  });
  const link = await run(host, "shareLink.value");
  assert.equal(new URL(link).origin, origin);
  await viewer.loadURL(link);
  await until(() => run(viewer, "remoteVideo.videoWidth>0"), "no video").catch(async e=>{
    console.log(await run(host,"[preview.videoWidth,connectionState.textContent,hostMessage.textContent,viewerCount.textContent,codecStat.textContent,encoderStat.textContent,preview.srcObject?.getVideoTracks()[0]?.getSettings()]"));
    console.log(await run(viewer,"[overlayTitle.textContent,overlayText.textContent,viewerStatus.textContent,remoteVideo.readyState,videoStats.textContent]"));
    throw e;
  });
  await run(viewer, `window.positions = new Set();
    const canvas = document.createElement("canvas");
    canvas.width=160;canvas.height=90;
    const ctx=canvas.getContext("2d",{willReadFrequently:true});
    function sample(){
      ctx.drawImage(remoteVideo,0,0,160,90);
      const data=ctx.getImageData(0,45,160,1).data;
      for(let i=0;i<data.length;i+=4)if(data[i]>180&&data[i+1]<80&&data[i+2]<80){positions.add(i/4);break}

    }
    setInterval(sample,16);true`);
  for (const fps of [180,120,60]) {
    await run(viewer, "positions.clear()");
    if (fps !== 180) await run(host, `quality.value='1080p${fps}';quality.dispatchEvent(new Event('change'))`);
    await wait(7500);
    console.log("settings",await run(host, "preview.srcObject?.getVideoTracks()[0].getSettings().frameRate"));
    const stats = await run(host, "[resolutionStat,captureFps,encodeFps,receiveFps,codecStat].map(e=>e.textContent).concat(encoderStat.title)");
    const received = await run(viewer, "[videoStats.textContent,positions.size]");
    console.log(fps, JSON.stringify(stats), JSON.stringify(received));
    assert(received[1] > 10 && stats.slice(1, 4).every(value => Number(value) > 0));
    const gpu = app.getAppMetrics().find(m=>m.type==="GPU");
    if (gpu) {
      const monitor = spawn("nvidia-smi.exe", ["encodersessions"], {windowsHide:true,timeout:3000});
      let sessions = "";
      monitor.stdout.on("data", data => { sessions += data; });
      await wait(1000);
      monitor.kill();
      console.log("GPU PID",gpu.pid, sessions.split("\n").filter(l=>l.trim().split(/\s+/)[2]===String(gpu.pid)));
    }
  }
  await run(host,"stopButton.click()");
}
function finish(code) {
  browser?.kill();
  server?.kill();
  app.exit(code);
}
check().then(()=>finish(0),error=>{console.error(error);finish(1)});
setTimeout(()=>finish(2),65000).unref();
