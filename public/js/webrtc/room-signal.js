import { realtimeUrl } from "./service.js";

const curve = { name: "ECDH", namedCurve: "P-256" };
const encode = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll("/", "_").replaceAll("+", "-").replace(/=+$/, "");
const decode = value => Uint8Array.from(atob(value.replaceAll("_", "/").replaceAll("-", "+")), c => c.charCodeAt(0));

export async function identity() {
  const pair = await crypto.subtle.generateKey(curve, false, ["deriveKey"]);
  return { key: pair.privateKey, id: encode(await crypto.subtle.exportKey("raw", pair.publicKey)) };
}

async function sharedKey(key, id) {
  if (!/^[\w-]{87}$/.test(id)) throw Error("Chave inválida");
  const remote = await crypto.subtle.importKey("raw", decode(id), curve, false, []);
  return crypto.subtle.deriveKey({ name: "ECDH", public: remote }, key, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

// Each viewer negotiates separately. The host public key stays in the invitation fragment.
export class RoomSignal extends EventTarget {
  constructor(host) {
    super();
    this.host = host;
    this.connected = false;
    this.inbox = this.outbox = Promise.resolve();
  }
  emit(detail) { this.dispatchEvent(new CustomEvent("signal", { detail })); }
  async connect({ roomId, token, timeoutMs = 15000 }) {
    const me = this.host ?? await identity();
    this.me = me;
    this.remote = this.host ? null : token;
    const name = new TextEncoder().encode(roomId + (this.remote ?? me.id));
    const topic = "realtime:th-" + encode(await crypto.subtle.digest("SHA-256", name));
    const ws = this.ws = new WebSocket(realtimeUrl);
    return new Promise((resolve, reject) => {
      let ref = 0, waiting = false, heartbeat;
      const timer = setTimeout(() => ws.close(), timeoutMs);
      const push = (event, payload) => {
        if (ws.readyState !== 1) return;
        ws.send(JSON.stringify({ topic: event === "heartbeat" ? "phoenix" : topic, event, payload, ref: String(++ref) }));
      };
      this.broadcast = payload => push("broadcast", { type: "broadcast", event: "rtc", payload });
      ws.onopen = () => push("phx_join", { config: {
        broadcast: { self: false, ack: false }, presence: { enabled: false }, postgres_changes: [], private: false
      } });
      ws.onmessage = ({ data }) => {
        let packet;
        try { packet = JSON.parse(data); } catch { return; }
        const { event, payload } = packet;
        if (packet.topic === "phoenix") { waiting = false; return; }
        if (packet.topic !== topic) return;
        if (event === "phx_error" || event === "phx_close" || payload?.status === "error") return ws.close();
        if (event === "phx_reply" && packet.ref === "1" && !this.connected) {
          clearTimeout(timer);
          this.connected = true;
          heartbeat = setInterval(() => {
            if (waiting) return ws.close();
            waiting = true;
            push("heartbeat", {});
          }, 20000);
          if (!this.host) this.send({ type: "join" });
          resolve({ viewerIds: [], viewerCount: 0 });
        } else if (event === "broadcast" && payload?.event === "rtc") {
          this.inbox = this.inbox.then(() => this.receive(payload.payload)).catch(() => {});
        }
      };
      ws.onerror = () => ws.close();
      ws.onclose = () => {
        clearInterval(heartbeat);
        clearTimeout(timer);
        this.connected = false;
        reject(Error("Não foi possível conectar ao serviço do TH."));
        this.dispatchEvent(new Event("disconnected"));
      };
    });
  }
  async receive({ viewer, fromHost, iv, body }) {
    if (fromHost !== !this.host || (!this.host && viewer !== this.me.id) || typeof body !== "string" || body.length > 90000) return;
    const key = await sharedKey(this.me.key, this.remote ?? viewer);
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: decode(iv), additionalData: Uint8Array.of(+fromHost) }, key, decode(body));
    const message = JSON.parse(new TextDecoder().decode(plain));
    if (!this.connected) return;
    if (this.host && message.type === "join") this.emit({ type: "viewer-joined", viewerId: viewer });
    else if ((this.host ? ["answer","ice"] : ["offer","ice","error"]).includes(message.type)) {
      this.emit({ ...message, from: this.remote ?? viewer });
    }
  }
  send(message) {
    if (message.type === "end") return;
    const viewer = this.host ? message.target : this.me.id;
    const fromHost = Boolean(this.host);
    const payload = message.type === "reject-viewer" ? { type: "error", code: "room_full_or_offline" } : message;
    this.outbox = this.outbox.then(async () => {
      const key = await sharedKey(this.me.key, this.remote ?? viewer);
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const data = new TextEncoder().encode(JSON.stringify(payload));
      const body = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: Uint8Array.of(+fromHost) }, key, data);
      this.broadcast({ viewer, fromHost, iv: encode(iv), body: encode(body) });
    }).catch(() => this.close());
  }
  close() {
    this.connected = false;
    this.ws?.close();
  }
}
