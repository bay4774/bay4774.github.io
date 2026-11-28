import { readFile, mkdir, writeFile, rename, rm } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolveSourceFile } from './prepare-love.mjs';
import { encryptLovePayload } from '../src/lib/love-crypto.mjs';

const projectRoot = fileURLToPath(new URL('../', import.meta.url));
const privateDirectory = path.join(projectRoot, '.private/love/growth');
const require = createRequire(import.meta.url);
const astroRequire = createRequire(require.resolve('astro/package.json'));
const sharp = astroRequire('sharp');

function text(value, field, maximum = 2000, allowEmpty = false) {
  if (typeof value !== 'string' || (!allowEmpty && !value.trim())
    || value.length > maximum || value.includes('\0')) {
    throw new Error(`${field} 必须是长度不超过 ${maximum} 的有效文字。`);
  }
  return value;
}

function identifier(value, field) {
  if (typeof value !== 'string' || !/^[a-z][a-z0-9-]{0,63}$/.test(value)) {
    throw new Error(`${field} 必须是 1–64 个字符的英文短标识。`);
  }
  return value;
}

function collection(value, field, maximum) {
  if (!Array.isArray(value) || !value.length || value.length > maximum) {
    throw new Error(`${field} 必须包含 1–${maximum} 个条目。`);
  }
  return value;
}

/** Validate and whitelist source metadata before any image is opened. */
export function validateGrowthContent(content) {
  if (content?.version !== 1 || content.kind !== 'growth') {
    throw new Error('成长相册必须使用 version: 1 和 kind: growth。');
  }
  const photoIds = new Set();
  const photos = collection(content.photos, 'photos', 1000).map((photo, index) => {
    const id = identifier(photo?.id, `photos[${index}].id`);
    if (photoIds.has(id)) throw new Error('photos[].id 必须唯一。');
    photoIds.add(id);
    return {
      id,
      source: text(photo?.source, `photos[${index}].source`, 500),
      title: text(photo?.title, `photos[${index}].title`, 160),
      caption: text(photo?.caption, `photos[${index}].caption`, 2000, true),
      period: text(photo?.period, `photos[${index}].period`, 160),
    };
  });
  const chapterIds = new Set();
  const assignedPhotos = new Set();
  const chapters = collection(content.chapters, 'chapters', 100).map((chapter, index) => {
    const id = identifier(chapter?.id, `chapters[${index}].id`);
    if (chapterIds.has(id)) throw new Error('chapters[].id 必须唯一。');
    chapterIds.add(id);
    const references = collection(chapter?.photoIds, `chapters[${index}].photoIds`, 1000).map(reference => {
      if (typeof reference !== 'string' || !photoIds.has(reference)) {
        throw new Error('chapters[].photoIds 必须引用已有照片。');
      }
      if (assignedPhotos.has(reference)) throw new Error('每张照片必须恰好属于一个章节，不能重复引用。');
      assignedPhotos.add(reference);
      return reference;
    });
    return {
      id,
      title: text(chapter?.title, `chapters[${index}].title`, 160),
      subtitle: text(chapter?.subtitle, `chapters[${index}].subtitle`, 300),
      description: text(chapter?.description, `chapters[${index}].description`, 4000),
      note: text(chapter?.note, `chapters[${index}].note`, 2000, true),
      photoIds: references,
    };
  });
  if (assignedPhotos.size !== photoIds.size) throw new Error('每张照片必须恰好属于一个章节，不能遗漏照片。');
  const heroPhotoId = identifier(content.heroPhotoId, 'heroPhotoId');
  if (!photoIds.has(heroPhotoId)) throw new Error('heroPhotoId 必须引用已有照片。');
  return {
    version: 1,
    kind: 'growth',
    title: text(content.title, 'title', 160),
    subtitle: text(content.subtitle, 'subtitle', 300),
    intro: text(content.intro, 'intro', 4000),
    chronologyNote: text(content.chronologyNote, 'chronologyNote', 2000),
    heroPhotoId,
    chapters,
    photos,
    closing: {
      title: text(content.closing?.title, 'closing.title', 160),
      paragraphs: collection(content.closing?.paragraphs, 'closing.paragraphs', 30)
        .map((paragraph, index) => text(paragraph, `closing.paragraphs[${index}]`, 4000)),
    },
  };
}

/** Pack photographs in memory; Sharp strips EXIF/GPS metadata by default. */
export async function buildGrowthPayload(content, sourceDirectory = privateDirectory) {
  const normalized = validateGrowthContent(content);
  const photos = [];
  for (const photo of normalized.photos) {
    const filename = await resolveSourceFile(sourceDirectory, photo.source);
    const { data, info } = await sharp(filename)
      .rotate()
      .resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer({ resolveWithObject: true });
    const { source: _source, ...metadata } = photo;
    photos.push({ ...metadata, mime: 'image/webp', data: data.toString('base64'), width: info.width, height: info.height });
  }
  return { ...normalized, photos };
}

/** The growth book has its own credential; never fall back to the main album. */
export async function readGrowthPassword(passwordFile = path.join(privateDirectory, 'password.txt')) {
  let password;
  if (process.env.GROWTH_PASSWORD !== undefined) {
    password = process.env.GROWTH_PASSWORD;
  } else {
    try {
      // Remove a text editor's BOM/final line ending while preserving password whitespace.
      password = (await readFile(passwordFile, 'utf8')).replace(/^\uFEFF/, '').replace(/\r?\n$/, '');
    } catch (error) {
      if (error.code === 'ENOENT') {
        throw new Error('请设置 GROWTH_PASSWORD，或创建 .private/love/growth/password.txt。');
      }
      throw error;
    }
  }
  if (!password.length || /[\r\n]/.test(password)) {
    throw new Error('成长相册密码必须是一行非空文字。');
  }
  return password;
}

export async function prepareGrowth({
  sourceDirectory = privateDirectory,
  contentFile = path.join(privateDirectory, 'content.json'),
  outputDirectory = path.join(projectRoot, 'public/love/growth'),
  password,
} = {}) {
  const secret = password ?? await readGrowthPassword();
  const content = JSON.parse((await readFile(contentFile, 'utf8')).replace(/^\uFEFF/, ''));
  const payload = await buildGrowthPayload(content, sourceDirectory);
  const encrypted = `${JSON.stringify(await encryptLovePayload(payload, secret))}\n`;
  await mkdir(outputDirectory, { recursive: true });
  const temporary = path.join(outputDirectory, `.vault.${randomUUID()}.tmp`);
  try {
    await writeFile(temporary, encrypted, { encoding: 'utf8', flag: 'wx' });
    await rename(temporary, path.join(outputDirectory, 'vault.json'));
  } finally {
    await rm(temporary, { force: true });
  }
  return { photoCount: payload.photos.length, chapterCount: payload.chapters.length, bytes: Buffer.byteLength(encrypted) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    if (process.argv.length !== 2) throw new Error('用法：node scripts/prepare-growth.mjs');
    const result = await prepareGrowth();
    console.log(`已加密 ${result.photoCount} 张照片和 ${result.chapterCount} 个成长章节。`);
    console.log(`public/love/growth/vault.json：${(result.bytes / 1024 / 1024).toFixed(2)} MiB`);
  } catch (error) {
    // Parser and image errors can contain private source text or paths.
    console.error(error instanceof SyntaxError ? '成长相册 JSON 格式无效。' : '成长相册打包失败，请检查私有内容、素材路径和访问密码配置。');
    process.exitCode = 1;
  }
}
