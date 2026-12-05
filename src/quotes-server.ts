import type { Express } from "express";
import { Message, MessageMentions } from "discord.js";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import {
  pageSize,
  refreshQuoteCache,
  type QuoteCache,
  type QuoteRecord,
} from "./quote-history";
import { Quote } from "./commands/quote";

const quoteChannelId = "1169166790094491678";

export function replaceMentionsWithNames(
  message: string,
  mentions: MessageMentions<true>,
): string {
  for (const [id, user] of mentions.parsedUsers.entries()) {
    message = message.replaceAll(
      new RegExp(`<@!?${id}>`, "g"),
      "@" +
        (mentions.members.find((m) => m.user.id === user.id)?.displayName ??
          user.displayName ??
          user.username),
    );
  }
  return message;
}

export function convertMessageToQuote(
  message: Message<true>,
): Quote | undefined {
  // Check if the message is an embed
  if (
    message.embeds.length === 1 &&
    message.embeds[0].title !== null &&
    message.embeds[0].title.includes("Quote")
  ) {
    const embed = message.embeds[0];
    let author: Quote["quotee"] = embed.title ?? undefined;
    if (author == "Anonymous Quote") {
      author = undefined;
    }
    author = author?.replace("Quote of ", "");
    return {
      message: embed.description ?? "",
      quotee: author,
      timestamp: new Date(embed.timestamp || message.createdTimestamp),
    };
  } else {
    const messageContent = message.content;
    if (!messageContent.startsWith("> ")) {
      return undefined;
    }
    const quoteBody = messageContent;
    if (message.mentions.parsedUsers.size > 0) {
      return {
        message: replaceMentionsWithNames(quoteBody, message.mentions),
        quotee: message.mentions.parsedUsers
          .map(
            (user) =>
              message.mentions.members.find((m) => m.user.id === user.id)
                ?.displayName ??
              user.displayName ??
              user.username,
          )
          .join(", "),
        timestamp: message.createdAt,
      };
    } else {
      // Guess the quotee
      const quotee = messageContent
        .split("\n")
        .find((line) => !line.startsWith("> "));
      if (quotee === undefined) {
        return undefined;
      }
      return {
        message: quoteBody,
        quotee,
        timestamp: message.createdAt,
      };
    }
  }
}

const hour = 60 * 60_000;
const cachePath =
  process.env.CROBOT_QUOTE_CACHE_PATH ?? "data/quotes-cache.json";

export async function attachQuotesServer(app: Express) {
  let cache: QuoteCache | undefined;
  try {
    const saved: QuoteCache = JSON.parse(await readFile(cachePath, "utf8"));
    if (
      !Array.isArray(saved.quotes) ||
      (saved.newestMessageId !== undefined &&
        !/^\d+$/.test(saved.newestMessageId))
    ) {
      throw new Error("Invalid quote cache");
    }
    cache = saved;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      console.warn(
        "Could not load quote cache; will rebuild at next hourly refresh",
        error,
      );
    }
  }

  async function refresh() {
    try {
      const channel =
        globalThis.cssaGuild.channels.cache.get(quoteChannelId) ??
        (await globalThis.cssaGuild.channels.fetch(quoteChannelId));
      if (!channel?.isTextBased())
        throw new Error("Quotes channel unavailable");

      const updated = await refreshQuoteCache(
        cache ?? { quotes: [] },
        async (before) => {
          const messages = await channel.messages.fetch({
            limit: pageSize,
            before,
          });
          return [...messages.values()].map((message) => {
            const quote = convertMessageToQuote(message);
            const record: QuoteRecord | undefined = quote
              ? {
                  messageId: message.id,
                  message: quote.message,
                  quotee:
                    typeof quote.quotee === "string" ? quote.quotee : undefined,
                  timestamp: quote.timestamp.toISOString(),
                }
              : undefined;
            return { id: message.id, quote: record };
          });
        },
        () => delay(60_000),
      );

      // Only publish the checkpoint after the scan completes. Persist atomically.
      cache = updated;
      await mkdir(dirname(cachePath), { recursive: true, mode: 0o700 });
      const temporary = cachePath + ".tmp";
      await writeFile(temporary, JSON.stringify(updated), { mode: 0o600 });
      await rename(temporary, cachePath);
    } catch (error) {
      console.warn("Quote refresh failed; retrying next hour", error);
    } finally {
      // No overlapping scans, including when the initial history takes >1 hour.
      setTimeout(() => {
        void refresh();
      }, hour).unref();
    }
  }

  app.get("/quotes", (_, response) => {
    response.set("Cache-Control", "no-store");
    if (!cache) {
      response.set("Retry-After", "3600");
      response.status(503).json({ error: "Quote cache warming up" });
      return;
    }
    response.json({ quotes: cache.quotes });
  });

  // The caller starts this timer only once normal bot initialization is done.
  return () => {
    setTimeout(() => {
      void refresh();
    }, hour).unref();
  };
}
