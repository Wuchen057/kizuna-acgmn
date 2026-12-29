import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';

export const IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif', '.bmp']);
export const AUDIO_EXTS = new Set(['.mp3', '.flac', '.wav', '.m4a', '.ogg', '.aac', '.opus']);
export const COMIC_ARCHIVE_EXTS = new Set(['.cbz', '.zip']);
export const NOVEL_EXTS = new Set(['.epub', '.txt']);

function naturalSort(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

export function buildZipMediaUrl(archivePath: string, entryPath: string): string {
  return `kizuna-media://zip?archive=${encodeURIComponent(archivePath)}&entry=${encodeURIComponent(entryPath)}`;
}

export function buildLocalMediaUrl(filePath: string): string {
  return `kizuna-media://local?path=${encodeURIComponent(filePath)}`;
}

/**
 * Load all image page URLs from either a folder of images OR a .cbz/.zip archive
 */
export async function loadLocalComicPages(targetPath: string): Promise<string[]> {
  if (!fs.existsSync(targetPath)) {
    throw new Error(`找不到漫画路径: ${targetPath}`);
  }
  const stat = fs.statSync(targetPath);
  if (stat.isDirectory()) {
    const entries = fs.readdirSync(targetPath, { withFileTypes: true });
    return entries
      .filter((e) => e.isFile() && IMAGE_EXTS.has(path.extname(e.name).toLowerCase()))
      .map((e) => e.name)
      .sort(naturalSort)
      .map((name) => buildLocalMediaUrl(path.join(targetPath, name)));
  }

  const ext = path.extname(targetPath).toLowerCase();
  if (COMIC_ARCHIVE_EXTS.has(ext)) {
    const buffer = fs.readFileSync(targetPath);
    const zip = await JSZip.loadAsync(buffer);
    const imageEntries: string[] = [];
    zip.forEach((relativePath, file) => {
      if (file.dir) return;
      if (relativePath.startsWith('__MACOSX/')) return;
      const entryExt = path.extname(relativePath).toLowerCase();
      if (IMAGE_EXTS.has(entryExt)) {
        imageEntries.push(relativePath);
      }
    });
    imageEntries.sort(naturalSort);
    return imageEntries.map((entry) => buildZipMediaUrl(targetPath, entry));
  }

  throw new Error('暂仅支持图片文件夹、CBZ 或 ZIP 漫画包');
}

/**
 * Scan a root comic folder for chapter subfolders or .cbz/.zip files
 */
export function scanComicFolder(folderPath: string): Array<{ title: string; localPath: string }> {
  const entries = fs.readdirSync(folderPath, { withFileTypes: true });
  const results: Array<{ title: string; localPath: string }> = [];

  for (const e of entries) {
    const full = path.join(folderPath, e.name);
    if (e.isDirectory()) {
      const hasImages = fs
        .readdirSync(full, { withFileTypes: true })
        .some((sub) => sub.isFile() && IMAGE_EXTS.has(path.extname(sub.name).toLowerCase()));
      if (hasImages) {
        results.push({ title: e.name, localPath: full });
      }
    } else if (e.isFile() && COMIC_ARCHIVE_EXTS.has(path.extname(e.name).toLowerCase())) {
      results.push({ title: path.basename(e.name, path.extname(e.name)), localPath: full });
    }
  }

  // If no chapter subfolders/archives, treat the folder itself as 1 chapter if it contains images
  if (results.length === 0) {
    const hasImages = entries.some((e) => e.isFile() && IMAGE_EXTS.has(path.extname(e.name).toLowerCase()));
    if (hasImages) {
      results.push({ title: path.basename(folderPath), localPath: folderPath });
    }
  }

  results.sort((a, b) => naturalSort(a.title, b.title));
  return results;
}

/**
 * Scan a music folder for audio tracks + matching .lrc files
 */
export function scanMusicFolder(folderPath: string): Array<{ title: string; localPath: string; lrcPath: string | null }> {
  const entries = fs.readdirSync(folderPath, { withFileTypes: true });
  const tracks = entries
    .filter((e) => e.isFile() && AUDIO_EXTS.has(path.extname(e.name).toLowerCase()))
    .map((e) => {
      const full = path.join(folderPath, e.name);
      const base = path.basename(e.name, path.extname(e.name));
      const lrcCandidate = path.join(folderPath, `${base}.lrc`);
      return {
        title: base,
        localPath: full,
        lrcPath: fs.existsSync(lrcCandidate) ? lrcCandidate : null,
      };
    })
    .sort((a, b) => naturalSort(a.title, b.title));
  return tracks;
}

/**
 * Decode text file cleanly (UTF-8 with GB18030 fallback for Chinese TXT/LRC files)
 */
export function readTextSmartEncoding(filePath: string): string {
  const buf = fs.readFileSync(filePath);
  try {
    const utf8 = new TextDecoder('utf-8', { fatal: true }).decode(buf);
    return utf8.replace(/^\uFEFF/, '');
  } catch {
    try {
      return new TextDecoder('gb18030').decode(buf);
    } catch {
      return buf.toString('utf8');
    }
  }
}

export interface ParsedNovelChapter {
  index: number;
  title: string;
  paragraphs: string[];
  images: string[];
}

export interface ParsedNovelBook {
  title: string;
  format: 'epub' | 'txt';
  chapters: ParsedNovelChapter[];
  illustrations: string[];
}

function stripHtmlToParagraphs(html: string, archivePath: string, chapterDir: string): { paragraphs: string[]; images: string[] } {
  const images: string[] = [];
  // Extract <img src="..."> and <image xlink:href="...">
  const imgRegex = /(?:<img[^>]+src=["']([^"']+)["']|<image[^>]+(?:xlink:href|href)=["']([^"']+)["'])/gi;
  let m: RegExpExecArray | null;
  while ((m = imgRegex.exec(html)) !== null) {
    const rawSrc = m[1] || m[2];
    if (!rawSrc || rawSrc.startsWith('http') || rawSrc.startsWith('data:')) continue;
    const resolved = path.posix.normalize(path.posix.join(chapterDir, rawSrc)).replace(/^\/+/, '');
    images.push(buildZipMediaUrl(archivePath, resolved));
  }

  // Extract body content if present
  const bodyMatch = html.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
  const body = bodyMatch ? bodyMatch[1] : html;

  const cleaned = body
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<rt[^>]*>[\s\S]*?<\/rt>/gi, '') // remove Japanese ruby furigana annotations cleanly
    .replace(/<\/?(?:p|div|br|h[1-6]|li|blockquote|hr)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");

  const paragraphs = cleaned
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  return { paragraphs, images };
}

/**
 * Parse a local .epub or .txt light novel, including full illustration extraction for EPUBs
 */
export async function parseLocalNovel(filePath: string): Promise<ParsedNovelBook> {
  if (!fs.existsSync(filePath)) {
    throw new Error(`找不到小说文件: ${filePath}`);
  }
  const ext = path.extname(filePath).toLowerCase();
  const baseTitle = path.basename(filePath, ext);

  if (ext === '.txt') {
    const raw = readTextSmartEncoding(filePath);
    const lines = raw.split(/\r?\n/);
    const chapterRegex = /^\s*(?:第[零一二三四五六七八九十百千万0-9]+[章卷回节话集部]|Chapter\s*\d+|序章|楔子|尾声|后记|番外|Interlude|Prologue|Epilogue)/i;

    const chapters: ParsedNovelChapter[] = [];
    let currentTitle = '正文';
    let currentParas: string[] = [];

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      if (trimmed.length < 48 && chapterRegex.test(trimmed)) {
        if (currentParas.length > 0) {
          chapters.push({ index: chapters.length, title: currentTitle, paragraphs: currentParas, images: [] });
        }
        currentTitle = trimmed;
        currentParas = [];
      } else {
        currentParas.push(trimmed);
      }
    }
    if (currentParas.length > 0 || chapters.length === 0) {
      chapters.push({ index: chapters.length, title: currentTitle, paragraphs: currentParas, images: [] });
    }

    // If a huge TXT had no chapter headings, split every 120 paragraphs for comfortable reading
    if (chapters.length === 1 && chapters[0].paragraphs.length > 160) {
      const all = chapters[0].paragraphs;
      const chunked: ParsedNovelChapter[] = [];
      const size = 120;
      for (let i = 0; i < all.length; i += size) {
        chunked.push({
          index: chunked.length,
          title: `第 ${chunked.length + 1} 节`,
          paragraphs: all.slice(i, i + size),
          images: [],
        });
      }
      return { title: baseTitle, format: 'txt', chapters: chunked, illustrations: [] };
    }

    return { title: baseTitle, format: 'txt', chapters, illustrations: [] };
  }

  if (ext === '.epub') {
    const buffer = fs.readFileSync(filePath);
    const zip = await JSZip.loadAsync(buffer);

    // 1. Collect all embedded illustrations across the EPUB
    const illustrations: string[] = [];
    zip.forEach((relPath, entry) => {
      if (entry.dir) return;
      if (IMAGE_EXTS.has(path.extname(relPath).toLowerCase())) {
        illustrations.push(relPath);
      }
    });
    illustrations.sort(naturalSort);
    const illustrationUrls = illustrations.map((p) => buildZipMediaUrl(filePath, p));

    // 2. Locate OPF via META-INF/container.xml
    let opfPath = '';
    const containerFile = zip.file('META-INF/container.xml');
    if (containerFile) {
      const containerXml = await containerFile.async('string');
      const m = containerXml.match(/full-path=["']([^"']+)["']/i);
      if (m?.[1]) opfPath = m[1];
    }
    if (!opfPath) {
      zip.forEach((relPath) => {
        if (relPath.endsWith('.opf') && !opfPath) opfPath = relPath;
      });
    }

    const chapterFiles: Array<{ href: string; title?: string }> = [];
    let bookTitle = baseTitle;

    if (opfPath && zip.file(opfPath)) {
      const opfDir = path.posix.dirname(opfPath);
      const opfXml = await zip.file(opfPath)!.async('string');

      const titleMatch = opfXml.match(/<dc:title[^>]*>([\s\S]*?)<\/dc:title>/i);
      if (titleMatch?.[1]?.trim()) {
        bookTitle = titleMatch[1].trim();
      }

      const manifest = new Map<string, string>();
      const itemRegex = /<item\s+([^>]+?)\/?>/gi;
      let im: RegExpExecArray | null;
      while ((im = itemRegex.exec(opfXml)) !== null) {
        const attrs = im[1];
        const idM = attrs.match(/id=["']([^"']+)["']/i);
        const hrefM = attrs.match(/href=["']([^"']+)["']/i);
        if (idM && hrefM) {
          const fullHref = opfDir === '.' ? hrefM[1] : path.posix.normalize(path.posix.join(opfDir, hrefM[1]));
          manifest.set(idM[1], decodeURIComponent(fullHref));
        }
      }

      const spineRegex = /<itemref\s+[^>]*idref=["']([^"']+)["'][^>]*\/?>/gi;
      let sm: RegExpExecArray | null;
      while ((sm = spineRegex.exec(opfXml)) !== null) {
        const href = manifest.get(sm[1]);
        if (href) chapterFiles.push({ href });
      }
    }

    // Fallback: list all xhtml/html files if spine was empty
    if (chapterFiles.length === 0) {
      const htmls: string[] = [];
      zip.forEach((relPath, entry) => {
        if (!entry.dir && /\.(xhtml|html|htm)$/i.test(relPath)) {
          htmls.push(relPath);
        }
      });
      htmls.sort(naturalSort);
      htmls.forEach((href) => chapterFiles.push({ href }));
    }

    const chapters: ParsedNovelChapter[] = [];
    for (const ch of chapterFiles) {
      const entry = zip.file(ch.href);
      if (!entry) continue;
      const html = await entry.async('string');
      const hTitle =
        html.match(/<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/i)?.[1]?.replace(/<[^>]+>/g, '').trim() ||
        html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.replace(/<[^>]+>/g, '').trim() ||
        '';
      const chapterDir = path.posix.dirname(ch.href);
      const { paragraphs, images } = stripHtmlToParagraphs(html, filePath, chapterDir === '.' ? '' : chapterDir);
      if (paragraphs.length === 0 && images.length === 0) continue;

      const title =
        hTitle && hTitle.length < 60 && hTitle !== bookTitle
          ? hTitle
          : images.length > 0 && paragraphs.length === 0
            ? `插画页 ${chapters.length + 1}`
            : `第 ${chapters.length + 1} 节`;

      chapters.push({
        index: chapters.length,
        title,
        paragraphs,
        images,
      });
    }

    return {
      title: bookTitle,
      format: 'epub',
      chapters,
      illustrations: illustrationUrls,
    };
  }

  throw new Error('暂仅支持 .epub 与 .txt 格式轻小说');
}
