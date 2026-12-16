---
name: publish-chippy3
description: Manually build and verify Chippy3 desktop releases for macOS Apple Silicon or Windows x64, create a GitHub release draft, or add missing installers to an existing release in cecticles/Chippy-t3. Use when asked to publish Chippy3 or recover a failed release build.
---

# Publish Chippy3 manually

Use `gh` with `-R cecticles/Chippy-t3` throughout. Never release to upstream. Confirm `git remote get-url origin` identifies this fork and `gh` has write access. Use a stable `X.Y.Z` version (no leading zeros), `tag=v$version`, and only the platforms requested. Ask if the version or scope is unclear. **Draft by default**; publish or add public files only on explicit request.

## Pin the source

- Fetch `origin/main`. Check `gh release view "$tag" -R cecticles/Chippy-t3 --json isDraft,targetCommitish,tagName,body,assets,url`, remote tags, and active release runs. Distinguish a missing release from an API failure. Don't race another publisher, move a tag, or replace an existing installer.
- Existing tag: `git fetch --no-tags origin "refs/tags/$tag"` and save `sha=$(git rev-parse 'FETCH_HEAD^{commit}')` immediately. For an untagged draft, require its exact target commit. For a new release use the fetched `origin/main` SHA unless the user specified another pushed commit. Use this same full SHA for all builds and the release.
- Only build trusted commits. Save `skill` as this directory's absolute path. Use `git worktree add --detach <sibling-path> "$sha"` and run `vp i --frozen-lockfile` there. Stage outputs outside the repo, never from a dirty checkout or personal profile. For both platforms, start Windows first and build the Mac locally from `$sha` in a separate worktree.

## Mac (Apple Silicon)

On an Apple Silicon Mac with Xcode Command Line Tools and Rust's `aarch64-apple-darwin` target, set `out` to an empty absolute output directory. From the pinned checkout:

```bash
set -euo pipefail
node scripts/build-desktop-artifact.ts --platform mac --target dmg --arch arm64 --build-version "$version" --output-dir "$out"
base="Chippy3-$version-arm64"
hdiutil verify "$out/$base.dmg"
unzip -tq "$out/$base.zip"
mount=$(mktemp -d)
hdiutil attach -nobrowse -readonly -mountpoint "$mount" "$out/$base.dmg"
trap 'hdiutil detach "$mount"' EXIT
export CHIPPY_APP="$mount/Chippy3.app"
plist="$CHIPPY_APP/Contents/Info.plist"
test "$(plutil -extract CFBundleIdentifier raw "$plist")" = com.cecticles.chippy3
test "$(plutil -extract CFBundleShortVersionString raw "$plist")" = "$version"
node scripts/smoke-desktop-app.ts --executable "$skill/launch-mac.sh" --artifacts-dir "$out/smoke"
```

The wrapper confines Electron to the disposable home seeded by the smoke test. Stage only the DMG and ZIP. These are ad hoc signed, not notarized; do not publish updater metadata for them.

## Windows x64 from a Mac

Use the bundled `windows.yml` as a **temporary** GitHub Actions workflow. It only builds and uploads a three-day artifact, with no release credentials. Tell the user about the temporary branch. Don't merge it. Starting from a clean sibling worktree at `$sha`:

```bash
set -euo pipefail
branch="build/chippy3-windows-v$version"
git switch -c "$branch" "$sha"
file=.github/workflows/chippy3-windows-build.yml
test ! -e "$file"
cp "$skill/windows.yml" "$file"
git add -- "$file"
git commit -m "build: package Chippy3 $version on Windows x64" -- "$file"
test "$(git rev-parse HEAD~1)" = "$sha"
test "$(git diff --name-only "$sha" HEAD)" = "$file"
vp run check:changed "$sha"
build=$(git rev-parse HEAD)
git push --force-with-lease="refs/heads/$branch:" origin "HEAD:refs/heads/$branch"
```

The empty lease requires a **new** remote branch. The workflow builds its single commit's parent. It omits the optional bytecode cache to stay within the 80-file limit, installs the EXE silently and runs the native and server bundle checks on that installation. Find the run matching `$build`, branch and workflow path with `gh run list -R cecticles/Chippy-t3 --commit "$build"`. Require success. Never use an artifact from another run. Download with `gh run download "$run" -R cecticles/Chippy-t3 -n chippy3-win-x64 -D "$win"` into an empty directory. Require just `Chippy3-$version-x64.exe` and `SHA256SUMS`. Compare the EXE's SHA-256 to the single expected filename and digest in that file (allow CRLF). This native Windows installer is unsigned, without WSL or automatic updates.

## Release and verify

1. Recheck tag, release state and assets. For new releases calculate `shasum -a 256` on the explicit installer and archive filenames from inside staging, writing `SHA256SUMS` with bare names. Never upload a directory glob, logs, blockmaps or `latest*.yml`. Note supported CPU, signing limitations and macOS Gatekeeper / Windows SmartScreen warnings.
2. New release: `gh release create "$tag" -R cecticles/Chippy-t3 --target "$sha" --draft --title "Chippy3 $version" --notes-file "$notes"` with the explicit files and manifest appended. Verify the draft before publishing. Use `gh release edit "$tag" -R cecticles/Chippy-t3 --draft=false` only when requested. Publishing a tag may trigger a separate release workflow; don't dispatch it again.
3. Existing release: preserve its state, notes and files. Stop if immutable. Download and verify its checksum list against GitHub asset digests, retain all entries, and append only the verified new file(s). Upload missing binaries with `gh release upload` without `--clobber`. Verify their remote digests first. Upload the combined manifest under a temporary name, verify it, then rename the old manifest to a backup and the new one to `SHA256SUMS` using the release assets API. Restore the backup on failure. Delete only the backup after verification. Amend the notes to cover the added platform.
4. Verify GitHub's asset names, sizes, `uploaded` states and `sha256:` digests against local outputs, and check the published tag resolves to `$sha`. Report the release link and any untested platforms. Clean up only worktrees and temporary branches created for this run. Delete the Windows branch with `git push --force-with-lease="refs/heads/$branch:$build" origin ":refs/heads/$branch"` so another user's changes cannot be removed.
