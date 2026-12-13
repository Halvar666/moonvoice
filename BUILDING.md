# Building MoonVoice

## Requirements

- Python 3.8 or newer (standard library only for packaging)
- Node.js (for the regression tests)

## Run the complete validation and build

From the project root:

```sh
./build.sh
```

The script:

1. checks the JavaScript syntax;
2. parses the RDF/XUL XML files;
3. runs every test in `tests/`;
4. validates the voice catalogue and add-on metadata;
5. creates the XPI and source archive with deterministic ZIP metadata;
6. verifies both archives and writes SHA-256 checksums.

Artifacts are written to `dist/`:

- `MoonVoice-<version>.xpi` – installable add-on;
- `MoonVoice-<version>-source.zip` – complete source tree, tests and build documentation;
- `MoonVoice-<version>.zip` – convenience bundle containing the XPI, source archive, release notes and checksums;
- `SHA256SUMS` – checksums for the XPI and source archive.

To package without rerunning tests:

```sh
python3 tools/build.py
```

The release bundle includes `release-notes-<version>.md`; the file name must match the version in `install.rdf`. The XPI is assembled from an explicit allowlist in `tools/build.py`. Tests, build scripts, artwork and project documentation are included in the source archive but not in the installable XPI.
