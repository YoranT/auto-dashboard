"""Auto Dashboard: een dashboard dat zichzelf opbouwt uit je ruimtes en entiteiten."""

from __future__ import annotations

import logging
from pathlib import Path
from typing import Any

from homeassistant.components import frontend
from homeassistant.components.lovelace import dashboard as ll_dashboard
from homeassistant.config_entries import ConfigEntry, ConfigEntryState
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import ConfigEntryError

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
    DEFAULT_ICON,
    DEFAULT_TITLE,
    DOMAIN,
    JS_FILE,
    STRATEGY_TYPE,
    URL_BASE,
    VERSION,
)

_LOGGER = logging.getLogger(__name__)

try:  # HA 2024.11+
    from homeassistant.components.lovelace.const import LOVELACE_DATA
except ImportError:  # pragma: no cover - oudere versies
    LOVELACE_DATA = "lovelace"

try:
    from homeassistant.helpers.json import cached_json_fragment as _to_fragment
except ImportError:  # pragma: no cover
    from homeassistant.helpers.json import json_bytes, json_fragment

    def _to_fragment(data: Any):
        return json_fragment(json_bytes(data))


DATA_STATIC = f"{DOMAIN}_static_registered"
DATA_JS_URL = f"{DOMAIN}_js_url"


def _dashboards(hass: HomeAssistant) -> dict:
    """Geef het dashboards-register van Lovelace terug (oude en nieuwe vorm)."""
    data = hass.data[LOVELACE_DATA]
    if isinstance(data, dict):
        return data["dashboards"]
    return data.dashboards


class AutoDashboardConfig(ll_dashboard.LovelaceConfig):
    """Lovelace-config die altijd de auto-dashboard strategy teruggeeft."""

    def __init__(
        self, hass: HomeAssistant, url_path: str, panel_conf: dict, strategy: dict
    ) -> None:
        super().__init__(hass, url_path, panel_conf)
        self._config = {"strategy": strategy}

    @property
    def mode(self) -> str:
        return "yaml"

    async def async_get_info(self) -> dict[str, Any]:
        return {"mode": self.mode, "views": 0}

    async def async_load(self, force: bool) -> dict[str, Any]:
        return self._config

    async def async_json(self, force: bool):
        return _to_fragment(self._config)


async def _async_register_frontend(hass: HomeAssistant) -> None:
    """Serveer het JavaScript-bestand en laad het in elke browser."""
    if not hass.data.get(DATA_STATIC):
        folder = Path(__file__).parent / "frontend"
        try:
            from homeassistant.components.http import StaticPathConfig

            await hass.http.async_register_static_paths(
                [StaticPathConfig(URL_BASE, str(folder), False)]
            )
        except ImportError:  # pragma: no cover - HA < 2024.7
            hass.http.register_static_path(URL_BASE, str(folder), False)
        hass.data[DATA_STATIC] = True

    if not hass.data.get(DATA_JS_URL):
        url = f"{URL_BASE}/{JS_FILE}?v={VERSION}"
        frontend.add_extra_js_url(hass, url)
        hass.data[DATA_JS_URL] = url


def _strategy_from_entry(entry: ConfigEntry) -> dict[str, Any]:
    opts = {**entry.data, **entry.options}
    strategy: dict[str, Any] = {
        "type": STRATEGY_TYPE,
        "url_path": opts[CONF_URL_PATH],
        "title": opts.get(CONF_TITLE, DEFAULT_TITLE),
    }
    for key in (CONF_FAVORITE_LABEL, CONF_EXCLUDE_LABEL):
        raw = opts.get(key)
        if raw:
            strategy[key] = [s.strip() for s in str(raw).split(",") if s.strip()]
    for key in (CONF_HIDE_AREAS, CONF_HIDE_VIEWS, CONF_EXCLUDE_ENTITIES):
        if opts.get(key):
            strategy[key] = list(opts[key])
    if opts.get(CONF_MAX_COLUMNS):
        strategy[CONF_MAX_COLUMNS] = int(opts[CONF_MAX_COLUMNS])
    navbar = opts.get(CONF_NAVBAR, "auto")
    strategy[CONF_NAVBAR] = {"on": True, "off": False}.get(navbar, "auto")
    return strategy


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Zet het dashboard op."""
    await _async_register_frontend(hass)

    opts = {**entry.data, **entry.options}
    url_path: str = entry.data[CONF_URL_PATH]
    title = opts.get(CONF_TITLE, DEFAULT_TITLE)
    icon = opts.get(CONF_ICON, DEFAULT_ICON)
    require_admin = bool(opts.get(CONF_REQUIRE_ADMIN, False))
    show_in_sidebar = bool(opts.get(CONF_SHOW_IN_SIDEBAR, True))

    dashboards = _dashboards(hass)
    existing = dashboards.get(url_path)
    if existing is not None and not isinstance(existing, AutoDashboardConfig):
        raise ConfigEntryError(
            f"Er bestaat al een dashboard op /{url_path}. Kies een ander adres."
        )

    panel_conf = {
        "title": title,
        "icon": icon,
        "show_in_sidebar": show_in_sidebar,
        "require_admin": require_admin,
        "mode": "yaml",
    }
    dashboards[url_path] = AutoDashboardConfig(
        hass, url_path, panel_conf, _strategy_from_entry(entry)
    )

    kwargs: dict[str, Any] = {
        "frontend_url_path": url_path,
        "sidebar_title": title,
        "sidebar_icon": icon,
        "require_admin": require_admin,
        "config": {"mode": "yaml"},
        "update": frontend.async_panel_exists(hass, url_path)
        if hasattr(frontend, "async_panel_exists")
        else False,
    }
    try:
        frontend.async_register_built_in_panel(
            hass, "lovelace", show_in_sidebar=show_in_sidebar, **kwargs
        )
    except TypeError:  # oudere HA zonder show_in_sidebar
        if not show_in_sidebar:
            kwargs["sidebar_title"] = None
            kwargs["sidebar_icon"] = None
        frontend.async_register_built_in_panel(hass, "lovelace", **kwargs)

    # Open browsers laten weten dat de config veranderd is
    hass.bus.async_fire("lovelace_updated", {"url_path": url_path})

    entry.async_on_unload(entry.add_update_listener(_async_reload))
    return True


async def _async_reload(hass: HomeAssistant, entry: ConfigEntry) -> None:
    await hass.config_entries.async_reload(entry.entry_id)


async def async_unload_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Verwijder het dashboard weer."""
    url_path = entry.data[CONF_URL_PATH]
    dashboards = _dashboards(hass)
    if isinstance(dashboards.get(url_path), AutoDashboardConfig):
        dashboards.pop(url_path, None)
    if _accepts_warn():
        frontend.async_remove_panel(hass, url_path, warn_if_unknown=False)
    else:
        frontend.async_remove_panel(hass, url_path)

    # JS alleen loslaten als er geen andere Auto Dashboards meer actief zijn
    others = [
        e
        for e in hass.config_entries.async_entries(DOMAIN)
        if e.entry_id != entry.entry_id and e.state is ConfigEntryState.LOADED
    ]
    if not others and hass.data.get(DATA_JS_URL):
        try:
            frontend.remove_extra_js_url(hass, hass.data.pop(DATA_JS_URL))
        except (KeyError, AttributeError):
            pass
    return True


def _accepts_warn() -> bool:
    import inspect

    try:
        return "warn_if_unknown" in inspect.signature(frontend.async_remove_panel).parameters
    except (TypeError, ValueError):
        return False
