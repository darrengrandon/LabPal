// Preloaded by the production server: `node --import ./peer.mjs server.js`.
// Writes the TCP peer address into `x-labpal-peer` on every request, overwriting anything the
// client sent, so rate limits key on an address the client cannot choose. No app logic.
import http from 'node:http';

const emit = http.Server.prototype.emit;
http.Server.prototype.emit = function (event, req, ...rest) {
  if (event === 'request' && req?.headers) req.headers['x-labpal-peer'] = req.socket?.remoteAddress ?? '';
  return emit.call(this, event, req, ...rest);
};
process.env.LABPAL_PEER_HEADER = '1';
