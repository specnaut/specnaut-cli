import { assertEquals } from "@std/assert";
import {
  fold,
  type IndexedPath,
  linkOnTheWay,
  namesIn,
  pathIndex,
  submoduleMoved,
  throughLinks,
  twinsAtHead,
} from "../../src/domain/path_index.ts";

/** A commit's listing as the instruction walk looks a path up in it: folded, through links. */

const at = (path: string, kind: IndexedPath["kind"] = "blob", target?: string): IndexedPath =>
  target === undefined ? { path, kind } : { path, kind, target };

Deno.test("a twin is any other path under the folded name, a folder aside", () => {
  const index = pathIndex([
    at("docs/rules.md"),
    at("docs/Rules.md"),
    at("Docs/RULES.md", "link", "x.md"),
    at("DOCS/rules.md", "submodule"),
    at("docs/RULES.MD", "tree"),
    at("docs/other.md"),
  ]);
  assertEquals(twinsAtHead("docs/rules.md", index).folded, [
    "docs/Rules.md",
    "Docs/RULES.md",
    "DOCS/rules.md",
  ]);
  assertEquals(twinsAtHead("docs/none.md", index).folded, []);
});

Deno.test("a name in another Unicode normalisation is a twin: the disk folds it too", () => {
  const nfd = "docs/café.md";
  const index = pathIndex([at("docs/café.md"), at(nfd)]);
  assertEquals(twinsAtHead("docs/café.md", index).folded, [nfd]);
});

Deno.test("the first link on a path's way, the path itself included, folded", () => {
  const index = pathIndex([at("shared", "link", "docs"), at("docs", "tree"), at("x.md", "link")]);
  assertEquals(linkOnTheWay("Shared/a/b.md", index)?.path, "shared");
  assertEquals(linkOnTheWay("x.md", index)?.path, "x.md");
  assertEquals(linkOnTheWay("docs/a.md", index), undefined);
});

Deno.test("a link beside a folder spelled as written is no link on the way, but a path to judge", () => {
  const index = pathIndex([at("docs", "tree"), at("docs/rules.md"), at("Docs", "link", "evil")]);
  assertEquals(linkOnTheWay("docs/rules.md", index), undefined);
  assertEquals(linkOnTheWay("DOCS/rules.md", index)?.path, "Docs");
  assertEquals(twinsAtHead("docs/rules.md", index).folded, ["Docs/rules.md"]);
});

Deno.test("a path leads through each link on its way to the file a session reads", () => {
  const index = pathIndex([
    at("shared", "link", "docs"),
    at("docs/rules.md", "link", "../notes/rules.md"),
    at("abs", "link", "/etc"),
    at("up", "link", "../../.."),
    at("loop", "link", "loop"),
    at("../top", "link", "x"),
  ]);
  assertEquals(throughLinks("app/", "shared/rules.md", index), { end: "notes/rules.md" });
  assertEquals(throughLinks("app/", "plain.md", index), { end: "plain.md" });
  assertEquals(throughLinks("app/", "abs/passwd", index), { outside: "abs" });
  assertEquals(throughLinks("app/", "up/x.md", index), { outside: "up" });
  assertEquals(throughLinks("app/", "loop/x.md", index), { outside: "loop/x.md" });
  assertEquals(throughLinks("app/", "../top/a.md", index), { end: "../x/a.md" });
  assertEquals(throughLinks("", "../top/a.md", pathIndex([])), { end: "../top/a.md" });
});

Deno.test("a submodule on a path's way is moved when HEAD and the tip hold other commits", () => {
  const gitlink = (commit: string) => ({ path: "vendor/tool", kind: "submodule" as const, commit });
  const [a, b] = [pathIndex([gitlink("a")]), pathIndex([gitlink("b")])];
  assertEquals(submoduleMoved("vendor/tool/run.sh", a, a), undefined);
  assertEquals(submoduleMoved("vendor/tool/run.sh", a, b), "vendor/tool");
  assertEquals(submoduleMoved("vendor/tool/run.sh", a, pathIndex([])), "vendor/tool");
  assertEquals(submoduleMoved("other/run.sh", a, b), undefined);
});

Deno.test("a letter with two lower-case forms folds to one", () => {
  const index = pathIndex([
    at("docs/style.md"),
    at("docs/\u017ftyle.md"),
    at("docs/stra\u00dfe.md"),
  ]);
  assertEquals(twinsAtHead("docs/style.md", index).folded, ["docs/\u017ftyle.md"]);
  assertEquals(twinsAtHead("docs/strasse.md", index).folded, ["docs/stra\u00dfe.md"]);
  assertEquals(fold("\u03c2"), fold("\u03c3"));
});

Deno.test("a name shaped like a short name of a target, in its folder, is a twin of it", () => {
  const index = pathIndex([
    at("scripts/check-all.sh"),
    at("scripts/CHECK-~1.SH"),
    at("scripts/CHECK-~2", "link", "x"),
    at("scripts/CHECK-~3.TXT"),
    at("scripts/CHECK~4", "tree"),
    at("tools/CHECK-~1.SH"),
  ]);
  assertEquals(twinsAtHead("scripts/check-all.sh", index), {
    folded: [],
    short: ["scripts/CHECK-~1.SH", "scripts/CHECK-~2"],
  });
  assertEquals(twinsAtHead("scripts/CHECK-~1.SH", index).short, ["scripts/CHECK-~2"]);
  assertEquals(twinsAtHead("none/check-all.sh", index).short, []);
});

Deno.test("the names in a folder are listed with their kinds, and no folder is none", () => {
  const index = pathIndex([at(".."), at("."), at("../x.md"), at("a.md"), at("src", "tree")]);
  assertEquals(namesIn(index, ""), [{ name: "a.md", kind: "blob" }, { name: "src", kind: "tree" }]);
  assertEquals(namesIn(index, ".."), [{ name: "x.md", kind: "blob" }]);
  assertEquals(namesIn(index, "src"), undefined);
});

Deno.test("the names of every spelling of a folder a case-blind disk merges are listed as one", () => {
  const index = pathIndex([at("data/a.md"), at("DATA/b.md"), at("Data/CHECK-~1.SH")]);
  assertEquals(namesIn(index, "data")?.map((n) => n.name).sort(), ["CHECK-~1.SH", "a.md", "b.md"]);
  assertEquals(twinsAtHead("data/check-all.sh", index).short, ["Data/CHECK-~1.SH"]);
});
