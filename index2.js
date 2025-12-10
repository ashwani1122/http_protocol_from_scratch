
// server.js
// Simple HTTP/1.1 server implemented directly over TCP (net).
// Educational only — not production-grade.

const net = require('net');
const fs = require('fs');
const path = require('path');

const PORT = 8080;

// Helper: parse headers block -> object
function parseHeaders(headerText) {
  const lines = headerText.split('\r\n');
  const first = lines.shift(); // request/status line handled elsewhere
  const headers = {};
  for (const line of lines) {
    if (!line) continue;
    const idx = line.indexOf(':');
    if (idx === -1) continue;
    const name = line.slice(0, idx).trim().toLowerCase();
    const value = line.slice(idx + 1).trim();
    headers[name] = value;
  }
  return { first, headers };
}

// Helper: build a response message
function buildResponse(statusCode, reasonPhrase, headers, body) {
  const statusLine = `HTTP/1.1 ${statusCode} ${reasonPhrase}\r\n`;
  headers = headers || {};
  if (body != null && !('content-length' in Object.keys(headers).map(k => k.toLowerCase()).reduce((acc,k)=> (acc[k]=headers[k], acc), {}))) {
    headers['Content-Length'] = Buffer.byteLength(body);
  }
  let headerLines = '';
  for (const [k, v] of Object.entries(headers)) {
    headerLines += `${k}: ${v}\r\n`;
  }
  return Buffer.concat([
    Buffer.from(statusLine + headerLines + '\r\n', 'utf8'),
    body ? Buffer.isBuffer(body) ? body : Buffer.from(String(body), 'utf8') : Buffer.alloc(0)
  ]);
}

// Process a single parsed request and produce a response buffer
async function handleRequest(req) {
  // req has: method, path, httpVersion, headers (object), body (Buffer)
  const { method, path: reqPath, headers, body } = req;

  // Very simple routing:
  if (method === 'GET' && (reqPath === '/' || reqPath === '/index')) {
    const content = `Hello from minimal HTTP server!\nYou requested ${reqPath}\n`;
    return buildResponse(200, 'OK', { 'Content-Type': 'text/plain; charset=utf-8' }, content);
  }

  if (method === 'POST' && reqPath === '/echo') {
    // echo back the received body
    const ctype = headers['content-type'] || 'application/octet-stream';
    return buildResponse(200, 'OK', { 'Content-Type': ctype }, body || '');
  }

  // serve a file from ./public when GET /file?name=FILENAME
  if (method === 'GET' && reqPath.startsWith('/file')) {
    // simple query param parse
    const q = reqPath.split('?')[1] || '';
    const params = new URLSearchParams(q);
    const name = params.get('name');
    if (!name) {
      return buildResponse(400, 'Bad Request', { 'Content-Type': 'text/plain' }, 'missing ?name= parameter');
    }
    // sanitize: disallow ../
    if (name.includes('..')) {
      return buildResponse(400, 'Bad Request', { 'Content-Type': 'text/plain' }, 'invalid filename');
    }
    const filePath = path.join(__dirname, 'public', name);
    try {
      const data = await fs.promises.readFile(filePath);
      // set a simple content-type by extension
      const ext = path.extname(name).toLowerCase();
      const mime = ext === '.html' ? 'text/html' : ext === '.json' ? 'application/json' : 'application/octet-stream';
      return buildResponse(200, 'OK', { 'Content-Type': mime }, data);
    } catch (err) {
      return buildResponse(404, 'Not Found', { 'Content-Type': 'text/plain' }, 'file not found');
    }
  }

  // default 404
  return buildResponse(404, 'Not Found', { 'Content-Type': 'text/plain' }, 'Not found');
}

// Parse incoming data which may contain 0..N pipelined HTTP requests.
// We maintain a buffer of bytes per socket and extract complete requests one-by-one.
function handleSocket(socket) {
  let buffer = Buffer.alloc(0);

  socket.on('data', async (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);

    // loop: while we have at least headers, and if body length known ensure we have entire body
    while (true) {
      const headerEnd = buffer.indexOf('\r\n\r\n');
      if (headerEnd === -1) break; // need more data for headers

      const headerPart = buffer.slice(0, headerEnd).toString('utf8');
      const { first, headers } = parseHeaders(headerPart);

      // parse request line: METHOD PATH HTTP/1.1
      const [method, rawPath, httpVersion] = first.trim().split(' ');
      const cl = headers['content-length'] ? parseInt(headers['content-length'], 10) : 0;

      const totalRequestLen = headerEnd + 4 + cl;
      if (buffer.length < totalRequestLen) {
        // wait for body bytes
        break;
      }

      const body = buffer.slice(headerEnd + 4, headerEnd + 4 + cl);
      const remainder = buffer.slice(totalRequestLen); // leftover (pipelined)
      buffer = remainder; // update for next iteration

      // Build request object
      const req = {
        method: method.toUpperCase(),
        path: rawPath,
        httpVersion,
        headers,
        body
      };

      // handle the request
      try {
        const resBuf = await handleRequest(req);

        // Minimum required headers for HTTP/1.1: Date, Server (optional), Connection
        // Decide whether to keep the connection alive: default in HTTP/1.1 is persistent
        const connectionHeader = (req.headers['connection'] || '').toLowerCase();
        const shouldClose = connectionHeader === 'close';

        // If response doesn't have Connection header, add one
        // Note: handleRequest might have set headers; we keep it simple here by appending
        // We'll just write the response buffer directly.
        socket.write(resBuf);

        if (shouldClose) {
          socket.end();
          return;
        }
        // otherwise, keep the socket open to process pipelined requests
      } catch (err) {
        // on server error, send 500 and close
        const resp = buildResponse(500, 'Internal Server Error', { 'Content-Type': 'text/plain' }, 'Internal server error');
        socket.end(resp);
        return;
      }
    }
  });

  socket.on('error', (err) => {
    console.error('Socket error:', err);
  });

  socket.on('close', () => {
    // console.log('Client disconnected');
  });
}

const server = net.createServer(handleSocket);

server.on('error', (err) => {
  console.error('Server error:', err);
});

server.listen(PORT, () => {
  console.log(`Minimal HTTP/1.1 server listening on port ${PORT}`);
  console.log(`Try: curl http://localhost:${PORT}/`);
});
