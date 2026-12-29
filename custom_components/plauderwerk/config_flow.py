"""Einrichtung: zwei Dateien aus der Firebase-Konsole hochladen."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import voluptuous as vol

from homeassistant.components.file_upload import process_uploaded_file
from homeassistant.config_entries import (
    SOURCE_RECONFIGURE, ConfigEntry, ConfigFlow, ConfigFlowResult, OptionsFlowWithReload,
)
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.selector import (
    EntitySelector, EntitySelectorConfig, FileSelector, FileSelectorConfig,
)

from .const import CONF_BROWSERS, CONF_FIREBASE, CONF_SERVICE_ACCOUNT, DOMAIN
from .fcm import FcmClient, FcmError, parse_files

CONF_ACCOUNT_FILE = "account_file"
CONF_SERVICES_FILE = "services_file"
MAX_SIZE = 200_000

SCHEMA = vol.Schema({
    vol.Required(CONF_SERVICES_FILE): FileSelector(FileSelectorConfig(accept=".json,application/json")),
    vol.Required(CONF_ACCOUNT_FILE): FileSelector(FileSelectorConfig(accept=".json,application/json")),
})


def _read(hass: HomeAssistant, file_id: str) -> str:
    with process_uploaded_file(hass, file_id) as path:
        if Path(path).stat().st_size > MAX_SIZE:
            raise FcmError("invalid_file")
        try:
            return Path(path).read_text(encoding="utf-8")
        except UnicodeDecodeError as err:
            raise FcmError("invalid_file") from err


class PlauderConfigFlow(ConfigFlow, domain=DOMAIN):
    VERSION = 1

    @staticmethod
    @callback
    def async_get_options_flow(config_entry: ConfigEntry) -> BrowserOptionsFlow:
        return BrowserOptionsFlow()

    async def async_step_user(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        errors: dict[str, str] = {}
        if user_input is not None:
            try:
                account_text = await self.hass.async_add_executor_job(
                    _read, self.hass, user_input[CONF_ACCOUNT_FILE])
                services_text = await self.hass.async_add_executor_job(
                    _read, self.hass, user_input[CONF_SERVICES_FILE])
                account, firebase = parse_files(account_text, services_text)
                await FcmClient(async_get_clientsession(self.hass), account).async_check()
            except FcmError as err:
                errors["base"] = err.reason
            except ValueError:
                errors["base"] = "invalid_file"
            else:
                data = {CONF_SERVICE_ACCOUNT: account, CONF_FIREBASE: firebase}
                if self.source == SOURCE_RECONFIGURE:
                    return self.async_update_reload_and_abort(
                        self._get_reconfigure_entry(), data=data)
                return self.async_create_entry(title="PlauderWerk Push", data=data)
        return self.async_show_form(step_id="user", data_schema=SCHEMA, errors=errors)

    async def async_step_reconfigure(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        return await self.async_step_user(user_input)


class BrowserOptionsFlow(OptionsFlowWithReload):
    """Welcher Browser gehört wem? Je Person ein Feld mit den Browsern aus HTML5 Push."""

    async def _people(self) -> dict[str, str]:
        """Anzeigename zu Benutzer. Benutzer ohne Person sind meist Dienste."""
        linked = {s.attributes.get("user_id") for s in self.hass.states.async_all("person")}
        people: dict[str, str] = {}
        for user in await self.hass.auth.async_get_users():
            if user.is_active and not user.system_generated and user.id in linked:
                name = user.name or "Benutzer"
                people[name if name not in people else f"{name} ({user.id[:4]})"] = user.id
        return people

    async def async_step_init(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        people = await self._people()
        if not people:
            return self.async_abort(reason="no_people")
        saved = self.config_entry.options.get(CONF_BROWSERS, {})
        errors: dict[str, str] = {}
        if user_input is not None:
            browsers = {uid: user_input[name] for name, uid in people.items() if user_input.get(name)}
            chosen = [b for group in browsers.values() for b in group]
            if len(chosen) == len(set(chosen)):
                return self.async_create_entry(data={CONF_BROWSERS: browsers})
            errors["base"] = "browser_twice"
        field = EntitySelector(EntitySelectorConfig(integration="html5", domain="notify", multiple=True))
        schema = vol.Schema({
            vol.Optional(name, description={
                "suggested_value": (user_input or {}).get(name, saved.get(uid, []))
            }): field
            for name, uid in people.items()
        })
        return self.async_show_form(step_id="init", data_schema=schema, errors=errors)
