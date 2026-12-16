# Chippy3 artwork

All release channels use the selected [Dipped design](./chippy3/Chippy3-Dipped.png). Development and nightly labels still distinguish the builds.

- The full-bleed 1024 px PNG is the source for iOS, web, Linux, Android, and the in-app mark.
- The matching [Windows ICO](./chippy3/Chippy3-Dipped.ico) and [macOS ICNS](./chippy3/Chippy3-Dipped.icns) are native originals. The desktop packager uses [mac.png](./chippy3/mac.png), the 1024 px rendition extracted from the ICNS with `iconutil -c iconset`.
- The [monochrome mark](../apps/mobile/assets/widget/T3Mark.svg) supplies the Android themed icon and notifications. Keep the native widget copies in sync when changing the silhouette.

Run `vp run icons:export` in the repository root to regenerate derived assets and `vp run icons:check` to verify them. Commit the source and generated files together.
