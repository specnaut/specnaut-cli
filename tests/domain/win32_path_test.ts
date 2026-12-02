import { assertEquals } from "@std/assert";
import {
  foldersHeld,
  holdsShortName,
  shortExtensions,
  shortSegments,
  win32Fold,
} from "../../src/domain/win32_path.ts";
import { win32Name } from "../../src/domain/tree_names.ts";
import type { NamedKind } from "../../src/domain/path_index.ts";

/**
 * A path as Win32 opens it: each name without a stream suffix or trailing dots and spaces, in one
 * letter case; and whether one of its names is shaped like an 8.3 short name.
 */

Deno.test("a name is read without its stream suffix, trailing dots and spaces, case folded", () => {
  assertEquals(
    ["AGENTS.md::$DATA", "AGENTS.md:notes", ".Claude.", ".claude ", ".claude. ::$DATA", "x.md"]
      .map(win32Name),
    ["agents.md", "agents.md", ".claude", ".claude", ".claude", "x.md"],
  );
});

Deno.test("a path is folded name by name", () => {
  assertEquals(win32Fold(".claude./Settings.json::$DATA"), ".claude/settings.json");
  assertEquals(win32Fold("docs /constitution.md:x"), "docs/constitution.md");
});

Deno.test("a name shaped like an 8.3 short name is told apart, anywhere in the path", () => {
  const shaped = [
    "CLAUDE~1/settings.json",
    ".claude/SETTIN~1.JSO",
    "src/gitatt~1",
    "a~12/x",
    "docs/CONSTI~1.MD.",
    "CODEX~1::$DATA/config.toml",
  ];
  for (const path of shaped) assertEquals(holdsShortName(path), true, path);
  const plain = ["notes~/x.md", "LONGNAME~1/x", "a~b/x", "~1/x", "x/a.b~1", "x/AB~1.ABCD", "a~"];
  for (const path of plain) assertEquals(holdsShortName(path), false, path);
});

Deno.test("a short-name segment is read after Win32's reading of its name", () => {
  assertEquals(shortSegments("CLAUDE~1 /settings.json"), [
    { folder: "", prefix: "", ext: "", leaf: false },
  ]);
  assertEquals(shortSegments("Data./AGENTS~1.MD:x"), [
    { folder: "Data.", prefix: "data", ext: "md", leaf: true },
  ]);
  assertEquals(shortSegments("docs/constitution.md"), []);
});

Deno.test("a short name carries its long name's last extension, cut to three, or none", () => {
  const read = ["settings.json", "AGENTS.md", ".mcp.json", "skills", ".claude", "a.b.TOML"]
    .map(shortExtensions);
  assertEquals(read, [["jso"], ["md"], ["jso"], [""], ["", "cla"], ["tom"]]);
});

Deno.test("a short name's folders are held only with the same names and kinds on both sides", () => {
  const names = (...l: [string, NamedKind["kind"]][]) => l.map(([name, kind]) => ({ name, kind }));
  const at = (head: NamedKind[], tip: NamedKind[]) => ({
    head: new Map([["data", head]]),
    tip: new Map([["data", tip]]),
  });
  const same = names(["AGENTS~1.MD", "blob"], ["notes", "tree"]);
  assertEquals(foldersHeld("data/AGENTS~1.MD", at(same, [...same].reverse())), true);
  assertEquals(foldersHeld("data/AGENTS~1.MD", at(same, same.slice(0, 1))), false);
  const kinds = names(["AGENTS~1.MD", "blob"], ["notes", "blob"]);
  assertEquals(foldersHeld("data/AGENTS~1.MD", at(same, kinds)), false);
  const none = { head: new Map(), tip: new Map() };
  assertEquals(foldersHeld("data/AGENTS~1.MD", none), false);
  assertEquals(foldersHeld("docs/constitution.md", none), true);
});
