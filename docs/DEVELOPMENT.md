# Development

[Back to the README](../README.md)

## Set up

```bash
git clone https://github.com/dennisrongo/browser-launchpad.git
cd browser-launchpad
npm install
npm run dev
```

Then load the `dist` folder in Chrome: open `chrome://extensions`, turn on **Developer mode**, choose **Load unpacked** and select `dist`. Node.js 18 or newer.

> **Do not remove and re-add the extension during development.** That clears Chrome Storage and you lose your pages and widgets. Use the **reload button** on the extension card in `chrome://extensions`.

## Available Scripts

| Command | Description |
|---------|-------------|
| `npm run dev` | Rebuild `dist/` each time a file changes. Reload the extension to see it |
| `npm run build` | Production build (runs TypeScript check then Vite build) |
| `npm run lint` | Run ESLint on .ts/.tsx files |
| `npm run type` | TypeScript type check (no emit) |
| `npm run e2e` | Build the extension, then run the Playwright end-to-end suite (see below) |

## End-to-End Tests

```bash
npm run e2e
```

This builds the extension into `dist/` and runs the Playwright suite in `e2e/` against it. To run part of the suite without rebuilding (build first if the source changed):

```bash
npx playwright test e2e/widgets.spec.ts -g "weather"
```

**Browser setup.** Each test loads the unpacked extension into Playwright's Chromium, not your installed Chrome (recent Chrome ignores `--load-extension`). Install it once with `npx playwright install chromium`. If Playwright wants a Chromium revision other than the one you have cached, set `PW_CHROMIUM_PATH` to the full Chromium executable (not `chrome-headless-shell`, which does not load extensions):

```powershell
$env:PW_CHROMIUM_PATH = "$env:LOCALAPPDATA\ms-playwright\chromium-<revision>\chrome-win64\chrome.exe"
```

On macOS or Linux, point it at the Chromium binary inside the same `ms-playwright` cache folder.

**It never takes your mouse or keyboard.** Chromium runs headless and the tests drive the page over the debugging protocol, so you can keep working while the suite runs.

**Writing tests** (`e2e/fixtures.ts`, `e2e/seed.ts`). Every test gets a throwaway browser profile. Seed `chrome.storage` before the page loads, then open it:

```ts
await seedStorage({ pages: [makePage([makeWidget('notes', { content: '# Hi' }, { id: 'notes-1', title: 'My Notes' })])] })
const page = await openNewTab()
```

`openNewTab({ time })` freezes the page clock for time-dependent widgets.

**Error guard.** Every test fails if the page logs a console error, throws an uncaught exception, or requests a host the test did not stub (all `http(s)` traffic is blocked unless a stub answers it). For an error a test expects, allow it explicitly:

```ts
test.use({ allowedErrors: [/status of 500/] })
```

`e2e/guards.spec.ts` proves the guard fires and stays quiet when it should.

**Network stubs** (`e2e/stubs.ts`). `stubWeather`, `stubGoogleAuth` (a fake token plus an empty Drive sync), `stubGoogleTasks` and `stubGoogleCalendar` answer the widgets' calls and return the requests they received, so a test can assert on what was sent.

**Themes.** `e2e/themes.spec.ts` measures the contrast of the text and check marks in every theme and fails under the WCAG AA minimum.

**Pictures.** `e2e/screenshots.spec.ts` checks nothing; it photographs a demo dashboard so a visual change can be reviewed. It is skipped unless you name a folder:

```bash
SCREENSHOTS=./shots SCREENSHOT_THEMES=modern-light,dark-elegance SCREENSHOT_WIDTHS=1440,400 npx playwright test e2e/screenshots.spec.ts
```

**Another build.** Set `E2E_DIST` to a folder to test that build instead of `dist/`, for example to show that a new test fails on the old version.

**Known quirk.** Occasionally Chromium does not close within 10 seconds. The fixture then kills that test's browser and adds a `teardown-hang` annotation to the test result; the cause is not yet known.

## Project Structure

```
browser-launchpad/
├── src/
│   ├── components/     # React components (Dialog, Header, WidgetCard, settings, etc.)
│   ├── hooks/          # Dashboard state, drag and drop, storage values
│   ├── widgets/        # Widget implementations (BookmarkWidget, WeatherWidget, etc.)
│   ├── services/       # API and storage services (storage, googleDriveSync, googleCalendar)
│   ├── types/          # TypeScript type definitions
│   ├── utils/          # Utility functions (theme, logger, weather, calendar, etc.)
│   ├── App.tsx         # Main application component
│   ├── background.ts   # Chrome extension service worker
│   └── main.tsx        # Extension entry point
├── public/
│   ├── manifest.json   # Chrome Extension manifest
│   └── newtab.html    # New tab page HTML
├── e2e/                # Playwright end-to-end tests, fixtures and network stubs
├── dist/               # Build output
├── package.json
├── playwright.config.ts
└── vite.config.ts
```

## Google sign-in

Drive sync, Google Calendar and Google Tasks need an OAuth client of your own when you build the extension yourself:

1. In the Google Cloud console, create an OAuth client of the type "Chrome extension" for your extension ID
2. Enable the Google Drive, Google Calendar and Google Tasks APIs for that project
3. Replace the placeholder OAuth client ID in `public/manifest.json`
4. Rebuild the extension: `npm run build`
5. Reload the extension in Chrome
6. Open Settings > Sync and backup and click **Connect**

Once connected, you can:
- Changes upload on their own, and a new tab picks up changes from your other devices. **Sync now** does both at once
- **Restore** brings back the copy that is saved in your Drive

## Content Security Policy

The Content Security Policy is defined in **two places** and must be kept in sync:

1. `public/manifest.json` - `content_security_policy.extension_pages`
2. `newtab.html` - `<meta http-equiv="Content-Security-Policy">`

When adding new API endpoints, update the `connect-src` directive in **both files**.

## Tech Stack

- **Frontend**: React 18 + TypeScript
- **Build Tool**: Vite
- **Styling**: Tailwind CSS
- **Platform**: Chrome Extension Manifest v3
- **Storage**: Chrome Storage API
- **DnD**: @dnd-kit for drag and drop
