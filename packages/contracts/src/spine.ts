import * as Schema from "effect/Schema";
import { ProjectId, TrimmedNonEmptyString } from "./baseSchemas.ts";

const id = Schema.String.check(Schema.isPattern(/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/));
const itemId = TrimmedNonEmptyString.check(Schema.isPattern(/^(?!\.{1,2}$)[^/\\]+$/));

export const SpineQuery = Schema.Union([
  Schema.Struct({
    action: Schema.Literals(["activity", "status", "workflows", "stages", "runs", "gates"]),
  }),
  Schema.Struct({ action: Schema.Literal("run"), runId: id }),
]);
export type SpineQuery = typeof SpineQuery.Type;

export const SpineCommand = Schema.Union([
  Schema.Struct({ action: Schema.Literals(["start", "stop", "restart"]) }),
  Schema.Struct({
    action: Schema.Literals(["createWorkflow", "validateWorkflow"]),
    workflow: Schema.Json,
  }),
  Schema.Struct({
    action: Schema.Literal("updateWorkflow"),
    workflowId: id,
    workflow: Schema.Json,
  }),
  Schema.Struct({ action: Schema.Literal("deleteWorkflow"), workflowId: id }),
  Schema.Struct({
    action: Schema.Literal("startRun"),
    projectId: ProjectId,
    workflowId: id,
    initiativeId: id,
    tfsTicket: Schema.optional(TrimmedNonEmptyString),
  }),
  Schema.Struct({ action: Schema.Literals(["pauseRun", "resumeRun", "stopRun"]), runId: id }),
  Schema.Struct({
    action: Schema.Literals(["stopStage", "release"]),
    runId: id,
    itemId,
  }),
  Schema.Struct({
    action: Schema.Literal("answerGate"),
    runId: id,
    gateId: id,
    answer: TrimmedNonEmptyString,
    reason: Schema.String,
    checkedBlockerIds: Schema.Array(TrimmedNonEmptyString),
    sendBackKind: Schema.optional(TrimmedNonEmptyString),
  }),
  Schema.Struct({
    action: Schema.Literal("signOff"),
    runId: id,
    answer: TrimmedNonEmptyString,
    notes: Schema.String,
  }),
]);
export type SpineCommand = typeof SpineCommand.Type;
export type SpineRequest = SpineCommand | SpineQuery;

export class SpineError extends Schema.TaggedError<SpineError>()("SpineError", {
  message: Schema.String,
  status: Schema.optional(Schema.Number),
}) {}
