/* Local dev server: static files + the /api functions, so the news page and
   ticker work locally (python -m http.server can't run /api).

     node scripts/dev-server.js        → http://localhost:4201
*/
'use strict';
var http = require('http'), fs = require('fs'), path = require('path');
var ROOT = path.join(__dirname, '..');
var PORT = process.env.PORT || 4201;
var TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2', '.gif': 'image/gif', '.ico': 'image/x-icon' };

http.createServer(function (req, res) {
  var u = new URL(req.url, 'http://localhost');
  var api = u.pathname.match(/^\/api\/([a-z0-9-]+)$/);
  if (api) {
    var file = path.join(ROOT, 'api', api[1] + '.js');
    if (!fs.existsSync(file)) { res.writeHead(404); return res.end('no such function'); }
    req.query = Object.fromEntries(u.searchParams);
    res.status = function (c) { res.statusCode = c; return res; };
    res.json = function (o) { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(o)); };
    return Promise.resolve(require(file)(req, res)).catch(function (e) {
      res.statusCode = 500; res.end(String(e && e.message));
    });
  }
  var p = path.normalize(path.join(ROOT, decodeURIComponent(u.pathname)));
  if (p.indexOf(ROOT) !== 0) { res.writeHead(403); return res.end(); }
  if (fs.existsSync(p) && fs.statSync(p).isDirectory()) p = path.join(p, 'index.html');
  fs.readFile(p, function (err, buf) {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(p)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(buf);
  });
}).listen(PORT, function () { console.log('Academy dev server on http://localhost:' + PORT); });
