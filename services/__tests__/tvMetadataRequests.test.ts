import { requestTVMetadata } from "../tvMetadataRequests";

test("same scoped key coalesces consumers and preserves request for remaining consumer", async () => {
  const a = new AbortController(),
    b = new AbortController();
  let finish!: (value: string) => void,
    underlying!: AbortSignal;
  const load = jest.fn((signal: AbortSignal) => {
    underlying = signal;
    return new Promise<string>((resolve) => {
      finish = resolve;
    });
  });
  const first = requestTVMetadata("scope", "one", "test", load, a.signal);
  const second = requestTVMetadata("scope", "one", "test", load, b.signal);
  const aborted = expect(first).rejects.toThrow("METADATA_CANCELLED");
  await Promise.resolve();
  a.abort();
  await aborted;
  expect(load).toHaveBeenCalledTimes(1);
  expect(underlying.aborted).toBe(false);
  finish("value");
  await expect(second).resolves.toMatchObject({ data: "value" });
  await expect(requestTVMetadata("scope", "one", "test", load, new AbortController().signal)).resolves.toMatchObject({
    data: "value",
  });
  expect(load).toHaveBeenCalledTimes(1);
});

test("last consumer cancels underlying request; cancelled work is not cached", async () => {
  const a = new AbortController();
  let underlying!: AbortSignal,
    finish!: (value: string) => void;
  const load = jest.fn((signal: AbortSignal) => {
    underlying = signal;
    return new Promise<string>((resolve) => {
      finish = resolve;
    });
  });
  const first = requestTVMetadata("scope", "two", "test", load, a.signal);
  const aborted = expect(first).rejects.toThrow("METADATA_CANCELLED");
  await Promise.resolve();
  a.abort();
  await aborted;
  expect(underlying.aborted).toBe(true);
  finish("stale");
  await expect(
    requestTVMetadata("scope", "two", "test", async () => "fresh", new AbortController().signal)
  ).resolves.toMatchObject({ data: "fresh" });
});

test("metadata never reuses cache across scope or namespace", async () => {
  const c = new AbortController();
  await requestTVMetadata("a", "three", "art", async () => "a", c.signal);
  await expect(requestTVMetadata("b", "three", "art", async () => "b", c.signal)).resolves.toMatchObject({
    data: "b",
  });
  await expect(requestTVMetadata("a", "three", "subject", async () => "subject", c.signal)).resolves.toMatchObject({
    data: "subject",
  });
});
