import { formatLoveDate, getLoveStats } from '../lib/love-dates.mjs';
import { groupAtlasCities } from '../lib/love-atlas.mjs';
import type { LoveEntry } from './love-editor';

type PanelId = 'today' | 'story' | 'album' | 'atlas' | 'diary' | 'dates' | 'letters' | 'yearbook';
interface HomePhoto {
  title: string; caption: string; category?: 'travel' | 'daily' | 'couple';
  location?: string; trip?: string; date?: string; dateLabel?: string;
}
interface HomeLetter { title: string; paragraphs: string[]; signature: string; context?: string; date?: string; }
interface HomeStory {
  boyName: string; girlName: string; meetDate: string; relationshipDate: string; intro: string;
  photos: HomePhoto[]; heroPhotoIndex?: number; storyPhotoIndexes?: number[];
  chapters: { title: string; text: string }[]; letter: HomeLetter; letters?: HomeLetter[];
  loveNotes?: { title: string; text: string }[];
}
export interface LoveHomeOptions {
  data: HomeStory;
  entries: LoveEntry[];
  image: (index: number, lazy?: boolean) => HTMLButtonElement;
  onPanel: (id: PanelId) => void;
  onLetter: (index: number) => void;
  onRecord: (kind: 'photo' | 'diary' | 'anniversary') => void;
  onCity: (city: string) => void;
  growthUrl: string;
  canRecord: boolean;
  registerDateRefresh: (update: () => void) => void;
  anniversaries: () => { title: string; date: string; daysUntil: number; detail?: string }[];
  syncState: 'loading' | 'ready' | 'error' | 'disabled';
  viewState?: { letter?: number };
  revisit?: HTMLElement;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}
function action(text: string, run: () => void, className = 'text-button') {
  const node = el('button', className, text);
  node.type = 'button'; node.addEventListener('click', run); return node;
}
function excerpt(text: string, length: number) {
  const chars = Array.from(text.trim());
  return chars.length > length ? `${chars.slice(0, length).join('')}…` : text.trim();
}
function time(date: string, className = '') {
  const node = el('time', className, formatLoveDate(date)); node.dateTime = date; return node;
}

/** A readable front page made only from the album's unlocked, existing records. */
export function createLoveHome(options: LoveHomeOptions): HTMLElement {
  const { data } = options;
  const panel = el('section', 'home-journal');
  const actionCounts = new Map<PanelId, number>();
  const go = (text: string, id: PanelId, className = 'text-button') => {
    const node = action(text, () => options.onPanel(id), className);
    const count = actionCounts.get(id) ?? 0; actionCounts.set(id, count + 1);
    node.id = `home-go-${id}-${count}`; node.dataset.homePanel = id; return node;
  };
  const record = (text: string, kind: 'photo' | 'diary' | 'anniversary') => {
    const node = action(text, () => options.onRecord(kind), 'love-button'); node.id = `home-record-${kind}`; node.dataset.homeRecord = kind; return node;
  };
  const sectionHead = (title: string, copy: string, link?: HTMLButtonElement) => {
    const head = el('header', 'home-section-head'), words = el('div');
    words.append(el('h2', '', title), el('p', '', copy)); head.append(words); if (link) head.append(link); return head;
  };
  const validPhoto = (index: number | undefined) => Number.isInteger(index) && index! >= 0 && index! < data.photos.length;
  const photoFigure = (index: number, className: string, caption = '', lazy = true) => {
    const figure = el('figure', className); figure.append(options.image(index, lazy));
    if (caption) figure.append(el('figcaption', '', caption)); return figure;
  };

  const cover = el('section', 'home-cover'), coverCopy = el('div', 'home-cover-copy');
  const title = el('h2', 'home-title');
  title.append(document.createTextNode('往后的每一天，'), el('br'), document.createTextNode('都想和你一起。'));
  const official = el('p', 'home-official'); official.append(el('strong', '', '正式在一起'), time(data.relationshipDate));
  const togetherDay = el('strong'); togetherDay.id = 'home-together-day';
  const dayCount = el('div', 'home-daycount'); dayCount.append(el('span', '', '在一起的第'), togetherDay, el('span', '', '天'));
  const coverActions = el('div', 'home-cover-actions');
  coverActions.append(go('翻开我们的相册 ↗', 'album', 'love-button primary'), go('读写给你的信', 'letters'));
  coverCopy.append(title, el('p', 'home-names', `${data.boyName} 与 ${data.girlName}`), official, dayCount,
    el('p', 'home-cover-message', '从喜欢你，到和你在一起。往后的故事，想每天都和你一起写。'), coverActions);
  const coupleIndex = data.photos.findIndex(photo => photo.category === 'couple');
  const coverIndex = coupleIndex >= 0 ? coupleIndex : validPhoto(data.heroPhotoIndex) ? data.heroPhotoIndex! : 0;
  cover.append(coverCopy, photoFigure(coverIndex, 'home-cover-photo', data.photos[coverIndex].title, false));
  panel.append(cover);

  const vitals = el('section', 'home-vitals'), facts = el('dl', 'home-facts');
  const metDays = el('dd'), waitingDays = el('dd');
  for (const [label, value] of [['我们相识于', time(data.meetDate)], ['已经认识', metDays], ['从相识到相恋', waitingDays]] as const) {
    const row = el('div'); row.append(el('dt', '', label));
    if (value.tagName === 'DD') row.append(value); else { const dd = el('dd'); dd.append(value); row.append(dd); }
    facts.append(row);
  }
  const next = el('article', 'home-next'), nextTitle = el('h3'), nextCount = el('p', 'home-next-count');
  const nextNumber = el('strong'), nextUnit = el('span'); nextCount.append(nextNumber, nextUnit);
  const nextDate = el('p', 'home-next-date'), nextDetail = el('p', 'home-next-detail');
  next.append(el('p', 'home-next-intro', '下一次，一起庆祝'), nextTitle, nextCount, nextDate, nextDetail, go('查看所有纪念日 ↗', 'dates'));
  const refreshDates = () => {
    const stats = getLoveStats(data.meetDate, data.relationshipDate);
    togetherDay.textContent = String(stats.togetherDayNumber); metDays.textContent = `${stats.metDays} 天`; waitingDays.textContent = `${stats.waitingDays} 天`;
    const upcoming = options.anniversaries()[0];
    if (upcoming) {
      nextTitle.textContent = upcoming.title; nextNumber.textContent = String(upcoming.daysUntil);
      nextUnit.textContent = upcoming.daysUntil === 0 ? '就是今天' : '天后';
      nextDate.replaceChildren(time(upcoming.date)); nextDetail.textContent = upcoming.detail ?? '';
    }
    next.hidden = !upcoming;
  };
  options.registerDateRefresh(refreshDates); refreshDates(); vitals.append(facts, next); panel.append(vitals);

  const story = el('section', 'home-story'), chapters = el('div', 'home-chapters');
  story.append(sectionHead('一路走来，越来越喜欢你', '相识、靠近、一起出发，再到正式在一起。原来每一页，都在把我们带向彼此。', go('读完整的故事 ↗', 'story')));
  data.chapters.forEach((chapter, index) => {
    const item = el('article', 'home-chapter'), copy = el('div', 'home-chapter-copy');
    const photoIndex = data.storyPhotoIndexes?.[index];
    if (validPhoto(photoIndex)) item.append(photoFigure(photoIndex!, 'home-chapter-photo'));
    copy.append(el('h3', '', chapter.title), el('p', '', excerpt(chapter.text, 95))); item.append(copy); chapters.append(item);
  });
  story.append(chapters); panel.append(story);

  const cities = groupAtlasCities(data.photos) as { city: string; indexes: number[]; trips: string[]; dates: string[] }[];
  if (cities.length) {
    const travels = el('section', 'home-travels'), cityList = el('div', 'home-cities');
    travels.append(sectionHead('世界很大，身边是你', `一起留下回忆的 ${cities.length} 座城市。再翻一次照片，也再想起一次身边有你的感觉。`, go('打开我们的足迹 ↗', 'atlas')));
    cities.forEach((group, cityIndex) => {
      const item = el('article', 'home-city'), copy = el('div', 'home-city-copy');
      const index = group.indexes.includes(data.heroPhotoIndex ?? -1) ? data.heroPhotoIndex! : group.indexes[Math.floor(group.indexes.length / 2)];
      const open = action(`重温${group.city} ↗`, () => options.onCity(group.city)); open.id = `home-city-${cityIndex}`; open.dataset.homeCity = group.city;
      copy.append(el('h3', '', group.city), el('p', 'home-city-trip', group.trips.join(' / ')), el('p', 'home-city-count', `${group.indexes.length} 张照片`), open);
      item.append(photoFigure(index, 'home-city-photo'), copy); cityList.append(item);
    });
    travels.append(cityList); panel.append(travels);
  }

  const daily = el('section', 'home-daily'); daily.dataset.syncState = options.syncState;
  const diary = el('div', 'home-diary'), diaryList = el('div', 'home-diary-list');
  diary.append(sectionHead('把今天，写给以后的我们', '不用等到特别的日子，普通的一天也值得被记住。', go('翻开恋爱日记 ↗', 'diary')));
  const diaries = options.entries.filter((entry): entry is Extract<LoveEntry, {type: 'diary'}> => entry.type === 'diary')
    .sort((a, b) => b.value.date.localeCompare(a.value.date) || b.createdAt.localeCompare(a.createdAt));
  for (const entry of diaries.slice(0, 2)) {
    const item = el('article', 'home-diary-entry'), meta = el('p', 'home-diary-meta');
    meta.append(time(entry.value.date), el('span', '', entry.value.author.trim() || '未署名'));
    item.append(meta, el('h3', '', entry.value.title), el('p', 'home-diary-body', excerpt(entry.value.body, 180))); diaryList.append(item);
  }
  const syncCopy = options.syncState === 'loading' ? '正在翻开共同记录，日记会在读取后出现在这里。' : options.syncState === 'error'
    ? diaries.length ? '暂时未能刷新共同记录。这里保留的是本次已读取的日记，可以到日记页重试。' : '暂时没能读取共同记录。连接恢复后，已保存的日记会显示在这里。'
    : options.syncState === 'disabled' ? '共同记录暂未连接，可以先翻看已有的故事与照片。' : diaries.length ? '' : '这一页，还等着我们写下第一篇日记。';
  if (syncCopy) diaryList.append(el('p', 'home-empty', syncCopy));
  diary.append(diaryList);
  const capture = el('aside', 'home-capture'), recordActions = el('div', 'home-record-actions');
  capture.append(el('h3', '', '今天，也想留下来'), el('p', '', '一张合照、一句想念，或一个想一起庆祝的日子。把这些小事，慢慢存成我们的生活。'));
  if (options.canRecord) recordActions.append(record('上传照片', 'photo'), record('写恋爱日记', 'diary'), record('添加纪念日', 'anniversary'));
  else recordActions.append(go('翻看已有回忆 ↗', 'album'));
  capture.append(recordActions); daily.append(diary, capture); panel.append(daily);

  const letters = data.letters?.length ? data.letters : [{ ...data.letter, context: '写给你的信' }];
  const lettersSection = el('section', 'home-letters'), letterLayout = el('div', 'home-letter-layout');
  const letterOptions = el('div', 'home-letter-options'), letterSheet = el('article', 'home-letter-sheet');
  letterOptions.setAttribute('role', 'tablist'); letterOptions.setAttribute('aria-label', '重读写给你的信');
  letterOptions.setAttribute('aria-orientation', 'vertical'); letterSheet.id = 'home-letter-sheet'; letterSheet.setAttribute('role', 'tabpanel');
  const letterButtons: HTMLButtonElement[] = [];
  function chooseLetter(index: number, focus = false) {
    const letter = letters[index];
    if (options.viewState) options.viewState.letter = index;
    letterButtons.forEach((node, i) => { node.setAttribute('aria-selected', String(i === index)); node.tabIndex = i === index ? 0 : -1; });
    letterSheet.setAttribute('aria-labelledby', `home-letter-tab-${index}`);
    const context = el('p', 'home-letter-context', letter.context ?? '写给你的信');
    if (letter.date) context.append(document.createTextNode(' · '), time(letter.date));
    const quote = el('blockquote');
    // Keep the words exactly as written. The full letters remain in their own room.
    letter.paragraphs.filter(paragraph => paragraph.trim().length > 10).slice(0, 2).forEach(paragraph => quote.append(el('p', '', paragraph)));
    const readFull = action('把整封信读完 ↗', () => options.onLetter(index));
    readFull.id = 'home-read-letter'; readFull.dataset.homePanel = 'letters';
    letterSheet.replaceChildren(el('h3', '', letter.title), context, quote, el('p', 'home-letter-signature', letter.signature), readFull);
    if (focus) letterButtons[index].focus();
  }
  letters.forEach((letter, index) => {
    const node = action('', () => chooseLetter(index), 'home-letter-choice');
    node.id = `home-letter-tab-${index}`; node.setAttribute('role', 'tab'); node.setAttribute('aria-controls', 'home-letter-sheet');
    node.append(el('span', '', letter.context ?? `第 ${index + 1} 封信`), el('strong', '', letter.title));
    node.addEventListener('keydown', event => {
      let next = index;
      if (event.key === 'ArrowDown' || event.key === 'ArrowRight') next = (index + 1) % letters.length;
      else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') next = (index - 1 + letters.length) % letters.length;
      else if (event.key === 'Home') next = 0;
      else if (event.key === 'End') next = letters.length - 1;
      else return;
      event.preventDefault(); chooseLetter(next, true);
    });
    letterButtons.push(node); letterOptions.append(node);
  });
  const selectedLetter = options.viewState?.letter;
  chooseLetter(Number.isInteger(selectedLetter) && selectedLetter! >= 0 && selectedLetter! < letters.length ? selectedLetter! : letters.length - 1);
  lettersSection.append(sectionHead('有些话，想一直说给你听', '把在一起之前的心意，和在一起之后的认真，放在同一页慢慢读。'));
  letterLayout.append(letterOptions, letterSheet); lettersSection.append(letterLayout); panel.append(lettersSection);

  if (data.loveNotes?.length) {
    const promises = el('section', 'home-promises'), list = el('ol', 'home-promise-list');
    promises.append(el('h2', '', '把喜欢，慢慢做成日常'));
    data.loveNotes.forEach(note => { const item = el('li'); item.append(el('h3', '', note.title), el('p', '', note.text)); list.append(item); });
    promises.append(list); panel.append(promises);
  }
  if (options.revisit) panel.append(options.revisit);
  const library = el('section', 'home-library'), growth = el('article'), yearbook = el('article');
  const growthLink = el('a', 'text-button', '翻开她的成长相册 ↗'); growthLink.href = options.growthUrl;
  growth.append(el('h3', '', '想认识每一个时期的你'), el('p', '', '从小小的你，到此刻的你。那些还没有相遇的日子，也想温柔地读一遍。'), growthLink);
  yearbook.append(el('h3', '', '把这一年，装订成册'), el('p', '', '有日期的照片、日记和重要时刻，可以按年重读，也可以打印成我们的年度特刊。'), go('打开年度特刊 ↗', 'yearbook'));
  library.append(growth, yearbook); panel.append(library);
  return panel;
}
