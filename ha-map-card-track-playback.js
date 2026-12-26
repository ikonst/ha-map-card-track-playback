/**
 * Track Direction & Timeline Playback plugin for nathan-gs/ha-map-card.
 *
 * Enhances entity history trails with:
 * - Dwell-compressed waypoints (collapsing nearby stationary GPS jitter into stops)
 * - Directional mid-segment arrowheads & subtle right-hand curve separation for return legs
 * - Dashed lines for long time gaps (e.g. Find My reporting gaps)
 * - Numbered / timestamped stop badges with distinct Start indicator
 * - Interactive bottom timeline scrubber & Play/Pause animation with sliding window mode
 */

const PLAY_SVG =
  '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true">' +
  '<path d="M8,5.14V19.14L19,12.14L8,5.14Z"/>' +
  "</svg>";

const PAUSE_SVG =
  '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true">' +
  '<path d="M14,19H18V5H14M6,19H10V5H6V19Z"/>' +
  "</svg>";

const SCOPED_CSS = `
.hmtp-root {
  pointer-events: auto;
  font-family: var(--paper-font-body1_-_font-family, Roboto, system-ui, -apple-system, sans-serif);
  font-size: 12px;
  line-height: 1.3;
  color: var(--primary-text-color, #212121);
  user-select: none;
  -webkit-user-select: none;
}
.hmtp-root.hmtp-dark {
  color: var(--primary-text-color, #e1e1e1);
}
.hmtp-bar {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 5px 8px;
  border: 1px solid var(--divider-color, rgba(0, 0, 0, 0.14));
  border-radius: 10px;
  background: var(--ha-card-background, var(--card-background-color, rgba(255, 255, 255, 0.94)));
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.22);
  max-width: calc(100vw - 36px);
  flex-wrap: nowrap;
}
.hmtp-dark .hmtp-bar {
  background: var(--ha-card-background, var(--card-background-color, rgba(28, 28, 28, 0.92)));
  border-color: var(--divider-color, rgba(255, 255, 255, 0.16));
}
.hmtp-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 3px;
  height: 26px;
  min-width: 26px;
  padding: 0 6px;
  border: 1px solid var(--divider-color, rgba(0, 0, 0, 0.12));
  border-radius: 6px;
  background: var(--secondary-background-color, rgba(0, 0, 0, 0.05));
  color: inherit;
  font: inherit;
  font-weight: 600;
  cursor: pointer;
  flex-shrink: 0;
}
.hmtp-dark .hmtp-btn {
  background: rgba(255, 255, 255, 0.08);
  border-color: rgba(255, 255, 255, 0.14);
}
.hmtp-btn:hover {
  filter: brightness(0.94);
}
.hmtp-dark .hmtp-btn:hover {
  filter: brightness(1.16);
}
.hmtp-btn:disabled {
  opacity: 0.4;
  cursor: default;
}
.hmtp-btn-primary {
  background: var(--primary-color, #03a9f4);
  border-color: transparent;
  color: #ffffff;
}
.hmtp-btn-active {
  border-color: var(--primary-color, #03a9f4);
  color: var(--primary-color, #03a9f4);
}
.hmtp-slider {
  width: 140px;
  min-width: 72px;
  max-width: 200px;
  margin: 0 2px;
  accent-color: var(--primary-color, #03a9f4);
  cursor: pointer;
}
.hmtp-time {
  font-variant-numeric: tabular-nums;
  font-weight: 600;
  min-width: 44px;
  text-align: center;
  white-space: nowrap;
  flex-shrink: 0;
}
.hmtp-hidden {
  display: none !important;
}
.hmtp-arrow-wrap {
  display: flex;
  align-items: center;
  justify-content: center;
  pointer-events: none;
}
.hmtp-stop-badge {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  font-family: Roboto, system-ui, sans-serif;
  font-size: 10px;
  font-weight: 700;
  color: #ffffff;
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.65);
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.45);
  border: 1.5px solid rgba(255, 255, 255, 0.9);
  box-sizing: border-box;
}
.hmtp-stop-start {
  border: 2px solid #4ade80;
  box-shadow: 0 0 0 2px rgba(0, 0, 0, 0.45), 0 1px 4px rgba(0, 0, 0, 0.5);
}
.hmtp-time-pill {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 1px 5px;
  border-radius: 999px;
  font-family: Roboto, system-ui, sans-serif;
  font-size: 10px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  color: #ffffff;
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.7);
  border: 1.5px solid rgba(255, 255, 255, 0.85);
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.45);
  white-space: nowrap;
  transform: translate(-50%, -50%);
}
.hmtp-cursor {
  width: 16px;
  height: 16px;
  border-radius: 50%;
  border: 2.5px solid #ffffff;
  box-shadow: 0 0 0 4px rgba(255, 255, 255, 0.35), 0 2px 8px rgba(0, 0, 0, 0.6);
  box-sizing: border-box;
}
`;

const SPEEDS = [1, 2, 5, 10];
const WINDOWS = [
  { key: "full", label: "All", ms: null, title: "Show full trail up to scrubber time" },
  { key: "2h", label: "2h", ms: 2 * 60 * 60 * 1000, title: "Show sliding 2-hour trail window" },
  { key: "30m", label: "30m", ms: 30 * 60 * 1000, title: "Show sliding 30-minute trail window" },
];
const LABEL_MODES = [
  { key: "numbers", label: "123", title: "Stop labels: numbered order (click to cycle)" },
  { key: "time", label: "HH:MM", title: "Stop labels: clock timestamps (click to cycle)" },
  { key: "dots", label: "•", title: "Stop labels: dots only (click to cycle)" },
];

export function haversineMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function compressWaypoints(entries, dwellRadiusM = 15) {
  if (!Array.isArray(entries) || entries.length === 0) {
    return [];
  }
  const stops = [];
  let current = null;

  for (const entry of entries) {
    const lat = entry.latitude;
    const lng = entry.longitude;
    const ts = entry.timestamp instanceof Date ? entry.timestamp.getTime() : Number(entry.timestamp);
    if (lat == null || lng == null || Number.isNaN(ts)) {
      continue;
    }

    if (
      current &&
      dwellRadiusM > 0 &&
      haversineMeters(current.anchorLat, current.anchorLng, lat, lng) <= dwellRadiusM
    ) {
      current.count += 1;
      current.sumLat += lat;
      current.sumLng += lng;
      current.lat = current.sumLat / current.count;
      current.lng = current.sumLng / current.count;
      if (ts < current.startMs) current.startMs = ts;
      if (ts > current.endMs) current.endMs = ts;
      current.entries.push(entry);
    } else {
      current = {
        index: stops.length + 1,
        anchorLat: lat,
        anchorLng: lng,
        sumLat: lat,
        sumLng: lng,
        lat,
        lng,
        startMs: ts,
        endMs: ts,
        count: 1,
        entries: [entry],
      };
      stops.push(current);
    }
  }
  return stops;
}

export function interpolatePosition(stops, timeMs) {
  if (!Array.isArray(stops) || stops.length === 0) {
    return null;
  }
  if (timeMs < stops[0].startMs) {
    return null;
  }
  for (let i = 0; i < stops.length; i++) {
    const s = stops[i];
    if (timeMs >= s.startMs && timeMs <= s.endMs) {
      return { lat: s.lat, lng: s.lng, dwelling: true, stopIndex: i, legFraction: 0 };
    }
    if (i < stops.length - 1) {
      const next = stops[i + 1];
      if (timeMs > s.endMs && timeMs < next.startMs) {
        const span = next.startMs - s.endMs;
        const f = span > 0 ? (timeMs - s.endMs) / span : 1;
        return {
          lat: s.lat + (next.lat - s.lat) * f,
          lng: s.lng + (next.lng - s.lng) * f,
          dwelling: false,
          stopIndex: i,
          legFraction: f,
        };
      }
    }
  }
  const last = stops[stops.length - 1];
  return { lat: last.lat, lng: last.lng, dwelling: true, stopIndex: stops.length - 1, legFraction: 0 };
}

export function formatDuration(ms) {
  if (!Number.isFinite(ms) || ms < 60_000) {
    const secs = Math.max(0, Math.round(ms / 1000));
    return `${secs}s`;
  }
  const totalMins = Math.round(ms / 60_000);
  const hours = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  if (hours === 0) return `${mins}m`;
  if (mins === 0) return `${hours}h`;
  return `${hours}h ${mins}m`;
}

export function formatClockTime(ms, timeZone) {
  const date = new Date(ms);
  try {
    return date.toLocaleTimeString(undefined, {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      ...(timeZone ? { timeZone } : {}),
    });
  } catch {
    const hh = String(date.getHours()).padStart(2, "0");
    const mm = String(date.getMinutes()).padStart(2, "0");
    return `${hh}:${mm}`;
  }
}

function sampleBezierPoints(p1, pc, p2, steps = 8) {
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const inv = 1 - t;
    pts.push({
      x: inv * inv * p1.x + 2 * inv * t * pc.x + t * t * p2.x,
      y: inv * inv * p1.y + 2 * inv * t * pc.y + t * t * p2.y,
    });
  }
  return pts;
}

function escapeHtml(text) {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function createArrowHtml(color, angleDeg, size = 14) {
  return (
    `<div class="hmtp-arrow-wrap" style="width:${size}px;height:${size}px;transform:rotate(${angleDeg.toFixed(1)}deg);">` +
    `<svg viewBox="0 0 14 14" width="${size}" height="${size}" aria-hidden="true">` +
    `<path d="M2,2.5 L12.5,7 L2,11.5 L4.6,7 Z" fill="${escapeHtml(color)}" stroke="rgba(0,0,0,0.7)" stroke-width="1.3" stroke-linejoin="round"/>` +
    `</svg></div>`
  );
}

export default function (L, pluginBase, Logger) {
  return class TrackPlaybackPlugin extends pluginBase {
    constructor(map, name, options = {}) {
      super(map, name, options);
      this._position = options.position || "bottomleft";
      this._dwellRadiusM = options.dwell_radius_m ?? 15;
      this._gapThresholdMs = (options.gap_threshold_minutes ?? 45) * 60_000;
      this._minArrowPx = options.min_arrow_px ?? 22;
      this._curveOffsetPx = options.curve_offset_px ?? 8;
      this._maxLabels = options.max_labels ?? 30;
      this._replaceNativeLines = options.replace_native_lines !== false;
      this._playbackDurationSec = options.playback_duration_seconds ?? 18;
      this._entityFilterSet = Array.isArray(options.entities)
        ? new Set(options.entities)
        : null;

      const initialLabelIdx = LABEL_MODES.findIndex(
        (m) => m.key === (options.label_mode || "numbers")
      );
      this._labelModeIdx = initialLabelIdx >= 0 ? initialLabelIdx : 0;
      this._speedIdx = 0;
      this._windowIdx = 0;

      this._card = null;
      this._control = null;
      this._rootEl = null;
      this._overlayGroup = null;
      this._cursorGroup = null;
      this._hiddenNativeGroups = new Set();
      this._watchedNativeGroups = new WeakSet();
      this._destroyed = false;
      this._isRedrawing = false;
      this._redrawTimer = null;
      this._lastSignature = "";

      // Playback state
      this._isPlaying = false;
      this._isScrubbing = false;
      this._rangeMinMs = null;
      this._rangeMaxMs = null;
      this._playheadMs = null;
      this._rafId = null;
      this._lastFrameTs = null;

      // Control DOM refs
      this._playBtnEl = null;
      this._sliderEl = null;
      this._timeEl = null;
      this._speedBtnEl = null;
      this._windowBtnEl = null;
      this._labelBtnEl = null;
      this._liveBtnEl = null;
      this._barEl = null;

      this._onMapChange = () => this._scheduleRedraw(60);
      this._onZoomEnd = () => this._scheduleRedraw(0);
    }

    _findHostCard() {
      const container = this.map?.getContainer?.();
      const rootNode = container?.getRootNode?.();
      if (rootNode && rootNode.host && rootNode.host.entitiesRenderService) {
        return rootNode.host;
      }
      return null;
    }

    _isDarkMode() {
      if (typeof this._card?._isDarkMode === "function") {
        return Boolean(this._card._isDarkMode());
      }
      return Boolean(this.map?.getContainer?.()?.classList?.contains("dark"));
    }

    _getTrackedEntities() {
      const entities = this._card?.entitiesRenderService?.entities ?? [];
      return entities.filter((entity) => {
        if (!entity?.id) return false;
        if (entity.id.startsWith("zone.")) return false;
        if (entity.config?.historyShowLines === false) return false;
        if (this._entityFilterSet && !this._entityFilterSet.has(entity.id)) {
          return false;
        }
        const entries = entity.historyManager?.history?.entries;
        return Array.isArray(entries) && entries.length >= 2;
      });
    }

    _watchNativeHistoryGroups() {
      const entities = this._card?.entitiesRenderService?.entities ?? [];
      for (const entity of entities) {
        const lg = entity?.historyManager?.historyLayerGroup;
        if (lg && !this._watchedNativeGroups.has(lg)) {
          this._watchedNativeGroups.add(lg);
          lg.on?.("layeradd", this._onMapChange);
          lg.on?.("layerremove", this._onMapChange);
        }
      }
    }

    _computeSignature(trackedEntities) {
      return trackedEntities
        .map((e) => {
          const entries = e.historyManager.history.entries;
          const lastTs = entries[entries.length - 1]?.timestamp?.getTime?.() ?? 0;
          return `${e.id}:${entries.length}:${lastTs}`;
        })
        .join("|");
    }

    _scheduleRedraw(delayMs = 50) {
      if (this._destroyed || this._isRedrawing) {
        return;
      }
      if (this._redrawTimer) {
        clearTimeout(this._redrawTimer);
      }
      this._redrawTimer = setTimeout(() => {
        this._redrawTimer = null;
        if (!this._destroyed) {
          this._redraw();
        }
      }, delayMs);
    }

    _syncRootClasses() {
      if (!this._rootEl) return;
      this._rootEl.classList.add("hmtp-root");
      this._rootEl.classList.toggle("hmtp-dark", this._isDarkMode());
    }

    _getColorForEntry(entity, tsMs, minMs, maxMs) {
      const history = entity.historyManager?.history;
      if (history?.colorGradient?.getColorForTimestamp) {
        return history.colorGradient.getColorForTimestamp(
          new Date(tsMs),
          minMs,
          maxMs,
          history.timeZone
        );
      }
      return entity.config?.historyLineColor || entity.config?.color || "#fb923c";
    }

    _redraw() {
      if (this._destroyed || !this.map || !this._overlayGroup) {
        return;
      }
      this._isRedrawing = true;
      try {
        this._watchNativeHistoryGroups();
        const tracked = this._getTrackedEntities();
        const sig = this._computeSignature(tracked);

        // Compute global timeline bounds across all visible tracked entities
        let globalMin = Infinity;
        let globalMax = -Infinity;
        const datasets = [];

        for (const entity of tracked) {
          const entries = entity.historyManager.history.entries;
          const stops = compressWaypoints(entries, this._dwellRadiusM);
          if (stops.length === 0) continue;
          const minMs = stops[0].startMs;
          const maxMs = stops[stops.length - 1].endMs;
          if (minMs < globalMin) globalMin = minMs;
          if (maxMs > globalMax) globalMax = maxMs;
          datasets.push({ entity, stops, minMs, maxMs });
        }

        const hasData = datasets.length > 0 && Number.isFinite(globalMin) && globalMax > globalMin;
        this._rangeMinMs = hasData ? globalMin : null;
        this._rangeMaxMs = hasData ? globalMax : null;

        if (!hasData) {
          this._stopPlayback(false);
          this._isScrubbing = false;
          this._playheadMs = null;
        } else if (sig !== this._lastSignature) {
          // If history changed while live, keep live; if scrubbing, clamp playhead
          if (this._isScrubbing && this._playheadMs != null) {
            this._playheadMs = Math.max(globalMin, Math.min(globalMax, this._playheadMs));
          }
        }
        this._lastSignature = sig;

        // Hide native HA history layers for enhanced entities so lines/dots don't double-render
        const activeNativeGroups = new Set();
        if (this._replaceNativeLines) {
          for (const { entity } of datasets) {
            const lg = entity.historyManager?.historyLayerGroup;
            if (lg) {
              activeNativeGroups.add(lg);
              if (this.map.hasLayer?.(lg)) {
                this.map.removeLayer(lg);
                this._hiddenNativeGroups.add(lg);
              }
            }
          }
        }

        this._overlayGroup.clearLayers();
        this._cursorGroup.clearLayers();

        const cutoffMs =
          this._isScrubbing && this._playheadMs != null ? this._playheadMs : null;
        const winMs = WINDOWS[this._windowIdx].ms;
        const windowStartMs =
          cutoffMs != null && winMs != null ? cutoffMs - winMs : null;

        for (const ds of datasets) {
          this._renderEntityTrack(ds, cutoffMs, windowStartMs);
        }

        this._syncControlUi();
      } catch (err) {
        Logger?.error?.(`[TrackPlaybackPlugin] Redraw failed:`, err);
      } finally {
        this._isRedrawing = false;
      }
    }

    _buildCurvedLatLngs(lat1, lng1, lat2, lng2) {
      if (
        typeof this.map?.latLngToLayerPoint !== "function" ||
        typeof this.map?.layerPointToLatLng !== "function"
      ) {
        return {
          latLngs: [
            [lat1, lng1],
            [lat2, lng2],
          ],
          midLatLng: [(lat1 + lat2) / 2, (lng1 + lng2) / 2],
          angleDeg: (Math.atan2(-(lat2 - lat1), lng2 - lng1) * 180) / Math.PI,
          distPx: 100,
        };
      }

      const p1 = this.map.latLngToLayerPoint([lat1, lng1]);
      const p2 = this.map.latLngToLayerPoint([lat2, lng2]);
      const dx = p2.x - p1.x;
      const dy = p2.y - p1.y;
      const distPx = Math.hypot(dx, dy);
      const angleDeg = (Math.atan2(dy, dx) * 180) / Math.PI;

      if (distPx < 24 || this._curveOffsetPx <= 0) {
        return {
          latLngs: [
            [lat1, lng1],
            [lat2, lng2],
          ],
          midLatLng: this.map.layerPointToLatLng({
            x: (p1.x + p2.x) / 2,
            y: (p1.y + p2.y) / 2,
          }),
          angleDeg,
          distPx,
        };
      }

      // Bow subtly to the right of travel direction so return trips don't sit on outbound ones
      const nx = -dy / distPx;
      const ny = dx / distPx;
      const offset = Math.min(this._curveOffsetPx, distPx * 0.14);
      const pc = {
        x: (p1.x + p2.x) / 2 + nx * offset,
        y: (p1.y + p2.y) / 2 + ny * offset,
      };
      const bezierPts = sampleBezierPoints(p1, pc, p2, 8);
      const midPt = bezierPts[4];
      return {
        latLngs: bezierPts.map((pt) => this.map.layerPointToLatLng(pt)),
        midLatLng: this.map.layerPointToLatLng(midPt),
        angleDeg,
        distPx,
      };
    }

    _renderEntityTrack(dataset, cutoffMs, windowStartMs) {
      const { entity, stops, minMs, maxMs } = dataset;
      const timeZone = entity.historyManager?.history?.timeZone || this.hass?.config?.time_zone;
      const title = entity.tooltip || entity.id;
      const gradualOpacity = entity.config?.gradualOpacity ?? 0.55;
      const labelMode = LABEL_MODES[this._labelModeIdx].key;
      const isDense = stops.length > this._maxLabels;
      const minArrowDist = isDense ? Math.max(this._minArrowPx, 42) : this._minArrowPx;

      // Determine visible stops & partial active leg when scrubbing
      const totalLegs = Math.max(1, stops.length - 1);

      for (let i = 0; i < stops.length - 1; i++) {
        const s1 = stops[i];
        const s2 = stops[i + 1];

        if (cutoffMs != null && s1.endMs >= cutoffMs) {
          break;
        }
        if (windowStartMs != null && s2.startMs < windowStartMs) {
          continue;
        }

        let targetLat = s2.lat;
        let targetLng = s2.lng;
        let partial = false;
        if (cutoffMs != null && cutoffMs < s2.startMs) {
          const span = s2.startMs - s1.endMs;
          const f = span > 0 ? Math.max(0, Math.min(1, (cutoffMs - s1.endMs) / span)) : 0;
          targetLat = s1.lat + (s2.lat - s1.lat) * f;
          targetLng = s1.lng + (s2.lng - s1.lng) * f;
          partial = true;
        }

        const progress = totalLegs > 1 ? i / (totalLegs - 1) : 1;
        const midMs = (s1.endMs + s2.startMs) / 2;
        const color = this._getColorForEntry(entity, midMs, minMs, maxMs);
        const gapMs = Math.max(0, s2.startMs - s1.endMs);
        const isGap = gapMs >= this._gapThresholdMs;

        const baseOpacity = Math.max(0.35, 1 - gradualOpacity);
        const opacity = baseOpacity + (0.95 - baseOpacity) * progress;
        const weight = 2.2 + 1.6 * progress;

        const geom = this._buildCurvedLatLngs(s1.lat, s1.lng, targetLat, targetLng);

        const legLine = L.polyline(geom.latLngs, {
          color,
          weight,
          opacity: isGap ? Math.min(opacity, 0.72) : opacity,
          dashArray: isGap ? "6 6" : null,
          lineCap: "round",
          interactive: true,
        });

        const t1 = formatClockTime(s1.endMs, timeZone);
        const t2 = formatClockTime(s2.startMs, timeZone);
        const durText = formatDuration(gapMs);
        const gapTag = isGap ? " · gap" : "";
        legLine.bindTooltip(
          `${escapeHtml(title)} · #${s1.index} → #${s2.index}<br>${t1} → ${t2} (${durText}${gapTag})`,
          { sticky: true, direction: "top" }
        );
        legLine.addTo(this._overlayGroup);

        if (!partial && geom.distPx >= minArrowDist) {
          const arrowMarker = L.marker(geom.midLatLng, {
            icon: L.divIcon({
              html: createArrowHtml(color, geom.angleDeg, 14),
              iconSize: [14, 14],
              iconAnchor: [7, 7],
              className: "",
            }),
            interactive: false,
          });
          arrowMarker.addTo(this._overlayGroup);
        }
      }

      // Render stop waypoints
      for (let i = 0; i < stops.length; i++) {
        const stop = stops[i];
        if (cutoffMs != null && stop.startMs > cutoffMs) {
          break;
        }
        if (windowStartMs != null && stop.endMs < windowStartMs) {
          continue;
        }

        const isStart = i === 0;
        const isEnd = i === stops.length - 1;
        const color = this._getColorForEntry(entity, stop.endMs, minMs, maxMs);
        const startStr = formatClockTime(stop.startMs, timeZone);
        const endStr = formatClockTime(stop.endMs, timeZone);
        const dwellMs = stop.endMs - stop.startMs;

        const tooltipText =
          stop.count > 1 && dwellMs >= 60_000
            ? `#${stop.index} · ${escapeHtml(title)}<br>${startStr} – ${endStr} (${formatDuration(dwellMs)}, ${stop.count} pings)`
            : `#${stop.index} · ${escapeHtml(title)}<br>${startStr}`;

        let marker;
        if (!isDense && labelMode === "numbers") {
          const cls = isStart ? "hmtp-stop-badge hmtp-stop-start" : "hmtp-stop-badge";
          marker = L.marker([stop.lat, stop.lng], {
            icon: L.divIcon({
              html: `<div class="${cls}" style="background:${escapeHtml(color)}">${stop.index}</div>`,
              iconSize: [18, 18],
              iconAnchor: [9, 9],
              className: "",
            }),
            zIndexOffset: isStart ? 50 : i,
          });
        } else if (!isDense && labelMode === "time") {
          const cls = isStart ? "hmtp-time-pill hmtp-stop-start" : "hmtp-time-pill";
          marker = L.marker([stop.lat, stop.lng], {
            icon: L.divIcon({
              html: `<div class="${cls}" style="background:${escapeHtml(color)}">${escapeHtml(startStr)}</div>`,
              iconSize: [0, 0],
              iconAnchor: [0, 0],
              className: "",
            }),
            zIndexOffset: isStart ? 50 : i,
          });
        } else if (isStart) {
          marker = L.marker([stop.lat, stop.lng], {
            icon: L.divIcon({
              html: `<div class="hmtp-stop-badge hmtp-stop-start" style="background:${escapeHtml(color)}">S</div>`,
              iconSize: [18, 18],
              iconAnchor: [9, 9],
              className: "",
            }),
            zIndexOffset: 50,
          });
        } else {
          const radius = stop.count > 1 ? 5 : isEnd ? 4.5 : 3.5;
          marker = L.circleMarker([stop.lat, stop.lng], {
            radius,
            color: "#ffffff",
            weight: 1.2,
            fillColor: color,
            fillOpacity: 0.95,
            interactive: true,
          });
        }

        marker.bindTooltip(tooltipText, { direction: "top", offset: [0, -8] });
        marker.addTo(this._overlayGroup);
      }

      // Render animated playback cursor when scrubbing/playing
      if (cutoffMs != null) {
        const pos = interpolatePosition(stops, cutoffMs);
        if (pos) {
          const color = this._getColorForEntry(entity, cutoffMs, minMs, maxMs);
          const cursor = L.marker([pos.lat, pos.lng], {
            icon: L.divIcon({
              html: `<div class="hmtp-cursor" style="background:${escapeHtml(color)}"></div>`,
              iconSize: [16, 16],
              iconAnchor: [8, 8],
              className: "",
            }),
            zIndexOffset: 500,
          });
          cursor.bindTooltip(
            `${escapeHtml(title)} · ${formatClockTime(cutoffMs, timeZone)}`,
            { direction: "top", offset: [0, -10] }
          );
          cursor.addTo(this._cursorGroup);
        }
      }
    }

    _startPlayback() {
      if (this._rangeMinMs == null || this._rangeMaxMs == null) {
        return;
      }
      if (
        !this._isScrubbing ||
        this._playheadMs == null ||
        this._playheadMs >= this._rangeMaxMs
      ) {
        this._playheadMs = this._rangeMinMs;
      }
      this._isScrubbing = true;
      this._isPlaying = true;
      this._lastFrameTs = null;
      this._syncControlUi();
      this._redraw();

      const step = (nowTs) => {
        if (!this._isPlaying || this._destroyed) {
          return;
        }
        if (this._lastFrameTs != null && this._rangeMaxMs > this._rangeMinMs) {
          const dtSec = Math.min(0.25, (nowTs - this._lastFrameTs) / 1000);
          const spanMs = this._rangeMaxMs - this._rangeMinMs;
          const speed = SPEEDS[this._speedIdx];
          const advanceMs = (spanMs / this._playbackDurationSec) * speed * dtSec;
          this._playheadMs = Math.min(this._rangeMaxMs, this._playheadMs + advanceMs);
          this._redraw();

          if (this._playheadMs >= this._rangeMaxMs) {
            this._stopPlayback(true);
            return;
          }
        }
        this._lastFrameTs = nowTs;
        this._rafId = globalThis.requestAnimationFrame?.(step) ?? null;
      };
      this._rafId = globalThis.requestAnimationFrame?.(step) ?? null;
    }

    _stopPlayback(syncUi = true) {
      this._isPlaying = false;
      this._lastFrameTs = null;
      if (this._rafId != null) {
        globalThis.cancelAnimationFrame?.(this._rafId);
        this._rafId = null;
      }
      if (syncUi) {
        this._syncControlUi();
      }
    }

    _resetToLive() {
      this._stopPlayback(false);
      this._isScrubbing = false;
      this._playheadMs = null;
      this._redraw();
    }

    _buildControlDom() {
      const root = document.createElement("div");

      const styleEl = document.createElement("style");
      styleEl.textContent = SCOPED_CSS;
      root.appendChild(styleEl);

      const bar = document.createElement("div");
      bar.className = "hmtp-bar";

      const playBtn = document.createElement("button");
      playBtn.type = "button";
      playBtn.className = "hmtp-btn hmtp-btn-primary";
      playBtn.title = "Play / pause path replay";
      playBtn.innerHTML = PLAY_SVG;
      playBtn.addEventListener("click", () => {
        if (this._isPlaying) {
          this._stopPlayback(true);
        } else {
          this._startPlayback();
        }
      });
      bar.appendChild(playBtn);

      const slider = document.createElement("input");
      slider.type = "range";
      slider.className = "hmtp-slider";
      slider.min = "0";
      slider.max = "1000";
      slider.value = "1000";
      slider.title = "Scrub timeline";
      slider.addEventListener("input", () => {
        if (this._rangeMinMs == null || this._rangeMaxMs == null) return;
        this._stopPlayback(false);
        const frac = Number(slider.value) / 1000;
        if (frac >= 0.999) {
          this._isScrubbing = false;
          this._playheadMs = null;
        } else {
          this._isScrubbing = true;
          this._playheadMs =
            this._rangeMinMs + (this._rangeMaxMs - this._rangeMinMs) * frac;
        }
        this._redraw();
      });
      bar.appendChild(slider);

      const timeEl = document.createElement("span");
      timeEl.className = "hmtp-time";
      timeEl.textContent = "All";
      bar.appendChild(timeEl);

      const speedBtn = document.createElement("button");
      speedBtn.type = "button";
      speedBtn.className = "hmtp-btn";
      speedBtn.title = "Playback speed";
      speedBtn.addEventListener("click", () => {
        this._speedIdx = (this._speedIdx + 1) % SPEEDS.length;
        this._syncControlUi();
      });
      bar.appendChild(speedBtn);

      const windowBtn = document.createElement("button");
      windowBtn.type = "button";
      windowBtn.className = "hmtp-btn";
      windowBtn.addEventListener("click", () => {
        this._windowIdx = (this._windowIdx + 1) % WINDOWS.length;
        this._redraw();
      });
      bar.appendChild(windowBtn);

      const labelBtn = document.createElement("button");
      labelBtn.type = "button";
      labelBtn.className = "hmtp-btn";
      labelBtn.addEventListener("click", () => {
        this._labelModeIdx = (this._labelModeIdx + 1) % LABEL_MODES.length;
        this._redraw();
      });
      bar.appendChild(labelBtn);

      const liveBtn = document.createElement("button");
      liveBtn.type = "button";
      liveBtn.className = "hmtp-btn hmtp-hidden";
      liveBtn.textContent = "Live";
      liveBtn.title = "Exit playback and show full path";
      liveBtn.addEventListener("click", () => this._resetToLive());
      bar.appendChild(liveBtn);

      root.appendChild(bar);

      this._rootEl = root;
      this._barEl = bar;
      this._playBtnEl = playBtn;
      this._sliderEl = slider;
      this._timeEl = timeEl;
      this._speedBtnEl = speedBtn;
      this._windowBtnEl = windowBtn;
      this._labelBtnEl = labelBtn;
      this._liveBtnEl = liveBtn;

      this._syncRootClasses();
      this._syncControlUi();

      L.DomEvent.disableClickPropagation(root);
      L.DomEvent.disableScrollPropagation(root);
      for (const evt of ["touchstart", "pointerdown", "mousedown"]) {
        root.addEventListener(evt, (e) => e.stopPropagation(), { passive: true });
      }
      return root;
    }

    _syncControlUi() {
      this._syncRootClasses();
      if (!this._barEl) return;

      const hasData = this._rangeMinMs != null && this._rangeMaxMs != null;
      this._barEl.classList.toggle("hmtp-hidden", !hasData);
      if (!hasData) return;

      const timeZone = this.hass?.config?.time_zone;
      this._playBtnEl.innerHTML = this._isPlaying ? PAUSE_SVG : PLAY_SVG;
      this._playBtnEl.disabled = !hasData;

      if (this._isScrubbing && this._playheadMs != null) {
        const frac =
          this._rangeMaxMs > this._rangeMinMs
            ? (this._playheadMs - this._rangeMinMs) / (this._rangeMaxMs - this._rangeMinMs)
            : 1;
        this._sliderEl.value = String(Math.round(Math.max(0, Math.min(1, frac)) * 1000));
        this._timeEl.textContent = formatClockTime(this._playheadMs, timeZone);
        this._liveBtnEl.classList.remove("hmtp-hidden");
      } else {
        this._sliderEl.value = "1000";
        this._timeEl.textContent = "All";
        this._liveBtnEl.classList.add("hmtp-hidden");
      }

      this._speedBtnEl.textContent = `${SPEEDS[this._speedIdx]}×`;

      const win = WINDOWS[this._windowIdx];
      this._windowBtnEl.textContent = win.label;
      this._windowBtnEl.title = win.title;
      this._windowBtnEl.classList.toggle("hmtp-btn-active", win.ms != null);

      const lbl = LABEL_MODES[this._labelModeIdx];
      this._labelBtnEl.textContent = lbl.label;
      this._labelBtnEl.title = lbl.title;
    }

    async init() {
      // No async init needed
    }

    async renderMap() {
      if (this._destroyed) return;

      this._card = this._findHostCard();
      this._overlayGroup = L.layerGroup().addTo(this.map);
      this._cursorGroup = L.layerGroup().addTo(this.map);

      this.map.on?.("layeradd", this._onMapChange);
      this.map.on?.("layerremove", this._onMapChange);
      this.map.on?.("zoomend", this._onZoomEnd);

      const plugin = this;
      const PlaybackControl = L.Control.extend({
        onAdd() {
          return plugin._buildControlDom();
        },
        onRemove() {
          plugin._rootEl = null;
          plugin._barEl = null;
        },
      });

      this._control = new PlaybackControl({ position: this._position });
      this._control.addTo(this.map);

      this._redraw();
    }

    async update() {
      if (this._destroyed) return;
      this._watchNativeHistoryGroups();
      const sig = this._computeSignature(this._getTrackedEntities());
      if (sig !== this._lastSignature) {
        this._scheduleRedraw(30);
      } else {
        this._syncRootClasses();
      }
    }

    destroy() {
      this._destroyed = true;
      this._stopPlayback(false);

      if (this._redrawTimer) {
        clearTimeout(this._redrawTimer);
        this._redrawTimer = null;
      }

      this.map?.off?.("layeradd", this._onMapChange);
      this.map?.off?.("layerremove", this._onMapChange);
      this.map?.off?.("zoomend", this._onZoomEnd);

      if (this._control) {
        this._control.remove();
        this._control = null;
      }

      if (this._overlayGroup) {
        this._overlayGroup.remove();
        this._overlayGroup = null;
      }
      if (this._cursorGroup) {
        this._cursorGroup.remove();
        this._cursorGroup = null;
      }

      // Restore any native history layers hidden by this plugin
      for (const lg of this._hiddenNativeGroups) {
        if (this.map && !this.map.hasLayer?.(lg)) {
          try {
            this.map.addLayer(lg);
          } catch {
            // Map may already be tearing down
          }
        }
      }
      this._hiddenNativeGroups.clear();
      this._card = null;
    }
  };
}
