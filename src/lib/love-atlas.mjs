const shanghai = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
});

/** Only explicit calendar dates/instants are dates. File names and upload times are not. */
export function atlasDate(value) {
  if (typeof value !== 'string') return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [year, month, day] = value.split('-').map(Number);
    const date = new Date(0);
    date.setUTCFullYear(year, month - 1, day);
    return year > 0 && date.getUTCFullYear() === year && date.getUTCMonth() + 1 === month && date.getUTCDate() === day ? value : null;
  }
  if (!/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:?\d{2})$/i.test(value)) return null;
  if (!atlasDate(value.slice(0, 10))) return null;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  return shanghai.format(date);
}

/** A single explicit year on a trip label can group photos, but cannot date an individual day. */
export function photoYear(photo) {
  const date = atlasDate(photo.date);
  if (date) return Number(date.slice(0, 4));
  if (typeof photo.dateLabel !== 'string') return null;
  const label = photo.dateLabel.trim();
  if (!/^\d{4}(?:[./-]\d|年)/.test(label)) return null;
  const years = [...label.matchAll(/(?:^|[^\d])(\d{4})(?=[./-]\d|年)/g)].map(match => Number(match[1]));
  return years.length && years.every(year => year > 0 && year === years[0]) ? years[0] : null;
}

export function groupAtlasCities(photos) {
  const groups = new Map();
  photos.forEach((photo, index) => {
    const city = typeof photo.location === 'string' ? photo.location.trim() : '';
    if (photo.category !== 'travel' || !city) return;
    if (!groups.has(city)) groups.set(city, { city, indexes: [], trips: [], dates: [] });
    const group = groups.get(city);
    group.indexes.push(index);
    if (photo.trip && !group.trips.includes(photo.trip)) group.trips.push(photo.trip);
    if (photo.dateLabel && !group.dates.includes(photo.dateLabel)) group.dates.push(photo.dateLabel);
  });
  return [...groups.values()];
}

function storyLetters(data) {
  return data.letters?.length ? data.letters : [{ ...data.letter, context: '写给你的信' }];
}

export function atlasYears(data, entries) {
  const years = new Set();
  for (const value of [data.meetDate, data.relationshipDate, ...entries.map(entry => entry.value.date), ...storyLetters(data).map(letter => letter.date)]) {
    const date = atlasDate(value);
    if (date) years.add(Number(date.slice(0, 4)));
  }
  data.photos.forEach(photo => { const year = photoYear(photo); if (year) years.add(year); });
  return [...years].sort((a, b) => b - a);
}

export function yearbookData(data, entries, year) {
  const inYear = value => Number(atlasDate(value)?.slice(0, 4)) === year;
  const photos = [], undatedPhotos = [];
  data.photos.forEach((photo, index) => {
    const knownYear = photoYear(photo);
    if (knownYear === year) photos.push(index);
    else if (!knownYear) undatedPhotos.push(index);
  });
  const milestones = [
    {date: data.meetDate, title: '我们相识了', text: data.intro ?? ''},
    {date: data.relationshipDate, title: '正式在一起', text: '从相识到相恋，故事有了新的篇章。'},
  ].filter(item => inYear(item.date));
  const diaries = entries.filter(entry => entry.type === 'diary' && inYear(entry.value.date)).sort((a, b) => a.value.date.localeCompare(b.value.date));
  const anniversaries = entries.filter(entry => entry.type === 'anniversary' && inYear(entry.value.date)).sort((a, b) => a.value.date.localeCompare(b.value.date));
  const letters = storyLetters(data).filter(letter => inYear(letter.date));
  const cities = [...new Set(photos.map(index => data.photos[index]).filter(photo => photo.category === 'travel' && photo.location).map(photo => photo.location))];
  return {year, photos, undatedPhotos, milestones, diaries, anniversaries, letters, cities};
}

export function photosOnThisDay(photos, now = new Date()) {
  const today = atlasDate(now.toISOString());
  return photos.flatMap((photo, index) => {
    const date = atlasDate(photo.date);
    return date && date.slice(0, 4) < today.slice(0, 4) && date.slice(5) === today.slice(5) ? [index] : [];
  });
}
