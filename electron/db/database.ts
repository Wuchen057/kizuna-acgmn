import fs from 'node:fs';
import path from 'node:path';
import initSqlJs, { type Database, type SqlValue } from 'sql.js';
import type {
  AddPlaylistTrackInput,
  AnnualReportData,
  AnnualReportDimension,
  AnnualTopImdbEpisode,
  CharacterInfo,
  ContentSource,
  CreateManualMediaInput,
  DanmakuItem,
  DanmakuMode,
  DashboardStats,
  LastPlayState,
  MediaDetailBundle,
  MediaEpisode,
  MediaItem,
  MediaNote,
  MediaRelation,
  MediaStatus,
  MediaType,
  MusicPlaylistDetail,
  MusicPlaylistSummary,
  MusicPlaylistTrack,
  OnlineAnimeEpisode,
  StaffMember,
  UpdateEpisodeInput,
  UpdateMediaInput,
  UserPreferences,
} from '../../shared/types';

export const DEFAULT_PREFERENCES: UserPreferences = {
  dynamicTheme: true,
  accentPreset: 'indigo',
  wallpaperMode: 'builtin',
  wallpaperBuiltin: 'aurora',
  wallpaperCustomPath: null,
  wallpaperOpacity: 0.28,
  wallpaperBlur: 8,
  dandanAppId: '',
  dandanAppSecret: '',
  customDanmakuApi: '',
  biliSessdata: '',
  biliJct: '',
  biliUserName: '',
  biliUserAvatar: '',
  mpvPath: '',
  preferMpvForLocal: false,
  mpvHardwareDecode: true,
  mpvAnime4K: true,
  autoCheckUpdate: true,
  updateMirrorUrl: '',
};

function parseReleaseInfo(releaseDate: string): { year: number | null; season: string | null } {
  const match = releaseDate.match(/^(\d{4})(?:-(\d{1,2}))?/);
  if (!match) return { year: null, season: null };
  const year = Number(match[1]);
  const month = match[2] ? Number(match[2]) : null;
  if (!month) return { year, season: `${year}` };
  let seasonLabel = '冬';
  if (month >= 4 && month <= 6) seasonLabel = '春';
  else if (month >= 7 && month <= 9) seasonLabel = '夏';
  else if (month >= 10) seasonLabel = '秋';
  return { year, season: `${year} ${seasonLabel}` };
}

function safeJsonParse<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function todayDateKey(iso?: string): string {
  return (iso || new Date().toISOString()).slice(0, 10);
}

interface NativeDatabaseLike {
  exec: (sql: string) => void;
  prepare: (sql: string) => {
    all: (...params: unknown[]) => Array<Record<string, unknown>>;
    get: (...params: unknown[]) => Record<string, unknown> | undefined;
    run: (...params: unknown[]) => { lastInsertRowid?: number | bigint };
  };
  close: () => void;
}

export class KizunaDatabase {
  private nativeDb: NativeDatabaseLike | null = null;
  private wasmDb: Database | null = null;
  private dbPath: string;
  private persistTimer: ReturnType<typeof setTimeout> | null = null;
  private dirty = false;
  public engineName = 'unknown';

  constructor(dbPath: string) {
    this.dbPath = dbPath;
  }

  async init(): Promise<void> {
    const dir = path.dirname(this.dbPath);
    fs.mkdirSync(dir, { recursive: true });

    // Prefer Node 22+ native C++ node:sqlite (incremental WAL disk writes, zero full-file export!)
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const nodeSqlite = require('node:sqlite') as { DatabaseSync: new (p: string) => NativeDatabaseLike };
      if (nodeSqlite?.DatabaseSync) {
        this.nativeDb = new nodeSqlite.DatabaseSync(this.dbPath);
        this.nativeDb.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON;');
        this.engineName = 'node:sqlite (原生 C++ WAL 增量落盘)';
      }
    } catch {
      this.nativeDb = null;
    }

    // Fallback to sql.js with debounced persistence if native node:sqlite is unavailable
    if (!this.nativeDb) {
      const SQL = await initSqlJs({
        locateFile: (file: string) => require.resolve(`sql.js/dist/${file}`),
      });

      if (fs.existsSync(this.dbPath)) {
        const buffer = fs.readFileSync(this.dbPath);
        this.wasmDb = new SQL.Database(buffer);
      } else {
        this.wasmDb = new SQL.Database();
      }
      this.wasmDb.run('PRAGMA foreign_keys = ON;');
      this.engineName = 'sql.js (WASM 防抖批量落盘)';
    }

    this.createSchema();
    this.seedDefaultSources();
    this.seedDefaultPlaylists();
    this.flushSync();
  }

  private execRaw(sql: string): void {
    if (this.nativeDb) {
      this.nativeDb.exec(sql);
    } else if (this.wasmDb) {
      this.wasmDb.run(sql);
    }
  }

  private createSchema(): void {
    this.execRaw(`
      CREATE TABLE IF NOT EXISTS media_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        media_type TEXT NOT NULL,
        title TEXT NOT NULL,
        original_title TEXT DEFAULT '',
        cover_url TEXT DEFAULT '',
        local_cover_path TEXT,
        release_date TEXT DEFAULT '',
        release_year INTEGER,
        release_season TEXT,
        rating_external REAL,
        rating_personal REAL,
        status TEXT NOT NULL DEFAULT 'planned',
        progress INTEGER NOT NULL DEFAULT 0,
        total_units INTEGER,
        synopsis TEXT DEFAULT '',
        tags_json TEXT DEFAULT '[]',
        staff_json TEXT DEFAULT '[]',
        characters_json TEXT DEFAULT '[]',
        bangumi_id INTEGER,
        local_folder_path TEXT,
        added_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        finished_at TEXT
      );

      CREATE INDEX IF NOT EXISTS idx_media_type ON media_items(media_type);
      CREATE INDEX IF NOT EXISTS idx_media_bangumi ON media_items(bangumi_id);
      CREATE INDEX IF NOT EXISTS idx_media_release ON media_items(release_year DESC, release_date DESC);

      CREATE TABLE IF NOT EXISTS media_episodes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        media_id INTEGER NOT NULL REFERENCES media_items(id) ON DELETE CASCADE,
        number REAL NOT NULL,
        sort INTEGER NOT NULL DEFAULT 0,
        title TEXT DEFAULT '',
        title_cn TEXT DEFAULT '',
        air_date TEXT DEFAULT '',
        duration TEXT DEFAULT '',
        watched INTEGER NOT NULL DEFAULT 0,
        last_position_sec REAL NOT NULL DEFAULT 0,
        local_path TEXT,
        stream_url TEXT
      );

      CREATE INDEX IF NOT EXISTS idx_ep_media ON media_episodes(media_id, sort);

      CREATE TABLE IF NOT EXISTS media_relations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        source_media_id INTEGER NOT NULL REFERENCES media_items(id) ON DELETE CASCADE,
        target_bangumi_id INTEGER,
        target_media_id INTEGER,
        relation_type TEXT NOT NULL,
        title TEXT NOT NULL,
        media_type TEXT NOT NULL,
        cover_url TEXT DEFAULT ''
      );

      CREATE INDEX IF NOT EXISTS idx_rel_source ON media_relations(source_media_id);

      CREATE TABLE IF NOT EXISTS media_notes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        media_id INTEGER NOT NULL REFERENCES media_items(id) ON DELETE CASCADE,
        episode_number REAL,
        content TEXT NOT NULL,
        image_path TEXT,
        timestamp_sec REAL,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_notes_media ON media_notes(media_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS content_sources (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        media_type TEXT NOT NULL,
        kind TEXT NOT NULL,
        base_url TEXT DEFAULT '',
        enabled INTEGER NOT NULL DEFAULT 1,
        config_json TEXT DEFAULT '{}',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS media_danmaku (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        media_id INTEGER NOT NULL REFERENCES media_items(id) ON DELETE CASCADE,
        episode_number REAL NOT NULL,
        time_sec REAL NOT NULL,
        mode TEXT NOT NULL DEFAULT 'scroll',
        color TEXT NOT NULL DEFAULT '#ffffff',
        text TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_dm_media_ep ON media_danmaku(media_id, episode_number, time_sec);

      CREATE TABLE IF NOT EXISTS app_preferences (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS activity_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        media_id INTEGER,
        media_type TEXT NOT NULL,
        action TEXT NOT NULL,
        date_key TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_activity_date ON activity_logs(date_key);

      CREATE TABLE IF NOT EXISTS music_playlists (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        description TEXT DEFAULT '',
        cover_url TEXT DEFAULT '',
        is_default INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS music_playlist_tracks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        playlist_id INTEGER NOT NULL REFERENCES music_playlists(id) ON DELETE CASCADE,
        track_key TEXT NOT NULL,
        title TEXT NOT NULL,
        artist TEXT DEFAULT '',
        album TEXT DEFAULT '',
        cover_url TEXT DEFAULT '',
        duration_sec INTEGER NOT NULL DEFAULT 0,
        source TEXT NOT NULL DEFAULT 'online',
        bvid TEXT,
        audio_url TEXT DEFAULT '',
        local_path TEXT,
        source_label TEXT DEFAULT '',
        added_at TEXT NOT NULL,
        UNIQUE(playlist_id, track_key)
      );

      CREATE INDEX IF NOT EXISTS idx_playlist_tracks_pid ON music_playlist_tracks(playlist_id, added_at DESC);
    `);

    // Safe schema migrations for existing databases
    const cols = this.queryAll<{ name: string }>('PRAGMA table_info(media_items)');
    if (!cols.some((c) => c.name === 'last_play_state_json')) {
      this.execRaw('ALTER TABLE media_items ADD COLUMN last_play_state_json TEXT');
    }
    if (!cols.some((c) => c.name === 'imdb_id')) {
      this.execRaw('ALTER TABLE media_items ADD COLUMN imdb_id TEXT');
    }
    if (!cols.some((c) => c.name === 'imdb_season')) {
      this.execRaw('ALTER TABLE media_items ADD COLUMN imdb_season INTEGER');
    }

    const epCols = this.queryAll<{ name: string }>('PRAGMA table_info(media_episodes)');
    if (!epCols.some((c) => c.name === 'imdb_episode_id')) {
      this.execRaw('ALTER TABLE media_episodes ADD COLUMN imdb_episode_id TEXT');
    }
    if (!epCols.some((c) => c.name === 'imdb_rating')) {
      this.execRaw('ALTER TABLE media_episodes ADD COLUMN imdb_rating REAL');
    }
    if (!epCols.some((c) => c.name === 'imdb_votes')) {
      this.execRaw('ALTER TABLE media_episodes ADD COLUMN imdb_votes INTEGER');
    }

    const plTrackCols = this.queryAll<{ name: string }>('PRAGMA table_info(music_playlist_tracks)');
    if (!plTrackCols.some((c) => c.name === 'release_date')) {
      this.execRaw("ALTER TABLE music_playlist_tracks ADD COLUMN release_date TEXT DEFAULT ''");
    }
  }

  private seedDefaultSources(): void {
    const now = new Date().toISOString();
    // Auto-disable legacy dead/403/low-res sources if present
    this.run(
      `UPDATE content_sources SET enabled = 0 WHERE base_url IN (
        'https://cj.lziapi.com/api.php/provide/vod/',
        'https://bfzyapi.com/api.php/provide/vod/',
        'https://cj.ffzyapi.com/api.php/provide/vod/',
        'https://cj.rycjapi.com/api.php/provide/vod/',
        'https://www.quanben.io',
        'https://www.ciweimao.com'
      )`,
    );

    const defaults: Array<[string, MediaType, ContentSource['kind'], string]> = [
      ['魔都动漫 1080P 源 (番剧高码率)', 'anime', 'stream', 'https://www.mdzyapi.com/api.php/provide/vod/'],
      ['虎牙 1080P 高清源', 'anime', 'stream', 'https://www.huyaapi.com/api.php/provide/vod/'],
      ['百度云高清源', 'anime', 'stream', 'https://api.apibdzy.com/api.php/provide/vod/'],
      ['金鹰高清源', 'anime', 'stream', 'https://jyzyapi.com/provide/vod/'],
      ['速播备用源', 'anime', 'stream', 'https://subocaiji.com/api.php/provide/vod/'],
      ['豪华备用源', 'anime', 'stream', 'https://hhzyapi.com/api.php/provide/vod/'],
      ['本地动画文件夹扫描', 'anime', 'local', ''],
      ['MangaDex 官方在线漫画源 (代理直连)', 'comic', 'stream', 'https://api.mangadex.org'],
      ['本地漫画包 (CBZ/ZIP/文件夹)', 'comic', 'local', ''],
      ['B站完整版音频 + 网易云双语歌词', 'music', 'stream', 'https://api.bilibili.com'],
      ['本地无损音乐库 (FLAC/MP3/LRC)', 'music', 'local', ''],
      ['Novelia 原版日轻文库源 (官方台版 EPUB)', 'novel', 'stream', 'https://books.fishhawk.top/api/wenku'],
      ['本地轻小说书库 (EPUB/TXT)', 'novel', 'local', ''],
    ];

    const existing = this.listSources();
    for (const [name, mediaType, kind, baseUrl] of defaults) {
      const exists = existing.some(
        (s) =>
          (baseUrl && s.baseUrl === baseUrl) ||
          (!baseUrl && s.mediaType === mediaType && s.kind === kind),
      );
      if (!exists) {
        this.run(
          `INSERT INTO content_sources (name, media_type, kind, base_url, enabled, config_json, created_at)
           VALUES (?, ?, ?, ?, 1, '{}', ?)`,
          [name, mediaType, kind, baseUrl, now],
        );
      }
    }
  }

  private seedDefaultPlaylists(): void {
    const existing = this.queryOne<{ id: number }>(
      'SELECT id FROM music_playlists WHERE is_default = 1 LIMIT 1',
    );
    if (!existing) {
      const now = new Date().toISOString();
      this.run(
        `INSERT INTO music_playlists (name, description, cover_url, is_default, created_at, updated_at)
         VALUES (?, ?, '', 1, ?, ?)`,
        ['我喜欢', '我收藏的心动二次元旋律', now, now],
      );
      this.persist();
    }
  }

  /**
   * Native node:sqlite writes incrementally via WAL directly on each statement (no-op here!).
   * Fallback sql.js debounces full-buffer disk export by 1200ms to avoid UI stutters.
   */
  private persist(): void {
    if (this.nativeDb) return;
    this.dirty = true;
    if (this.persistTimer) clearTimeout(this.persistTimer);
    this.persistTimer = setTimeout(() => {
      this.flushSync();
    }, 1200);
  }

  public flushSync(): void {
    if (this.persistTimer) {
      clearTimeout(this.persistTimer);
      this.persistTimer = null;
    }
    if (this.nativeDb || !this.wasmDb || !this.dirty) return;
    const data = this.wasmDb.export();
    const tmpPath = `${this.dbPath}.tmp`;
    fs.writeFileSync(tmpPath, Buffer.from(data));
    fs.renameSync(tmpPath, this.dbPath);
    this.dirty = false;
  }

  public close(): void {
    this.flushSync();
    if (this.nativeDb) {
      try {
        this.nativeDb.exec('PRAGMA wal_checkpoint(TRUNCATE);');
        this.nativeDb.close();
      } catch {
        // ignore close errors
      }
      this.nativeDb = null;
    }
    if (this.wasmDb) {
      try {
        this.wasmDb.close();
      } catch {
        // ignore
      }
      this.wasmDb = null;
    }
  }

  private queryAll<T extends Record<string, unknown>>(sql: string, params: SqlValue[] = []): T[] {
    if (this.nativeDb) {
      const stmt = this.nativeDb.prepare(sql);
      return stmt.all(...params) as T[];
    }
    const stmt = this.wasmDb!.prepare(sql);
    stmt.bind(params);
    const rows: T[] = [];
    while (stmt.step()) {
      rows.push(stmt.getAsObject() as T);
    }
    stmt.free();
    return rows;
  }

  private queryOne<T extends Record<string, unknown>>(sql: string, params: SqlValue[] = []): T | null {
    if (this.nativeDb) {
      const stmt = this.nativeDb.prepare(sql);
      return (stmt.get(...params) as T | undefined) ?? null;
    }
    const rows = this.queryAll<T>(sql, params);
    return rows[0] ?? null;
  }

  private run(sql: string, params: SqlValue[] = []): number {
    if (this.nativeDb) {
      const res = this.nativeDb.prepare(sql).run(...params);
      return Number(res?.lastInsertRowid ?? 0);
    }
    this.wasmDb!.run(sql, params);
    const row = this.queryOne<{ id: number }>('SELECT last_insert_rowid() as id');
    return row?.id ?? 0;
  }

  private recordActivity(mediaId: number | null, mediaType: MediaType, action: string): void {
    const now = new Date().toISOString();
    this.run(
      `INSERT INTO activity_logs (media_id, media_type, action, date_key, created_at) VALUES (?, ?, ?, ?, ?)`,
      [mediaId, mediaType, action, todayDateKey(now), now],
    );
  }

  private mapMediaRow(row: Record<string, unknown>): MediaItem {
    return {
      id: Number(row.id),
      mediaType: String(row.media_type) as MediaType,
      title: String(row.title ?? ''),
      originalTitle: String(row.original_title ?? ''),
      coverUrl: String(row.cover_url ?? ''),
      localCoverPath: row.local_cover_path ? String(row.local_cover_path) : null,
      releaseDate: String(row.release_date ?? ''),
      releaseYear: row.release_year != null ? Number(row.release_year) : null,
      releaseSeason: row.release_season ? String(row.release_season) : null,
      ratingExternal: row.rating_external != null ? Number(row.rating_external) : null,
      ratingPersonal: row.rating_personal != null ? Number(row.rating_personal) : null,
      status: String(row.status) as MediaStatus,
      progress: Number(row.progress ?? 0),
      totalUnits: row.total_units != null ? Number(row.total_units) : null,
      synopsis: String(row.synopsis ?? ''),
      tags: safeJsonParse<string[]>(row.tags_json, []),
      staff: safeJsonParse<StaffMember[]>(row.staff_json, []),
      characters: safeJsonParse<CharacterInfo[]>(row.characters_json, []),
      bangumiId: row.bangumi_id != null ? Number(row.bangumi_id) : null,
      imdbId: row.imdb_id ? String(row.imdb_id) : null,
      imdbSeason: row.imdb_season != null ? Number(row.imdb_season) : null,
      localFolderPath: row.local_folder_path ? String(row.local_folder_path) : null,
      lastPlayState: safeJsonParse<LastPlayState | null>(row.last_play_state_json, null),
      addedAt: String(row.added_at),
      updatedAt: String(row.updated_at),
      finishedAt: row.finished_at ? String(row.finished_at) : null,
    };
  }

  private mapEpisodeRow(row: Record<string, unknown>): MediaEpisode {
    return {
      id: Number(row.id),
      mediaId: Number(row.media_id),
      number: Number(row.number),
      sort: Number(row.sort),
      title: String(row.title ?? ''),
      titleCn: String(row.title_cn ?? ''),
      airDate: String(row.air_date ?? ''),
      duration: String(row.duration ?? ''),
      watched: Number(row.watched) === 1,
      lastPositionSec: Number(row.last_position_sec ?? 0),
      localPath: row.local_path ? String(row.local_path) : null,
      streamUrl: row.stream_url ? String(row.stream_url) : null,
      imdbEpisodeId: row.imdb_episode_id ? String(row.imdb_episode_id) : null,
      imdbRating: row.imdb_rating != null ? Number(row.imdb_rating) : null,
      imdbVotes: row.imdb_votes != null ? Number(row.imdb_votes) : null,
    };
  }

  private mapRelationRow(row: Record<string, unknown>): MediaRelation {
    return {
      id: Number(row.id),
      sourceMediaId: Number(row.source_media_id),
      targetBangumiId: row.target_bangumi_id != null ? Number(row.target_bangumi_id) : null,
      targetMediaId: row.target_media_id != null ? Number(row.target_media_id) : null,
      relationType: String(row.relation_type),
      title: String(row.title),
      mediaType: String(row.media_type) as MediaType,
      coverUrl: String(row.cover_url ?? ''),
    };
  }

  private mapNoteRow(row: Record<string, unknown>): MediaNote {
    return {
      id: Number(row.id),
      mediaId: Number(row.media_id),
      episodeNumber: row.episode_number != null ? Number(row.episode_number) : null,
      content: String(row.content),
      imagePath: row.image_path ? String(row.image_path) : null,
      timestampSec: row.timestamp_sec != null ? Number(row.timestamp_sec) : null,
      createdAt: String(row.created_at),
    };
  }

  // ---------- Preferences ----------
  getPreferences(): UserPreferences {
    const rows = this.queryAll<{ key: string; value: string }>('SELECT key, value FROM app_preferences');
    const merged: Record<string, unknown> = { ...DEFAULT_PREFERENCES };
    for (const r of rows) {
      merged[r.key] = safeJsonParse(r.value, r.value);
    }
    return merged as unknown as UserPreferences;
  }

  updatePreferences(patch: Partial<UserPreferences>): UserPreferences {
    for (const [key, val] of Object.entries(patch)) {
      if (val === undefined) continue;
      this.run(
        `INSERT INTO app_preferences (key, value) VALUES (?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
        [key, JSON.stringify(val)],
      );
    }
    this.persist();
    return this.getPreferences();
  }

  // ---------- Library CRUD ----------
  listMedia(filter?: { mediaType?: MediaType; status?: MediaStatus | 'all'; query?: string }): MediaItem[] {
    const conditions: string[] = [];
    const params: SqlValue[] = [];

    if (filter?.mediaType) {
      conditions.push('media_type = ?');
      params.push(filter.mediaType);
    }
    if (filter?.status && filter.status !== 'all') {
      conditions.push('status = ?');
      params.push(filter.status);
    }
    if (filter?.query?.trim()) {
      conditions.push('(title LIKE ? OR original_title LIKE ? OR tags_json LIKE ?)');
      const like = `%${filter.query.trim()}%`;
      params.push(like, like, like);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const rows = this.queryAll(
      `SELECT * FROM media_items ${where} ORDER BY COALESCE(release_date, '') DESC, added_at DESC`,
      params,
    );
    return rows.map((r) => this.mapMediaRow(r));
  }

  getMediaById(id: number): MediaItem | null {
    const row = this.queryOne('SELECT * FROM media_items WHERE id = ?', [id]);
    return row ? this.mapMediaRow(row) : null;
  }

  getMediaByBangumiId(bangumiId: number): MediaItem | null {
    const row = this.queryOne('SELECT * FROM media_items WHERE bangumi_id = ?', [bangumiId]);
    return row ? this.mapMediaRow(row) : null;
  }

  getMediaDetail(id: number): MediaDetailBundle | null {
    const item = this.getMediaById(id);
    if (!item) return null;

    const episodes = this.queryAll(
      'SELECT * FROM media_episodes WHERE media_id = ? ORDER BY sort ASC, number ASC',
      [id],
    ).map((r) => this.mapEpisodeRow(r));

    const relations = this.queryAll(
      `SELECT r.*, m.id AS resolved_target_id
       FROM media_relations r
       LEFT JOIN media_items m ON m.bangumi_id IS NOT NULL AND m.bangumi_id = r.target_bangumi_id
       WHERE r.source_media_id = ?
       ORDER BY r.id ASC`,
      [id],
    ).map((r) => {
      const rel = this.mapRelationRow(r);
      if (r.resolved_target_id != null) {
        rel.targetMediaId = Number(r.resolved_target_id);
      }
      return rel;
    });

    const notes = this.queryAll(
      'SELECT * FROM media_notes WHERE media_id = ? ORDER BY created_at DESC',
      [id],
    ).map((r) => this.mapNoteRow(r));

    return { item, episodes, relations, notes };
  }

  createManualMedia(input: CreateManualMediaInput): MediaItem {
    const now = new Date().toISOString();
    const { year, season } = parseReleaseInfo(input.releaseDate ?? '');
    const status = input.status ?? 'planned';
    const finishedAt = status === 'completed' ? now : null;

    const id = this.run(
      `INSERT INTO media_items (
        media_type, title, original_title, cover_url, release_date, release_year, release_season,
        status, progress, total_units, synopsis, tags_json, added_at, updated_at, finished_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?)`,
      [
        input.mediaType,
        input.title.trim(),
        input.originalTitle?.trim() ?? '',
        input.coverUrl?.trim() ?? '',
        input.releaseDate?.trim() ?? '',
        year,
        season,
        status,
        input.totalUnits ?? null,
        input.synopsis?.trim() ?? '',
        JSON.stringify(input.tags ?? []),
        now,
        now,
        finishedAt,
      ],
    );

    if (input.totalUnits && input.totalUnits > 0 && input.totalUnits <= 200) {
      for (let i = 1; i <= input.totalUnits; i++) {
        this.run(
          `INSERT INTO media_episodes (media_id, number, sort, title, title_cn, watched)
           VALUES (?, ?, ?, ?, ?, 0)`,
          [id, i, i, `Episode ${i}`, `第 ${i} 话`],
        );
      }
    }

    this.recordActivity(id, input.mediaType, 'add');
    this.persist();
    return this.getMediaById(id)!;
  }

  upsertFromBangumi(data: {
    mediaType: MediaType;
    bangumiId: number;
    title: string;
    originalTitle: string;
    coverUrl: string;
    localCoverPath: string | null;
    releaseDate: string;
    ratingExternal: number | null;
    totalUnits: number | null;
    synopsis: string;
    tags: string[];
    staff: StaffMember[];
    characters: CharacterInfo[];
    initialStatus?: MediaStatus;
    episodes: Array<{ number: number; sort: number; title: string; titleCn: string; airDate: string; duration: string }>;
    relations: Array<{ targetBangumiId: number; relationType: string; title: string; mediaType: MediaType; coverUrl: string }>;
  }): MediaItem {
    const now = new Date().toISOString();
    const { year, season } = parseReleaseInfo(data.releaseDate);
    const existing = this.getMediaByBangumiId(data.bangumiId);

    let mediaId: number;
    if (existing) {
      mediaId = existing.id;
      this.run(
        `UPDATE media_items SET
          title = ?, original_title = ?, cover_url = ?, local_cover_path = COALESCE(?, local_cover_path),
          release_date = ?, release_year = ?, release_season = ?,
          rating_external = ?, total_units = COALESCE(?, total_units),
          synopsis = ?, tags_json = ?, staff_json = ?, characters_json = ?, updated_at = ?
         WHERE id = ?`,
        [
          data.title,
          data.originalTitle,
          data.coverUrl,
          data.localCoverPath,
          data.releaseDate,
          year,
          season,
          data.ratingExternal,
          data.totalUnits,
          data.synopsis,
          JSON.stringify(data.tags),
          JSON.stringify(data.staff),
          JSON.stringify(data.characters),
          now,
          mediaId,
        ],
      );
    } else {
      const status = data.initialStatus ?? 'watching';
      const finishedAt = status === 'completed' ? now : null;
      mediaId = this.run(
        `INSERT INTO media_items (
          media_type, title, original_title, cover_url, local_cover_path,
          release_date, release_year, release_season,
          rating_external, status, progress, total_units,
          synopsis, tags_json, staff_json, characters_json,
          bangumi_id, added_at, updated_at, finished_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          data.mediaType,
          data.title,
          data.originalTitle,
          data.coverUrl,
          data.localCoverPath,
          data.releaseDate,
          year,
          season,
          data.ratingExternal,
          status,
          data.totalUnits,
          data.synopsis,
          JSON.stringify(data.tags),
          JSON.stringify(data.staff),
          JSON.stringify(data.characters),
          data.bangumiId,
          now,
          now,
          finishedAt,
        ],
      );
      this.recordActivity(mediaId, data.mediaType, 'add');
    }

    const existingEps = this.queryAll('SELECT * FROM media_episodes WHERE media_id = ?', [mediaId]).map((r) =>
      this.mapEpisodeRow(r),
    );
    const epBySort = new Map<number, MediaEpisode>();
    for (const ep of existingEps) epBySort.set(ep.sort, ep);

    for (const ep of data.episodes) {
      const found = epBySort.get(ep.sort);
      if (found) {
        this.run(
          `UPDATE media_episodes SET title = ?, title_cn = ?, air_date = ?, duration = ? WHERE id = ?`,
          [ep.title, ep.titleCn, ep.airDate, ep.duration, found.id],
        );
      } else {
        this.run(
          `INSERT INTO media_episodes (media_id, number, sort, title, title_cn, air_date, duration, watched)
           VALUES (?, ?, ?, ?, ?, ?, ?, 0)`,
          [mediaId, ep.number, ep.sort, ep.title, ep.titleCn, ep.airDate, ep.duration],
        );
      }
    }

    this.run('DELETE FROM media_relations WHERE source_media_id = ?', [mediaId]);
    for (const rel of data.relations) {
      this.run(
        `INSERT INTO media_relations (source_media_id, target_bangumi_id, relation_type, title, media_type, cover_url)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [mediaId, rel.targetBangumiId, rel.relationType, rel.title, rel.mediaType, rel.coverUrl],
      );
    }

    this.persist();
    return this.getMediaById(mediaId)!;
  }

  replaceMediaRelations(
    mediaId: number,
    relations: Array<{ targetBangumiId: number; relationType: string; title: string; mediaType: MediaType; coverUrl: string }>,
  ): MediaRelation[] {
    this.execRaw('BEGIN TRANSACTION;');
    try {
      this.run('DELETE FROM media_relations WHERE source_media_id = ?', [mediaId]);
      for (const rel of relations) {
        this.run(
          `INSERT INTO media_relations (source_media_id, target_bangumi_id, relation_type, title, media_type, cover_url)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [mediaId, rel.targetBangumiId, rel.relationType, rel.title, rel.mediaType, rel.coverUrl],
        );
      }
      this.execRaw('COMMIT;');
    } catch (err) {
      this.execRaw('ROLLBACK;');
      throw err;
    }
    this.persist();
    return this.getMediaDetail(mediaId)?.relations ?? [];
  }

  updateMedia(input: UpdateMediaInput): MediaItem {
    const existing = this.getMediaById(input.id);
    if (!existing) throw new Error('Media item not found');

    const now = new Date().toISOString();
    const nextStatus = input.status ?? existing.status;
    let finishedAt = input.finishedAt !== undefined ? input.finishedAt : existing.finishedAt;
    if (nextStatus === 'completed' && !finishedAt) {
      finishedAt = now;
      this.recordActivity(existing.id, existing.mediaType, 'complete');
    } else if (nextStatus !== 'completed' && input.status) {
      finishedAt = null;
    }

    const nextReleaseDate = input.releaseDate !== undefined ? input.releaseDate.trim() : existing.releaseDate;
    const parsedRel = input.releaseDate !== undefined ? parseReleaseInfo(nextReleaseDate) : { year: existing.releaseYear, season: existing.releaseSeason };

    // If coverUrl was explicitly edited, clear stale localCoverPath so new URL displays
    const clearLocalCover = input.coverUrl !== undefined && input.coverUrl.trim() !== existing.coverUrl;

    this.run(
      `UPDATE media_items SET
        title = ?, original_title = ?, cover_url = ?, local_cover_path = ?,
        release_date = ?, release_year = ?, release_season = ?,
        status = ?, rating_personal = ?, rating_external = ?, progress = ?, total_units = ?,
        synopsis = ?, tags_json = ?, local_folder_path = ?, updated_at = ?, finished_at = ?
       WHERE id = ?`,
      [
        input.title !== undefined ? input.title.trim() : existing.title,
        input.originalTitle !== undefined ? input.originalTitle.trim() : existing.originalTitle,
        input.coverUrl !== undefined ? input.coverUrl.trim() : existing.coverUrl,
        clearLocalCover ? null : existing.localCoverPath,
        nextReleaseDate,
        parsedRel.year,
        parsedRel.season,
        nextStatus,
        input.ratingPersonal !== undefined ? input.ratingPersonal : existing.ratingPersonal,
        input.ratingExternal !== undefined ? input.ratingExternal : existing.ratingExternal,
        input.progress !== undefined ? input.progress : existing.progress,
        input.totalUnits !== undefined ? input.totalUnits : existing.totalUnits,
        input.synopsis !== undefined ? input.synopsis : existing.synopsis,
        input.tags !== undefined ? JSON.stringify(input.tags) : JSON.stringify(existing.tags),
        input.localFolderPath !== undefined ? input.localFolderPath : existing.localFolderPath,
        now,
        finishedAt,
        input.id,
      ],
    );

    this.persist();
    return this.getMediaById(input.id)!;
  }

  savePlayState(mediaId: number, state: LastPlayState): void {
    const existing = this.getMediaById(mediaId);
    if (!existing) return;
    const now = new Date().toISOString();
    const nextStatus = existing.status === 'planned' ? 'watching' : existing.status;
    this.run(
      `UPDATE media_items SET last_play_state_json = ?, status = ?, updated_at = ? WHERE id = ?`,
      [JSON.stringify(state), nextStatus, now, mediaId],
    );
    this.persist();
  }

  deleteMedia(id: number): void {
    this.run('DELETE FROM media_items WHERE id = ?', [id]);
    this.persist();
  }

  batchUpdateMediaStatus(ids: number[], status: MediaStatus): number {
    const cleanIds = [...new Set(ids.filter((id) => Number.isInteger(id) && id > 0))];
    if (cleanIds.length === 0) return 0;
    const now = new Date().toISOString();
    this.execRaw('BEGIN TRANSACTION;');
    try {
      for (const id of cleanIds) {
        const existing = this.getMediaById(id);
        if (!existing) continue;
        let finishedAt = existing.finishedAt;
        if (status === 'completed' && !finishedAt) {
          finishedAt = now;
          this.recordActivity(existing.id, existing.mediaType, 'complete');
        } else if (status !== 'completed') {
          finishedAt = null;
        }
        this.run(
          `UPDATE media_items SET status = ?, finished_at = ?, updated_at = ? WHERE id = ?`,
          [status, finishedAt, now, id],
        );
      }
      this.execRaw('COMMIT;');
    } catch (err) {
      this.execRaw('ROLLBACK;');
      throw err;
    }
    this.persist();
    return cleanIds.length;
  }

  batchDeleteMedia(ids: number[]): number {
    const cleanIds = [...new Set(ids.filter((id) => Number.isInteger(id) && id > 0))];
    if (cleanIds.length === 0) return 0;
    this.execRaw('BEGIN TRANSACTION;');
    try {
      for (const id of cleanIds) {
        this.run('DELETE FROM media_items WHERE id = ?', [id]);
      }
      this.execRaw('COMMIT;');
    } catch (err) {
      this.execRaw('ROLLBACK;');
      throw err;
    }
    this.persist();
    return cleanIds.length;
  }

  getEpisodeById(id: number): MediaEpisode | null {
    const row = this.queryOne('SELECT * FROM media_episodes WHERE id = ?', [id]);
    return row ? this.mapEpisodeRow(row) : null;
  }

  updateEpisode(input: UpdateEpisodeInput): MediaEpisode {
    const existing = this.getEpisodeById(input.id);
    if (!existing) throw new Error('Episode not found');

    const nextWatched = input.watched !== undefined ? (input.watched ? 1 : 0) : existing.watched ? 1 : 0;
    const nextPos = input.lastPositionSec !== undefined ? input.lastPositionSec : existing.lastPositionSec;
    const nextLocal = input.localPath !== undefined ? input.localPath : existing.localPath;
    const nextStream = input.streamUrl !== undefined ? input.streamUrl : existing.streamUrl;

    this.run(
      `UPDATE media_episodes
       SET watched = ?, last_position_sec = ?, local_path = ?, stream_url = ?
       WHERE id = ?`,
      [nextWatched, nextPos, nextLocal, nextStream, input.id],
    );

    const countRow = this.queryOne<{ watched_count: number; total_count: number }>(
      `SELECT SUM(CASE WHEN watched = 1 THEN 1 ELSE 0 END) as watched_count, COUNT(*) as total_count
       FROM media_episodes WHERE media_id = ?`,
      [existing.mediaId],
    );
    const watchedCount = Number(countRow?.watched_count ?? 0);
    const totalCount = Number(countRow?.total_count ?? 0);
    const parent = this.getMediaById(existing.mediaId);
    const now = new Date().toISOString();

    if (parent) {
      if (input.watched && !existing.watched) {
        this.recordActivity(parent.id, parent.mediaType, 'watch');
      }
      let nextStatus = parent.status;
      let finishedAt = parent.finishedAt;
      if (totalCount > 0 && watchedCount >= totalCount && parent.status !== 'completed') {
        nextStatus = 'completed';
        finishedAt = now;
        this.recordActivity(parent.id, parent.mediaType, 'complete');
      } else if (watchedCount > 0 && parent.status === 'planned') {
        nextStatus = 'watching';
      }
      this.run(
        `UPDATE media_items SET progress = ?, status = ?, finished_at = ?, updated_at = ? WHERE id = ?`,
        [watchedCount, nextStatus, finishedAt, now, existing.mediaId],
      );
    }

    this.persist();
    return this.getEpisodeById(input.id)!;
  }

  addEpisode(mediaId: number, title: string, localPath: string | null = null, streamUrl: string | null = null): MediaEpisode {
    const maxRow = this.queryOne<{ max_sort: number }>(
      'SELECT COALESCE(MAX(sort), 0) as max_sort FROM media_episodes WHERE media_id = ?',
      [mediaId],
    );
    const nextNum = Number(maxRow?.max_sort ?? 0) + 1;
    const id = this.run(
      `INSERT INTO media_episodes (media_id, number, sort, title, title_cn, watched, local_path, stream_url)
       VALUES (?, ?, ?, ?, ?, 0, ?, ?)`,
      [mediaId, nextNum, nextNum, title, title, localPath, streamUrl],
    );
    this.run(
      `UPDATE media_items SET total_units = (SELECT COUNT(*) FROM media_episodes WHERE media_id = ?), updated_at = ? WHERE id = ?`,
      [mediaId, new Date().toISOString(), mediaId],
    );
    this.persist();
    return this.getEpisodeById(id)!;
  }

  saveImdbEpisodeRatings(
    mediaId: number,
    imdbId: string,
    season: number,
    ratings: Array<{ episodeNumber: number; imdbEpisodeId: string; rating: number; votes: number }>,
  ): { matchedCount: number } {
    const now = new Date().toISOString();
    const localEps = this.queryAll<{ id: number; number: number; sort: number }>(
      'SELECT id, number, sort FROM media_episodes WHERE media_id = ? ORDER BY sort ASC, number ASC',
      [mediaId],
    );

    const byEpNum = new Map<number, { imdbEpisodeId: string; rating: number; votes: number }>();
    for (const r of ratings) {
      byEpNum.set(r.episodeNumber, r);
    }

    // First try exact episode number match (e.g. ep 1 -> IMDb ep 1)
    let matchedCount = 0;
    const matchedPairs: Array<{ epId: number; imdbEpisodeId: string; rating: number; votes: number }> = [];
    for (const ep of localEps) {
      const hit = byEpNum.get(Math.round(ep.number));
      if (hit) {
        matchedPairs.push({ epId: ep.id, ...hit });
      }
    }

    // Fallback for Season 2+ anime where Bangumi uses continuous episode numbers (e.g. 29..38) while IMDb uses 1..10
    if (matchedPairs.length === 0 && localEps.length > 0 && ratings.length > 0) {
      const sortedRatings = [...ratings].sort((a, b) => a.episodeNumber - b.episodeNumber);
      for (let i = 0; i < Math.min(localEps.length, sortedRatings.length); i++) {
        matchedPairs.push({
          epId: localEps[i].id,
          imdbEpisodeId: sortedRatings[i].imdbEpisodeId,
          rating: sortedRatings[i].rating,
          votes: sortedRatings[i].votes,
        });
      }
    }

    this.execRaw('BEGIN TRANSACTION;');
    try {
      this.run('UPDATE media_items SET imdb_id = ?, imdb_season = ?, updated_at = ? WHERE id = ?', [
        imdbId,
        season,
        now,
        mediaId,
      ]);
      // Clear stale IMDb ratings on episodes of this media before applying the selected season
      this.run('UPDATE media_episodes SET imdb_episode_id = NULL, imdb_rating = NULL, imdb_votes = NULL WHERE media_id = ?', [
        mediaId,
      ]);
      for (const pair of matchedPairs) {
        this.run(
          'UPDATE media_episodes SET imdb_episode_id = ?, imdb_rating = ?, imdb_votes = ? WHERE id = ?',
          [pair.imdbEpisodeId, pair.rating, pair.votes, pair.epId],
        );
        matchedCount++;
      }
      this.execRaw('COMMIT;');
    } catch (err) {
      this.execRaw('ROLLBACK;');
      throw err;
    }

    this.persist();
    return { matchedCount };
  }

  appendMediaUnits(
    mediaId: number,
    units: Array<{ title: string; localPath?: string | null; streamUrl?: string | null }>,
    folderPath?: string | null,
  ): number {
    const existing = this.queryAll('SELECT * FROM media_episodes WHERE media_id = ?', [mediaId]).map((r) =>
      this.mapEpisodeRow(r),
    );
    const existingPaths = new Set(existing.map((e) => e.localPath).filter(Boolean));
    let maxSort = existing.reduce((m, e) => Math.max(m, e.sort), 0);
    let added = 0;

    for (const u of units) {
      if (u.localPath && existingPaths.has(u.localPath)) continue;
      maxSort += 1;
      this.run(
        `INSERT INTO media_episodes (media_id, number, sort, title, title_cn, watched, local_path, stream_url)
         VALUES (?, ?, ?, ?, ?, 0, ?, ?)`,
        [mediaId, maxSort, maxSort, u.title, u.title, u.localPath ?? null, u.streamUrl ?? null],
      );
      added++;
    }

    this.run(
      `UPDATE media_items
       SET total_units = (SELECT COUNT(*) FROM media_episodes WHERE media_id = ?),
           local_folder_path = COALESCE(?, local_folder_path),
           updated_at = ?
       WHERE id = ?`,
      [mediaId, folderPath ?? null, new Date().toISOString(), mediaId],
    );
    this.persist();
    return added;
  }

  bindOnlineAnimeLine(mediaId: number, onlineEps: OnlineAnimeEpisode[]): number {
    const existing = this.queryAll('SELECT * FROM media_episodes WHERE media_id = ? ORDER BY sort ASC', [mediaId]).map(
      (r) => this.mapEpisodeRow(r),
    );

    let boundCount = 0;
    if (existing.length === 0) {
      onlineEps.forEach((ep, idx) => {
        this.run(
          `INSERT INTO media_episodes (media_id, number, sort, title, title_cn, watched, stream_url)
           VALUES (?, ?, ?, ?, ?, 0, ?)`,
          [mediaId, idx + 1, idx + 1, ep.title, ep.title, ep.url],
        );
        boundCount++;
      });
    } else {
      onlineEps.forEach((ep, idx) => {
        const numMatch = ep.title.match(/(\d{1,3})/);
        const epNum = numMatch ? Number(numMatch[1]) : idx + 1;
        const target =
          existing.find((e) => e.number === epNum) ??
          existing[idx] ??
          null;
        if (target) {
          this.run('UPDATE media_episodes SET stream_url = ? WHERE id = ?', [ep.url, target.id]);
          boundCount++;
        } else {
          this.run(
            `INSERT INTO media_episodes (media_id, number, sort, title, title_cn, watched, stream_url)
             VALUES (?, ?, ?, ?, ?, 0, ?)`,
            [mediaId, idx + 1, existing.length + idx + 1, ep.title, ep.title, ep.url],
          );
          boundCount++;
        }
      });
    }

    this.run(
      `UPDATE media_items
       SET total_units = COALESCE(total_units, (SELECT COUNT(*) FROM media_episodes WHERE media_id = ?)),
           updated_at = ?
       WHERE id = ?`,
      [mediaId, new Date().toISOString(), mediaId],
    );
    this.persist();
    return boundCount;
  }

  bindFilesToMedia(
    mediaId: number,
    folderPath: string,
    files: Array<{ episodeNumber: number | null; filePath: string; fileName: string }>,
  ): number {
    const episodes = this.queryAll('SELECT * FROM media_episodes WHERE media_id = ? ORDER BY sort ASC', [mediaId]).map(
      (r) => this.mapEpisodeRow(r),
    );
    let matchedCount = 0;

    if (episodes.length === 0) {
      files.forEach((f, idx) => {
        const epNum = f.episodeNumber ?? idx + 1;
        this.run(
          `INSERT INTO media_episodes (media_id, number, sort, title, title_cn, watched, local_path)
           VALUES (?, ?, ?, ?, ?, 0, ?)`,
          [mediaId, epNum, idx + 1, f.fileName, `第 ${epNum} 话`, f.filePath],
        );
        matchedCount++;
      });
    } else {
      for (const file of files) {
        if (file.episodeNumber != null) {
          const target = episodes.find((e) => e.number === file.episodeNumber || e.sort === file.episodeNumber);
          if (target) {
            this.run('UPDATE media_episodes SET local_path = ? WHERE id = ?', [file.filePath, target.id]);
            matchedCount++;
          }
        }
      }
      if (matchedCount === 0) {
        const limit = Math.min(files.length, episodes.length);
        for (let i = 0; i < limit; i++) {
          this.run('UPDATE media_episodes SET local_path = ? WHERE id = ?', [files[i].filePath, episodes[i].id]);
          matchedCount++;
        }
      }
    }

    this.run('UPDATE media_items SET local_folder_path = ?, updated_at = ? WHERE id = ?', [
      folderPath,
      new Date().toISOString(),
      mediaId,
    ]);
    this.persist();
    return matchedCount;
  }

  // ---------- Danmaku ----------
  getLocalDanmaku(mediaId: number, episodeNumber: number): DanmakuItem[] {
    const rows = this.queryAll(
      `SELECT * FROM media_danmaku WHERE media_id = ? AND episode_number = ? ORDER BY time_sec ASC`,
      [mediaId, episodeNumber],
    );
    return rows.map((r) => ({
      id: `local_${r.id}`,
      time: Number(r.time_sec),
      mode: (String(r.mode) as DanmakuMode) || 'scroll',
      color: String(r.color || '#ffffff'),
      text: String(r.text || ''),
      source: 'local',
    }));
  }

  insertDanmaku(input: {
    mediaId: number;
    episodeNumber: number;
    time: number;
    mode: DanmakuMode;
    color: string;
    text: string;
  }): DanmakuItem {
    const now = new Date().toISOString();
    const id = this.run(
      `INSERT INTO media_danmaku (media_id, episode_number, time_sec, mode, color, text, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [input.mediaId, input.episodeNumber, input.time, input.mode, input.color, input.text.trim(), now],
    );
    this.persist();
    return {
      id: `local_${id}`,
      time: input.time,
      mode: input.mode,
      color: input.color,
      text: input.text.trim(),
      source: 'local',
    };
  }

  // ---------- Notes ----------
  createNote(data: {
    mediaId: number;
    episodeNumber?: number | null;
    content: string;
    imagePath?: string | null;
    timestampSec?: number | null;
  }): MediaNote {
    const now = new Date().toISOString();
    const id = this.run(
      `INSERT INTO media_notes (media_id, episode_number, content, image_path, timestamp_sec, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [data.mediaId, data.episodeNumber ?? null, data.content, data.imagePath ?? null, data.timestampSec ?? null, now],
    );
    const media = this.getMediaById(data.mediaId);
    if (media) this.recordActivity(media.id, media.mediaType, 'note');
    this.persist();
    return this.mapNoteRow(this.queryOne('SELECT * FROM media_notes WHERE id = ?', [id])!);
  }

  deleteNote(noteId: number): void {
    this.run('DELETE FROM media_notes WHERE id = ?', [noteId]);
    this.persist();
  }

  // ---------- Sources ----------
  listSources(): ContentSource[] {
    return this.queryAll('SELECT * FROM content_sources ORDER BY id ASC').map((r) => ({
      id: Number(r.id),
      name: String(r.name),
      mediaType: String(r.media_type) as MediaType,
      kind: String(r.kind) as ContentSource['kind'],
      baseUrl: String(r.base_url ?? ''),
      enabled: Number(r.enabled) === 1,
      configJson: String(r.config_json ?? '{}'),
      createdAt: String(r.created_at),
    }));
  }

  addSource(source: Omit<ContentSource, 'id' | 'createdAt'>): ContentSource {
    const now = new Date().toISOString();
    const id = this.run(
      `INSERT INTO content_sources (name, media_type, kind, base_url, enabled, config_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [source.name, source.mediaType, source.kind, source.baseUrl, source.enabled ? 1 : 0, source.configJson, now],
    );
    this.persist();
    return this.listSources().find((s) => s.id === id)!;
  }

  toggleSource(id: number, enabled: boolean): void {
    this.run('UPDATE content_sources SET enabled = ? WHERE id = ?', [enabled ? 1 : 0, id]);
    this.persist();
  }

  deleteSource(id: number): void {
    this.run('DELETE FROM content_sources WHERE id = ?', [id]);
    this.persist();
  }

  // ---------- Music Playlists ----------
  private mapPlaylistTrackRow(row: Record<string, unknown>): MusicPlaylistTrack {
    return {
      id: Number(row.id),
      playlistId: Number(row.playlist_id),
      trackKey: String(row.track_key ?? ''),
      title: String(row.title ?? ''),
      artist: String(row.artist ?? ''),
      album: String(row.album ?? ''),
      coverUrl: String(row.cover_url ?? ''),
      durationSec: Number(row.duration_sec ?? 0),
      source: row.source === 'local' ? 'local' : 'online',
      bvid: row.bvid ? String(row.bvid) : null,
      audioUrl: String(row.audio_url ?? ''),
      localPath: row.local_path ? String(row.local_path) : null,
      sourceLabel: String(row.source_label ?? ''),
      releaseDate: String(row.release_date ?? ''),
      addedAt: String(row.added_at ?? ''),
    };
  }

  listMusicPlaylists(): MusicPlaylistSummary[] {
    const rows = this.queryAll<{
      id: number;
      name: string;
      description: string;
      cover_url: string;
      is_default: number;
      created_at: string;
      updated_at: string;
      track_count: number;
      latest_cover: string | null;
    }>(
      `SELECT p.*,
              (SELECT COUNT(*) FROM music_playlist_tracks t WHERE t.playlist_id = p.id) AS track_count,
              (SELECT t.cover_url FROM music_playlist_tracks t WHERE t.playlist_id = p.id AND t.cover_url != '' ORDER BY t.added_at DESC LIMIT 1) AS latest_cover
       FROM music_playlists p
       ORDER BY p.is_default DESC, p.created_at ASC`,
    );

    return rows.map((r) => ({
      id: Number(r.id),
      name: String(r.name),
      description: String(r.description ?? ''),
      coverUrl: String(r.cover_url || r.latest_cover || ''),
      isDefault: Number(r.is_default) === 1,
      trackCount: Number(r.track_count ?? 0),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    }));
  }

  getMusicPlaylistDetail(playlistId: number): MusicPlaylistDetail | null {
    const summary = this.listMusicPlaylists().find((p) => p.id === playlistId);
    if (!summary) return null;
    const tracks = this.queryAll(
      'SELECT * FROM music_playlist_tracks WHERE playlist_id = ? ORDER BY added_at DESC, id DESC',
      [playlistId],
    ).map((r) => this.mapPlaylistTrackRow(r));
    return { ...summary, tracks };
  }

  createMusicPlaylist(name: string, description = ''): MusicPlaylistSummary {
    const cleanName = name.trim();
    if (!cleanName) throw new Error('歌单名称不能为空');
    const now = new Date().toISOString();
    const id = this.run(
      `INSERT INTO music_playlists (name, description, cover_url, is_default, created_at, updated_at)
       VALUES (?, ?, '', 0, ?, ?)`,
      [cleanName, description.trim(), now, now],
    );
    this.persist();
    return this.listMusicPlaylists().find((p) => p.id === id)!;
  }

  updateMusicPlaylist(id: number, name: string, description = ''): MusicPlaylistSummary {
    const cleanName = name.trim();
    if (!cleanName) throw new Error('歌单名称不能为空');
    const now = new Date().toISOString();
    this.run('UPDATE music_playlists SET name = ?, description = ?, updated_at = ? WHERE id = ?', [
      cleanName,
      description.trim(),
      now,
      id,
    ]);
    this.persist();
    const updated = this.listMusicPlaylists().find((p) => p.id === id);
    if (!updated) throw new Error('未找到该歌单');
    return updated;
  }

  deleteMusicPlaylist(id: number): void {
    const row = this.queryOne<{ is_default: number }>('SELECT is_default FROM music_playlists WHERE id = ?', [id]);
    if (!row) return;
    if (Number(row.is_default) === 1) {
      throw new Error('默认「我喜欢」歌单不可删除');
    }
    this.run('DELETE FROM music_playlists WHERE id = ?', [id]);
    this.persist();
  }

  addTrackToMusicPlaylist(
    playlistId: number,
    track: AddPlaylistTrackInput,
  ): { added: boolean; trackCount: number } {
    const existsPlaylist = this.queryOne<{ id: number }>('SELECT id FROM music_playlists WHERE id = ?', [playlistId]);
    if (!existsPlaylist) throw new Error('目标歌单不存在');

    const key = track.trackKey.trim() || `${track.bvid || track.localPath || track.title}_${track.artist || ''}`;
    const dup = this.queryOne<{ id: number }>(
      'SELECT id FROM music_playlist_tracks WHERE playlist_id = ? AND track_key = ?',
      [playlistId, key],
    );

    const now = new Date().toISOString();
    let added = false;
    if (!dup) {
      this.run(
        `INSERT INTO music_playlist_tracks (
          playlist_id, track_key, title, artist, album, cover_url,
          duration_sec, source, bvid, audio_url, local_path, source_label, release_date, added_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          playlistId,
          key,
          track.title.trim() || '未知曲目',
          track.artist?.trim() ?? '',
          track.album?.trim() ?? '',
          track.coverUrl?.trim() ?? '',
          Math.max(0, Math.round(track.durationSec ?? 0)),
          track.source === 'local' ? 'local' : 'online',
          track.bvid ?? null,
          track.audioUrl ?? '',
          track.localPath ?? null,
          track.sourceLabel ?? '',
          track.releaseDate?.trim() ?? '',
          now,
        ],
      );
      this.run('UPDATE music_playlists SET updated_at = ? WHERE id = ?', [now, playlistId]);
      added = true;
      this.persist();
    }

    const cntRow = this.queryOne<{ cnt: number }>(
      'SELECT COUNT(*) as cnt FROM music_playlist_tracks WHERE playlist_id = ?',
      [playlistId],
    );
    return { added, trackCount: Number(cntRow?.cnt ?? 0) };
  }

  removeTrackFromMusicPlaylist(playlistId: number, trackId: number): void {
    this.run('DELETE FROM music_playlist_tracks WHERE id = ? AND playlist_id = ?', [trackId, playlistId]);
    this.run('UPDATE music_playlists SET updated_at = ? WHERE id = ?', [new Date().toISOString(), playlistId]);
    this.persist();
  }

  batchRemoveTracksFromMusicPlaylist(playlistId: number, trackIds: number[]): number {
    const cleanIds = [...new Set(trackIds.filter((id) => Number.isInteger(id) && id > 0))];
    if (cleanIds.length === 0) return 0;
    const now = new Date().toISOString();
    this.execRaw('BEGIN TRANSACTION;');
    try {
      for (const tid of cleanIds) {
        this.run('DELETE FROM music_playlist_tracks WHERE id = ? AND playlist_id = ?', [tid, playlistId]);
      }
      this.run('UPDATE music_playlists SET updated_at = ? WHERE id = ?', [now, playlistId]);
      this.execRaw('COMMIT;');
    } catch (err) {
      this.execRaw('ROLLBACK;');
      throw err;
    }
    this.persist();
    return cleanIds.length;
  }

  batchCopyTracksToMusicPlaylist(
    sourcePlaylistId: number,
    targetPlaylistId: number,
    trackIds: number[],
  ): { addedCount: number } {
    const cleanIds = [...new Set(trackIds.filter((id) => Number.isInteger(id) && id > 0))];
    if (cleanIds.length === 0) return { addedCount: 0 };
    const targetExists = this.queryOne<{ id: number }>('SELECT id FROM music_playlists WHERE id = ?', [targetPlaylistId]);
    if (!targetExists) throw new Error('目标歌单不存在');

    const sourceTracks = this.queryAll(
      'SELECT * FROM music_playlist_tracks WHERE playlist_id = ?',
      [sourcePlaylistId],
    ).map((r) => this.mapPlaylistTrackRow(r));
    const idSet = new Set(cleanIds);
    const chosen = sourceTracks.filter((t) => idSet.has(t.id));

    const now = new Date().toISOString();
    let addedCount = 0;
    this.execRaw('BEGIN TRANSACTION;');
    try {
      for (const t of chosen) {
        const dup = this.queryOne<{ id: number }>(
          'SELECT id FROM music_playlist_tracks WHERE playlist_id = ? AND track_key = ?',
          [targetPlaylistId, t.trackKey],
        );
        if (dup) continue;
        this.run(
          `INSERT INTO music_playlist_tracks (
            playlist_id, track_key, title, artist, album, cover_url,
            duration_sec, source, bvid, audio_url, local_path, source_label, release_date, added_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            targetPlaylistId,
            t.trackKey,
            t.title,
            t.artist,
            t.album,
            t.coverUrl,
            t.durationSec,
            t.source,
            t.bvid,
            t.audioUrl,
            t.localPath,
            t.sourceLabel,
            t.releaseDate,
            now,
          ],
        );
        addedCount++;
      }
      if (addedCount > 0) {
        this.run('UPDATE music_playlists SET updated_at = ? WHERE id = ?', [now, targetPlaylistId]);
      }
      this.execRaw('COMMIT;');
    } catch (err) {
      this.execRaw('ROLLBACK;');
      throw err;
    }
    this.persist();
    return { addedCount };
  }

  // ---------- Dashboard Stats ----------
  getDashboardStats(): DashboardStats {
    const types: MediaType[] = ['anime', 'comic', 'music', 'novel'];
    const totalByType: Record<MediaType, number> = { anime: 0, comic: 0, music: 0, novel: 0 };
    const completedByType: Record<MediaType, number> = { anime: 0, comic: 0, music: 0, novel: 0 };

    const countRows = this.queryAll<{ media_type: string; status: string; cnt: number }>(
      'SELECT media_type, status, COUNT(*) as cnt FROM media_items GROUP BY media_type, status',
    );
    let watchingCount = 0;
    for (const row of countRows) {
      const t = row.media_type as MediaType;
      if (types.includes(t)) {
        totalByType[t] += Number(row.cnt);
        if (row.status === 'completed') completedByType[t] += Number(row.cnt);
      }
      if (row.status === 'watching') watchingCount += Number(row.cnt);
    }

    const epRow = this.queryOne<{ cnt: number }>('SELECT COUNT(*) as cnt FROM media_episodes WHERE watched = 1');
    const noteRow = this.queryOne<{ cnt: number }>('SELECT COUNT(*) as cnt FROM media_notes');
    const avgRow = this.queryOne<{ avg_score: number | null }>(
      'SELECT AVG(rating_personal) as avg_score FROM media_items WHERE rating_personal IS NOT NULL',
    );

    const recentItems = this.queryAll('SELECT * FROM media_items ORDER BY updated_at DESC LIMIT 12').map((r) =>
      this.mapMediaRow(r),
    );

    const watchingItems = this.queryAll(
      `SELECT * FROM media_items WHERE status = 'watching' OR last_play_state_json IS NOT NULL ORDER BY updated_at DESC LIMIT 8`,
    ).map((r) => this.mapMediaRow(r));

    const continueWatching = watchingItems.map((media) => {
      const epRowNext = this.queryOne(
        'SELECT * FROM media_episodes WHERE media_id = ? AND watched = 0 ORDER BY sort ASC LIMIT 1',
        [media.id],
      );
      return {
        media,
        nextEpisode: epRowNext ? this.mapEpisodeRow(epRowNext) : null,
      };
    });

    return {
      totalByType,
      completedByType,
      watchingCount,
      totalEpisodesWatched: Number(epRow?.cnt ?? 0),
      totalNotes: Number(noteRow?.cnt ?? 0),
      averageScore: avgRow?.avg_score != null ? Math.round(Number(avgRow.avg_score) * 10) / 10 : null,
      recentItems,
      continueWatching,
    };
  }

  // ---------- Dual-Dimension Annual ACGMN Analytics Report ----------
  getAnnualReport(
    year: number | 'all' = 'all',
    dimension: AnnualReportDimension = 'watched',
  ): AnnualReportData {
    const allItems = this.listMedia();
    const currentYear = new Date().getFullYear();
    const availableYears: number[] = [];
    for (let y = currentYear; y >= 1990; y--) {
      availableYears.push(y);
    }

    const matchesYearStr = (iso: string | null) => {
      if (year === 'all') return true;
      return Boolean(iso && iso.startsWith(String(year)));
    };

    // Separate Watched-Year Board vs Release-Year Board cleanly!
    const filteredItems =
      year === 'all'
        ? allItems
        : dimension === 'release'
          ? allItems.filter((i) => {
              const relY = i.releaseYear ?? (i.releaseDate ? Number(i.releaseDate.slice(0, 4)) : null);
              return relY === year;
            })
          : allItems.filter(
              (i) => matchesYearStr(i.addedAt) || matchesYearStr(i.finishedAt) || matchesYearStr(i.updatedAt),
            );

    const byType: Record<MediaType, number> = { anime: 0, comic: 0, music: 0, novel: 0 };
    const monthlyMap = Array.from({ length: 12 }, (_, idx) => ({
      month: idx + 1,
      added: 0,
      completed: 0,
      released: 0,
    }));

    const scoreCounts = new Map<number, number>();
    for (let s = 1; s <= 10; s++) scoreCounts.set(s, 0);

    // Bangumi Rating Distribution specifically for ANIME only!
    const bgmBuckets = [
      { label: '<6.0', min: 0, max: 6.0, count: 0 },
      { label: '6.0-6.5', min: 6.0, max: 6.5, count: 0 },
      { label: '6.5-7.0', min: 6.5, max: 7.0, count: 0 },
      { label: '7.0-7.5', min: 7.0, max: 7.5, count: 0 },
      { label: '7.5-8.0', min: 7.5, max: 8.0, count: 0 },
      { label: '8.0-8.5', min: 8.0, max: 8.5, count: 0 },
      { label: '8.5-9.0', min: 8.5, max: 9.0, count: 0 },
      { label: '9.0+', min: 9.0, max: 11, count: 0 },
    ];
    let animeBgmSum = 0;
    let animeBgmCount = 0;

    const tagCounts = new Map<string, number>();
    const peopleCounts = new Map<string, { role: string; count: number }>();

    let totalCompleted = 0;
    let scoreSum = 0;
    let scoreNum = 0;

    for (const item of filteredItems) {
      byType[item.mediaType] = (byType[item.mediaType] ?? 0) + 1;

      if (dimension === 'release') {
        if (item.releaseDate && item.releaseDate.length >= 7) {
          const m = Number(item.releaseDate.slice(5, 7));
          if (m >= 1 && m <= 12) monthlyMap[m - 1].released += 1;
        }
        if (item.status === 'completed') totalCompleted += 1;
      } else {
        if (matchesYearStr(item.addedAt)) {
          const m = Number(item.addedAt.slice(5, 7));
          if (m >= 1 && m <= 12) monthlyMap[m - 1].added += 1;
        }
        if (item.status === 'completed' && matchesYearStr(item.finishedAt || item.updatedAt)) {
          totalCompleted += 1;
          const m = Number((item.finishedAt || item.updatedAt).slice(5, 7));
          if (m >= 1 && m <= 12) monthlyMap[m - 1].completed += 1;
        }
      }

      if (item.ratingPersonal != null) {
        const rounded = Math.max(1, Math.min(10, Math.round(item.ratingPersonal)));
        scoreCounts.set(rounded, (scoreCounts.get(rounded) ?? 0) + 1);
        scoreSum += item.ratingPersonal;
        scoreNum += 1;
      }

      // Anime-only Bangumi score distribution & mean
      if (item.mediaType === 'anime' && item.ratingExternal != null && item.ratingExternal > 0) {
        animeBgmSum += item.ratingExternal;
        animeBgmCount += 1;
        const bucket = bgmBuckets.find((b) => item.ratingExternal! >= b.min && item.ratingExternal! < b.max);
        if (bucket) bucket.count += 1;
      }

      for (const tag of item.tags) {
        tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
      }

      const seenNames = new Set<string>();
      for (const ch of item.characters) {
        if (ch.cv && !seenNames.has(ch.cv)) {
          seenNames.add(ch.cv);
          const prev = peopleCounts.get(ch.cv) ?? { role: '声优 CV', count: 0 };
          prev.count += 1;
          peopleCounts.set(ch.cv, prev);
        }
      }
      for (const st of item.staff) {
        if (['导演', '监督', '动画制作', '音乐', '作者'].includes(st.role) && st.name) {
          const primary = st.name.split(/[\/、,，]/)[0].trim();
          if (primary && !seenNames.has(primary)) {
            seenNames.add(primary);
            const prev = peopleCounts.get(primary) ?? { role: st.role, count: 0 };
            prev.count += 1;
            peopleCounts.set(primary, prev);
          }
        }
      }
    }

    const heatmapCounts = new Map<string, number>();
    const bumpDate = (dateKey: string) => {
      if (!dateKey || dateKey.length < 10) return;
      if (year !== 'all' && !dateKey.startsWith(String(year))) return;
      heatmapCounts.set(dateKey, (heatmapCounts.get(dateKey) ?? 0) + 1);
    };

    const logRows = this.queryAll<{ date_key: string }>('SELECT date_key FROM activity_logs');
    for (const r of logRows) bumpDate(String(r.date_key));

    for (const item of allItems) {
      bumpDate(todayDateKey(item.addedAt));
      if (item.finishedAt) bumpDate(todayDateKey(item.finishedAt));
    }

    const noteRows = this.queryAll<{ created_at: string }>('SELECT created_at FROM media_notes');
    let totalNotes = 0;
    for (const r of noteRows) {
      const d = todayDateKey(String(r.created_at));
      if (year === 'all' || d.startsWith(String(year))) totalNotes += 1;
      bumpDate(d);
    }

    const epRow = this.queryOne<{ cnt: number }>('SELECT COUNT(*) as cnt FROM media_episodes WHERE watched = 1');

    const topTags = Array.from(tagCounts.entries())
      .map(([tag, count]) => ({ tag, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 12);

    const topPeople = Array.from(peopleCounts.entries())
      .map(([name, info]) => ({ name, role: info.role, count: info.count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 10);

    // Hall of Fame: STRICTLY >= 8.0 score only!
    const topRatedItems = [...filteredItems]
      .filter((i) => {
        const s = i.ratingPersonal ?? i.ratingExternal ?? 0;
        return s >= 8.0;
      })
      .sort((a, b) => (b.ratingPersonal ?? b.ratingExternal ?? 0) - (a.ratingPersonal ?? a.ratingExternal ?? 0))
      .slice(0, 12);

    // Top 10 Works by Bangumi Rating within this time range & dimension
    const topBangumiWorks = [...filteredItems]
      .filter((i) => i.ratingExternal != null && i.ratingExternal > 0)
      .sort((a, b) => {
        const diff = (b.ratingExternal ?? 0) - (a.ratingExternal ?? 0);
        if (Math.abs(diff) > 0.0001) return diff;
        return (b.ratingPersonal ?? 0) - (a.ratingPersonal ?? 0);
      })
      .slice(0, 10);

    // Top 10 Episodes by IMDb Rating within this time range & dimension
    const filteredMediaMap = new Map<number, MediaItem>();
    for (const item of filteredItems) filteredMediaMap.set(item.id, item);

    const imdbEpRows = this.queryAll<{
      id: number;
      media_id: number;
      number: number;
      title: string;
      title_cn: string;
      imdb_episode_id: string | null;
      imdb_rating: number;
      imdb_votes: number | null;
    }>(
      `SELECT id, media_id, number, title, title_cn, imdb_episode_id, imdb_rating, imdb_votes
       FROM media_episodes
       WHERE imdb_rating IS NOT NULL AND imdb_rating > 0
       ORDER BY imdb_rating DESC, COALESCE(imdb_votes, 0) DESC`,
    );

    const topImdbEpisodes: AnnualTopImdbEpisode[] = [];
    for (const r of imdbEpRows) {
      const parent = filteredMediaMap.get(Number(r.media_id));
      if (!parent) continue;
      topImdbEpisodes.push({
        episodeId: Number(r.id),
        mediaId: parent.id,
        mediaTitle: parent.title,
        coverUrl: parent.coverUrl,
        localCoverPath: parent.localCoverPath,
        releaseYear: parent.releaseYear,
        episodeNumber: Number(r.number),
        episodeTitle: String(r.title_cn || r.title || `第 ${r.number} 话`),
        imdbEpisodeId: r.imdb_episode_id ? String(r.imdb_episode_id) : null,
        imdbRating: Number(r.imdb_rating),
        imdbVotes: Number(r.imdb_votes ?? 0),
      });
      if (topImdbEpisodes.length >= 10) break;
    }

    return {
      year,
      dimension,
      availableYears,
      totalAdded: filteredItems.length,
      totalCompleted,
      totalEpisodesWatched: Number(epRow?.cnt ?? 0),
      totalNotes,
      averagePersonalScore: scoreNum > 0 ? Math.round((scoreSum / scoreNum) * 10) / 10 : null,
      animeBangumiCount: animeBgmCount,
      animeBangumiAverage: animeBgmCount > 0 ? Math.round((animeBgmSum / animeBgmCount) * 100) / 100 : null,
      animeBangumiDistribution: bgmBuckets,
      byType,
      monthlyActivity: monthlyMap,
      scoreDistribution: Array.from(scoreCounts.entries()).map(([score, count]) => ({ score, count })),
      topTags,
      topPeople,
      heatmap: Array.from(heatmapCounts.entries()).map(([date, count]) => ({ date, count })),
      topRatedItems,
      topBangumiWorks,
      topImdbEpisodes,
    };
  }
}
