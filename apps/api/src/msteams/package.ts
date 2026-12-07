import { crc32, deflateSync } from "node:zlib";
import { applicationIdUri, TEAMS_SCOPE } from "./service.js";

/** A PNG from a pixel function (RGBA), for the app's two icons. */
export function png(
  width: number,
  height: number,
  pixel: (x: number, y: number) => [number, number, number, number],
): Buffer {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0;
    for (let x = 0; x < width; x++) raw.set(pixel(x, y), y * (width * 4 + 1) + 1 + x * 4);
  }
  const chunk = (type: string, data: Buffer) => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(data.length, 0);
    head.write(type, 4, "latin1");
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])) >>> 0, 0);
    return Buffer.concat([head, data, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/** A ZIP of stored (uncompressed) files: what Teams takes as an app package. */
export function zip(files: { name: string; data: Buffer }[]): Buffer {
  const local: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const f of files) {
    const name = Buffer.from(f.name, "utf8");
    const crc = crc32(f.data) >>> 0;
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(20, 4);
    head.writeUInt16LE(0x0800, 6);
    head.writeUInt32LE(crc, 14);
    head.writeUInt32LE(f.data.length, 18);
    head.writeUInt32LE(f.data.length, 22);
    head.writeUInt16LE(name.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4);
    entry.writeUInt16LE(20, 6);
    entry.writeUInt16LE(0x0800, 8);
    entry.writeUInt32LE(crc, 16);
    entry.writeUInt32LE(f.data.length, 20);
    entry.writeUInt32LE(f.data.length, 24);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt32LE(offset, 42);
    local.push(head, name, f.data);
    central.push(entry, name);
    offset += head.length + name.length + f.data.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, dir, end]);
}

/** A mortarboard: a diamond over a band, in white on the brand colour (or transparent for the outline). */
function cap(size: number, background: [number, number, number, number]) {
  return png(size, size, (x, y) => {
    const u = x / size,
      v = y / size;
    const top = Math.abs(u - 0.5) * 0.9 + Math.abs(v - 0.42) * 2.2 < 0.42;
    const band = u > 0.28 && u < 0.72 && v > 0.5 && v < 0.72;
    return top || band ? [255, 255, 255, 255] : background;
  });
}

const words = {
  en: {
    full: "{product} for {organisation}",
    short: "Trainings, courses and certificates of {organisation}.",
    long: "Your required trainings with their due dates, your team's status if you lead one, and notices about trainings in your activity feed.",
    trainings: "My trainings",
    team: "My team",
    notice: "{title}",
    bot: "AI assistant for your organisation's documents. Answers come only from what you may read, with links to the sources.",
    botLong: " In a personal chat, an AI assistant answers questions about your organisation's documents.",
  },
  de: {
    full: "{product} für {organisation}",
    short: "Schulungen, Kurse und Zertifikate von {organisation}.",
    long: "Ihre Pflichtschulungen mit Fälligkeit, der Stand Ihres Teams, wenn Sie eines führen, und Hinweise zu Schulungen im Aktivitätsfeed.",
    trainings: "Meine Schulungen",
    team: "Mein Team",
    notice: "{title}",
    bot: "KI-Assistent für die Dokumente Ihrer Organisation. Antworten nur aus dem, was Sie lesen dürfen, mit Links zu den Quellen.",
    botLong: " Im persönlichen Chat beantwortet ein KI-Assistent Fragen zu den Dokumenten Ihrer Organisation.",
  },
};
const fill = (s: string, organisation: string, product = "") =>
  s.replace("{product}", () => product).replace("{organisation}", () => organisation);

/**
 * What the package says, as a number: raised whenever its texts or contents change, so the admin page
 * asks for a new upload and the download gets a new version Teams takes as an update. 2: the bot says
 * it is an AI assistant (Art. 50 (1) AI Act). 3: the icons may come from the operator's mascot (ADR
 * 0373); a new set of the operator's also gives a new version (teams_apps.package_icons). 4: the app's
 * name and developer are the operator's product name (ADR 0500), no longer a name in the code.
 */
export const TEAMS_PACKAGE_REVISION = 4;

/**
 * The Teams app package of one organisation (ADR 0072): manifest 1.17 with its own Entra app for
 * single sign-on, two personal tabs served by the API, the activity type for notices, English and
 * German, and the two icons, named with the operator's product name (ADR 0500). With `bot`, the
 * knowledge bot (ADR 0090) as a personal chat. With `icons`, the operator's mascot symbols made to
 * Teams' sizes (msteams/icons.ts), else generated ones.
 */
export function teamsPackage(input: {
  appId: string;
  version: number;
  clientId: string;
  organisation: string;
  /** The operator's product name (platform_operator.product_name). */
  product: string;
  apiUrl: string;
  webUrl: string;
  bot?: boolean;
  icons?: { color: Buffer; outline: Buffer } | null;
}): Buffer {
  const api = new URL(input.apiUrl);
  const tab = (entity: "trainings" | "team") => `${input.apiUrl.replace(/\/$/, "")}/v1/teams/tab?view=${entity}`;
  const en = words.en;
  const manifest = {
    $schema: "https://developer.microsoft.com/json-schemas/teams/v1.17/MicrosoftTeams.schema.json",
    manifestVersion: "1.17",
    version: `1.0.${input.version}`,
    id: input.appId,
    developer: {
      name: input.product.slice(0, 32),
      websiteUrl: input.webUrl,
      privacyUrl: `${input.webUrl}/privacy`,
      termsOfUseUrl: `${input.webUrl}/imprint`,
    },
    name: { short: input.product.slice(0, 30), full: fill(en.full, input.organisation, input.product).slice(0, 100) },
    description: {
      short: fill(en.short, input.organisation).slice(0, 80),
      full: input.bot ? en.long + en.botLong : en.long,
    },
    icons: { color: "color.png", outline: "outline.png" },
    accentColor: "#1E3A8A",
    staticTabs: [
      { entityId: "trainings", name: en.trainings, contentUrl: tab("trainings"), scopes: ["personal"] },
      { entityId: "team", name: en.team, contentUrl: tab("team"), scopes: ["personal"] },
    ],
    // The bot is the organisation's Entra app, registered as an Azure Bot; personal chats only.
    ...(input.bot
      ? {
          bots: [
            {
              botId: input.clientId,
              scopes: ["personal"],
              isNotificationOnly: false,
              supportsFiles: false,
              commandLists: [
                {
                  scopes: ["personal"],
                  commands: [
                    { title: "help", description: en.bot.slice(0, 128) },
                    { title: "new", description: "Start a new conversation" },
                  ],
                },
              ],
            },
          ],
        }
      : {}),
    permissions: ["identity"],
    validDomains: [api.host, new URL(input.webUrl).host],
    webApplicationInfo: { id: input.clientId, resource: applicationIdUri(input.apiUrl, input.clientId) },
    activities: {
      activityTypes: [{ type: "academyNotice", description: "A notice about a training", templateText: en.notice }],
    },
    localizationInfo: { defaultLanguageTag: "en", additionalLanguages: [{ languageTag: "de", file: "de.json" }] },
  };
  const de = words.de;
  const german = {
    $schema: "https://developer.microsoft.com/json-schemas/teams/v1.17/MicrosoftTeams.Localization.schema.json",
    "name.short": input.product.slice(0, 30),
    "name.full": fill(de.full, input.organisation, input.product).slice(0, 100),
    "description.short": fill(de.short, input.organisation).slice(0, 80),
    "description.full": input.bot ? de.long + de.botLong : de.long,
    "staticTabs[0].name": de.trainings,
    "staticTabs[1].name": de.team,
    "activities.activityTypes[0].description": "Ein Hinweis zu einer Schulung",
    "activities.activityTypes[0].templateText": de.notice,
    ...(input.bot
      ? {
          "bots[0].commandLists[0].commands[0].title": "hilfe",
          "bots[0].commandLists[0].commands[0].description": de.bot.slice(0, 128),
          "bots[0].commandLists[0].commands[1].title": "neu",
          "bots[0].commandLists[0].commands[1].description": "Ein neues Gespräch beginnen",
        }
      : {}),
  };
  return zip([
    { name: "manifest.json", data: Buffer.from(JSON.stringify(manifest, null, 2)) },
    { name: "de.json", data: Buffer.from(JSON.stringify(german, null, 2)) },
    { name: "color.png", data: input.icons?.color ?? cap(192, [30, 58, 138, 255]) },
    { name: "outline.png", data: input.icons?.outline ?? cap(32, [0, 0, 0, 0]) },
  ]);
}

export { TEAMS_SCOPE };
