export interface QuoteRecord {
  messageId: string;
  message: string;
  quotee?: string;
  timestamp: string;
}

export interface QuoteCache {
  newestMessageId?: string;
  quotes: QuoteRecord[];
}

export const pageSize = 100;

export async function refreshQuoteCache(
  cache: QuoteCache,
  fetchPage: (
    before?: string,
  ) => Promise<{ id: string; quote?: QuoteRecord }[]>,
  pause: () => Promise<void>,
): Promise<QuoteCache> {
  const quotes = new Map(cache.quotes.map((quote) => [quote.messageId, quote]));
  let newestMessageId = cache.newestMessageId;
  let before: string | undefined;

  // Scan backwards until the last completed scan's high-water mark. A scan
  // that fails never advances the checkpoint or replaces the served cache.
  for (;;) {
    // eslint-disable-next-line no-await-in-loop
    const page = await fetchPage(before);
    page.sort((a, b) =>
      BigInt(a.id) > BigInt(b.id) ? -1 : BigInt(a.id) < BigInt(b.id) ? 1 : 0,
    );
    if (
      !before &&
      page[0] &&
      (!newestMessageId || BigInt(page[0].id) > BigInt(newestMessageId))
    ) {
      newestMessageId = page[0].id;
    }

    let reachedCheckpoint = false;
    for (const message of page) {
      if (
        cache.newestMessageId &&
        BigInt(message.id) <= BigInt(cache.newestMessageId)
      ) {
        reachedCheckpoint = true;
        break;
      }
      if (message.quote) quotes.set(message.id, message.quote);
    }

    if (reachedCheckpoint || page.length < pageSize) break;
    before = page.at(-1)!.id;
    // eslint-disable-next-line no-await-in-loop
    await pause();
  }

  return {
    newestMessageId,
    quotes: [...quotes.values()].sort(
      (a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp),
    ),
  };
}
