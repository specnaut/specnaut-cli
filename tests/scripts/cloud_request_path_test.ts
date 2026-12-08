import { assertEquals, assertStringIncludes } from "@std/assert";
import { project } from "./backlog_tracker_fixture.ts";

/**
 * request.sh holds a path to a plain API path with a `grep`, which judges a line at a time: a path
 * with a newline passed when any one of its lines was plain, and curl was handed the rest. A
 * control character anywhere in the path refuses it, before a token is asked for.
 */
Deno.test("request.sh: a control character anywhere in the path sends nothing, no token asked for", async () => {
  const p = await project("cloud");
  try {
    await p.write("bin/specnaut", 'printf "asked\\n" >>"$FAKE_ROOT/token.log"; echo tok-fixture');
    await p.write("token.log", "");
    for (
      const path of [
        "/tasks?projectKey={project}\nx",
        "/tasks\r?projectKey={project}",
        // Windows' argument passing drops a CR that ends an argument before bash sees it, so
        // there the path request.sh is handed is plain: the case is asserted where it arrives.
        ...(Deno.build.os === "windows" ? [] : ["/tasks?projectKey={project}\r"]),
        "/tasks\t?projectKey={project}",
        "/tasks?projectKey={project}\x1b[2J",
      ]
    ) {
      const r = await p.run("request.sh", ["GET", path]);
      assertEquals([r.code, r.stdout], [2, ""], JSON.stringify(path));
      assertStringIncludes(r.stderr, "not a plain API path", JSON.stringify(path));
      assertEquals(r.calls, "", JSON.stringify(path));
    }
    assertEquals(await p.read("token.log"), "");
  } finally {
    await p.cleanup();
  }
});
