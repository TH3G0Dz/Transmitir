// A single buffer per access unit. Reject malformed or oversized input before decoding.
export function assembleFrames(consume) {
  let buffer, offset = 0;
  return data => {
    if (!(data instanceof ArrayBuffer) || !data.byteLength || data.byteLength > 16384) throw Error("chunk");
    if (!offset) {
      const size = new DataView(data).getUint32(0, true) + 24;
      if (size <= 24 || size > 2097152) throw Error("size");
      buffer = new Uint8Array(size);
    }
    buffer.set(new Uint8Array(data), offset);
    offset += data.byteLength;
    if (offset === buffer.length) {
      const view = new DataView(buffer.buffer);
      offset = 0;
      consume(buffer.subarray(24), view.getUint32(4, true) === 1, Number(view.getBigUint64(8, true)));
    }
  };
}

export function playDirect(channel, canvas, report, onPlaying) {
  const ctx = canvas.getContext("2d", { alpha: false });
  let active = false, closed = false, decoder, last, pending, raf, timeout;
  let start = performance.now(), received = 0, decoded = 0, drawn = 0, gaps = [];
  function close() {
    if (closed) return;
    closed = true;
    clearTimeout(timeout);
    cancelAnimationFrame(raf);
    pending?.close();
    if (decoder && decoder.state !== "closed") decoder.close();
    if (channel.readyState !== "closed") channel.close();
    if (active) { canvas.hidden = true; onPlaying(false); }
  }
  function draw(now) {
    raf = 0;
    if (!pending || closed) return;
    if (canvas.width !== pending.displayWidth || canvas.height !== pending.displayHeight) {
      canvas.width = pending.displayWidth;
      canvas.height = pending.displayHeight;
    }
    ctx.drawImage(pending, 0, 0);
    pending.close();
    pending = null;
    if (!active) {
      active = true;
      start = performance.now();
      received = decoded = 0;
      canvas.hidden = false;
      onPlaying(true);
      if (channel.readyState === "open") channel.send("playing");
    }
    if (last != null) gaps.push(now - last);
    last = now;
    drawn++;
    clearTimeout(timeout);
    timeout = setTimeout(close, 3000);
  }
  try {
    decoder = new VideoDecoder({
      output(frame) {
        if (closed) { frame.close(); return; }
        decoded++;
        pending?.close();
        pending = frame;
        if (!raf) raf = requestAnimationFrame(draw);
      },
      error: close
    });
    decoder.configure({ codec: "avc1.640034", optimizeForLatency: true, hardwareAcceleration: "prefer-hardware" });
  } catch { close(); return close; }
  channel.binaryType = "arraybuffer";
  channel.onclose = channel.onerror = close;
  timeout = setTimeout(close, 6000);
  const receive = assembleFrames((data, key, timestamp) => {
    if (decoder.decodeQueueSize > 12) return close();
    received++;
    decoder.decode(new EncodedVideoChunk({type: key ? "key" : "delta", timestamp, data}));
    const now = performance.now();
    if (active && now - start >= 2000) {
      const rate = count => Math.round(count * 1000 / (now - start));
      gaps.sort((a,b) => a-b);
      report(rate(received), rate(decoded), rate(drawn), gaps.length ? Math.round(gaps[Math.ceil(gaps.length * .95) - 1]) : null);
      start = now; received = decoded = drawn = 0; gaps = [];
    }
  });
  channel.onmessage = ({data}) => {
    try { receive(data); } catch { close(); }
  };
  return close;
}
