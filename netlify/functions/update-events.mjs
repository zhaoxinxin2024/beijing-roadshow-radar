import { getStore } from "@netlify/blobs";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const sources = [
  { name: "北京中科资源", url: "https://www.zkzy.com.cn/", region: "北京" },
  { name: "中关村协同创新平台", url: "https://www.xxgcgzh.com/Activity/86.html", region: "北京" },
  { name: "中科智汇工场", url: "https://www.casgenfire.com/application/article?id=1109", region: "北京" },
  { name: "首都之窗 / 北京市政府", url: "https://www.beijing.gov.cn/ywdt/gzdt/202612/t20261201_4961375.html", region: "北京" },
  { name: "北京市科委中关村管委会", url: "https://kw.beijing.gov.cn/xwdt/bmdt/202612/t20261216_4996177.html", region: "北京" },
  { name: "创新创业中关村", url: "https://www.ncsti.gov.cn/kjdt/xwjj/202612/t20261221_270380.html", region: "北京" },
  { name: "深交所科融通 V-Next", url: "https://www.szse.cn/ydyl/aboutus/platform/index.html", region: "全国" },
  { name: "一月一链", url: "https://www.idimc.com/newsInfo_290787cc8bce4e15839d199e74469247.html", region: "北京" }
];

const clean = (html) => html.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const dateFrom = (text) => {
  const match = text.match(/20\d{2}\s*[年./-]\s*\d{1,2}\s*[月./-]\s*\d{1,2}\s*日?/);
  return match ? match[0].replace(/[年月.]/g, "-").replace(/月/g, "-").replace(/日/g, "").replace(/\s/g, "") : "";
};

export default async () => {
  const store = getStore("roadshow-data");
  const seedPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../data/events.json");
  const seedEvents = JSON.parse(await readFile(seedPath, "utf8"));
  const oldEvents = (await store.get("events.json", { type: "json" })) || seedEvents;
  const additions = [];
  for (const source of sources) {
    try {
      const response = await fetch(source.url, { headers: { "user-agent": "BeijingRoadshowRadar/1.0" } });
      if (!response.ok) continue;
      const html = await response.text();
      const text = clean(html);
      const title = (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || source.name).replace(/\s+/g, " ").trim();
      const date = dateFrom(text);
      if (!date) continue;
      additions.push({ date, title, direction: "待分类", institution: source.name, region: source.region, location: "待确认", source: source.name, url: source.url, review: true });
    } catch (error) {
      console.log(`source skipped: ${source.name}`, error.message);
    }
  }
  const merged = [...oldEvents];
  for (const item of additions) if (!merged.some(existing => existing.url === item.url && existing.date === item.date)) merged.push(item);
  await store.setJSON("events.json", merged);
  await store.setJSON("last-run.json", { at: new Date().toISOString(), checked: sources.length, added: additions.length });
  return Response.json({ ok: true, checked: sources.length, added: additions.length, total: merged.length });
};

export const config = { schedule: "0 1 * * 3,5" };
