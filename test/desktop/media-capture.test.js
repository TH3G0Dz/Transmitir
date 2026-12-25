import assert from "node:assert/strict";
import test from "node:test";
import { selectedWindowHandle } from "../../desktop/window-audio.js";
import { captureScreen } from "../../public/js/webrtc/media-capture.js";

test("somente uma janela selecionada pode autorizar o áudio por processo", () => {
  assert.equal(selectedWindowHandle("window:12345:0"), "12345");
  for (const id of ["screen:12345:0", "window:0:0", "window:12345", "window:12:0 extra", null]) {
    assert.equal(selectedWindowHandle(id), null);
  }
});

for (const [surface, requested, allowed] of [
  ["browser", true, true], ["window", true, false], ["monitor", true, false],
  [undefined, true, false], ["browser", false, false]
]) {
  test(`áudio de ${surface} com opção ${requested}: ${allowed ? "aceito" : "removido"}`, async (t) => {
    const audio = { stop: t.mock.fn() };
    const stream = {
      getVideoTracks: () => [{ getSettings: () => ({ displaySurface: surface }) }],
      getAudioTracks: () => [audio],
      removeTrack: t.mock.fn()
    };
    const original = Object.getOwnPropertyDescriptor(globalThis, "navigator");
    t.after(() => {
      if (original) Object.defineProperty(globalThis, "navigator", original);
      else delete globalThis.navigator;
    });
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: { mediaDevices: {
      async getDisplayMedia(options) {
        assert.equal(options.systemAudio, "exclude");
        assert.equal(options.windowAudio, "exclude");
        assert.equal(options.audio, requested);
        return stream;
      }
    } } });
    assert.equal(await captureScreen("1080p30", requested), stream);
    assert.equal(audio.stop.mock.callCount(), allowed ? 0 : 1);
    assert.equal(stream.removeTrack.mock.callCount(), allowed ? 0 : 1);
  });
}
