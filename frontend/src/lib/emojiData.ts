import type { EmojiData, Locale } from "frimousse";

type EmojiDataCategory = EmojiData["categories"][number];
type EmojiDataEmoji = EmojiData["emojis"][number];

interface RawEmojibaseSkin {
  emoji: string;
  tone?: number | number[];
}

interface RawEmojibaseEmoji {
  emoji: string;
  group?: number;
  subgroup?: number;
  label: string;
  version: number;
  tags?: string[];
  skins?: RawEmojibaseSkin[];
}

interface RawEmojibaseMessages {
  groups: { key: string; message: string; order: number }[];
  skinTones: { key: string; message: string }[];
}

const SKIN_TONE_BY_CODE = {
  1: "light",
  2: "medium-light",
  3: "medium",
  4: "medium-dark",
  5: "dark",
} as const;

type SkinToneKey = (typeof SKIN_TONE_BY_CODE)[keyof typeof SKIN_TONE_BY_CODE];

const COUNTRY_FLAG_SUBGROUP = 98;
const COMPONENT_GROUP = 2;
const EMOJI_FONT_STACK =
  "'Apple Color Emoji', 'Noto Color Emoji', 'Twemoji Mozilla', 'Android Emoji', 'Segoe UI Emoji', 'Segoe UI Symbol', EmojiSymbols, sans-serif";

const cache = new Map<string, EmojiData>();

function isEmojiSupported(emoji: string): boolean | null {
  if (typeof document === "undefined") return null;
  let ctx: CanvasRenderingContext2D | null = null;
  try {
    ctx = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  } catch {
    return null;
  }
  if (!ctx) return null;

  const size = 4;
  ctx.canvas.width = size;
  ctx.canvas.height = size;
  ctx.font = `${size}px ${EMOJI_FONT_STACK}`;
  ctx.textBaseline = "middle";

  if (ctx.measureText(emoji).width >= size * 2) {
    return false;
  }

  ctx.clearRect(0, 0, size, size);
  ctx.fillStyle = "#00f";
  ctx.fillText(emoji, 0, size / 2);
  const blue = ctx.getImageData(0, 0, size, size).data;

  ctx.clearRect(0, 0, size, size);
  ctx.fillStyle = "#f00";
  ctx.fillText(emoji, 0, size / 2);
  const red = ctx.getImageData(0, 0, size, size).data;

  let hasVisiblePixel = false;
  for (let i = 0; i < blue.length; i += 4) {
    if (blue[i + 3] > 0 || red[i + 3] > 0) {
      hasVisiblePixel = true;
    }
    if (
      blue[i] !== red[i] ||
      blue[i + 1] !== red[i + 1] ||
      blue[i + 2] !== red[i + 2] ||
      blue[i + 3] !== red[i + 3]
    ) {
      return false;
    }
  }
  return hasVisiblePixel;
}

function detectSupportedEmojiVersion(emojis: EmojiDataEmoji[]): number | null {
  const sampleByVersion = new Map<number, string>();
  for (const item of emojis) {
    if (!item.countryFlag && !sampleByVersion.has(item.version)) {
      sampleByVersion.set(item.version, item.emoji);
    }
  }

  const versions = [...sampleByVersion.keys()].sort((a, b) => b - a);
  for (const version of versions) {
    const sample = sampleByVersion.get(version);
    if (!sample) continue;
    const supported = isEmojiSupported(sample);
    if (supported === null) return null; // Canvas unavailable (e.g. headless jsdom)
    if (supported) return version;
  }
  return null;
}

function capitalize(text: string): string {
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : text;
}

function buildEmojiData(
  locale: Locale,
  rawEmojis: RawEmojibaseEmoji[],
  rawMessages: RawEmojibaseMessages,
): EmojiData {
  const categories: EmojiDataCategory[] = rawMessages.groups
    .filter((group) => group.key !== "component" && group.order !== COMPONENT_GROUP)
    .sort((a, b) => a.order - b.order)
    .map((group) => ({
      index: group.order,
      label: capitalize(group.message),
    }));

  const validCategoryIndices = new Set(categories.map((category) => category.index));

  const skinTones = rawMessages.skinTones.reduce(
    (acc, item) => {
      if (
        item.key === "light" ||
        item.key === "medium-light" ||
        item.key === "medium" ||
        item.key === "medium-dark" ||
        item.key === "dark"
      ) {
        acc[item.key] = item.message;
      }
      return acc;
    },
    {
      light: "light skin tone",
      "medium-light": "medium-light skin tone",
      medium: "medium skin tone",
      "medium-dark": "medium-dark skin tone",
      dark: "dark skin tone",
    } as Record<SkinToneKey, string>,
  );

  const emojis: EmojiDataEmoji[] = [];
  for (const raw of rawEmojis) {
    if (typeof raw.group !== "number" || !validCategoryIndices.has(raw.group)) {
      continue;
    }

    let skins: Record<SkinToneKey, string> | undefined;
    if (raw.skins && raw.skins.length > 0) {
      const mapped: Partial<Record<SkinToneKey, string>> = {};
      for (const skin of raw.skins) {
        if (typeof skin.tone === "number" && skin.tone in SKIN_TONE_BY_CODE) {
          const key = SKIN_TONE_BY_CODE[skin.tone as keyof typeof SKIN_TONE_BY_CODE];
          mapped[key] = skin.emoji;
        }
      }
      if (
        mapped.light &&
        mapped["medium-light"] &&
        mapped.medium &&
        mapped["medium-dark"] &&
        mapped.dark
      ) {
        skins = mapped as Record<SkinToneKey, string>;
      }
    }

    emojis.push({
      emoji: raw.emoji,
      category: raw.group,
      label: raw.label,
      version: raw.version,
      tags: raw.tags ?? [],
      ...(raw.subgroup === COUNTRY_FLAG_SUBGROUP ? { countryFlag: true as const } : {}),
      ...(skins ? { skins } : {}),
    });
  }

  const maxVersion = detectSupportedEmojiVersion(emojis);
  const filteredEmojis =
    maxVersion === null ? emojis : emojis.filter((item) => item.version <= maxVersion);

  return {
    locale,
    emojis: filteredEmojis,
    categories,
    skinTones,
  };
}

export async function resolveOfflineEmojiData(locale: Locale): Promise<EmojiData> {
  const normalized = locale === "ko" ? "ko" : "en";
  const cached = cache.get(normalized);
  if (cached) return cached;

  const [rawEmojisMod, rawMessagesMod] =
    normalized === "ko"
      ? await Promise.all([
          import("emojibase-data/ko/data.json"),
          import("emojibase-data/ko/messages.json"),
        ])
      : await Promise.all([
          import("emojibase-data/en/data.json"),
          import("emojibase-data/en/messages.json"),
        ]);

  const data = buildEmojiData(
    normalized,
    rawEmojisMod.default as RawEmojibaseEmoji[],
    rawMessagesMod.default as RawEmojibaseMessages,
  );
  cache.set(normalized, data);
  return data;
}
