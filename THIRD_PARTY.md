# Third-party material

## Included in this repository

| File | Source | License |
| --- | --- | --- |
| `backend/data/eng.traineddata` | [Tesseract](https://github.com/tesseract-ocr) English model, from the npm package `@tesseract.js-data/eng` 1.0.0. Unmodified. | [Apache 2.0](licenses/Apache-2.0.txt) |
| `frontend/src/assets/eff-large-wordlist.txt` | [EFF large wordlist](https://www.eff.org/dice). Dice numbers removed. | [CC BY 3.0 US](frontend/src/assets/eff-large-wordlist.LICENSE) |

## Downloaded by `setup.command`

These are not in the repository. The ones with conditions beyond a permissive license are:

| Package | License |
| --- | --- |
| PyMuPDF | AGPL-3.0, or a commercial license from Artifex |
| pillow-heif | BSD-3-Clause for its code. The prebuilt package is GPL-2.0 because it contains x265, along with libheif and libde265 under the LGPL-3.0 |
| pikepdf | MPL-2.0 |
| DOMPurify | MPL-2.0 or Apache-2.0 |
| Archivo, IBM Plex Mono | SIL Open Font License 1.1 |

`uv.lock` and `frontend/package-lock.json` list every dependency and version.
