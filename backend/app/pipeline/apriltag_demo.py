"""Serves apriltag_demo.html over HTTPS on the local network (BE3). Standard library only.

OpenCV.js (13 MB) is downloaded once and served from here gzipped (3.7 MB), so the phone needs
no internet, only the local network.

Phones only allow the camera on https, so this makes a self-signed certificate (needs `openssl`);
the phone shows a certificate warning once: choose "show details / advanced" and continue.

  python3 backend/app/pipeline/apriltag_demo.py
"""
import gzip
import http.server
import socket
import ssl
import subprocess
import tempfile
import urllib.request
from pathlib import Path

PORT = 8443
PAGE = Path(__file__).with_name("apriltag_demo.html")
CERT = Path(tempfile.gettempdir()) / "apriltag_demo.pem"
OPENCV = Path(tempfile.gettempdir()) / "apriltag_demo_opencv.js"
OPENCV_URL = "https://cdn.jsdelivr.net/npm/@techstark/opencv-js@5.0.0-release.1/dist/opencv.js"


class Page(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        script = self.path == "/opencv.js"
        body = opencv_gz if script else PAGE.read_bytes()  # the page is read every time, so edits show up on reload
        self.send_response(200)
        self.send_header("Content-Type", "text/javascript" if script else "text/html; charset=utf-8")
        self.send_header("Cache-Control", "max-age=31536000, immutable" if script else "no-store")
        if script:
            self.send_header("Content-Encoding", "gzip")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def lan_ip() -> str:
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        s.connect(("10.255.255.255", 1))  # no packet is sent; this only picks the outgoing interface
        return s.getsockname()[0]


if __name__ == "__main__":
    if not CERT.exists():
        subprocess.run(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "30",
                        "-subj", "/CN=apriltag-demo", "-keyout", CERT, "-out", CERT],
                       check=True, capture_output=True)
    if not OPENCV.exists():
        print("downloading OpenCV.js (13 MB, once)...", flush=True)
        part = OPENCV.with_suffix(".part")
        urllib.request.urlretrieve(OPENCV_URL, part)
        part.rename(OPENCV)
    opencv_gz = gzip.compress(OPENCV.read_bytes())
    server = http.server.ThreadingHTTPServer(("0.0.0.0", PORT), Page)
    tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    tls.load_cert_chain(CERT)
    server.socket = tls.wrap_socket(server.socket, server_side=True)
    print(f"laptop (shows the tag): https://localhost:{PORT}/#tag")
    print(f"phone  (camera + map):  https://{lan_ip()}:{PORT}/", flush=True)
    server.serve_forever()
