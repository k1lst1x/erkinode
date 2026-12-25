export type TerminalLinkMatch = {
  start: number;
  end: number;
  text: string;
  href: string;
};

export const MAX_TERMINAL_URL_LENGTH: number;
export function validateTerminalUrl(raw: unknown): string | null;
export function findTerminalLinks(text: string): TerminalLinkMatch[];
