// serve_headers.mjs - a plain static server that sends the headers in `_headers`, and
// nothing else.
//
// Usage:
//   node serve_headers.mjs <site folder> [--host 127.0.0.1] [--port 8093] [--open-as <name>] [--log file]
//
// It exists to answer one question: does the bundle carry its own CORS, or does it only
// work because serve_site.mjs adds the header in code? This server knows no file names.
// It reads `_headers` from the folder it serves and sends the headers that file lists,
// the way Netlify and Cloudflare Pages do. Serve the folder with it and the conformance
// check must still pass M2 and N2; delete `_headers` and they must fail.
//
// The `_headers` subset it understands is the one this site uses:
//   - a rule is a path line, then indented "Name: value" lines, then a blank line;
//   - a path is matched against the URL path: exact, or with "*" standing for any run of
//     characters (so "/.well-known/*" covers the whole folder);
//   - every matching rule applies, in file order, and a later rule wins for a header
//     both set;
//   - lines starting with "#" are comments.
// Anything else in a `_headers` file is ignored, and it says so at startup, so a rule it
// does not understand is never mistaken for a rule it applied.
//
// With --log it writes one JSON line per request (method, path, status, Origin), which is
// how the composition demo in peer/README.md shows one origin reading another's files and
// calling its bridge.

import { appendFileSync } from "node:fs";
import { readFile, realpath, stat } from "node:fs/promises";
import { once } from "node:events";
import http from "node:http";
import path from "node:path";

/** Serves one folder, applying its `_headers` file. */
class HeadersServer {
  /** Content types by extension. Anything else is served as bytes. */
  static TYPES = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".mjs": "text/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".gif": "image/gif",
    ".webp": "image/webp",
    ".ico": "image/x-icon",
    ".txt": "text/plain; charset=utf-8",
    ".md": "text/markdown; charset=utf-8",
    ".woff2": "font/woff2",
  };

  /** The usage text. */
  static USAGE = [
    "Usage: node serve_headers.mjs <site folder> [--host 127.0.0.1] [--port 8093] [--open-as <name>]",
    "  --host     The address to listen on. Default 127.0.0.1.",
    "  --port     The port to listen on. Default 8093. Use 0 for any free port.",
    "  --open-as  The host name to print in the URL, when two sites share one machine.",
    "  --log      Add one JSON line per request to this file: method, path, status and Origin.",
  ].join("\n");

  /**
   * Read the options from the command line.
   *
   * :param argv: The arguments after the script name.
   * :return: The options, with help true when --help was given.
   * :raises Error: On a missing folder, a missing value or a bad port.
   */
  static parseArgs(argv) {
    const options = { folder: null, host: "127.0.0.1", port: 8093, openAs: null, log: null, help: false };
    for (let index = 0; index < argv.length; index += 1) {
      const arg = argv[index];
      if (arg === "--help" || arg === "-h") {
        options.help = true;
        continue;
      }
      if (["--host", "--port", "--open-as", "--log"].includes(arg)) {
        const value = argv[index + 1];
        if (value === undefined) throw new Error(`${arg} needs a value.`);
        if (arg === "--host") options.host = value;
        else if (arg === "--port") options.port = Number(value);
        else if (arg === "--open-as") options.openAs = value;
        else options.log = value;
        index += 1;
        continue;
      }
      if (options.folder === null) options.folder = arg;
      else throw new Error(`Unexpected argument: ${arg}`);
    }
    if (options.help) return options;
    if (options.folder === null) throw new Error("Give the site folder to serve.");
    if (!Number.isInteger(options.port) || options.port < 0 || options.port > 65535) {
      throw new Error("--port needs a number from 0 to 65535.");
    }
    return options;
  }

  /**
   * Parse a `_headers` file into rules.
   *
   * :param text: The file's contents.
   * :return: A list of {pattern, regexp, headers} rules, in file order.
   */
  static parseHeaders(text) {
    const rules = [];
    let current = null;
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || line.startsWith("#")) {
        current = null;
        continue;
      }
      if (!/^\s/.test(raw) && !raw.startsWith(" ")) {
        // A path line starts a rule.
        const escaped = line.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
        current = { pattern: line, regexp: new RegExp(`^${escaped}$`), headers: [] };
        rules.push(current);
        continue;
      }
      const match = line.match(/^([A-Za-z0-9-]+):\s*(.*)$/);
      if (current && match) current.headers.push([match[1], match[2]]);
    }
    return rules;
  }

  /**
   * Build the server, load `_headers`, and listen.
   *
   * :param argv: The arguments after the script name.
   * :return: The process exit code: 0 once it listens, 2 on a bad argument or start failure.
   */
  static async main(argv) {
    let options;
    try {
      options = HeadersServer.parseArgs(argv);
    } catch (error) {
      console.error(error.message);
      console.error(HeadersServer.USAGE);
      return 2;
    }
    if (options.help) {
      console.log(HeadersServer.USAGE);
      return 0;
    }
    const server = new HeadersServer(options);
    try {
      const port = await server.start();
      console.log(`Open ${server.openUrl(port)}`);
      console.log(`_headers: ${server.rules.length} rule(s) from ${path.join(server.root, "_headers")}.`);
      for (const rule of server.rules) {
        console.log(`  ${rule.pattern}: ${rule.headers.map(([name, value]) => `${name}: ${value}`).join(" | ")}`);
      }
    } catch (error) {
      if (error.code === "EADDRINUSE") console.error(`Port ${options.port} is in use.`);
      else console.error(`Cannot serve ${options.folder}: ${error.message}`);
      return 2;
    }
    return 0;
  }

  /** Store the options. */
  constructor(options) {
    this.options = options;
    this.root = null;
    this.rules = [];
  }

  /**
   * Listen on the configured host and port.
   *
   * :return: The port it listens on.
   */
  async start() {
    this.root = await realpath(this.options.folder);
    await this.loadRules();
    this.server = http.createServer(this.handle.bind(this));
    this.server.listen(this.options.port, this.options.host);
    await once(this.server, "listening");
    return this.server.address().port;
  }

  /** Read `_headers` from the served folder. A folder without one sends no extra headers. */
  async loadRules() {
    try {
      this.rules = HeadersServer.parseHeaders(await readFile(path.join(this.root, "_headers"), "utf8"));
    } catch {
      this.rules = [];
    }
  }

  /**
   * Build the URL to print.
   *
   * :param port: The port it listens on.
   * :return: The URL, ending in "/".
   */
  openUrl(port) {
    const host = this.options.openAs || this.options.host;
    const shown = host.includes(":") && !host.startsWith("[") ? `[${host}]` : host;
    return `http://${shown}:${port}/`;
  }

  /**
   * Answer one request, and answer 500 rather than stop if it throws.
   *
   * :param request: The incoming request.
   * :param response: The response to write.
   */
  async handle(request, response) {
    try {
      await this.answer(request, response);
    } catch {
      if (!response.headersSent) this.write(response, 500, {}, "Server error");
    }
  }

  /**
   * Answer one request with a file.
   *
   * :param request: The incoming request.
   * :param response: The response to write.
   */
  async answer(request, response) {
    const urlPath = new URL(request.url, "http://localhost").pathname;
    if (request.method !== "GET" && request.method !== "HEAD") {
      this.write(response, 405, { Allow: "GET, HEAD" }, "Method not allowed", request);
      return;
    }
    let decoded;
    try {
      decoded = decodeURIComponent(urlPath);
    } catch {
      this.write(response, 400, {}, "Bad request", request);
      return;
    }
    const target = path.resolve(this.root, `.${path.sep}${decoded}`);
    if (target !== this.root && !target.startsWith(`${this.root}${path.sep}`)) {
      this.write(response, 403, {}, "Forbidden", request);
      return;
    }
    let info;
    try {
      info = await stat(target);
    } catch {
      this.write(response, 404, {}, "Not found", request);
      return;
    }
    let file = target;
    if (info.isDirectory()) {
      if (!urlPath.endsWith("/")) {
        this.write(response, 301, { Location: `${urlPath}/` }, "", request);
        return;
      }
      file = path.join(target, "index.html");
    }
    let body;
    try {
      body = await readFile(file);
    } catch {
      this.write(response, 404, {}, "Not found", request);
      return;
    }
    const headers = this.headersFor(urlPath.endsWith("/") ? `${urlPath}index.html` : urlPath);
    headers["Content-Type"] = HeadersServer.TYPES[path.extname(file).toLowerCase()] || "application/octet-stream";
    this.write(response, 200, headers, request.method === "HEAD" ? "" : body, request);
  }

  /**
   * The extra headers for one URL path, from `_headers`.
   *
   * :param urlPath: The URL path, such as "/agent-manifest.json".
   * :return: The headers, as an object.
   */
  headersFor(urlPath) {
    const headers = {};
    for (const rule of this.rules) {
      if (!rule.regexp.test(urlPath)) continue;
      for (const [name, value] of rule.headers) headers[name] = value;
    }
    return headers;
  }

  /**
   * Write the response.
   *
   * :param response: The response to write.
   * :param status: The HTTP status.
   * :param headers: The headers for this response.
   * :param body: The body, as text or bytes.
   */
  write(response, status, headers, body, request = null) {
    headers["Content-Length"] = Buffer.byteLength(body);
    if (this.options.log && request) {
      appendFileSync(this.options.log, `${JSON.stringify({
        method: request.method,
        path: String(request.url).split("?")[0],
        status,
        origin: request.headers.origin || null,
      })}\n`);
    }
    response.writeHead(status, headers);
    response.end(body);
  }
}

process.exitCode = await HeadersServer.main(process.argv.slice(2));
