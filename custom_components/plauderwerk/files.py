"""Dateibereich der App: Ordner für alle und ein eigener Bereich je Person.

Alles liegt als gewöhnliche Dateien in einem Ordner von Home Assistant. Das kann
auch eine Freigabe im Heimnetz sein, die als Netzwerkspeicher eingebunden ist.
"""

from __future__ import annotations

import asyncio
import base64
import binascii
from collections.abc import Callable
from datetime import timedelta
from http import HTTPStatus
import logging
import mimetypes
import os
from pathlib import Path
import re
import secrets
import shutil
from typing import Any
from urllib.parse import quote

from aiohttp import BodyPartReader, web
import voluptuous as vol

from homeassistant.components import websocket_api
from homeassistant.components.http import KEY_HASS, HomeAssistantView
from homeassistant.components.http.auth import async_sign_path
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.storage import Store

from .const import CONF_FILES_DIR, DOMAIN, FILE_PATH, FILES_FOLDER, UPLOAD_PATH

_LOGGER = logging.getLogger(__name__)

AREA_ALL = "all"
AREA_ME = "me"
SHARED = "Gemeinsam"

MAX_BYTES = 100 * 1024 * 1024
MAX_NAME = 120
MAX_DEPTH = 8
MAX_ENTRIES = 2000
CHUNK = 256 * 1024
SIGN_EXPIRY = timedelta(hours=6)

TEMP = ".plauderwerk-"
# Verwaltungsdateien von Windows, macOS und Netzwerkspeichern
HIDDEN = {"thumbs.db", "desktop.ini", "@eadir", "#recycle", "$recycle.bin", "system volume information", "lost+found"}
RESERVED = {"con", "prn", "aux", "nul", *(f"{p}{n}" for p in ("com", "lpt") for n in range(1, 10))}

# Nur diese Arten zeigt der Browser selbst an, alles andere wird heruntergeladen.
INLINE = {
    "image/jpeg", "image/png", "image/gif", "image/webp", "image/avif", "image/heic", "image/heif", "image/bmp",
    "video/mp4", "video/webm", "video/quicktime", "video/ogg", "video/3gpp",
    "audio/mpeg", "audio/mp4", "audio/aac", "audio/ogg", "audio/webm", "audio/wav", "audio/x-wav",
    "audio/x-m4a", "audio/flac", "audio/3gpp", "audio/amr",
}


class FilesError(Exception):
    """Fehler mit einem Text für die Person vor der App."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code


def _storage_error(err: OSError) -> FilesError:
    _LOGGER.warning("Dateibereich: %s", err)
    if err.errno == 28:
        return FilesError("full", "Der Speicher ist voll.")
    return FilesError("storage", "Der Speicherort ist gerade nicht erreichbar.")


def clean_name(raw: Any) -> str:
    """Macht einen Namen, mit dem auch Windows und Netzlaufwerke zurechtkommen."""
    name = re.sub(r'[\x00-\x1f\x7f<>:"/\\|?*]', "_", str(raw or "")).strip().strip(".").strip()
    stem, ext = os.path.splitext(name)
    if len(name) > MAX_NAME:
        name = stem[: MAX_NAME - len(ext)].rstrip(" .") + ext if len(ext) <= 12 else name[:MAX_NAME].rstrip(" .")
    while len(name.encode()) > 240:
        stem, ext = os.path.splitext(name)
        name = stem[:-1] + ext if len(stem) > 1 else name[:-1]
    if name.split(".")[0].strip().lower() in RESERVED:
        name = "_" + name
    return name


def _is_hidden(name: str) -> bool:
    return name.startswith((".", "~$")) or name.lower() in HIDDEN


def _parts(path: Any) -> list[str]:
    """Zerlegt den Weg aus der App. Er darf nie aus dem Bereich hinausführen."""
    parts = [p for p in str(path or "").split("/") if p]
    if len(parts) > MAX_DEPTH + 1:
        raise FilesError("too_deep", "So viele Ordner ineinander gehen nicht.")
    for part in parts:
        if part == ".." or "\\" in part or "\x00" in part or len(part.encode()) > 255 or _is_hidden(part):
            raise FilesError("not_found", "Das gibt es nicht mehr.")
    return parts


def default_dir(hass: HomeAssistant) -> str:
    """Der Ordner share liegt neben der Konfiguration und gehört nicht zur Medienansicht."""
    return f"/share/{FILES_FOLDER}" if os.path.isdir("/share") else hass.config.path("plauderwerk_dateien")


def check_dir(hass: HomeAssistant, raw: str) -> str:
    """Prüft einen Speicherort aus den Einstellungen und legt den letzten Ordner an."""
    path = os.path.normpath(raw.strip())
    if path != default_dir(hass) and not re.match(r"^/(share|media)/[^/]", path):
        raise FilesError("folder_not_allowed", path)
    try:
        os.makedirs(path) if path == default_dir(hass) and not os.path.isdir(path) else Path(path).mkdir(exist_ok=True)
        probe = Path(path, f"{TEMP}{secrets.token_hex(6)}")
        probe.write_bytes(b"x")
        probe.unlink()
    except OSError as err:
        raise FilesError("folder_not_writable", path) from err
    return path


def suggest_dirs(hass: HomeAssistant) -> list[str]:
    """Der übliche Ort und jeder eingebundene Netzwerkspeicher."""
    found = [default_dir(hass)]
    for base in ("/share", "/media"):
        try:
            found += [f"{e.path}/{FILES_FOLDER}" for e in os.scandir(base) if e.is_dir() and os.path.ismount(e.path)]
        except OSError:
            continue
    return found


def _free(folder: Path, name: str) -> Path:
    """Ein Name, den es in diesem Ordner noch nicht gibt."""
    stem, ext = os.path.splitext(name)
    target, n = folder / name, 1
    while target.exists() or target.is_symlink():
        n += 1
        target = folder / f"{stem} ({n}){ext}"
    return target


def _finish(temp: Path, folder: Path, name: str) -> str:
    """Gibt einer fertigen Datei ihren Namen, ohne eine vorhandene zu überschreiben."""
    while True:
        target = _free(folder, name)
        try:
            with open(target, "xb"):
                pass
        except FileExistsError:
            continue
        try:
            os.replace(temp, target)
        except OSError:
            target.unlink(missing_ok=True)
            raise
        return target.name


class Files:
    """Zugriff auf die Ordner. Alle Methoden mit _ am Anfang laufen im Hintergrund-Thread."""

    def __init__(self, hass: HomeAssistant, root: str | None) -> None:
        self.hass = hass
        self._chosen = root
        self._store: Store[dict[str, dict[str, str]]] = Store(hass, 1, f"{DOMAIN}.files")
        self._folders: dict[str, str] | None = None
        self._lock = asyncio.Lock()

    async def _run[T](self, fn: Callable[..., T], *args: Any) -> T:
        def call() -> T:
            try:
                return fn(*args)
            except FileNotFoundError as err:
                raise FilesError("not_found", "Das gibt es nicht mehr.") from err
            except OSError as err:
                raise _storage_error(err) from err

        return await self.hass.async_add_executor_job(call)

    async def _folder(self, user_id: str, user_name: str) -> str:
        """Der Ordnername einer Person bleibt gleich, auch wenn sie später anders heißt."""
        async with self._lock:
            if self._folders is None:
                self._folders = ((await self._store.async_load()) or {}).get("folders", {})
            if user_id not in self._folders:
                name = clean_name(user_name)[:60].strip(" .") or "Person"
                if _is_hidden(name):
                    name = f"_{name}"
                taken = {SHARED.lower(), *(f.lower() for f in self._folders.values())}
                free, n = name, 1
                while free.lower() in taken:
                    n += 1
                    free = f"{name} {n}"
                self._folders[user_id] = free
                await self._store.async_save({"folders": self._folders})
            return self._folders[user_id]

    async def async_area(self, user: Any, area: str) -> Path:
        folder = SHARED if area == AREA_ALL else await self._folder(user.id, user.name or "")
        return await self._run(self._area, folder)

    def _area(self, folder: str) -> Path:
        root = Path(self._chosen or default_dir(self.hass))
        # Fehlt der Ordner darüber, ist das Netzlaufwerk weg. Dann nicht unbemerkt woanders speichern.
        path = root / folder
        try:
            root.mkdir(exist_ok=True)
            path.mkdir(exist_ok=True)
            return path.resolve(strict=True)
        except OSError as err:
            raise _storage_error(err) from err

    @staticmethod
    def _at(area: Path, path: Any) -> Path:
        target = area.joinpath(*_parts(path)).resolve(strict=True)
        if target != area and not target.is_relative_to(area):
            raise FilesError("not_found", "Das gibt es nicht mehr.")
        return target

    @classmethod
    def _dir(cls, area: Path, path: Any) -> Path:
        target = cls._at(area, path)
        if not target.is_dir():
            raise FilesError("not_found", "Diesen Ordner gibt es nicht mehr.")
        return target

    @classmethod
    def _item(cls, area: Path, path: Any) -> Path:
        """Eine Datei oder ein Ordner, aber nie der ganze Bereich."""
        if not _parts(path) or (target := cls._at(area, path)) == area:
            raise FilesError("not_found", "Das gibt es nicht mehr.")
        return target

    async def async_list(self, area: Path, path: str) -> dict[str, Any]:
        def scan() -> dict[str, Any]:
            entries = []
            with os.scandir(self._dir(area, path)) as found:
                for entry in found:
                    if _is_hidden(entry.name) or entry.is_symlink():
                        continue
                    try:
                        folder, stat = entry.is_dir(), entry.stat()
                    except OSError:
                        continue
                    entries.append({
                        "name": entry.name, "dir": folder, "size": 0 if folder else stat.st_size,
                        "modified": stat.st_mtime,
                        "mime": None if folder else mimetypes.guess_type(entry.name)[0] or "application/octet-stream",
                    })
            entries.sort(key=lambda e: (not e["dir"], e["name"].casefold()))
            return {"entries": entries[:MAX_ENTRIES], "cut": len(entries) > MAX_ENTRIES}

        return await self._run(scan)

    async def async_mkdir(self, area: Path, path: str, raw: str) -> str:
        def make() -> str:
            name = clean_name(raw)
            if not name or _is_hidden(name):
                raise FilesError("name", "Dieser Name geht nicht.")
            parent = self._dir(area, path)
            if len(_parts(path)) >= MAX_DEPTH:
                raise FilesError("too_deep", "So viele Ordner ineinander gehen nicht.")
            try:
                (parent / name).mkdir()
            except FileExistsError as err:
                raise FilesError("exists", f"„{name}“ gibt es hier schon.") from err
            return name

        return await self._run(make)

    async def async_rename(self, area: Path, path: str, raw: str) -> str:
        def rename() -> str:
            source = self._item(area, path)
            name = clean_name(raw)
            if name and not source.is_dir() and source.suffix and Path(name).suffix.lower() != source.suffix.lower():
                name = clean_name(name + source.suffix)
            if not name or _is_hidden(name):
                raise FilesError("name", "Dieser Name geht nicht.")
            target = source.with_name(name)
            if target.exists() and not target.samefile(source):
                raise FilesError("exists", f"„{name}“ gibt es hier schon.")
            os.rename(source, target)
            return name

        return await self._run(rename)

    async def async_move(self, area: Path, path: str, to_area: Path, to_path: str) -> str:
        def move() -> str:
            source, folder = self._item(area, path), self._dir(to_area, to_path)
            if source.parent == folder:
                return source.name
            if source.is_dir():
                if folder.is_relative_to(source):
                    raise FilesError("into_itself", "Ein Ordner kann nicht in sich selbst liegen.")
                target = _free(folder, source.name)
                os.rename(source, target)
                return target.name
            return _finish(source, folder, source.name)

        return await self._run(move)

    async def async_delete(self, area: Path, path: str, recursive: bool) -> None:
        def delete() -> None:
            target = self._item(area, path)
            if not target.is_dir():
                target.unlink()
            elif recursive:
                shutil.rmtree(target)
            else:
                count = sum(1 for e in os.scandir(target) if not _is_hidden(e.name))
                if count:
                    raise FilesError("not_empty", str(count))
                shutil.rmtree(target)

        await self._run(delete)

    async def async_copy_in(self, area: Path, path: str, source: str, raw: str) -> str:
        """Legt eine Kopie aus dem Chat ab. Sie bleibt, auch wenn der Chat gelöscht wird."""
        def copy() -> str:
            folder = self._dir(area, path)
            temp = folder / f"{TEMP}{secrets.token_hex(8)}"
            try:
                shutil.copyfile(source, temp)
                return _finish(temp, folder, _file_name(raw))
            finally:
                temp.unlink(missing_ok=True)

        return await self._run(copy)

    async def async_receive(self, area: Path, path: str, part: BodyPartReader) -> str:
        """Nimmt eine Datei vom Handy an. Erst wenn sie ganz da ist, wird sie sichtbar."""
        folder = await self._run(self._dir, area, path)
        temp = folder / f"{TEMP}{secrets.token_hex(8)}"
        size = 0
        handle = await self._run(open, temp, "xb")
        try:
            while chunk := await part.read_chunk(CHUNK):
                size += len(chunk)
                if size > MAX_BYTES:
                    raise FilesError("too_big", "Dateien dürfen höchstens 100 MB groß sein.")
                await self._run(handle.write, chunk)
            await self._run(handle.close)
            return await self._run(_finish, temp, folder, _file_name(part.filename))
        finally:
            await self.hass.async_add_executor_job(_drop, handle, temp)

    async def async_file(self, area: Path, path: str) -> Path:
        def find() -> Path:
            target = self._item(area, path)
            if not target.is_file():
                raise FilesError("not_found", "Diese Datei gibt es nicht mehr.")
            return target

        return await self._run(find)


def _drop(handle: Any, temp: Path) -> None:
    try:
        handle.close()
        temp.unlink(missing_ok=True)
    except OSError as err:
        _LOGGER.warning("Unfertige Datei bleibt liegen: %s", err)


def _file_name(raw: Any) -> str:
    name = clean_name(raw)
    return f"_{name}" if name and _is_hidden(name) else name or "Datei"


@callback
def _chat(hass: HomeAssistant) -> Any:
    return hass.data.get("ha_chat", {}).get("manager")


@callback
def _files(hass: HomeAssistant, user: Any) -> Files:
    """Wer chatten darf, darf auch an die Dateien."""
    entries = hass.config_entries.async_loaded_entries(DOMAIN)
    if not entries:
        raise FilesError("not_ready", "PlauderWerk Push ist in Home Assistant nicht eingerichtet.")
    chat = _chat(hass)
    if chat is None or user is None or not chat.is_allowed(user.id):
        raise FilesError("denied", "Kein Zugriff.")
    return entries[0].runtime_data.files


def _command(fn: Callable[..., Any]) -> Callable[..., Any]:
    """Gemeinsamer Rahmen der Befehle: Zugriff prüfen und Fehler verständlich melden."""
    async def run(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
        try:
            files = _files(hass, connection.user)
            area = await files.async_area(connection.user, msg["area"])
            result = await fn(hass, connection, msg, files, area)
        except FilesError as err:
            connection.send_error(msg["id"], err.code, str(err))
        else:
            connection.send_result(msg["id"], result)

    return run


AREA = vol.In((AREA_ALL, AREA_ME))
PLACE = {vol.Required("area"): AREA, vol.Optional("path", default=""): str}


@websocket_api.websocket_command({vol.Required("type"): "plauderwerk/files/list", **PLACE})
@websocket_api.async_response
@_command
async def ws_list(hass, connection, msg, files: Files, area: Path):
    return await files.async_list(area, msg["path"])


@websocket_api.websocket_command({vol.Required("type"): "plauderwerk/files/mkdir", **PLACE, vol.Required("name"): str})
@websocket_api.async_response
@_command
async def ws_mkdir(hass, connection, msg, files: Files, area: Path):
    return {"name": await files.async_mkdir(area, msg["path"], msg["name"])}


@websocket_api.websocket_command({vol.Required("type"): "plauderwerk/files/rename", **PLACE, vol.Required("name"): str})
@websocket_api.async_response
@_command
async def ws_rename(hass, connection, msg, files: Files, area: Path):
    return {"name": await files.async_rename(area, msg["path"], msg["name"])}


@websocket_api.websocket_command({
    vol.Required("type"): "plauderwerk/files/move", **PLACE,
    vol.Required("to_area"): AREA, vol.Optional("to_path", default=""): str,
})
@websocket_api.async_response
@_command
async def ws_move(hass, connection, msg, files: Files, area: Path):
    target = await files.async_area(connection.user, msg["to_area"])
    return {"name": await files.async_move(area, msg["path"], target, msg["to_path"])}


@websocket_api.websocket_command({
    vol.Required("type"): "plauderwerk/files/delete", **PLACE, vol.Optional("recursive", default=False): bool,
})
@websocket_api.async_response
@_command
async def ws_delete(hass, connection, msg, files: Files, area: Path):
    await files.async_delete(area, msg["path"], msg["recursive"])


@websocket_api.websocket_command({
    vol.Required("type"): "plauderwerk/files/keep", **PLACE, vol.Required("attachment_id"): str,
})
@websocket_api.async_response
@_command
async def ws_keep(hass, connection, msg, files: Files, area: Path):
    """Legt einen Anhang aus dem Chat ab. HA Chat prüft, ob die Person in diesem Chat ist."""
    found = await _chat(hass).async_media_for(connection.user.id, msg["attachment_id"])
    if found is None:
        raise FilesError("not_found", "Diesen Anhang gibt es nicht mehr.")
    return {"name": await files.async_copy_in(area, msg["path"], found["path"], found["filename"])}


@websocket_api.websocket_command({vol.Required("type"): "plauderwerk/files/url", **PLACE})
@websocket_api.async_response
@_command
async def ws_url(hass, connection, msg, files: Files, area: Path):
    """Adresse zum Ansehen und Laden. Sie gilt nur für diese Anmeldung und läuft ab."""
    await files.async_file(area, msg["path"])
    key = base64.urlsafe_b64encode(f"{msg['area']}/{msg['path']}".encode()).decode().rstrip("=")
    return {"url": async_sign_path(
        hass, FILE_PATH.format(key=key), SIGN_EXPIRY, refresh_token_id=connection.refresh_token_id)}


class FileView(HomeAssistantView):
    """Gibt eine Datei aus."""

    url = FILE_PATH
    name = "api:plauderwerk:file"
    requires_auth = True

    async def get(self, request: web.Request, key: str) -> web.StreamResponse:
        user = request["hass_user"]
        try:
            area, _, path = base64.urlsafe_b64decode(key + "=" * (-len(key) % 4)).decode().partition("/")
            if area not in (AREA_ALL, AREA_ME):
                raise FilesError("not_found", "")
            files = _files(request.app[KEY_HASS], user)
            found = await files.async_file(await files.async_area(user, area), path)
        except (FilesError, binascii.Error, ValueError):
            return self.json_message("Nicht gefunden", HTTPStatus.NOT_FOUND)
        mime = mimetypes.guess_type(found.name)[0] or ""
        inline = mime in INLINE
        return web.FileResponse(found, headers={
            "Content-Type": mime if inline else "application/octet-stream",
            "Content-Disposition": f"{'inline' if inline else 'attachment'}; filename*=UTF-8''{quote(found.name)}",
            "Cache-Control": "private, no-cache",
            "X-Content-Type-Options": "nosniff",
            "Content-Security-Policy": "default-src 'none'; sandbox",
        })


class UploadView(HomeAssistantView):
    """Nimmt Dateien vom Handy an. Bereich und Ordner müssen vor der Datei kommen."""

    url = UPLOAD_PATH
    name = "api:plauderwerk:upload"
    requires_auth = True

    async def post(self, request: web.Request) -> web.Response:
        user = request["hass_user"]
        place = {"area": "", "path": ""}
        try:
            files = _files(request.app[KEY_HASS], user)
            reader = await request.multipart()
            while (part := await reader.next()) is not None:
                if not isinstance(part, BodyPartReader):
                    break
                if part.name in place:
                    place[part.name] = (await part.read_chunk(8192)).decode()
                elif part.name == "file":
                    if place["area"] not in (AREA_ALL, AREA_ME):
                        break
                    area = await files.async_area(user, place["area"])
                    return self.json({"id": await files.async_receive(area, place["path"], part)})
        except FilesError as err:
            status = {
                "denied": HTTPStatus.FORBIDDEN, "too_big": HTTPStatus.REQUEST_ENTITY_TOO_LARGE,
            }.get(err.code, HTTPStatus.CONFLICT)
            return self.json_message(str(err), status)
        except (ValueError, AssertionError):
            pass
        return self.json_message("Ungültige Anfrage", HTTPStatus.BAD_REQUEST)


@callback
def async_register(hass: HomeAssistant) -> None:
    hass.http.register_view(UploadView())
    hass.http.register_view(FileView())
    for command in (ws_list, ws_mkdir, ws_rename, ws_move, ws_delete, ws_keep, ws_url):
        websocket_api.async_register_command(hass, command)


def files_dir(options: Any) -> str | None:
    return options.get(CONF_FILES_DIR)
