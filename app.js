
const state = {
  events: [],
  keyword: '',
  period: '15'
};

const $ = id => document.getElementById(id);

// 北京时间
function todayBJ() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(new Date());

  const get = type =>
    parts.find(p => p.type === type).value;

  return `${get('year')}-${get('month')}-${get('day')}`;
}

// 智能统一日期格式
function normalizeDate(value) {
  const text = String(value || '').trim();

  const match = text.match(
    /^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})(?:日)?(?:$|[T\s])/
  );

  if (!match) return '';

  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  const date = new Date(Date.UTC(y, m - 1, d));

  if (
    date.getUTCFullYear() !== y ||
    date.getUTCMonth() !== m - 1 ||
    date.getUTCDate() !== d
  ) return '';

  return date.toISOString().slice(0, 10);
}

// 日期加减，自动处理跨月跨年
function addDays(iso, days) {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

// 计算两个日期之间的天数
function dayDiff(a, b) {
  return Math.round(
    (Date.parse(a) - Date.parse(b)) / 86400000
  );
}

// 计算本周周一
function monday(iso) {
  const date = new Date(`${iso}T00:00:00Z`);
  return addDays(iso, -((date.getUTCDay() + 6) % 7));
}

// 安全处理文字
function safeText(value) {
  return String(value ?? '').replace(
    /[&<>"']/g,
    c => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    })[c]
  );
}

// 安全处理链接
function safeUrl(value) {
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol)
      ? url.href : '';
  } catch {
    return '';
  }
}

// 日期展示
function dateText(iso) {
  if (!iso) return '日期待确认';

  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'UTC',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    weekday: 'short'
  }).format(new Date(`${iso}T00:00:00Z`));
}

// 智能判断活动状态
function eventStatus(iso) {
  if (!iso) {
    return { text: '日期待确认', color: '#a16207' };
  }

  const days = dayDiff(iso, todayBJ());

  if (days < 0) {
    return { text: '已结束', color: '#899398' };
  }

  if (days === 0) {
    return { text: '今日举办', color: '#16803c' };
  }

  if (days === 1) {
    return { text: '明日举办', color: '#287873' };
  }

  return {
    text: `即将举办 · 距今${days}天`,
    color: '#287873'
  };
}

// 智能日期快捷按钮
const periods = [
  ['today', '今天'],
  ['week', '本周'],
  ['next', '下周'],
  ['15', '未来15天'],
  ['30', '未来30天'],
  ['all', '全部活动'],
  ['past', '历史活动']
];

function createDateButtons() {
  const bar = document.createElement('div');

  bar.id = 'smartDateBar';

  bar.style.cssText =
    'display:flex;flex-wrap:wrap;gap:10px;' +
    'align-items:center;margin:22px 0 16px;';

  periods.forEach(([key, label]) => {
    const button = document.createElement('button');

    button.type = 'button';
    button.textContent = label;
    button.dataset.period = key;

    button.style.cssText =
      'padding:10px 16px;border:1px solid #cbd5d5;' +
      'border-radius:8px;font-size:14px;cursor:pointer;';

    button.addEventListener('click', () => {
      applyPeriod(key);
    });

    bar.appendChild(button);
  });

  document.querySelector('.toolbar').before(bar);
  updateDateButtons();
}

function updateDateButtons() {
  document.querySelectorAll(
    '#smartDateBar button'
  ).forEach(button => {
    const active =
      button.dataset.period === state.period;

    button.style.background =
      active ? '#307873' : '#ffffff';

    button.style.color =
      active ? '#ffffff' : '#53636a';

    button.setAttribute('aria-pressed', String(active));
  });
}

// 应用智能日期范围
function applyPeriod(period, shouldRender = true) {
  state.period = period;

  const today = todayBJ();
  const weekStart = monday(today);

  let from = '';
  let to = '';

  switch (period) {
    case 'today':
      from = today;
      to = today;
      break;

    case 'week':
      from = weekStart;
      to = addDays(weekStart, 6);
      break;

    case 'next':
      from = addDays(weekStart, 7);
      to = addDays(weekStart, 13);
      break;

    case '15':
      from = today;
      to = addDays(today, 14);
      break;

    case '30':
      from = today;
      to = addDays(today, 29);
      break;

    case 'past':
      to = addDays(today, -1);
      break;

    case 'all':
      break;
  }

  $('dateFrom').value = from;
  $('dateTo').value = to;

  updateDateButtons();

  if (shouldRender) render();
}

// 清理异常数据
function cleanEvents(records) {
  if (!Array.isArray(records)) return [];

  return records
    .filter(e => e && typeof e === 'object')
    .map(e => ({
      ...e,
      date: normalizeDate(e.date),
      title: String(e.title || '').trim(),
      direction: String(e.direction || '其他'),
      institution: String(e.institution || '机构待确认'),
      region: String(e.region || '地区待确认'),
      location: String(e.location || '地点待确认'),
      source: String(e.source || '来源待确认'),
      url: safeUrl(e.url)
    }))
    .filter(e => e.title);
}

// 读取人工补充记录
function readManual() {
  try {
    const data = JSON.parse(
      localStorage.getItem('manualEvents') || '[]'
    );

    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}


// 读取后台或备用数据
async function fetchEvents(url) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);

  try {
    const response = await fetch(url, {
      cache: 'no-store',
      signal: controller.signal
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const data = await response.json();
    const records = Array.isArray(data) ? data : data?.events;

    if (!Array.isArray(records)) {
      throw new Error('数据格式异常');
    }

    const cleaned = cleanEvents(records);

    if (records.length && !cleaned.length) {
      throw new Error('没有有效记录');
    }

    return {
      records: cleaned,
      meta: Array.isArray(data) ? null : data.meta || null
    };
  } finally {
    clearTimeout(timeout);
  }
}

// 格式化真实后台时间（北京时间）
function formatBJTime(value) {
  if (!value) return '暂无记录';

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '暂无记录';

  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23'
  }).format(date);
}

// 避免重复请求，并保留上次成功读取的数据
let eventSnapshot = null;
let eventsInFlight = null;

async function loadEvents() {
  if (eventsInFlight) return eventsInFlight;

  eventsInFlight = loadEventsOnce();

  try {
    await eventsInFlight;
  } finally {
    eventsInFlight = null;
  }
}

// 加载并更新活动
async function loadEventsOnce() {
  let snapshot;
  let warning = '';

  try {
    const fresh = await fetchEvents(
      '/.netlify/functions/events?meta=1'
    );

    if (fresh.meta?.dataSource === 'backup' &&
        eventSnapshot && !eventSnapshot.backup) {
      snapshot = eventSnapshot;
      warning = '后台暂不可用，保留上次数据';
    } else {
      snapshot = {
        ...fresh,
        backup: fresh.meta?.dataSource === 'backup'
      };
    }
  } catch (error) {
    console.warn('后台读取失败', error);

    if (eventSnapshot) {
      snapshot = eventSnapshot;
      warning = '读取失败，保留上次数据';
    } else {
      const backup = await fetchEvents('data/events.json');
      snapshot = { ...backup, backup: true };
    }
  }

  eventSnapshot = snapshot;

  const unique = new Map();

  [
    ...snapshot.records,
    ...cleanEvents(readManual())
  ].forEach(e => {
    const key = `${e.date}|${e.title}|${e.institution}`;
    unique.set(key, e);
  });

  state.events = [...unique.values()];
  populateFilters();

  const runInfo = snapshot.backup
    ? '当前展示备用数据'
    : `后台最近运行：${formatBJTime(snapshot.meta?.lastRunAt)}`;

  $('lastUpdated').textContent =
    [warning, runInfo,
      `本页检查：${formatBJTime(new Date())}（北京时间）`
    ].filter(Boolean).join(' · ');

  if (state.period !== 'custom') {
    applyPeriod(state.period, false);
  }

  render();
}



// 拆分项目方向及机构
function splitValues(value) {
  return String(value || '')
    .split(/[\/、，,；;|]+/)
    .map(v => v.trim())
    .filter(Boolean);
}

// 生成筛选选项
function populateFilters() {
  const fill = (id, values, label) => {
    const select = $(id);
    const previous = select.value;

    select.replaceChildren(new Option(label, ''));

    [...new Set(values)]
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b, 'zh-CN'))
      .forEach(v => {
        select.add(new Option(v, v));
      });

    if ([...select.options].some(
      o => o.value === previous
    )) {
      select.value = previous;
    }
  };

  fill(
    'direction',
    state.events.flatMap(e => splitValues(e.direction)),
    '全部方向'
  );

  fill(
    'institution',
    state.events.flatMap(e => splitValues(e.institution)),
    '全部机构'
  );
}

// 渲染活动列表
function render() {
  const from = $('dateFrom').value;
  const to = $('dateTo').value;
  const direction = $('direction').value;
  const institution = $('institution').value;
  const region = $('region').value;
  const keyword = state.keyword;

  const list = state.events.filter(e => {
    const searchable = [
      e.title,
      e.direction,
      e.institution,
      e.source,
      e.location
    ].join(' ').toLowerCase();

    const dateMatches = e.date
      ? (!from || e.date >= from) &&
        (!to || e.date <= to)
      : !from && !to;

    return (
      dateMatches &&
      (!direction ||
        splitValues(e.direction).includes(direction)) &&
      (!institution ||
        splitValues(e.institution).includes(institution)) &&
      (!region || e.region === region) &&
      (!keyword || searchable.includes(keyword))
    );
  });

  // 未来活动优先，历史活动倒序
  const today = todayBJ();

  list.sort((a, b) => {
    const rank = e =>
      !e.date ? 2 : e.date >= today ? 0 : 1;

    const diff = rank(a) - rank(b);

    if (diff) return diff;

    return rank(a) === 1
      ? b.date.localeCompare(a.date)
      : a.date.localeCompare(b.date);
  });

  $('resultCount').textContent = list.length;

  $('sourceCount').textContent =
    new Set(list.map(e => e.source)).size;

  $('cards').innerHTML = list.length
    ? list.map(e => {
        const status = eventStatus(e.date);

        return `
          <article class="card">
            <div class="card-top">
              <span class="date">
                ${dateText(e.date)}
              </span>
              <span class="badge ${e.manual ? 'manual' : ''}">
                ${e.manual ? '人工补充' : '公开页面'}
              </span>
            </div>

            <div style="color:${status.color};
                        font-size:13px;margin:8px 0;">
              ${status.text}
            </div>

            <h3>${safeText(e.title)}</h3>

            <div class="meta">
              <b>${safeText(e.direction)}</b><br/>
              ${safeText(e.institution)}<br/>
              ${safeText(e.location)}
            </div>

            <div class="card-foot">
              <span>${safeText(e.source)}</span>
              ${e.url
                ? `<a href="${safeText(e.url)}"
                     target="_blank"
                     rel="noopener noreferrer">
                     查看原文 ↗
                   </a>`
                : '<span>暂无链接</span>'}
            </div>
          </article>
        `;
      }).join('')
    : `<div class="empty">
         当前时间范围内暂无符合条件的活动。<br/>
         可以点击“全部活动”查看已有记录。
       </div>`;
}

// 自定义日期
['dateFrom', 'dateTo'].forEach(id => {
  $(id).addEventListener('input', () => {
    state.period = 'custom';
    updateDateButtons();
    render();
  });
});

// 其他筛选条件
['direction', 'institution', 'region'].forEach(id => {
  $(id).addEventListener('input', render);
});

// 点击放大镜执行搜索
function executeSearch(event) {
  event.preventDefault();

  state.keyword =
    $('keyword').value.trim().toLowerCase();

  render();
}

$('searchButton').addEventListener(
  'click',
  executeSearch
);

$('keyword').addEventListener('keydown', event => {
  if (event.key === 'Enter') {
    executeSearch(event);
  }
});

// 重置为未来15天
$('reset').addEventListener('click', event => {
  event.preventDefault();

  state.keyword = '';
  $('keyword').value = '';
  $('direction').value = '';
  $('institution').value = '';
  $('region').value = '北京';

  applyPeriod('15');
});

// 人工补充
$('manualForm').addEventListener(
  'submit',
  async event => {
    event.preventDefault();

    const form = event.target;

    const data = Object.fromEntries(
      new FormData(form)
    );

    data.manual = true;
    data.region = data.region || '北京';
    data.date = normalizeDate(data.date);

    if (!data.date || !String(data.title || '').trim()) {
      alert('请填写有效的活动名称和日期。');
      return;
    }

    try {
      const manual = readManual();
      manual.push(data);

      localStorage.setItem(
        'manualEvents',
        JSON.stringify(manual)
      );

      form.reset();
      await loadEvents();

      alert('已保存至当前浏览器，可在全部活动中查看。');
    } catch (error) {
      console.error(error);
      alert('保存或刷新失败，请检查后重试。');
    }
  }
);

// 初始化
createDateButtons();

$('region').value = '北京';

applyPeriod('15', false);

loadEvents().catch(error => {
  console.error('活动加载失败：', error);

  $('resultCount').textContent = '0';
  $('sourceCount').textContent = '0';

  $('lastUpdated').textContent = '数据读取失败';

  $('cards').innerHTML =
    '<div class="empty">数据暂时无法读取，请稍后刷新。</div>';
});

// 网页长时间打开时，跨日自动更新日期范围
let currentDay = todayBJ();

setInterval(() => {
  const nextDay = todayBJ();

  if (nextDay !== currentDay) {
    currentDay = nextDay;

    if (state.period !== 'custom') {
      applyPeriod(state.period);
    } else {
      render();
    }
  }
}, 60000);

// 网页每5分钟自动读取最新活动数据
let autoRefreshing = false;

async function refreshEventsAutomatically() {
  if (document.hidden || autoRefreshing) return;

  autoRefreshing = true;

  try {
    await loadEvents();
  } catch (error) {
    console.warn('自动刷新失败，下次继续尝试', error);
  } finally {
    autoRefreshing = false;
  }
}

setInterval(refreshEventsAutomatically, 300000);

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    refreshEventsAutomatically();
  }
});

