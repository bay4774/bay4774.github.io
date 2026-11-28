import type { LoveEntry, DiaryValue, AnniversaryValue } from './love-editor';
import { formatLoveDate } from '../lib/love-dates.mjs';
import { atlasDate, atlasYears, groupAtlasCities, photosOnThisDay, yearbookData } from '../lib/love-atlas.mjs';
import '../styles/love-atlas.css';

export interface AtlasPhoto {
  title: string; caption: string; mime: string; width: number; height: number;
  category?: 'travel' | 'daily' | 'couple'; date?: string; location?: string; trip?: string; dateLabel?: string;
}
interface AtlasLetter { title: string; paragraphs: string[]; signature: string; date?: string; context?: string; }
export interface AtlasStory {
  boyName: string; girlName: string; meetDate: string; relationshipDate: string; intro?: string;
  chapters: {title: string; text: string}[]; letter: AtlasLetter; letters?: AtlasLetter[]; photos: AtlasPhoto[];
}
export interface AtlasOptions {
  data: AtlasStory; entries: LoveEntry[]; image: (index: number) => HTMLButtonElement;
  onAlbum: (city?: string) => void; onDiary: () => void;
  viewState?: {city?: string; year?: number};
}
function element<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag); node.className = className; node.textContent = text; return node;
}
function action(text: string, callback: () => void, className = 'text-button') {
  const node = element('button', className, text); node.type = 'button'; node.addEventListener('click', callback); return node;
}
function title(heading: string, copy: string) {
  const header = element('header', 'panel-heading'); header.append(element('h2', '', heading), element('p', '', copy)); return header;
}
function photoDate(photo: AtlasPhoto) {
  return photo.dateLabel || (atlasDate(photo.date) ? formatLoveDate(photo.date!) : '');
}
function caption(photo: AtlasPhoto) {
  const node = element('figcaption'); node.append(element('strong', '', photo.title));
  const meta = [photo.location, photoDate(photo)].filter(Boolean).join(' · ');
  if (meta) node.append(element('p', 'atlas-photo-meta', meta));
  if (photo.caption) node.append(element('p', 'atlas-photo-caption', photo.caption));
  return node;
}

export function createAtlasPanel(options: AtlasOptions): HTMLElement {
  const {data, image, onAlbum} = options;
  const panel = element('section', 'atlas-panel');
  panel.append(title('一起走过的城市', '把一起走过的地方，收进同一本相册。风景有了名字，回忆也有了归处。'));
  const groups = groupAtlasCities(data.photos) as {city: string; indexes: number[]; trips: string[]; dates: string[]}[];
  const layout = element('div', 'atlas-layout'), navigation = element('nav', 'atlas-city-list'), exhibit = element('section', 'atlas-exhibit');
  navigation.setAttribute('aria-label', '按城市翻阅旅行');
  exhibit.setAttribute('aria-label', '城市旅行照片');
  const choices: HTMLButtonElement[] = [];
  function choose(city: string) {
    const group = groups.find(item => item.city === city); if (!group) return;
    if (options.viewState) options.viewState.city = city;
    choices.forEach(node => node.setAttribute('aria-pressed', String(node.dataset.city === city)));
    exhibit.replaceChildren();
    const figure = element('figure', 'atlas-city-photo');
    figure.append(image(group.indexes[0]), caption(data.photos[group.indexes[0]]));
    const note = element('div', 'atlas-city-note');
    for (const trip of group.trips) note.append(element('p', '', trip));
    for (const date of group.dates.filter(date => !group.trips.some(trip => trip.includes(date)))) note.append(element('p', 'atlas-photo-meta', date));
    note.append(element('p', 'atlas-city-count', `${group.indexes.length} 张照片，留下我们来过的痕迹。`), action('在相册里看这座城 ↗', () => onAlbum(city)));
    const strip = element('div', 'atlas-filmstrip'); strip.setAttribute('aria-label', `${city}的全部旅行照片`);
    group.indexes.forEach(index => { const frame = element('figure'); frame.append(image(index), element('figcaption', '', data.photos[index].title)); strip.append(frame); });
    const tip = element('p', 'atlas-reading-note', '横向翻阅照片，点击任意一张放大。');
    exhibit.append(figure, note, tip, strip);
  }
  groups.forEach((group, index) => {
    const node = action('', () => choose(group.city), 'atlas-city-choice'); node.dataset.city = group.city;
    node.id = `atlas-city-${index}`;
    node.append(element('span', '', group.city), element('small', '', `${group.indexes.length} 张回忆`));
    navigation.append(node); choices.push(node);
  });
  const total = groups.reduce((count, group) => count + group.indexes.length, 0);
  const ledger = element('p', 'atlas-ledger', `${groups.length} 座城市 · ${total} 张旅行照片`);
  const intro = element('div', 'atlas-navigation'); intro.append(navigation, ledger);
  layout.append(intro, exhibit); panel.append(layout);
  if (groups.length) choose(groups.some(group => group.city === options.viewState?.city) ? options.viewState!.city! : groups[0].city);
  else panel.append(element('p', 'atlas-empty', '城市的这一页，等下一次旅行来写。'), action('翻开回忆相册 ↗', () => onAlbum()));
  return panel;
}

export function createRevisit(options: AtlasOptions): HTMLElement {
  const {data, image} = options;
  const section = element('section', 'atlas-revisit');
  const copy = element('div', 'atlas-revisit-copy'), view = element('figure', 'atlas-revisit-photo');
  const onThisDay = photosOnThisDay(data.photos) as number[];
  const candidates = onThisDay.length ? onThisDay : data.photos.map((_, index) => index);
  let selected = -1;
  copy.append(element('h3', '', onThisDay.length ? '那年今日' : '随手翻到的一页'), element('p', '', onThisDay.length ? '日历走到了同一天，照片替我们记得从前。' : '不按顺序，也不赶时间。让一张照片，带我们回去片刻。'));
  const status = element('p', 'atlas-revisit-status'); status.setAttribute('aria-live', 'polite');
  function change() {
    if (!candidates.length) return;
    const available = candidates.filter(index => index !== selected);
    selected = available.length ? available[Math.floor(Math.random() * available.length)] : candidates[0];
    view.replaceChildren(image(selected), caption(data.photos[selected]));
    status.textContent = data.photos[selected].title;
  }
  const next = action('再翻一页 ↗', change); next.disabled = candidates.length < 2;
  copy.append(next, status); section.append(view, copy); change();
  if (!candidates.length) section.hidden = true;
  return section;
}

export function createYearbookPanel(options: AtlasOptions): HTMLElement {
  const {data, entries, image, onAlbum, onDiary} = options;
  const panel = element('section', 'yearbook-panel');
  panel.append(title('把一年，装订成册', '从已有记录里，重新读一遍相遇、旅行和日常。每次回来，这一册都会随新记录一起更新。'));
  const controls = element('div', 'yearbook-controls'), label = element('label', 'yearbook-select-label', '翻阅年份'), select = element('select');
  controls.setAttribute('data-ui', 'yearbook-controls');
  select.id = 'yearbook-year';
  label.htmlFor = select.id;
  select.setAttribute('aria-label', '选择年度特刊年份');
  const years = atlasYears(data, entries) as number[];
  years.forEach(year => { const option = element('option', '', `${year} 年`); option.value = String(year); select.append(option); });
  const current = options.viewState?.year;
  const calendarYear = Number(atlasDate(new Date().toISOString())!.slice(0, 4));
  select.value = String(current && years.includes(current) ? current : years.includes(calendarYear) ? calendarYear : years[0]);
  label.append(select);
  const print = action('打印 / 保存为 PDF ↗', () => {
    void (async () => {
      print.disabled = true; select.disabled = true; print.textContent = '正在准备画册…'; print.setAttribute('aria-busy', 'true');
      try {
        await Promise.all([...book.querySelectorAll('img')].map(async photo => { photo.loading = 'eager'; await photo.decode().catch(() => {}); }));
        if (!panel.isConnected || panel.hidden) return;
        document.body.classList.add('printing-yearbook');
        window.print();
      } finally {
        document.body.classList.remove('printing-yearbook'); print.disabled = false; select.disabled = false; print.removeAttribute('aria-busy'); print.textContent = '打印 / 保存为 PDF ↗';
      }
    })();
  }, 'love-button');
  controls.append(label, print);
  const book = element('article', 'yearbook-volume');
  book.setAttribute('aria-label', '年度特刊');
  function render() {
    const year = Number(select.value); if (options.viewState) options.viewState.year = year;
    const annual = yearbookData(data, entries, year);
    book.replaceChildren();
    const cover = element('header', 'yearbook-cover'), names = element('p', 'yearbook-names', `${data.boyName} 与 ${data.girlName}`);
    cover.append(element('h3', 'yearbook-year', String(year)), element('p', 'yearbook-title', '我们的年度拾光'), names);
    const counts = element('dl', 'yearbook-counts');
    for (const [value, name] of [[annual.photos.length, '已标年份的照片'], [annual.cities.length, '照片里的旅行城市'], [annual.diaries.length, '已同步的日记']] as const) {
      const item = element('div'); item.append(element('dt', '', name), element('dd', '', String(value))); counts.append(item);
    }
    cover.append(counts); book.append(cover);
    if (annual.milestones.length || annual.anniversaries.length) {
      const dates = element('section', 'yearbook-dates'); dates.append(element('h3', '', '这一年的日期'));
      const list = element('ol');
      const datesData = [
        ...annual.milestones,
        ...(annual.anniversaries as (LoveEntry & {value: AnniversaryValue})[]).map(entry => ({date: entry.value.date, title: entry.value.title, text: entry.value.note})),
      ].sort((a, b) => (atlasDate(a.date) || '').localeCompare(atlasDate(b.date) || ''));
      datesData.forEach(event => {
        const row = element('li'), time = element('time', '', formatLoveDate(event.date)); time.dateTime = atlasDate(event.date)!;
        const words = element('div'); words.append(element('h4', '', event.title)); if (event.text) words.append(element('p', '', event.text));
        row.append(time, words); list.append(row);
      });
      dates.append(list); book.append(dates);
    }
    const photoSection = element('section', 'yearbook-photos'); photoSection.append(element('h3', '', '这一年的几帧'));
    if (annual.photos.length) {
      const gallery = element('div', 'yearbook-photo-set'), limit = Math.min(6, annual.photos.length);
      for (let position = 0; position < limit; position++) {
        const index = annual.photos[limit === 1 ? 0 : Math.round(position * (annual.photos.length - 1) / (limit - 1))];
        const figure = element('figure'); figure.append(image(index), caption(data.photos[index])); gallery.append(figure);
      }
      photoSection.append(gallery, element('p', 'atlas-reading-note', `从 ${annual.photos.length} 张已标年份的照片中选取 ${limit} 帧。完整回忆仍在相册里。`));
    } else photoSection.append(element('p', 'atlas-empty', '这一年还没有标明日期的照片。给以后的回忆，留一个位置。'));
    photoSection.append(action('翻阅完整相册 ↗', () => onAlbum())); book.append(photoSection);
    const diarySection = element('section', 'yearbook-diaries'); diarySection.append(element('h3', '', '日常写下的句子'));
    if (annual.diaries.length) {
      (annual.diaries as (LoveEntry & {value: DiaryValue})[]).forEach(entry => {
        const excerpt = element('article'), meta = element('p', 'yearbook-diary-meta', [formatLoveDate(entry.value.date), entry.value.author].filter(Boolean).join(' · '));
        const body = entry.value.body;
        excerpt.append(element('h4', '', entry.value.title), meta, element('p', '', body.length > 280 ? `${body.slice(0, 280)}…` : body));
        diarySection.append(excerpt);
      });
      diarySection.append(element('p', 'atlas-reading-note', '长篇日记在这里节选展示，全文保留在恋爱日记中。'));
    } else diarySection.append(element('p', 'atlas-empty', '当前还没有读取到这一年的日记，可以到恋爱日记中刷新共同记录。'));
    diarySection.append(action(annual.diaries.length ? '读完整的日记 ↗' : '打开恋爱日记 ↗', onDiary)); book.append(diarySection);
    if (annual.letters.length) {
      const letters = element('section', 'yearbook-letters'); letters.append(element('h3', '', '这一年，写给你'));
      (annual.letters as AtlasLetter[]).forEach(letter => {
        const sheet = element('article'); sheet.append(element('h4', '', letter.title), element('p', 'yearbook-diary-meta', formatLoveDate(letter.date!)));
        letter.paragraphs.forEach(paragraph => sheet.append(element('p', '', paragraph)));
        sheet.append(element('p', 'letter-signature', letter.signature)); letters.append(sheet);
      }); book.append(letters);
    }
    const colophon = element('footer', 'yearbook-colophon');
    colophon.append(element('h3', '', '把时间留白，也很好'), element('p', '', `另有 ${annual.undatedPhotos.length} 张照片尚未标明年份，仍完整保存在回忆相册中。它们没有被推定为 ${year} 年。`), element('p', 'atlas-reading-note', '特刊按已填写的日期与旅行日期整理；日记数量以当前已同步记录为准。'));
    book.append(colophon);
  }
  select.addEventListener('change', render); panel.append(controls, book);
  if (years.length) render(); else { print.disabled = true; book.append(element('p', 'atlas-empty', '有日期的第一段回忆，会成为特刊的开篇。')); }
  return panel;
}
