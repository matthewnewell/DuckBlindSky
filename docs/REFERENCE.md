# Technical reference

This is the detailed reference for Duck Blind Sky: how the pipeline works, the scenario file format, the outputs and the scores. For what the application is, how to install it and the software inventory, see the [README](../README.md).

## The pipeline

```
scenario.json ──► world (truth) ──► radar (plots) ──► tracker (tracks) ──► score
                      │                  │                   │
                  truth.csv          plots.csv           tracks.csv        run.json
```

| Stage | File | What it does |
|---|---|---|
| World | `src/world.js` | Moves targets along their waypoints, handles flocks and V formations, adds random traffic and logs the truth. |
| Radar | `src/radar.js` | Sweeps a full circle or scans back and forth across a sector. Each detection has range and bearing error. It also models missed detections (probability of detection) and false plots from clutter. |
| Tracker | `src/tracker.js` | An alpha-beta filter with gating, nearest-neighbour association, M-of-N confirmation and coasting. |
| Score | `src/score.js` | Compares tracks with the truth using the hidden plot labels. |
| Display | `src/view.js`, `src/scope.js` | The 3D observer view and the radar scope. These are for display only and never feed the data. |

The tracker only sees each plot's time, position, range and bearing. Every plot also carries the ID of the target that caused it (0 for clutter), but that label is used only for scoring and the CSV export. The tracker never reads it.

## Repeatable runs

Every random number comes from a seeded generator, and the simulation advances in fixed 0.04 s steps. Running at ¼×, at 8× or with **Run to end** gives byte-identical output.

| Seed | Controls |
|---|---|
| `seed.traffic` | Paths made from `generate` specs, each target's small variations, and random traffic |
| `seed.sensor` | Radar noise, missed detections and clutter |

To test the tracker against new noise on the same traffic, keep the traffic seed and change the sensor seed. **New sensor seed** does that in one click.

Changing a sensor or tracker setting mid-run marks the run as edited. **Reset run** starts a clean run with the current settings. **Download .json** saves the scenario with every path written out as explicit waypoints, including passes added with **Add random pass**, so the file replays the same run.

## Scenario file format (`duckblind-scenario/1`)

```json
{
  "format": "duckblind-scenario/1",
  "name": "Two mallards, one generated path and one hand-drawn",
  "description": "An example showing both ways to give a target a path.",
  "seed": { "traffic": 104, "sensor": 1104 },
  "duration_s": 75,
  "environment": {
    "scene": "marsh",
    "cloud_cover": 0.35,
    "wind_mps": [4, 0],
    "observer_height_m": 1.5,
    "decoys_center": [-7.5, -20.7],
    "view": { "yaw": 205, "pitch": 10, "fov": 55 }
  },
  "sensor": {
    "range_m": 800, "scan": "full", "sector_width_deg": 90, "sector_center_deg": 200, "period_s": 2,
    "sigma_range_m": 3, "sigma_az_deg": 0.5, "sigma_alt_m": 3, "pd": 0.95, "clutter_per_scan": 0.5, "degrade": 0.3
  },
  "tracker": {
    "alpha": 0.6, "beta": 0.3, "confirm_hits": 3, "coast_scans": 3,
    "gate_sigma": 4, "max_speed_mps": 40, "max_accel_mps2": 8
  },
  "traffic": { "mode": "off", "every_s": 60, "profiles": [] },
  "profiles": { "mallard": { "...": "see below" } },
  "targets": [
    { "profile": "mallard", "count": 1, "start_s": 0,
      "generate": { "type": "pass", "bearing": 200, "offset": 0, "alt": [50, 50, 50] } },
    { "profile": "mallard", "count": 1, "start_s": 0,
      "waypoints": [[-210, -580, 52], [40, -260, 52], [0, 0, 52], [600, 210, 52]] }
  ]
}
```

Only `targets`, and `environment.scene` (`"marsh"` or `"airfield"`), really matter. Anything left out is filled from that scene's defaults.

**Coordinates.** Positions are in metres from the radar site: X east, Y north, Z up. Bearings are in degrees clockwise from north.

**Targets.** Each target gives either `waypoints` (two or more points) or a `generate` spec. A waypoint can carry a fourth value, a speed factor; landing jets use it to slow down on the runway. `count` greater than 1 makes a flock: `"bunch"` profiles fly loose copies of the path, and `"v"` profiles form a V behind the leader.

| `generate.type` | Fields |
|---|---|
| `pass` | `bearing` it comes from, `offset` (m) to the side of the site, `alt` as [in, over the site, out], optional `range` |
| `circle` | `bearing`, `radius`, `alt` as [in, low point, out]. Circles `environment.decoys_center` |
| `approach` | `offset` (degrees off the centreline at entry), `alt` at entry. Uses `environment.runway` |

**Sensor.** Errors are applied in range and bearing, so position error across the beam grows with distance, just as on a real radar. `degrade` (0 to 1) is the Conditions slider. It multiplies the sigmas by up to 4×, lowers the detection probability and adds clutter.

**Tracker.**

| Field | Meaning |
|---|---|
| `alpha`, `beta` | Position and velocity gains: x = predicted + α·residual, v = v + (β/dt)·residual |
| `gate_sigma` | Gate radius in measurement sigmas |
| `max_speed_mps` | Gate slack for a track with only one plot (no velocity yet) |
| `max_accel_mps2` | Manoeuvre slack once a velocity exists |
| `confirm_hits` | Plots needed to confirm a track |
| `coast_scans` | Revisits a confirmed track survives without a plot |

**Profiles.** These are the flight characteristics of each target type.

| Field | Meaning |
|---|---|
| `cruise` | Speed, m/s |
| `speedVar` | Speed variation, as a fraction |
| `wingbeat` | Hz (0 for aircraft) |
| `alt` | Typical height range [min, max], m |
| `weave` | Side-to-side wander, m |
| `flock` | Group size range [min, max] |
| `formation` | `bunch`, `v` or `single` |
| `shape` | `duck`, `goose` or `plane` |
| `wingspan` | m |
| `length` | m, for aircraft |
| `color` | Silhouette colour |

The library is in `data/profiles.json`, and a scenario can override any profile.

## Outputs

| File | Columns |
|---|---|
| `truth.csv` | `t_s, target_id, type, x_m, y_m, z_m, vx_mps, vy_mps, vz_mps`, sampled every quarter sweep (0.25 to 1 s) |
| `plots.csv` | `t_s, look, x_m, y_m, z_m, range_m, bearing_deg, origin_target_id` (0 = clutter) |
| `tracks.csv` | `t_s, track_id, x_m, y_m, z_m, vx_mps, vy_mps, vz_mps`, one row per confirmed-track update |
| `run.json` | The score, the run status and the full scenario |

## Scores

| Score | Meaning |
|---|---|
| Targets detected / tracked | Truth targets that made plots, and how many of those got a confirmed track |
| False tracks | Confirmed tracks built mostly from clutter |
| Track breaks | Extra tracks on the same target, from tracks that were lost and restarted |
| ID swaps | A track moved to a different target and stayed there for 3 or more plots |
| Track purity | The average share of a track's plots that came from its main target |
| Plots on tracks | The share of real plots used by confirmed tracks |
| RMS track error | The track estimate compared with the truth at each update |

## Included scenarios

| Scenario | What it tests |
|---|---|
| Single mallard pass | The baseline |
| Mallards working the decoys | Tight turns, and the tracker's manoeuvre allowance |
| Canada geese in a V | Unresolved targets: nine birds merge into roughly one track |
| Crossing mallards | Association at a crossing, where ID swaps can happen |
| Open morning | Ten minutes of seeded random birds |
| Single arrival | A 20 km approach under a 45° sector scan |
| Arrival stream, 90 s spacing | Five mixed arrivals |
| Busy hour | Twenty minutes of seeded random arrivals |

## Object files (`duckblind-object/1`)

An object file holds one or more profiles under `objects`, keyed by a short name made of letters, numbers, `-` and `_`. Loading one checks every field as strictly as a scenario. If the file reuses an existing name with different figures, the loaded object is renamed rather than replacing the existing one.

```json
{ "format": "duckblind-object/1", "objects": { "blue_winged_teal": { "name": "Blue-winged teal", "shape": "duck", "wingspan": 0.6, "cruise": 24, "speedVar": 0.1, "wingbeat": 4, "alt": [30, 150], "weave": 4, "flock": [1, 8], "formation": "bunch", "color": "#2a281f" } } }
```

A scenario exported from the app embeds the objects it uses, so a single scenario file is enough to replay a run.

## Roadmap

- Physical limits in profiles (speed range, turn rate, climb rate) and a check of each path against them
- A freehand path editor: click waypoints on the radar scope, with an altitude table and side view (the scenario editor's pass, circle and approach paths cover the common cases today)
- Batch runs: one scenario across N sensor seeds, with scores summarised
- Better trackers to compare against: a Kalman filter, then global nearest neighbour or JPDA association
