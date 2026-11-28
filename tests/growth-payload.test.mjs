import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { buildGrowthPayload, prepareGrowth, readGrowthPassword, validateGrowthContent } from '../scripts/prepare-growth.mjs';
import { decryptLovePayload } from '../src/lib/love-crypto.mjs';

const require = createRequire(import.meta.url);
const sharp = createRequire(require.resolve('astro/package.json'))('sharp');

function isolatePasswordEnvironment(t) {
  const original = new Map(['GROWTH_PASSWORD', 'LOVE_PASSWORD'].map(name => [name, process.env[name]]));
  for (const name of original.keys()) delete process.env[name];
  t.after(() => {
    for (const [name, value] of original) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
}

function exampleContent() {
  return {
    version: 1, kind: 'growth', title: 'A sample life', subtitle: 'A sample subtitle',
    intro: 'A fictional introduction for a generated test fixture.',
    chronologyNote: 'The order follows the supplied source metadata.', heroPhotoId: 'small',
    chapters: [
      { id: 'beginning', title: 'Beginning', subtitle: 'First pages', description: 'A fictional early chapter.', note: '', photoIds: ['small'] },
      { id: 'later', title: 'Later', subtitle: 'More pages', description: 'A fictional later chapter.', note: 'A sample note.', photoIds: ['large'] },
    ],
    photos: [
      { id: 'small', source: 'images/small.jpg', title: 'A sample small image', caption: '', period: 'An early chapter' },
      { id: 'large', source: 'images/large.jpg', title: 'A sample large image', caption: 'A fictional caption.', period: 'A later chapter' },
    ],
    closing: { title: 'Next page', paragraphs: ['A fictional closing paragraph.'] },
  };
}

async function fixture(t) {
  const tempRoot = await realpath(os.tmpdir());
  const directory = await mkdtemp(path.join(tempRoot, 'growth-payload-'));
  const resolved = await realpath(directory);
  const relative = path.relative(tempRoot, resolved);
  assert.ok(relative.startsWith('growth-payload-') && !relative.includes(path.sep));
  t.after(() => rm(resolved, { recursive: true, force: true }));
  const source = path.join(resolved, 'source');
  const images = path.join(source, 'images');
  const output = path.join(resolved, 'output');
  const outside = path.join(resolved, 'outside');
  await Promise.all([mkdir(images, { recursive: true }), mkdir(outside)]);
  await Promise.all([
    sharp({ create: { width: 64, height: 48, channels: 3, background: '#cc3344' } }).jpeg().toFile(path.join(images, 'small.jpg')),
    sharp({ create: { width: 3200, height: 1800, channels: 3, background: '#447755' } }).withMetadata({ orientation: 6 }).jpeg().toFile(path.join(images, 'large.jpg')),
    writeFile(path.join(outside, 'not-a-photo.txt'), 'An outside fixture file.'),
  ]);
  return { source, output, outside };
}

test('growth metadata retains only the declared source schema and independent arrays', () => {
  const content = exampleContent();
  Object.assign(content, { privateMemo: 'do-not-include' });
  Object.assign(content.photos[0], { privateMemo: 'do-not-include', data: 'untrusted' });
  Object.assign(content.chapters[0], { privateMemo: 'do-not-include' });
  Object.assign(content.closing, { privateMemo: 'do-not-include' });
  const normalized = validateGrowthContent(content);
  assert.deepEqual(normalized, exampleContent());
  assert.notEqual(normalized.chapters[0].photoIds, content.chapters[0].photoIds);
  assert.notEqual(normalized.closing.paragraphs, content.closing.paragraphs);
});

test('growth source rejects missing fields, invalid identifiers and malformed collections', () => {
  for (const value of [null, {}, [], { ...exampleContent(), version: 2 }, { ...exampleContent(), kind: 'love' }]) {
    assert.throws(() => validateGrowthContent(value));
  }
  for (const field of ['title', 'subtitle', 'intro', 'chronologyNote', 'heroPhotoId']) {
    for (const value of ['', '   ', null, 23, {}]) {
      assert.throws(() => validateGrowthContent({ ...exampleContent(), [field]: value }), new RegExp(field));
    }
  }
  for (const field of ['photos', 'chapters']) {
    for (const value of [[], null, 'wrong', [null]]) {
      assert.throws(() => validateGrowthContent({ ...exampleContent(), [field]: value }));
    }
  }
  const longTitle = exampleContent(); longTitle.title = 'x'.repeat(161);
  assert.throws(() => validateGrowthContent(longTitle), /title/);
  const badId = exampleContent(); badId.photos[0].id = '../escape';
  assert.throws(() => validateGrowthContent(badId), /id/);
  const duplicateId = exampleContent(); duplicateId.photos[1].id = duplicateId.photos[0].id;
  assert.throws(() => validateGrowthContent(duplicateId), /唯一/);
  const duplicateChapter = exampleContent(); duplicateChapter.chapters[1].id = duplicateChapter.chapters[0].id;
  assert.throws(() => validateGrowthContent(duplicateChapter), /唯一/);
  const noClosing = exampleContent(); noClosing.closing.paragraphs = [];
  assert.throws(() => validateGrowthContent(noClosing), /closing.paragraphs/);
});

test('chapters partition all photographs exactly once and the cover references a real photograph', () => {
  const unknown = exampleContent(); unknown.chapters[0].photoIds = ['missing'];
  assert.throws(() => validateGrowthContent(unknown), /已有照片/);
  const repeated = exampleContent(); repeated.chapters[0].photoIds = ['small', 'small'];
  assert.throws(() => validateGrowthContent(repeated), /重复引用/);
  const crossChapter = exampleContent(); crossChapter.chapters[1].photoIds = ['small', 'large'];
  assert.throws(() => validateGrowthContent(crossChapter), /重复引用/);
  const omitted = exampleContent(); omitted.chapters.pop();
  assert.throws(() => validateGrowthContent(omitted), /遗漏/);
  const emptyChapter = exampleContent(); emptyChapter.chapters[0].photoIds = [];
  assert.throws(() => validateGrowthContent(emptyChapter), /photoIds/);
  const badHero = exampleContent(); badHero.heroPhotoId = 'missing';
  assert.throws(() => validateGrowthContent(badHero), /heroPhotoId/);
});

test('growth image sources reject traversal, absolute paths and symlink escapes', async t => {
  const { source, outside } = await fixture(t);
  for (const invalid of ['../outside/not-a-photo.txt', 'images/../../outside/not-a-photo.txt', 'images/./small.jpg', 'images//small.jpg', path.join(outside, 'not-a-photo.txt'), 'C:\\private\\image.jpg']) {
    const content = exampleContent(); content.photos[0].source = invalid;
    await assert.rejects(buildGrowthPayload(content, source));
  }
  const link = path.join(source, 'escape');
  try { await symlink(outside, link, process.platform === 'win32' ? 'junction' : 'dir'); }
  catch (error) {
    if (process.platform === 'win32' && error.code === 'EPERM') {
      t.diagnostic('Fixture junctions are not permitted; traversal checks still passed.');
      return;
    }
    throw error;
  }
  const content = exampleContent(); content.photos[0].source = 'escape/not-a-photo.txt';
  await assert.rejects(buildGrowthPayload(content, source), /以外/);
});

test('growth packing rotates and bounds images, strips EXIF and omits private source paths', async t => {
  const { source } = await fixture(t);
  const payload = await buildGrowthPayload(exampleContent(), source);
  assert.deepEqual(payload.photos.map(photo => [photo.width, photo.height]), [[64, 48], [900, 1600]]);
  for (const photo of payload.photos) {
    assert.equal(Object.hasOwn(photo, 'source'), false);
    assert.equal(photo.mime, 'image/webp');
    const metadata = await sharp(Buffer.from(photo.data, 'base64')).metadata();
    assert.equal(metadata.format, 'webp');
    assert.equal(metadata.exif, undefined);
    assert.equal(metadata.orientation, undefined);
    assert.equal(metadata.icc, undefined);
  }
  assert.equal(JSON.stringify(payload).includes('images/'), false);
});

test('growth preparation writes only an authenticated vault that unlocks with the supplied password', async t => {
  const { source, output } = await fixture(t);
  const contentFile = path.join(source, 'content.json');
  const content = exampleContent();
  await writeFile(contentFile, JSON.stringify(content));
  const password = 'synthetic-growth-fixture-password';
  const summary = await prepareGrowth({ sourceDirectory: source, contentFile, outputDirectory: output, password });
  assert.equal(summary.photoCount, 2);
  assert.equal(summary.chapterCount, 2);
  assert.deepEqual(await readdir(output), ['vault.json']);
  const raw = await readFile(path.join(output, 'vault.json'), 'utf8');
  assert.equal(raw.includes(password), false);
  assert.equal(raw.includes(content.intro), false);
  const envelope = JSON.parse(raw);
  assert.deepEqual(Object.keys(envelope).sort(), ['cipher', 'ciphertext', 'iterations', 'iv', 'kdf', 'salt', 'version']);
  const restored = await decryptLovePayload(envelope, password);
  assert.equal(restored.kind, 'growth');
  assert.equal(restored.photos.length, 2);
  assert.equal(restored.intro, content.intro);
  assert.equal(Object.hasOwn(restored.photos[0], 'source'), false);
  await assert.rejects(decryptLovePayload(envelope, 'wrong-fixture-password'));
  const tampered = { ...envelope, ciphertext: `${envelope.ciphertext[0] === 'A' ? 'B' : 'A'}${envelope.ciphertext.slice(1)}` };
  await assert.rejects(decryptLovePayload(tampered, password));
  content.photos[0].source = '../outside/not-a-photo.txt';
  await writeFile(contentFile, JSON.stringify(content));
  await assert.rejects(prepareGrowth({ sourceDirectory: source, contentFile, outputDirectory: output, password }));
  assert.equal(await readFile(path.join(output, 'vault.json'), 'utf8'), raw, 'An invalid update must preserve the existing published vault');
  assert.deepEqual(await readdir(output), ['vault.json']);
});

test('growth password file is independent, strips only editor markers and rejects invalid lines', async t => {
  isolatePasswordEnvironment(t);
  const { source } = await fixture(t);
  const passwordFile = path.join(source, 'growth-password.txt');
  process.env.LOVE_PASSWORD = 'synthetic-main-album-password';
  await assert.rejects(readGrowthPassword(passwordFile), /GROWTH_PASSWORD/,
    'Missing growth credentials must not fall back to the main album password');
  for (const suffix of ['', '\n', '\r\n']) {
    await writeFile(passwordFile, `\uFEFF  synthetic-growth-file-password  ${suffix}`);
    assert.equal(await readGrowthPassword(passwordFile), '  synthetic-growth-file-password  ');
  }
  for (const invalid of ['', '\uFEFF', '\n', '\r\n', 'first\nsecond', 'first\rsecond', 'first\n\n']) {
    await writeFile(passwordFile, invalid);
    await assert.rejects(readGrowthPassword(passwordFile), /一行非空/);
  }
});

test('only the growth environment credential overrides its file and default preparation uses it', async t => {
  isolatePasswordEnvironment(t);
  const { source, output } = await fixture(t);
  const passwordFile = path.join(source, 'growth-password.txt');
  await writeFile(passwordFile, 'synthetic-file-password');
  process.env.LOVE_PASSWORD = 'synthetic-main-album-password';
  process.env.GROWTH_PASSWORD = 'synthetic-growth-environment-password';
  assert.equal(await readGrowthPassword(passwordFile), process.env.GROWTH_PASSWORD);
  const contentFile = path.join(source, 'content.json');
  await writeFile(contentFile, JSON.stringify(exampleContent()));
  await prepareGrowth({ sourceDirectory: source, contentFile, outputDirectory: output });
  const envelope = JSON.parse(await readFile(path.join(output, 'vault.json'), 'utf8'));
  assert.equal((await decryptLovePayload(envelope, process.env.GROWTH_PASSWORD)).kind, 'growth');
  await assert.rejects(decryptLovePayload(envelope, process.env.LOVE_PASSWORD));
  await assert.rejects(decryptLovePayload(envelope, 'synthetic-file-password'));
  for (const invalid of ['', 'first\nsecond', 'first\rsecond', 'first\n']) {
    process.env.GROWTH_PASSWORD = invalid;
    await assert.rejects(readGrowthPassword(passwordFile), /一行非空/,
      'An invalid growth environment credential must not silently fall back to the file');
  }
});
