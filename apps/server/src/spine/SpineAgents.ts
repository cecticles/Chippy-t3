// oxlint-disable-next-line effecttsgo/node-builtin-import -- Health proofs use synchronous, timing-safe verification against the local bridge key.
import * as NodeCrypto from "node:crypto";
import * as Schema from "effect/Schema";
import { isWithinRoot } from "../workspace/KnownWorkspaces.ts";
import {
  CommandId,
  resolveProjectProviderInstanceEnabled,
  MessageId,
  ThreadId,
  type Project,
  SpineError,
  type ProjectId,
  type ModelSelection,
  type ServerProvider,
} from "@t3tools/contracts";
import * as HostProcess from "@t3tools/shared/HostProcess";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import { resolveNewThreadModelSelection } from "@t3tools/shared/usageLimits";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";

import * as ServerConfig from "../config.ts";
import * as ThreadLaunch from "../orchestration-v2/ThreadLaunchService.ts";
import * as ThreadManagement from "../orchestration-v2/ThreadManagementService.ts";
import * as ProjectService from "../project/ProjectService.ts";
import * as ProviderRegistry from "../provider/ProviderRegistry.ts";
import * as ServerSettings from "../serverSettings.ts";
import { BridgeError, ClaimEnvironment, listen, type Request } from "./SpineAgentProtocol.ts";

export class SpineAgents extends Context.Service<
  SpineAgents,
  {
    readonly startEnv: Effect.Effect<
      { readonly T3CODE_SPINE_AGENT_PORT: string; readonly T3CODE_SPINE_AGENT_TOKEN_FILE: string },
      BridgeError
    >;
    readonly checkWorkflow: (
      project: Project,
      workflow: Schema.Json,
    ) => Effect.Effect<void, SpineError>;
    readonly verifyHealth: (nonce: string, proof: string) => boolean;
  }
>()("t3/spine/SpineAgents") {}

const encodeClaims = Schema.encodeEffect(Schema.fromJsonString(ClaimEnvironment));

function idOf(project: ProjectId, name: string) {
  return ThreadId.make(
    "spine-" +
      NodeCrypto.createHash("sha256")
        .update(JSON.stringify([project, name]))
        .digest("hex"),
  );
}

function selectionFor(
  start: { readonly provider: string; readonly model: string; readonly reasoning: string },
  providers: readonly ServerProvider[],
  selection: ModelSelection | null,
): ModelSelection | undefined {
  const driver = start.provider === "claude" ? "claudeAgent" : start.provider;
  const candidates = providers.filter((p) => p.enabled && (!driver || p.driver === driver));
  const provider =
    candidates.find((p) => p.instanceId === selection?.instanceId) ??
    (driver && candidates.length === 1 ? candidates[0] : undefined);
  if (!provider) return undefined;
  const current = provider.instanceId === selection?.instanceId ? selection : null;
  const model =
    start.model ||
    current?.model ||
    provider.models.find((m) => m.isDefault)?.slug ||
    provider.models[0]?.slug;
  if (!model) return undefined;
  const matching = provider.models.find((m) => m.slug === model);
  const reasoning = matching?.capabilities?.optionDescriptors?.find(
    (d) =>
      d.type === "select" &&
      (d.role === "reasoning" || d.id === "reasoningEffort") &&
      d.options.some((o) => o.id === start.reasoning),
  );
  const options = current?.model === model ? (current.options ?? []) : [];
  return {
    instanceId: provider.instanceId,
    model,
    options: reasoning
      ? [
          ...options.filter((o) => o.id !== reasoning.id),
          { id: reasoning.id, value: start.reasoning },
        ]
      : options,
  };
}

const isWorkflow = Schema.is(
  Schema.Struct({
    steps: Schema.Array(
      Schema.Struct({
        stageKey: Schema.String,
        runLevel: Schema.String,
        settings: Schema.NullishOr(
          Schema.Struct({
            provider: Schema.optional(Schema.String),
            model: Schema.optional(Schema.String),
          }),
        ),
      }),
    ),
  }),
);

const make = Effect.gen(function* () {
  const env = yield* HostProcess.Environment;
  const folder = env.T3CODE_SPINE_DIR?.trim();
  const unavailable = SpineAgents.of({
    startEnv: Effect.fail(new BridgeError()),
    verifyHealth: () => false,
    checkWorkflow: Effect.fn("SpineAgents.checkWorkflow")(() =>
      Effect.fail(new SpineError({ message: "The Spine agent bridge is unavailable." })),
    ),
  });
  if (!folder) return unavailable;
  const config = yield* ServerConfig.ServerConfig;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const threads = yield* ThreadManagement.ThreadManagementService;
  const launches = yield* ThreadLaunch.ThreadLaunchService;
  const projects = yield* ProjectService.ProjectService;
  const providers = yield* ProviderRegistry.ProviderRegistry;
  const settings = yield* ServerSettings.ServerSettingsService;
  const windows = (yield* HostProcess.Platform) === "win32";
  const helper =
    env.LEWIS_CLAIM_HELPER?.trim() ||
    path.join(config.stateDir, "spine", "app", windows ? "lewis-claim.exe" : "lewis-claim");
  const file = path.join(config.secretsDir, "spine-agent-token");
  const port = Number(env.T3CODE_SPINE_AGENT_PORT ?? 4174);

  const prompt = Effect.fn("SpineAgents.prompt")(function* (skill: string, message: string) {
    const name = skill || (message.startsWith("Worker entry only") ? "lewis-claim" : "");
    if (!name) return message;
    if (!/^[a-zA-Z0-9_-]+$/.test(name)) return yield* new BridgeError();
    const location = path.join(folder, "skills", name, "SKILL.md");
    return (yield* fs.exists(location))
      ? `[$${name}](${location})\n\n${message}`
      : `/${name}\n\n${message}`;
  });

  const projectModels = Effect.fn("SpineAgents.projectModels")(function* (project: Project) {
    const defaults = resolveProjectSettings(
      yield* settings.getSettings,
      project.id,
      project,
    ).settings;
    const choices = (yield* providers.getProviders).filter((provider) =>
      resolveProjectProviderInstanceEnabled(defaults, project.id, provider.instanceId),
    );
    const { selection } = resolveNewThreadModelSelection({
      defaultSelection: defaults.defaultModelSelection,
      fallbackSelection: defaults.fallbackModelSelection,
      providers: choices,
      settings: defaults,
      projectId: project.id,
      now: yield* Clock.currentTimeMillis,
    });
    return { defaults, choices, selection };
  });

  const checkWorkflow = Effect.fn("SpineAgents.checkWorkflow")(function* (
    project: Project,
    workflow: Schema.Json,
  ) {
    if (!isWorkflow(workflow))
      return yield* new SpineError({ message: "Spine returned an invalid workflow." });
    const steps = workflow.steps.filter(
      (step) => step.stageKey !== "signOff" && step.stageKey !== "mapFinished",
    );
    if (steps.length === 0) return;
    const { choices, selection } = yield* projectModels(project).pipe(
      Effect.tapError((cause) => Effect.logDebug("Spine provider selection failed", cause._tag)),
      Effect.mapError(
        () => new SpineError({ message: "Could not read the project's provider settings." }),
      ),
    );
    for (const step of steps) {
      const provider = step.settings?.provider ?? "";
      const model = selectionFor(
        { provider, model: step.settings?.model ?? "", reasoning: "" },
        choices,
        selection,
      );
      if (!model)
        return yield* new SpineError({
          message: provider
            ? `Select an available ${provider} instance for this project or change the workflow provider.`
            : "Choose a default model for this project or set a provider on each agent step.",
        });
      const driver = choices.find((p) => p.instanceId === model.instanceId)?.driver;
      if (
        (step.runLevel === "prd" || step.runLevel === "ticket") &&
        driver !== "pi" &&
        driver !== "claudeAgent" &&
        driver !== "codex"
      ) {
        return yield* new SpineError({
          message: "Steps that claim work require Pi, Claude or Codex.",
        });
      }
    }
  });

  const handle = Effect.fn("SpineAgents.handle")(function* (request: Request) {
    if (request.op === "find") {
      const id = idOf(request.projectId, request.name);
      const shell = yield* threads.getThreadShell(id);
      return shell && !shell.deletedAt && shell.projectId === request.projectId ? id : null;
    }
    if (request.op === "start") {
      const { start } = request;
      const project = yield* projects.getById(start.projectId);
      if (
        Option.isNone(project) ||
        path.resolve(start.env.LEWIS_CLAIM_HELPER) !== path.resolve(helper)
      )
        return yield* new BridgeError();
      if (
        start.cwd &&
        !isWithinRoot(
          path,
          yield* fs.realPath(start.cwd),
          yield* fs.realPath(project.value.workspaceRoot),
        )
      )
        return yield* new BridgeError();
      const { defaults, choices, selection } = yield* projectModels(project.value);
      const modelSelection = selectionFor(start, choices, selection);
      if (!modelSelection) return yield* new BridgeError();
      const id = idOf(start.projectId, start.name);
      const text = yield* prompt(start.skill, start.message);
      yield* fs.writeFileString(
        path.join(config.secretsDir, id + ".json"),
        yield* encodeClaims(start.env),
        { mode: 0o600 },
      );
      const launched = yield* launches.launch({
        commandId: CommandId.make(id),
        threadId: id,
        projectId: start.projectId,
        title: start.name.replace(/ · [a-f0-9]{32}$/, ""),
        titleRenamed: true,
        modelSelection,
        runtimeMode: defaults.defaultRuntimeMode,
        interactionMode: "default",
        workspaceStrategy:
          !start.cwd || path.resolve(start.cwd) === path.resolve(project.value.workspaceRoot)
            ? { type: "root" }
            : { type: "existing_worktree", worktreePath: start.cwd },
        initialMessage: { messageId: MessageId.make(id), text, attachments: [] },
        createdBy: "system",
        creationSource: "server",
      });
      return { id: launched.threadId, after: -1 };
    }
    const threadId = ThreadId.make(request.sessionId);
    const shell = yield* threads.getThreadShell(threadId);
    if (!shell || shell.deletedAt) {
      switch (request.op) {
        case "status":
          return "missing";
        case "stop":
          return true;
        case "wait":
          return { value: "interrupted", seq: request.after };
        default:
          return yield* new BridgeError();
      }
    }
    const projectId = shell.projectId;
    const active = shell.activeRunId !== null || shell.status === "queued";
    switch (request.op) {
      case "send": {
        const id = "spine-" + NodeCrypto.randomUUID();
        const sent = yield* threads.sendToThread({
          projectId,
          threadId,
          commandId: CommandId.make(id),
          messageId: MessageId.make(id),
          text: yield* prompt(request.skill, request.message),
          attachments: [],
          mode: "queue",
          createdBy: "system",
          creationSource: "server",
        });
        return sent.run.ordinal - 1;
      }
      case "status":
        return shell.pendingRuntimeRequest && shell.pendingRuntimeRequest.blocking !== false
          ? "waiting"
          : active
            ? "running"
            : "idle";
      case "stop": {
        // Cancelling the active turn first can let its queued follow-up start.
        const { runs } = yield* threads.getThreadRecords(threadId, ["runs"]);
        for (const queued of runs.filter((run) => run.status === "queued")) {
          yield* threads.interruptThread({
            projectId,
            threadId,
            runId: queued.id,
            commandId: CommandId.make("spine-cancel-" + NodeCrypto.randomUUID()),
            reason: "Spine cancelled the queued turn",
          });
        }
        yield* threads.interruptThread({
          projectId,
          threadId,
          commandId: CommandId.make("spine-stop-" + NodeCrypto.randomUUID()),
          reason: "Spine stopped the stage",
        });
        const waited = yield* threads.waitForThread({ projectId, threadId, timeoutMs: 12_000 });
        const current = yield* threads.getThreadShell(threadId);
        return (
          !waited.timedOut &&
          (!current || (current.activeRunId === null && current.status !== "queued"))
        );
      }
      case "wait": {
        const { runs, providerThreads } = yield* threads.getThreadRecords(threadId, [
          "runs",
          "providerThreads",
        ]);
        const next = runs.find((r) => r.ordinal > request.after);
        if (!next) return null;
        const used = providerThreads.find(
          (t) => t.id === (next.providerThreadId ?? shell.activeProviderThreadId),
        )?.contextUsage?.usedTokens;
        if (
          request.budget !== null &&
          used !== undefined &&
          used >= request.budget &&
          !ThreadManagement.isTerminalRunStatus(next.status)
        ) {
          return { value: "budget", seq: next.ordinal, used };
        }
        const { run, timedOut } = yield* threads.waitForThread({
          projectId,
          threadId,
          runId: next.id,
          timeoutMs: request.budget === null ? 20_000 : 2_000,
        });
        if (timedOut || !run) return null;
        // waitForThread follows restart continuations. An explicit Stop must never restart work.
        const value =
          run.status === "completed" ? "ok" : run.status === "failed" ? "failed" : "stopped";
        const finalUsage =
          request.budget === null
            ? used
            : ((yield* threads.getThreadRecords(threadId, [
                "providerThreads",
              ])).providerThreads.find((thread) => thread.id === run.providerThreadId)?.contextUsage
                ?.usedTokens ?? used);
        return {
          value,
          seq: run.ordinal,
          used: finalUsage,
          error: value === "failed" ? (yield* threads.getThreadShell(threadId))?.lastError : null,
        };
      }
      case "notes":
      case "messages": {
        const { runs, messages } = yield* threads.getThreadRecords(threadId, ["runs", "messages"]);
        if (request.op === "notes") {
          const after = request.after;
          const ids = new Set(runs.filter((r) => r.ordinal > after).map((r) => r.id));
          return messages
            .filter((m) => m.role === "assistant" && m.runId && ids.has(m.runId))
            .map((m) => m.text)
            .join("\n");
        }
        const sent = new Set(
          request.sentAfter.map(
            (position) => runs.find((r) => r.ordinal > position)?.userMessageId,
          ),
        );
        return messages
          .filter((m) => m.role !== "system" && !sent.has(m.id) && m.text.trim())
          .map((m) => ({ from: m.role === "user" ? "Person" : "Agent", text: m.text }));
      }
    }
  });

  const setup = Effect.gen(function* () {
    if (!path.isAbsolute(folder) || !Number.isInteger(port) || port < 1 || port > 65535)
      return unavailable;
    yield* fs.makeDirectory(config.secretsDir, { recursive: true, mode: 0o700 });
    if (!(yield* fs.exists(file))) {
      yield* fs.writeFileString(file, NodeCrypto.randomBytes(32).toString("hex"), {
        flag: "wx",
        mode: 0o600,
      });
    }
    const token = yield* fs.readFileString(file);
    if (!/^[a-f0-9]{64}$/.test(token)) return unavailable;
    const key = Buffer.from(token, "hex");
    yield* listen(port, key, handle);
    return SpineAgents.of({
      checkWorkflow,
      startEnv: Effect.succeed({
        T3CODE_SPINE_AGENT_PORT: String(port),
        T3CODE_SPINE_AGENT_TOKEN_FILE: file,
      }),
      verifyHealth: (nonce, proof) =>
        /^[a-f0-9]{64}$/.test(proof) &&
        NodeCrypto.timingSafeEqual(
          Buffer.from(proof, "hex"),
          NodeCrypto.createHmac("sha256", key).update(`health:${nonce}`).digest(),
        ),
    });
  });
  return yield* setup.pipe(Effect.orElseSucceed(() => unavailable));
});

export const layer = Layer.effect(SpineAgents, make);
