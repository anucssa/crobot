import { strict as assert } from "node:assert";
import { test } from "node:test";
import { refreshQuoteCache } from "./quote-history";

const page = (top: number, count = 100) =>
  Array.from({ length: count }, (_, index) => {
    const id = String(top - index);
    return {
      id,
      quote: {
        messageId: id,
        message: "quote",
        timestamp: "2024-10-16T00:00:00Z",
      },
    };
  });

test("initial history is paginated with a pause between pages", async () => {
  const requests: (string | undefined)[] = [];
  let pauses = 0;
  const cache = await refreshQuoteCache(
    { quotes: [] },
    async (before) => {
      requests.push(before);
      return before ? page(100, 80) : page(200);
    },
    async () => {
      pauses++;
    },
  );
  assert.deepEqual(requests, [undefined, "101"]);
  assert.equal(pauses, 1);
  assert.equal(cache.newestMessageId, "200");
  assert.equal(cache.quotes.length, 180);
});

test("persisted checkpoint allows multiple pages of newer quotes without duplicates", async () => {
  const previous = {
    newestMessageId: "100",
    quotes: page(100, 100).map((row) => row.quote),
  };
  const requests: (string | undefined)[] = [];
  const cache = await refreshQuoteCache(
    JSON.parse(JSON.stringify(previous)),
    async (before) => {
      requests.push(before);
      return before === "251"
        ? page(250)
        : before === "151"
          ? page(150)
          : page(350);
    },
    async () => {},
  );
  assert.deepEqual(requests, [undefined, "251", "151"]);
  assert.equal(cache.newestMessageId, "350");
  assert.equal(cache.quotes.length, 350);
});

test("a failed scan does not change the original checkpoint or quotes", async () => {
  const previous = {
    newestMessageId: "100",
    quotes: page(100, 100).map((row) => row.quote),
  };
  await assert.rejects(
    refreshQuoteCache(
      previous,
      async (before) => {
        if (before) throw new Error("offline");
        return page(350);
      },
      async () => {},
    ),
  );
  assert.equal(previous.newestMessageId, "100");
  assert.equal(previous.quotes.length, 100);
});

test("empty channel is a valid completed cache", async () => {
  assert.deepEqual(
    await refreshQuoteCache(
      { quotes: [] },
      async () => [],
      async () => {},
    ),
    { newestMessageId: undefined, quotes: [] },
  );
});
