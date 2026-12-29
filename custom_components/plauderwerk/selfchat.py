"""Meine Ablage: ein Chat, in dem nur die Person selbst ist.

HA Chat legt Chats nur mit mindestens einer weiteren Person an. Speichern, Senden und
Weiterleiten klappt dort auch allein. Deshalb entsteht der Chat hier direkt im Speicher
von HA Chat, als Einzelchat ohne Gegenüber.
"""

from __future__ import annotations

import asyncio
import logging
from typing import Any

import voluptuous as vol

from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant, callback

_LOGGER = logging.getLogger(__name__)
_LOCK = asyncio.Lock()


def _find_or_create(store: Any, user_id: str) -> int:
    for conv_id in sorted(store.conversations_for(user_id)):
        conv = store.get_conversation(conv_id)
        if conv and not conv["is_group"] and not conv["is_system"] and len(conv["members"]) == 1:
            return conv_id
    return store.create_conversation(None, False, False, user_id, [user_id])


@websocket_api.websocket_command({vol.Required("type"): "plauderwerk/self_chat"})
@websocket_api.async_response
async def ws_self_chat(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Sucht den eigenen Chat und legt ihn beim ersten Mal an."""
    chat = hass.data.get("ha_chat", {}).get("manager")
    user = connection.user
    if chat is None or user is None or not chat.is_allowed(user.id):
        connection.send_error(msg["id"], "denied", "Kein Zugriff.")
        return
    try:
        async with _LOCK:
            conv_id = await hass.async_add_executor_job(_find_or_create, chat.store, user.id)
        view = await chat.async_conversation_view(conv_id, user.id, connection.refresh_token_id)
    except (AttributeError, TypeError, KeyError) as err:
        # HA Chat gehört nicht zu uns. Ändert sich dort der Aufbau, fehlt nur die Ablage.
        _LOGGER.warning("Meine Ablage passt nicht zu dieser Version von HA Chat: %s", err)
        connection.send_error(msg["id"], "unsupported", "Diese Version von HA Chat kennt Meine Ablage noch nicht.")
        return
    connection.send_result(msg["id"], {"conversation": view})


@callback
def async_register(hass: HomeAssistant) -> None:
    websocket_api.async_register_command(hass, ws_self_chat)
