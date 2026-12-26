# YT Focus Pause

[Português do Brasil](README.pt-BR.md) · [Installation](#install-from-source) · [Settings](#settings) · [Report an issue](https://github.com/slothborn/yt-focus-pause/issues)

Switch from a YouTube tutorial to your editor and the video pauses. Return to the tab and it picks up where you left off. If you paused it yourself, it waits for you to press play.

YT Focus Pause works on desktop [YouTube](https://www.youtube.com/), including Shorts and live streams. It skips embedded players and hover previews. The popup and toolbar support English and Brazilian Portuguese.

![The YT Focus Pause popup showing the tab, window and playback settings](store/en/focus.png)

## Install from source

Download the [source ZIP](https://github.com/slothborn/yt-focus-pause/archive/refs/heads/main.zip) and extract it, or clone this repository. Install [Bun](https://bun.sh/) and run the following command from the project folder. There are no npm dependencies.

```sh
bun run build
```

### Chrome, Brave, Edge and other Chromium browsers

1. Open `chrome://extensions` or your browser’s extensions page. Enable **Developer mode**.
2. Click **Load unpacked** and choose the generated `dist/chromium` folder. Keep that folder in place.
3. Pin **YT Focus Pause** to your toolbar and refresh any open YouTube tabs.

### Firefox and Zen

1. In Firefox 140 or newer, or a compatible Zen build, open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on** and select `dist/firefox/manifest.json`.
3. Allow access to YouTube if prompted, pin the extension and refresh any open YouTube tabs.

Temporary installations last until you restart the browser. A permanent installation in standard Firefox requires a Mozilla-signed build.

## How to use it

1. **Play a video.** Auto-pause is on by default. Switch tabs, windows or virtual desktops to pause playback.
2. **Return to the video.** It resumes once the tab is visible and the window has focus. If you paused it manually, click the video or press play to resume.
3. **Open the toolbar popup** to change individual settings. Use **Alt+Shift+Y** or the **Auto-pause** switch to turn the extension’s playback controls on or off across all YouTube tabs. Your preferences are preserved.

### Keep a song or podcast playing

Start the video, open the popup and turn on **Keep this video playing**. The **BG** badge marks the exception. If opening the popup paused the video, enabling the exception resumes it. Other tabs still follow your settings.

The exception ends when you turn it off, switch videos, reload, leave the page or close the tab. It does not carry over to the next playlist item. A video exception takes precedence over the global **OFF** badge.

### Watch in a second window

Leave **Switching tabs** on and turn **Switching windows or desktops** off. You can work in another window without pausing the video. Selecting a different tab in the video’s own window still pauses it.

### Remove the play and pause delay

Turn on **Instant play and pause** to play or pause as soon as you click the main video or active Short. The center icon appears at full opacity, then fades out. This option is off by default.

With **K** or **Space**, YouTube still decides when to show the icon. The extension skips the fade-in when the animation starts. This also works with media keys when the page receives them.

Double-click for fullscreen as usual. The control bar, ads, hover previews, embedded players and inactive Shorts keep their usual behavior.

## Settings

Every switch starts on except **Instant play and pause**. Changes apply immediately and are saved in the current browser profile.

| Switch | When enabled |
| --- | --- |
| Switching tabs | Pause when you select another tab in the same window. |
| Switching windows or desktops | Pause when you switch apps or desktops, or minimize the window. |
| Resume automatically | Resume a video the extension paused when you return. Turn this off to press play each time. |
| Keep manual pauses | Keep the video paused if you paused it yourself. Turn this off to let automatic resume also restart manually paused videos. |
| Protect the first click | Prevent a click used to refocus the player from pausing a video that just resumed. A click on a manually paused video still plays it. |
| Instant play and pause | Remove YouTube’s play and pause delay on the main player and active Shorts. The center icon appears immediately and fades out. Off by default. |
| Show toolbar badges | Show **BG** for an exception and **OFF** when auto-pause is disabled. The tooltip still works with badges hidden. |
| Keyboard shortcut | Let the assigned shortcut toggle auto-pause. Your browser may still reserve the keys when this switch is off. |

To change the shortcut, open `chrome://extensions/shortcuts` in Chromium. In Firefox or Zen, open `about:addons`, click the gear and choose **Manage Extension Shortcuts**.

## Troubleshooting

- **Nothing happens.** Refresh the YouTube tab after installing or updating. Check site access, the master switch, any **BG** exception and the two pause triggers.
- **A video stays paused.** Check **Resume automatically**, then focus the YouTube window. Browser autoplay restrictions can block a restart. If several play and pause events arrive together, the extension favors staying paused. Press play to continue.
- **The exception switch is unavailable.** Open a video on www.youtube.com and enable auto-pause. Inline previews and third-party embeds are excluded.
- **Play or pause still feels delayed.** Turn on **Instant play and pause** in the popup and refresh the YouTube tab. Ads, hover previews and embedded players keep YouTube’s own behavior.

## Privacy

The extension uses local storage for settings and requests access only to `https://www.youtube.com/*`. Playback state and video exceptions stay in memory. The extension sends no network requests and keeps no watch history. Read the [privacy policy](site/index.html) or contact [Slothborn](mailto:slothborn@proton.me).

## Development

For Mozilla review, run `bun run build` with Bun 1.4.5 on Linux and compare `dist/firefox/` with the unpacked XPI. See [BUILDING.md](BUILDING.md) for setup and verification. The playback logic lives in [src/core](src/core), YouTube integration in [src/content](src/content), and popup controls in [src/popup](src/popup). After editing, rebuild, reload the extension and refresh YouTube.

| Command | Result |
| --- | --- |
| `bun test` | Run the controller and integration tests. |
| `bun run build` | Build both Manifest V3 targets. |
| `bun run package` | Build and validate the Chromium ZIP and unsigned Firefox XPI using Info-ZIP. |
| `bun run release` | Run tests, build both packages, verify the source archive with diffutils and prepare the store kit. |

The [publishing guide](store/README.md) covers both stores. The release command requires the full repository. The reviewer ZIP contains only the files needed for the build and tests. Local builds never upload anything.

## License

[MIT](LICENSE) © Slothborn. YT Focus Pause is an independent project unaffiliated with YouTube or Google.
