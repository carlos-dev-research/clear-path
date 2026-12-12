import { tavily } from "@tavily/core";
import { area, env } from "../config.ts";
import { addCredits, creditsUsed, db } from "../db/index.ts";
import { withFixture, isReplay } from "../lib/fixtures.ts";
import { log, logError } from "../lib/log.ts";
import { domainOf, sha1 } from "../lib/text.ts";
import { dayInTz, nowIso, toUtcIso } from "../lib/time.ts";
import type { SourceDoc } from "../types.ts";
import type { ZoneRow } from "../db/index.ts";
import { domainWeight } from "./score.ts";

// Basic search and basic extract (per 5 URLs) cost 1 credit each; used when the API omits usage.
const EST_SEARCH_CREDITS = 1;
const EST_EXTRACT_CREDITS_PER_5 = 1;
const MAX_CONTENT_CHARS = 6000;
const TIMING_WORDS = /clos|detour|lane|shut|block|reopen|until|a\.m\.|p\.m\.|\bam\b|\bpm\b|monday|tuesday|wednesday|thursday|friday|saturday|sunday|dec/i;

let client: ReturnType<typeof tavily> | null = null;
function tv() {
  if (!env.tavilyKey) throw new Error("TAVILY_API_KEY is not set");
  return (client ??= tavily({ apiKey: env.tavilyKey }));
}

export interface DiscoverResult {
  sources: SourceDoc[];
  calls: number;
  found: number;
  budgetExceeded: boolean;
}

interface SearchHit { url: string; title: string; content: string; publishedDate?: string }

const today = () => dayInTz(new Date(), area.timezone);
export const budgetLeft = () => env.tavilyDailyCreditCap - creditsUsed(today());

function charge(credits: number) {
  if (!isReplay()) addCredits(today(), credits);
}

/** Find fresh pages for one zone. `persist=false` (dry runs) leaves the sources table untouched. */
export async function discover(zone: ZoneRow, scanCount: number, runId: number, persist = true): Promise<DiscoverResult> {
  const out: DiscoverResult = { sources: [], calls: 0, found: 0, budgetExceeded: false };
  const max = Math.max(1, env.maxTavilyCallsPerRun);
  // Keep one call for extract when we can afford it.
  const searches = Math.min(area.queryTemplates.length, max > 1 ? max - 1 : 1);
  const hits = new Map<string, SearchHit>();
  let failures = 0;
  let lastError: unknown = null;

  for (let i = 0; i < searches; i++) {
    if (budgetLeft() < EST_SEARCH_CREDITS) {
      out.budgetExceeded = true;
      break;
    }
    const tpl = area.queryTemplates[(scanCount * searches + i) % area.queryTemplates.length]!;
    const query = `${tpl.replace("{zone}", zone.name)} ${zone.id === "countywide" ? "" : area.name}`.trim();
    const restricted = (scanCount + i) % 2 === 0;
    const options = {
      topic: restricted ? "general" : "news",
      timeRange: "week",
      maxResults: 5,
      includeUsage: true,
      ...(restricted ? { includeDomains: area.authoritativeDomains } : {}),
    } as const;
    try {
      out.calls++;
      const res = await withFixture("tavily.search", { query, options }, () => tv().search(query, options));
      charge(res.usage?.credits ?? EST_SEARCH_CREDITS);
      for (const r of res.results) if (!hits.has(r.url)) hits.set(r.url, r);
    } catch (err) {
      failures++;
      lastError = err;
      logError(runId, zone.id, "discover", err);
    }
  }
  out.found = hits.size;
  // Every search failing means a config or network problem: surface it on the run.
  if (out.calls > 0 && failures === out.calls) throw lastError;

  // Skip pages we have already processed with identical content.
  const seen = db.query<{ content_hash: string }, [string]>("SELECT content_hash FROM sources WHERE url = ?");
  const fresh = [...hits.values()].filter((h) => seen.get(h.url)?.content_hash !== sha1(h.content));
  // Still online and still found by search: that is what keeps a source current for scoring (§4.2).
  if (persist) {
    const touch = db.prepare("UPDATE sources SET fetched_at = ? WHERE url = ?");
    const seenAt = nowIso();
    for (const h of hits.values()) if (!fresh.includes(h)) touch.run(seenAt, h.url);
  }

  // Pull full text for a few high-authority pages whose snippet looks specific.
  const full = new Map<string, string>();
  const toExtract = fresh
    .filter((h) => domainWeight(domainOf(h.url), area.domainWeights) >= 0.8 && TIMING_WORDS.test(h.content))
    .slice(0, 3)
    .map((h) => h.url);
  if (toExtract.length && out.calls < max && budgetLeft() >= EST_EXTRACT_CREDITS_PER_5) {
    try {
      out.calls++;
      const res = await withFixture("tavily.extract", { urls: toExtract }, () =>
        tv().extract(toExtract, { extractDepth: "basic", format: "text", includeUsage: true }));
      charge(res.usage?.credits ?? EST_EXTRACT_CREDITS_PER_5);
      for (const r of res.results) full.set(r.url, r.rawContent);
    } catch (err) {
      logError(runId, zone.id, "discover.extract", err);
    }
  }

  const fetchedAt = nowIso();
  const upsert = db.prepare(`INSERT INTO sources (id, url, domain, title, published_at, fetched_at, content_hash, zone_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(url) DO UPDATE SET title = excluded.title, published_at = excluded.published_at,
      fetched_at = excluded.fetched_at, content_hash = excluded.content_hash`);
  for (const h of fresh) {
    const src: SourceDoc = {
      id: sha1(h.url),
      url: h.url,
      domain: domainOf(h.url),
      title: h.title || null,
      publishedAt: toUtcIso(h.publishedDate),
      content: (full.get(h.url) ?? h.content).slice(0, MAX_CONTENT_CHARS),
      contentHash: sha1(h.content),
    };
    // Stored with an empty hash ("pending"): the pipeline sets the real hash only once the
    // source is fully processed, so an interrupted run retries it instead of skipping it forever.
    if (persist) upsert.run(src.id, src.url, src.domain, src.title, src.publishedAt, fetchedAt, "", zone.id);
    out.sources.push(src);
  }
  log(runId, zone.id, "discover", `${out.calls} tavily calls, ${out.found} sources (${out.sources.length} new)`);
  return out;
}
