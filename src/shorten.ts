import type { Endpoint } from "./endpoints.generated.js";

/** One list or text that was shortened, and where it is in the answer. */
interface Cut {
  path: string;
  kind: "items" | "characters";
  shown: number;
  total: number;
}

export interface Shortened {
  text: string;
  /** What was left out and how to get it. Missing when the answer fits. */
  note?: string;
}

/** A list or text that could be shortened. `size` is its length in the JSON, `replace` puts a shorter one in its place. */
interface Part {
  path: string;
  value: unknown[] | string;
  size: number;
  replace: (value: unknown[] | string) => void;
}

const sizeOf = (value: unknown) => JSON.stringify(value).length;
const count = (n: number) => n.toLocaleString("en-US");

/** Every list and text in the answer, the longest first. A list is never shorter than what is in it, so it comes before it. */
function partsOf(root: { answer: unknown }): Part[] {
  const parts: Part[] = [];
  const visit = (value: unknown, path: string, replace: Part["replace"]): number => {
    if (typeof value === "string") {
      const size = sizeOf(value);
      parts.push({ path, value, size, replace });
      return size;
    }
    if (value === null || typeof value !== "object") return sizeOf(value);
    const isList = Array.isArray(value);
    const holder = value as Record<string, unknown>;
    // Brackets, and the commas between the entries.
    let size = 2 + Math.max(0, Object.keys(value).length - 1);
    for (const [key, entry] of Object.entries(value)) {
      if (!isList) size += sizeOf(key) + 1;
      size += visit(entry, isList ? `${path}[${key}]` : path ? `${path}.${key}` : key, (shorter) => (holder[key] = shorter));
    }
    if (isList) parts.push({ path, value, size, replace });
    return size;
  };
  visit(root.answer, "", (shorter) => (root.answer = shorter));
  return parts.sort((a, b) => b.size - a.size);
}

/** The first whole items, or characters, of a list or text that take at most `room` characters as JSON. */
function firstThatFit(value: unknown[] | string, room: number): { value: unknown[] | string; size: number } {
  const isText = typeof value === "string";
  let size = 2;
  let end = 0;
  // Going through a text this way gives whole characters, so an emoji (two units) is never split.
  for (const entry of value) {
    const next = isText ? sizeOf(entry) - 2 : sizeOf(entry) + (end > 0 ? 1 : 0);
    if (size + next > room) break;
    size += next;
    end += isText ? (entry as string).length : 1;
  }
  return { value: value.slice(0, end), size };
}

/**
 * Shortens the answer in place until its JSON is at most `max` characters, or returns null when no list or text can do
 * it. The longest one goes first. One that would leave less than half of the room in use is passed over for a longer
 * result further in, such as the list inside a single giant item.
 */
function shortenParts(root: { answer: unknown }, max: number): Cut[] | null {
  const cuts: Cut[] = [];
  let share = max / 2;
  for (let total = sizeOf(root.answer); total > max; share /= 2) {
    const open = partsOf(root).filter((part) => !cuts.some((cut) => cut.path === part.path));
    let best: { part: Part; value: unknown[] | string; total: number } | undefined;
    for (const part of open) {
      const room = part.size - (total - max);
      if (room <= 2) break; // Even without this part it is too long, and all others are smaller.
      const { value, size } = firstThatFit(part.value, room);
      const after = total - part.size + size;
      if (value.length > 0 && (!best || after > best.total)) best = { part, value, total: after };
      if (best && best.total >= max / 2) break;
    }
    if (!best) {
      // Several long parts: give the longest one its share of the room, then look at the rest.
      for (const part of open) {
        if (part.size <= share) break;
        const { value, size } = firstThatFit(part.value, share);
        if (value.length === 0) continue;
        best = { part, value, total: total - part.size + size };
        break;
      }
    }
    if (!best) return null;
    best.part.replace(best.value);
    cuts.push({ path: best.part.path, kind: typeof best.value === "string" ? "characters" : "items", shown: best.value.length, total: best.part.value.length });
    total = best.total;
  }
  return cuts;
}

const PAGE_PARAMS = ["page", "cursor", "page_token", "next_page_token", "continuation"];
const SIZE_PARAMS = ["limit", "num", "results", "count"];

/**
 * How to get the items left out of the endpoint's own list, by the paging it offers. The next page starts after the full
 * page, so following it would skip them without a word: only an offset, or a smaller page, reaches them.
 */
function howToGetTheRest(cut: Cut, endpoint: Endpoint, args: Record<string, unknown>): string {
  // A list inside an item, or a text, has no paging of its own.
  if (cut.kind !== "items" || cut.path.includes("[")) return "";
  const names = endpoint.params.map((param) => param.name);
  if (names.includes("offset")) return `For the rest, call again with \`offset\` ${(Number(args.offset) || 0) + cut.shown}.`;
  const page = PAGE_PARAMS.find((name) => names.includes(name));
  if (!page) return "";
  // "Per page" is a real page size. "To return" only trims a page of fixed size, and the next page would not know.
  const size = endpoint.params.find((param) => SIZE_PARAMS.includes(param.name) && /per page/i.test(param.description));
  if (size) return `For the rest, start again with \`${size.name}\` ${cut.shown} or less, then go on with \`${page}\`.`;
  return `The next page (\`${page}\`) starts after the full list, so it does not bring back the items left out here.`;
}

/** Where the cut is. Field names can come from a website, so an unusual one is not repeated in our own words. */
const place = (path: string) => (/^[\w.[\]-]{1,120}$/.test(path) ? `\`${path}\`` : path ? "one field" : "the answer");

const fullAnswer = (endpoint: Endpoint) =>
  `The \`scrapingrabbit\` command line and the REST API (GET ${endpoint.path}) return the full answer. Every new call that succeeds is charged again.`;

/**
 * The answer as text of at most `max` characters. A longer one is shortened inside, so that it stays valid JSON: whole
 * items of its longest list, or the start of its longest text. What was left out is said in a note next to it, never in
 * the data. Text that is not JSON, or that has nothing to shorten, is cut where the room ends.
 */
export function shorten(raw: string, endpoint: Endpoint, args: Record<string, unknown>, max: number): Shortened {
  let root: { answer: unknown } | null = null;
  try {
    root = { answer: JSON.parse(raw) };
  } catch {
    // Not JSON: it can only be cut as text.
  }
  const text = root ? JSON.stringify(root.answer) : raw;
  if (text.length <= max) return { text };

  const cuts = root && shortenParts(root, max);
  if (root && cuts) {
    const what = cuts.map((cut) => `${place(cut.path)} holds the first ${count(cut.shown)} of ${count(cut.total)} ${cut.kind}`).join(", and ");
    const how = cuts.length === 1 ? howToGetTheRest(cuts[0], endpoint, args) : "";
    return { text: JSON.stringify(root.answer), note: [`[Shortened to ${count(max)} characters: ${what}. All other fields are complete.`, how, `${fullAnswer(endpoint)}]`].filter(Boolean).join(" ") };
  }
  // One unit less when the cut would fall inside a character of two units.
  const end = /[\uD800-\uDBFF]/.test(text[max - 1]) ? max - 1 : max;
  return { text: text.slice(0, end), note: `[Cut after ${count(end)} of ${count(text.length)} characters, so the text above is not valid JSON. ${fullAnswer(endpoint)}]` };
}
