import type { Endpoint as FullEndpoint } from "./endpoints.generated.js";

type Endpoint = Pick<FullEndpoint, "path" | "params">;

// The website has a copy of this file (lib/mcp/shorten.ts). A change here belongs there too, and in both tests.

export interface Shortened {
  text: string;
  /** What was left out and how to get it. Missing when the answer fits. */
  note?: string;
}

const jsonLength = (value: unknown) => JSON.stringify(value).length;
const count = (n: number) => n.toLocaleString("en-US");
/** The commas between the entries, and the brackets around them. */
const frame = (entries: number) => 2 + Math.max(0, entries - 1);

/**
 * The answer with shorter lists and texts, so that its JSON is at most `max` characters, or null when that is not possible.
 *
 * One pass from the outside in. Each part gets some room and stays whole when it fits. Otherwise:
 * - an object keeps all its fields: the small ones whole, and the large ones share the room that is left;
 * - a list keeps its first whole items. When they fill less than half of the room, the next one is shortened to fit too,
 *   so that a giant item does not cost the rest of the answer. All items after it stay when they are small;
 * - a text keeps its start.
 */
function shortenTo(answer: unknown, max: number): unknown {
  /** How long a part is as JSON, and how short it can get: no text at all, and one item in each list. */
  const measured = new Map<object, { size: number; least: number }>();
  const measure = (value: unknown): { size: number; least: number } => {
    if (typeof value === "string") return { size: jsonLength(value), least: 2 };
    if (value === null || typeof value !== "object") return { size: jsonLength(value), least: jsonLength(value) };
    const known = measured.get(value);
    if (known) return known;
    const entries = Object.entries(value);
    let size = frame(entries.length);
    let least = size;
    entries.forEach(([key, entry], i) => {
      const inner = measure(entry);
      const name = Array.isArray(value) ? 0 : jsonLength(key) + 1;
      size += name + inner.size;
      if (!Array.isArray(value)) least += name + inner.least;
      else if (i === 0) least = 2 + inner.least;
    });
    measured.set(value, { size, least });
    return { size, least };
  };

  /** `room` is never less than the shortest the part can get, so there is always a result. */
  const fit = (value: unknown, room: number): { value: unknown; size: number } => {
    const { size } = measure(value);
    if (size <= room) return { value, size };
    if (typeof value === "string") return firstCharacters(value, room);
    return Array.isArray(value) ? firstItems(value, room) : allFields(value as Record<string, unknown>, room);
  };

  const firstCharacters = (text: string, room: number) => {
    let size = 2;
    let end = 0;
    // Going through a text this way gives whole characters, so an emoji (two units) is never split.
    for (const character of text) {
      const next = jsonLength(character) - 2;
      if (size + next > room) break;
      size += next;
      end += character.length;
    }
    return { value: text.slice(0, end), size };
  };

  const firstItems = (list: unknown[], room: number) => {
    let size = 2;
    let end = 0;
    let next = measure(list[0]);
    while (size + next.size <= room) {
      size += next.size + 1; // The comma after it: there is always another item, or the list would have fit.
      next = measure(list[++end]);
    }
    const kept = list.slice(0, end);
    const left = room - size;
    if (end > 0 && (size >= room / 2 || next.least > left)) return { value: kept, size: size - 1 };
    const others = measure(list).size - size - next.size;
    const keepOthers = others <= left / 2 && next.least + others <= left;
    const shorter = fit(list[end], keepOthers ? left - others : left);
    return { value: [...kept, shorter.value, ...(keepOthers ? list.slice(end + 1) : [])], size: size + shorter.size + (keepOthers ? others : 0) };
  };

  const allFields = (object: Record<string, unknown>, room: number) => {
    const fields = Object.entries(object).map(([key, value]) => ({ key, value, ...measure(value) }));
    let left = fields.reduce((sum, { key }) => sum - jsonLength(key) - 1, room - frame(fields.length));
    let leastForOthers = fields.reduce((sum, { least }) => sum + least, 0);
    const shorter = new Map<string, unknown>();
    // Smallest first: what a small field does not need goes to the larger ones.
    [...fields].sort((a, b) => a.size - b.size).forEach(({ key, value, least }, i) => {
      leastForOthers -= least;
      const share = Math.min(Math.floor(left / (fields.length - i)), left - leastForOthers);
      const result = fit(value, Math.max(share, least));
      shorter.set(key, result.value);
      left -= result.size;
    });
    // In the order they had.
    return { value: Object.fromEntries(fields.map(({ key }) => [key, shorter.get(key)])), size: room - left };
  };

  return measure(answer).least > max ? null : fit(answer, max).value;
}

/** A list or text of the answer that is shorter than it was. */
interface Cut {
  kind: "list" | "text";
  /** It belongs to one item of a list. */
  inItem: boolean;
  shown: number;
  total: number;
  /** The items that are complete: the last one shown can be shortened itself. */
  whole: number;
}

/** What is missing, read from the finished answer, so that the note can only name what is still there. */
function cutsIn(part: unknown, original: unknown, inItem = false): Cut[] {
  if (part === original || part === null || original === null) return [];
  if (typeof part === "string" && typeof original === "string") {
    return part.length < original.length ? [{ kind: "text", inItem, shown: part.length, total: original.length, whole: 0 }] : [];
  }
  if (typeof part !== "object" || typeof original !== "object") return [];
  const isList = Array.isArray(part) && Array.isArray(original);
  const inner = Object.entries(part).map(([key, value]) => cutsIn(value, (original as Record<string, unknown>)[key], inItem || isList));
  if (!isList || part.length === original.length) return inner.flat();
  const whole = part.length - (inner.at(-1)?.length ? 1 : 0);
  return [{ kind: "list", inItem, shown: part.length, total: original.length, whole }, ...inner.flat()];
}

/** True when the value is one the endpoint takes, by the pattern and the range ("1 to 100") it states. */
function accepts(param: Endpoint["params"][number], value: number): boolean {
  const range = /(\d+) to (\d+)/.exec(param.description);
  return value >= Number(range?.[1] ?? 0) && value <= Number(range?.[2] ?? Infinity) && (!param.pattern || new RegExp(param.pattern).test(String(value)));
}

/**
 * How to get the items left out of the endpoint's own list. The next page starts after the full page, so following it
 * would skip them without a word: only a smaller page, or an offset, reaches them. A value is named only when the
 * endpoint takes it.
 */
function howToGetTheRest(cuts: Cut[], endpoint: Endpoint, args: Record<string, unknown>): string {
  // A text, or a list inside an item, has no pages of its own.
  const lists = cuts.filter((cut) => cut.kind === "list" && !cut.inItem);
  const { params } = endpoint;
  const offset = params.find(({ name }) => name === "offset");
  const page = params.find(({ name, description }) => name === "page" || /(previous|earlier|last) (page|answer|response)/i.test(description));
  if (lists.length === 0 || !(offset ?? page)) return "";
  // "Per page" is a real page size. "To return" only trims a page of fixed size, and the next page would not know.
  const size = params.find(({ name, description }) => ["limit", "num", "results", "count"].includes(name) && /per page/i.test(description));
  const { whole } = lists[0];
  if (lists.length === 1 && whole > 0) {
    const from = Number.parseInt(String(args.offset), 10) || 0;
    if (size && offset) {
      // An offset can be bound to steps of the page size, so the smaller page has to divide it.
      let smaller = whole;
      while (from % smaller !== 0) smaller--;
      if (accepts(size, smaller)) return `For the rest, call again with \`${size.name}\` ${smaller} at the same \`offset\`, and go on from there.`;
    } else if (size && page && accepts(size, whole)) {
      return `For the rest, start from the first page with \`${size.name}\` ${whole} or less, then go on with \`${page.name}\`.`;
    } else if (!size && offset && accepts(offset, from + whole)) {
      return `For the rest, call again with \`offset\` ${from + whole}.`;
    }
  }
  return `The next page (\`${(page ?? offset)?.name}\`) does not bring back the items left out here.`;
}

/** Names three cuts at most, the ones inside items last. It never repeats a field name: those can come from a website. */
function noteFor(cuts: Cut[]): string {
  const outerFirst = [...cuts].sort((a, b) => Number(a.inItem) - Number(b.inItem));
  const named = outerFirst.slice(0, 3).map(({ kind, inItem, shown, total }) => `a ${kind}${inItem ? " inside an item" : ""} holds the first ${count(shown)} of ${count(total)} ${kind === "list" ? "items" : "characters"}`);
  const more = cuts.length - named.length;
  if (more > 0) named.push(more === 1 ? "1 more list or text is shortened too" : `${count(more)} more lists or texts are shortened too`);
  return [named.slice(0, -1).join(", "), named.at(-1)].filter(Boolean).join(", and ");
}

/**
 * The answer as text of at most `max` characters. A longer one is shortened inside, so that it stays valid JSON. What was
 * left out is said in a note next to it, never in the data. Text that is not JSON, or that is too long without lists or
 * texts to shorten, is cut where the room ends.
 */
export function shorten(raw: string, endpoint: Endpoint, args: Record<string, unknown>, max: number): Shortened {
  const full = `The \`scrapingrabbit\` command line and the REST API (GET ${endpoint.path}) return the full answer. Every new call that succeeds is charged again.`;
  let text = raw;
  try {
    const answer: unknown = JSON.parse(raw);
    if (answer) text = JSON.stringify(answer);
    if (text.length <= max) return { text };
    const shorter = shortenTo(answer, max);
    const result = JSON.stringify(shorter);
    // Under half of the room, too much would be lost: a part of the answer that cannot be shortened was left out whole.
    if (result.length >= max / 2) {
      const cuts = cutsIn(shorter, answer);
      const note = [`[Shortened to ${count(max)} characters: ${noteFor(cuts)}. Everything else is complete.`, howToGetTheRest(cuts, endpoint, args), `${full}]`].filter(Boolean).join(" ");
      return { text: result, note };
    }
  } catch {
    // Not JSON, or nested too deeply to go through: it can only be cut as text.
  }
  if (text.length <= max) return { text };
  const start = firstUnits(text, max);
  return { text: start, note: `[Cut after ${count(start.length)} of ${count(text.length)} characters, so the text above is not valid JSON. ${full}]` };
}

/** At most `max` characters from the start, one less when the cut would split a character of two units. */
export function firstUnits(text: string, max: number): string {
  return text.slice(0, /[\uD800-\uDBFF]/.test(text[max - 1] ?? "") ? max - 1 : max);
}
