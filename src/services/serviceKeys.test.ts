import { describe, expect, it, vi } from "vitest";
import type { ServiceConfig, ServiceKeyConfig } from "../core/types";
import {
  applyKey,
  createServiceKeys,
  maskKey,
  redactKey,
  SERVICE_KEYS_ENTRY,
  type KeyStorage,
} from "./serviceKeys";

const service = (over: Partial<ServiceKeyConfig> = {}): ServiceConfig => ({
  id: "test-svc",
  name: "Test service",
  url: "https://keyed.example.test/",
  key: {
    label: "API key",
    helpUrl: "https://keyed.example.test/signup",
    in: "query",
    name: "api_key",
    hosts: ["keyed.example.test"],
    ...over,
  },
});
const KEY = "made-up-key-1234";

function memory() {
  const data = new Map<string, string>();
  const storage: KeyStorage = {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  };
  return { data, storage };
}

describe("applyKey", () => {
  const ok = "https://keyed.example.test/t/1.png";

  it("adds the query parameter, keeping the existing query and hash", () => {
    expect(applyKey(ok, service(), KEY)).toBe(`${ok}?api_key=${KEY}`);
    expect(applyKey(`${ok}?TIME=2026-01-01T12:00:00Z&a=1,2#x`, service(), KEY)).toBe(
      `${ok}?TIME=2026-01-01T12:00:00Z&a=1,2&api_key=${KEY}#x`,
    );
    expect(applyKey(`${ok}?api_key=old&b=1`, service(), KEY)).toBe(`${ok}?b=1&api_key=${KEY}`);
  });

  it("encodes the key", () => {
    expect(applyKey(ok, service(), "a b&c=d#e?f+g/$&")).toBe(
      `${ok}?api_key=a%20b%26c%3Dd%23e%3Ff%2Bg%2F%24%26`,
    );
  });

  it("fills the token, encoded or not", () => {
    const s = service({ in: "token" });
    expect(applyKey("https://keyed.example.test/{key}/1.png", s, "a/$&")).toBe(
      "https://keyed.example.test/a%2F%24%26/1.png",
    );
    expect(applyKey("https://keyed.example.test/x?k=%7Bkey%7D", s, KEY)).toBe(
      `https://keyed.example.test/x?k=${KEY}`,
    );
  });

  it.each([
    ["another host", "https://other.example.test/t/{key}/1.png"],
    ["a look-alike host", "https://keyed.example.test.evil.test/t/{key}/1.png"],
    ["the host in the user part", "https://keyed.example.test@evil.test/t/{key}/1.png"],
    ["another port", "https://keyed.example.test:8443/t/{key}/1.png"],
    ["plain http", "http://keyed.example.test/t/{key}/1.png"],
    ["a relative URL", "/t/{key}/1.png"],
  ])("never gives the key to %s, and drops the token", (_what, url) => {
    for (const s of [service(), service({ in: "token" })]) {
      const out = applyKey(url, s, KEY);
      expect(out).not.toContain(KEY);
      expect(out).toBe(url.replace("{key}", ""));
    }
  });

  it("leaves URLs alone without a key, or for a service that needs none", () => {
    expect(applyKey(`${ok}?a={key}`, service(), null)).toBe(`${ok}?a=`);
    expect(applyKey(`${ok}?a={key}`, { id: "open", name: "Open", url: ok }, KEY)).toBe(`${ok}?a={key}`);
    expect(applyKey(ok, null, KEY)).toBe(ok);
  });
});

describe("redactKey", () => {
  it("removes the key in any spelling, and any value of the key parameter", () => {
    const text = `failed: a b/c and a%20b%2Fc and a+b%2Fc at https://x.test/?api_key=somethingelse&z=1`;
    const out = redactKey(text, service(), "a b/c");
    expect(out).toBe("failed: [key] and [key] and [key] at https://x.test/?api_key=[key]&z=1");
  });

  it.each(["ab'cd", `a"b<c>`, "50%+tax", "a b/c?d=e&f#g", "(x)*y!~$^", "ключ-é", "[a|b]\\d.{3}"])(
    "removes the whole of %s, plain and as an address has it",
    (key) => {
      const { href } = new URL(`https://x.test/${encodeURIComponent(key)}/a?q=${encodeURIComponent(key)}`);
      const twice = encodeURIComponent(encodeURIComponent(key));
      const forms = [key, encodeURIComponent(key), encodeURIComponent(key).toLowerCase(), twice];
      const form = new URLSearchParams({ q: key }).toString();
      for (const text of forms) expect(redactKey(`<${text}>`, null, key), text).toBe("<[key]>");
      expect(redactKey(`asked ${form}.`, null, key)).toBe("asked q=[key].");
      expect(redactKey(`asked ${href}`, null, key)).toBe("asked https://x.test/[key]/a?q=[key]");
      expect(redactKey(`(https://x.test/?api_key=${key})`, service(), key)).toMatch(/\?api_key=\[key\]\)?$/);
    },
  );

  it("removes a value with an apostrophe that is not the key we know, and keeps what is around it", () => {
    const text = `fetch('https://x.test/?api_key=ab'cd') failed for 'https://x.test/?api_key=ef', twice`;
    expect(redactKey(text, service())).toBe(
      `fetch('https://x.test/?api_key=[key]') failed for 'https://x.test/?api_key=[key]', twice`,
    );
  });

  it("works without a stored key or a service", () => {
    expect(redactKey("x?api_key=abc", service())).toBe("x?api_key=[key]");
    expect(redactKey(`token ${KEY}`, null, KEY)).toBe("token [key]");
    expect(redactKey("nothing", null)).toBe("nothing");
  });
});

it("masks all but the last four characters, and all of a short key", () => {
  expect(maskKey(KEY)).toBe("••••1234");
  expect(maskKey("abc123")).toBe("••••");
});

describe("key store", () => {
  it("saves trimmed keys in one entry, reads them back and removes them", () => {
    const { data, storage } = memory();
    const keys = createServiceKeys(storage);
    const seen = vi.fn();
    keys.subscribe(seen);
    expect(keys.set(service(), `  ${KEY}\n`)).toEqual({ ok: true, persisted: true });
    expect(data.get(SERVICE_KEYS_ENTRY)).toBe(`{"test-svc":"${KEY}"}`);
    expect(createServiceKeys(storage).get("test-svc")).toBe(KEY);
    keys.set(service(), KEY); // unchanged: nothing to reload
    expect(keys.remove("test-svc")).toEqual({ persisted: true });
    expect(keys.get("test-svc")).toBeNull();
    expect(data.has(SERVICE_KEYS_ENTRY)).toBe(false);
    expect(seen.mock.calls).toEqual([["test-svc"], ["test-svc"]]);
  });

  it("rejects empty keys and keys that do not match the pattern", () => {
    const keys = createServiceKeys(memory().storage);
    const s = service({ pattern: "^[a-z0-9-]{8,}$" });
    expect(keys.set(s, "   ")).toEqual({ ok: false, error: "empty" });
    expect(keys.set(s, "NO")).toEqual({ ok: false, error: "pattern" });
    expect(keys.get(s.id)).toBeNull();
    expect(keys.set(s, KEY).ok).toBe(true);
    expect(keys.set(service({ pattern: "(" }), KEY).ok).toBe(true);
  });

  it("keeps the key for the session when storage is blocked, full or missing", () => {
    const boom = () => {
      throw new Error("blocked");
    };
    const full: KeyStorage = { ...memory().storage, setItem: boom };
    for (const storage of [{ getItem: boom, setItem: boom, removeItem: boom }, full, null]) {
      const keys = createServiceKeys(storage);
      expect(keys.set(service(), KEY)).toEqual({ ok: true, persisted: false });
      expect(keys.get("test-svc")).toBe(KEY);
      expect(keys.isPersisted("test-svc")).toBe(false);
      expect(keys.redact(`x ${KEY}`)).toBe("x [key]");
      keys.remove("test-svc");
      expect(keys.get("test-svc")).toBeNull();
    }
  });

  it("keeps taking out a key that was changed or removed, until the visit ends", () => {
    const events = new EventTarget();
    const { data, storage } = memory();
    const keys = createServiceKeys(storage, events as unknown as Window);
    const written = "first-key, first-key-2, second-key and third-key";
    for (const key of ["first-key", "first-key-2", "second-key"]) keys.set(service(), key);
    data.set(SERVICE_KEYS_ENTRY, JSON.stringify({ "test-svc": "third-key" }));
    events.dispatchEvent(Object.assign(new Event("storage"), { key: SERVICE_KEYS_ENTRY }));
    expect(keys.redact(written)).toBe("[key], [key], [key] and [key]");
    keys.remove("test-svc");
    expect(keys.redact(written)).toBe("[key], [key], [key] and [key]");
    expect(keys.redact("?api_key=other", new Map([["test-svc", service()]]))).toBe("?api_key=[key]");
    keys.dispose();
    expect(keys.redact(written)).toBe("[key], [key], [key] and [key]");
    expect([...data.values()].join()).not.toMatch(/first|second|third/); // only remembered, not kept
  });

  it("ignores a damaged entry", () => {
    const { data, storage } = memory();
    data.set(SERVICE_KEYS_ENTRY, "not json");
    expect(createServiceKeys(storage).get("test-svc")).toBeNull();
    data.set(SERVICE_KEYS_ENTRY, `{"test-svc":5}`);
    expect(createServiceKeys(storage).get("test-svc")).toBeNull();
  });

  it("follows changes made in another tab, and does not overwrite them", () => {
    const { data, storage } = memory();
    const target = new EventTarget();
    const keys = createServiceKeys(storage, target as unknown as Window);
    const seen = vi.fn();
    keys.subscribe(seen);
    const fire = (key: string | null) => target.dispatchEvent(Object.assign(new Event("storage"), { key }));

    data.set(SERVICE_KEYS_ENTRY, `{"test-svc":"${KEY}"}`);
    fire("mp.tour.v1");
    expect(seen).not.toHaveBeenCalled();
    fire(SERVICE_KEYS_ENTRY);
    expect(keys.get("test-svc")).toBe(KEY);

    data.set(SERVICE_KEYS_ENTRY, `{"test-svc":"${KEY}","second":"other-made-up-key"}`);
    keys.set(service(), "changed-made-up-key");
    expect(data.get(SERVICE_KEYS_ENTRY)).toContain("other-made-up-key");

    data.clear();
    fire(null);
    expect(keys.get("test-svc")).toBeNull();
    // added, then our change plus the other tab's new key, then both cleared
    expect(seen.mock.calls.length).toBe(5);

    keys.dispose();
    data.set(SERVICE_KEYS_ENTRY, `{"test-svc":"${KEY}"}`);
    fire(SERVICE_KEYS_ENTRY);
    expect(keys.get("test-svc")).toBeNull();
  });
});
