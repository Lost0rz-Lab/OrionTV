#!/usr/bin/env python3
"""CI-only HTTPS fixture. No production hosts, secrets, or media.
The simulator must send the exact session cookie over a real TLS connection.
"""
import argparse
import json
import ssl
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

p = argparse.ArgumentParser()
p.add_argument("--cert", required=True)
p.add_argument("--key", required=True)
p.add_argument("--port-file", required=True)
p.add_argument("--evidence", required=True)
args = p.parse_args()
TOKEN = "__Host-lt_session=fixture.valid"

class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass  # never log request headers or credentials
    def reply(self, status, payload, cookie=None):
        data = json.dumps(payload).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        if cookie:
            self.send_header("Set-Cookie", cookie)
        self.end_headers()
        self.wfile.write(data)
    def request(self):
        expected_origin = "https://127.0.0.1:" + str(self.server.server_port)
        cookie = self.headers.get("Cookie", "")
        identity = self.headers.get("User-Agent") == "OrionTV/1.3.14"
        origin = self.headers.get("Origin") == expected_origin
        route = self.path
        status = 400
        if not identity or not origin:
            self.reply(403, {"error":"identity_or_origin"})
            status = 403
        elif route == "/orion/api/login" and self.command == "POST":
            try:
                payload = json.loads(self.rfile.read(int(self.headers.get("Content-Length", "0"))))
            except (ValueError, TypeError):
                payload = {}
            if cookie or payload != {"password":"fixture-only"}:
                self.reply(401, {"error":"invalid_password"})
                status = 401
            else:
                self.reply(200, {"ok":True,"role":"viewer"}, TOKEN+"; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=604800")
                status = 200
        elif route == "/orion/api/session" and self.command == "GET":
            status = 200 if cookie == TOKEN else 401
            self.reply(status, {"ok":True,"role":"viewer"} if status == 200 else {"error":"login_required"})
        elif route == "/orion/api/logout" and self.command == "POST":
            status = 200 if cookie == TOKEN else 401
            self.reply(status, {"ok":True}, "__Host-lt_session=; Path=/; Secure; HttpOnly; Max-Age=0")
        else:
            self.reply(404, {"error":"not_found"})
            status = 404
        with open(args.evidence, "a") as out:
            out.write(json.dumps({"route":route,"status":status,"identity":identity,"origin":origin,"cookie_present":bool(cookie)})+"\n")
    do_GET = request
    do_POST = request

server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
context.load_cert_chain(args.cert, args.key)
server.socket = context.wrap_socket(server.socket, server_side=True)
Path(args.port_file).write_text(str(server.server_port))
server.serve_forever()
