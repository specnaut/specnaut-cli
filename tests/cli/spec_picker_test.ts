import { assertEquals } from "@std/assert";
import {
  DEFAULT_SPEC_BACKEND,
  pickSpecBackend,
  pickSpecBackendInteractive,
} from "../../src/cli/spec_picker.ts";
import type { SelectIO } from "../../src/cli/select.ts";

// Spec 020 / SC-001 — the init spec-backend picker. Mirrors backlog_picker_test:
// Enter → recommended default (project); numeric pick → chosen; invalid re-prompts.

function scriptedIO(reads: ReadonlyArray<Uint8Array | null>): SelectIO {
  const queue = [...reads];
  return {
    write: () => {},
    readBytes: () => {
      const next = queue.shift();
      return Promise.resolve(next === undefined ? null : next);
    },
    teardown: () => {},
  };
}

function fakeIO(answers: ReadonlyArray<string | null>) {
  const queue = [...answers];
  const log: string[] = [];
  const errLog: string[] = [];
  return {
    io: {
      readLine: () => queue.shift() ?? null,
      log: (s: string) => log.push(s),
      errLog: (s: string) => errLog.push(s),
    },
    log,
    errLog,
  };
}

Deno.test("pickSpecBackend defaults to project on empty input", () => {
  const { io, log } = fakeIO([""]);
  assertEquals(pickSpecBackend(io), "project");
  assertEquals(DEFAULT_SPEC_BACKEND, "project");
  const all = log.join("\n");
  // Specnaut Project is listed first, marked recommended (default); local remains a
  // first-class listed choice. No extra benefit note.
  assertEquals(all.includes("Specnaut Project"), true);
  assertEquals(all.includes("recommended (default)"), true);
  assertEquals(all.includes("Local Markdown"), true);
});

Deno.test("pickSpecBackend picks 1 for project (listed first)", () => {
  const { io } = fakeIO(["1"]);
  assertEquals(pickSpecBackend(io), "project");
});

Deno.test("pickSpecBackend picks 2 for local", () => {
  const { io } = fakeIO(["2"]);
  assertEquals(pickSpecBackend(io), "local");
});

Deno.test("pickSpecBackend re-prompts on invalid input", () => {
  const { io, errLog } = fakeIO(["999", "bad", "2"]);
  assertEquals(pickSpecBackend(io), "local");
  assertEquals(errLog.length, 2);
});

Deno.test("pickSpecBackendInteractive returns 'project' on Enter (default)", async () => {
  const io = scriptedIO([new Uint8Array([0x0d])]);
  assertEquals(await pickSpecBackendInteractive(io), "project");
});

Deno.test("pickSpecBackendInteractive returns 'local' after arrow-down + space", async () => {
  const io = scriptedIO([
    new Uint8Array([0x1b, 0x5b, 0x42]),
    new Uint8Array([0x20]),
  ]);
  assertEquals(await pickSpecBackendInteractive(io), "local");
});

Deno.test("pickSpecBackendInteractive returns null on Ctrl-C cancel", async () => {
  const io = scriptedIO([new Uint8Array([0x03])]);
  assertEquals(await pickSpecBackendInteractive(io), null);
});
