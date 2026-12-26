# YT Focus Pause reviewer build

Slothborn builds YT Focus Pause on Linux x86_64 with Bun 1.4.5.
Download the appropriate archive from the [Bun 1.4.5 release](https://github.com/oven-sh/bun/releases/tag/bun-v1.4.5)
and add the extracted directory containing the bun executable to PATH.
Run the steps below from the extracted source directory. The build itself
requires no dependencies, credentials or network connection.

1. Check that `bun --version` prints `1.4.5`.
2. Run `bun run build`.
3. Compare the contents of `dist/firefox/` with the extracted XPI, or
   `dist/chromium/` with the extracted Chromium ZIP.

For example, with the submitted XPI in the parent directory, use a new directory
for the extracted files and compare them byte for byte.

```sh
mkdir -p temp
printf '*\n' > temp/.gitignore
unzip -q ../yt-focus-pause-firefox.xpi -d temp/submitted
diff -r temp/submitted dist/firefox
```

The build script bundles three JavaScript entry points with Bun, copies the
popup, icons and translations, and writes the two Manifest V3 variants. There
is no minification or obfuscation. Run `bun test` for the automated tests.
To recreate the archives, install Info-ZIP zip and unzip and run
`bun run package`. Compare extracted files because ZIP timestamps can differ.
The source archive excludes release automation and store artwork, which play
no part in generating the extension.
