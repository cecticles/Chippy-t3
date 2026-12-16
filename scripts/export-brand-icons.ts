#!/usr/bin/env node

import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import { Command, Flag } from "effect/cli";
import sharp from "sharp";

import { BRAND_ASSET_PATHS } from "./lib/brand-assets.ts";
import { encodePngIco } from "./lib/icon-export.ts";

class IconExportError extends Schema.TaggedError<IconExportError>()("IconExportError", {
  cause: Schema.Defect(),
}) {}

const mobile = "apps/mobile/assets";
const android = "apps/mobile-nitro/android/app/src/main/res/drawable-nodpi";
const ios = "apps/mobile-nitro/ios/ReactNitro";

async function renderIcons(source: Buffer, silhouette: Buffer) {
  const files = new Map<string, Buffer>();
  const mask = Buffer.from(
    '<svg width="1024" height="1024" xmlns="http://www.w3.org/2000/svg"><rect width="1024" height="1024" rx="230"/></svg>',
  );
  const rounded = await sharp(source)
    .composite([{ input: mask, blend: "dest-in" }])
    .png()
    .toBuffer();
  files.set(BRAND_ASSET_PATHS.linuxIconPng, rounded);
  files.set(`${ios}/AppIcon.icon/Assets/Chippy3.png`, source);
  const mark = await sharp(rounded).resize(96).png().toBuffer();
  files.set("assets/chippy3/mark.png", mark);
  files.set(`${ios}/Assets.xcassets/T3Wordmark.imageset/mark.png`, mark);
  files.set(`${android}/ic_t3_wordmark.png`, mark);

  const icons = new Map<string, Buffer>();
  const favicon = [];
  for (const size of [16, 32, 48]) {
    const contents = await sharp(rounded).resize(size).png().toBuffer();
    favicon.push({ size, contents });
    if (size !== 48) icons.set(`favicon-${size}x${size}.png`, contents);
  }
  icons.set("favicon.ico", encodePngIco(favicon));
  icons.set("apple-touch-icon.png", await sharp(source).resize(180).png().toBuffer());
  for (const [name, data] of icons) {
    files.set(`apps/web/public/${name}`, data);
    files.set(`apps/marketing/public/${name}`, data);
    if (!name.startsWith("favicon-")) files.set(`apps/docs/public/${name}`, data);
  }
  for (const size of [192, 512]) {
    files.set(
      `apps/web/public/icon-${size}x${size}.png`,
      await sharp(source).resize(size).png().toBuffer(),
    );
  }
  const webp = await sharp(rounded).resize(384).webp({ quality: 95 }).toBuffer();
  files.set("apps/marketing/src/assets/icon.webp", webp);
  files.set("apps/marketing/src/assets/icon-nightly.webp", webp);

  // Android masks the central 72dp of a 108dp canvas. Extend the navy edge around the artwork.
  const foreground = await sharp(source)
    .resize(264)
    .extend({ top: 84, bottom: 84, left: 84, right: 84, extendWith: "copy" })
    .png()
    .toBuffer();
  files.set(`${mobile}/android-icon-foreground.png`, foreground);
  files.set(`${android}/ic_launcher_foreground.png`, foreground);
  files.set(
    `${mobile}/android-icon-mark.png`,
    await sharp(silhouette, { density: 600 })
      .resize(212)
      .extend({ top: 110, bottom: 110, left: 110, right: 110, background: "transparent" })
      .png()
      .toBuffer(),
  );
  files.set(
    `${mobile}/android-notification-icon.png`,
    await sharp(silhouette, { density: 300 }).resize(96).png().toBuffer(),
  );

  // Match the launch frame of the 640 × 380 welcome illustration at 3x.
  const badge = await sharp(rounded).resize(288).png().toBuffer();
  for (const scheme of ["dark", "light"]) {
    const background = scheme === "dark" ? "#000000" : "#ffffff";
    const layer = scheme === "dark" ? "" : "light/";
    const slot = await sharp(badge)
      .extend({ top: 18, bottom: 18, left: 66, right: 66, background: "transparent" })
      .png()
      .toBuffer();
    files.set(`${mobile}/welcome-motion/${layer}mark.png`, slot);
    files.set(
      `${mobile}/splash/welcome-${scheme}.png`,
      await sharp({ create: { width: 1920, height: 1140, channels: 3, background } })
        .composite([{ input: badge, left: 816, top: 360 }])
        .png()
        .toBuffer(),
    );
  }
  return files;
}

export const exportBrandIcons = Effect.fn("exportBrandIcons")(function* (check: boolean) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* path.fromFileUrl(new URL("..", import.meta.url));
  const source = yield* fs.readFile(path.join(root, BRAND_ASSET_PATHS.appIcon));
  const silhouette = yield* fs.readFile(path.join(root, mobile, "widget/T3Mark.svg"));
  const files = yield* Effect.tryPromise({
    try: () => renderIcons(Buffer.from(source), Buffer.from(silhouette)),
    catch: (cause) => new IconExportError({ cause }),
  });
  for (const [name, contents] of files) {
    const target = path.join(root, name);
    if (check) {
      if (!contents.equals(yield* fs.readFile(target))) {
        return yield* new IconExportError({ cause: `Stale icon: ${name}` });
      }
    } else {
      yield* fs.writeFile(target, contents);
    }
  }
  yield* Console.log(`${check ? "Verified" : "Updated"} ${files.size} Chippy3 icons.`);
});

const command = Command.make(
  "export-brand-icons",
  { check: Flag.Boolean("check").pipe(Flag.withDefault(false)) },
  ({ check }) => exportBrandIcons(check),
);

if (import.meta.main) {
  Command.run(command, { version: "0.0.0" }).pipe(
    Effect.provide(NodeServices.layer),
    NodeRuntime.runMain,
  );
}
