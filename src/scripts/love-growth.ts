import { decryptLovePayload } from '../lib/love-crypto.mjs';

type GrowthPhoto = { id: string; title: string; caption: string; period: string; mime: 'image/webp'; data: string; width: number; height: number };
type GrowthChapter = { id: string; title: string; subtitle: string; description: string; note: string; photoIds: string[] };
type GrowthContent = { version: 1; kind: 'growth'; title: string; subtitle: string; intro: string; chronologyNote: string; heroPhotoId: string; chapters: GrowthChapter[]; photos: GrowthPhoto[]; closing: { title: string; paragraphs: string[] } };

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text?: string): HTMLElementTagNameMap[K] {
  const result = document.createElement(tag);
  if (className) result.className = className;
  if (text !== undefined) result.textContent = text;
  return result;
}
function required<T extends HTMLElement>(id: string): T {
  const result = document.getElementById(id);
  if (!result) throw new Error('Missing page element.');
  return result as T;
}
const main = required('growth-main');
const gate = required('growth-gate');
const book = required('growth-book');
const form = required<HTMLFormElement>('growth-form');
const password = required<HTMLInputElement>('growth-password');
const unlock = required<HTMLButtonElement>('growth-unlock');
const showPassword = required<HTMLButtonElement>('growth-show-password');
const lock = required<HTMLButtonElement>('lock-growth');
const message = required('growth-message');
const dialog = required<HTMLDialogElement>('growth-photo-dialog');
const large = required<HTMLImageElement>('growth-photo-large');
const photoViewport = required('growth-photo-viewport');
const photoTitle = required('growth-photo-title');
const photoCaption = required('growth-photo-caption');
const photoPosition = required('growth-photo-position');
const zoom = required<HTMLButtonElement>('growth-photo-zoom');
let content: GrowthContent | null = null;
let photos: GrowthPhoto[] = [];
let activePhoto = 0;
let openedBy: HTMLElement | null = null;
let generation = 0;
let pending: AbortController | null = null;
let interactions: AbortController | null = null;
let observer: IntersectionObserver | null = null;
const urls = new Map<string, string>();

function checkContent(value: unknown): asserts value is GrowthContent {
  if (!value || typeof value !== 'object') throw new Error('Invalid content.');
  const data = value as GrowthContent;
  const text = (item: unknown) => typeof item === 'string';
  if (data.version !== 1 || data.kind !== 'growth'
    || ![data.title, data.subtitle, data.intro, data.chronologyNote, data.heroPhotoId].every(text)
    || !Array.isArray(data.photos) || !data.photos.length || data.photos.length > 1000
    || !Array.isArray(data.chapters) || !data.chapters.length || data.chapters.length > 100
    || !data.closing || !text(data.closing.title) || !Array.isArray(data.closing.paragraphs)
    || !data.closing.paragraphs.every(text)) throw new Error('Invalid content.');
  const ids = new Set<string>();
  for (const photo of data.photos) {
    if (!photo || ![photo.id, photo.title, photo.caption, photo.period, photo.data].every(text)
      || !/^[a-zA-Z0-9-]+$/.test(photo.id) || ids.has(photo.id) || photo.mime !== 'image/webp'
      || !Number.isInteger(photo.width) || !Number.isInteger(photo.height)
      || photo.width < 1 || photo.width > 10000 || photo.height < 1 || photo.height > 10000
      || !/^[A-Za-z0-9+/]+={0,2}$/.test(photo.data)) throw new Error('Invalid photo.');
    ids.add(photo.id);
  }
  const chapterIds = new Set<string>();
  const assigned = new Set<string>();
  for (const chapter of data.chapters) {
    if (!chapter || ![chapter.id, chapter.title, chapter.subtitle, chapter.description, chapter.note].every(text)
      || !/^[a-zA-Z0-9-]+$/.test(chapter.id) || chapterIds.has(chapter.id)
      || !Array.isArray(chapter.photoIds) || !chapter.photoIds.length) throw new Error('Invalid chapter.');
    chapterIds.add(chapter.id);
    for (const id of chapter.photoIds) {
      if (!ids.has(id) || assigned.has(id)) throw new Error('Invalid photo order.');
      assigned.add(id);
    }
  }
  if (assigned.size !== ids.size || !ids.has(data.heroPhotoId)) throw new Error('Incomplete content.');
}

function urlFor(photo: GrowthPhoto): string {
  let url = urls.get(photo.id);
  if (!url) {
    const binary = atob(photo.data);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    url = URL.createObjectURL(new Blob([bytes], { type: photo.mime }));
    urls.set(photo.id, url);
  }
  return url;
}
function resetZoom() {
  photoViewport.classList.remove('is-zoomed');
  large.style.removeProperty('width');
  zoom.textContent = '放大查看';
  zoom.setAttribute('aria-pressed', 'false');
  photoViewport.scrollTop = 0;
  photoViewport.scrollLeft = 0;
}
function showPhoto(index: number, source?: HTMLElement) {
  if (!content || !photos.length) return;
  activePhoto = (index + photos.length) % photos.length;
  const photo = photos[activePhoto];
  resetZoom();
  large.src = urlFor(photo);
  large.alt = photo.title;
  large.width = photo.width;
  large.height = photo.height;
  photoTitle.textContent = photo.title;
  photoCaption.textContent = [photo.period, photo.caption].filter(Boolean).join(' · ');
  photoPosition.textContent = `${activePhoto + 1} / ${photos.length}`;
  if (!dialog.open) {
    openedBy = source || document.activeElement as HTMLElement;
    dialog.showModal();
    document.body.classList.add('photo-is-open');
  }
}
function closePhoto() {
  dialog.close();
  document.body.classList.remove('photo-is-open');
  large.removeAttribute('src');
  large.alt = '';
  photoTitle.textContent = '';
  photoCaption.textContent = '';
  photoPosition.textContent = '';
  resetZoom();
  if (openedBy?.isConnected) openedBy.focus({ preventScroll: true });
  openedBy = null;
}
function photograph(photo: GrowthPhoto, className = '', eager = false) {
  const figure = element('figure', `growth-print ${className}`);
  figure.classList.toggle('is-landscape', photo.width > photo.height);
  const button = element('button', 'growth-photo-button');
  button.type = 'button';
  button.setAttribute('aria-label', `查看照片：${photo.title}`);
  const image = element('img');
  image.src = urlFor(photo);
  image.alt = photo.title;
  image.width = photo.width;
  image.height = photo.height;
  image.loading = eager ? 'eager' : 'lazy';
  image.decoding = 'async';
  button.append(image, element('span', 'print-open', '查看大图 ↗'));
  button.addEventListener('click', () => showPhoto(photos.findIndex(item => item.id === photo.id), button));
  const caption = element('figcaption');
  caption.append(element('span', 'print-title', photo.title), element('span', 'print-period', photo.period));
  figure.append(button, caption);
  return figure;
}
function bookmarkLink(chapter: GrowthChapter) {
  const link = element('a', 'chapter-bookmark', chapter.title);
  link.href = `#chapter-${chapter.id}`;
  link.dataset.chapter = chapter.id;
  return link;
}
function render(data: GrowthContent) {
  content = data;
  const byId = new Map(data.photos.map(photo => [photo.id, photo]));
  photos = data.chapters.flatMap(chapter => chapter.photoIds.map(id => byId.get(id)!));
  interactions = new AbortController();
  const signal = interactions.signal;
  const cover = element('section', 'growth-cover');
  cover.id = 'growth-cover';
  const coverCopy = element('div', 'open-cover-copy');
  const heading = element('h1', '', data.title);
  heading.tabIndex = -1;
  coverCopy.append(heading, element('p', 'book-dedication', data.subtitle), element('p', 'cover-intro', data.intro));
  const begin = element('a', 'growth-button primary', '从小时候翻起 ↓');
  begin.href = `#chapter-${data.chapters[0].id}`;
  coverCopy.append(begin);
  const childhood = byId.get(data.chapters[0].photoIds[Math.min(2, data.chapters[0].photoIds.length - 1)])!;
  const childhoodPrint = photograph(childhood, 'cover-childhood', true);
  coverCopy.append(childhoodPrint);
  const coverPortrait = photograph(byId.get(data.heroPhotoId)!, 'cover-portrait', true);
  cover.append(coverCopy, coverPortrait);

  const navigation = element('nav', 'growth-bookmarks');
  navigation.setAttribute('aria-label', '成长章节');
  const bookmarkList = element('div', 'bookmark-list');
  data.chapters.forEach(chapter => bookmarkList.append(bookmarkLink(chapter)));
  const progress = element('progress', 'growth-progress');
  progress.max = 100;
  progress.value = 0;
  progress.setAttribute('aria-label', '成长相册阅读进度');
  navigation.append(bookmarkList, progress);

  const contents = element('section', 'growth-contents');
  const contentsTitle = element('div');
  contentsTitle.append(element('h2', '', '沿着时光，认识你'), element('p', '', data.chronologyNote));
  const surprise = element('button', 'growth-button surprise-button', '随机翻到一张 ↗');
  surprise.type = 'button';
  surprise.addEventListener('click', () => showPhoto(Math.floor(Math.random() * photos.length), surprise));
  const count = element('div', 'growth-count');
  count.append(element('strong', '', String(photos.length)), element('span', '', '张照片，慢慢看。'), surprise);
  contents.append(contentsTitle, count);
  book.append(cover, navigation, contents);

  data.chapters.forEach((chapter, chapterIndex) => {
    const section = element('section', `growth-chapter chapter-layout-${chapterIndex % 3}`);
    section.id = `chapter-${chapter.id}`;
    section.dataset.chapterId = chapter.id;
    const chapterHeader = element('header', 'chapter-heading');
    const chapterTitle = element('div');
    chapterTitle.append(element('h2', '', chapter.title), element('p', 'chapter-subtitle', chapter.subtitle));
    chapterHeader.append(chapterTitle, element('p', 'chapter-description', chapter.description));
    section.append(chapterHeader);
    const selected = chapter.photoIds.slice(0, 3);
    const spread = element('div', 'chapter-spread');
    selected.forEach(id => spread.append(photograph(byId.get(id)!)));
    section.append(spread);
    if (chapter.note) {
      const note = element('details', 'chapter-note');
      const summary = element('summary');
      summary.append(element('span', '', '这页还夹着一张小纸条'), element('span', 'note-action', '翻开看看 ↗'));
      note.append(summary, element('p', 'note-handwriting', chapter.note));
      section.append(note);
    }
    const rest = chapter.photoIds.slice(3);
    if (rest.length) {
      const album = element('details', 'chapter-more');
      const summary = element('summary');
      summary.append(element('span', '', `这一章，还有 ${rest.length} 张照片`), element('span', 'more-action', '展开相册 ＋'));
      album.append(summary);
      const grid = element('div', 'chapter-contact-sheet');
      rest.forEach(id => grid.append(photograph(byId.get(id)!)));
      album.append(grid);
      section.append(album);
    }
    book.append(section);
  });

  const closing = element('section', 'growth-closing');
  closing.id = 'growth-closing';
  const closingPortrait = photograph(byId.get(data.heroPhotoId)!, 'closing-portrait');
  const letter = element('div', 'closing-letter');
  letter.append(element('h2', '', data.closing.title));
  data.closing.paragraphs.forEach(paragraph => letter.append(element('p', '', paragraph)));
  const back = element('a', 'growth-button', '再翻回第一页 ↑');
  back.href = '#growth-cover';
  letter.append(back);
  closing.append(closingPortrait, letter);
  book.append(closing);

  const sections = Array.from(book.querySelectorAll<HTMLElement>('[data-chapter-id]'));
  const links = Array.from(navigation.querySelectorAll<HTMLAnchorElement>('.chapter-bookmark'));
  let scheduled = false;
  const updateProgress = () => {
    scheduled = false;
    if (!content) return;
    const total = document.documentElement.scrollHeight - window.innerHeight;
    progress.value = total > 0 ? Math.min(100, Math.max(0, window.scrollY / total * 100)) : 100;
    let current = '';
    for (const section of sections) if (section.getBoundingClientRect().top <= navigation.offsetHeight + 90) current = section.dataset.chapterId || '';
    for (const link of links) {
      if (link.dataset.chapter === current) link.setAttribute('aria-current', 'location');
      else link.removeAttribute('aria-current');
    }
  };
  const queueProgress = () => { if (!scheduled) { scheduled = true; requestAnimationFrame(updateProgress); } };
  window.addEventListener('scroll', queueProgress, { passive: true, signal });
  window.addEventListener('resize', queueProgress, { signal });
  book.addEventListener('toggle', queueProgress, { capture: true, signal });
  if ('IntersectionObserver' in window && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    observer = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (entry.isIntersecting) { entry.target.classList.add('is-arrived'); observer?.unobserve(entry.target); }
      });
    }, { threshold: 0.08 });
    book.querySelectorAll('.chapter-heading, .chapter-spread > figure, .chapter-note, .closing-letter').forEach(item => observer!.observe(item));
  }
  requestAnimationFrame(updateProgress);
  return heading;
}

function lockBook(focus = false) {
  generation++;
  pending?.abort();
  pending = null;
  interactions?.abort();
  interactions = null;
  observer?.disconnect();
  observer = null;
  closePhoto();
  book.replaceChildren();
  book.hidden = true;
  gate.hidden = false;
  lock.hidden = true;
  content = null;
  photos = [];
  urls.forEach(url => URL.revokeObjectURL(url));
  urls.clear();
  password.value = '';
  password.type = 'password';
  showPassword.textContent = '显示';
  showPassword.setAttribute('aria-label', '显示密码');
  showPassword.setAttribute('aria-pressed', 'false');
  unlock.disabled = false;
  message.textContent = '';
  main.removeAttribute('aria-busy');
  if (focus) { window.scrollTo({ top: 0, behavior: 'instant' }); password.focus({ preventScroll: true }); }
}
form.addEventListener('submit', async event => {
  event.preventDefault();
  if (unlock.disabled || !password.value) return;
  const mine = ++generation;
  pending?.abort();
  const request = new AbortController();
  pending = request;
  let secret = password.value;
  password.value = '';
  unlock.disabled = true;
  main.setAttribute('aria-busy', 'true');
  message.textContent = '正在翻开相册，请稍等…';
  try {
    const response = await fetch(main.dataset.vaultUrl!, { signal: request.signal, cache: 'no-store', credentials: 'same-origin' });
    if (!response.ok) throw new Error('Download failed.');
    const envelope = await response.json();
    if (mine !== generation) return;
    const data: unknown = await decryptLovePayload(envelope, secret);
    secret = '';
    if (mine !== generation) return;
    checkContent(data);
    const title = render(data);
    book.hidden = false;
    gate.hidden = true;
    lock.hidden = false;
    message.textContent = '';
    window.scrollTo({ top: 0, behavior: 'instant' });
    title.focus({ preventScroll: true });
  } catch {
    if (mine !== generation) return;
    // Never put a cryptographic/parser error or private content in the UI.
    lockBook();
    message.textContent = '暂时没能打开相册。请检查密码和网络后再试。';
    password.focus();
  } finally {
    secret = '';
    if (mine === generation) {
      unlock.disabled = false;
      main.removeAttribute('aria-busy');
      pending = null;
    }
  }
});
showPassword.addEventListener('click', () => {
  const visible = password.type === 'password';
  password.type = visible ? 'text' : 'password';
  showPassword.textContent = visible ? '隐藏' : '显示';
  showPassword.setAttribute('aria-label', visible ? '隐藏密码' : '显示密码');
  showPassword.setAttribute('aria-pressed', String(visible));
});
lock.addEventListener('click', () => lockBook(true));
required('growth-photo-close').addEventListener('click', closePhoto);
required('growth-photo-previous').addEventListener('click', () => showPhoto(activePhoto - 1));
required('growth-photo-next').addEventListener('click', () => showPhoto(activePhoto + 1));
zoom.addEventListener('click', () => {
  const expanded = zoom.getAttribute('aria-pressed') !== 'true';
  if (!expanded) { resetZoom(); return; }
  const photo = photos[activePhoto];
  if (!photo) return;
  photoViewport.classList.add('is-zoomed');
  large.style.width = `${Math.max(photo.width, photoViewport.clientWidth)}px`;
  zoom.textContent = '适应屏幕';
  zoom.setAttribute('aria-pressed', 'true');
});
dialog.addEventListener('cancel', event => { event.preventDefault(); closePhoto(); });
dialog.addEventListener('click', event => { if (event.target === dialog) closePhoto(); });
dialog.addEventListener('keydown', event => {
  if (event.key === 'ArrowLeft') { event.preventDefault(); showPhoto(activePhoto - 1); }
  if (event.key === 'ArrowRight') { event.preventDefault(); showPhoto(activePhoto + 1); }
});
window.addEventListener('pagehide', () => lockBook());
window.addEventListener('pageshow', event => { if (event.persisted) lockBook(); });

