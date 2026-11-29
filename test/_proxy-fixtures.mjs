// Shared proxy fixtures for the Windows live tests (synthetic data only).
import net from 'node:net';

// Minimal authenticated SOCKS5 (RFC 1928/1929) fixture: CONNECT to any domain or IPv4 address.
export function socks5Fixture(username, password, onAuth, onConnect = () => {}, fixedPort = 0) {
  const sockets = new Set();
  const server = net.createServer(socket => {
    sockets.add(socket);
    socket.on('error', () => socket.destroy());
    socket.on('close', () => sockets.delete(socket));
    let phase = 0;
    let bytes = Buffer.alloc(0);
    socket.on('data', function handshake(chunk) {
      bytes = Buffer.concat([bytes, chunk]);
      if (phase === 0) {
        if (bytes.length < 2 || bytes.length < 2 + bytes[1]) return;
        if (bytes[0] !== 5 || !bytes.subarray(2, 2 + bytes[1]).includes(2)) return socket.end(Buffer.from([5, 255]));
        bytes = bytes.subarray(2 + bytes[1]); phase = 1; socket.write(Buffer.from([5, 2]));
      }
      if (phase === 1) {
        if (bytes.length < 2) return;
        const ulen = bytes[1];
        if (bytes.length < 3 + ulen) return;
        const plen = bytes[2 + ulen];
        const end = 3 + ulen + plen;
        if (bytes.length < end) return;
        const ok = bytes.subarray(2, 2 + ulen).toString() === username && bytes.subarray(3 + ulen, end).toString() === password;
        onAuth(ok);
        if (!ok) return socket.end(Buffer.from([1, 1]));
        bytes = bytes.subarray(end); phase = 2; socket.write(Buffer.from([1, 0]));
      }
      if (phase !== 2 || bytes.length < 5) return;
      let host, end;
      if (bytes[3] === 3) { end = 5 + bytes[4] + 2; if (bytes.length < end) return; host = bytes.subarray(5, end - 2).toString(); }
      else if (bytes[3] === 1) { end = 10; if (bytes.length < end) return; host = [...bytes.subarray(4, 8)].join('.'); }
      else return socket.end(Buffer.from([5, 8, 0, 1, 0, 0, 0, 0, 0, 0]));
      if (bytes[1] !== 1) return socket.end(Buffer.from([5, 7, 0, 1, 0, 0, 0, 0, 0, 0]));
      const port = bytes.readUInt16BE(end - 2);
      onConnect(host, bytes[3] === 3 ? 'domain' : 'ipv4');
      const extra = bytes.subarray(end);
      socket.removeListener('data', handshake);
      const upstream = net.connect({ host, port }, () => {
        socket.write(Buffer.from([5, 0, 0, 1, 0, 0, 0, 0, 0, 0]));
        if (extra.length) upstream.write(extra);
        socket.pipe(upstream).pipe(socket);
      });
      upstream.on('error', () => { try { socket.end(Buffer.from([5, 5, 0, 1, 0, 0, 0, 0, 0, 0])); } catch {} });
      socket.once('close', () => upstream.destroy());
    });
  });
  return {
    get port() { return server.address()?.port; },
    listen: () => new Promise((resolve, reject) => { server.once('error', reject); server.listen(fixedPort, '127.0.0.1', resolve); }),
    close: () => new Promise(resolve => { for (const socket of sockets) socket.destroy(); server.close(resolve); }),
  };
}
