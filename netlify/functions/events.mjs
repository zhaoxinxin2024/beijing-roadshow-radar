import { getStore } from "@netlify/blobs";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

export default async () => {
  const store = getStore("roadshow-data");
  const events = await store.get("events.json", { type: "json" });
  if (events) return Response.json(events);
  const seedPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../data/events.json");
  return Response.json(JSON.parse(await readFile(seedPath, "utf8")));
};
