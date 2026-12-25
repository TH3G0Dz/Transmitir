import { publicHealth } from "./public-tunnel.js";
import { setTimeout as sleep } from "node:timers/promises";

export function extractTunnelUrl(text) {
  return text.match(/https:\/\/(?:(?!api\.)[a-z0-9-]+\.trycloudflare\.com|[a-z0-9-]+\.(?:app\.)?lhr\.life)(?=\s|\||$)/i)?.[0] ?? null;
}

export function sameOrigin(value, expected) {
  try { return new URL(value).origin === expected; }
  catch { return false; }
}

export function proxyOrigin(value) {
  if (!value) return null;
  const url = new URL(value);
  if (url.protocol !== "https:" || url.href !== url.origin + "/") throw new Error("Informe apenas a origem HTTPS do proxy.");
  return url.origin;
}

export function failureReason(message) {
  if (/ENOTFOUND|EAI_AGAIN|no such host|lookup /i.test(message)) return "O DNS não encontrou o endereço.";
  if (/429/.test(message)) return "Limite de solicitações atingido.";
  if (/ENOENT/.test(message)) return "Executável do túnel indisponível.";
  if (/timeout|timed out|TimeoutError/i.test(message)) return "Tempo de conexão esgotado.";
  return message;
}

export async function waitForHealth(origin, duration, signal, instance) {
  const deadline = Date.now() + duration;
  let reason;
  do {
    signal.throwIfAborted();
    try {
      const timeout = AbortSignal.timeout(Math.max(1, Math.min(5000, deadline - Date.now())));
      const requestSignal = AbortSignal.any([signal, timeout]);
      let response;
      try {
        response = await fetch(origin + "/api/health", {
          redirect: "error", signal: requestSignal, cache: "no-store"
        });
      } catch (error) {
        if (!origin.endsWith(".lhr.life") || !["ENOTFOUND", "EAI_AGAIN"].includes(error.cause?.code)) throw error;
        response = await publicHealth(origin, requestSignal);
      }
      if (!response.ok) {
        await response.body?.cancel();
        throw new Error("HTTP " + response.status);
      }
      const info = await response.json();
      if (info.service === "webshare" && info.instance === instance) return;
      reason = "O endereço aponta para outro servidor.";
    } catch (error) {
      reason = failureReason(error.cause?.code ?? (error.name === "TimeoutError" ? error.name : error.message));
    }
    await sleep(Math.max(0, Math.min(origin.startsWith("https:") ? 1500 : 200, deadline - Date.now())), undefined, { signal });
  } while (Date.now() < deadline);
  throw new Error(reason);
}

export function waitForTunnel(child, signal) {
  return new Promise((resolve, reject) => {
    let output = "";
    const timer = setTimeout(() => finish(null, "Tempo esgotado ao criar o túnel."), 45000);
    const cancel = () => finish(null, "Conexão cancelada.");
    const exit = (code) => {
      const reason = failureReason(output);
      finish(null, reason === output ? "O túnel encerrou (código " + code + ")." : reason);
    };
    function finish(url, reason) {
      clearTimeout(timer);
      signal.removeEventListener("abort", cancel);
      child.off("close", exit);
      child.stdout.off("data", read);
      child.stderr.off("data", read);
      if (url) resolve(url);
      else reject(new Error(reason));
    }
    function read(chunk) {
      output += chunk;
      const url = extractTunnelUrl(output);
      output = output.slice(-20000);
      if (url) finish(url);
    }
    child.stdout.on("data", read);
    child.stderr.on("data", read);
    child.once("close", exit);
    signal.addEventListener("abort", cancel, { once: true });
  });
}

// One owner per attempt. Retiring it cancels probes, timers and the child process.
export function manageTunnel({ launch, proxy, instance, publish, probe = waitForHealth }) {
  let current;
  let attempts = 0;
  function stop() {
    current?.abort();
    current = null;
  }
  async function connect() {
    stop();
    const controller = current = new AbortController();
    const { signal } = controller;
    attempts++;
    publish({ message: "Verificando acesso público · tentativa " + attempts });
    function fail(reason) {
      if (signal.aborted) return;
      controller.abort();
      const delay = Math.min(60, 5 * 2 ** (attempts - 1));
      publish({ message: reason + " Nova tentativa em " + delay + " s.", retry: true });
      const timer = setTimeout(connect, delay * 1000);
      current = new AbortController();
      current.signal.addEventListener("abort", () => clearTimeout(timer), { once: true });
    }
    try {
      let origin = proxy;
      if (!origin) {
        const child = launch(attempts);
        signal.addEventListener("abort", () => { if (child.exitCode === null) child.kill(); }, { once: true });
        child.once("error", error => fail(failureReason(error.code ?? error.message)));
        origin = await waitForTunnel(child, signal);
        if (child.exitCode !== null) throw new Error("O túnel encerrou.");
        child.once("close", () => fail("O túnel encerrou."));
      }
      await probe(origin, 35000, signal, instance);
      signal.throwIfAborted();
      attempts = 0;
      publish({ origin, message: "Link público disponível · " + new URL(origin).hostname });
      let misses = 0;
      while (!signal.aborted) {
        await sleep(30000, undefined, { signal });
        try {
          await probe(origin, 20000, signal, instance);
          misses = 0;
        } catch (error) {
          // A transient lookup failure does not imply the forwarding process stopped.
          if (signal.aborted || ++misses >= 2) throw error;
        }
      }
    } catch (error) { fail(error.message); }
  }
  return { connect, stop };
}
