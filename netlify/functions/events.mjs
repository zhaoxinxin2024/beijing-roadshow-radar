
import { getStore } from "@netlify/blobs";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const headers = {
  "Cache-Control": "no-store, max-age=0"
};

// 读取备用活动数据
async function readSeedEvents() {
  const seedPath = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "../../data/events.json"
  );

  const data = JSON.parse(
    await readFile(seedPath, "utf8")
  );

  if (!Array.isArray(data)) {
    throw new Error("Invalid seed data");
  }

  return data;
}

// 读取后台活动数据
export default async (request) => {
  let events = null;
  let lastRun = null;
  let dataSource = "blobs";

  try {
    const store = getStore("roadshow-data");

    events = await store.get(
      "events.json",
      { type: "json" }
    );

    try {
      lastRun = await store.get(
        "last-run.json",
        { type: "json" }
      );
    } catch (error) {
      console.warn(
        "Unable to read last-run:",
        error.message
      );
    }

  } catch (error) {
    console.warn(
      "Blob storage unavailable:",
      error.message
    );
  }

  // 数据库异常时使用备用数据
  if (!Array.isArray(events)) {
    try {
      events = await readSeedEvents();
      dataSource = "backup";
    } catch (error) {
      console.error(
        "Unable to read event data:",
        error.message
      );

      return Response.json(
        { error: "Event data unavailable" },
        { status: 503, headers }
      );
    }
  }

  const url = new URL(request.url);

  // 扩展接口：活动及后台运行信息
  if (url.searchParams.get("meta") === "1") {
    return Response.json({
      events,
      meta: {
        total: events.length,
        sourceCount: new Set(
          events.map(e => e?.source).filter(Boolean)
        ).size,
        dataSource,
        lastRunAt: lastRun?.at || null,
        checked: lastRun?.checked ?? null,
        added: lastRun?.added ?? null,
        schedule: {
          timezone: "Asia/Shanghai",
          times: ["12:00", "17:00"]
        }
      }
    }, { headers });
  }

  // 兼容原有网页接口
  return Response.json(events, { headers });
};
