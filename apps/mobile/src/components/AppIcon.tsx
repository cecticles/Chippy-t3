import { Image } from "expo-image";

const appIcon = require("../../../../assets/chippy3/mark.png");

export function AppIcon({ size }: { readonly size: number }) {
  return (
    <Image
      source={appIcon}
      accessibilityIgnoresInvertColors
      style={{ width: size, height: size, borderRadius: size * 0.23 }}
    />
  );
}
