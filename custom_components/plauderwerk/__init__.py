"""PlauderWerk Push: Brücke zwischen Home Assistant und der App PlauderWerk.

Die App meldet sich als mobile App bei Home Assistant an. Meldungen an sie
landen hier. Firebase bekommt nur ein Signal mit einer Zufallsnummer, den Text
holt die App danach direkt aus Home Assistant.
"""

from __future__ import annotations

from collections import OrderedDict
from dataclasses import dataclass, field
from http import HTTPStatus
import logging
import secrets
import time
from typing import Any

from aiohttp import web
import voluptuous as vol

from homeassistant.components import websocket_api
from homeassistant.components.http import KEY_HASS, HomeAssistantView
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant, callback
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.network import NoURLAvailableError, get_url
from homeassistant.helpers.typing import ConfigType
from homeassistant.helpers import config_validation as cv

from . import browser, files, selfchat
from .const import (
    APP_ID,
    CONF_FIREBASE,
    CONF_SERVICE_ACCOUNT,
    DOMAIN,
    MAX_MESSAGES,
    MESSAGE_PATH,
    MESSAGE_TTL,
    PUSH_PATH,
)
from .fcm import FcmClient, FcmError

_LOGGER = logging.getLogger(__name__)

CONFIG_SCHEMA = cv.config_entry_only_config_schema(DOMAIN)

type PlauderConfigEntry = ConfigEntry[Bridge]


@dataclass
class Bridge:
    """Laufzeitdaten: Firebase-Zugang und Meldungen, die auf Abholung warten."""

    client: FcmClient
    files: files.Files
    messages: OrderedDict[str, dict[str, Any]] = field(default_factory=OrderedDict)
    shown: set[tuple[str, str]] = field(default_factory=set)

    def put(self, webhook_id: str, payload: dict[str, Any]) -> str:
        now = time.time()
        while self.messages:
            first = next(iter(self.messages.values()))
            if len(self.messages) < MAX_MESSAGES and first["expires"] > now:
                break
            self.messages.popitem(last=False)
        message_id = secrets.token_urlsafe(16)
        self.messages[message_id] = {
            "webhook_id": webhook_id, "expires": now + MESSAGE_TTL, "payload": payload,
        }
        return message_id


@callback
def _bridge(hass: HomeAssistant) -> tuple[PlauderConfigEntry, Bridge] | None:
    entries = hass.config_entries.async_loaded_entries(DOMAIN)
    return (entries[0], entries[0].runtime_data) if entries else None


@callback
def _registration(hass: HomeAssistant, webhook_id: Any) -> ConfigEntry | None:
    """Die Anmeldung einer PlauderWerk-App zu ihrer geheimen Kennung."""
    if not isinstance(webhook_id, str) or not webhook_id:
        return None
    for entry in hass.config_entries.async_entries("mobile_app"):
        if entry.data.get("app_id") == APP_ID and secrets.compare_digest(
            str(entry.data.get("webhook_id", "")).encode(), webhook_id.encode()
        ):
            return entry
    return None


@callback
def _push_url(hass: HomeAssistant) -> str | None:
    """Adresse, unter der Home Assistant sich selbst erreicht."""
    if not hass.config.api or not hass.config.api.use_ssl:
        port = hass.config.api.port if hass.config.api else 8123
        return f"http://127.0.0.1:{port}{PUSH_PATH}"
    try:
        return get_url(hass, allow_ip=False, prefer_external=True) + PUSH_PATH
    except NoURLAvailableError:
        return None


async def async_setup(hass: HomeAssistant, config: ConfigType) -> bool:
    hass.http.register_view(PushView())
    hass.http.register_view(MessageView())
    websocket_api.async_register_command(hass, ws_config)
    websocket_api.async_register_command(hass, ws_unregister)
    files.async_register(hass)
    selfchat.async_register(hass)
    return True


async def async_setup_entry(hass: HomeAssistant, entry: PlauderConfigEntry) -> bool:
    entry.runtime_data = Bridge(
        FcmClient(async_get_clientsession(hass), entry.data[CONF_SERVICE_ACCOUNT]),
        files.Files(hass, files.files_dir(entry.options)),
    )
    await browser.async_sync(hass, entry, _push_url(hass))
    return True


async def async_unload_entry(hass: HomeAssistant, entry: PlauderConfigEntry) -> bool:
    return True


async def async_remove_entry(hass: HomeAssistant, entry: PlauderConfigEntry) -> None:
    await browser.async_remove_all(hass)


class PushView(HomeAssistantView):
    """Nimmt Meldungen von `mobile_app` entgegen und schickt das Signal weiter."""

    url = PUSH_PATH
    name = "api:plauderwerk:push"
    # Home Assistant ruft ohne Anmeldung an. Ausweis sind Webhook-Kennung und Push-Token.
    requires_auth = False

    async def post(self, request: web.Request) -> web.Response:
        hass = request.app[KEY_HASS]
        try:
            body = await request.json()
            webhook_id = body["registration_info"]["webhook_id"]
            token = body["push_token"]
        except (ValueError, KeyError, TypeError):
            return self.json_message("Ungültige Anfrage", HTTPStatus.BAD_REQUEST)
        entry = _registration(hass, webhook_id)
        if entry is None or not isinstance(token, str) or not token or not secrets.compare_digest(
            str((entry.data.get("app_data") or {}).get("push_token", "")).encode(), token.encode()
        ):
            return self.json_message("Unbekanntes Gerät", HTTPStatus.FORBIDDEN)
        found = _bridge(hass)
        if found is None:
            return self.json_message(
                "PlauderWerk Push ist nicht eingerichtet", HTTPStatus.SERVICE_UNAVAILABLE
            )
        bridge = found[1]

        message = str(body.get("message") or "")
        data = body.get("data") if isinstance(body.get("data"), dict) else {}
        tag = str(data.get("tag") or "")[:60]
        signal = {"t": "clear", "tag": tag}
        if message.startswith(("request_", "command_")) or message == "delete_alert":
            # Befehle für die Home-Assistant-App, zum Beispiel Standort abfragen
            return self.json({"skipped": True})
        if browser.is_browser(entry):
            try:
                sent = await browser.async_send(
                    hass, found[0], bridge.shown, entry.data.get("user_id", ""),
                    str(body.get("title") or ""), message, data, tag, message == "clear_notification",
                )
            except HomeAssistantError as err:
                _LOGGER.warning("Meldung an %s fehlgeschlagen: %s", entry.title, err)
                return self.json_message("Browser nicht erreichbar", HTTPStatus.BAD_GATEWAY)
            return self.json({"sent": sent}, HTTPStatus.CREATED)
        if message != "clear_notification":
            message_id = bridge.put(webhook_id, {
                "title": str(body.get("title") or ""), "message": message, "data": data,
            })
            signal = {"t": "msg", "id": message_id, "tag": tag}
        try:
            await bridge.client.async_send(token, signal)
        except FcmError as err:
            _LOGGER.warning("Push an %s fehlgeschlagen: %s", entry.title, err)
            return self.json_message(f"Firebase: {err.reason}", HTTPStatus.BAD_GATEWAY)
        return self.json({"sent": True}, HTTPStatus.CREATED)


class MessageView(HomeAssistantView):
    """Gibt der App den Text zu einem Signal. Nur für den angemeldeten Benutzer."""

    url = MESSAGE_PATH
    name = "api:plauderwerk:message"
    requires_auth = True

    async def get(self, request: web.Request, message_id: str) -> web.Response:
        hass = request.app[KEY_HASS]
        found = _bridge(hass)
        item = found[1].messages.get(message_id) if found else None
        entry = _registration(hass, item["webhook_id"]) if item else None
        if (
            item is None or entry is None or item["expires"] < time.time()
            or entry.data.get("user_id") != request["hass_user"].id
        ):
            return self.json_message("Nicht gefunden", HTTPStatus.NOT_FOUND)
        return self.json(item["payload"], headers={"Cache-Control": "no-store"})


@websocket_api.websocket_command({vol.Required("type"): "plauderwerk/config"})
@callback
def ws_config(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """Sagt der App, mit welchem Firebase-Projekt sie sich anmelden soll."""
    found = _bridge(hass)
    push_url = _push_url(hass)
    if found is None or push_url is None:
        connection.send_result(msg["id"], {"ready": False})
        return
    connection.send_result(msg["id"], {
        "ready": True, "push_url": push_url, "firebase": found[0].data[CONF_FIREBASE],
    })


@websocket_api.websocket_command({
    vol.Required("type"): "plauderwerk/unregister",
    vol.Required("webhook_id"): str,
})
@websocket_api.async_response
async def ws_unregister(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """Meldet das eigene Gerät beim Abmelden in der App wieder ab."""
    entry = _registration(hass, msg["webhook_id"])
    if entry is None or entry.data.get("user_id") != connection.user.id:
        connection.send_error(msg["id"], "not_found", "Gerät nicht gefunden")
        return
    await hass.config_entries.async_remove(entry.entry_id)
    connection.send_result(msg["id"])
