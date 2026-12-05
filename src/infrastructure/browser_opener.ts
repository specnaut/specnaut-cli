// Opens a URL in the user's default browser (#353 device-flow auth). Injectable
// so the auth flow can be unit-tested without launching a real browser.

import * as windows from "@std/path/windows";
import type { SubprocessRunner } from "../application/ports.ts";
import { DenoSubprocessRunner } from "./deno_subprocess.ts";
import { spellingUnsafe } from "./git_path.ts";

export type BrowserOpener = (url: string) => Promise<void>;

/** An http(s) URL in plain characters: all a verification page needs (and `_open_url.sh`). */
export const PLAIN_URL = /^https?:\/\/[A-Za-z0-9._~:\[\]\/?#=&%+,-]+$/;

/**
 * What opens `url` on `os`, or null for anything but a plain http(s) URL: the
 * verification URL comes from the (semi-trusted) Cloud server, and file:// or a
 * custom scheme is not ours to open. A URL that does not open is still printed for
 * the user to copy. Only the normalized form is handed on. On Windows it goes to
 * the URL handler directly. The system's own launcher is named by its absolute
 * path (`systemRoot` is Windows' `SystemRoot`, none when not given); `xdg-open`, which has no fixed
 * place, is found as every program started by name is (`DenoSubprocessRunner`).
 */
export function browserCommand(
  os: string,
  url: string,
  systemRoot?: string,
): [string, string[]] | null {
  let href: string;
  try {
    href = new URL(url).href;
  } catch {
    return null;
  }
  if (!PLAIN_URL.test(href)) return null;
  if (os === "darwin") return ["/usr/bin/open", [href]];
  if (os !== "windows") return ["xdg-open", [href]];
  if (systemRoot === undefined || spellingUnsafe(systemRoot, "windows") !== undefined) return null;
  const rundll32 = windows.join(systemRoot, "System32", "rundll32.exe");
  return [rundll32, ["url.dll,FileProtocolHandler", href]];
}

/** Opens a URL with `runner`, on `os`; a launcher that is not there leaves the URL printed. */
export function browserOpener(runner: SubprocessRunner, os: string = Deno.build.os): BrowserOpener {
  return async (url: string) => {
    const launcher = browserCommand(os, url, Deno.env.get("SystemRoot"));
    if (!launcher) return;
    try {
      await runner.run(...launcher);
    } catch (err) {
      console.error(`warning: the browser could not be opened: ${(err as Error).message}`);
    }
  };
}

/** Platform launcher: `open` (macOS), the URL handler (Windows), `xdg-open` (Linux). */
export const openInBrowser: BrowserOpener = (url) => browserOpener(new DenoSubprocessRunner())(url);
