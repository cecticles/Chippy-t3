// oxlint-disable-next-line effecttsgo/node-builtin-import -- Use the same byte-level HMAC representation as Spine's .NET client.
import * as NodeCrypto from "node:crypto";
import { expect, it } from "@effect/vitest";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http";
import { listen } from "./SpineAgentProtocol.ts";

it.live("executes a signed Spine operation once, binding its response to that request", () =>
  Effect.gen(function* () {
    const key = NodeCrypto.randomBytes(32);
    let calls = 0;
    const port = yield* listen(0, key, () => Effect.sync(() => ++calls));
    const time = Math.floor((yield* Clock.currentTimeMillis) / 1000);
    const body = JSON.stringify({
      nonce: NodeCrypto.randomUUID(),
      time,
      request: { op: "stop", sessionId: "spine-" + "b".repeat(64) },
    });
    const mac = NodeCrypto.createHmac("sha256", key).update(body).digest();
    const send = (payload: string) =>
      HttpClient.execute(
        HttpClientRequest.post(`http://127.0.0.1:${port}/agent`).pipe(
          HttpClientRequest.setHeader("x-spine-signature", mac.toString("hex")),
          HttpClientRequest.bodyText(payload),
        ),
      );
    expect((yield* send(body.replace("stop", "status"))).status).toBe(403);
    const accepted = yield* send(body);
    expect(accepted.status).toBe(200);
    const response = yield* accepted.text;
    expect(response).toBe("1");
    expect(accepted.headers["x-spine-signature"]).toBe(
      NodeCrypto.createHmac("sha256", key).update(mac).update(response).digest("hex"),
    );
    expect((yield* send(body)).status).toBe(403);
    expect(calls).toBe(1);
  }).pipe(Effect.provide(FetchHttpClient.layer)),
);
