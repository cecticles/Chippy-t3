import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId, SpineCommand, SpineQuery } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { useGT } from "gt-react";
import { useState } from "react";

import { requestConfirmDialog } from "../../confirmDialog";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";

export const Status = Schema.Struct({
  state: Schema.Literals(["off", "stopped", "unavailable", "running"]),
  version: Schema.optional(Schema.String),
  agents: Schema.optional(Schema.Boolean),
});

const Step = Schema.Struct({
  stepId: Schema.String,
  stageKey: Schema.String,
  label: Schema.NullOr(Schema.String),
  runLevel: Schema.String,
});

const Workflow = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  startingInputs: Schema.Array(Schema.String),
  steps: Schema.Array(Step),
});

export const Workflows = Schema.Array(Workflow);
export const Runs = Schema.Array(
  Schema.Struct({
    runId: Schema.String,
    workflowId: Schema.String,
    initiativeId: Schema.String,
    projectPath: Schema.String,
    status: Schema.String,
    createdAt: Schema.String,
  }),
);

const Gate = Schema.Struct({
  gateId: Schema.String,
  itemId: Schema.String,
  stepId: Schema.String,
  question: Schema.String,
  allowedAnswers: Schema.Array(Schema.String),
  blockers: Schema.NullishOr(
    Schema.Array(Schema.Struct({ id: Schema.String, text: Schema.String })),
  ),
  sendBackOptions: Schema.NullishOr(
    Schema.Array(
      Schema.Struct({
        kind: Schema.String,
        toStepId: Schema.String,
        atLimit: Schema.Boolean,
      }),
    ),
  ),
});

export const Run = Schema.Struct({
  runId: Schema.String,
  initiativeId: Schema.String,
  projectPath: Schema.String,
  status: Schema.String,
  paused: Schema.Boolean,
  summary: Schema.String,
  workflow: Workflow,
  gates: Schema.Array(Gate),
  items: Schema.Array(
    Schema.Struct({
      itemId: Schema.String,
      itemKind: Schema.String,
      status: Schema.String,
      title: Schema.NullishOr(Schema.String),
      reason: Schema.NullishOr(Schema.String),
      currentStepId: Schema.NullishOr(Schema.String),
      completedStepIds: Schema.Array(Schema.String),
      sessions: Schema.Array(
        Schema.Struct({
          externalSessionId: Schema.NonEmptyString,
          displayName: Schema.String,
          status: Schema.String,
        }),
      ),
      prLink: Schema.NullishOr(Schema.String),
    }),
  ),
});

// Check only what the view reads. Keep the original JSON so edits retain unknown fields.
export function useSpineQuery<A>(
  environmentId: EnvironmentId,
  input: SpineQuery,
  schema: Schema.Schema<A>,
) {
  const gt = useGT();
  const query = useEnvironmentQuery(serverEnvironment.spineQuery({ environmentId, input }));
  const data: A | null = Schema.is(schema)(query.data) ? query.data : null;
  return {
    data,
    refresh: query.refresh,
    error:
      query.error ??
      (query.isSuccess && data === null ? gt`Unexpected response from Spine.` : null),
  };
}

export function useSpineCommand(environmentId: EnvironmentId, refresh?: () => void) {
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const command = useAtomCommand(serverEnvironment.spineCommand, { reportFailure: false });
  const execute = async (input: SpineCommand, confirmation?: string) => {
    if (pending || (confirmation && !(await requestConfirmDialog(confirmation)))) return;
    setFailure(null);
    setPending(true);
    const result = await command({ environmentId, input });
    setPending(false);
    if (result._tag === "Failure") {
      if (!isAtomCommandInterrupted(result)) setFailure(String(squashAtomCommandFailure(result)));
      return;
    }
    refresh?.();
    return result.value;
  };
  return { execute, pending, failure };
}
