import { assertEquals } from "@std/assert";
import { join } from "@std/path";
import { type LookupHost, programOnPath } from "../../src/infrastructure/program_on_path.ts";

/**
 * A program started by its bare name is handed to the spawn as the absolute path of the file the
 * kept PATH entries hold, resolved, so the spawn looks nothing up: Windows would also search the
 * working folder. Windows' rules are judged here with the platform passed in and the files stood
 * in for, so every runner checks them; the last case reads a real folder. The links a hit is
 * reached through are judged in `program_on_path_links_test.ts`.
 */

/** A stand-in for the file system: these files are programs, resolving to themselves. */
const holds = (...files: string[]) => (file: string) => files.includes(file) ? { file } : undefined;

/** The program `name` is on `path` under `host`, or undefined: the lookup's file alone. */
const found = (name: string, path: string, host?: LookupHost) =>
  programOnPath(name, { kept: path, dropped: undefined, top: "/nowhere", tops: ["/nowhere"] }, host)
    .program;

Deno.test("on POSIX the first entry holding the program wins, in the PATH's order", () => {
  const host = { os: "linux", resolve: holds("/b/gh", "/c/gh") } as const;
  assertEquals(found("gh", "/a:/b:/c", host), "/b/gh");
  assertEquals(found("gh", "/a", host), undefined);
  assertEquals(found("gh", "", host), undefined);
});

Deno.test("an entry that is empty, relative or dotted is never searched", () => {
  const host = { os: "linux", resolve: holds("gh", "bin/gh", "/gh", "/b/gh") } as const;
  assertEquals(found("gh", ":bin:/a/..:/b", host), "/b/gh");
  assertEquals(found("gh", ":bin:.", host), undefined);
  const win = {
    os: "windows",
    pathext: ".EXE",
    resolve: holds("gh.EXE", "bin\\gh.EXE"),
  } as const;
  assertEquals(found("gh", ";bin;.", win), undefined);
});

Deno.test("a name with a separator is a path already, given back as it is", () => {
  const none = holds();
  assertEquals(found("/bin/sh", "/a", { os: "linux", resolve: none }), "/bin/sh");
  assertEquals(found("./x", "/a", { os: "linux", resolve: none }), "./x");
  const win = { os: "windows", resolve: none } as const;
  assertEquals(found("C:\\Git\\git.exe", "C:\\a", win), "C:\\Git\\git.exe");
  assertEquals(found("tools/gh", "C:\\a", win), "tools/gh");
});

Deno.test("on Windows a bare name is tried only with a native executable's extension", () => {
  // A batch file is started through cmd.exe, which parses its arguments again.
  const resolve = holds("C:\\a\\gh.CMD", "C:\\b\\gh.EXE");
  const host = { os: "windows", pathext: ".COM;.EXE;;.CMD", resolve } as const;
  assertEquals(found("gh", "C:\\a;C:\\b", host), "C:\\b\\gh.EXE");
  // No PATHEXT: Windows' own default list, its batch extensions left out the same way.
  const unset = { os: "windows", pathext: undefined, resolve } as const;
  assertEquals(found("gh", "C:\\a;C:\\b", unset), "C:\\b\\gh.EXE");
  assertEquals(found("gh", "C:\\a", { ...host, pathext: ".BAT;.CMD" }), undefined);
  assertEquals(found("gh.cmd", "C:\\a", { ...host, resolve: holds("C:\\a\\gh.cmd") }), undefined);
});

Deno.test("on Windows the file a native name resolves to must be native too", () => {
  const resolve = (f: string) => ({ file: f.replace(/\.EXE$/, ".CMD") });
  const host = { os: "windows", pathext: ".EXE", resolve } as const;
  assertEquals(
    programOnPath("gh", { kept: "C:\\a", dropped: undefined, top: "C:\\t", tops: ["C:\\t"] }, host),
    {
      refused: {
        entry: "C:\\a\\gh.EXE",
        why: 'resolves to "C:\\a\\gh.CMD", which is not a native executable',
      },
    },
  );
});

Deno.test({
  name: "on Windows a native name linked to a batch file is refused",
  ignore: Deno.build.os !== "windows",
  fn: async () => {
    const tmp = await Deno.realPath(await Deno.makeTempDir({ prefix: "program-on-path-" }));
    try {
      await Deno.writeTextFile(join(tmp, "gh.CMD"), "@echo off\r\n");
      await Deno.symlink(join(tmp, "gh.CMD"), join(tmp, "gh.EXE"));
      const path = {
        kept: tmp,
        dropped: undefined,
        top: join(tmp, "no-tree"),
        tops: [join(tmp, "no-tree")],
      };
      const { program, refused } = programOnPath("gh", path, { os: "windows", pathext: ".EXE" });
      assertEquals([program, refused?.entry], [undefined, join(tmp, "gh.EXE")]);
    } finally {
      await Deno.remove(tmp, { recursive: true });
    }
  },
});

Deno.test("on Windows a name whose extension PATHEXT lists is tried as it is, alone", () => {
  const resolve = holds("C:\\a\\gh.exe", "C:\\a\\gh.exe.EXE", "C:\\a\\gh.v2.EXE");
  const host = { os: "windows", pathext: ".com;.exe", resolve } as const;
  assertEquals(found("gh.exe", "C:\\a", host), "C:\\a\\gh.exe");
  // An extension PATHEXT does not list is part of the name.
  const upper = { ...host, pathext: ".EXE" };
  assertEquals(found("gh.v2", "C:\\a", upper), "C:\\a\\gh.v2.EXE");
});

Deno.test("on Windows a PATHEXT entry other than a dot and letters or digits is never tried", () => {
  // `..` would make `gh..`, which Windows opens as `gh`; a separator would leave the entry.
  const resolve = holds("C:\\a\\bin\\gh..", "C:\\a\\b\\x", "C:\\a\\bin\\gh.EXE");
  const lookup = (pathext: string) =>
    found("gh", "C:\\a\\bin", { os: "windows", pathext, resolve });
  for (const entry of ["..", "\\..\\..\\b\\x", "/../../b/x"]) {
    assertEquals(lookup(entry), undefined, entry);
  }
  assertEquals(lookup("..;.EXE"), "C:\\a\\bin\\gh.EXE");
});

Deno.test("a file found outside the entry searched is never the program", () => {
  // `..` names the entry's parent: a stand-in that calls it a program is still not believed.
  const host = { os: "linux", resolve: holds("/a", "/a/b/..") } as const;
  assertEquals(found("..", "/a/b", host), undefined);
});

Deno.test("a hit resolving to a file of another name is refused, and the lookup goes on", () => {
  const resolve = (f: string) => ({ file: f === "/a/gh" ? "/bin/sh" : f });
  const path = { kept: "/a:/b", dropped: undefined, top: "/nowhere", tops: ["/nowhere"] };
  assertEquals(programOnPath("gh", path, { os: "linux", resolve }), {
    program: "/b/gh",
    refused: { entry: "/a/gh", why: 'resolves to "/bin/sh", a program of another name' },
  });
  const win = (f: string) => ({ file: f === "C:\\a\\gh.EXE" ? "C:\\x\\GH.exe" : "C:\\x\\cmd.exe" });
  const host = { os: "windows", pathext: ".EXE", resolve: win } as const;
  assertEquals(found("gh", "C:\\a", host), "C:\\x\\GH.exe", "the case and extension aside");
  assertEquals(found("gh", "C:\\b", host), undefined);
});

Deno.test({
  name: "on POSIX a program is an executable file: a folder or a plain file of the name is not",
  ignore: Deno.build.os === "windows",
  fn: async () => {
    const tmp = await Deno.realPath(await Deno.makeTempDir({ prefix: "program-on-path-" }));
    try {
      const [dir, plain, exec] = ["dir", "plain", "exec"].map((d) => join(tmp, d));
      await Deno.mkdir(join(dir, "tool"), { recursive: true });
      await Deno.mkdir(plain);
      await Deno.writeTextFile(join(plain, "tool"), "", { mode: 0o644 });
      await Deno.mkdir(exec);
      await Deno.writeTextFile(join(exec, "tool"), "#!/bin/sh\n", { mode: 0o755 });
      const path = [dir, plain, join(tmp, "missing"), exec].join(":");
      assertEquals(found("tool", path), join(exec, "tool"));
      assertEquals(found("tool", [dir, plain].join(":")), undefined);
    } finally {
      await Deno.remove(tmp, { recursive: true });
    }
  },
});
