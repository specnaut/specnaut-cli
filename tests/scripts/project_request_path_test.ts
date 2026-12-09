import { assertEquals, assertStringIncludes } from "@std/assert";
import { project } from "./backlog_tracker_fixture.ts";

/**
 * request.sh holds a path to a plain API path with a `grep`, which judges a line at a time: a path
 * with a newline passed when any one of its lines was plain, and curl was handed the rest. A
 * control character anywhere in the path refuses it, before a token is asked for.
 */
Deno.test("request.sh: a control character anywhere in the path sends nothing, no token asked for", async () => {
  const p = await project("project");
  try {
    await p.write("bin/specnaut", 'printf "asked\\n" >>"$FAKE_ROOT/token.log"; echo tok-fixture');
    await p.write("token.log", "");
    let sent = 0;
    for (
      const path of [
        "/tasks?projectKey={project}\nx",
        "/tasks?projectKey={project}\r",
        "/tasks\r?projectKey={project}",
        "/tasks\t?projectKey={project}",
        "/tasks?projectKey={project}\x1b[2J",
      ]
    ) {
      const r = await p.run("request.sh", ["GET", path]);
      if (Deno.build.os === "windows" && path.includes("\r") && r.code === 0) {
        // On Windows the CR never reaches request.sh (CI: it sent the request, and no CR reached
        // curl): the argument bash is handed there is not the one given. What holds everywhere is
        // that no CR reaches curl, so such a path is asserted by what it sent.
        assertEquals(r.raw.includes("\r"), false, JSON.stringify(path));
        sent++;
        continue;
      }
      assertEquals([r.code, r.stdout], [2, ""], JSON.stringify(path));
      assertStringIncludes(r.stderr, "not a plain API path", JSON.stringify(path));
      assertEquals(r.calls, "", JSON.stringify(path));
    }
    assertEquals(await p.read("token.log"), "asked\n".repeat(sent));
  } finally {
    await p.cleanup();
  }
});
