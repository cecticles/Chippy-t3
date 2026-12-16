<p align="center">
  <img src="./assets/chippy3/rounded.png" width="96" height="96" alt="Chippy3" />
</p>

<h1 align="center">Chippy3</h1>

Chippy3 is an unofficial fork of [T3 Code](https://github.com/pingdotgg/t3code), independently maintained without affiliation with or endorsement by T3 Tools, Inc.

Chippy3 runs the coding agents on your machine and gives them one fast interface. Start a thread at your desk, then approve the next step from your phone.

It works with Claude Code, Codex, OpenCode, Grok Build, Antigravity, Kiro, Pi, Muse Code, fx, and any [ACP](./docs/user/providers-acp.md) agent. If an agent is set up on your computer, Chippy3 can control it.

## What you get

- **Your subscriptions.** Chippy3 does not resell tokens. It drives the agents you are already signed in to.
- **Every agent in one place.** Change models in the middle of a thread. Let Claude hand a task to Codex.
- **Desktop, web, and phone.** One server, and every client shows the same threads. There are apps for iOS and Android.
- **Remote ready.** Run agents on any machine. Connect over your local network, Tailscale, or [T3 Connect](./docs/user/remote-access.md).
- **Git built in.** Each thread can work in its own worktree. Review the diff, then commit, push, and open a pull request with one button.
- **Fast.** Performance is a feature here. We measure it, and we treat a dropped frame as a bug.
- **Open.** Source code is MIT licensed. If you don't like something, fork it under your own branding (see [Trademarks and forks](#trademarks-and-forks)).

## Run Chippy3

Follow the [development setup](./docs/operations/00_development.md#first-checkout) in this checkout. With Vite+ installed, run:

```sh
vp i
vp run dev
```

Use the local URL printed by the dev server. Check [Chippy3 releases](https://github.com/cecticles/Chippy-t3/releases) for packaged builds. The upstream app stores, package managers and `t3` npm package distribute T3 Code.

The packaged desktop app starts with its own profile. Chippy3 stores its local server data in `~/.chippy3/userdata` and its macOS browser profile in `~/Library/Application Support/chippy3`. It leaves T3 Code's threads, credentials and settings in place. An explicit `T3CODE_HOME` overrides the server location, so leave it unset to keep the defaults separate.

Maintainers can [prepare a macOS release](./docs/operations/03_release.md#chippy3-for-apple-silicon) from GitHub Actions.

### Sign in to an agent

Chippy3 needs one agent that is installed and signed in. For example, install [Claude Code](https://claude.com/product/claude-code) and run `claude auth login`, or install [Codex CLI](https://developers.openai.com/codex/cli) and run `codex login`.

[Provider setup](./docs/user/install.md#providers) has the steps for each agent.

## Documentation

- [Install and first run](./docs/user/install.md)
- [Remote access from a phone or another machine](./docs/user/remote-access.md)
- [Permission modes](./docs/user/permission-modes.md)
- [Source control](./docs/user/source-control.md)
- [Connect outside agents over MCP](./docs/user/outside-agents.md)
- [FAQ](./docs/user/faq.md)

[All docs](./docs/README.md) has the full list.

## Contributing

Report Chippy3 issues in [this fork](https://github.com/cecticles/Chippy-t3/issues). The [architecture overview](./docs/internals/01_architecture.md) explains how the clients and server fit together.

## License

The source code is licensed under the [MIT License](./LICENSE).

## Trademarks and forks

The upstream [trademark policy](./TRADEMARK.md) covers T3 Code, T3 Connect and other T3 Tools marks. References to upstream software and services identify those products.
