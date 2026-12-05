#!/usr/bin/env python3
"""CI-only HTTPS fixture. No production hosts, secrets, or media.
The simulator must send the exact session cookie over a real TLS connection.
"""
import argparse
import json
import ssl
import base64
import gzip
from urllib.parse import urlparse, parse_qs
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

p = argparse.ArgumentParser()
p.add_argument("--cert", required=True)
p.add_argument("--key", required=True)
p.add_argument("--port-file", required=True)
p.add_argument("--evidence", required=True)
args = p.parse_args()
TOKEN = "__Host-lt_session=fixture.valid"
# Synthetic two-second black H.264/AAC test clip; not user or third-party media.
SEGMENT = gzip.decompress(base64.b64decode("H4sICDZMEWsAA3RtcC4wa1pRMnFobGVKLnRzAO2aX2hbVRjAz+nWla7UNv2zdu26nSEbQ9b03iTNmrg7k7VdKjiJynzT7PbmpLk0yb29uemfqVsnKvVFfFBxG+gQhvjkVIrKENqHgRPmk2N/cNIJSgc6q7AXKcTvJCm73erskJFzoF/LyTn3/Lkn5/6+L9/l+yIhVz3av7AD4VmE8jiP8OJk00AD3nDgQNqkQ9XPUWtU16gkj73c+12eL4mEUD1CZ2sLe0d4AT322frPy72pVUokCnuvONtS2PsNtIDaWVF3A75FV9/Xp8q9vftKJIykqihCx7YfZec+h9DkZOV2VDU/zZrVC6wc2j+z8dpG/0wfQuvQelZE9w6cnGRdye/rvoWPDZX5/NM/9t/85terA1++t/sKufrorT/GPX4f6SSaYVEiQ9XyylIP8cpUDiQC0DHghgFdB6P9kU4fCT/fCyPjVIOOXsOcSNGETTyS5O30SB4vXEzathns6hobG3OP6nFqpNRMBCOX27CGutid3Ek7nYJxhmnrRiYbJJo6qGqKRCyaUGQSp4MpQxtWpCD8ETWjpiaylLVImipxXSXZ3CDUJGJmJ2A4lDErrshuCYZAQdL6OI3H2FpsRsxSM0NUkf1ES1pGWo3BVJnYFk2l9CyM6BnviWs2VLSRNJRxqsaPGBmqeOTdskwSataGvTfEzOywbsLE0iIjZsxIJLKUTbSTFkzKKl6SMoxhNQmN2NI1mWRToMd3LkgkYxVuo+lp1WZb0TM2tVIqDILrg6mcpU7ENCNtqoVNwfnYlqpnYAkYaKlsTMJS05QtNUb1oaRtQm2YTkC3Ii/VYmk9w24Oe/fWo7tA0miGajm2fGFJdlQWzSbZA9AUzUqQ9CCcDzthaCger1siI2xHiuT2Q9Vkaxc+1XHFH4BK1qam4iO6CYcNjxSehQ8e3IgiISAP06nXgjt3oeqKC0ty+YXcf/+/CHbGJbCdcQlsZ3wnwMK/PX30bnI4EIflq+6qvGP5wifJvuO/ATMNAjPTIDAz3YyZj57knZncISczoSIzjQIz0ygwM37GzBfXeWfm3BknM4cZM2Es4RA0Z9CFohd2Rc3/GQ2t+3Dxpwr0lDqq+WW3HHDLkowqpNAjrA8fW8StpKrs1QjG8gccnrhD/vU7gK42CayrTQLr6h6mq+dHONfVGnzbqauT9adfioRcLoHftZsF5r1ZYN57GO+XK3nnfaDfyfvpAu9ok8DMbBKYmQBjZv4E78y89a6TmZkiMy0CM9MiMDNBxszfnbwz88MvTmbmGDNh7Cn5wF8V/eTrp8ru3K6yCj6w91MOT/x+4vCBWwXW1VaBdfVx0FVcM8u5rta2dzt09RQq2vfNAjOzWWBm9jJmOg7xzoz6upMZUnxvahD4valNYN7bBOZd6Ysi7L75P3l3ovnxpQcJcNKpV3Hbzl2odupB401h7Fvmz9T8fIkTd2U1/ky3wP5Mu8C62i6wru5jv02hV3j/bbq1Y4U43xaBmdkiMDNPMGaedXHOTJ0vt0Kcr0NgZjoEZkZizGhneGfmyPl74nwhtFVgZrYKzIzMmMkFeGdmtvmeeFMY+5f5kbXztZy4iavxI/eI60e6GgV+X90msJ3ZJrCd8TA788ZFzu2Mq4quEOdby8MugwAzXsbM+yrvzBycdjJTivOt5dSWQUo5tfiT27wz886ynNq5IjNrObVlkFJOLT73Ju/MXHPm1BbjTWHcs8wHrvs9womLuxofOCCuD7yWy1wOKeUy44sdnOtqI3HmMhfjfGEcfCb0EO45gw4X7cNfxx+Wuv4DhQsOv0g5AAA="))
assert len(SEGMENT) == 14664
FEEDS = [("movie", "热门"), ("movie", "豆瓣高分"), ("tv", "热门"), ("tv", "国产剧"), ("tv", "日本动画"), ("tv", "纪录片")]
FIXTURE_TITLES = {str(10000 + n * 100 + i): f"{kind}-{tag} fixture {i}" for n, (kind, tag) in enumerate(FEEDS) for i in range(1, 4)}
MASTER = b"#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-STREAM-INF:BANDWIDTH=120000\n/media-proxy?fixture=playlist\n"
PLAYLIST = b"#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:2\n#EXT-X-MEDIA-SEQUENCE:0\n#EXTINF:2.0,\n/media-proxy?fixture=segment\n#EXT-X-ENDLIST\n"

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
        if self.command != "HEAD":
            self.wfile.write(data)
    def media_reply(self, data, content_type):
        status = 200
        span = None
        range_value = self.headers.get("Range")
        if range_value and range_value.startswith("bytes="):
            try:
                start, end = range_value[6:].split("-", 1)
                lo = int(start or 0)
                hi = min(int(end) if end else len(data) - 1, len(data) - 1)
                if 0 <= lo <= hi:
                    span = f"bytes {lo}-{hi}/{len(data)}"
                    data = data[lo:hi + 1]
                    status = 206
            except ValueError:
                pass
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Accept-Ranges", "bytes")
        if span:
            self.send_header("Content-Range", span)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(data)
        return status
    def request(self):
        expected_origin = "https://127.0.0.1:" + str(self.server.server_port)
        cookie = self.headers.get("Cookie", "")
        ua = self.headers.get("User-Agent") or ""
        identity = ua.startswith("OrionTV/") and len(ua) > len("OrionTV/")
        origin = self.headers.get("Origin") == expected_origin
        route = self.path
        status = 400
        media = route in ("/orion/api/play", "/media-proxy?fixture=playlist", "/media-proxy?fixture=segment")
        if media:
            if cookie != TOKEN:
                self.reply(401, {"error":"login_required"})
                status = 401
            elif route == "/orion/api/play":
                status = self.media_reply(MASTER, "application/vnd.apple.mpegurl")
            elif route == "/media-proxy?fixture=playlist":
                status = self.media_reply(PLAYLIST, "application/vnd.apple.mpegurl")
            else:
                status = self.media_reply(SEGMENT, "video/mp2t")
        elif route == "/direct-fixture/sample.ts":
            # No LibreTV credentials may reach the direct origin, even during CI.
            if cookie or self.headers.get("Authorization"):
                self.reply(403, {"error":"credential_leak"})
                status = 403
            else:
                status = self.media_reply(SEGMENT * 20, "video/mp2t")
        elif route == "/fixture-poster.png":
            # A synthetic opaque pixel; no external image requests.
            status = self.media_reply(base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR1sAAAAASUVORK5CYII="), "image/png")
        elif not identity or not origin:
            self.reply(403, {"error":"identity_or_origin"})
            status = 403
        elif route == "/orion/api/server-config" and self.command == "GET":
            self.reply(200, {"SiteName":"CI LibreTV","StorageType":"localstorage","AuthRequired":True,
                             "AuthMode":"password","ApiVersion":"libretv-orion-v1","Capabilities":{"doubanDetail":True,"directEpisodes":True},
                             "Categories":{"movie":["热门","豆瓣高分"],"tv":["热门","国产剧","日本动画","纪录片"]}})
            status = 200
        elif urlparse(route).path == "/orion/api/douban-detail" and self.command == "GET":
            if cookie != TOKEN:
                self.reply(401, {"error":"login_required"})
                status = 401
            else:
                subject = parse_qs(urlparse(route).query).get("id", [""])[0]
                self.reply(200, {"id":subject,"title":FIXTURE_TITLES.get(subject, "Unknown fixture subject"),"year":"2026","rating":"8.5",
                                 "ratingCount":321,"synopsis":"CI authenticated plot metadata","directors":["CI director"],
                                 "actors":["CI actor"],"genres":["剧情"]})
                status = 200
        elif urlparse(route).path == "/orion/api/douban" and self.command == "GET":
            if cookie != TOKEN:
                self.reply(401, {"error":"login_required"})
                status = 401
            else:
                query = parse_qs(urlparse(route).query)
                kind, tag = query.get("type", ["movie"])[0], query.get("tag", ["热门"])[0]
                feed = (kind, tag)
                ids = [str(10000 + FEEDS.index(feed) * 100 + i) for i in range(1,4)] if feed in FEEDS else []
                self.reply(200, {"code":200,"message":"ok","list":[
                    {"id":subject,"mediaType":kind,"title":FIXTURE_TITLES[subject],"year":"2026","poster":expected_origin+"/fixture-poster.png","rate":"8.5"}
                    for subject in ids],"hasMore":False})
                status = 200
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
    do_HEAD = request

server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
context.load_cert_chain(args.cert, args.key)
server.socket = context.wrap_socket(server.socket, server_side=True)
Path(args.port_file).write_text(str(server.server_port))
server.serve_forever()
