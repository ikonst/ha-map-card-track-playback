# ha-map-card Track Direction & Playback Plugin

A plugin for [`nathan-gs/ha-map-card`](https://github.com/nathan-gs/ha-map-card) (`v2.2.0+`) that turns tangled GPS / Find My history trails into readable, directional paths with interactive timeline playback.

## Features

- **Dwell compression:** Groups nearby stationary pings (`dwell_radius_m`) into clean stops showing total dwell time & ping count on hover.
- **Directional arrowheads & subtle return curves:** Mid-segment arrows pointing in the direction of travel, plus subtle right-hand bowing so return trips don't hide outbound legs.
- **Dashed time gaps:** Segments spanning longer than `gap_threshold_minutes` are drawn dashed so multi-hour reporting gaps stand out from continuous movement.
- **Order & time badges:** Cycle live between numbered stops (`1, 2, 3…`), clock timestamps (`HH:MM`), or dots-only—with a distinct green-ringed Start marker.
- **Interactive timeline scrubber & Play/Pause:** Step or animate across the day at `1×` / `2×` / `5×` / `10×` speed, with optional sliding window (`All` / `2h` / `30m`).
- **Color gradient aware:** Automatically inherits each entity's `history_color_gradient` and `gradual_opacity`.

## Usage

```yaml
type: custom:map-card
history_date_selection: true
plugins:
  - name: track-playback
    url: /local/community/ha-map-card-track-playback/ha-map-card-track-playback.js
    options:
      position: bottomleft
      dwell_radius_m: 15
      gap_threshold_minutes: 45
      label_mode: numbers
```

### Options

| Option | Default | Description |
| --- | --- | --- |
| `position` | `"bottomleft"` | Leaflet control corner for the playback bar. |
| `dwell_radius_m` | `15` | Radius in meters used to merge consecutive stationary pings into a single stop. |
| `gap_threshold_minutes` | `45` | Segments with a gap at or above this duration are drawn dashed. |
| `label_mode` | `"numbers"` | Initial stop label style: `"numbers"`, `"time"`, or `"dots"`. |
| `max_labels` | `30` | Above this stop count (e.g. long car drives), falls back to Start `S` + dots + spaced arrows. |
| `min_arrow_px` | `22` | Minimum screen-space segment length (px) to render a mid-segment arrowhead. |
| `curve_offset_px` | `8` | Subtle right-hand curve offset (px) to separate overlapping outbound/return legs (`0` disables). |
| `playback_duration_seconds` | `18` | Base duration (seconds) for a full-range replay at `1×` speed. |
| `replace_native_lines` | `true` | Hide `ha-map-card`'s raw overlapping history layer while enhanced tracks are drawn. |
| `entities` | *(all)* | Optional list of entity IDs to limit enhancement to specific trackers. |
