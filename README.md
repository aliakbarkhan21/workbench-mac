# WorkBench

72 everyday tools for PDFs, images, files, text and code, running entirely on your own Mac. WorkBench opens in your browser, but nothing you put into it leaves the machine.

![WorkBench home screen, with one color block per category](docs/images/home.png)

## What it does

| Category | Tools | Examples |
| --- | ---: | --- |
| PDF | 17 | Merge, split, organize, compress, OCR, fill forms, redact, add or remove a password |
| Developer | 12 | Format JSON and SQL, test regex, decode JWTs, explain cron |
| Text | 11 | Compare text, edit Markdown, clean up and sort lines |
| Images | 10 | Convert HEIC and AVIF, resize, crop, stitch, strip location data |
| Utilities | 7 | Units, dates, time zones, QR codes |
| Design | 6 | Palettes, contrast, gradients, type scales |
| Files | 6 | Checksums, ZIPs, batch rename, find duplicates |
| Security | 3 | Passwords, passphrases, secret keys |

Drop a file on the home screen and WorkBench suggests the tools that accept it. Press ⌘K to search. **Send to** passes a result to another tool.

## Install

You need a Mac with Apple Silicon, [uv](https://docs.astral.sh/uv/) and [Node.js](https://nodejs.org/) 22.12 or newer. With Homebrew:

```sh
brew install uv node
git clone https://github.com/aliakbarkhan21/workbench-mac.git
cd workbench-mac
./setup.command
open WorkBench.app
```

Setup downloads the dependencies, so it needs the internet once. After that WorkBench works offline. To stop it, choose **Quit WorkBench** in Settings.

Run `./setup.command` again after pulling an update or moving the folder. Intel Macs, Windows and Linux are not supported.

## Privacy

- The server listens on `127.0.0.1` only and rejects requests from other websites.
- No analytics, remote fonts or CDNs.
- Your original files are never changed. Results are new files.
- Recents keep the tool and file name, never the contents. Generated passwords are not stored.

## Known limits

- OCR reads printed English only and does not turn sideways pages.
- Redact PDF finds text, not words inside pictures. Check the result before you share it.
- Stamp and Sign places a picture. It is not a certificate signature.

## How it is built

The frontend is React, TypeScript and Vite. The backend is Python and FastAPI, with PyMuPDF, pikepdf and Pillow doing the file work. Each tool is a JSON manifest in `manifests/` plus one handler, and a shared page builds the form from the manifest.

Run the tests:

```sh
.venv/bin/pytest -q
cd frontend && npm test
```

## License

[AGPL-3.0](LICENSE). PyMuPDF, the PDF engine, is offered under the AGPL or a paid license. Material from other projects is listed in [THIRD_PARTY.md](THIRD_PARTY.md).
