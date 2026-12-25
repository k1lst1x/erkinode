const URL_PATTERN = /https?:\/\/[^\s"'`<>\\\u0000-\u001f\u007f]+/gi;
const TRAILING_SIMPLE = /[.,;:!?]+$/;
const PAIRED_CLOSERS = new Map([
  [")", "("],
  ["]", "["],
  ["}", "{"],
]);
export const MAX_TERMINAL_URL_LENGTH = 4096;

function countChar(text, target) {
  let count = 0;
  for (let i = 0; i < text.length; i++) if (text[i] === target) count++;
  return count;
}

function trimTrailingPunctuation(raw) {
  let value = raw;
  while (value) {
    const stripped = value.replace(TRAILING_SIMPLE, "");
    if (stripped !== value) {
      value = stripped;
      continue;
    }
    const last = value[value.length - 1];
    const opener = PAIRED_CLOSERS.get(last);
    if (opener && countChar(value, last) > countChar(value, opener)) {
      value = value.slice(0, -1);
      continue;
    }
    break;
  }
  return value;
}

/**
 * Validate a terminal hyperlink before passing it to shell.openExternal.
 * Only http: and https: URLs with a valid hostname and no control chars pass.
 */
export function validateTerminalUrl(raw) {
  if (typeof raw !== "string") return null;
  if (!raw || raw.length > MAX_TERMINAL_URL_LENGTH) return null;
  if (/[\s\u0000-\u001f\u007f]/.test(raw)) return null;
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    return null;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
  if (!parsed.hostname) return null;
  return parsed.href;
}

/**
 * Locate safe http(s) URLs in a line of plain terminal text.
 * Returns { start, end, text, href } with 0-based character offsets.
 */
export function findTerminalLinks(text) {
  if (typeof text !== "string" || !text.includes("://")) return [];
  const matches = [];
  URL_PATTERN.lastIndex = 0;
  let match;
  while ((match = URL_PATTERN.exec(text)) !== null) {
    const candidate = trimTrailingPunctuation(match[0]);
    if (!candidate) continue;
    const href = validateTerminalUrl(candidate);
    if (!href) continue;
    matches.push({
      start: match.index,
      end: match.index + candidate.length,
      text: candidate,
      href,
    });
  }
  return matches;
}
