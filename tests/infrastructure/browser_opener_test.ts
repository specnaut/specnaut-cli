import { assertEquals } from "@std/assert";
import { join } from "@std/path";
import { browserCommand, browserOpener } from "../../src/infrastructure/browser_opener.ts";
import { DenoSubprocessRunner } from "../../src/infrastructure/deno_subprocess.ts";
import { withPath } from "../helpers/planted_git.ts";

const URL_ = "https://project.example.test/device?code=AB";
const ROOT = "C:\\Windows";

Deno.test("browserCommand: each platform's launcher, and the URL as one argument", () => {
  assertEquals(browserCommand("darwin", URL_), ["/usr/bin/open", [URL_]]);
  assertEquals(browserCommand("linux", URL_), ["xdg-open", [URL_]]);
  assertEquals(browserCommand("windows", URL_, ROOT), [
    "C:\\Windows\\System32\\rundll32.exe",
    ["url.dll,FileProtocolHandler", URL_],
  ]);
});

Deno.test("browserCommand: Windows' launcher is not started without an absolute SystemRoot", () => {
  for (const root of [undefined, "", "Windows", "C:Windows", "C:\\a\\..\\Windows"]) {
    assertEquals(browserCommand("windows", URL_, root), null, String(root));
  }
});

Deno.test({
  name: "xdg-open is found on the PATH, as every program started by name is",
  ignore: Deno.build.os === "windows",
  fn: async () => {
    const dir = await Deno.realPath(await Deno.makeTempDir({ prefix: "browser-opener-" }));
    try {
      const said = join(dir, "said");
      const script = `#!/bin/sh\nprintf '%s %s' "$0" "$1" >'${said}'\n`;
      await Deno.writeTextFile(join(dir, "xdg-open"), script, { mode: 0o755 });
      const open = browserOpener(new DenoSubprocessRunner({ tree: join(dir, "tree") }), "linux");
      await withPath([dir], () => open(URL_));
      assertEquals(await Deno.readTextFile(said), `${join(dir, "xdg-open")} ${URL_}`);
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});

Deno.test("browserCommand: the URL handed on is the normalized one", () => {
  for (const os of ["darwin", "linux", "windows"]) {
    const args = browserCommand(os, 'https://x.example.test/a b?q="c"', ROOT)?.[1] ?? [];
    assertEquals(args.at(-1), "https://x.example.test/a%20b?q=%22c%22", os);
    assertEquals(
      browserCommand(os, "https://x.example.test/`a`", ROOT)?.[1].at(-1),
      "https://x.example.test/%60a%60",
      os,
    );
  }
});

Deno.test("browserCommand: only a plain URL opens", () => {
  for (
    const url of [
      "https://x.example.test/$(a)",
      "https://x%22y.example.test/",
      "https://u:p@x.example.test/",
      "https://x.example.test/a;b|c",
      "https://x.example.test/a'b",
    ]
  ) {
    assertEquals(browserCommand("linux", url), null, url);
    assertEquals(browserCommand("windows", url, ROOT), null, url);
  }
  const fine = "https://x.example.test:8443/a-b_c.d/~e?code=AB-12&x=1%202&y=a+b,c#f";
  assertEquals(browserCommand("windows", fine, ROOT)?.[1].at(-1), fine);
});

Deno.test("browserCommand: only a well-formed http(s) URL opens", () => {
  for (const url of ["file:///etc/passwd", "custom://x", "javascript:alert(1)", "not a url", ""]) {
    assertEquals(browserCommand("linux", url), null, url);
  }
  assertEquals(browserCommand("linux", "http://x.example.test/")?.[0], "xdg-open");
});
