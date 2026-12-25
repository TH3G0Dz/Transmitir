import { spawn } from "node:child_process";
import { get } from "node:https";
import { isIPv4 } from "node:net";
import path from "node:path";

export function launchPublicTunnel(port, directory) {
  const ssh = path.join(process.env.SystemRoot, "System32", "OpenSSH", "ssh.exe");
  return spawn(ssh, [
    "-F", "NUL", "-T", "-o", "BatchMode=yes", "-o", "StrictHostKeyChecking=yes",
    "-o", "UserKnownHostsFile=known_hosts", "-o", "GlobalKnownHostsFile=NUL",
    "-o", "IdentitiesOnly=yes", "-o", "IdentityFile=none", "-o", "IdentityAgent=none",
    "-o", "ExitOnForwardFailure=yes", "-o", "ConnectTimeout=10",
    "-o", "ServerAliveInterval=15", "-o", "ServerAliveCountMax=3",
    "-R", "80:127.0.0.1:" + port, "nokey@localhost.run"
  ], { cwd: directory, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
}

// Only resolve the temporary public name. TLS still checks its original certificate.
export async function publicHealth(origin, signal) {
  const { hostname } = new URL(origin);
  const dns = await fetch("https://dns.google/resolve?type=A&name=" + hostname, { signal });
  const address = (await dns.json()).Answer?.find(record => record.type === 1 && isIPv4(record.data))?.data;
  if (!address) throw new Error("O DNS público não encontrou o endereço.");
  return new Promise((resolve, reject) => {
    get(origin + "/api/health", {
      signal, agent: false, family: 4,
      lookup: (_name, _options, done) => done(null, address, 4)
    }, res => {
      let data = "";
      res.on("error", reject);
      res.on("data", chunk => {
        data += chunk;
        if (data.length > 8192) res.destroy(new Error("Resposta de verificação inválida."));
      });
      res.on("end", () => {
        if (res.statusCode !== 200) reject(new Error("HTTP " + res.statusCode));
        else resolve(new Response(data));
      });
    }).on("error", reject);
  });
}
