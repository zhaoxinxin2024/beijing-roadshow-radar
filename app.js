const state = { events: [] };
const $ = (id) => document.getElementById(id);
const dateText = (iso) => new Intl.DateTimeFormat('zh-CN', {month:'long', day:'numeric', weekday:'short'}).format(new Date(`${iso}T00:00:00`));

async function loadEvents() {
  let response = await fetch('/.netlify/functions/events');
  if (!response.ok) response = await fetch('data/events.json');
  state.events = await response.json();
  const manual = JSON.parse(localStorage.getItem('manualEvents') || '[]');
  state.events = [...state.events, ...manual];
  const dates = state.events.map(e => e.date).sort();
  $('dateFrom').value = dates[0] || '';
  $('dateTo').value = dates[dates.length - 1] || '';
  populateFilters();
  $('lastUpdated').textContent = `数据更新于 ${new Date().toLocaleDateString('zh-CN')}`;
  render();
}
function populateFilters() {
  const fill = (id, values, label) => { $(id).innerHTML = `<option value="">${label}</option>` + [...new Set(values)].sort().map(v => `<option>${v}</option>`).join(''); };
  fill('direction', state.events.map(e => e.direction), '全部方向');
  fill('institution', state.events.map(e => e.institution), '全部机构');
  $('region').value = '北京';
}
function render() {
  const from = $('dateFrom').value, to = $('dateTo').value, direction = $('direction').value, institution = $('institution').value, region = $('region').value, keyword = $('keyword').value.trim().toLowerCase();
  const list = state.events.filter(e => (!from || e.date >= from) && (!to || e.date <= to) && (!direction || e.direction === direction) && (!institution || e.institution === institution) && (!region || e.region === region) && (!keyword || [e.title,e.direction,e.institution,e.source,e.location].join(' ').toLowerCase().includes(keyword))).sort((a,b) => a.date.localeCompare(b.date));
  $('resultCount').textContent = list.length; $('sourceCount').textContent = new Set(list.map(e => e.source)).size;
  $('cards').innerHTML = list.length ? list.map(e => `<article class="card"><div class="card-top"><span class="date">${dateText(e.date)}</span><span class="badge ${e.manual ? 'manual' : ''}">${e.manual ? '人工补充' : '公开页面'}</span></div><h3>${e.title}</h3><div class="meta"><b>${e.direction}</b><br/>${e.institution}<br/>${e.location || '地点待确认'}</div><div class="card-foot"><span>${e.source}</span>${e.url ? `<a href="${e.url}" target="_blank" rel="noreferrer">查看原文 ↗</a>` : '<span>暂无链接</span>'}</div></article>`).join('') : '<div class="empty">没有符合条件的活动。可以调整筛选条件，或在下方人工补充。</div>';
}
['dateFrom','dateTo','direction','institution','region'].forEach(id => $(id).addEventListener('input', render));
$('searchButton').addEventListener('click', render);
$('keyword').addEventListener('keydown', (event) => { if (event.key === 'Enter') render(); });
$('reset').addEventListener('click', () => { $('direction').value=''; $('institution').value=''; $('region').value='北京'; $('keyword').value=''; loadEvents(); });
$('manualForm').addEventListener('submit', (event) => { event.preventDefault(); const data = Object.fromEntries(new FormData(event.target)); data.manual = true; const manual = JSON.parse(localStorage.getItem('manualEvents') || '[]'); manual.push(data); localStorage.setItem('manualEvents', JSON.stringify(manual)); event.target.reset(); loadEvents(); });
loadEvents().catch(() => { $('cards').innerHTML = '<div class="empty">数据文件暂时无法读取，请刷新页面。</div>'; });
