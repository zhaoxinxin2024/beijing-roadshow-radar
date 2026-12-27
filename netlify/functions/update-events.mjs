
import { getStore } from "@netlify/blobs";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const DATA_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../data"
);

// 每个来源独立检查，避免被其他来源占用额度
const TIMEOUT = 10000;
const CONCURRENCY = 3;
const MAX_ARTICLES_PER_SOURCE = 12;
const MAX_LIST_PAGES = 4;

const EVENT_WORDS =
  /路演|项目推介|成果推介|项目对接|成果对接|成果转化|技术交易|投融资对接|项目征集|成果征集|需求征集|征集通知|成果展示|技术需求|融资需求|概念验证|揭榜挂帅|项目招募|活动邀请|创新创业/;

const NOTICE_WORDS =
  /活动预告|活动通知|邀请函|报名|即将举办|拟举办|将于|定于|诚邀|征集|招募|截止|启动/;

const REPORT_WORDS =
  /圆满举办|成功举办|顺利举行|活动回顾|圆满落幕|活动总结|活动纪实|举办情况|精彩回顾|成功举行|已举办|给出北京解法/;

// 读取本地配置
async function readJSON(name) {
  const file = path.join(DATA_DIR, name);
  return JSON.parse(await readFile(file, "utf8"));
}

// 北京时间
function todayBeijing() {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(new Date());

  const get = type =>
    parts.find(part => part.type === type)?.value || "";

  return `${get("year")}-${get("month")}-${get("day")}`;
}

// 解码常见HTML实体
function decodeHTML(text) {
  return String(text || "")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">");
}

// 清理HTML
function clean(html) {
  return decodeHTML(
    String(html || "")
      .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
      .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<[^>]+>/g, " ")
  ).replace(/\s+/g, " ").trim();
}

// 标准化日期
function normalizeDate(value) {
  const match = String(value || "").match(
    /(20\d{2})\s*[年./-]\s*(\d{1,2})\s*[月./-]\s*(\d{1,2})\s*日?/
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
  ) {
    return "";
  }

  return [
    year,
    String(month).padStart(2, "0"),
    String(day).padStart(2, "0")
  ].join("-");
}

// 识别活动举办日期
// 不使用文章发布日期冒充活动日期
function extractEventDate(text) {
  const datePattern =
    "(20\\d{2}\\s*[年./-]\\s*\\d{1,2}\\s*[月./-]\\s*\\d{1,2}\\s*日?)";

  const patterns = [
    new RegExp(
      "(?:活动时间|举办时间|路演时间|会议时间|活动日期|举行时间|举办日期)\\s*[:：]?\\s*" +
      datePattern
    ),
    new RegExp(
      "(?:将于|定于|拟于|计划于)\\s*" +
      datePattern
    ),
    new RegExp(
      datePattern +
      ".{0,30}(?:举办|举行|召开|开展|路演)"
    )
  ];

  for (const pattern of patterns) {
    const match = text.match(pattern);

    if (match) {
      const date = normalizeDate(match[1]);
      if (date) return date;
    }
  }

  return "";
}

// 识别截止日期
function extractDeadline(text) {
  const match = text.match(
    /(?:报名截止(?:时间|日期)?|征集截止(?:时间|日期)?|截止日期|截止时间|截至)\s*[:：]?\s*(20\d{2}\s*[年./-]\s*\d{1,2}\s*[月./-]\s*\d{1,2}\s*日?)/
  );

  return normalizeDate(match?.[1]);
}

// 技术方向
function classify(text) {
  const rules = [
    ["人工智能", /人工智能|大模型|机器学习|深度学习|智能算法|AIGC/i],
    ["新能源", /新能源|储能|氢能|光伏|风电|锂电池/],
    ["新材料", /新材料|复合材料|纳米材料|先进材料/],
    ["生物医药", /生物医药|创新药|细胞治疗|基因治疗|生物技术/],
    ["医疗健康", /医疗|医工|医疗器械|数字健康|脑机接口/],
    ["高端装备", /高端装备|机器人|智能制造|工业母机|精密仪器|传感器/],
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

// 提取活动地点
function detectLocation(text) {
  const match = text.match(
    /(?:活动地点|举办地点|会议地点|路演地点|活动地址|举办地址)\s*[:：]?\s*(.{2,100})/
  );

  if (!match) return "待确认";

  return match[1]
    .split(
      /报名方式|联系方式|活动时间|主办单位|承办单位|报名入口|。|；/
    )[0]
    .trim()
    .slice(0, 90) || "待确认";
}

// 根据实际举办地点识别地区
// 不把北京机构发布的外地活动误标为北京
function detectRegion(location) {
  if (!location || location === "待确认") {
    return "待确认";
  }

  if (
    /北京|海淀|中关村|朝阳区|昌平区|亦庄|丰台区|石景山区|通州区|大兴区/.test(location)
  ) {
    return "北京";
  }

  const cities = [
    "重庆", "上海", "深圳", "广州",
    "杭州", "成都", "天津", "南京",
    "西安", "武汉", "苏州", "济南",
    "青岛", "合肥", "郑州", "长沙",
    "福州", "厦门", "宁波"
  ];

  for (const city of cities) {
    if (location.includes(city)) {
      return city;
    }
  }

  return "待确认";
}

// URL标准化
function normalizeURL(value, base = undefined) {
  try {
    const url = new URL(
      decodeHTML(value),
      base
    );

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

// 限制到同一网站
function sameWebsite(a, b) {
  try {
    return new URL(a).hostname ===
      new URL(b).hostname;
  } catch {
    return false;
  }
}

// 请求公开网页
async function fetchHTML(url) {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(TIMEOUT),
    headers: {
      "user-agent": "BeijingRoadshowRadar/3.0",
      "accept": "text/html,application/xhtml+xml"
    }
  });

  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }

  const contentType =
    response.headers.get("content-type") || "";

  if (
    contentType &&
    !/text\/html|application\/xhtml|text\/plain/i.test(contentType)
  ) {
    throw new Error(
      `Unsupported content type: ${contentType}`
    );
  }

  return response.text();
}

// 判断是否可能是文章详情页
function looksLikeArticleURL(url) {
  return (
    /\/(?:article|info|content|detail|newsinfo)\b/i.test(url) ||
    /\/20\d{2}\/\d{2,4}\//i.test(url) ||
    /\/t20\d{6}_\d+\.html/i.test(url) ||
    /[?&](?:article_id|articleId|id)=/i.test(url) ||
    /\/Activity\/\d+\.html/i.test(url)
  );
}

// 从栏目页提取相关链接
function discoverLinks(html, baseURL) {
  const links = new Map();

  const regex =
    /<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;

  for (const match of html.matchAll(regex)) {
    const title = clean(match[2]);

    if (
      !title ||
      !EVENT_WORDS.test(title) ||
      title.length > 180
    ) {
      continue;
    }

    const url = normalizeURL(
      match[1],
      baseURL
    );

    if (
      !url ||
      !sameWebsite(url, baseURL) ||
      url === normalizeURL(baseURL)
    ) {
      continue;
    }

    links.set(url, { url, title });
  }

  return [...links.values()];
}

// 解析文章
function parseEvent(html, url, source, hint = "") {
  const heading = html.match(
    /<h1\b[^>]*>([\s\S]*?)<\/h1>/i
  )?.[1];

  const pageTitle = html.match(
    /<title\b[^>]*>([\s\S]*?)<\/title>/i
  )?.[1];

  const title = clean(
    heading || hint || pageTitle || ""
  );

  if (
    !title ||
    !EVENT_WORDS.test(title) ||
    title.length > 180
  ) {
    return null;
  }

  // 排除明显的事后报道
  if (REPORT_WORDS.test(title)) {
    return null;
  }

  const articleHTML =
    html.match(
      /<article\b[^>]*>([\s\S]*?)<\/article>/i
    )?.[1] ||
    html.match(
      /<main\b[^>]*>([\s\S]*?)<\/main>/i
    )?.[1] ||
    html;

  const body = clean(articleHTML);

  if (body.length < 80) {
    return null;
  }

  let type = "路演活动";

  if (/征集|招募|揭榜/.test(title)) {
    type = "项目征集";
  } else if (
    /成果推介|成果展示|项目推介/.test(title) &&
    !/路演|专场|活动|大会|会议/.test(title)
  ) {
    type = "成果推介";
  } else if (
    /投融资对接|技术需求|融资需求/.test(title) &&
    !/路演|专场|活动|大会|会议/.test(title)
  ) {
    type = "投融资对接";
  }

  let date = "";

  if (type === "路演活动") {
    date = extractEventDate(body);

    // 只录入日期明确且尚未举办的路演
    if (
      !date ||
      date < todayBeijing() ||
      !NOTICE_WORDS.test(title + " " + body)
    ) {
      return null;
    }
  } else if (
    type === "项目征集" ||
    type === "投融资对接"
  ) {
    date = extractDeadline(body);

    if (date && date < todayBeijing()) {
      return null;
    }
  }

  const published = body.match(
    /(?:发布时间|发布日期|发布于)\s*[:：]?\s*(20\d{2}\s*[年./-]\s*\d{1,2}\s*[月./-]\s*\d{1,2}\s*日?)/
  );

  const location = detectLocation(body);

  return {
    date,
    type,
    publishedAt: normalizeDate(
      published?.[1]
    ),
    title,
    direction: classify(
      title + " " + body.slice(0, 3000)
    ),
    institution: source.name,
    region: detectRegion(location),
    location,
    source: source.name,
    url: normalizeURL(url),
    discoveredAt: new Date().toISOString(),
    review: true
  };
}

// 控制并发
async function mapLimit(items, limit, worker) {
  const results = new Array(items.length);
  let index = 0;

  async function run() {
    while (index < items.length) {
      const current = index++;

      results[current] = await worker(
        items[current]
      );
    }
  }

  await Promise.all(
    Array.from(
      {
        length: Math.min(
          limit,
          items.length
        )
      },
      run
    )
  );

  return results;
}

// 去重标题
function titleKey(title) {
  return String(title || "")
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]/gu, "");
}

// 判断重复
function isDuplicate(a, b) {
  const aURL = normalizeURL(a.url);
  const bURL = normalizeURL(b.url);

  if (aURL && bURL && aURL === bURL) {
    return true;
  }

  return (
    titleKey(a.title) !== "" &&
    titleKey(a.title) === titleKey(b.title) &&
    String(a.date || "") ===
      String(b.date || "")
  );
}

// 检查单个来源
async function scanSource(source, oldEvents) {
  const status = {
    source: source.name,
    channel: source.type || "公开网页",
    status: "success",
    pagesChecked: 0,
    discovered: 0,
    articlesChecked: 0,
    candidates: 0,
    added: 0,
    errors: []
  };

  const events = [];
  const links = new Map();

  // 支持 sources.json 中配置多个栏目
  const listUrls = [
    source.url,
    ...(Array.isArray(source.listUrls)
      ? source.listUrls
      : [])
  ]
    .map(url => normalizeURL(url))
    .filter(Boolean);

  const uniqueLists = [
    ...new Set(listUrls)
  ].slice(0, MAX_LIST_PAGES);

  for (const listURL of uniqueLists) {
    try {
      const html = await fetchHTML(listURL);

      status.pagesChecked++;

      // 详情页直接尝试解析
      if (
        looksLikeArticleURL(listURL) &&
        !oldEvents.some(
          e => normalizeURL(e.url) === listURL
        )
      ) {
        const direct = parseEvent(
          html,
          listURL,
          source
        );

        if (direct) {
          events.push(direct);
        }
      }

      // 栏目页持续发现新链接
      for (const link of discoverLinks(
        html,
        listURL
      )) {
        links.set(link.url, link);
      }
    } catch (error) {
      status.errors.push({
        url: listURL,
        reason: error.message
      });
    }
  }

  status.discovered = links.size;

  const articles = [...links.values()]
    .filter(link =>
      !oldEvents.some(
        e => normalizeURL(e.url) === link.url
      )
    )
    .slice(0, MAX_ARTICLES_PER_SOURCE);

  const results = await mapLimit(
    articles,
    CONCURRENCY,
    async article => {
      try {
        const html = await fetchHTML(
          article.url
        );

        return {
          event: parseEvent(
            html,
            article.url,
            source,
            article.title
          ),
          error: null
        };
      } catch (error) {
        return {
          event: null,
          error: {
            url: article.url,
            reason: error.message
          }
        };
      }
    }
  );

  status.articlesChecked = articles.length;

  for (const result of results) {
    if (result.event) {
      events.push(result.event);
    }

    if (result.error) {
      status.errors.push(result.error);
    }
  }

  status.candidates = events.length;

  if (status.pagesChecked === 0) {
    status.status = "failed";
  } else if (status.errors.length > 0) {
    status.status = "partial";
  }

  return { source, events, status };
}

// 主程序
export default async () => {
  const startedAt = new Date().toISOString();

  const store = getStore("roadshow-data");

  const configSources = await readJSON(
    "sources.json"
  );

  const seedEvents = await readJSON(
    "events.json"
  );

  if (
    !Array.isArray(configSources) ||
    !Array.isArray(seedEvents)
  ) {
    throw new Error(
      "Invalid sources or seed events"
    );
  }

  const storedEvents = await store.get(
    "events.json",
    { type: "json" }
  );

  if (
    storedEvents != null &&
    !Array.isArray(storedEvents)
  ) {
    throw new Error(
      "Invalid stored events; refusing overwrite"
    );
  }

  const oldEvents =
    storedEvents ?? seedEvents;

  // 完整保留历史记录
  const merged = oldEvents.map(
    event => ({ ...event })
  );

  // 过滤已启用的来源
  const enabledSources = configSources.filter(
    source =>
      source.enabled === true &&
      (
        normalizeURL(source.url) ||
        (
          Array.isArray(source.listUrls) &&
          source.listUrls.some(normalizeURL)
        )
      )
  );

  // 尚未接通的公众号、官网
  const disconnected = configSources
    .filter(
      source =>
        source.enabled !== true ||
        !(
          normalizeURL(source.url) ||
          (
            Array.isArray(source.listUrls) &&
            source.listUrls.some(normalizeURL)
          )
        )
    )
    .map(source => ({
      source: source.name,
      channel: source.type || "未知",
      status: "not_connected",
      reason:
        "未启用或未配置可访问的公开网页入口"
    }));

  const scans = await mapLimit(
    enabledSources,
    CONCURRENCY,
    source => scanSource(
      source,
      oldEvents
    )
  );

  let added = 0;

  for (const scan of scans) {
    for (const event of scan.events) {
      if (
        !merged.some(
          existing =>
            isDuplicate(existing, event)
        )
      ) {
        merged.push(event);
        scan.status.added++;
        added++;
      }
    }
  }

  merged.sort(
    (a, b) =>
      String(a.date || "").localeCompare(
        String(b.date || "")
      )
  );

  const statuses = [
    ...scans.map(s => s.status),
    ...disconnected
  ];

  const successful = scans.filter(
    scan =>
      scan.status.status !== "failed"
  ).length;

  const failed = statuses
    .filter(s => s.status === "failed")
    .map(s => ({
      source: s.source,
      reason: s.errors?.[0]?.reason ||
        "抓取失败"
    }));

  const stats = {
    at: new Date().toISOString(),
    startedAt,
    dateBeijing: todayBeijing(),
    checked: enabledSources.length,
    successful,
    failed,
    sources: statuses,
    disconnected: disconnected.length,
    discovered: scans.reduce(
      (sum, s) =>
        sum + s.status.discovered,
      0
    ),
    articlesChecked: scans.reduce(
      (sum, s) =>
        sum + s.status.articlesChecked,
      0
    ),
    candidates: scans.reduce(
      (sum, s) =>
        sum + s.status.candidates,
      0
    ),
    added,
    total: merged.length,
    status:
      successful === 0
        ? "failed"
        : statuses.some(
            s => s.status !== "success"
          )
          ? "partial"
          : "success"
  };

  // 至少一个来源成功才更新数据库
  if (successful > 0) {
    await store.setJSON(
      "events.json",
      merged
    );
  }

  await store.setJSON(
    "last-run.json",
    stats
  );

  console.log(
    "Roadshow update:",
    JSON.stringify(stats)
  );

  return Response.json({
    ok: successful > 0,
    ...stats
  });
};

// 北京时间每天12:00、17:00
// 与现有 netlify.toml 保持一致
export const config = {
  schedule: "0 4,9 * * *"
};
