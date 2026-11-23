#!/usr/bin/env python3
"""Write .gz beside large assets so tools/serve.py can send Content-Encoding: gzip."""
import gzip, pathlib, sys

ROOT = pathlib.Path(__file__).resolve().parents[1]
EXTS = {".u16", ".bin", ".glb", ".js", ".json", ".css", ".webp"}
MIN = 256 << 10  # 256 KB

def main():
    n = 0
    saved = 0
    for p in (ROOT / "assets").rglob("*"):
        if not p.is_file() or p.suffix.lower() not in EXTS:
            continue
        if p.stat().st_size < MIN:
            continue
        out = pathlib.Path(str(p) + ".gz")
        raw = p.read_bytes()
        data = gzip.compress(raw, compresslevel=7)
        if len(data) >= len(raw) * 0.98:
            continue
        if out.exists() and out.stat().st_mtime >= p.stat().st_mtime and out.stat().st_size == len(data):
            continue
        out.write_bytes(data)
        n += 1
        saved += len(raw) - len(data)
        print(f"{p.relative_to(ROOT)}: {len(raw)/1e6:.1f}MB -> {len(data)/1e6:.1f}MB")
    print(f"done: {n} files, saved {saved/1e6:.1f} MB on the wire", flush=True)

if __name__ == "__main__":
    main()
