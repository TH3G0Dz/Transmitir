export function configureVideo(app) {
  if (process.platform !== "win32") return;
  // The zero-copy path can end WGC capture before the first frame on NVIDIA.
  const switches = app.commandLine;
  const disabled = switches.getSwitchValue("disable-features").split(",").filter(Boolean);
  disabled.push("ZeroCopyDesktopCapture", "WebRtcAllowWgcUsingTexture");
  switches.appendSwitch("disable-features", [...new Set(disabled)].join(","));
}
