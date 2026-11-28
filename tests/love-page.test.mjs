import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { resolveSourceFile } from '../scripts/prepare-love.mjs';

const root = path.resolve(process.env.TEST_DIST || 'dist');
const base = (process.env.BASE_PATH || '/').replace(/^\/?/, '/').replace(/\/+$/, '') || '';

async function builtFile(relative) {
  try { return await readFile(path.join(root, relative), 'utf8'); }
  catch { assert.fail(`Build the site before checking the love page: missing ${relative}`); }
}

test('the home links to a locked love page with no pre-rendered private media', async () => {
  const home = await builtFile('index.html');
  const page = await builtFile('love/index.html');
  assert.ok(home.includes(`href="${base}/love/"`), 'The homepage must expose the love entrance');
  assert.match(page, /<meta\b[^>]*name="robots"[^>]*content="noindex, nofollow, noarchive"/);
  assert.match(page, /<article\b[^>]*id="love-story"[^>]*\bhidden[^>]*>\s*<\/article>/,
    'The private article must be empty and hidden in the build');
  const passwordInput = page.match(/<input\b[^>]*id="love-password"[^>]*>/)?.[0];
  assert.ok(passwordInput, 'The gate must contain the password field');
  assert.match(passwordInput, /type="password"/);
  assert.doesNotMatch(passwordInput, /\bvalue\s*=/, 'Never prefill a password in generated HTML');
  assert.ok(page.includes(`data-vault-url="${base}/love/vault.json"`));
  assert.doesNotMatch(page, /data-song-url|song\.json/);
  assert.doesNotMatch(page, /<(?:audio|video)\b|data:(?:image|audio)\//i);
  assert.doesNotMatch(page, /<img\b[^>]*\bsrc\s*=/i,
    'The locked page must not expose original or unencrypted photographs');
  assert.doesNotMatch(page, /\.private[\\/]|password\.txt|LOVE_PASSWORD/);
});

test('published album scripts no longer expose the removed song controls', async () => {
  const page = await builtFile('love/index.html');
  const sources = [...page.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)].map(match => match[1]);
  assert.ok(sources.length, 'The album must load its client script');
  for (const source of sources) {
    const pathname = new URL(source, 'https://test.invalid').pathname;
    const relative = base && pathname.startsWith(`${base}/`) ? pathname.slice(base.length + 1) : pathname.replace(/^\//, '');
    const script = await builtFile(relative);
    assert.doesNotMatch(script, /我们的歌|播放我们的歌|song\.json|songUrl|global-music|music-player|lyrics-panel/);
  }
});

test('published love resources contain only fixed authenticated encryption envelopes', async () => {
  const rootEntries = await readdir(root);
  assert.equal(rootEntries.some(name => name.toLowerCase() === 'her image'), false,
    'Do not publish the original growth photograph upload directory');
  const entries = await readdir(path.join(root, 'love'), { withFileTypes: true });
  assert.deepEqual(entries.map(entry => entry.name).sort(), ['growth', 'index.html', 'vault.json'],
    'Do not publish source photos, music, passwords, or plaintext manifests alongside the gate');
  assert.ok(entries.find(entry => entry.name === 'growth')?.isDirectory());
  const growthEntries = await readdir(path.join(root, 'love/growth'), { withFileTypes: true });
  assert.deepEqual(growthEntries.map(entry => entry.name).sort(), ['index.html', 'vault.json'],
    'The growth page may publish its gate and encrypted vault only');
  assert.ok(growthEntries.every(entry => entry.isFile()), 'Growth resources must be regular files');
  const expectedKeys = ['cipher', 'ciphertext', 'iterations', 'iv', 'kdf', 'salt', 'version'].sort();
  for (const filename of ['vault.json', 'growth/vault.json']) {
    const envelope = JSON.parse(await builtFile(`love/${filename}`));
    assert.deepEqual(Object.keys(envelope).sort(), expectedKeys, 'Envelope must not contain plaintext fields');
    assert.equal(envelope.version, 1);
    assert.equal(envelope.kdf, 'PBKDF2-SHA256');
    assert.equal(envelope.iterations, 600_000);
    assert.equal(envelope.cipher, 'AES-GCM');
    assert.equal(Buffer.from(envelope.salt, 'base64').length, 16);
    assert.equal(Buffer.from(envelope.iv, 'base64').length, 12);
    assert.ok(Buffer.from(envelope.ciphertext, 'base64').length > 16);
    for (const field of ['salt', 'iv', 'ciphertext']) {
      assert.equal(Buffer.from(envelope[field], 'base64').toString('base64'), envelope[field]);
    }
  }
});

test('the growth page is independently locked with no pre-rendered private media', async () => {
  const page = await builtFile('love/growth/index.html');
  assert.match(page, /<meta\b[^>]*name="robots"[^>]*content="noindex, nofollow, noarchive"/);
  assert.match(page, /<(article|div|section)\b[^>]*id="growth-book"[^>]*\bhidden[^>]*>\s*<\/\1>/,
    'The private growth content must be empty and hidden in generated HTML');
  const passwordInput = page.match(/<input\b[^>]*id="growth-password"[^>]*>/)?.[0];
  assert.ok(passwordInput, 'The growth gate must contain a password field');
  assert.match(passwordInput, /type="password"/);
  assert.doesNotMatch(passwordInput, /\bvalue\s*=/);
  assert.ok(page.includes(`data-vault-url="${base}/love/growth/vault.json"`));
  assert.ok(page.includes(`href="${base}/love/"`), 'The growth page must link back to the private album');
  assert.doesNotMatch(page, /<(?:audio|video)\b|data:(?:image|audio)\//i);
  assert.doesNotMatch(page, /<img\b[^>]*\bsrc\s*=/i);
  assert.doesNotMatch(page, /\.private[\\/]|password\.txt|LOVE_PASSWORD/);
});

test('private source excerpts never enter published HTML, scripts, or data', async () => {
  // CI has the ciphertext but intentionally lacks .private/. Generic protection
  // still runs above; local builds additionally scan for actual private excerpts.
  let content;
  try { content = JSON.parse(await readFile('.private/love/content.json', 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return; throw error; }
  const checks = [];
  function addExcerpts(kind, values, minimumLength = 24) {
    for (const value of values) {
      if (typeof value === 'string' && value.trim().length >= minimumLength) {
        checks.push({ kind, value });
      }
    }
  }
  addExcerpts('original story', [content.intro, ...(content.chapters || []).map(chapter => chapter.text),
    ...(content.letter?.paragraphs || [])]);
  addExcerpts('expanded letters', (content.letters || []).flatMap(letter => letter.paragraphs || []));
  addExcerpts('love notes', (content.loveNotes || []).map(note => note.text));
  addExcerpts('photo titles', (content.photos || []).map(photo => photo.title), 4);
  addExcerpts('photo captions', (content.photos || []).map(photo => photo.caption), 4);
  addExcerpts('photo trip metadata', (content.photos || []).flatMap(photo => [photo.trip, photo.dateLabel]), 8);
  if (content.cloud !== undefined) {
    // The API origin may be public; its bearer token must only occur inside the
    // encrypted vault. Avoid assertion helpers that print the actual credential.
    assert.ok(typeof content.cloud.token === 'string' && /^[a-f0-9]{64}$/.test(content.cloud.token),
      'The private cloud configuration must contain a valid token');
    addExcerpts('cloud token', [content.cloud.token], 64);
  }
  // Individual lyric lines are much shorter than prose paragraphs. Empty stanza
  // breaks and tiny generic phrases are omitted without dropping the song itself.
  addExcerpts('lyrics', content.music?.lyrics || [], 6);
  if (content.relationshipDate !== undefined) {
    assert.match(content.relationshipDate, /^\d{4}-\d{2}-\d{2}$/,
      'The private relationship date must be a valid source value');
    const [year, month, day] = content.relationshipDate.split('-');
    addExcerpts('relationship date', [
      content.relationshipDate,
      [year, month, day].join('.'),
      [year, month, day].join('/'),
      `${year}年${Number(month)}月${Number(day)}日`,
      `${year} 年 ${Number(month)} 月 ${Number(day)} 日`,
    ], 1);
  }
  assert.ok(checks.length, 'Use private prose excerpts without embedding them in test source');
  for (const [field, present] of [
    ['expanded letters', Boolean(content.letters?.length)],
    ['love notes', Boolean(content.loveNotes?.length)],
    ['photo titles', Boolean(content.photos?.some(photo => photo.title?.trim().length >= 4))],
    ['photo captions', Boolean(content.photos?.some(photo => photo.caption?.trim().length >= 4))],
    ['cloud token', content.cloud !== undefined],
    ['lyrics', Boolean(content.music?.lyrics?.some(line => line.trim()))],
    ['relationship date', content.relationshipDate !== undefined],
  ]) {
    if (present) assert.ok(checks.some(check => check.kind === field), `No privacy canaries were collected for ${field}`);
  }
  // Deduplicate repeated lyrics and the original letter retained for compatibility.
  const excerpts = [...new Map(checks.map(check => [check.value, check])).values()]
    .map(({ kind, value }) => ({ kind, bytes: Buffer.from(value, 'utf8') }));
  let checked = 0;
  async function visit(directory) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const filename = path.join(directory, entry.name);
      if (entry.isDirectory()) { await visit(filename); continue; }
      if (!/\.(?:html|js|mjs|json|map|txt|xml|css|webmanifest)$/.test(entry.name)) continue;
      const bytes = await readFile(filename);
      const leak = excerpts.find(excerpt => bytes.includes(excerpt.bytes));
      // Report the source category only: never print private text on failure.
      assert.equal(Boolean(leak), false,
        `Private ${leak?.kind || 'content'} was found in generated file ${path.relative(root, filename)}`);
      checked++;
    }
  }
  await visit(root);
  assert.ok(checked > 0);
});

test('growth prose and original photographs never enter published files in plaintext', async () => {
  const privateRoot = path.resolve('.private/love/growth');
  let content;
  try { content = JSON.parse(await readFile(path.join(privateRoot, 'content.json'), 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return; throw error; }
  const checks = [];
  function add(kind, values) {
    for (const value of values) {
      if (typeof value !== 'string' || !value.trim()) continue;
      // Check source text and the normal JSON/HTML serializations of it.
      const escaped = value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
      // Tiny chapter labels can also occur as ordinary words in unrelated public
      // articles. Check complete string/text-node forms rather than substrings.
      const candidates = value.length >= 12
        ? [value, JSON.stringify(value).slice(1, -1), escaped]
        : [JSON.stringify(value), `'${value.replaceAll('\\', '\\\\').replaceAll("'", "\\'")}'`, `>${escaped}<`];
      for (const candidate of new Set(candidates)) {
        checks.push({ kind, bytes: Buffer.from(candidate, 'utf8') });
      }
    }
  }
  add('growth introduction', [content.title, content.subtitle, content.intro, content.chronologyNote]);
  add('growth chapters', (content.chapters || []).flatMap(chapter => [chapter.title, chapter.subtitle, chapter.description, chapter.note]));
  add('growth photo titles and captions', (content.photos || []).flatMap(photo => [photo.title, photo.caption]));
  add('growth photo periods', (content.photos || []).map(photo => photo.period));
  add('growth closing', [content.closing?.title, ...(content.closing?.paragraphs || [])]);
  add('growth source paths', (content.photos || []).flatMap(photo => [photo.source,
    typeof photo.source === 'string' ? path.posix.basename(photo.source.replaceAll('\\', '/')) : undefined,
    photo.originalFilename,
  ]));
  assert.ok(checks.some(check => check.kind === 'growth introduction'), 'Growth privacy checks need a private introduction canary');
  assert.ok(checks.some(check => check.kind === 'growth chapters'), 'Growth privacy checks need private chapter canaries');
  assert.ok(checks.some(check => check.kind === 'growth closing'), 'Growth privacy checks need private closing canaries');
  const originals = new Set();
  for (const photo of content.photos || []) {
    const filename = await resolveSourceFile(privateRoot, photo.source);
    const bytes = await readFile(filename);
    originals.add(createHash('sha256').update(bytes).digest('hex'));
  }
  assert.ok(originals.size > 0, 'Growth privacy checks need original photograph fingerprints');
  let checked = 0;
  async function visit(directory) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const filename = path.join(directory, entry.name);
      if (entry.isDirectory()) { await visit(filename); continue; }
      const bytes = await readFile(filename);
      const matchesOriginal = originals.has(createHash('sha256').update(bytes).digest('hex'));
      assert.equal(matchesOriginal, false,
        'An original growth photograph was found in the generated site');
      if (/\.(?:html|js|mjs|json|map|txt|xml|css|webmanifest)$/.test(entry.name)) {
        const leak = checks.find(check => bytes.includes(check.bytes));
        // Never print the actual private excerpt or source filename on failure.
        assert.equal(Boolean(leak), false,
          'Private growth content was found in the generated site');
      }
      checked++;
    }
  }
  await visit(root);
  assert.ok(checked > 0);
});
