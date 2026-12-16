import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";

import * as ServerConfig from "../config.ts";
import { ClaimEnvironment, sessionPattern } from "./SpineAgentProtocol.ts";

const decode = Schema.decodeUnknownEffect(Schema.fromJsonString(ClaimEnvironment));

// Reopening a managed thread after a server restart must restore the same claim owner.
export const makeReader = Effect.gen(function* () {
  const config = yield* ServerConfig.ServerConfig;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  return Effect.fn("SpineClaimEnvironment.read")(function* (threadId: string) {
    if (!sessionPattern.test(threadId)) return undefined;
    const file = path.join(config.secretsDir, `${threadId}.json`);
    return yield* fs.readFileString(file).pipe(Effect.flatMap(decode));
  });
});
