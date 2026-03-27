import "dotenv/config";
import createTorrentFile, { type CreateTorrentOptions } from "create-torrent";
import inquirer from "inquirer";
import fs from "fs/promises";
import path from "path";

/* =======================
   CONFIG
======================= */

const TORRENT_OUTPUT_PATH = process.env.TORRENT_OUTPUT_PATH!;
const TRACKER_URL = process.env.TRACKER_URL!;
const SOURCE_PATHS = process.env.SOURCE_PATHS!.split(",").map((p) => p.trim());

const VIDEO_EXTENSIONS = process.env
  .VIDEO_EXTENSIONS!.split(",")
  .map((e) => e.trim().toLowerCase())
  .map((e) => (e.startsWith(".") ? e : `.${e}`));

const IGNORE_PATTERNS = process.env
  .IGNORE_PATTERNS!.split(",")
  .map((e) => e.trim());

const TARGET_MAX_TORRENT_SIZE_BYTES = 10 * 1024 * 1024;
const TARGET_PIECE_COUNT = 2048;
const PIECE_HASH_SIZE_BYTES = 20;
const METADATA_OVERHEAD_BYTES = 64 * 1024;
const MIN_PIECE_SIZE_BYTES = 256 * 1024;
const PREFERRED_MAX_PIECE_SIZE_BYTES = 8 * 1024 * 1024;
const ABSOLUTE_MAX_PIECE_SIZE_BYTES = 64 * 1024 * 1024;

function createTorrentBuffer(
  input: string,
  options: CreateTorrentOptions,
): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    createTorrentFile(input, options, (error, torrent) => {
      if (error) {
        reject(error);
        return;
      }

      resolve(torrent);
    });
  });
}

/* =======================
   UTILS
======================= */

async function getRecursiveFiles(dir: string): Promise<string[]> {
  const stat = await fs.stat(dir);
  if (!stat.isDirectory()) {
    return [dir];
  }

  const entries = await fs.readdir(dir, { withFileTypes: true });
  const results = await Promise.all(
    entries.map(async (entry) => {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) return getRecursiveFiles(full);
      return [full];
    }),
  );
  return results.flat();
}

async function getRecursivePaths(dir: string): Promise<string[]> {
  const stat = await fs.stat(dir);
  if (!stat.isDirectory()) {
    return [dir];
  }

  const entries = await fs.readdir(dir, { withFileTypes: true });
  const results = await Promise.all(
    entries.map(async (entry) => {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        return [full, ...(await getRecursivePaths(full))];
      }
      return [full];
    }),
  );
  return results.flat();
}

function matchIgnore(filePath: string): boolean {
  return IGNORE_PATTERNS.some((pattern) => filePath.includes(pattern));
}

async function findFilesByExt(dir: string, exts: string[]) {
  const files = await getRecursiveFiles(dir);
  return files.filter((f) => exts.includes(path.extname(f).toLowerCase()));
}

async function getDirectorySize(dir: string): Promise<number> {
  const files = await getRecursiveFiles(dir);
  let total = 0;
  for (const file of files) {
    try {
      const stat = await fs.stat(file);
      total += stat.size;
    } catch {}
  }
  return total;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(value, max));
}

function roundUpToPowerOfTwo(value: number): number {
  if (value <= 1) {
    return 1;
  }

  return 2 ** Math.ceil(Math.log2(value));
}

function estimateTorrentSizeBytes(
  totalSizeBytes: number,
  pieceLengthBytes: number,
): number {
  const pieceCount = Math.ceil(totalSizeBytes / pieceLengthBytes);
  return METADATA_OVERHEAD_BYTES + pieceCount * PIECE_HASH_SIZE_BYTES;
}

function computePieceSize(sizeBytes: number): number {
  const rawPieceSizeBytes = sizeBytes / TARGET_PIECE_COUNT;
  let pieceSizeBytes = clamp(
    roundUpToPowerOfTwo(rawPieceSizeBytes),
    MIN_PIECE_SIZE_BYTES,
    PREFERRED_MAX_PIECE_SIZE_BYTES,
  );

  while (
    estimateTorrentSizeBytes(sizeBytes, pieceSizeBytes) >
      TARGET_MAX_TORRENT_SIZE_BYTES &&
    pieceSizeBytes < ABSOLUTE_MAX_PIECE_SIZE_BYTES
  ) {
    pieceSizeBytes *= 2;
  }

  return Math.round(pieceSizeBytes / 1024);
}

function getBaseNameWithoutExt(filePath: string): string {
  return path.basename(filePath, path.extname(filePath));
}

async function pathExists(targetPath: string): Promise<boolean> {
  try {
    await fs.access(targetPath);
    return true;
  } catch {
    return false;
  }
}

/* =======================
   NFO
======================= */

async function findNfoFiles(dir: string) {
  return findFilesByExt(dir, [".nfo"]);
}

async function findVideoFiles(dir: string) {
  return findFilesByExt(dir, VIDEO_EXTENSIONS);
}

async function selectVideoFile(targetPath: string) {
  const videos = await findVideoFiles(targetPath);

  if (videos.length === 0) {
    throw new Error("No video files were found for NFO generation.");
  }

  if (videos.length === 1) {
    return videos[0];
  }

  const { file } = await inquirer.prompt([
    {
      type: "list",
      name: "file",
      message: "Choose the video file to inspect with MediaInfo",
      choices: videos,
    },
  ]);

  return file as string;
}

async function findMatchingOutputNfoFiles(targetPath: string) {
  if (!(await pathExists(TORRENT_OUTPUT_PATH))) {
    return [] as string[];
  }

  const sourceVideos = await findVideoFiles(targetPath);
  const matchingNames = new Set(
    sourceVideos.map((videoPath) => getBaseNameWithoutExt(videoPath)),
  );

  if (matchingNames.size === 0) {
    matchingNames.add(getBaseNameWithoutExt(targetPath));
  }

  const outputNfos = await findNfoFiles(TORRENT_OUTPUT_PATH);
  return outputNfos.filter((nfoPath) =>
    matchingNames.has(getBaseNameWithoutExt(nfoPath)),
  );
}

function getDestinationNfoPath(videoFile: string) {
  return path.join(
    TORRENT_OUTPUT_PATH,
    `${getBaseNameWithoutExt(videoFile)}.nfo`,
  );
}

async function generateNfo(videoFile: string, outputPath?: string) {
  const nfoPath = outputPath ?? videoFile.replace(/\.[^/.]+$/, ".nfo");

  const { execa } = await import("execa");
  const { stdout } = await execa("mediainfo", [videoFile]);
  await fs.mkdir(path.dirname(nfoPath), { recursive: true });
  await fs.writeFile(nfoPath, stdout);

  console.log(`✅ NFO generated: ${nfoPath}`);
}

function printDiscoveredNfoFiles(label: string, files: string[]) {
  if (files.length === 0) {
    return;
  }

  console.log(label);
  files.forEach((filePath) => console.log(`- ${filePath}`));
}

/* =======================
   CLEAN
======================= */

async function scanUnwanted(dir: string) {
  const paths = await getRecursivePaths(dir);
  return paths.filter((p) => matchIgnore(p));
}

async function deleteUnwanted(paths: string[]) {
  for (const p of paths) {
    try {
      const stat = await fs.stat(p);
      if (stat.isDirectory()) {
        await fs.rm(p, { recursive: true, force: true });
      } else {
        await fs.unlink(p);
      }
    } catch {}
  }
}

/* =======================
   TORRENT
======================= */

async function createTorrent(targetPath: string) {
  const size = await getDirectorySize(targetPath);
  const pieceSizeKb = computePieceSize(size);

  console.log(`📦 Size: ${(size / 1024 / 1024 / 1024).toFixed(2)} GB`);
  console.log(`🧩 Piece size: ${pieceSizeKb} KB`);

  const name = path.basename(targetPath) + ".torrent";
  const output = path.join(TORRENT_OUTPUT_PATH, name);
  const torrent = await createTorrentBuffer(targetPath, {
    announceList: [[TRACKER_URL]],
    createdBy: "torrent-cli",
    pieceLength: pieceSizeKb * 1024,
    private: true,
  });

  await fs.mkdir(path.dirname(output), { recursive: true });
  await fs.writeFile(output, torrent);

  console.log(`✅ Torrent created: ${output}`);
}

/* =======================
   FLOW
======================= */

export async function run() {
  const { source } = await inquirer.prompt([
    {
      type: "list",
      name: "source",
      message: "Choose a source directory",
      choices: SOURCE_PATHS,
    },
  ]);

  const items = await fs.readdir(source);
  const { selected } = await inquirer.prompt([
    {
      type: "list",
      name: "selected",
      message: "Choose a file or directory",
      choices: items,
    },
  ]);

  const targetPath = path.join(source, selected);

  /* NFO */

  const sourceNfos = await findNfoFiles(targetPath);
  const outputNfos = await findMatchingOutputNfoFiles(targetPath);

  if (sourceNfos.length === 0 && outputNfos.length === 0) {
    console.log(
      "⚠️ No NFO was found in the source selection or in the torrent output directory.",
    );
  } else {
    console.log("");
    console.log("===== 🔍 NFO discovery: ======");
    printDiscoveredNfoFiles(
      "📄 NFO files found in the source selection:",
      sourceNfos,
    );
    console.log("");
    printDiscoveredNfoFiles(
      "📄 Matching NFO files found in the torrent output directory:",
      outputNfos,
    );
    console.log("");
  }

  const { nfoAction } = await inquirer.prompt([
    {
      type: "list",
      name: "nfoAction",
      message: "How would you like to handle the NFO?",
      choices: [
        {
          name: "Generate an NFO next to the source video",
          value: "source",
        },
        {
          name: "Generate an NFO in the torrent output directory",
          value: "destination",
        },
        {
          name: "Do not generate an NFO",
          value: "skip",
        },
      ],
    },
  ]);

  if (nfoAction !== "skip") {
    const videoFile = await selectVideoFile(targetPath);

    if (nfoAction === "source") {
      await generateNfo(videoFile);
    } else {
      await generateNfo(videoFile, getDestinationNfoPath(videoFile));
    }
  }

  /* CLEAN */

  const unwanted = await scanUnwanted(targetPath);

  if (unwanted.length > 0) {
    console.log("🧹 Unwanted files:");
    unwanted.forEach((f) => console.log(`- ${f}`));

    const { confirm } = await inquirer.prompt([
      {
        type: "confirm",
        name: "confirm",
        message: "Delete these items before creating the torrent?",
        default: true,
      },
    ]);

    if (!confirm) {
      console.log("❌ Aborted");
      process.exit(1);
    }

    await deleteUnwanted(unwanted);
    console.log("✅ Cleaned");
  }

  /* TORRENT */

  await createTorrent(targetPath);
}
