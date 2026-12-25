import test from "node:test";
import assert from "node:assert/strict";
import { extractTunnelUrl, sameOrigin } from "../../desktop/runtime.js";

test("runtime desktop aceita somente a origem esperada e extrai Quick Tunnel", () => {
  assert.equal(extractTunnelUrl("INF https://abc-123.trycloudflare.com pronto"), "https://abc-123.trycloudflare.com");
  assert.equal(extractTunnelUrl("https://example.com"), null);
  assert.equal(sameOrigin("https://abc-123.trycloudflare.com/host.html", "https://abc-123.trycloudflare.com"), true);
  assert.equal(sameOrigin("https://outro.example", "https://abc-123.trycloudflare.com"), false);
});

import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { manageTunnel, proxyOrigin, waitForTunnel } from "../../desktop/runtime.js";

function fakeTunnel() {
  return Object.assign(new EventEmitter(), {
    stdout: new PassThrough(), stderr: new PassThrough(), exitCode: null,
    kill() { this.exitCode = 1; }
  });
}

test("ignora a API mesmo quando o erro contém uma URL e relata falha DNS", async () => {
  const child = fakeTunnel();
  const result = waitForTunnel(child, new AbortController().signal);
  child.stderr.write("Post https://api.trycloudflare.com/tunnel: no such host");
  child.emit("close", 1);
  await assert.rejects(result, /DNS/);
});

test("reconecta sem publicar uma resposta antiga nem manter túneis órfãos", async () => {
  const children = [], states = [];
  let resume;
  const tunnel = manageTunnel({
    launch() { const child = fakeTunnel(); children.push(child); return child; },
    publish: state => states.push(state),
    probe: origin => origin.includes("old") ? new Promise(resolve => { resume = resolve; }) : Promise.resolve()
  });
  const first = tunnel.connect();
  children[0].stderr.write("https://old.trycloudflare.com ");
  await Promise.resolve();
  const second = tunnel.connect();
  resume();
  await first;
  assert.equal(children[0].exitCode, 1);
  assert.ok(!states.some(s => s.origin));
  children[1].stdout.write("https://new.trycloud");
  children[1].stdout.write("flare.com ");
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(states.at(-1).origin, "https://new.trycloudflare.com");
  children[1].emit("close", 1);
  assert.ok(states.at(-1).retry);
  tunnel.stop();
  await second;
});

test("proxy exige origem HTTPS sem caminho nem credenciais", () => {
  assert.equal(proxyOrigin("https://tv.example.org/"), "https://tv.example.org");
  for (const value of ["http://tv.example.org", "https://tv.example.org/foo", "https://user@tv.example.org"]) {
    assert.throws(() => proxyOrigin(value));
  }
});

test("proxy dispensa cloudflared e repete a verificação após falha", async () => {
  let calls = 0;
  const tunnel = manageTunnel({
    proxy: "https://tv.example.org",
    probe: async () => { if (++calls === 1) throw new Error("DNS"); },
    publish: state => { if (state.origin) tunnel.stop(); }
  });
  await tunnel.connect();
  try {
    await new Promise(resolve => setTimeout(resolve, 5200));
    assert.equal(calls, 2);
  } finally { tunnel.stop(); }
});

test("extrai somente domínios de transmissão e ignora endereços de ajuda e sufixos inválidos", () => {
  const url = "https://abcd123.app.lhr.life";
  assert.equal(extractTunnelUrl("https://admin.localhost.run/ https://localhost.run/docs/"), null);
  assert.equal(extractTunnelUrl(url + ".example.net"), null);
  assert.equal(extractTunnelUrl("tunneled with tls termination, " + url + "\r\n"), url);
});
