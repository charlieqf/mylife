"""Serve the native WeChat client with an isolated MyLife data directory."""

import hashlib
import hmac
import json
import os
import re
import time
import uuid
from urllib import parse, request

import mylife_server as core


class WeChatSession:
    def __init__(self, app_id, app_secret, signing_secret):
        if not re.fullmatch(r"wx[a-f0-9]{16}", app_id) or not app_secret or len(signing_secret) < 32:
            raise ValueError("Set a WeChat AppID, AppSecret, and a strong session signing secret")
        self.app_id = app_id
        self.app_secret = app_secret
        self.key = signing_secret.encode("utf-8")

    def digest(self, purpose, value):
        return hmac.new(self.key, f"{purpose}:{self.app_id}:{value}".encode(), hashlib.sha256).hexdigest()

    def exchange(self, code):
        query = parse.urlencode({
            "appid": self.app_id, "secret": self.app_secret, "js_code": code, "grant_type": "authorization_code",
        })
        with request.urlopen("https://api.weixin.qq.com/sns/jscode2session?" + query, timeout=8) as response:
            result = json.load(response)
        if not isinstance(result, dict):
            raise ValueError("Invalid response from WeChat")
        error_code = result.get("errcode")
        if error_code in (40029, 40163):
            return None
        open_id = result.get("openid")
        if error_code or not isinstance(open_id, str) or not open_id:
            raise ValueError("WeChat code exchange failed")
        uid = "wx_" + hashlib.sha256(f"{self.app_id}:{open_id}".encode()).hexdigest()[:40]
        claims = f"{uid}.{int(time.time()) + 3600}"
        return {"account": uid, "token": f"{claims}.{self.digest('session', claims)}"}

    def verify(self, authorization):
        match = re.fullmatch(r"Bearer (wx_[a-f0-9]{40})\.([0-9]{1,12})\.([a-f0-9]{64})", authorization)
        if not match:
            return None
        uid, expiry, signature = match.groups()
        expected = self.digest("session", f"{uid}.{expiry}")
        if int(expiry) <= time.time() or not hmac.compare_digest(signature, expected):
            return None
        return uid


class WeChatApp(core.App):
    cache_audio = False
    archive_images = False

    def log(self, kind, who, pid, req, **fields):
        # Account data lives in Memory, where the Mini Program can delete it.
        # The web prototype's separate full conversation archive is unnecessary here.
        return uuid.uuid4().hex[:12]


class WeChatHandler(core.Handler):
    get_routes = frozenset({"/api/voices", "/api/self", "/api/records", "/api/cards", "/api/persona"})
    post_routes = frozenset({
        "/api/chat", "/api/open", "/api/closing", "/api/sync", "/api/self/forget", "/api/self/wipe",
        "/api/records/delete", "/api/records/clear", "/api/tts", "/api/chart", "/api/portrait", "/api/card",
        "/api/asr", "/api/image", "/api/fb", "/api/event",
    })

    def authorize(self):
        self.account = self.server.sessions.verify(self.headers.get("Authorization", ""))
        if self.account is None:
            self.send_json(401, {"error": "sign in again"})
        return self.account is not None

    def read_json(self, limit):
        data = super().read_json(limit)
        if getattr(self, "account", None):
            data["u"] = self.account
        return data

    def do_GET(self):
        path, _, query = self.path.partition("?")
        if path == "/api/health":
            return self.send_json(200, {"ok": True, "service": "mylife-wechat"})
        if path not in self.get_routes:
            return self.send_json(404, {"error": "not found"})
        if not self.authorize():
            return
        params = {key: value for key, value in parse.parse_qsl(query) if key in ("kind", "p")}
        params["u"] = self.account
        self.path = path + "?" + parse.urlencode(params)
        return super().do_GET()

    def do_POST(self):
        path, _, query = self.path.partition("?")
        if path == "/api/wechat/login":
            return self.login()
        if path not in self.post_routes:
            return self.send_json(404, {"error": "not found"})
        if self.authorize():
            if path == "/api/asr":
                persona = dict(parse.parse_qsl(query)).get("p")
                if persona not in core.PERSONAS:
                    return self.send_json(400, {"error": "unknown persona"})
                self.path = path + "?" + parse.urlencode({"p": persona, "u": self.account})
            return super().do_POST()

    def login(self):
        try:
            code = super().read_json(2048).get("code")
        except (ValueError, TypeError):
            code = None
        if not isinstance(code, str) or not re.fullmatch(r"[A-Za-z0-9_-]{8,128}", code):
            return self.send_json(400, {"error": "invalid login code"})
        if self.limited("fb"):
            return
        try:
            session = self.server.sessions.exchange(code)
        except (OSError, ValueError):
            return self.send_json(502, {"error": "WeChat login unavailable"})
        if session is None:
            return self.send_json(401, {"error": "invalid login code"})
        return self.send_json(200, session)


def main():
    if not all(os.environ.get(key) for key in ("MYLIFE_DATA", "MYLIFE_CACHE", "MYLIFE_PORT")):
        raise SystemExit("Set separate MYLIFE_DATA, MYLIFE_CACHE and MYLIFE_PORT for the Mini Program service")
    providers = (core.CHAT_PRIMARY[0], core.CHAT_FALLBACK[0])
    if any(provider not in core.LLM_BASES for provider in providers):
        raise SystemExit("MYLIFE_CHAT_ENDPOINT and MYLIFE_CHAT_FALLBACK_ENDPOINT must name supported providers")
    if not any(os.environ.get(core.LLM_BASES[provider][1]) for provider in providers):
        raise SystemExit("Configure an API key for at least one configured chat provider")
    try:
        sessions = WeChatSession(
            os.environ.get("MYLIFE_WX_APP_ID", ""),
            os.environ.get("MYLIFE_WX_APP_SECRET", ""),
            os.environ.get("MYLIFE_WX_SESSION_SECRET", ""),
        )
    except ValueError as error:
        raise SystemExit(str(error)) from None
    core.APP = WeChatApp()
    with core.ThreadingHTTPServer((core.BIND, core.PORT), WeChatHandler) as server:
        server.sessions = sessions
        server.serve_forever()


if __name__ == "__main__":
    main()
