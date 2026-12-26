# Publishing YT Focus Pause

Use the same tested revision for each upload. Never upload the store kit as an extension.
The developer owns the store accounts, agreements, contact verification and submission.

## Generate the submission files

Run `bun run release` from the project root on Linux with Bun 1.4.5, Info-ZIP
and diffutils. The command runs tests, packages both targets and rebuilds from
the source archive to compare every extracted file. It does not publish anything.

| File under dist/ | Destination |
| --- | --- |
| yt-focus-pause-firefox.xpi | Mozilla extension upload, unsigned |
| yt-focus-pause-source.zip | Separate Mozilla source code upload |
| yt-focus-pause-chromium.zip | Chrome Web Store item upload |
| yt-focus-pause-store.zip | Extract locally for listing text, images and policy |

The GitHub Actions workflow **Build store packages** also runs manually or
on a pushed version tag such as `v1.0.0`. The tag must match package.json.
Download the Actions artifact and extract the outer archive before uploading.
The workflow has read-only repository access and uses no store credentials.

## Publish the policy before submitting

1. Use `slothborn@proton.me` for public support and privacy inquiries on both stores. Complete any email verification requested by the dashboards. Use the public repository for issue reports.
2. Confirm that this repository supports public Pages and has no other Pages site to preserve. In **Settings → Pages**, choose **GitHub Actions** as the source. If unavailable, upload just site/index.html to a public HTTPS host and use that URL. The page is self-contained and does not require a public source repository.
3. Run **Publish privacy page** on the default branch. This manual workflow deploys only the site directory.
4. Check the deployment URL in a signed-out browser, including the language link. Use the actual deployed URL in both stores. Expected links are [English](https://slothborn.github.io/yt-focus-pause/) and [Português](https://slothborn.github.io/yt-focus-pause/#pt-BR). These addresses assume the default Pages domain.
5. If the policy changes, update the date and run the workflow again.

## Listing fields

Use **YT Focus Pause** as the name. Choose a video or productivity category where available.
Select free, public distribution and desktop support.
Use [the project](https://github.com/slothborn/yt-focus-pause) as the homepage.
Copy each section separately from [English](en/listing.md) and [Brazilian Portuguese](pt-BR/listing.md).
Omit the Markdown headings. Chrome reads the name and summary from the uploaded locale files.

| Asset | Use |
| --- | --- |
| icon.png | 128 × 128 store icon with transparent padding |
| focus.png, exception.png, manual.png | Three 1280 × 800 screenshots in this order, per language |
| small.png | 440 × 280 promotional tile per language |
| marquee.png | 1400 × 560 promotional image per language |

The artwork pairs the actual Firefox popup with an illustrated background.
If the controls change, refresh the screenshots in both languages.

## Chrome Web Store

Register in the [developer dashboard](https://chrome.google.com/webstore/devconsole), enable two-step verification and complete the publisher details. Create an item, upload the Chromium ZIP, enter both listings and fill out **Privacy practices** and **Distribution**. Review the preview before submitting.

### Single purpose

Control YouTube playback when the user leaves or returns to a tab or window, including user-selected exceptions for background playback.

### Permission justifications

- **storage** saves the master switch and seven feature preferences locally so settings persist across sessions and apply to open YouTube tabs.
- `https://www.youtube.com/*` allows the extension to find matching tabs, observe focus and visibility, pause and resume the main player, and identify the current video for a tab-specific exception. It runs only in the top frame. No other site access is requested.
- **Remote code** is not used. All executable extension code is included in the package.

### Data handling

The extension reads YouTube URLs and video IDs, tab selection, page visibility, focus, playback state and player click timing and target locally to implement playback controls. Settings are stored in the browser profile. Video exceptions stay in memory. The extension transmits no data off-device and does not sell, share or use data for ads, analytics or credit decisions. It stores no viewing history.

Provide the public policy URL. Answer collection questions using the dashboard's definition of collection. Disclose local processing wherever requested, including website activity and interactions. Review the certifications before accepting them.

## Mozilla Add-ons

Sign in to the [Developer Hub](https://addons.mozilla.org/developers/) with two-factor authentication. Choose **Submit a New Add-on → On this site** for a public listing. Upload the Firefox XPI. Select desktop Firefox and the MIT license. Enter both listings, the policy and support details. The Firefox manifest declares no data collection or transmission. Use `yt-focus-pause@slothborn.github.io` for this add-on and keep the same ID for updates.

Answer **Yes** when asked about generated code. Upload the source ZIP separately. Review validation messages before submission. See [Mozilla’s source instructions](https://extensionworkshop.com/documentation/publish/source-code-submission/).

### Reviewer notes

Bun bundles the JavaScript modules without minification. The source ZIP includes BUILDING.md. Use Bun 1.4.5 and run `bun run build` from the extracted source root. No dependency install or network access is required for the build. The Firefox files are under dist/firefox. No account or credentials are required for the extension.

1. Allow access to www.youtube.com. Open a public video, start playback and switch tabs. Return to the focused tab and confirm playback resumes.
2. Pause manually, then switch away and return. The video stays paused. Clicking the paused video plays it normally.
3. Start playback and enable **Keep this video playing**. Switch away and verify that the video keeps playing. The toolbar shows BG by default. Reload the page to clear the exception.
4. Turn off **Resume automatically**. Switch away during playback and return. The video stays paused. Restore defaults before testing the shortcut.

## Updates

Increment the version in package.json, update both sets of release notes and run the release command again. Upload new packages to the existing items. Supply matching source to Mozilla each time. Confirm that the release passes review in each dashboard before sharing a store link.
