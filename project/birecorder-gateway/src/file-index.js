import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { normalizeHistoryStatus } from './status.js';

const MEDIA_EXTENSIONS = new Set(['.flv', '.mp4', '.mkv', '.ts', '.m4v']);
const INDEXED_EXTENSIONS = new Set([...MEDIA_EXTENSIONS, '.xml', '.json', '.jpg', '.jpeg', '.png']);

function safeIso(value) {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? new Date(0).toISOString() : date.toISOString();
}

function extensionFormat(name) {
  const extension = path.extname(name).toLowerCase();
  return MEDIA_EXTENSIONS.has(extension) ? extension.slice(1) : null;
}

export class FileIndex {
  constructor(root, { maxDepth = 5, maxEntries = 5000, stableMs = 30_000 } = {}) {
    this.root = path.resolve(root);
    this.maxDepth = maxDepth;
    this.maxEntries = maxEntries;
    this.stableMs = stableMs;
  }

  async initialize() {
    this.root = await fs.realpath(this.root);
    const stat = await fs.stat(this.root);
    if (!stat.isDirectory()) throw new Error('recording index root is not a directory');
  }

  async scan({ activeRoomIds = [] } = {}) {
    const started = Date.now();
    const activeRooms = new Set(activeRoomIds.map(Number));
    const files = [];
    const recordings = [];
    let truncated = false;
    let rejectedLinks = 0;
    let rejectedPaths = 0;

    const walk = async (directory, depth, relativeDirectory) => {
      if (truncated || depth > this.maxDepth) return;
      let entries;
      try { entries = await fs.readdir(directory, { withFileTypes: true }); }
      catch { return; }
      entries.sort((a, b) => a.name.localeCompare(b.name));
      for (const entry of entries) {
        if (files.length >= this.maxEntries) { truncated = true; return; }
        const relative = relativeDirectory ? path.join(relativeDirectory, entry.name) : entry.name;
        const candidate = path.join(directory, entry.name);
        if (entry.isSymbolicLink()) { rejectedLinks += 1; continue; }
        try {
          const stat = await fs.lstat(candidate);
          if (stat.isSymbolicLink()) { rejectedLinks += 1; continue; }
          const real = await fs.realpath(candidate);
          const fromRoot = path.relative(this.root, real);
          if (!fromRoot || fromRoot.startsWith('..') || path.isAbsolute(fromRoot)) { rejectedPaths += 1; continue; }
          if (stat.isDirectory()) {
            if (depth < this.maxDepth) await walk(real, depth + 1, relative);
            continue;
          }
          if (!stat.isFile() || !INDEXED_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) continue;
          const id = crypto.createHash('sha256').update(relative).digest('hex').slice(0, 24);
          const recentlyModified = Date.now() - stat.mtimeMs < this.stableMs;
          const format = extensionFormat(entry.name);
          const parent = path.dirname(relative);
          const roomTitle = parent === '.' ? path.basename(entry.name, path.extname(entry.name)) : path.basename(parent);
          const directoryRoomId = Number(roomTitle.split('-')[0]);
          const activeRecording = format && activeRooms.has(directoryRoomId);
          const status = format
            ? (stat.size === 0 ? 'incomplete' : activeRecording || recentlyModified ? 'recording' : 'complete')
            : 'complete';
          files.push({
            id,
            recordingId: format ? id : '',
            name: entry.name,
            path: real,
            relativePath: relative,
            sizeBytes: stat.size,
            modifiedAt: safeIso(stat.mtime),
            status,
            format,
            roomTitle,
            statusInferred: true,
          });
          if (format) {
            const segment = entry.name.match(/_(\d{3})\.(?:flv|mp4|ts|m4v)$/i);
            recordings.push({
              id,
              roomId: 0,
              roomTitle,
              anchor: roomTitle,
              startedAt: safeIso(stat.birthtime),
              endedAt: status === 'recording' ? undefined : safeIso(stat.mtime),
              durationSeconds: 0,
              sizeBytes: stat.size,
              status: normalizeHistoryStatus(status),
              format,
              segmentNumber: segment ? Number(segment[1]) : 1,
              fileName: entry.name,
              path: real,
              favorite: false,
              source: 'filesystem-scan',
              legacyStatus: status,
              legacyInferred: true,
              durationKnown: false,
            });
          }
        } catch {
          rejectedPaths += 1;
        }
      }
    };

    await walk(this.root, 0, '');
    files.sort((a, b) => Date.parse(b.modifiedAt) - Date.parse(a.modifiedAt));
    recordings.sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
    return {
      files,
      recordings,
      scanDurationMs: Date.now() - started,
      truncated,
      rejectedLinks,
      rejectedPaths,
      statusInferred: true,
    };
  }
}
