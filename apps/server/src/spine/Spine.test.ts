import { assert, it } from "@effect/vitest";
import { CommandId, ProjectId } from "@t3tools/contracts";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { HttpClient, HttpClientResponse } from "effect/http";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

import * as McpToolkitSupport from "../../testkit/McpToolkitSupport.ts";
import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import * as ServerConfig from "../config.ts";
import * as ProcessRunner from "../processRunner.ts";
import * as ProjectService from "../project/ProjectService.ts";
import * as Spine from "./Spine.ts";
import * as SpineAgents from "./SpineAgents.ts";

it.effect("rotates a rejected credential once and starts a run only in the selected project", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const config = yield* ServerConfig.ServerConfig;
    const store = yield* ServerSecretStore.ServerSecretStore;
    yield* fs.writeFileString(path.join(config.stateDir, "start.sh"), "");
    yield* store.set("t3-spine", new TextEncoder().encode("spn_old"));

    const projects = yield* ProjectService.ProjectService;
    const project = yield* projects.create({
      commandId: CommandId.make("create-spine-project"),
      projectId: ProjectId.make("p"),
      title: "Example",
      workspaceRoot: config.stateDir,
    });

    let issued = 0;
    let unrelated = true;
    let rejectAll = false;
    const runs: string[] = [];
    const client = HttpClient.make((request, url) => {
      assert.equal(url.origin, "http://127.0.0.1:8136");
      const respond = (response: Response) =>
        Effect.succeed(HttpClientResponse.fromWeb(request, response));
      if (url.pathname === "/health") {
        assert.isUndefined(request.headers.authorization);
        return respond(
          Response.json(
            unrelated ? { ok: true } : { ok: true, proof: request.headers["x-spine-challenge"] },
          ),
        );
      }
      if (rejectAll || request.headers.authorization !== "Bearer spn_new") {
        return respond(new Response(null, { status: 401 }));
      }
      if (url.pathname === "/api/v1/info") {
        return respond(
          Response.json({ spineVersion: "1", apiVersion: "v1", capabilities: ["t3-agents"] }),
        );
      }
      if (url.pathname === "/api/v1/workflows/validate")
        return respond(
          Response.json(
            { valid: false, errors: [{ stepId: "build", message: "Missing branch" }] },
            { status: 422 },
          ),
        );
      if (url.pathname === "/api/v1/runs" && url.search === "?status=active")
        return respond(Response.json([{ runId: "r" }]));
      if (url.pathname === "/api/v1/gates")
        return respond(Response.json([{ question: "Private" }]));
      if (url.pathname === "/api/v1/workflows/w") return respond(Response.json({ steps: [] }));
      assert.equal(url.pathname, "/api/v1/runs");
      if (request.body._tag === "Uint8Array")
        runs.push(new TextDecoder().decode(request.body.body));
      return respond(Response.json({ runId: "r" }));
    });

    const layer = Spine.layer.pipe(
      Layer.provide(
        Layer.mergeAll(
          Layer.succeed(HostProcess.Environment, {
            T3CODE_SPINE_DIR: config.stateDir,
            SPINE_PORT: "8136",
          }),
          Layer.succeed(HostProcess.Platform, "linux"),
          Layer.succeed(HttpClient.HttpClient, client),
          Layer.succeed(SpineAgents.SpineAgents, {
            checkWorkflow: () => Effect.void,
            startEnv: Effect.die("unexpected managed start"),
            verifyHealth: (nonce, proof) => nonce === proof,
          }),
          Layer.succeed(ProcessRunner.ProcessRunner, {
            run: ({ args }) => {
              if (args.includes("create")) issued++;
              return Effect.succeed({
                code: ChildProcessSpawner.ExitCode(0),
                stdout: "Token\nspn_new\n",
                stderr: "",
                timedOut: false,
                stdoutTruncated: false,
                stderrTruncated: false,
                stdoutInvalidUtf8: false,
                stderrInvalidUtf8: false,
              });
            },
          }),
        ),
      ),
    );
    yield* Effect.gen(function* () {
      const spine = yield* Spine.Spine;
      assert.deepEqual(yield* spine.request({ action: "status" }), { state: "unavailable" });
      assert.equal(issued, 0);
      unrelated = false;
      yield* Effect.all(
        [spine.request({ action: "status" }), spine.request({ action: "status" })],
        { concurrency: "unbounded" },
      );
      assert.equal(issued, 1);
      assert.deepEqual(yield* spine.request({ action: "validateWorkflow", workflow: {} }), {
        valid: false,
        errors: [{ stepId: "build", message: "Missing branch" }],
      });
      assert.deepEqual(yield* spine.request({ action: "activity" }), {
        state: "running",
        active: 1,
        gates: 1,
      });
      const request = spine.request({
        action: "startRun",
        projectId: ProjectId.make("p"),
        workflowId: "w",
        initiativeId: "i",
      });
      assert.deepEqual(yield* request, { runId: "r" });
      assert.deepEqual(
        runs.map((body) => JSON.parse(body)),
        [
          {
            projectPath: project.workspaceRoot,
            externalProjectId: "p",
            workflowId: "w",
            initiativeId: "i",
            adapter: "t3",
          },
        ],
      );
      rejectAll = true;
      assert.equal((yield* request.pipe(Effect.flip)).status, 401);
      assert.equal(issued, 2);
      assert.equal(runs.length, 1);
    }).pipe(Effect.provide(layer));
  }).pipe(Effect.provide(McpToolkitSupport.makeMcpTestBaseLayer({ prefix: "t3-spine-test-" }))),
);
