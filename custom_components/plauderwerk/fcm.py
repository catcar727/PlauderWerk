"""Schickt das Signal „neue Nachricht“ über Firebase Cloud Messaging (HTTP v1)."""

from __future__ import annotations

import asyncio
import json
import re
import time
from typing import Any

from aiohttp import ClientError, ClientSession, ClientTimeout
import jwt

from .const import APP_ID, FCM_SCOPE, FCM_URL, TOKEN_URL

TIMEOUT = ClientTimeout(total=8)


class FcmError(Exception):
    """Firebase hat abgelehnt oder ist nicht erreichbar."""

    def __init__(self, reason: str, detail: str = "") -> None:
        super().__init__(f"{reason}: {detail}" if detail else reason)
        self.reason = reason


def parse_files(service_account: str, google_services: str) -> tuple[dict[str, str], dict[str, str]]:
    """Prüft beide Firebase-Dateien und gibt nur die benötigten Werte zurück."""
    try:
        account = json.loads(service_account)
        services = json.loads(google_services)
    except ValueError as err:
        raise FcmError("invalid_file") from err
    if not isinstance(account, dict) or not isinstance(services, dict):
        raise FcmError("invalid_file")
    # Dateien vertauscht? Dann einfach tauschen.
    if "project_info" in account and "private_key" in services:
        account, services = services, account
    if account.get("type") != "service_account" or not all(
        isinstance(account.get(k), str) and account[k]
        for k in ("project_id", "client_email", "private_key")
    ):
        raise FcmError("no_service_account")
    try:
        project = services["project_info"]
        project_id, sender_id = project["project_id"], str(project["project_number"])
        clients = services["client"]
    except (KeyError, TypeError) as err:
        raise FcmError("no_google_services") from err
    if project_id != account["project_id"] or not re.fullmatch(r"[a-z0-9.:\-]+", project_id):
        raise FcmError("project_mismatch")
    for client in clients:
        info = client.get("client_info", {})
        if info.get("android_client_info", {}).get("package_name") != APP_ID:
            continue
        keys = client.get("api_key") or []
        if not keys or not info.get("mobilesdk_app_id"):
            raise FcmError("no_google_services")
        return (
            {k: account[k] for k in ("project_id", "client_email", "private_key")},
            {
                "project_id": project_id,
                "sender_id": sender_id,
                "app_id": info["mobilesdk_app_id"],
                "api_key": keys[0].get("current_key", ""),
            },
        )
    raise FcmError("wrong_package")


class FcmClient:
    """Zugriff auf Firebase mit dem Dienstkonto."""

    def __init__(self, session: ClientSession, account: dict[str, str]) -> None:
        self._session = session
        self._account = account
        self._token: str | None = None
        self._expires = 0.0
        self._lock = asyncio.Lock()

    async def _access_token(self) -> str:
        async with self._lock:
            if self._token and time.time() < self._expires - 120:
                return self._token
            now = int(time.time())
            try:
                assertion = jwt.encode(
                    {
                        "iss": self._account["client_email"],
                        "scope": FCM_SCOPE,
                        "aud": TOKEN_URL,
                        "iat": now,
                        "exp": now + 3600,
                    },
                    self._account["private_key"],
                    algorithm="RS256",
                )
            except Exception as err:  # noqa: BLE001 - beschädigter Schlüssel
                raise FcmError("invalid_auth", type(err).__name__) from err
            try:
                async with self._session.post(
                    TOKEN_URL,
                    data={
                        "grant_type": "urn:ietf:params:oauth:grant-type:jwt-bearer",
                        "assertion": assertion,
                    },
                    timeout=TIMEOUT,
                ) as resp:
                    body = await resp.json(content_type=None)
                    if resp.status != 200:
                        raise FcmError(
                            "invalid_auth" if resp.status < 500 else "cannot_connect",
                            str((body or {}).get("error", resp.status)),
                        )
            except (ClientError, TimeoutError, ValueError) as err:
                raise FcmError("cannot_connect", type(err).__name__) from err
            self._token = body["access_token"]
            self._expires = time.time() + int(body.get("expires_in", 3600))
            return self._token

    async def async_send(self, token: str, data: dict[str, str], validate_only: bool = False) -> None:
        """Schickt eine reine Datenmeldung. Der Nachrichtentext gehört nicht hinein."""
        access = await self._access_token()
        payload: dict[str, Any] = {
            "message": {
                "token": token,
                "data": data,
                # Aufräum-Signale zeigen nichts an. Als HIGH würde Android die App ausbremsen.
                "android": {
                    "priority": "HIGH" if data.get("t") == "msg" else "NORMAL",
                    "ttl": "86400s",
                },
            }
        }
        if validate_only:
            payload["validate_only"] = True
        try:
            async with self._session.post(
                FCM_URL.format(project=self._account["project_id"]),
                json=payload,
                headers={"Authorization": f"Bearer {access}"},
                timeout=TIMEOUT,
            ) as resp:
                if resp.status == 200:
                    return
                body = await resp.json(content_type=None)
        except (ClientError, TimeoutError, ValueError) as err:
            raise FcmError("cannot_connect", type(err).__name__) from err
        error = (body or {}).get("error", {}) if isinstance(body, dict) else {}
        codes = {d.get("errorCode") for d in error.get("details", []) if isinstance(d, dict)}
        if resp.status == 401:
            self._token = None
        if resp.status == 404 or "UNREGISTERED" in codes:
            raise FcmError("unregistered")
        if resp.status == 400:
            raise FcmError("invalid_token", str(error.get("status", "")))
        if resp.status in (401, 403):
            raise FcmError("fcm_denied", str(error.get("status", "")))
        raise FcmError("cannot_connect", str(resp.status))

    async def async_check(self) -> None:
        """Prüft Schlüssel und Berechtigung, ohne etwas zu verschicken."""
        try:
            await self.async_send("pruefung", {"t": "test"}, validate_only=True)
        except FcmError as err:
            if err.reason not in ("invalid_token", "unregistered"):
                raise
