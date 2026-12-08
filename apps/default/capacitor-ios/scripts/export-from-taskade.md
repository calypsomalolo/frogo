# Exporting the Frog OS Web Build from Taskade

The native iOS wrapper bundles the same Frog OS frontend that Taskade already
builds and hosts. Choose the export path that fits your release workflow.

## Option A - Use the published app URL (recommended for parity)

The production web app is published at:

```
https://calypso-safety-portal-4145.taskade.app
```

For the native build you must produce a static web-asset bundle (`index.html`,
JS, CSS, icons, fonts) rather than loading the live URL. Remote executable code
is not allowed by Apple guideline 2.5.2.

Taskade exposes the compiled bundle through:

1. Open the app in the workspace.
2. Choose **Publish → Download .tsk** (requires Pro or higher plan and owner/
   maintainer role).
3. Extract the ZIP. The web assets are located under `apps/<app-id>/dist/`.
4. Copy the contents of that `dist/` folder into `app/capacitor-ios/dist/`.
5. Run `npm run sync` from `app/capacitor-ios/`.

## Option B - Build locally from exported source

If you prefer to build the web bundle yourself on macOS:

1. Download the app source with **Publish → Download .tsk** or
   **Publish → Export to GitHub**.
2. Extract and `cd` into the app folder.
3. Install dependencies:
   ```bash
   npm install
   ```
4. Build the production bundle:
   ```bash
   npm run build
   ```
5. Copy the resulting `dist/` folder into `app/capacitor-ios/dist/`.
6. Run `npm run sync` from `app/capacitor-ios/`.

> The Taskade app template uses a custom build harness; local builds may require
> the same environment variables the platform supplies. Option A is safer for
> release parity.

## Option C - Continuous integration (future)

After the package is accepted, you can automate Option B in GitHub Actions or
GitLab CI. See `.github/workflows/ios-build.yml` (template) for a starting
workflow. That workflow has placeholder paths for the exported web-build
artifact and expects Apple signing secrets; you must replace the placeholder
`path/to/exported/dist/*` step with your real artifact source before it runs.

Keep the repository private because the bundle contains your compiled frontend,
even though it contains no API secrets.

## What goes into `dist/`

The `dist/` folder must contain at least:

- `index.html`
- `assets/` or equivalent JS/CSS bundles
- `frogo-cap-log.pdf` and other public assets referenced by the app

Do not commit `dist/` to version control. It is listed in `gitignore.md`.
