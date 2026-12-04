# DARE Validator

Moritz Wunderwald, 2026
code@moritzwunderwald.de

A browser-based tool for reviewing, validating, correcting and merging AI-generated and
human-made video annotations of animal behaviour.

## Online

The latest release runs at <https://wunderwald.github.io/DARE/>.
Videos and annotation files are still loaded from your own computer and are never
uploaded.

## Running a release locally

1. Download the `dare-validator-<version>.zip` file from the
   [Releases](../../releases) page and unzip it.
2. In the unzipped folder, start a local web server:
   ```bash
   python3 -m http.server 8080   # requires Python
   # or
   npx serve .                   # requires Node.js
   ```
3. Open <http://localhost:8080> in Chrome or Edge.

Opening `index.html` directly (double-click) does not work. The app has to be served
over HTTP.

Video and annotation files are loaded from your own computer and are never uploaded.

## More information

For features, project structure and development setup, see the detailed
[ui/README.md](ui/README.md).
