# Security policy

## Scope

Duck Blind Sky is a self-contained, client-side application with no third-party dependencies, no external network connections, no accounts and no stored user data. The [software inventory](README.md#software-inventory) describes exactly what it does and doesn't do.

## Reporting a concern

If you find a security issue, please open a GitHub issue that describes it. If it's sensitive, use GitHub's private vulnerability reporting on this repository instead. Please include:

- what you found and where (file and line, if you can)
- how to reproduce it, for example a scenario file that triggers it
- what you think the impact is

Because this is a student project, fixes are made on a best-effort basis.

## Design rules this project follows

- No third-party libraries, CDNs, web fonts or remote resources.
- No external APIs, webhooks, telemetry or analytics.
- No inline scripts. A content security policy limits all resources to the app's own origin.
- Scenario and profile files are untrusted input. They're checked strictly and are never run as code or inserted into the page as markup.
- No cookies or browser storage.

A change that breaks any of these rules shouldn't be merged.
