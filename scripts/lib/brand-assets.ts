export const BRAND_ASSET_PATHS = {
  appIcon: "assets/chippy3/Chippy3-Dipped.png",
  macIconPng: "assets/chippy3/mac.png",
  linuxIconPng: "assets/chippy3/rounded.png",
  windowsIconIco: "assets/chippy3/Chippy3-Dipped.ico",
} as const;

export type WebAssetBrand = "development" | "nightly" | "production";

export const WEB_ASSET_CHANNELS = ["latest", "nightly"] as const;

export type WebAssetChannel = (typeof WEB_ASSET_CHANNELS)[number];

export function resolveWebAssetBrandForChannel(channel: WebAssetChannel): WebAssetBrand {
  return channel === "nightly" ? "nightly" : "production";
}

export interface IconOverride {
  readonly sourceRelativePath: string;
  readonly targetRelativePath: string;
}

const WEB_ICON_TARGET_FILENAMES = {
  faviconIco: "favicon.ico",
  favicon16Png: "favicon-16x16.png",
  favicon32Png: "favicon-32x32.png",
  appleTouchIconPng: "apple-touch-icon.png",
  icon192Png: "icon-192x192.png",
  icon512Png: "icon-512x512.png",
} as const;

export function resolveWebIconOverrides(
  _brand: WebAssetBrand,
  targetDirectory: string,
): ReadonlyArray<IconOverride> {
  return Object.values(WEB_ICON_TARGET_FILENAMES).map((file) => ({
    sourceRelativePath: `apps/web/public/${file}`,
    targetRelativePath: `${targetDirectory}/${file}`,
  }));
}

export const DEVELOPMENT_ICON_OVERRIDES = resolveWebIconOverrides("development", "dist/client");
