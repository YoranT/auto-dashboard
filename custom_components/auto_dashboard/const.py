"""Constanten voor Auto Dashboard."""

DOMAIN = "auto_dashboard"
VERSION = "1.0.0"

JS_FILE = "auto-dashboard-strategy.js"
URL_BASE = "/auto_dashboard_static"
STRATEGY_TYPE = "custom:auto-dashboard"

CONF_TITLE = "title"
CONF_ICON = "icon"
CONF_URL_PATH = "url_path"
CONF_REQUIRE_ADMIN = "require_admin"
CONF_SHOW_IN_SIDEBAR = "show_in_sidebar"

CONF_FAVORITE_LABEL = "favorite_label"
CONF_EXCLUDE_LABEL = "exclude_label"
CONF_HIDE_AREAS = "hide_areas"
CONF_HIDE_VIEWS = "hide_views"
CONF_EXCLUDE_ENTITIES = "exclude_entities"
CONF_MAX_COLUMNS = "max_columns"
CONF_NAVBAR = "navbar"

DEFAULT_TITLE = "Huis"
DEFAULT_ICON = "mdi:view-dashboard-variant"
DEFAULT_URL_PATH = "huis-auto"
DEFAULT_FAVORITE_LABEL = "favoriet"
DEFAULT_EXCLUDE_LABEL = "verbergen"
DEFAULT_MAX_COLUMNS = 3

VIEW_KEYS = ["home", "rooms", "media", "climate", "energy", "security", "other"]
NAVBAR_OPTIONS = ["auto", "on", "off"]
