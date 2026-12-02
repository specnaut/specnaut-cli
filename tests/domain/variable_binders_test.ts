import { assertEquals } from "@std/assert";
import { bindsThroughExpansion, namesOtherwise } from "../../src/domain/variable_binders.ts";

/**
 * A word names a variable however a binder may be handed its name: alone, around a `=`, after any
 * letter of a glued option (which letter takes a value is each binder's own), or with a subscript.
 */

const named = (words: string[]) => namesOtherwise(words, /^PATH$/, () => false);

Deno.test("a name glued after any letter of an option is named", () => {
  const glued = [["read", "-sPATH"], ["env", "-uPATH"], ["printf", "-vPATH"], ["x", "-abPATH"]];
  assertEquals(glued.filter((words) => !named(words)), []);
  assertEquals(named(["lint", "-PATHS"]), false);
});

Deno.test("an expansion that assigns a default names its variable", () => {
  const defaults = [[":", "${PATH:=./bin}"], [":", "${PATH=./bin}"], [":", "${PATH::=./bin}"]];
  assertEquals(defaults.filter((words) => !named(words)), []);
  assertEquals(named(["echo", "${PATH}", "${PATH:-x}"]), false);
});

Deno.test("an expansion that assigns through a name it is handed binds any variable", () => {
  const indirect = [[":", "${(P)n::=tools}"], [":", "${(P)n=tools}"], [":", "${!n=tools}"]];
  assertEquals(indirect.filter((words) => !bindsThroughExpansion(words)), []);
  assertEquals(bindsThroughExpansion(["echo", "${(P)n}", "${!n}"]), false);
});
