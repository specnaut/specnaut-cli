import { assertEquals } from "@std/assert";
import {
  parseProjectConfig,
  renderProjectConfig,
} from "../../src/domain/project/project_config.ts";

Deno.test("renderProjectConfig: backend + coordinates, never a secret", () => {
  const yaml = renderProjectConfig("https://api.example.com", "PROJECT");
  assertEquals(yaml.includes("backend: project"), true);
  assertEquals(yaml.includes("https://api.example.com"), true);
  assertEquals(yaml.includes("PROJECT"), true);
  assertEquals(yaml.includes("api_token"), false);
});

Deno.test("render → parse round-trips api_url + project_key", () => {
  assertEquals(parseProjectConfig(renderProjectConfig("https://api.example.com", "PROJECT")), {
    apiUrl: "https://api.example.com",
    projectKey: "PROJECT",
  });
});

Deno.test("empty stub parses to empty coordinates (pre-login state)", () => {
  assertEquals(parseProjectConfig(renderProjectConfig()), { apiUrl: "", projectKey: "" });
});

Deno.test("a remote: block a config written before 10.0 still carries is ignored", () => {
  const text = [
    "backend: project",
    'api_url: "https://api.example.com"',
    'project_key: "PROJECT"',
    "remote:",
    "  enabled: true",
    "",
  ].join("\n");
  assertEquals(parseProjectConfig(text), {
    apiUrl: "https://api.example.com",
    projectKey: "PROJECT",
  });
});

Deno.test("an api_url that is not a string is a bad one, not an absent one", () => {
  assertEquals(parseProjectConfig("api_url: 1234\nproject_key: K\n")?.apiUrl, "1234");
  assertEquals(parseProjectConfig("api_url: []\nproject_key: K\n")?.apiUrl, "[]");
  assertEquals(parseProjectConfig("api_url: {a: 1}\nproject_key: K\n")?.apiUrl, '{"a":1}');
  assertEquals(parseProjectConfig("project_key: K\n")?.apiUrl, "");
  assertEquals(parseProjectConfig("api_url: null\nproject_key: K\n")?.apiUrl, "");
});

Deno.test("malformed YAML or a non-mapping reads as not linked to Specnaut Project", () => {
  assertEquals(parseProjectConfig("api_url: [unclosed"), null);
  assertEquals(parseProjectConfig("just a scalar"), null);
  assertEquals(parseProjectConfig(""), null);
});
