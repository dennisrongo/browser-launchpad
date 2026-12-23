# Browser Launchpad

A modern Chrome Extension that replaces the new tab page with a customizable, widget-based dashboard.

## Features

### Multi-Page Dashboard
- Create up to 10 separate pages, each with its own widgets
- Switch pages with the tabs in the header or the left and right arrow keys
- Choose **Edit pages** to add, rename, reorder or delete pages
- Search every bookmark on every page from the header (`Ctrl+K`)

### Widget System

| Widget | Description |
|--------|-------------|
| **Bookmarks** | Links you open every day, as a grid or a list. Drag them between widgets |
| **To-do** | Tasks with tags, priorities, due dates, filters and sorting |
| **Calendar** | Month or week view, with your Google Calendar events |
| **Google Tasks** | Your Google task lists, editable from the dashboard |
| **Clock** | Any time zone, as a digital dial, a clock face or plain text |
| **Weather** | Current conditions, the next days and the chance of rain for the next 16 hours, for any city |
| **Pomodoro** | Focus timer with short and long breaks and a session history. It keeps time while the tab is closed |
| **Notes** | Markdown notes |
| **Kanban** | Cards that move across your own columns |
| **X Timeline** | Your "For You" or "Following" feed |

#### Widget Interactions
- **Drag** a widget by its header to move it within or between columns
- **The menu on each widget** renames, configures, clones, moves it to another page or deletes it

### Themes

Choose from 11 beautiful themes:

| Theme | Description |
|-------|-------------|
| **Modern Light** | Clean, bright light theme |
| **Dark Elegance** | Sophisticated dark theme |
| **Vintage Rose** | Warm, nostalgic rose tones |
| **Sage Sanctuary** | Calming green sanctuary |
| **Midnight Charcoal** | Deep charcoal dark theme |
| **Lavender Dreams** | Soft purple lavender aesthetic |
| **Caramel Comfort** | Warm caramel brown tones |
| **Arctic Frost** | Cool blue-white frost theme |
| **Crimson Night** | Bold crimson dark theme |
| **Plum Blossom** | Rich plum purple tones |
| **Sage Meadow** | Fresh green meadow colors |

### Layout Customization

- **Grid columns**: Adjust from 1 to 6 columns
- **Space between widgets**: Adjust the gap in pixels
- Fully responsive layout adapts to your screen size

### Data Management

- **Import/Export**: Backup and restore all your data as JSON
- **Google Drive Sync**: Keeps pages, widgets (including notes, tasks and Pomodoro history), theme and layout the same on every device. When two devices change the same widget at once, the newest change wins

## Screenshots

### Dashboard Overview
![Dashboard Overview](public/screenshots/1.png)

### Theme & Layout Settings
Eleven themes, 1 to 6 columns and adjustable spacing. Changes are saved as you make them.

![Theme & Layout Settings](public/screenshots/2.png)

### Sync and Backup
Sync through Google Drive, or export and import a file.

![Sync and Backup Settings](public/screenshots/3.png)

### Widget Selection
![Widget Selection](public/screenshots/4.png)

## Tech Stack

- **Frontend**: React 18 + TypeScript
- **Build Tool**: Vite
- **Styling**: Tailwind CSS
- **Platform**: Chrome Extension Manifest v3
- **Storage**: Chrome Storage API
- **DnD**: @dnd-kit for drag and drop

## Getting Started

### Prerequisites

- Node.js 18+ and npm/pnpm
- Chrome browser for development and testing

### Installation

1. Clone the repository:
   ```bash
   git clone <repository-url>
   cd browser-launchpad
   ```

2. Install dependencies:
   ```bash
   npm install
   ```

3. Start the development server:
   ```bash
   npm run dev
   ```

4. Load the extension in Chrome:
   - Open `chrome://extensions`
   - Enable "Developer mode"
   - Click "Load unpacked"
   - Select the `dist` folder

5. Open a new tab to see the extension!

## Development

### Available Scripts

| Command | Description |
|---------|-------------|
| `npm run dev` | Start development server with hot reload (port 8080) |
| `npm run build` | Production build (runs TypeScript check then Vite build) |
| `npm run lint` | Run ESLint on .ts/.tsx files |
| `npm run type` | TypeScript type check (no emit) |
| `npm run e2e` | Build the extension, then run the Playwright end-to-end suite (see below) |

### End-to-End Tests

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

### Project Structure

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

## Configuration

### Google Drive Sync

To enable Google Drive backup:

1. In the Google Cloud console, create an OAuth client of the type "Chrome extension" for your extension ID
2. Enable the Google Drive, Google Calendar and Google Tasks APIs for that project
3. Replace the placeholder OAuth client ID in `public/manifest.json`
4. Rebuild the extension: `npm run build`
5. Reload the extension in Chrome
6. Open Settings > Sync and backup and click **Connect**

Once connected, you can:
- Changes upload on their own, and a new tab picks up changes from your other devices. **Sync now** does both at once
- **Restore** brings back the copy that is saved in your Drive

### CSP Configuration

The Content Security Policy is defined in **two places** and must be kept in sync:

1. `public/manifest.json` - `content_security_policy.extension_pages`
2. `newtab.html` - `<meta http-equiv="Content-Security-Policy">`

When adding new API endpoints, update the `connect-src` directive in **both files**.

## Important Notes

- **Do not remove and re-add the extension during development** - this clears Chrome Storage and you will lose your pages and widgets. Instead, use the **reload button** on the extension card in `chrome://extensions`.

## Credits

Created by **Dennis Rongo**

## License

MIT
