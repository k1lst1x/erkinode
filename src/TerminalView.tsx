import { t as translate } from "./i18n";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { SearchAddon } from "@xterm/addon-search";
import {
  Clipboard,
  ClipboardPaste,
  Eraser,
  ExternalLink,
  Files,
  KeyRound,
  LogOut,
  Search,
  TextCursorInput,
  X,
} from "lucide-react";
import { findTerminalLinks } from "../shared/terminal-links.js";
import type { Session, Snippet } from "./types";

const isMac =
  typeof navigator !== "undefined" &&
  /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent);

function countPasteLines(text: string) {
  const trimmed = text.replace(/[\r\n]+$/, "");
  return trimmed ? trimmed.split(/\r\n|\r|\n/).length : 0;
}

function collectWrappedLine(term: Terminal, bufferLineNumber: number) {
  const buffer = term.buffer.active;
  const targetRow = bufferLineNumber - 1;
  if (targetRow < 0 || targetRow >= buffer.length) return null;
  let startRow = targetRow;
  let steps = 0;
  while (startRow > 0 && steps < 10 && buffer.getLine(startRow)?.isWrapped) {
    startRow -= 1;
    steps += 1;
  }
  let endRow = targetRow;
  steps = 0;
  while (
    endRow + 1 < buffer.length &&
    steps < 10 &&
    buffer.getLine(endRow + 1)?.isWrapped
  ) {
    endRow += 1;
    steps += 1;
  }
  let text = "";
  const cellPositions: { x: number; y: number }[] = [];
  for (let row = startRow; row <= endRow; row += 1) {
    const line = buffer.getLine(row);
    if (!line) continue;
    const isLast = row === endRow;
    const maxCol = line.length;
    let rowText = "";
    const rowCells: { x: number; y: number }[] = [];
    for (let col = 0; col < maxCol; col += 1) {
      const cell = line.getCell(col);
      if (!cell) continue;
      const width = cell.getWidth();
      if (width === 0) continue;
      const chars = cell.getChars() || " ";
      rowText += chars;
      for (let i = 0; i < chars.length; i += 1) {
        rowCells.push({ x: col + 1, y: row + 1 });
      }
    }
    if (isLast) {
      const trimmed = rowText.replace(/\s+$/, "");
      rowCells.length = trimmed.length;
      rowText = trimmed;
    }
    text += rowText;
    for (const pos of rowCells) cellPositions.push(pos);
  }
  return { text, cellPositions };
}

export default function TerminalView({
  session,
  visible,
  fontSize,
  onError,
  snippets,
  onOpenSftp,
  onDisconnect,
}: {
  session: Session;
  visible: boolean;
  fontSize: number;
  onError: (s: string) => void;
  snippets: Snippet[];
  onOpenSftp: () => void;
  onDisconnect: () => void;
}) {
  const el = useRef<HTMLDivElement>(null),
    terminal = useRef<Terminal | null>(null),
    fit = useRef<FitAddon | null>(null),
    search = useRef<SearchAddon | null>(null),
    menuRef = useRef<HTMLDivElement>(null),
    noticeTimer = useRef<number | null>(null),
    inputQueue = useRef<Promise<void>>(Promise.resolve()),
    pendingPaste = useRef<{
      resolve: (sawText: boolean) => void;
      timer: number;
    } | null>(null);
  const [searching, setSearching] = useState(false),
    [query, setQuery] = useState(""),
    [sudoPasswordRequested, setSudoPasswordRequested] = useState(false),
    [pasteConfirm, setPasteConfirm] = useState<{
      text: string;
      lines: number;
    } | null>(null),
    [linkHint, setLinkHint] = useState<string>(""),
    [menu, setMenu] = useState<{
      x: number;
      y: number;
      selection?: string;
      snippets?: boolean;
    } | null>(null),
    [notice, setNotice] = useState("");
  const errors = useRef(onError);
  errors.current = onError;
  const status = useRef(session.status);
  status.current = session.status;

  const showNotice = (message: string) => {
    setNotice(message);
    if (noticeTimer.current !== null) window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => {
      setNotice("");
      noticeTimer.current = null;
    }, 1800);
  };
  const copySelection = async (textOverride?: string) => {
    const text = textOverride ?? (terminal.current?.getSelection() || "");
    if (!text) return;
    let copied = false;
    try {
      await window.erkinode.invoke("clipboard:write-text", text);
      copied = true;
    } catch {}
    if (!copied && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        copied = true;
      } catch {}
    }
    if (copied) {
      showNotice(translate("Text copied"));
    } else {
      errors.current(translate("Could not copy text to the clipboard."));
    }
  };
  const sendInput = (data: string) => {
    const maxUnits = 16384; // Stay under backend 64 KiB UTF-8 chunk limit.
    const chunks: string[] = [];
    for (let offset = 0; offset < data.length; ) {
      let end = Math.min(offset + maxUnits, data.length);
      const tail = data.charCodeAt(end - 1);
      if (end < data.length && tail >= 0xd800 && tail <= 0xdbff) end -= 1;
      if (end <= offset) end = Math.min(offset + 2, data.length);
      chunks.push(data.slice(offset, end));
      offset = end;
    }
    inputQueue.current = inputQueue.current.then(async () => {
      for (const chunk of chunks) {
        if (status.current !== "ready") break;
        try {
          await window.erkinode.invoke("session:input", {
            id: session.id,
            data: chunk,
          });
        } catch (e) {
          errors.current((e as Error).message);
          break;
        }
      }
    });
  };
  const pasteText = (input: unknown, announce = true) => {
    if (status.current !== "ready") return;
    const text = typeof input === "string" ? input : String(input ?? "");
    if (!text) return;
    if (terminal.current) {
      try {
        terminal.current.focus();
        terminal.current.paste(text);
      } catch {
        const isBracketed = Boolean(terminal.current.modes?.bracketedPasteMode);
        const normalized = text.replace(/\r?\n/g, "\r");
        const data = isBracketed
          ? `\x1b[200~${normalized}\x1b[201~`
          : normalized;
        sendInput(data);
      }
    } else {
      sendInput(text.replace(/\r?\n/g, "\r"));
    }
    requestAnimationFrame(() => {
      terminal.current?.focus();
    });
    if (announce) showNotice(translate("Text pasted"));
  };
  const settlePendingPaste = (sawText: boolean) => {
    const pending = pendingPaste.current;
    if (!pending) return;
    pendingPaste.current = null;
    window.clearTimeout(pending.timer);
    pending.resolve(sawText);
  };
  const pasteClipboard = async () => {
    if (status.current !== "ready") return;
    terminal.current?.focus();
    const waitForPaste = new Promise<boolean>((resolve) => {
      settlePendingPaste(false);
      const timer = window.setTimeout(() => settlePendingPaste(false), 400);
      pendingPaste.current = { resolve, timer };
    });
    try {
      const triggered = await window.erkinode.invoke<boolean>(
        "clipboard:paste-native",
      );
      if (!triggered) {
        settlePendingPaste(false);
        return;
      }
    } catch (error) {
      settlePendingPaste(false);
      errors.current((error as Error).message);
      return;
    }
    const sawText = await waitForPaste;
    if (!sawText) {
      showNotice(translate("Clipboard is empty"));
    }
  };

  useEffect(() => {
    const term = new Terminal({
      cursorBlink: true,
      cursorStyle: "bar",
      fontFamily: '"SFMono-Regular", Menlo, Consolas, monospace',
      fontSize,
      scrollback: 10000,
      allowProposedApi: false,
      theme: {
        background: "#101416",
        foreground: "#d5e1de",
        cursor: "#a1e8ce",
        selectionBackground: "#365d55",
        black: "#1a2426",
        red: "#ef898c",
        green: "#a1e8ce",
        yellow: "#edd49a",
        blue: "#8db9f2",
        magenta: "#baa8f0",
        cyan: "#94dce0",
        white: "#d5e1de",
      },
    });
    const fitAddon = new FitAddon(),
      searchAddon = new SearchAddon();
    term.loadAddon(fitAddon);
    term.loadAddon(searchAddon);
    const container = el.current!;
    term.open(container);
    terminal.current = term;
    fit.current = fitAddon;
    search.current = searchAddon;
    const handlePasteEvent = (event: ClipboardEvent) => {
      if (status.current !== "ready") {
        event.preventDefault();
        event.stopPropagation();
        settlePendingPaste(false);
        return;
      }
      const text = event.clipboardData?.getData("text/plain") || "";
      settlePendingPaste(text.length > 0);
      if (!text) return;
      if (text.length > 2_000_000) {
        event.preventDefault();
        event.stopPropagation();
        errors.current(translate("Clipboard text is too large"));
        return;
      }
      const lines = countPasteLines(text);
      if (lines > 1 && !term.modes.bracketedPasteMode) {
        event.preventDefault();
        event.stopPropagation();
        setPasteConfirm({ text, lines });
        return;
      }
      showNotice(translate("Text pasted"));
    };
    container.addEventListener("paste", handlePasteEvent, true);
    const linkProvider = term.registerLinkProvider({
      provideLinks(bufferLineNumber, callback) {
        const collected = collectWrappedLine(term, bufferLineNumber);
        if (!collected || !collected.text) {
          callback(undefined);
          return;
        }
        const matches = findTerminalLinks(collected.text);
        if (!matches.length) {
          callback(undefined);
          return;
        }
        const links = matches
          .map((match) => {
            const start = collected.cellPositions[match.start];
            const end = collected.cellPositions[match.end - 1];
            if (!start || !end) return null;
            return {
              range: { start, end },
              text: match.href,
              decorations: { pointerCursor: true, underline: true },
              hover: () => setLinkHint(match.href),
              leave: () =>
                setLinkHint((current) =>
                  current === match.href ? "" : current,
                ),
              activate: (event: MouseEvent) => {
                const openModifier = isMac ? event.metaKey : event.ctrlKey;
                if (!openModifier) return;
                window.erkinode
                  .invoke("terminal:open-url", match.href)
                  .catch((error) => errors.current(error.message));
              },
            };
          })
          .filter((link): link is NonNullable<typeof link> => Boolean(link));
        callback(links.length ? links : undefined);
      },
    });
    term.attachCustomKeyEventHandler((event) => {
      if (
        event.type === "keydown" &&
        (event.metaKey ||
          (event.ctrlKey && (event.shiftKey || event.altKey))) &&
        event.key.toLowerCase() === "t"
      )
        return false;
      if (
        (event.metaKey || event.ctrlKey) &&
        event.key === "f" &&
        event.type === "keydown"
      ) {
        setSearching(true);
        return false;
      }
      if (
        event.metaKey &&
        event.key.toLowerCase() === "k" &&
        event.type === "keydown"
      ) {
        event.preventDefault();
        event.stopPropagation();
        term.clear();
        return false;
      }
      if (
        event.type === "keydown" &&
        ((event.metaKey && !event.ctrlKey && event.key.toLowerCase() === "c") ||
          (event.ctrlKey && event.shiftKey && event.key.toLowerCase() === "c"))
      ) {
        if (term.hasSelection()) {
          void copySelection(term.getSelection());
          return false;
        }
        if (event.metaKey) return false;
      }
      if (
        event.type === "keydown" &&
        event.ctrlKey &&
        event.shiftKey &&
        event.key.toLowerCase() === "v"
      ) {
        void pasteClipboard();
        return false;
      }
      return true;
    });
    const input = term.onData((data) => {
      if (status.current !== "ready") return;
      sendInput(data);
    });
    const resize = term.onResize(({ cols, rows }) => {
      window.erkinode
        .invoke("session:resize", { id: session.id, cols, rows })
        .catch(() => {});
    });
    const off = window.erkinode.onEvent((event) => {
      if (event.sessionId !== session.id) return;
      if (event.type === "data" && event.data)
        term.write(event.data, () =>
          window.erkinode.ack(session.id, event.bytes || 0),
        );
      if (event.type === "sudo-password-request")
        setSudoPasswordRequested(true);
      if (event.type === "sudo-password-dismissed")
        setSudoPasswordRequested(false);
      if (event.type === "shell-closed")
        term.writeln(
          "\r\n\x1b[90m[" +
            translate("Shell exited. Close the tab or reconnect.") +
            "]\x1b[0m",
        );
      if (event.type === "status" && event.status === "closed")
        term.writeln(
          "\r\n\x1b[90m[" +
            translate(
              session.kind === "local"
                ? "Local terminal closed"
                : "Connection closed",
            ) +
            "]\x1b[0m",
        );
    });
    const observer = new ResizeObserver(() => {
      if (el.current?.clientWidth) {
        try {
          fitAddon.fit();
        } catch {}
      }
    });
    observer.observe(el.current!);
    return () => {
      container.removeEventListener("paste", handlePasteEvent, true);
      settlePendingPaste(false);
      if (noticeTimer.current !== null) {
        window.clearTimeout(noticeTimer.current);
        noticeTimer.current = null;
      }
      linkProvider.dispose();
      off();
      input.dispose();
      resize.dispose();
      observer.disconnect();
      term.dispose();
      terminal.current = null;
    };
  }, [session.id]);
  useEffect(() => {
    if (session.status === "ready" && session.mode === "terminal") {
      try {
        fit.current?.fit();
      } catch {}
      window.erkinode
        .invoke("session:shell", {
          id: session.id,
          cols: terminal.current?.cols,
          rows: terminal.current?.rows,
        })
        .catch((e) => errors.current(e.message));
    }
  }, [session.status, session.mode, session.id]);
  useEffect(() => {
    if (terminal.current) terminal.current.options.fontSize = fontSize;
    if (visible) {
      requestAnimationFrame(() => {
        try {
          fit.current?.fit();
          terminal.current?.focus();
        } catch {}
      });
    }
  }, [visible, fontSize]);
  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!menu || !el) return;
    const rect = el.getBoundingClientRect();
    const maxLeft = Math.max(8, window.innerWidth - rect.width - 8);
    const maxTop = Math.max(8, window.innerHeight - rect.height - 8);
    const nextX = Math.max(8, Math.min(menu.x, maxLeft));
    const nextY = Math.max(8, Math.min(menu.y, maxTop));
    if (nextX !== menu.x || nextY !== menu.y) {
      el.style.left = `${nextX}px`;
      el.style.top = `${nextY}px`;
    }
  }, [menu, snippets.length]);
  useEffect(() => {
    if (!menu && !pasteConfirm) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (!menu) return;
      if (
        menuRef.current &&
        (menuRef.current === event.target ||
          menuRef.current.contains(event.target as Node))
      ) {
        return;
      }
      setMenu(null);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (menu) {
        event.preventDefault();
        event.stopPropagation();
        setMenu(null);
        terminal.current?.focus();
        return;
      }
      if (pasteConfirm) {
        event.preventDefault();
        event.stopPropagation();
        setPasteConfirm(null);
        terminal.current?.focus();
      }
    };
    window.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("keydown", escape, true);
    return () => {
      window.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("keydown", escape, true);
    };
  }, [menu, pasteConfirm]);
  return (
    <div
      className="terminal-view"
      onMouseDown={(event) => {
        if (event.button === 1) event.preventDefault();
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        const selection = terminal.current?.getSelection() || "";
        setMenu({
          x: Math.max(8, Math.min(event.clientX, window.innerWidth - 252)),
          y: Math.max(8, Math.min(event.clientY, window.innerHeight - 310)),
          selection,
        });
      }}
      onAuxClick={(event) => {
        if (event.button !== 1) return;
        if (menuRef.current?.contains(event.target as Node)) return;
        event.preventDefault();
        const selection = terminal.current?.getSelection() || "";
        setMenu({
          x: Math.max(8, Math.min(event.clientX, window.innerWidth - 252)),
          y: Math.max(8, Math.min(event.clientY, window.innerHeight - 310)),
          selection,
        });
      }}
    >
      <div className="terminal" ref={el} />
      {searching && (
        <div className="terminal-search">
          <Search size={15} />
          <input
            autoFocus
            aria-label={translate("Search terminal")}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              search.current?.findNext(e.target.value);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") search.current?.findNext(query);
              if (e.key === "Escape") setSearching(false);
            }}
          />
          <button
            onClick={() => setSearching(false)}
            aria-label={translate("Close search")}
          >
            <X size={16} />
          </button>
        </div>
      )}
      {sudoPasswordRequested && (
        <div className="sudo-password-offer" role="status">
          <KeyRound size={17} aria-hidden="true" />
          <div>
            <strong>{translate("sudo is requesting a password")}</strong>
            <small>
              {translate(
                "Use the SSH password for this connection, or enter it manually in the terminal.",
              )}
            </small>
          </div>
          <button
            className="primary"
            onClick={() => {
              window.erkinode
                .invoke("session:sudo-password", session.id)
                .catch((e) => errors.current(e.message));
            }}
          >
            {translate("Use SSH password")}
          </button>
          <button
            onClick={() => {
              setSudoPasswordRequested(false);
              window.erkinode
                .invoke("session:sudo-password-dismiss", session.id)
                .catch(() => {});
              terminal.current?.focus();
            }}
          >
            {translate("Enter manually")}
          </button>
        </div>
      )}
      {menu && (
        <div
          ref={menuRef}
          className="terminal-context-menu"
          style={{ left: menu.x, top: menu.y }}
          role="menu"
          onPointerDown={(event) => event.stopPropagation()}
          onMouseDown={(event) => event.stopPropagation()}
        >
          {menu.snippets ? (
            <div className="terminal-menu-group">
              <button
                className="terminal-menu-item"
                onClick={() => setMenu({ ...menu, snippets: false })}
              >
                <span className="terminal-menu-icon">←</span>
                <span className="terminal-menu-label">{translate("Back")}</span>
              </button>
              <div className="terminal-menu-divider" />
              {snippets.length ? (
                snippets.map((snippet) => (
                  <button
                    key={snippet.id}
                    className="terminal-menu-item"
                    disabled={session.status !== "ready"}
                    onClick={() => {
                      pasteText(snippet.command);
                      setMenu(null);
                    }}
                  >
                    <span className="terminal-menu-icon">
                      <TextCursorInput size={14} />
                    </span>
                    <span className="terminal-menu-label">{snippet.name}</span>
                  </button>
                ))
              ) : (
                <div className="terminal-menu-empty">
                  {translate("No snippets yet")}
                </div>
              )}
            </div>
          ) : (
            <div className="terminal-menu-group">
              <button
                className="terminal-menu-item"
                disabled={!menu.selection && !terminal.current?.hasSelection()}
                onClick={() => {
                  void copySelection(menu.selection);
                  setMenu(null);
                }}
              >
                <span className="terminal-menu-icon">
                  <Clipboard size={14} />
                </span>
                <span className="terminal-menu-label">{translate("Copy")}</span>
                <span className="terminal-menu-shortcut">
                  {isMac ? "⌘C" : "Ctrl+Shift+C"}
                </span>
              </button>
              <button
                className="terminal-menu-item"
                disabled={session.status !== "ready"}
                onClick={() => {
                  void pasteClipboard();
                  setMenu(null);
                }}
              >
                <span className="terminal-menu-icon">
                  <ClipboardPaste size={14} />
                </span>
                <span className="terminal-menu-label">
                  {translate("Paste")}
                </span>
                <span className="terminal-menu-shortcut">
                  {isMac ? "⌘V" : "Ctrl+Shift+V"}
                </span>
              </button>
              <button
                className="terminal-menu-item"
                onClick={() => {
                  setSearching(true);
                  setMenu(null);
                }}
              >
                <span className="terminal-menu-icon">
                  <Search size={14} />
                </span>
                <span className="terminal-menu-label">
                  {translate("Search")}
                </span>
                <span className="terminal-menu-shortcut">
                  {isMac ? "⌘F" : "Ctrl+F"}
                </span>
              </button>
              <button
                className="terminal-menu-item"
                disabled={session.status !== "ready"}
                onClick={() => setMenu({ ...menu, snippets: true })}
              >
                <span className="terminal-menu-icon">
                  <TextCursorInput size={14} />
                </span>
                <span className="terminal-menu-label">
                  {translate("Insert snippet")}
                </span>
                <span className="terminal-menu-arrow">›</span>
              </button>
              <div className="terminal-menu-divider" />
              <button
                className="terminal-menu-item"
                onClick={() => {
                  terminal.current?.clear();
                  terminal.current?.focus();
                  setMenu(null);
                }}
              >
                <span className="terminal-menu-icon">
                  <Eraser size={14} />
                </span>
                <span className="terminal-menu-label">
                  {translate("Clear terminal")}
                </span>
                <span className="terminal-menu-shortcut">
                  {isMac ? "⌘K" : "Ctrl+L"}
                </span>
              </button>
              {session.kind !== "local" && (
                <button
                  className="terminal-menu-item"
                  disabled={session.status !== "ready"}
                  onClick={() => {
                    onOpenSftp();
                    setMenu(null);
                  }}
                >
                  <span className="terminal-menu-icon">
                    <Files size={14} />
                  </span>
                  <span className="terminal-menu-label">
                    {translate("Open SFTP")}
                  </span>
                </button>
              )}
              <div className="terminal-menu-divider" />
              <button
                className="terminal-menu-item danger"
                onClick={() => {
                  onDisconnect();
                  setMenu(null);
                }}
              >
                <span className="terminal-menu-icon">
                  <LogOut size={14} />
                </span>
                <span className="terminal-menu-label">
                  {translate("Disconnect")}
                </span>
              </button>
            </div>
          )}
        </div>
      )}
      {linkHint && !menu && !pasteConfirm && (
        <div className="terminal-link-hint" role="status">
          <ExternalLink size={13} aria-hidden="true" />
          <span>
            {translate(
              isMac
                ? "Cmd+Click to open {{url}}"
                : "Ctrl+Click to open {{url}}",
              {
                url:
                  linkHint.length > 56
                    ? `${linkHint.slice(0, 53)}…`
                    : linkHint,
              },
            )}
          </span>
        </div>
      )}
      {pasteConfirm && (
        <div className="sudo-password-offer terminal-paste-confirm" role="alertdialog" aria-modal="true">
          <ClipboardPaste size={17} aria-hidden="true" />
          <div>
            <strong>
              {translate("Paste {{count}} lines into the terminal?", {
                count: pasteConfirm.lines,
              })}
            </strong>
            <small>
              {translate("Pasted text may run commands immediately.")}
            </small>
          </div>
          <button
            className="primary"
            onClick={() => {
              const text = pasteConfirm.text;
              setPasteConfirm(null);
              pasteText(text);
            }}
          >
            {translate("Paste")}
          </button>
          <button
            onClick={() => {
              setPasteConfirm(null);
              terminal.current?.focus();
            }}
          >
            {translate("Cancel")}
          </button>
        </div>
      )}
      {notice && (
        <div className="terminal-action-notice" role="status">
          {notice}
        </div>
      )}
    </div>
  );
}
