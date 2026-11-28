type Theme = 'auto' | 'day' | 'night';
const preferenceKey = 'lifetime-atlas-reading';

/** Only visual preferences are persisted. No album content or credentials. */
export function createReadingTools() {
  let theme: Theme = 'day', large = false;
  try {
    const saved = JSON.parse(localStorage.getItem(preferenceKey) || '{}');
    if (['auto', 'day', 'night'].includes(saved.theme)) theme = saved.theme;
    large = saved.large === true;
  } catch { /* Reading works even when storage is unavailable. */ }

  const root = document.createElement('div'); root.className = 'reading-tools';
  root.setAttribute('role', 'group'); root.setAttribute('aria-label', '阅读设置');
  const label = document.createElement('label'); label.htmlFor = 'reading-theme'; label.textContent = '阅读光线';
  const select = document.createElement('select'); select.id = 'reading-theme';
  for (const [value, text] of [['day', '晨光'], ['night', '暮色'], ['auto', '随日夜']]) {
    const option = document.createElement('option'); option.value = value; option.textContent = text; select.append(option);
  }
  select.value = theme;
  const size = document.createElement('button'); size.type = 'button'; size.textContent = '大字阅读';
  const apply = () => {
    const hour = Number(new Intl.DateTimeFormat('en', {timeZone:'Asia/Shanghai', hour:'numeric', hourCycle:'h23'}).format(new Date()));
    document.documentElement.dataset.loveTheme = theme === 'auto' ? (hour >= 18 || hour < 7 ? 'night' : 'day') : theme;
    document.documentElement.dataset.loveLarge = String(large);
    size.setAttribute('aria-pressed', String(large));
  };
  const save = () => { apply(); try { localStorage.setItem(preferenceKey, JSON.stringify({theme, large})); } catch { /* Optional preference. */ } };
  select.addEventListener('change', () => { theme = select.value as Theme; save(); });
  size.addEventListener('click', () => { large = !large; save(); });
  root.append(label, select, size); apply();
  const timer = setInterval(apply, 60_000);
  return {element: root, dispose() { clearInterval(timer); }};
}
