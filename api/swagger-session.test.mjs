import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { runInNewContext } from "node:vm";

const source = await readFile(new URL("./swagger-session.js", import.meta.url), "utf8");
const origin = "https://workouts.example.test";

function setup(fetch = async () => ({ ok: true, json: async () => ({ csrfToken: "current" }) })) {
  const calls = [];
  const intercept = runInNewContext(`(${source})`, {
    URL,
    window: { location: { origin, href: origin + "/swagger" } },
    fetch: (...args) => {
      calls.push(args);
      return fetch(...args);
    },
  });
  return { intercept, calls };
}

for (const [path, session] of [
  ["/api/me/preferences", "/api/session"],
  ["/api/admin/me/preferences", "/api/admin/session"],
]) {
  for (const method of ["POST", "PATCH", "DELETE"]) {
    test(`${method} ${path} uses the matching cookie session and fresh CSRF`, async () => {
      const { intercept, calls } = setup();
      const request = { url: origin + path, method, body: "unchanged" };
      assert.equal(await intercept(request), request);
      assert.equal(request.credentials, "same-origin");
      assert.equal(request.body, "unchanged");
      assert.equal(request.headers["X-CSRF-Token"], "current");
      assert.equal(calls.length, 1);
      assert.equal(calls[0][0], session);
      assert.equal(calls[0][1].cache, "no-store");
      assert.equal(calls[0][1].credentials, "same-origin");
      assert.equal(calls[0][1].redirect, "error");
    });
  }
}

test("successive commands read renewed session tokens instead of caching them", async () => {
  let revision = 0;
  const { intercept, calls } = setup(async () => ({
    ok: true,
    json: async () => ({ csrfToken: `token-${++revision}` }),
  }));
  for (let index = 1; index <= 2; index++) {
    const request = { url: "/api/me/preferences", method: "PATCH" };
    await intercept(request);
    assert.equal(request.headers["X-CSRF-Token"], `token-${index}`);
  }
  assert.equal(calls.length, 2);
});

for (const [name, value] of [
  ["Authorization", "Bearer explicit"],
  ["authorization", "Bearer explicit"],
  ["X-CSRF-Token", "manual"],
  ["x-csrf-token", "manual"],
]) {
  test(`explicit ${name} takes precedence over automatic session lookup`, async () => {
    const { intercept, calls } = setup();
    const request = {
      url: "/api/admin/me/preferences",
      method: "PATCH",
      headers: { [name]: value },
    };
    await intercept(request);
    assert.equal(request.headers[name], value);
    assert.equal(Object.keys(request.headers).length, 1);
    assert.equal(calls.length, 0);
  });
}

test("an empty existing CSRF header is filled without creating duplicate casing", async () => {
  const { intercept } = setup();
  const request = { url: "/api/me/preferences", method: "PATCH", headers: { "x-csrf-token": "" } };
  await intercept(request);
  assert.deepEqual(request.headers, { "x-csrf-token": "current" });
});

for (const path of ["/api/session", "/api/admin/session", "/api/openapi.yaml"]) {
  test(`reading ${path} uses cookies without an extra session lookup`, async () => {
    const { intercept, calls } = setup();
    const request = { url: path, method: "GET" };
    await intercept(request);
    assert.equal(request.credentials, "same-origin");
    assert.equal(request.headers, undefined);
    assert.equal(calls.length, 0);
  });
}

for (const path of [
  "/api/session",
  "/api/session-tokens",
  "/api/registrations",
  "/api/password-reset-requests",
  "/api/password-resets",
]) {
  test(`public POST ${path} does not require an existing session`, async () => {
    const { intercept, calls } = setup();
    const request = { url: path, method: "POST" };
    await intercept(request);
    assert.equal(request.headers, undefined);
    assert.equal(calls.length, 0);
  });
}

test("foreign requests receive no automatic credentials or CSRF", async () => {
  const { intercept, calls } = setup();
  const request = { url: "https://other.example.test/api/admin/me/preferences", method: "PATCH" };
  await intercept(request);
  assert.equal(request.credentials, undefined);
  assert.equal(request.headers, undefined);
  assert.equal(calls.length, 0);
});

for (const [name, fetch] of [
  ["expired", async () => ({ ok: false })],
  [
    "unavailable",
    async () => {
      throw Error("unavailable");
    },
  ],
  ["no CSRF", async () => ({ ok: true, json: async () => ({}) })],
  [
    "malformed",
    async () => ({
      ok: true,
      json: async () => {
        throw Error("invalid JSON");
      },
    }),
  ],
]) {
  test(`${name} sessions leave normal authentication and CSRF enforcement intact`, async () => {
    const { intercept } = setup(fetch);
    const request = { url: "/api/me/preferences", method: "PATCH" };
    assert.equal(await intercept(request), request);
    assert.equal(request.headers["X-CSRF-Token"], undefined);
  });
}
