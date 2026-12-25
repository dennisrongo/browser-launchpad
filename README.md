<p align="center">
  <a href="https://dennisrongo.github.io/browser-launchpad/">
    <img src="docs/readme/hero.webp" alt="Browser Launchpad: a new tab page with bookmarks, tasks, calendar and weather, shown in several themes" width="100%">
  </a>
</p>

<h1 align="center">Browser Launchpad</h1>

<p align="center">
  <b>Every new tab opens on your own dashboard.</b><br>
  Bookmarks, tasks, calendar, notes and weather, arranged the way you work. Free, open source, no account needed.
</p>

<p align="center">
  <a href="#get-started"><img alt="Get started" src="https://img.shields.io/badge/Get_started-2563EB?style=for-the-badge&logo=googlechrome&logoColor=white"></a>
</p>

<p align="center">
  <a href="https://github.com/dennisrongo/browser-launchpad/releases"><img alt="Latest release" src="https://img.shields.io/github/v/release/dennisrongo/browser-launchpad?label=release&color=2ea043"></a>
  <img alt="Chrome extension, Manifest V3" src="https://img.shields.io/badge/Chrome-Manifest_V3-4285F4?logo=googlechrome&logoColor=white">
  <img alt="React and TypeScript" src="https://img.shields.io/badge/React-TypeScript-3178C6?logo=react&logoColor=white">
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-2ea043"></a>
</p>

<p align="center">
  <a href="https://dennisrongo.github.io/browser-launchpad/">Website</a> ·
  <a href="#ten-widgets">Widgets</a> ·
  <a href="#eleven-themes">Themes</a> ·
  <a href="#get-started">Get started</a> ·
  <a href="docs/DEVELOPMENT.md">Development</a> ·
  <a href="docs/privacy.md">Privacy</a>
</p>

<br>

<p align="center">
  <img src="docs/readme/demo.webp" alt="Using the dashboard: switching pages, moving a widget and changing the theme" width="820">
</p>

## What you get

- **Pages for each part of your day.** Up to ten, each with its own widgets. Switch with the tabs or the arrow keys.
- **A layout you control.** One to six columns, the spacing you like, and widgets you drag into place.
- **Search across everything.** <kbd>Ctrl</kbd> <kbd>K</kbd> finds any bookmark on any page.
- **The same on every computer.** Sync through your own Google Drive, or export and import a file.
- **No keys to set up.** None of the widgets asks you for an API key.

## Ten widgets

<p align="center">
  <img src="docs/readme/widgets.webp" alt="Choosing a widget to add to the page" width="820">
</p>

| Widget | What it does |
| --- | --- |
| **Bookmarks** | Links you open every day, as a grid or a list. Drag them between widgets |
| **To-do** | Tasks with tags, priorities, due dates, filters and sorting |
| **Calendar** | Month or week view, with your Google Calendar events |
| **Google Tasks** | Your Google task lists, editable from the dashboard |
| **Kanban** | Cards that move across your own columns |
| **Notes** | Markdown notes |
| **Pomodoro** | Focus timer with breaks and a session history. It keeps time while the tab is closed |
| **Weather** | Now, the next days, and the chance of rain for the next 16 hours, for any city |
| **Clock** | Any time zone, as digits, a clock face or plain text |
| **X Timeline** | Your "For You" or "Following" feed |

The menu on each widget renames, configures, clones, moves or deletes it.

## Eleven themes

<table>
  <tr>
    <td align="center" width="33%"><img src="docs/readme/modern-light.webp" alt="Modern Light theme"><br><sub>Modern Light</sub></td>
    <td align="center" width="33%"><img src="docs/readme/dark-elegance.webp" alt="Dark Elegance theme"><br><sub>Dark Elegance</sub></td>
    <td align="center" width="33%"><img src="docs/readme/vintage-rose.webp" alt="Vintage Rose theme"><br><sub>Vintage Rose</sub></td>
  </tr>
  <tr>
    <td align="center"><img src="docs/readme/midnight-charcoal.webp" alt="Midnight Charcoal theme"><br><sub>Midnight Charcoal</sub></td>
    <td align="center"><img src="docs/readme/sage-sanctuary.webp" alt="Sage Sanctuary theme"><br><sub>Sage Sanctuary</sub></td>
    <td align="center"><img src="docs/readme/crimson-night.webp" alt="Crimson Night theme"><br><sub>Crimson Night</sub></td>
  </tr>
</table>

<details>
<summary><b>See the other five</b></summary>
<br>
<table>
  <tr>
    <td align="center" width="33%"><img src="docs/readme/caramel-comfort.webp" alt="Caramel Comfort theme"><br><sub>Caramel Comfort</sub></td>
    <td align="center" width="33%"><img src="docs/readme/arctic-frost.webp" alt="Arctic Frost theme"><br><sub>Arctic Frost</sub></td>
    <td align="center" width="33%"><img src="docs/readme/lavender-dreams.webp" alt="Lavender Dreams theme"><br><sub>Lavender Dreams</sub></td>
  </tr>
  <tr>
    <td align="center"><img src="docs/readme/plum-blossom.webp" alt="Plum Blossom theme"><br><sub>Plum Blossom</sub></td>
    <td align="center"><img src="docs/readme/sage-meadow.webp" alt="Sage Meadow theme"><br><sub>Sage Meadow</sub></td>
    <td></td>
  </tr>
</table>
</details>

Themes, columns and spacing are all in Settings, and each change is saved as you make it.

<p align="center">
  <img src="docs/readme/settings.webp" alt="Settings with themes, columns and spacing" width="820">
</p>

## Get started

You need Chrome and Node.js 18 or newer.

```bash
git clone https://github.com/dennisrongo/browser-launchpad.git
cd browser-launchpad
npm install
npm run build
```

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Choose **Load unpacked** and select the `dist` folder.
3. Open a new tab.

To update, pull the changes, build again and press the **reload button** on the extension's card. Don't remove the extension first: Chrome deletes your pages and widgets with it.

## Sync and backup

Open **Settings → Sync and backup** and connect Google Drive. Changes upload on their own, and a new tab picks up what you changed on another computer. If two computers change the same widget, the newest change wins. **Restore** brings back the copy in your Drive. You can also export everything to a JSON file and import it again.

> Drive sync, Google Calendar and Google Tasks need a Google OAuth client when you build the extension yourself. [How to set it up](docs/DEVELOPMENT.md#google-sign-in).

## Development

`npm run dev` rebuilds the extension each time you save, and `npm run e2e` runs the browser tests. [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) covers the scripts, the test setup, the project layout and the content security policy.

Ideas and bugs are welcome: [open an issue](https://github.com/dennisrongo/browser-launchpad/issues).

## License

[MIT](LICENSE)

---

<p align="center">
  Made by <a href="https://dennisrongo.com">Dennis Rongo</a> · <a href="https://www.youtube.com/@codingmenace">YouTube</a>
</p>
