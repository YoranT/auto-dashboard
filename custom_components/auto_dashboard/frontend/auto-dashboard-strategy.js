/*
 * Auto Dashboard – een Home Assistant dashboard-strategy die zichzelf opbouwt
 * uit verdiepingen, ruimtes en entiteiten. Verborgen, uitgeschakelde en
 * configuratie/diagnose-entiteiten worden nooit getoond.
 *
 * Gebruik in een dashboard (wordt door de integratie automatisch gedaan):
 *   strategy:
 *     type: custom:auto-dashboard
 */

const AD_VERSION = "1.0.0";

/* ------------------------------------------------------------------ */
/* Vertalingen                                                         */
/* ------------------------------------------------------------------ */
const STRINGS = {
  nl: {
    home: "Home", rooms: "Ruimtes", media: "Media", climate: "Klimaat",
    energy: "Energie", security: "Beveiliging", other: "Overig",
    good_morning: "Goedemorgen", good_afternoon: "Goedemiddag",
    good_evening: "Goedenavond", hello: "Hallo",
    favorites: "Favorieten", scenes: "Scènes", now_on: "Nu aan",
    alerts: "Let op", weather: "Weer", no_floor: "Overige ruimtes",
    lights: "Verlichting", climate_s: "Klimaat", covers: "Gordijnen & rolluiken",
    media_s: "Media", switches: "Schakelaars", security_s: "Beveiliging",
    cameras: "Camera's", sensors: "Sensoren", binary: "Meldingen",
    misc: "Overig", locks: "Sloten", alarm: "Alarm", doors: "Deuren & ramen",
    usage: "Verbruik", solar: "Zonne-energie", gas: "Gas", water: "Water",
    devices: "Apparaten", flow: "Energiestroom", no_area: "Zonder ruimte",
    vacuum: "Robots", empty: "Er zijn nog geen ruimtes of entiteiten gevonden.",
  },
  en: {
    home: "Home", rooms: "Rooms", media: "Media", climate: "Climate",
    energy: "Energy", security: "Security", other: "Other",
    good_morning: "Good morning", good_afternoon: "Good afternoon",
    good_evening: "Good evening", hello: "Hello",
    favorites: "Favorites", scenes: "Scenes", now_on: "Currently on",
    alerts: "Attention", weather: "Weather", no_floor: "Other areas",
    lights: "Lights", climate_s: "Climate", covers: "Covers",
    media_s: "Media", switches: "Switches", security_s: "Security",
    cameras: "Cameras", sensors: "Sensors", binary: "Binary sensors",
    misc: "Other", locks: "Locks", alarm: "Alarm", doors: "Doors & windows",
    usage: "Usage", solar: "Solar", gas: "Gas", water: "Water",
    devices: "Devices", flow: "Energy flow", no_area: "Without area",
    vacuum: "Robots", empty: "No areas or entities found yet.",
  },
};

/* Domeinen die nooit als kaart verschijnen */
const SKIP_DOMAINS = new Set([
  "update", "person", "zone", "sun", "device_tracker", "tts", "stt",
  "conversation", "wake_word", "ai_task", "assist_satellite", "automation",
  "persistent_notification", "group", "image", "notify", "tag", "todo",
  "calendar", "event", "date", "time", "datetime", "text", "weather",
]);

/* Domeinen die bediend kunnen worden (voor "Overig" en "Nu aan") */
const CONTROL_DOMAINS = new Set([
  "light", "switch", "fan", "cover", "climate", "media_player", "lock",
  "vacuum", "lawn_mower", "input_boolean", "scene", "script", "valve",
  "humidifier", "water_heater", "siren", "alarm_control_panel",
]);

const ALERT_CLASSES = [
  "door", "window", "garage_door", "opening", "moisture", "smoke", "gas",
  "carbon_monoxide", "safety", "problem", "tamper",
];

/* ------------------------------------------------------------------ */
/* Hulpfuncties                                                        */
/* ------------------------------------------------------------------ */
const domainOf = (id) => id.split(".")[0];

function versionAtLeast(hass, major, minor) {
  const [a, b] = String(hass.config?.version || "0.0")
    .split(".")
    .map((n) => parseInt(n, 10) || 0);
  return a > major || (a === major && b >= minor);
}

async function tryWS(hass, msg) {
  try {
    return await hass.callWS(msg);
  } catch (_e) {
    return null;
  }
}

function dashboardPath(config) {
  if (config.url_path) return config.url_path;
  const seg = (window.location.pathname || "/").split("/").filter(Boolean);
  return seg[0] || "lovelace";
}

/* ------------------------------------------------------------------ */
/* Context: alle registers één keer ophalen en filteren                */
/* ------------------------------------------------------------------ */
async function buildContext(config, hass) {
  const lang = String(hass.locale?.language || hass.language || "en")
    .toLowerCase()
    .startsWith("nl")
    ? "nl"
    : "en";
  const t = (k) => STRINGS[lang][k] ?? STRINGS.en[k] ?? k;

  // Volgorde uit de registers (respecteert handmatige sortering in HA)
  const [areaList, floorList, labelList] = await Promise.all([
    tryWS(hass, { type: "config/area_registry/list" }),
    tryWS(hass, { type: "config/floor_registry/list" }),
    tryWS(hass, { type: "config/label_registry/list" }),
  ]);

  const areas = areaList || Object.values(hass.areas || {});
  let floors = floorList || Object.values(hass.floors || {});
  floors = [...floors].sort((x, y) => {
    const lx = x.level ?? 0;
    const ly = y.level ?? 0;
    return lx - ly;
  });

  // Labels: zowel id als naam accepteren
  const labelIds = (wanted) => {
    if (!wanted) return new Set();
    const w = [].concat(wanted).map((s) => String(s).toLowerCase());
    const ids = new Set(w);
    for (const l of labelList || Object.values(hass.labels || {})) {
      if (w.includes(String(l.name).toLowerCase())) ids.add(l.label_id);
    }
    return ids;
  };
  const favLabels = labelIds(config.favorite_label ?? ["favoriet", "favorite"]);
  const hideLabels = labelIds(config.exclude_label ?? ["verbergen", "hide"]);
  const hiddenAreas = new Set(config.hide_areas || []);
  const excluded = new Set(config.exclude_entities || []);

  const entReg = hass.entities || {};
  const devReg = hass.devices || {};

  const isVisible = (id) => {
    const st = hass.states[id];
    if (!st) return false; // uitgeschakeld of niet beschikbaar in states
    if (excluded.has(id)) return false;
    if (SKIP_DOMAINS.has(domainOf(id))) return false;
    if (st.attributes?.hidden) return false; // oude 'hidden' attribuut
    const reg = entReg[id];
    if (reg) {
      if (reg.hidden) return false; // verborgen door gebruiker/integratie
      if (reg.entity_category) return false; // config / diagnostic
      if ((reg.labels || []).some((l) => hideLabels.has(l))) return false;
      const dev = reg.device_id ? devReg[reg.device_id] : undefined;
      if (dev && (dev.labels || []).some((l) => hideLabels.has(l))) return false;
    }
    return true;
  };

  const areaOf = (id) => {
    const reg = entReg[id];
    if (!reg) return null;
    if (reg.area_id) return reg.area_id;
    const dev = reg.device_id ? devReg[reg.device_id] : undefined;
    return dev?.area_id || null;
  };

  const visible = Object.keys(hass.states).filter(isVisible).sort();
  const byArea = new Map();
  const noArea = [];
  for (const id of visible) {
    const a = areaOf(id);
    if (a && hiddenAreas.has(a)) continue;
    if (a) {
      if (!byArea.has(a)) byArea.set(a, []);
      byArea.get(a).push(id);
    } else {
      noArea.push(id);
    }
  }

  const shownAreas = areas.filter((a) => !hiddenAreas.has(a.area_id));
  const areaById = Object.fromEntries(shownAreas.map((a) => [a.area_id, a]));

  // Verdiepingen met hun ruimtes; ruimtes zonder verdieping apart
  const floorGroups = floors
    .map((f) => ({
      floor: f,
      areas: shownAreas.filter((a) => a.floor_id === f.floor_id),
    }))
    .filter((g) => g.areas.length);
  const looseAreas = shownAreas.filter(
    (a) => !a.floor_id || !floors.some((f) => f.floor_id === a.floor_id)
  );
  if (looseAreas.length) {
    floorGroups.push({
      floor: { floor_id: "_none", name: floorGroups.length ? t("no_floor") : t("rooms"), icon: "mdi:home" },
      areas: looseAreas,
    });
  }

  const isFavorite = (id) =>
    (entReg[id]?.labels || []).some((l) => favLabels.has(l));

  return {
    config, hass, lang, t, visible, byArea, noArea, areaById, floorGroups,
    isFavorite, areaOf,
    dash: dashboardPath(config),
    v: (maj, min) => versionAtLeast(hass, maj, min),
  };
}

/* ------------------------------------------------------------------ */
/* Kaart-bouwers                                                       */
/* ------------------------------------------------------------------ */
function shortName(ctx, id, areaName) {
  const fn = ctx.hass.states[id]?.attributes?.friendly_name;
  if (!fn || !areaName) return undefined;
  const lower = fn.toLowerCase();
  const an = areaName.toLowerCase();
  if (lower.startsWith(an + " ") && fn.length > areaName.length + 1) {
    const rest = fn.slice(areaName.length + 1).trim();
    return rest.charAt(0).toUpperCase() + rest.slice(1);
  }
  return undefined;
}

function tileFor(ctx, id, areaName) {
  const { hass } = ctx;
  const st = hass.states[id];
  const attr = st.attributes || {};
  const d = domainOf(id);
  const card = { type: "tile", entity: id };
  const name = shortName(ctx, id, areaName);
  if (name) card.name = name;
  const features = [];

  switch (d) {
    case "light": {
      const modes = attr.supported_color_modes || [];
      if (modes.some((m) => !["onoff", "unknown"].includes(m))) {
        features.push({ type: "light-brightness" });
      }
      card.tap_action = { action: "toggle" };
      card.icon_tap_action = { action: "more-info" };
      break;
    }
    case "switch":
    case "input_boolean":
    case "siren":
      card.tap_action = { action: "toggle" };
      break;
    case "scene":
      card.tap_action = {
        action: "perform-action",
        perform_action: "scene.turn_on",
        target: { entity_id: id },
      };
      break;
    case "script":
      card.tap_action = { action: "toggle" };
      break;
    case "cover":
      features.push({ type: "cover-open-close" });
      break;
    case "fan":
      if (attr.percentage !== undefined) features.push({ type: "fan-speed" });
      card.tap_action = { action: "toggle" };
      break;
    case "climate":
      if (attr.temperature !== undefined || attr.target_temp_low !== undefined) {
        features.push({ type: "target-temperature" });
      }
      if (Array.isArray(attr.hvac_modes) && attr.hvac_modes.length > 1) {
        features.push({ type: "climate-hvac-modes", hvac_modes: attr.hvac_modes });
      }
      break;
    case "water_heater":
      features.push({ type: "target-temperature" });
      break;
    case "humidifier":
      features.push({ type: "target-humidity" });
      break;
    case "lock":
      features.push({ type: "lock-commands" });
      break;
    case "alarm_control_panel":
      features.push({
        type: "alarm-modes",
        modes: ["armed_home", "armed_away", "armed_night", "disarmed"],
      });
      break;
    case "vacuum":
      features.push({ type: "vacuum-commands", commands: ["start_pause", "stop", "return_home"] });
      break;
    case "media_player":
      if (ctx.v(2025, 7) && attr.volume_level !== undefined) {
        features.push({ type: "media-player-volume-slider" });
      }
      break;
    case "sensor": {
      const dc = attr.device_class;
      if (ctx.v(2025, 7) && attr.state_class === "measurement" &&
          ["temperature", "humidity", "carbon_dioxide", "pm25", "illuminance"].includes(dc)) {
        features.push({ type: "trend-graph", hours_to_show: 24 });
      }
      break;
    }
    default:
      break;
  }
  if (features.length) {
    card.features = features;
    card.features_position = "bottom";
  }
  return card;
}

function cameraCard(id) {
  return {
    type: "picture-entity",
    entity: id,
    camera_view: "auto",
    show_state: false,
    show_name: true,
    fit_mode: "cover",
    grid_options: { columns: 12 },
  };
}

function heading(text, icon, style = "title") {
  const h = { type: "heading", heading: text, heading_style: style };
  if (icon) h.icon = icon;
  return h;
}

function section(cards) {
  return { type: "grid", cards };
}

function footer(ctx) {
  // Alleen als navbar-card (HACS) aanwezig is – anders gewone tabbladen
  const want = ctx.config.navbar ?? "auto";
  if (want === false || want === "false") return undefined;
  if (want === "auto" && !customElements.get("navbar-card")) return undefined;
  const routes = ctx.topViews.map((v) => ({
    icon: v.icon,
    label: v.title,
    url: `/${ctx.dash}/${v.path}`,
  }));
  return {
    card: {
      type: "custom:navbar-card",
      routes,
      desktop: { position: "left" },
      mobile: { mode: "floating" },
    },
  };
}

function sectionsView(ctx, base, sections) {
  const view = {
    type: "sections",
    max_columns: ctx.config.max_columns || 3,
    ...base,
    sections,
  };
  if (!base.subview) {
    const f = footer(ctx);
    if (f) view.footer = f;
  }
  if (ctx.v(2024, 12) && !view.header && base.title) {
    view.header = {
      layout: "start",
      card: { type: "markdown", text_only: true, content: `# ${base.title}` },
    };
  }
  return view;
}

/* ------------------------------------------------------------------ */
/* Ruimte-weergave (gedeeld door subview en view-strategy)             */
/* ------------------------------------------------------------------ */
function areaSections(ctx, area) {
  const { t, hass } = ctx;
  const ids = ctx.byArea.get(area.area_id) || [];
  const groups = {
    lights: [], scenes: [], climate: [], covers: [], media: [], switches: [],
    security: [], cameras: [], vacuum: [], binary: [], sensors: [], misc: [],
  };

  for (const id of ids) {
    const d = domainOf(id);
    const dc = hass.states[id].attributes?.device_class;
    if (d === "light") groups.lights.push(id);
    else if (d === "scene" || d === "script") groups.scenes.push(id);
    else if (["climate", "water_heater", "humidifier"].includes(d)) groups.climate.push(id);
    else if (d === "sensor" && ["temperature", "humidity"].includes(dc)) groups.climate.push(id);
    else if (d === "cover" || d === "valve") groups.covers.push(id);
    else if (d === "media_player" || d === "remote") groups.media.push(id);
    else if (["switch", "input_boolean", "fan", "siren"].includes(d)) groups.switches.push(id);
    else if (["lock", "alarm_control_panel"].includes(d)) groups.security.push(id);
    else if (d === "camera") groups.cameras.push(id);
    else if (d === "vacuum" || d === "lawn_mower") groups.vacuum.push(id);
    else if (d === "binary_sensor") groups.binary.push(id);
    else if (d === "sensor") groups.sensors.push(id);
    else groups.misc.push(id);
  }

  // Lampgroepen eerst
  groups.lights.sort((a, b) => {
    const ga = hass.states[a].attributes?.entity_id ? 0 : 1;
    const gb = hass.states[b].attributes?.entity_id ? 0 : 1;
    return ga - gb;
  });

  const plan = [
    ["lights", "mdi:lightbulb-group"],
    ["scenes", "mdi:palette"],
    ["climate", "mdi:thermometer"],
    ["covers", "mdi:curtains"],
    ["media", "mdi:speaker"],
    ["switches", "mdi:toggle-switch"],
    ["security", "mdi:shield-home"],
    ["cameras", "mdi:cctv"],
    ["vacuum", "mdi:robot-vacuum"],
    ["binary", "mdi:bell-ring"],
    ["sensors", "mdi:gauge"],
    ["misc", "mdi:dots-horizontal"],
  ];
  const labelKey = { climate: "climate_s", media: "media_s", security: "security_s" };

  const sections = [];
  for (const [key, icon] of plan) {
    const list = groups[key];
    if (!list.length) continue;
    const cards = [heading(t(labelKey[key] || key), icon)];
    for (const id of list) {
      cards.push(key === "cameras" ? cameraCard(id) : tileFor(ctx, id, area.name));
    }
    sections.push(section(cards));
  }
  return sections;
}

/* ------------------------------------------------------------------ */
/* Views                                                               */
/* ------------------------------------------------------------------ */
function homeView(ctx) {
  const { t, hass, visible } = ctx;
  const sections = [];

  const weather = Object.keys(hass.states).find(
    (id) => domainOf(id) === "weather" && !hass.entities?.[id]?.hidden
  );
  if (weather) {
    sections.push(section([
      heading(t("weather"), "mdi:weather-partly-cloudy"),
      { type: "weather-forecast", entity: weather, forecast_type: "daily", show_forecast: true },
    ]));
  }

  const favs = visible.filter(ctx.isFavorite);
  if (favs.length) {
    sections.push(section([
      heading(t("favorites"), "mdi:cards-heart"),
      ...favs.map((id) => (domainOf(id) === "camera" ? cameraCard(id) : tileFor(ctx, id))),
    ]));
  } else {
    const scenes = visible.filter((id) => domainOf(id) === "scene").slice(0, 12);
    if (scenes.length) {
      sections.push(section([heading(t("scenes"), "mdi:palette"),
        ...scenes.map((id) => tileFor(ctx, id))]));
    }
  }

  const onEntities = visible.filter((id) =>
    ["light", "fan", "media_player", "switch", "input_boolean"].includes(domainOf(id)) &&
    (domainOf(id) === "light" || domainOf(id) === "media_player" || ctx.areaOf(id))
  );
  if (onEntities.length) {
    sections.push(section([{
      type: "entity-filter",
      entities: onEntities,
      conditions: [{ condition: "state", state: ["on", "playing"] }],
      show_empty: false,
      card: { type: "entities", title: t("now_on"), state_color: true },
    }]));
  }

  const alerts = visible.filter((id) =>
    domainOf(id) === "binary_sensor" &&
    ALERT_CLASSES.includes(hass.states[id].attributes?.device_class)
  );
  if (alerts.length) {
    sections.push(section([{
      type: "entity-filter",
      entities: alerts,
      conditions: [{ condition: "state", state: "on" }],
      show_empty: false,
      card: { type: "entities", title: t("alerts"), state_color: true },
    }]));
  }

  if (!sections.length) {
    sections.push(section([{ type: "markdown", content: t("empty") }]));
  }

  const badges = Object.keys(hass.states)
    .filter((id) => domainOf(id) === "person" && !hass.entities?.[id]?.hidden)
    .map((id) => ({ type: "entity", entity: id, show_entity_picture: true, show_name: false }));

  const greet = [
    "{% set h = now().hour %}",
    `{% if h >= 18 %}# ${t("good_evening")}, {{ user }}!`,
    `{% elif h >= 12 %}# ${t("good_afternoon")}, {{ user }}!`,
    `{% elif h >= 5 %}# ${t("good_morning")}, {{ user }}!`,
    `{% else %}# ${t("hello")}, {{ user }}!{% endif %}`,
  ].join("\n");

  const view = sectionsView(ctx, {
    title: t("home"), path: "home", icon: "mdi:home",
    badges,
    header: { layout: "start", badges_position: "top",
      card: { type: "markdown", text_only: true, content: greet } },
  }, sections);
  return view;
}

function roomsView(ctx) {
  const { t } = ctx;
  const compact = ctx.v(2025, 5);
  const sections = ctx.floorGroups.map(({ floor, areas }) => section([
    heading(floor.name, floor.icon || "mdi:home-floor-" + Math.max(0, Math.min(3, floor.level ?? 0))),
    ...areas.map((a) => {
      const card = {
        type: "area",
        area: a.area_id,
        navigation_path: `/${ctx.dash}/ruimte-${a.area_id}`,
        grid_options: { columns: 6 },
      };
      if (compact) {
        card.display_type = "compact";
        card.alert_classes = ["moisture", "motion", "door", "window", "occupancy"];
        card.sensor_classes = ["temperature", "humidity"];
        if (ctx.v(2025, 8)) {
          card.features = [{ type: "area-controls" }];
          card.features_position = "inline";
        }
      }
      return card;
    }),
  ]));
  return sectionsView(ctx, { title: t("rooms"), path: "ruimtes", icon: "mdi:floor-plan" }, sections);
}

function areaSubviews(ctx) {
  const views = [];
  for (const { areas } of ctx.floorGroups) {
    for (const a of areas) {
      views.push({
        title: a.name,
        path: `ruimte-${a.area_id}`,
        icon: a.icon || "mdi:texture-box",
        subview: true,
        back_path: `/${ctx.dash}/ruimtes`,
        // Lazy: pas opgebouwd als de ruimte geopend wordt
        strategy: { ...ctx.config, type: "custom:auto-dashboard-area", area_id: a.area_id },
      });
    }
  }
  return views;
}

function mediaView(ctx) {
  const players = ctx.visible.filter((id) => domainOf(id) === "media_player");
  if (!players.length) return null;
  const sections = [];
  const seen = new Set();
  for (const { areas } of ctx.floorGroups) {
    for (const a of areas) {
      const list = (ctx.byArea.get(a.area_id) || []).filter((id) => domainOf(id) === "media_player");
      if (!list.length) continue;
      list.forEach((id) => seen.add(id));
      sections.push(section([heading(a.name, a.icon || "mdi:speaker", "subtitle"),
        ...list.map((id) => ({ type: "media-control", entity: id, grid_options: { columns: 12 } }))]));
    }
  }
  const rest = players.filter((id) => !seen.has(id));
  if (rest.length) {
    sections.push(section([heading(ctx.t("no_area"), "mdi:speaker", "subtitle"),
      ...rest.map((id) => ({ type: "media-control", entity: id, grid_options: { columns: 12 } }))]));
  }
  return sectionsView(ctx, { title: ctx.t("media"), path: "media", icon: "mdi:television-speaker" }, sections);
}

function climateView(ctx) {
  const { hass, t } = ctx;
  const isClimate = (id) => {
    const d = domainOf(id);
    if (["climate", "water_heater", "humidifier"].includes(d)) return true;
    return d === "sensor" && ["temperature", "humidity"].includes(hass.states[id].attributes?.device_class);
  };
  const sections = [];
  for (const { floor, areas } of ctx.floorGroups) {
    const cards = [];
    for (const a of areas) {
      const list = (ctx.byArea.get(a.area_id) || []).filter(isClimate);
      if (!list.length) continue;
      // thermostaten eerst
      list.sort((x, y) => (domainOf(x) === "sensor") - (domainOf(y) === "sensor"));
      cards.push(heading(a.name, a.icon || "mdi:texture-box", "subtitle"));
      cards.push(...list.map((id) => tileFor(ctx, id, a.name)));
    }
    if (cards.length) sections.push(section([heading(floor.name, floor.icon || "mdi:home-floor-0"), ...cards]));
  }
  const weather = Object.keys(hass.states).find((id) => domainOf(id) === "weather" && !hass.entities?.[id]?.hidden);
  if (weather) {
    sections.push(section([heading(t("weather"), "mdi:weather-cloudy"),
      { type: "weather-forecast", entity: weather, forecast_type: "daily" }]));
  }
  if (!sections.length) return null;
  return sectionsView(ctx, { title: t("climate"), path: "klimaat", icon: "mdi:thermometer" }, sections);
}

async function energyView(ctx) {
  const prefs = await tryWS(ctx.hass, { type: "energy/get_prefs" });
  if (!prefs) return null;
  const sources = prefs.energy_sources || [];
  const devices = prefs.device_consumption || [];
  if (!sources.length && !devices.length) return null;
  const has = (type) => sources.some((s) => s.type === type);
  const { t } = ctx;

  const sections = [section([{ type: "energy-date-selection", grid_options: { columns: 12 } }])];
  if (has("grid") || has("solar") || has("battery")) {
    sections.push(section([heading(t("flow"), "mdi:transmission-tower"),
      { type: "energy-distribution", link_dashboard: true, grid_options: { columns: 12 } }]));
    sections.push(section([heading(t("usage"), "mdi:home-lightning-bolt"),
      { type: "energy-usage-graph", grid_options: { columns: 12 } }]));
  }
  if (has("solar")) {
    sections.push(section([heading(t("solar"), "mdi:solar-power"),
      { type: "energy-solar-graph", grid_options: { columns: 12 } }]));
  }
  if (has("gas")) {
    sections.push(section([heading(t("gas"), "mdi:meter-gas"),
      { type: "energy-gas-graph", grid_options: { columns: 12 } }]));
  }
  if (has("water")) {
    sections.push(section([heading(t("water"), "mdi:water"),
      { type: "energy-water-graph", grid_options: { columns: 12 } }]));
  }
  if (devices.length) {
    const cards = [heading(t("devices"), "mdi:devices"),
      { type: "energy-devices-graph", grid_options: { columns: 12 } }];
    if (ctx.v(2025, 3)) cards.push({ type: "energy-sankey", grid_options: { columns: 12 } });
    sections.push(section(cards));
  }
  sections.push(section([{ type: "energy-sources-table", grid_options: { columns: 12 } }]));
  return sectionsView(ctx, { title: t("energy"), path: "energie", icon: "mdi:lightning-bolt" }, sections);
}

function securityView(ctx) {
  const { hass, t, visible } = ctx;
  const alarms = visible.filter((id) => domainOf(id) === "alarm_control_panel");
  const locks = visible.filter((id) => domainOf(id) === "lock");
  const cams = visible.filter((id) => domainOf(id) === "camera");
  const doors = visible.filter((id) => domainOf(id) === "binary_sensor" &&
    ["door", "window", "garage_door", "opening", "lock"].includes(hass.states[id].attributes?.device_class));
  const sections = [];
  if (alarms.length) sections.push(section([heading(t("alarm"), "mdi:shield-home"), ...alarms.map((id) => tileFor(ctx, id))]));
  if (locks.length) sections.push(section([heading(t("locks"), "mdi:lock"), ...locks.map((id) => tileFor(ctx, id))]));
  if (doors.length) sections.push(section([heading(t("doors"), "mdi:door"), ...doors.map((id) => tileFor(ctx, id))]));
  if (cams.length) sections.push(section([heading(t("cameras"), "mdi:cctv"), ...cams.map(cameraCard)]));
  if (!sections.length) return null;
  return sectionsView(ctx, { title: t("security"), path: "beveiliging", icon: "mdi:shield-home" }, sections);
}

function otherView(ctx) {
  const list = ctx.noArea.filter((id) => CONTROL_DOMAINS.has(domainOf(id)));
  if (!list.length) return null;
  const byDomain = {};
  for (const id of list) (byDomain[domainOf(id)] ||= []).push(id);
  const sections = Object.entries(byDomain).map(([d, ids]) => {
    const name = ctx.hass.localize?.(`component.${d}.title`) || d;
    return section([heading(name, null, "subtitle"), ...ids.map((id) => tileFor(ctx, id))]);
  });
  return sectionsView(ctx, { title: ctx.t("other"), path: "overig", icon: "mdi:dots-grid" }, sections);
}

/* ------------------------------------------------------------------ */
/* Strategies                                                          */
/* ------------------------------------------------------------------ */
class AutoDashboardStrategy {
  static async generate(config, hass) {
    const ctx = await buildContext(config || {}, hass);
    const hide = new Set(config?.hide_views || []);

    // Eerst bepalen welke hoofd-views er zijn (nodig voor navbar)
    const candidates = [
      ["home", () => homeView(ctx)],
      ["rooms", () => (ctx.floorGroups.length ? roomsView(ctx) : null)],
      ["media", () => mediaView(ctx)],
      ["climate", () => climateView(ctx)],
      ["energy", () => energyView(ctx)],
      ["security", () => securityView(ctx)],
      ["other", () => otherView(ctx)],
    ].filter(([key]) => !hide.has(key));

    // Navbar heeft de lijst nodig vóór de views gebouwd worden: twee rondes
    ctx.topViews = [];
    const built = [];
    for (const [, fn] of candidates) {
      const v = await fn();
      if (v) built.push(v);
    }
    ctx.topViews = built.map((v) => ({ title: v.title, path: v.path, icon: v.icon }));
    const f = footer(ctx);
    if (f) for (const v of built) v.footer = f;

    const views = [...built];
    if (!hide.has("rooms")) views.push(...areaSubviews(ctx));
    return { title: config?.title, views };
  }
}

class AutoDashboardAreaStrategy {
  static async generate(config, hass) {
    const ctx = await buildContext(config || {}, hass);
    ctx.topViews = [];
    const area = ctx.areaById[config.area_id];
    if (!area) {
      return { type: "sections", sections: [section([{ type: "markdown", content: ctx.t("empty") }])] };
    }
    const sections = areaSections(ctx, area);
    if (!sections.length) sections.push(section([{ type: "markdown", content: ctx.t("empty") }]));
    return {
      type: "sections",
      max_columns: config.max_columns || 3,
      sections,
    };
  }
}

if (!customElements.get("ll-strategy-dashboard-auto-dashboard")) {
  customElements.define("ll-strategy-dashboard-auto-dashboard", class extends HTMLElement {
    static generate(config, hass) { return AutoDashboardStrategy.generate(config, hass); }
  });
}
if (!customElements.get("ll-strategy-view-auto-dashboard-area")) {
  customElements.define("ll-strategy-view-auto-dashboard-area", class extends HTMLElement {
    static generate(config, hass) { return AutoDashboardAreaStrategy.generate(config, hass); }
  });
}

console.info(
  `%c AUTO-DASHBOARD %c ${AD_VERSION} `,
  "color:#fff;background:#03a9f4;font-weight:700",
  "color:#03a9f4;background:#fff"
);
