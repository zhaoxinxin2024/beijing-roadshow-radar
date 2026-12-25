import { getStore } from "@netlify/blobs";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const DATA_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../data"
);

const TIMEOUT = 5000;
const CONCURRENCY = 4;
const MAX_ARTICLES = 8;

const EVENT_WORDS =
  /路演|项目推介|成果推介|项目对接|成果对接|成果转化对接|技术交易会|投融资对接|项目征集|成果征集|需求征集|征集通知|机构介绍|机构简介|关于我们|公司简介|企业介绍|企业风采|企业宣传|成果展示|技术需求|融资需求/;

const NOTICE_WORDS =
  /活动预告|活动通知|邀请函|报名|即将举办|拟举办|将于|诚邀/;

const REPORT_WORDS =
  /圆满举办|成功举办|顺利举行|活动回顾|圆满落幕/;

// 读取配置文件
async function readJSON(name) {
  return JSON.parse(
    await readFile(path.join(DATA_DIR, name), "utf8")
  );
}

// 北京时间日期
function todayBeijing() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(new Date());
}

// 清理网页内容
function clean(html) {
  return String(html || "")
    .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/\s+/g, " ")
    .trim();
}

// 统一日期格式，并检查日期是否合法
function normalizeDate(value) {
  const match = String(value || "").match(
    /^(20\d{2})\s*[年./-]\s*(\d{1,2})\s*[月./-]\s*(\d{1,2})\s*日?$/
  );

  if (!match) return "";

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  const date = new Date(
    Date.UTC(year, month - 1, day)
  );

  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) return "";

  return [
    year,
    String(month).padStart(2, "0"),
    String(day).padStart(2, "0")
  ].join("-");
}

// 优先识别活动举办日期
function extractEventDate(text) {
  const datePattern =
    "(20\\d{2}\\s*[年./-]\\s*\\d{1,2}\\s*[月./-]\\s*\\d{1,2}\\s*日?)";

  const patterns = [
    new RegExp(
      "(?:活动时间|举办时间|路演时间|会议时间|活动日期|举行时间)\\s*[:：]?\\s*" +
      datePattern
    ),
    new RegExp(
      "(?:将于|定于|拟于|计划于)\\s*" +
      datePattern
    ),
    new RegExp(
      datePattern +
      ".{0,30}(?:举办|举行|召开|开展|正式启动)"
    )
  ];

  for (const pattern of patterns) {
    const match = text.match(pattern);

    if (match) {
      const date = normalizeDate(match[1]);
      if (date) return date;
    }
  }

  // 无法确认举办日期时，不使用发布日期代替
  return "";
}

// 自动识别技术方向
function classify(text) {
  const rules = [
    ["人工智能", /人工智能|大模型|机器学习|深度学习|智能算法|AIGC/i],
    ["新能源", /新能源|储能|氢能|光伏|风电|锂电池/],
    ["新材料", /新材料|复合材料|纳米材料|先进材料/],
    ["生物医药", /生物医药|创新药|细胞治疗|基因治疗|生物技术/],
    ["医疗健康", /医疗|医工|医疗器械|数字健康|脑机接口/],
    ["高端装备", /高端装备|机器人|智能制造|工业母机|精密仪器/],
    ["集成电路", /集成电路|半导体|芯片|微电子/],
    ["低空经济", /低空经济|无人机|航空航天/],
    ["信息技术", /信息技术|量子|通信|网络安全|物联网/],
    ["绿色低碳", /绿色低碳|节能环保|碳中和|循环经济/],
    ["现代农业", /现代农业|智慧农业|农业科技|种业/]
  ];

  const result = rules
    .filter(([, regex]) => regex.test(text))
    .map(([name]) => name);

  return result.length
    ? result.slice(0, 4).join(" / ")
    : "科技成果转化";
}

// 初步识别举办地区
function detectRegion(text) {
  const match = text.match(
    /(?:活动地点|举办地点|会议地点|路演地点|活动地址|举办地址)\s*[:：]?\s*(.{2,80})/
  );

  if (match) {
    if (/北京|海淀|中关村|朝阳区|昌平区|亦庄/.test(match[1])) {
      return "北京";
    }

    for (const city of [
      "重庆", "上海", "深圳", "广州",
      "杭州", "成都", "天津", "南京",
      "西安", "武汉", "苏州"
    ]) {
      if (match[1].includes(city)) return city;
    }
  }

  return "待确认";
}

// 提取活动地点
function detectLocation(text) {
  const match = text.match(
    /(?:活动地点|举办地点|会议地点|路演地点|活动地址)\s*[:：]?\s*(.{2,80})/
  );

  if (!match) return "待确认";

  return match[1]
    .split(/报名方式|联系方式|活动时间|主办单位|承办单位|。|；/)[0]
    .trim() || "待确认";
}

// 标准化网页链接
function normalizeURL(value) {
  try {
    const url = new URL(value);

    if (!["http:", "https:"].includes(url.protocol)) {
      return "";
    }

    url.hash = "";

    for (const key of [...url.searchParams.keys()]) {
      if (/^utm_|^from$|^spm$/i.test(key)) {
        url.searchParams.delete(key);
      }
    }

    return url.href;
  } catch {
    return "";
  }
}

// 网络请求及超时控制
async function fetchHTML(url) {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(TIMEOUT),
    headers: {
      "user-agent": "BeijingRoadshowRadar/2.0",
      "accept": "text/html,application/xhtml+xml"
    }
  });

  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }

  return await response.text();
}

// 从公开网页发现相关活动链接
function discoverLinks(html, baseURL) {
  const links = [];
  const seen = new Set();

  const regex =
    /<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;

  for (const match of html.matchAll(regex)) {
    const title = clean(match[2]);

    if (!EVENT_WORDS.test(title)) continue;

    try {
      const url = new URL(
        match[1].replace(/&amp;/g, "&"),
        baseURL
      );

      if (!["http:", "https:"].includes(url.protocol)) {
        continue;
      }

      // 仅发现同一网站的公开链接
      if (
        url.hostname !== new URL(baseURL).hostname
      ) continue;

      const normalized = normalizeURL(url.href);

      if (
        !normalized ||
        seen.has(normalized) ||
        normalized === normalizeURL(baseURL)
      ) continue;

      seen.add(normalized);

      links.push({
        url: normalized,
        title
      });

    } catch {
      continue;
    }
  }

  return links.slice(0, MAX_ARTICLES);
}

// 提取单篇活动文章
function parseEvent(html, url, source, hint = "") {
  const text = clean(html);

  const heading = html.match(
    /<h1\b[^>]*>([\s\S]*?)<\/h1>/i
  )?.[1];

  const pageTitle = html.match(
    /<title\b[^>]*>([\s\S]*?)<\/title>/i
  )?.[1];

  const title = clean(
    heading || hint || pageTitle || ""
  );

  if (!title || !EVENT_WORDS.test(title)) return null;
  const body = clean(html.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i)?.[1] || html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1] || html);
  const eventDate = extractEventDate(body);
  const report = /圆满举办|成功举办|顺利举行|活动回顾|圆满落幕|活动总结|活动纪实|接连开展|给出北京解法|举办情况|精彩回顾/;
  const notice = /活动预告|活动通知|邀请函|报名通知|即将举办|拟举办|诚邀|征集/;
  if (report.test(title) && !notice.test(title)) return null;
  let type = "路演活动";
  if (/征集|招募/.test(title)) type = "项目征集";
  else if (/机构介绍|机构简介|关于我们/.test(title)) type = "机构介绍";
  else if (/公司简介|企业介绍|企业风采|企业宣传/.test(title)) type = "企业宣传";
  else if (/成果推介|成果展示|项目推介/.test(title) && !/路演|专场|活动|大会|会议/.test(title)) type = "成果推介";
  else if (/投融资对接|技术需求|融资需求/.test(title) && !/路演|专场|活动|大会|会议/.test(title)) type = "投融资对接";
  let date = "";
  if (type === "路演活动") {
    if (!eventDate || eventDate < todayBeijing()) return null;
    if (!NOTICE_WORDS.test(title + " " + body)) return null;
    date = eventDate;
  } else if (type === "项目征集" || type === "投融资对接") {
    const deadline = body.match(/(?:报名截止(?:时间|日期)?|征集截止(?:时间|日期)?|截止日期|截止时间|截至)\s*[:：]?\s*(20\d{2}\s*[年./-]\s*\d{1,2}\s*[月./-]\s*\d{1,2}\s*日?)/);
    date = normalizeDate(deadline?.[1]);
    if (date && date < todayBeijing()) return null;
  }
  const published = body.match(/(?:发布时间|发布日期)\s*[:：]?\s*(20\d{2}\s*[年./-]\s*\d{1,2}\s*[月./-]\s*\d{1,2}\s*日?)/);
  const publishedAt = normalizeDate(published?.[1]);

  return {
    date,
    type,
    publishedAt,
    title,
    direction: classify(title + " " + text),
    institution: source.name,
    region: detectRegion(text),
    location: detectLocation(text),
    source: source.name,
    url: normalizeURL(url),
    discoveredAt: new Date().toISOString(),
    review: true
  };
}

// 限制并发数量
async function mapLimit(items, limit, worker) {
  const results = new Array(items.length);
  let index = 0;

  async function run() {
    while (index < items.length) {
      const current = index++;
      results[current] = await worker(items[current]);
    }
  }

  await Promise.all(
    Array.from(
      { length: Math.min(limit, items.length) },
      run
    )
  );

  return results;
}

// 抓取单个信息来源
async function scanSource(source) {
  try {
    const html = await fetchHTML(source.url);

    const direct = parseEvent(
      html, source.url, source
    );

    return {
      source,
      events: direct ? [direct] : [],
      links: discoverLinks(html, source.url),
      error: null
    };

  } catch (error) {
    console.warn(
      "Source failed:",
      source.name,
      error.message
    );

    return {
      source,
      events: [],
      links: [],
      error: error.message
    };
  }
}

// 活动标题标准化
function titleKey(title) {
  return String(title || "")
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]/gu, "");
}

// 判断是否重复
function isDuplicate(a, b) {
  const sameURL =
    normalizeURL(a.url) &&
    normalizeURL(a.url) === normalizeURL(b.url);

  const sameTitle =
    titleKey(a.title) &&
    titleKey(a.title) === titleKey(b.title);

  return (
    sameURL ||
    (sameTitle && a.date === b.date)
  );
}

// 主程序
export default async () => {
  const startedAt = new Date().toISOString();

  const store = getStore("roadshow-data");

  const configSources = await readJSON("sources.json");
  const seedEvents = await readJSON("events.json");

  const storedEvents = await store.get(
    "events.json",
    { type: "json" }
  );

  if (
    storedEvents !== null &&
    storedEvents !== undefined &&
    !Array.isArray(storedEvents)
  ) {
    throw new Error("Invalid stored events");
  }

  const oldEvents = storedEvents ?? seedEvents;

  if (!Array.isArray(oldEvents)) {
    throw new Error("Invalid event data");
  }

  // 读取已启用的公开来源
  const sourceURLs = new Set();

  const sources = configSources.filter(source => {
    const url = normalizeURL(source.url);

    if (
      source.enabled !== true ||
      !url ||
      sourceURLs.has(url)
    ) return false;

    sourceURLs.add(url);
    return true;
  });

  const scans = await mapLimit(
    sources,
    CONCURRENCY,
    scanSource
  );

  const candidates = scans.flatMap(
    result => result.events
  );

  // 收集新发现的活动文章
  const articleMap = new Map();

  for (const result of scans) {
    for (const link of result.links) {
      if (!articleMap.has(link.url)) {
        articleMap.set(link.url, {
          ...link,
          source: result.source
        });
      }
    }
  }

  const articles = [...articleMap.values()]
    .filter(article =>
      !oldEvents.some(event =>
        normalizeURL(event.url) === article.url
      )
    )
    .slice(0, MAX_ARTICLES);

  const articleResults = await mapLimit(
    articles,
    CONCURRENCY,
    async article => {
      try {
        const html = await fetchHTML(article.url);

        return {
          event: parseEvent(
            html,
            article.url,
            article.source,
            article.title
          ),
          error: null
        };

      } catch (error) {
        return {
          event: null,
          error: {
            source: article.source.name,
            url: article.url,
            reason: error.message
          }
        };
      }
    }
  );

  candidates.push(
    ...articleResults
      .map(result => result.event)
      .filter(Boolean)
  );

  // 保留已有记录，仅标准化可识别的日期
  const merged = oldEvents.map(event => ({
    ...event,
    date: normalizeDate(event.date) || event.date,
    type: event.type || "路演活动"
  }));

  let added = 0;

  for (const event of candidates) {
    if (
      !merged.some(existing =>
        isDuplicate(existing, event)
      )
    ) {
      merged.push(event);
      added++;
    }
  }

  merged.sort((a, b) =>
    String(a.date).localeCompare(String(b.date))
  );

  const failed = scans
    .filter(result => result.error)
    .map(result => ({
      source: result.source.name,
      reason: result.error
    }));

  const articleErrors = articleResults
    .map(result => result.error)
    .filter(Boolean);

  const successful = sources.length - failed.length;

  const stats = {
    at: new Date().toISOString(),
    startedAt,
    dateBeijing: todayBeijing(),
    checked: sources.length,
    successful,
    failed,
    articleErrors,
    discovered: articleMap.size,
    articlesChecked: articles.length,
    candidates: candidates.length,
    added,
    total: merged.length,
    status:
      successful === 0
        ? "failed"
        : failed.length || articleErrors.length
          ? "partial"
          : "success"
  };

  // 所有来源失败时不覆盖历史活动数据
  if (successful > 0) {
    await store.setJSON("events.json", merged);
  }

  await store.setJSON("last-run.json", stats);

  console.log(
    "Roadshow update:",
    JSON.stringify(stats)
  );

  return Response.json({
    ok: successful > 0,
    ...stats
  });
};

// 每天北京时间12:00、17:00
export const config = {
  schedule: "0 4,9 * * *"
};
