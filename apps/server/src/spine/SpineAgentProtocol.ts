// oxlint-disable effecttsgo/node-builtin-import -- This loopback listener authenticates the raw request bytes with Node's timing-safe HMAC comparison.
import * as NodeCrypto from "node:crypto";
import * as NodeHttp from "node:http";
import * as Clock from "effect/Clock";
import { ProjectId } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

export const ClaimEnvironment = Schema.Struct({
  LEWIS_CLAIM_CONTEXT: Schema.Literal("managed"),
  LEWIS_INSTANCE_ID: Schema.String.check(Schema.isPattern(/^spine-[a-f0-9]{32}$/)),
  LEWIS_CLAIM_HELPER: Schema.String,
});

const Start = Schema.Struct({
  projectId: ProjectId,
  name: Schema.NonEmptyString,
  skill: Schema.String,
  message: Schema.NonEmptyString,
  provider: Schema.String,
  model: Schema.String,
  reasoning: Schema.String,
  env: ClaimEnvironment,
  cwd: Schema.String,
});

export const sessionPattern = /^spine-[a-f0-9]{64}$/;
const sessionId = Schema.String.check(Schema.isPattern(sessionPattern));
const Request = Schema.Union([
  Schema.Struct({ op: Schema.Literal("start"), start: Start }),
  Schema.Struct({ op: Schema.Literal("find"), projectId: ProjectId, name: Schema.NonEmptyString }),
  Schema.Struct({
    op: Schema.Literal("send"),
    sessionId,
    skill: Schema.String,
    message: Schema.NonEmptyString,
  }),
  Schema.Struct({
    op: Schema.Literal("wait"),
    sessionId,
    after: Schema.Int,
    budget: Schema.NullOr(Schema.Int),
  }),
  Schema.Struct({ op: Schema.Literal("notes"), sessionId, after: Schema.Int }),
  Schema.Struct({ op: Schema.Literal("messages"), sessionId, sentAfter: Schema.Array(Schema.Int) }),
  Schema.Struct({ op: Schema.Literals(["status", "stop"]), sessionId }),
]);
export type Request = typeof Request.Type;

const decode = Schema.decodeUnknownSync(
  Schema.fromJsonString(
    Schema.Struct({
      nonce: Schema.String,
      time: Schema.Int,
      request: Request,
    }),
  ),
);

export class BridgeError extends Schema.TaggedError<BridgeError>()("SpineAgentBridgeError", {}) {}

export const listen = Effect.fn("SpineAgents.listen")(function* <E>(
  port: number,
  key: Buffer,
  handle: (request: Request) => Effect.Effect<unknown, E>,
) {
  const clock = yield* Clock.Clock;
  const run = Effect.runPromiseExitWith(yield* Effect.context<never>());
  const seen = new Map<string, number>();
  const server = NodeHttp.createServer({ requestTimeout: 10_000 }, async (req, res) => {
    const refuse = (status: number) => {
      res.writeHead(status, { Connection: "close" });
      res.end();
    };
    const signature = req.headers["x-spine-signature"];
    if (
      req.method !== "POST" ||
      req.url !== "/agent" ||
      req.headers.origin !== undefined ||
      req.headers.host !== `127.0.0.1:${req.socket.localPort}` ||
      typeof signature !== "string" ||
      !/^[a-f0-9]{64}$/.test(signature)
    )
      return refuse(403);
    try {
      const chunks: Buffer[] = [];
      let length = 0;
      for await (const chunk of req) {
        if (!Buffer.isBuffer(chunk) || (length += chunk.length) > 2_000_000) return refuse(413);
        chunks.push(chunk);
      }
      const body = Buffer.concat(chunks);
      const mac = NodeCrypto.createHmac("sha256", key).update(body).digest();
      if (!NodeCrypto.timingSafeEqual(mac, Buffer.from(signature, "hex"))) return refuse(403);
      const { time, nonce, request } = decode(body.toString());
      const now = Math.floor(clock.currentTimeMillisUnsafe() / 1000);
      for (const [id, expiry] of seen) {
        if (expiry >= now) break;
        seen.delete(id);
      }
      if (Math.abs(time - now) > 30 || seen.has(nonce)) return refuse(403);
      seen.set(nonce, now + 60);
      const result = await run(handle(request));
      if (result._tag === "Failure") return refuse(422);
      const payload = JSON.stringify(result.value);
      res.writeHead(200, {
        "Content-Type": "application/json",
        "X-Spine-Signature": NodeCrypto.createHmac("sha256", key)
          .update(mac)
          .update(payload)
          .digest("hex"),
      });
      res.end(payload);
    } catch {
      refuse(400);
    }
  });
  yield* Effect.acquireRelease(
    Effect.callback<void, BridgeError>((resume) => {
      server.once("error", () => resume(Effect.fail(new BridgeError())));
      server.listen(port, "127.0.0.1", () => resume(Effect.void));
    }),
    () =>
      Effect.sync(() => {
        server.close();
        server.closeAllConnections();
      }),
  );
  const address = server.address();
  if (!address || typeof address === "string") return yield* new BridgeError();
  return address.port;
});
