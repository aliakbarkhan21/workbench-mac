# WorkBench

72 everyday tools for PDFs, images, files, text and code, running entirely on your own Mac or Windows PC. WorkBench opens in your browser, but nothing you put into it leaves the machine.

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

Drop a file on the home screen and WorkBench suggests the tools that accept it. Press ⌘K, or Ctrl K on Windows, to search. **Send to** passes a result to another tool.

## Install

You need [uv](https://docs.astral.sh/uv/) and [Node.js](https://nodejs.org/) 22.12 or newer. Setup downloads the dependencies, so it needs the internet once. After that WorkBench works offline. It quits by itself about 30 seconds after you close its last tab, which clears results you have not saved. A running job finishes first, and its result stays for 10 minutes. To stop it yourself, choose **Quit WorkBench** in Settings.

### Mac with Apple Silicon

```sh
brew install uv node
git clone https://github.com/aliakbarkhan21/workbench-app.git
cd workbench-app
./setup.command
open WorkBench.app
```

### Windows 10 or 11 with an Intel or AMD processor

In PowerShell, install the requirements:

```powershell
winget install --id Git.Git -e
winget install --id astral-sh.uv -e
winget install --id OpenJS.NodeJS.LTS -e
winget install --id Microsoft.VCRedist.2015+.x64 -e
```

Open a new PowerShell window, then:

```powershell
git clone https://github.com/aliakbarkhan21/workbench-app.git
cd workbench-app
.\setup.bat
```

Open the **WorkBench** shortcut in that folder. Windows keeps its data in `%LOCALAPPDATA%\WorkBench`.

### Updates

Quit WorkBench, pull the update and run setup again. Do the same after moving the folder. Intel Macs and Linux are not supported.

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

Run the tests. On Windows, use `.venv\Scripts\python -m pytest -q` for the first line:

```sh
.venv/bin/pytest -q
cd frontend && npm test
```

## License

[AGPL-3.0](LICENSE). PyMuPDF, the PDF engine, is offered under the AGPL or a paid license. Material from other projects is listed in [THIRD_PARTY.md](THIRD_PARTY.md).
