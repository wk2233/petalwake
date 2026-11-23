#!/usr/bin/env python3
"""Static dev server with gzip for large assets + a local-only capture endpoint.

    python3 tools/serve.py [port] [host]        default: port 6280 on 127.0.0.1

Pass 0.0.0.0 as the host to reach it from other devices on your network.
"""
import functools, gzip, http.server, mimetypes, os, re, sys, urllib.parse

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOTS = os.path.join(ROOT, ".shots")
MAX_SAVE = 64 << 20
LOCAL = ("localhost", "127.0.0.1", "[::1]")
# Prefer prebuilt .gz next to the file (see tools/precompress.py); fall back to on-the-fly for small text.
GZ_MIN_OTF = 8 << 10
GZ_EXTS_OTF = {".js", ".mjs", ".css", ".json", ".html", ".svg", ".txt", ".xml"}


class H(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map,
                      ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
                      ".glb": "model/gltf-binary", ".bin": "application/octet-stream",
                      ".u16": "application/octet-stream", ".wasm": "application/wasm",
                      ".webp": "image/webp"}

    protocol_version = "HTTP/1.1"

    def end_headers(self):
        path = urllib.parse.unquote(self.path.split("?")[0].split("#")[0])
        # assets: allow phone cache so a failed load can resume without re-downloading everything
        if path.startswith("/assets/") or path.startswith("/vendor/"):
            self.send_header("Cache-Control", "public, max-age=86400")
        else:
            self.send_header("Cache-Control", "no-cache")
        self.send_header("Vary", "Accept-Encoding")
        super().end_headers()

    def translate_path(self, path):
        return super().translate_path(path)

    def send_head(self):
        path = urllib.parse.unquote(self.path.split("?")[0].split("#")[0])
        if any(part.startswith(".") for part in path.replace("\\", "/").split("/") if part not in ("", ".")):
            self.send_error(404)
            return None

        fs = self.translate_path(self.path)
        if os.path.isdir(fs):
            return super().send_head()
        if not os.path.isfile(fs):
            self.send_error(404, "File not found")
            return None

        ctype = self.guess_type(fs)
        want_gz = "gzip" in (self.headers.get("Accept-Encoding") or "")
        gz_path = fs + ".gz"
        use_pre = want_gz and os.path.isfile(gz_path)
        use_otf = want_gz and (not use_pre) and os.path.splitext(fs)[1].lower() in GZ_EXTS_OTF

        try:
            if use_pre:
                f = open(gz_path, "rb")
                fs_use = gz_path
                encoding = "gzip"
            elif use_otf and os.path.getsize(fs) >= GZ_MIN_OTF:
                with open(fs, "rb") as raw:
                    data = gzip.compress(raw.read(), compresslevel=5)
                self.send_response(200)
                self.send_header("Content-Type", ctype)
                self.send_header("Content-Encoding", "gzip")
                self.send_header("Content-Length", str(len(data)))
                self.send_header("Last-Modified", self.date_time_string(os.path.getmtime(fs)))
                self.end_headers()
                # stash for copyfile - return a BytesIO-like via temp approach
                import io
                bio = io.BytesIO(data)
                bio._gz_inline = True
                return bio
            else:
                f = open(fs, "rb")
                fs_use = fs
                encoding = None
        except OSError:
            self.send_error(404, "File not found")
            return None

        try:
            fs_stat = os.fstat(f.fileno())
            self.send_response(200)
            self.send_header("Content-Type", ctype)
            if encoding:
                self.send_header("Content-Encoding", encoding)
            self.send_header("Content-Length", str(fs_stat.st_size))
            self.send_header("Last-Modified", self.date_time_string(fs_stat.st_mtime))
            self.end_headers()
            return f
        except Exception:
            f.close()
            raise

    def do_POST(self):
        name = os.path.basename(self.path.split("?")[0])
        host = self.headers.get("Host", "")
        origin = self.headers.get("Origin")
        try:
            size = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            size = -1
        ok = (self.path.startswith("/__save/")
              and self.client_address[0] in ("127.0.0.1", "::1")
              and host.rsplit(":", 1)[0] in LOCAL
              and origin in (None, "http://" + host)
              and 0 < size <= MAX_SAVE
              and re.fullmatch(r"[A-Za-z0-9_][A-Za-z0-9_.-]{0,79}\.(png|jpg|json)", name))
        if not ok:
            self.send_error(404)
            return
        data = self.rfile.read(size)
        os.makedirs(SHOTS, exist_ok=True)
        with open(os.path.join(SHOTS, name), "wb") as f:
            f.write(data)
        self.send_response(200)
        self.send_header("Content-Type", "text/plain")
        self.end_headers()
        self.wfile.write(b"ok")

    def log_message(self, *a):
        pass


port = int(sys.argv[1]) if len(sys.argv) > 1 else 6280
host = sys.argv[2] if len(sys.argv) > 2 else "127.0.0.1"
print(f"Petalwake: http://{'localhost' if host == '127.0.0.1' else host}:{port}/", flush=True)
http.server.ThreadingHTTPServer((host, port), functools.partial(H, directory=ROOT)).serve_forever()
