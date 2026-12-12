# Duck Blind Sky

**A radar and tracking test bench that runs entirely in your web browser, on your own computer.**

Duck Blind Sky simulates targets flying through 3D space: birds passing a duck blind, or jets on approach to a runway. A simulated radar watches them and produces noisy, unlabeled detections. A tracker turns those detections into tracks, and the tracks are scored against the true flight paths.

It's a student project for learning how radar tracking works. All the data is synthetic.

## What it does

- **A single-screen console** with three modes. **Run** shows a large radar scope with the 3D view as a swappable inset, the selected target compared with its track, the live score and the tables. **Configure** has the radar and tracker settings, an object editor and a scenario editor. **Analyze** has the scorecard, a chart of track error over time, saving and loading scenarios, and data export. Keyboard shortcuts: Space play or pause, R reset, E run to end, S swap views, 1 to 3 switch modes. Click the radar logo, or press ?, for an About page explaining how it works and how to read the scope.
- **An object editor.** You can create a bird or aircraft in a form (no JSON needed), set its size, speed, height band, weave and group size, try it out, and export it as a small object file to reuse or share.
- **A scenario editor.** You can create a scenario, or copy a built-in one, and give it targets: each target is an object, a group size, a start time and a path. The paths are a pass, a circle over the decoys or a runway approach. It also sets seeds, duration and random traffic, and exports the scenario as a JSON file.
- **An alert for unsaved work.** The app stores nothing between sessions. Objects and scenarios you make live only in the open tab until you export them. An orange badge in the top bar counts them and offers a download for each. Switching away from a scenario whose settings you've changed asks first. Closing or reloading the tab with unsaved work brings up the browser's own warning.
- **Two settings.**
  - A duck blind on a marsh: mallards and migrating Canada geese, with a short-range radar spinning a full circle.
  - An airport: narrow-body, wide-body and regional jets flying a 3° approach from about 20 km out, with a radar scanning a 45° sector.
- **A 3D observer view.** You look around from the blind or the terminal, zoom like binoculars and follow a target. Clouds can hide targets from view.
- **A simulated radar.** It has range and bearing errors, missed detections, false returns from clutter, and either a full-circle or sector scan. The range, sweep time and error levels are all adjustable.
- **A tracker.** It's an alpha-beta tracker with gating, nearest-neighbour association, track confirmation and coasting, and every setting is adjustable.
- **Scoring.** It reports targets tracked, false tracks, track breaks, ID swaps, track purity and position error.
- **Scenario files.** Each one is a plain JSON file that defines the flights, radar, tracker and random seeds. Runs repeat exactly: the same file gives the same results every time.
- **Data export.** The truth, radar detections and tracks export as CSV, and the scores and full scenario export as JSON.

The scenario format, the tracker maths and the definitions of the scores are in the [technical reference](docs/REFERENCE.md).

## Install and run

There's nothing to install or compile. The application is a folder of plain HTML, JavaScript and JSON files that a web browser opens.

**You need:**

| Requirement | Notes |
|---|---|
| A current web browser | Microsoft Edge or Google Chrome 123 or later, or Mozilla Firefox 120 or later |
| Python 3 | Used only to serve the folder to your own browser. It uses Python's built-in `http.server` module, with no extra packages. Any static file server works instead. |
| Node.js 18 or later | **Optional.** Only needed for the command-line batch runner in `tools/`. |

**Steps (Windows):**

1. Download or clone the repository, for example to `C:\Users\<you>\repos\DuckBlindSky`.
2. Open PowerShell in that folder and run:
   ```
   py -m http.server 8000 --bind 127.0.0.1
   ```
   On macOS or Linux, use `python3` instead of `py`.
3. Open **http://127.0.0.1:8000** in your browser.
4. When you're done, press **Ctrl+C** in PowerShell to stop the server.

The `--bind 127.0.0.1` part matters. It makes the server answer only to your own computer. Without it, Python's server listens on every network interface, and other machines on your network could reach it.

Why a server at all? Browsers block a page opened straight from disk (`file://`) from reading its own data files. The local server only hands the folder's files to your browser. It runs no application code.

**Optional: batch runs from the command line**

```
node tools/run-all.mjs        # runs every scenario and prints the scores
node tools/run-all.mjs 5      # the same, with 5 different radar-noise seeds per scenario
```

## Software inventory

This section is for IT and cybersecurity reviewers.

### Summary

- **Self-contained.** The application is made only of the files listed below. It has **no third-party libraries, frameworks, packages, CDNs or downloaded code**. There's no `package.json`, no `node_modules`, no build step, no installer and no compiled binaries.
- **No external network activity.** It calls **no external APIs**, and it has **no webhooks, telemetry, analytics, tracking, ads, web fonts, images or other remote resources**. Apart from serving its own files to your browser, it makes no network connections. The page's content security policy makes the browser enforce this (see Security controls below).
- **No accounts, logins, credentials or API keys.** There's nothing to sign in to and no secrets in the code.
- **No data collection.** It stores no cookies and no browser storage (no localStorage, sessionStorage or IndexedDB), and it handles no personal information. Everything it computes stays in the browser tab and is gone when the tab closes, unless you choose to download or copy it.
- **No server-side code.** All logic runs in the browser's JavaScript sandbox. The only server is a static file server you start on your own machine.
- **No elevated rights.** It doesn't need administrator access, doesn't install anything into the operating system, and doesn't change system settings.
- **Open source** under the MIT License.

### Files

| Path | Type | Purpose |
|---|---|---|
| `index.html` | HTML/CSS | The page layout and styles. Loads one script, `src/main.js`. It contains no inline script. |
| `src/main.js` | JavaScript module | Wires the app together: loads the scenarios, checks them, runs the simulation loop, and drives the controls, save, load and export. |
| `src/core.js` | JavaScript module | Shared maths, the seeded random number generator and text formatting. |
| `src/paths.js` | JavaScript module | Builds and samples flight paths. |
| `src/world.js` | JavaScript module | The truth simulation: target movement and the random traffic. |
| `src/radar.js` | JavaScript module | The radar sensor model: scanning, measurement noise, missed detections and clutter. |
| `src/tracker.js` | JavaScript module | The alpha-beta tracker. |
| `src/score.js` | JavaScript module | Scores the tracks against the truth. |
| `src/view.js` | JavaScript module | Draws the 3D observer view on an HTML canvas. |
| `src/scope.js` | JavaScript module | Draws the radar scope on an HTML canvas. |
| `data/profiles.json` | JSON data | Flight characteristics of each bird and aircraft type. |
| `data/scenarios/*.json` | JSON data | The eight included scenarios, plus `index.json`, which lists them. |
| `tools/run-all.mjs` | JavaScript (Node.js) | **Optional** command-line batch runner. It reads the local data files and prints to the console, with no network or file writes. |
| `docs/REFERENCE.md` | Markdown | The technical reference. |
| `README.md`, `SECURITY.md`, `LICENSE` | Text | Documentation, the security policy and the MIT License. |
| `.gitattributes` | Text | Git setting that keeps line endings consistent across Windows, macOS and Linux. |

The JSON files contain only data. The application never runs them as code.

### Third-party components

**None.** The application uses only standard features built into the web browser, and the optional tool uses only Node.js's built-in `fs` module. The text uses fonts already installed on the computer (Segoe UI on Windows), so no font files are downloaded.

### Browser features used

| Feature | Used for |
|---|---|
| Canvas 2D | Drawing the 3D view and the radar scope |
| `fetch` (same origin only) | Reading the app's own `data/` files from the local server |
| File input | Loading a scenario file that **you** choose. It's read in the browser and never uploaded. |
| Clipboard write | The **Copy** buttons. It only runs when you click, and it never reads the clipboard. |
| Blob download | The **Download** buttons, which save the data to your own computer |
| `<dialog>` element | Asking whether to keep changed settings before switching scenarios |
| `beforeunload` event | The browser's standard "Leave site?" warning when you close or reload the tab with unsaved work. It can't send or save anything. |
| `ResizeObserver`, `requestAnimationFrame`, `matchMedia` | Layout, animation, and respecting reduced-motion settings |

**Not used:** cookies, web storage, IndexedDB, service workers, WebSockets, WebRTC, iframes, plugins, `eval()` or `new Function()`, camera, microphone, location, notifications or pop-ups.

### Network behaviour

| Direction | What happens |
|---|---|
| Your browser to your local server (`127.0.0.1`) | Gets `index.html`, `src/*.js` and `data/*.json`. |
| Anything else | **Nothing.** The application contacts no external hosts. |

### Security controls

- **Content security policy.** `index.html` sets a strict policy that only lets scripts, styles, data and fonts come from the app's own origin:
  ```
  default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:;
  font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'
  ```
  Even if someone modified the code, the browser would block requests to any outside server. `'unsafe-inline'` applies to **styles only**: scripts are limited to the app's own files.
- **Untrusted input is checked.** Scenario and profile files are treated as untrusted. Every numeric field must be a real number, every option must come from a fixed list, and there are size limits (duration, targets, waypoints, flock size). A file that fails any check is rejected with a message.
- **No code injection from data.** Text from a file, such as a scenario name, is escaped before it's displayed, so it can't add markup or scripts to the page.
- **Small and readable.** The application is about 1,600 lines of plain, commented JavaScript in nine files, so a reviewer can read all of it.

### How to verify these claims

1. **Check for remote addresses.** From the repository folder, run:
   ```
   findstr /S /I /N "http:// https:// ws:// wss://" *.html *.js *.mjs *.json
   ```
   On macOS or Linux, use `grep -rnE "https?://|wss?://" --include=*.html --include=*.js --include=*.mjs --include=*.json .`
   It should find **no matches**. The only web addresses in the repository are in the documentation.
2. **Watch the network.** Open the browser's developer tools (F12), go to the **Network** tab and reload. Every request should go to `127.0.0.1:8000`.
3. **Check for third-party code.** The repository has no `package.json` and no `node_modules`.
4. **Confirm the files.** Compare the repository with a published release, or check file hashes, with Git or PowerShell's `Get-FileHash`.

## Security

To report a security concern, see [SECURITY.md](SECURITY.md).

## License

MIT. See [LICENSE](LICENSE).
