"""Nur für den Test-Server: lenkt Firebase auf einen nachgebauten Dienst im selben Prozess um."""
import time
import jwt
from aiohttp import web
from homeassistant.components.http import KEY_HASS, HomeAssistantView
from custom_components.plauderwerk import const, fcm

SENT, SEEN = [], {"tokens": 0}

class Token(HomeAssistantView):
    url = "/fake/token"; name = "fake:token"; requires_auth = False
    async def post(self, request):
        form = await request.post()
        claims = jwt.decode(form["assertion"], options={"verify_signature": False})
        assert claims["scope"].endswith("firebase.messaging") and claims["exp"] - claims["iat"] <= 3600
        if "abgelehnt" in claims["iss"]: return self.json({"error": "invalid_grant"}, 400)
        SEEN["tokens"] += 1
        return self.json({"access_token": "tok", "expires_in": 3600})

class Send(HomeAssistantView):
    url = "/fake/send/{project}"; name = "fake:send"; requires_auth = False
    async def post(self, request, project):
        assert request.headers["Authorization"] == "Bearer tok"
        body = await request.json()
        tok = body["message"]["token"]
        if body.get("validate_only"): return self.json({"error": {"status": "INVALID_ARGUMENT"}}, 400)
        if tok == "alt": return self.json({"error": {"status": "NOT_FOUND", "details": [{"errorCode": "UNREGISTERED"}]}}, 404)
        SENT.append({"at": time.time(), **body["message"]})
        return self.json({"name": "x"})
    async def get(self, request, project):
        return self.json({"sent": SENT, **SEEN})

async def async_setup(hass, config):
    fcm.TOKEN_URL = "http://127.0.0.1:8123/fake/token"
    fcm.FCM_URL = "http://127.0.0.1:8123/fake/send/{project}"
    hass.http.register_view(Token()); hass.http.register_view(Send())
    return True
