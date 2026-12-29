"""Chat-Meldungen im Browser über die Home-Assistant-Integration HTML5 Push.

HA Chat schickt Meldungen nur an mobile Apps. Deshalb bekommt jede Person mit
ausgewählten Browsern ein Gerät „PlauderWerk Browser“. So gelten Stummschalten,
Ruhezeiten und „gelesen“ aus HA Chat auch im Browser.
"""

from __future__ import annotations

import secrets
from typing import Any

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant, callback
from homeassistant.exceptions import HomeAssistantError

from .const import APP_ID, CONF_BROWSERS, MOBILE_APP

DEVICE_PREFIX = "browser-"
SOURCE_REGISTRATION = "registration"


@callback
def is_browser(entry: ConfigEntry) -> bool:
    return entry.data.get("app_id") == APP_ID and str(
        entry.data.get("device_id", "")
    ).startswith(DEVICE_PREFIX)


async def async_sync(hass: HomeAssistant, entry: ConfigEntry, push_url: str | None) -> None:
    """Legt die Geräte passend zu den Einstellungen an und räumt übrige weg."""
    wanted: dict[str, str] = {}
    for user_id, browsers in entry.options.get(CONF_BROWSERS, {}).items():
        user = await hass.auth.async_get_user(user_id) if browsers else None
        if user is not None and user.is_active:
            wanted[user_id] = user.name or "Benutzer"
    for device in [e for e in hass.config_entries.async_entries(MOBILE_APP) if is_browser(e)]:
        user_id = device.data.get("user_id")
        if user_id in wanted and (device.data.get("app_data") or {}).get("push_url") == push_url:
            del wanted[user_id]
        else:
            await hass.config_entries.async_remove(device.entry_id)
    if push_url is None:
        return
    for user_id, name in wanted.items():
        await hass.config_entries.flow.async_init(
            MOBILE_APP,
            context={"source": SOURCE_REGISTRATION},
            data={
                "app_id": APP_ID,
                "app_name": "PlauderWerk",
                "app_version": "1",
                # Der Name muss je Person eindeutig sein, daraus entsteht der Meldedienst.
                "device_name": f"PlauderWerk Browser {name} {user_id[:4]}",
                "device_id": DEVICE_PREFIX + user_id,
                "manufacturer": "PlauderWerk",
                "model": "Browser",
                "os_name": "Browser",
                "os_version": "",
                "supports_encryption": False,
                "app_data": {"push_url": push_url, "push_token": secrets.token_urlsafe(24)},
                "user_id": user_id,
                "webhook_id": secrets.token_hex(),
            },
        )


async def async_remove_all(hass: HomeAssistant) -> None:
    for device in [e for e in hass.config_entries.async_entries(MOBILE_APP) if is_browser(e)]:
        await hass.config_entries.async_remove(device.entry_id)


async def async_send(
    hass: HomeAssistant, entry: ConfigEntry, shown: set[tuple[str, str]], user_id: str,
    title: str, message: str, data: dict[str, Any], tag: str, clear: bool,
) -> int:
    """Schickt eine Meldung an alle Browser der Person. Gibt die Zahl der Browser zurück."""
    targets = [
        e for e in entry.options.get(CONF_BROWSERS, {}).get(user_id, [])
        if (state := hass.states.get(e)) is not None and state.state != "unavailable"
    ]
    # Ohne sichtbare Meldung nichts aufräumen: Browser zeigen sonst einen eigenen Hinweis.
    if not targets or (clear and (user_id, tag) not in shown):
        return 0
    if clear:
        shown.discard((user_id, tag))
        service, fields = "dismiss_message", {"tag": tag}
    else:
        shown.add((user_id, tag))
        link = str(data.get("url") or "")
        # Nur Adressen in diesem Home Assistant. „//“ wäre eine fremde Seite.
        safe = link.startswith("/") and not link.startswith(("//", "/\\"))
        service, fields = "send_message", {
            "title": title or "PlauderWerk", "message": message, "tag": tag or "plauderwerk",
            "icon": "/static/icons/favicon-192x192.png", "renotify": True, "urgency": "high",
            "data": {"url": link if safe else "/"},
        }
    sent, error = 0, None
    # Einzeln, damit ein abgelaufener Browser die anderen nicht aufhält
    for target in targets:
        try:
            await hass.services.async_call(
                "html5", service, {"entity_id": target, **fields}, blocking=True)
            sent += 1
        except HomeAssistantError as err:
            error = err
    if error is not None and not sent:
        raise error
    return sent
