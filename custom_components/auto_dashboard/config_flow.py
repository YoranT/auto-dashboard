"""Config flow voor Auto Dashboard."""

from __future__ import annotations

import re
from typing import Any

import voluptuous as vol

from homeassistant.config_entries import ConfigEntry, ConfigFlow, OptionsFlow
from homeassistant.core import callback
from homeassistant.helpers import selector

from .const import (
    CONF_EXCLUDE_ENTITIES,
    CONF_EXCLUDE_LABEL,
    CONF_FAVORITE_LABEL,
    CONF_HIDE_AREAS,
    CONF_HIDE_VIEWS,
    CONF_ICON,
    CONF_MAX_COLUMNS,
    CONF_NAVBAR,
    CONF_REQUIRE_ADMIN,
    CONF_SHOW_IN_SIDEBAR,
    CONF_TITLE,
    CONF_URL_PATH,
    DEFAULT_EXCLUDE_LABEL,
    DEFAULT_FAVORITE_LABEL,
    DEFAULT_ICON,
    DEFAULT_MAX_COLUMNS,
    DEFAULT_TITLE,
    DEFAULT_URL_PATH,
    DOMAIN,
    NAVBAR_OPTIONS,
    VIEW_KEYS,
)

URL_RE = re.compile(r"^[a-z0-9]+(-[a-z0-9]+)+$")


def _url_in_use(hass, url_path: str) -> bool:
    try:
        from homeassistant.components.frontend import async_panel_exists

        return async_panel_exists(hass, url_path)
    except ImportError:  # pragma: no cover
        return url_path in hass.data.get("frontend_panels", {})


class AutoDashboardConfigFlow(ConfigFlow, domain=DOMAIN):
    """Eerste installatie."""

    VERSION = 1

    async def async_step_user(self, user_input: dict[str, Any] | None = None):
        errors: dict[str, str] = {}
        if user_input is not None:
            url_path = user_input[CONF_URL_PATH].strip().lower()
            if not URL_RE.match(url_path):
                errors[CONF_URL_PATH] = "invalid_url"
            elif _url_in_use(self.hass, url_path):
                errors[CONF_URL_PATH] = "url_in_use"
            else:
                await self.async_set_unique_id(url_path)
                self._abort_if_unique_id_configured()
                return self.async_create_entry(
                    title=user_input[CONF_TITLE],
                    data={**user_input, CONF_URL_PATH: url_path},
                )

        schema = vol.Schema(
            {
                vol.Required(CONF_TITLE, default=DEFAULT_TITLE): str,
                vol.Required(CONF_ICON, default=DEFAULT_ICON): selector.IconSelector(),
                vol.Required(CONF_URL_PATH, default=DEFAULT_URL_PATH): str,
                vol.Required(CONF_SHOW_IN_SIDEBAR, default=True): bool,
                vol.Required(CONF_REQUIRE_ADMIN, default=False): bool,
            }
        )
        return self.async_show_form(step_id="user", data_schema=schema, errors=errors)

    @staticmethod
    @callback
    def async_get_options_flow(config_entry: ConfigEntry) -> OptionsFlow:
        return AutoDashboardOptionsFlow()


class AutoDashboardOptionsFlow(OptionsFlow):
    """Instellingen achteraf aanpassen."""

    async def async_step_init(self, user_input: dict[str, Any] | None = None):
        if user_input is not None:
            return self.async_create_entry(title="", data=user_input)

        cur = {**self.config_entry.data, **self.config_entry.options}
        schema = vol.Schema(
            {
                vol.Required(CONF_TITLE, default=cur.get(CONF_TITLE, DEFAULT_TITLE)): str,
                vol.Required(
                    CONF_ICON, default=cur.get(CONF_ICON, DEFAULT_ICON)
                ): selector.IconSelector(),
                vol.Required(
                    CONF_SHOW_IN_SIDEBAR, default=cur.get(CONF_SHOW_IN_SIDEBAR, True)
                ): bool,
                vol.Required(
                    CONF_REQUIRE_ADMIN, default=cur.get(CONF_REQUIRE_ADMIN, False)
                ): bool,
                vol.Optional(
                    CONF_FAVORITE_LABEL,
                    default=cur.get(CONF_FAVORITE_LABEL, DEFAULT_FAVORITE_LABEL),
                ): str,
                vol.Optional(
                    CONF_EXCLUDE_LABEL,
                    default=cur.get(CONF_EXCLUDE_LABEL, DEFAULT_EXCLUDE_LABEL),
                ): str,
                vol.Optional(
                    CONF_HIDE_AREAS, default=cur.get(CONF_HIDE_AREAS, [])
                ): selector.AreaSelector(selector.AreaSelectorConfig(multiple=True)),
                vol.Optional(
                    CONF_EXCLUDE_ENTITIES, default=cur.get(CONF_EXCLUDE_ENTITIES, [])
                ): selector.EntitySelector(selector.EntitySelectorConfig(multiple=True)),
                vol.Optional(
                    CONF_HIDE_VIEWS, default=cur.get(CONF_HIDE_VIEWS, [])
                ): selector.SelectSelector(
                    selector.SelectSelectorConfig(
                        options=VIEW_KEYS,
                        multiple=True,
                        translation_key="views",
                    )
                ),
                vol.Required(
                    CONF_MAX_COLUMNS, default=cur.get(CONF_MAX_COLUMNS, DEFAULT_MAX_COLUMNS)
                ): selector.NumberSelector(
                    selector.NumberSelectorConfig(
                        min=1, max=4, step=1, mode=selector.NumberSelectorMode.SLIDER
                    )
                ),
                vol.Required(
                    CONF_NAVBAR, default=cur.get(CONF_NAVBAR, "auto")
                ): selector.SelectSelector(
                    selector.SelectSelectorConfig(
                        options=NAVBAR_OPTIONS,
                        translation_key="navbar",
                        mode=selector.SelectSelectorMode.DROPDOWN,
                    )
                ),
            }
        )
        return self.async_show_form(step_id="init", data_schema=schema)
