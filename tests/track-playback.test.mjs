import test from "node:test";
import assert from "node:assert/strict";
import pluginFactory, {
  compressWaypoints,
  interpolatePosition,
  formatDuration,
  haversineMeters,
} from "../ha-map-card-track-playback.js";

class FakeElement {
  constructor(tag) {
    this.tagName = tag.toUpperCase();
    this.className = "";
    this.textContent = "";
    this.innerHTML = "";
    this.title = "";
    this.type = "";
    this.value = "";
    this.min = "";
    this.max = "";
    this.disabled = false;
    this.childNodes = [];
    this.listeners = {};
    this._classes = new Set();
    this.classList = {
      contains: (cls) => this._classes.has(cls) || this.className.split(/\s+/).includes(cls),
      add: (...cls) => {
        for (const c of cls) this._classes.add(c);
        this.className = Array.from(this._classes).join(" ");
      },
      remove: (...cls) => {
        for (const c of cls) this._classes.delete(c);
        this.className = Array.from(this._classes).join(" ");
      },
      toggle: (cls, force) => {
        const shouldHave = force !== undefined ? Boolean(force) : !this._classes.has(cls);
        if (shouldHave) this._classes.add(cls);
        else this._classes.delete(cls);
        this.className = Array.from(this._classes).join(" ");
        return shouldHave;
      },
    };
  }
  appendChild(child) {
    this.childNodes.push(child);
    return child;
  }
  addEventListener(evt, fn) {
    if (!this.listeners[evt]) this.listeners[evt] = [];
    this.listeners[evt].push(fn);
  }
  dispatch(evt, eventObj = {}) {
    for (const fn of this.listeners[evt] || []) {
      fn({ stopPropagation() {}, ...eventObj });
    }
  }
  findAll(predicate, out = []) {
    if (predicate(this)) out.push(this);
    for (const c of this.childNodes) {
      if (c && typeof c.findAll === "function") c.findAll(predicate, out);
    }
    return out;
  }
}

class FakePluginBase {
  constructor(map, name, options = {}) {
    this.map = map;
    this.name = name;
    this.options = options;
  }
}

function makeFakeLeaflet() {
  class FakeLayerGroup {
    constructor() {
      this.layers = [];
      this.handlers = {};
    }
    addTo(map) {
      map.addLayer(this);
      return this;
    }
    addLayer(layer) {
      this.layers.push(layer);
      for (const fn of this.handlers.layeradd || []) fn({ layer });
      return this;
    }
    clearLayers() {
      this.layers = [];
    }
    remove() {
      this.layers = [];
    }
    on(evt, fn) {
      if (!this.handlers[evt]) this.handlers[evt] = [];
      this.handlers[evt].push(fn);
    }
  }

  class FakeLayer {
    constructor(kind, data, options) {
      this.kind = kind;
      this.data = data;
      this.options = options || {};
      this.tooltip = null;
    }
    bindTooltip(text, opts) {
      this.tooltip = { text, opts };
      return this;
    }
    addTo(group) {
      group.addLayer(this);
      return this;
    }
  }

  const addedControls = [];
  const L = {
    layerGroup: () => new FakeLayerGroup(),
    polyline: (latLngs, opts) => new FakeLayer("polyline", latLngs, opts),
    marker: (latLng, opts) => new FakeLayer("marker", latLng, opts),
    circleMarker: (latLng, opts) => new FakeLayer("circleMarker", latLng, opts),
    divIcon: (opts) => ({ ...opts, _isDivIcon: true }),
    Control: {
      extend(proto) {
        return class FakeControl {
          constructor(opts) {
            this.options = opts;
          }
          addTo(map) {
            this.el = proto.onAdd.call(this, map);
            this.el.classList.add("leaflet-control");
            addedControls.push(this);
            return this;
          }
          remove() {
            proto.onRemove?.call(this);
          }
        };
      },
    },
    DomEvent: {
      disableClickPropagation() {},
      disableScrollPropagation() {},
    },
  };
  return { L, FakeLayerGroup, addedControls };
}

test("compressWaypoints collapses nearby stationary pings and preserves excursions", () => {
  const base = Date.parse("2026-12-26T08:00:00Z");
  const entries = [
    { latitude: 51.5919, longitude: -0.1638, timestamp: new Date(base) },
    { latitude: 51.59192, longitude: -0.16381, timestamp: new Date(base + 10 * 60_000) },
    { latitude: 51.59189, longitude: -0.16379, timestamp: new Date(base + 30 * 60_000) },
    // Excursion ~70m north to Bedford Rd
    { latitude: 51.59255, longitude: -0.16395, timestamp: new Date(base + 90 * 60_000) },
    // Return home
    { latitude: 51.59191, longitude: -0.1638, timestamp: new Date(base + 105 * 60_000) },
  ];

  const stops = compressWaypoints(entries, 15);
  assert.equal(stops.length, 3);
  assert.equal(stops[0].count, 3);
  assert.equal(stops[0].endMs - stops[0].startMs, 30 * 60_000);
  assert.equal(stops[1].count, 1);
  assert.equal(stops[2].index, 3);
  assert.ok(haversineMeters(stops[0].lat, stops[0].lng, stops[1].lat, stops[1].lng) > 60);
});

test("interpolatePosition handles dwell and mid-leg motion", () => {
  const base = Date.parse("2026-12-26T08:00:00Z");
  const stops = [
    { lat: 51.0, lng: 0.0, startMs: base, endMs: base + 1000 },
    { lat: 52.0, lng: 2.0, startMs: base + 3000, endMs: base + 4000 },
  ];

  assert.equal(interpolatePosition(stops, base - 1), null);
  assert.deepEqual(interpolatePosition(stops, base + 500), {
    lat: 51.0,
    lng: 0.0,
    dwelling: true,
    stopIndex: 0,
    legFraction: 0,
  });
  const mid = interpolatePosition(stops, base + 2000);
  assert.equal(mid.dwelling, false);
  assert.equal(mid.lat, 51.5);
  assert.equal(mid.lng, 1.0);
  assert.equal(formatDuration(95 * 60_000), "1h 35m");
});

test("TrackPlaybackPlugin draws directional arrows, dashed gaps, numbered stops, scrubs, and preserves leaflet-control", async () => {
  globalThis.document = {
    createElement: (tag) => new FakeElement(tag),
  };

  const { L, FakeLayerGroup, addedControls } = makeFakeLeaflet();
  const mapLayers = new Set();
  const mapHandlers = {};
  const nativeHistoryGroup = new FakeLayerGroup();
  mapLayers.add(nativeHistoryGroup);

  const base = Date.parse("2026-12-26T08:00:00Z");
  const entries = [
    { latitude: 51.5919, longitude: -0.1638, timestamp: new Date(base) },
    { latitude: 51.59191, longitude: -0.16381, timestamp: new Date(base + 10 * 60_000) },
    // 60-minute gap -> should be dashed!
    { latitude: 51.5926, longitude: -0.1640, timestamp: new Date(base + 70 * 60_000) },
    // 10-minute return -> should be solid!
    { latitude: 51.5919, longitude: -0.1638, timestamp: new Date(base + 80 * 60_000) },
  ];

  const entity = {
    id: "device_tracker.findmy_mr_kitty",
    tooltip: "Mr Kitty",
    config: { color: "#FF9800", gradualOpacity: 0.55 },
    historyManager: {
      historyLayerGroup: nativeHistoryGroup,
      history: {
        entries,
        timeZone: "UTC",
        colorGradient: {
          getColorForTimestamp: (_ts, minMs, maxMs) => (maxMs > minMs ? "#38bdf8" : "#ef4444"),
        },
      },
    },
  };

  const zoneHome = {
    id: "zone.home",
    tooltip: "Home",
    config: { color: "#4CAF50", historyShowLines: false, historyShowDots: false },
    historyManager: {
      historyLayerGroup: new FakeLayerGroup(),
      history: { entries },
    },
  };

  const card = {
    entitiesRenderService: { entities: [zoneHome, entity] },
    _isDarkMode: () => true,
  };

  const mapContainer = new FakeElement("div");
  mapContainer.getRootNode = () => ({ host: card });

  const map = {
    getContainer: () => mapContainer,
    addLayer: (lg) => mapLayers.add(lg),
    removeLayer: (lg) => mapLayers.delete(lg),
    hasLayer: (lg) => mapLayers.has(lg),
    on: (evt, fn) => {
      if (!mapHandlers[evt]) mapHandlers[evt] = [];
      mapHandlers[evt].push(fn);
    },
    off: (evt, fn) => {
      if (mapHandlers[evt]) {
        mapHandlers[evt] = mapHandlers[evt].filter((f) => f !== fn);
      }
    },
    latLngToLayerPoint: ([lat, lng]) => ({ x: lng * 100000, y: -lat * 100000 }),
    layerPointToLatLng: ({ x, y }) => [-y / 100000, x / 100000],
  };

  const PluginClass = pluginFactory(L, FakePluginBase, console);
  const plugin = new PluginClass(map, "track-playback", {
    dwell_radius_m: 15,
    gap_threshold_minutes: 45,
    label_mode: "numbers",
  });
  plugin.hass = { config: { time_zone: "UTC" } };

  await plugin.init();
  await plugin.renderMap();
  await plugin.update();

  // leaflet-control must be preserved
  const root = addedControls[0].el;
  assert.equal(root.classList.contains("leaflet-control"), true);
  assert.equal(root.classList.contains("hmtp-dark"), true);

  // Native history layer was hidden
  assert.equal(mapLayers.has(nativeHistoryGroup), false);

  // Overlay has 2 polylines (1 dashed gap, 1 solid), 2 arrowheads, 3 numbered stops
  const layers = plugin._overlayGroup.layers;
  const polylines = layers.filter((l) => l.kind === "polyline");
  assert.equal(polylines.length, 2);
  assert.equal(polylines[0].options.dashArray, "6 6");
  assert.equal(polylines[1].options.dashArray, null);

  const arrowMarkers = layers.filter(
    (l) => l.kind === "marker" && l.options.icon?.html?.includes("hmtp-arrow-wrap")
  );
  assert.equal(arrowMarkers.length, 2);

  const stopBadges = layers.filter(
    (l) => l.kind === "marker" && l.options.icon?.html?.includes("hmtp-stop-badge")
  );
  assert.equal(stopBadges.length, 3);
  assert.ok(stopBadges[0].options.icon.html.includes("hmtp-stop-start"));

  // Cycle label mode to HH:MM
  const labelBtn = root.findAll((el) => el.tagName === "BUTTON" && el.textContent === "123")[0];
  labelBtn.dispatch("click");
  const timePills = plugin._overlayGroup.layers.filter(
    (l) => l.kind === "marker" && l.options.icon?.html?.includes("hmtp-time-pill")
  );
  assert.equal(timePills.length, 3);

  // Scrub to halfway -> renders playback cursor & reveals Live button
  const slider = root.findAll((el) => el.className.includes("hmtp-slider"))[0];
  slider.value = "500";
  slider.dispatch("input");
  assert.equal(plugin._cursorGroup.layers.length, 1);
  const liveBtn = root.findAll((el) => el.tagName === "BUTTON" && el.textContent === "Live")[0];
  assert.equal(liveBtn.classList.contains("hmtp-hidden"), false);

  // Clicking Live returns to full track and removes cursor
  liveBtn.dispatch("click");
  assert.equal(plugin._cursorGroup.layers.length, 0);
  assert.equal(liveBtn.classList.contains("hmtp-hidden"), true);

  // Destroy restores native history layer
  plugin.destroy();
  assert.equal(mapLayers.has(nativeHistoryGroup), true);
});
