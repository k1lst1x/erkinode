import assert from "node:assert/strict";
import test from "node:test";
import {
  findTerminalLinks,
  validateTerminalUrl,
  MAX_TERMINAL_URL_LENGTH,
} from "../shared/terminal-links.js";

test("findTerminalLinks matches standard dev-server and web URLs", () => {
  const sample =
    "Starting development server at http://127.0.0.1:8000/ and docs at https://localhost:3000/api?a=1&b=2#top";
  const links = findTerminalLinks(sample);
  assert.deepEqual(
    links.map((link) => ({
      text: link.text,
      href: link.href,
      slice: sample.slice(link.start, link.end),
    })),
    [
      {
        text: "http://127.0.0.1:8000/",
        href: "http://127.0.0.1:8000/",
        slice: "http://127.0.0.1:8000/",
      },
      {
        text: "https://localhost:3000/api?a=1&b=2#top",
        href: "https://localhost:3000/api?a=1&b=2#top",
        slice: "https://localhost:3000/api?a=1&b=2#top",
      },
    ],
  );
});

test("findTerminalLinks handles IPv6, trailing punctuation, quotes, and balanced parentheses", () => {
  const line =
    'See (https://en.wikipedia.org/wiki/SSH_(protocol)), "http://[::1]:8080/health.", and https://example.com/ok!';
  const links = findTerminalLinks(line).map((link) => link.text);
  assert.deepEqual(links, [
    "https://en.wikipedia.org/wiki/SSH_(protocol)",
    "http://[::1]:8080/health",
    "https://example.com/ok",
  ]);
});

test("findTerminalLinks ignores unsafe schemes and malformed values", () => {
  const line =
    "javascript:alert(1) file:///etc/passwd data:text/html,hi ftp://example.com/a ssh://user@host http:// http://[::1";
  assert.deepEqual(findTerminalLinks(line), []);
});

test("validateTerminalUrl rejects control chars, whitespace, non-strings, and oversized URLs", () => {
  assert.equal(validateTerminalUrl("https://example.com/path"), "https://example.com/path");
  assert.equal(validateTerminalUrl("http://127.0.0.1:8000/"), "http://127.0.0.1:8000/");
  assert.equal(validateTerminalUrl("file:///Users/demo/secret"), null);
  assert.equal(validateTerminalUrl("javascript:alert(1)"), null);
  assert.equal(validateTerminalUrl("mailto:test@example.com"), null);
  assert.equal(validateTerminalUrl("https://example.com/a\nb"), null);
  assert.equal(validateTerminalUrl("https://example.com/a b"), null);
  assert.equal(validateTerminalUrl("https://example.com/\x1b]0;title\x07"), null);
  assert.equal(validateTerminalUrl(null), null);
  assert.equal(validateTerminalUrl(123), null);
  assert.equal(
    validateTerminalUrl(`https://example.com/${"a".repeat(MAX_TERMINAL_URL_LENGTH)}`),
    null,
  );
});
