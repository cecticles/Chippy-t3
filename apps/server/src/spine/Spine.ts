import { SpineError, type SpineRequest } from "@t3tools/contracts";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as FileSystem from "effect/FileSystem";
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";

import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import * as ServerConfig from "../config.ts";
import * as ProcessRunner from "../processRunner.ts";
import * as ProjectService from "../project/ProjectService.ts";
import * as SpineAgents from "./SpineAgents.ts";

const tokenName = "t3-spine";
const isInfo = Schema.is(
  Schema.Struct({
    spineVersion: Schema.String,
    apiVersion: Schema.Literal("v1"),
    capabilities: Schema.Array(Schema.String),
  }),
);
const isHealthy = Schema.is(Schema.Struct({ ok: Schema.Literal(true), proof: Schema.String }));
const isInvalidWorkflow = Schema.is(
  Schema.Struct({ valid: Schema.Literal(false), errors: Schema.Array(Schema.Json) }),
);
const isRefusal = Schema.is(Schema.Struct({ message: Schema.String }));

export class Spine extends Context.Service<
  Spine,
  {
    readonly request: (input: SpineRequest) => Effect.Effect<Schema.Json, SpineError>;
  }
>()("t3/spine/Spine") {}

const make = Effect.gen(function* () {
  const env = yield* HostProcess.Environment;
  const folder = env.T3CODE_SPINE_DIR?.trim();
  if (!folder) {
    return Spine.of({
      request: Effect.fn("Spine.request")(function* (input: SpineRequest) {
        if (input.action === "status" || input.action === "activity") return { state: "off" };
        return yield* new SpineError({
          message: "Set T3CODE_SPINE_DIR on the server to enable Spine.",
        });
      }),
    });
  }

  const config = yield* ServerConfig.ServerConfig;
  const random = yield* SecureRandom.SecureRandom;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const runner = yield* ProcessRunner.ProcessRunner;
  const secrets = yield* ServerSecretStore.ServerSecretStore;
  const projects = yield* ProjectService.ProjectService;
  const agents = yield* SpineAgents.SpineAgents;
  const client = HttpClient.withScope(yield* HttpClient.HttpClient);
  const windows = (yield* HostProcess.Platform) === "win32";
  const port = Number(env.SPINE_PORT ?? 4173);
  const origin = `http://127.0.0.1:${port}`;
  const scriptFile = (name: string) => path.join(folder, name + (windows ? ".ps1" : ".sh"));
  const tokenLock = yield* Semaphore.make(1);
  const lifecycleLock = yield* Semaphore.make(1);

  const script = Effect.fn("Spine.script")(function* (
    name: "start" | "stop" | "cli",
    ...args: string[]
  ) {
    const bridge =
      name === "start"
        ? yield* agents.startEnv.pipe(
            Effect.tapError((cause) => Effect.logDebug("Spine request failed", cause._tag)),
            Effect.mapError(
              () =>
                new SpineError({
                  message: "Spine could not connect to T3. Check the agent bridge port.",
                }),
            ),
          )
        : {};
    const file = scriptFile(name);
    const result = yield* runner
      .run({
        command: windows ? "powershell.exe" : "/bin/sh",
        args: windows ? ["-NoProfile", "-NonInteractive", "-File", file, ...args] : [file, ...args],
        cwd: folder,
        env: {
          SPINE_PORT: String(port),
          SPINE_DATA_DIR: path.join(config.stateDir, "spine"),
          SPINE_INSTALL_SKILLS: env.SPINE_INSTALL_SKILLS === "1" ? "1" : "0",
          ...bridge,
        },
        maxOutputBytes: 8192,
        timeout: name === "start" ? "130 seconds" : "25 seconds",
      })
      .pipe(
        Effect.withTracerEnabled(false),
        Effect.tapError((cause) => Effect.logDebug("Spine request failed", cause._tag)),
        Effect.mapError(
          () =>
            new SpineError({
              message: `Spine ${name} script failed. Check the server installation.`,
            }),
        ),
      );
    if (result.code !== 0 && !(args[1] === "revoke" && result.code === 1)) {
      return yield* new SpineError({
        message:
          result.code === 2
            ? "Spine has no build for this server. Publish it for the host platform first."
            : `Spine ${name} script failed. Check the Spine log on the server.`,
      });
    }
    return result.stdout;
  });

  // A polling client and a command can encounter the same revoked token concurrently.
  let cached: string | undefined;
  const token = Effect.fn("Spine.token")(function* (rejected: string | undefined) {
    if (cached === undefined) {
      const stored = yield* secrets.get(tokenName).pipe(
        Effect.tapError((cause) => Effect.logDebug("Spine credential read failed", cause._tag)),
        Effect.mapError(() => new SpineError({ message: "Could not read the Spine credential." })),
      );
      if (Option.isSome(stored)) cached = new TextDecoder().decode(stored.value);
    }
    if (cached !== undefined && cached !== rejected) return cached;
    yield* script("cli", "token", "revoke", tokenName);
    const output = yield* script("cli", "token", "create", tokenName);
    const secret = output.trim().split(/\r?\n/).at(-1);
    if (!secret || !/^spn_[A-Za-z0-9_-]+$/.test(secret)) {
      return yield* new SpineError({ message: "Spine did not issue a valid token." });
    }
    yield* secrets.set(tokenName, new TextEncoder().encode(secret)).pipe(
      Effect.tapError((cause) => Effect.logDebug("Spine request failed", cause._tag)),
      Effect.mapError(() => new SpineError({ message: "Could not save the Spine credential." })),
    );
    cached = secret;
    return secret;
  }, tokenLock.withPermits(1));

  const send = Effect.fn("Spine.send")(function* (request: HttpClientRequest.HttpClientRequest) {
    return yield* client.execute(request).pipe(
      Effect.flatMap((response) => {
        const status = response.status;
        const body =
          status === 204 || status === 401
            ? Effect.succeed(null)
            : status >= 400
              ? response.json.pipe(Effect.orElseSucceed(() => null))
              : response.json;
        return Effect.map(body, (json) => ({ status, json }));
      }),
      Effect.provideService(FetchHttpClient.RequestInit, { redirect: "error" }),
      Effect.withTracerEnabled(false),
      Effect.scoped,
      Effect.timeout(request.url.endsWith("/health") ? "3 seconds" : "20 seconds"),
      Effect.tapError((cause) => Effect.logDebug("Spine request failed", cause._tag)),
      Effect.mapError(
        () => new SpineError({ message: "Spine did not respond. Check that it is running." }),
      ),
    );
  });

  // A different local service can bind the port between two requests, including while Spine is down.
  const health = Effect.fn("Spine.health")(function* () {
    const nonce = yield* random.uuidV4();
    const response = yield* send(
      HttpClientRequest.get(origin + "/health").pipe(
        HttpClientRequest.setHeader("X-Spine-Challenge", nonce),
      ),
    ).pipe(Effect.option);
    if (Option.isNone(response)) return "stopped" as const;
    const { status, json } = response.value;
    if (status !== 200 || !isHealthy(json) || !agents.verifyHealth(nonce, json.proof))
      return "unavailable" as const;
    return "running" as const;
  });

  const api = Effect.fn("Spine.api")(function* (
    method: "GET" | "PUT" | "POST" | "DELETE",
    route: string,
    body?: Schema.Json,
  ) {
    const request = HttpClientRequest.make(method)(origin + "/api/v1/" + route);
    const call = Effect.fn("Spine.call")(function* (rejected: string | undefined) {
      const previous = cached;
      const secret = yield* token(rejected);
      // /info follows a successful probe. Probe again if the CLI had to issue a new token.
      if (
        (route !== "info" || secret !== previous || rejected) &&
        (yield* health()) !== "running"
      ) {
        return yield* new SpineError({
          message: "The server could not verify Spine. Check its build and port.",
        });
      }
      const response = yield* send(
        (body === undefined ? request : HttpClientRequest.bodyJsonUnsafe(request, body)).pipe(
          HttpClientRequest.setHeader("authorization", `Bearer ${secret}`),
        ),
      );
      return { response, secret };
    });
    const { response, secret } = yield* call(undefined);
    const { status, json } = response.status === 401 ? (yield* call(secret)).response : response;
    if (status >= 200 && status < 300) return json;
    if (route === "workflows/validate" && status === 422 && isInvalidWorkflow(json)) return json;
    const message =
      (status === 422 || status === 409 || status === 404) && isRefusal(json)
        ? json.message.slice(0, 512)
        : status === 401
          ? "Spine refused the T3 credential. Check which instance is running."
          : status === 503
            ? "Spine cannot read its token store."
            : status === 409
              ? "A workflow with this ID already exists."
              : status === 404
                ? "The Spine resource no longer exists."
                : `Spine refused the request (HTTP ${status}).`;
    return yield* new SpineError({ message, status });
  });

  const status = Effect.fn("Spine.status")(function* () {
    const state = yield* health();
    if (state !== "running") return { state } as const;
    const info = yield* api("GET", "info");
    if (!isInfo(info)) return { state: "unavailable" } as const;
    return {
      state: "running",
      version: info.spineVersion,
      agents: info.capabilities.includes("t3-agents"),
    } as const;
  });

  const lifecycle = Effect.fn("Spine.lifecycle")(function* (action: "start" | "stop" | "restart") {
    if (windows && action !== "start" && (yield* health()) !== "running") {
      return yield* new SpineError({ message: "Cannot stop an unverified Spine instance." });
    }
    if (action !== "start") yield* script("stop");
    if (action !== "stop") yield* script("start");
    return yield* status();
  }, lifecycleLock.withPermits(1));

  const request = Effect.fn("Spine.request")(function* (
    input: SpineRequest,
  ): Effect.fn.Return<Schema.Json, SpineError> {
    if (
      !Number.isInteger(port) ||
      port < 1 ||
      port > 65535 ||
      !path.isAbsolute(folder) ||
      !(yield* fs.exists(scriptFile("start")).pipe(Effect.orElseSucceed(() => false)))
    ) {
      if (input.action === "status") return { state: "unavailable" };
      return yield* new SpineError({
        message: "Check T3CODE_SPINE_DIR and SPINE_PORT on the server.",
      });
    }
    if ("itemId" in input && !input.itemId.isWellFormed()) {
      return yield* new SpineError({ message: "Invalid Spine item identifier." });
    }
    const run = "runId" in input ? `runs/${encodeURIComponent(input.runId)}` : "";
    switch (input.action) {
      case "activity": {
        const state = yield* health();
        if (state !== "running") return { state };
        const summaries = yield* api("GET", "runs?status=active");
        if (!Array.isArray(summaries) || summaries.length === 0)
          return { state, active: 0, gates: 0 };
        const gates = yield* api("GET", "gates");
        return { state, active: summaries.length, gates: Array.isArray(gates) ? gates.length : 0 };
      }
      case "status":
        return yield* status();
      case "start":
      case "stop":
      case "restart":
        return yield* lifecycle(input.action);
      case "workflows":
      case "stages":
      case "runs":
      case "gates":
        return yield* api("GET", input.action);
      case "run":
        return yield* api("GET", run);
      case "createWorkflow":
        return yield* api("POST", "workflows", input.workflow);
      case "validateWorkflow":
        return yield* api("POST", "workflows/validate", input.workflow);
      case "updateWorkflow":
        return yield* api(
          "PUT",
          `workflows/${encodeURIComponent(input.workflowId)}`,
          input.workflow,
        );
      case "deleteWorkflow":
        return yield* api("DELETE", `workflows/${encodeURIComponent(input.workflowId)}`);
      case "startRun": {
        const project = yield* projects.getById(input.projectId).pipe(
          Effect.tapError((cause) => Effect.logDebug("Spine request failed", cause._tag)),
          Effect.mapError(
            () => new SpineError({ message: "Could not read the selected project." }),
          ),
        );
        if (Option.isNone(project))
          return yield* new SpineError({ message: "The selected project no longer exists." });
        const current = yield* status();
        if (current.state !== "running" || !current.agents)
          return yield* new SpineError({
            message: "Start the T3-enabled Spine build before launching a run.",
          });
        const workflow = yield* api("GET", `workflows/${encodeURIComponent(input.workflowId)}`);
        yield* agents.checkWorkflow(project.value, workflow);
        return yield* api("POST", "runs", {
          workflowId: input.workflowId,
          initiativeId: input.initiativeId,
          externalProjectId: input.projectId,
          projectPath: project.value.workspaceRoot,
          ...(input.tfsTicket ? { tfsTicket: input.tfsTicket } : {}),
          adapter: "t3",
        });
      }
      case "pauseRun":
        return yield* api("POST", run + "/pause");
      case "resumeRun":
        return yield* api("POST", run + "/resume");
      case "stopRun":
        return yield* api("POST", run + "/stop");
      case "stopStage":
      case "release":
        return yield* api(
          "POST",
          `${run}/items/${encodeURIComponent(input.itemId)}/${input.action === "stopStage" ? "stop-stage" : "release"}`,
        );
      case "answerGate":
        return yield* api("POST", `${run}/gates/${encodeURIComponent(input.gateId)}/answer`, {
          answer: input.answer,
          reason: input.reason,
          checkedBlockerIds: input.checkedBlockerIds,
          sendBackKind: input.sendBackKind ?? null,
        });
      case "signOff":
        return yield* api("POST", run + "/acs-signoff", {
          answer: input.answer,
          notes: input.notes,
        });
    }
  });
  return Spine.of({ request });
});
export const layer = Layer.effect(Spine, make);
