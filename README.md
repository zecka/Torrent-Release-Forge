# Torrent Release Forge

CLI tool to prepare private torrent releases from local sources.

It helps you:

- pick a source folder interactively
- discover existing `.nfo` files
- generate a new `.nfo` from `mediainfo` (optional)
- remove unwanted files/folders based on ignore patterns
- create a private `.torrent` with an adaptive piece size

## Requirements

- Node.js 20+
- pnpm 8+
- `mediainfo` installed and available in `PATH`

On macOS (Homebrew):

```bash
brew install mediainfo
```

## Install

```bash
pnpm install
```

## Configuration

Create a `.env` file at project root:

```env
TORRENT_OUTPUT_PATH=/absolute/path/to/output
TRACKER_URL=https://your-tracker.example.com/announce
SOURCE_PATHS=/path/to/releases,/path/to/more/releases
VIDEO_EXTENSIONS=mkv,mp4,avi
IGNORE_PATTERNS=.DS_Store,sample,thumbs.db
```

### Environment variables

- `TORRENT_OUTPUT_PATH`: folder where generated `.torrent` files are written.
- `TRACKER_URL`: announce URL used in the torrent metadata.
- `SOURCE_PATHS`: comma-separated list of source folders shown in the CLI.
- `VIDEO_EXTENSIONS`: comma-separated file extensions used to find video files.
- `IGNORE_PATTERNS`: comma-separated substrings used to match files/folders to delete.

## Usage

Start the CLI:

```bash
pnpm start
```

Then follow the prompts:

1. Choose a source directory.
2. Choose a file or directory inside it.
3. Choose NFO behavior: generate near source, generate in output folder, or skip.
4. Confirm deletion of unwanted files if any are found.
5. Torrent file is generated into `TORRENT_OUTPUT_PATH`.

## Notes

- Generated torrents are private (`private: true`).
- Piece size is computed automatically from total payload size.
- Current `createdBy` metadata is set to `torrent-cli` in code.

## Dev

Run type-check:

```bash
pnpm exec tsc --noEmit
```
