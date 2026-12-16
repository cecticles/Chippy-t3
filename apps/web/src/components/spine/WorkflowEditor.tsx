import type { EnvironmentId } from "@t3tools/contracts";
import { useBlocker } from "@tanstack/react-router";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { T, useGT } from "gt-react";
import { BracesIcon, PlusIcon, Trash2Icon, WorkflowIcon } from "lucide-react";
import { useState } from "react";
import { randomUUID } from "../../lib/utils";
import { requestConfirmDialog } from "../../confirmDialog";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { Input } from "../ui/input";
import { Textarea } from "../ui/textarea";
import { type Stage, type Step, Workflow, Validation, useSpineCommand } from "./spine";
import { LoopSettings, StepSettings } from "./StepSettings";
import { type Selection, SpineSelect, WorkflowDiagram } from "./WorkflowDiagram";

const parse = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Json));
const isWorkflow = Schema.is(Workflow);
const isValidation = Schema.is(Validation);
const nextId = (key: string, ids: readonly string[]) => {
  let id = key;
  for (let i = 2; ids.includes(id); i++) id = key + "-" + i;
  return id;
};
export function WorkflowEditor({
  environmentId,
  original,
  copy,
  stages,
  close,
}: {
  environmentId: EnvironmentId;
  original: Workflow | null;
  copy: boolean;
  stages: readonly Stage[];
  close: (id?: string | null) => void;
}) {
  const gt = useGT();
  const existing = copy ? null : original;
  const [initial] = useState(() =>
    JSON.stringify(
      existing ?? {
        ...(original ?? {
          startingInputs: [],
          steps: [
            { stepId: "sign-off", stageKey: "signOff", label: null, runLevel: "run", settings: {} },
          ],
          loops: [],
        }),
        id: "workflow-" + randomUUID().slice(0, 8),
        name: original ? original.name + " · " + gt`Copy` : gt`New workflow`,
      },
      null,
      2,
    ),
  );
  const [text, setText] = useState(initial);
  const [source, setSource] = useState(false);
  const [selection, select] = useState<Selection | null>(null);
  const [result, setResult] = useState<typeof Validation.Type | null>(null);
  const [add, setAdd] = useState<string | null>(null);
  const { execute, pending, failure, clearFailure } = useSpineCommand(environmentId);
  const blocked = async () =>
    pending || (text !== initial && !(await requestConfirmDialog(gt`Discard unsaved changes?`)));
  useBlocker({ shouldBlockFn: blocked, enableBeforeUnload: pending || text !== initial });
  const raw = Option.getOrNull(parse(text));
  const workflow: Workflow | null = isWorkflow(raw) ? raw : null;
  const validId =
    workflow &&
    /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(workflow.id) &&
    (!existing || existing.id === workflow.id);
  const canSave = validId && workflow.steps.length > 0;
  const change = (value: string) => {
    setText(value);
    setResult(null);
    clearFailure();
  };
  const update = (next: Workflow) => change(JSON.stringify(next, null, 2));
  const save = async (commit: boolean) => {
    if (!workflow || !canSave || raw === null) return;
    const validation = await execute({ action: "validateWorkflow", workflow: raw });
    if (!isValidation(validation)) return;
    setResult(validation);
    if (!validation.valid || !commit) return;
    const response = await execute(
      existing
        ? { action: "updateWorkflow", workflowId: existing.id, workflow: raw }
        : { action: "createWorkflow", workflow: raw },
    );
    if (isWorkflow(response)) close(response.id);
  };
  const loop =
    selection && "loopId" in selection
      ? workflow?.loops.find((l) => l.loopId === selection.loopId)
      : undefined;
  const index =
    workflow && selection && "stepId" in selection
      ? Math.max(
          0,
          workflow.steps.findIndex((s) => s.stepId === selection.stepId),
        )
      : 0;
  const step = workflow?.steps[index];
  const stage = stages.find((s) => s.key === step?.stageKey);
  const choice = stages.find((s) => s.key === add);
  const inputs = Array.from(
    new Set([
      "prd",
      "map",
      "ticket",
      ...(workflow?.startingInputs.includes("map") ? ["decision"] : []),
      ...(workflow?.startingInputs ?? []),
    ]),
  );
  const json = source || !workflow;
  const problems = result?.errors ?? [];
  return (
    <fieldset className="min-w-0 space-y-4" disabled={pending}>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto text-lg font-medium">
          {existing ? gt`Edit workflow` : gt`New workflow`}
        </h2>
        <Button size="sm" variant="ghost" onClick={() => setSource(!json)} disabled={!workflow}>
          {json ? (
            <>
              <WorkflowIcon />
              <T>Designer</T>
            </>
          ) : (
            <>
              <BracesIcon />
              JSON
            </>
          )}
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={async () => {
            if (!(await blocked())) close();
          }}
        >
          <T>Cancel</T>
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={!canSave || pending}
          onClick={() => void save(false)}
        >
          <T>Validate</T>
        </Button>
        <Button size="sm" disabled={!canSave || pending} onClick={() => void save(true)}>
          <T>Save</T>
        </Button>
      </div>
      {failure && (
        <p role="alert" className="text-destructive-foreground">
          {failure}
        </p>
      )}
      {!validId ? (
        <p role="alert" className="text-destructive-foreground">
          {!workflow
            ? gt`Invalid workflow JSON.`
            : existing
              ? gt`Enter a JSON object and keep the existing workflow ID.`
              : gt`Use 1–64 letters, digits, hyphens or underscores. Start with a letter or digit.`}
        </p>
      ) : result?.valid ? (
        <p role="status" className="text-success-foreground">
          <T>Workflow is valid.</T>
        </p>
      ) : null}
      {problems.length > 0 && (
        <div role="alert" className="grid gap-1 rounded-lg border border-destructive/40 p-3">
          {problems.map((e) => (
            <div key={JSON.stringify(e)}>
              <Button
                variant="ghost-destructive"
                size="xs-multiline"
                onClick={() => {
                  setSource(false);
                  if (e.loopId) select({ loopId: e.loopId });
                  else if (e.stepId) select({ stepId: e.stepId });
                }}
              >
                {e.message} {e.field ? " · " + e.field : ""}
              </Button>
            </div>
          ))}
        </div>
      )}
      {json || !workflow ? (
        <Textarea
          aria-label={gt`Workflow JSON`}
          rows={20}
          spellCheck={false}
          value={text}
          onChange={(e) => change(e.target.value)}
        />
      ) : (
        <>
          <div className="grid items-end gap-3 @xl:grid-cols-2">
            <label className="space-y-1 text-xs font-medium">
              <T>Name</T>
              <Input
                value={workflow.name}
                onChange={(e) => update({ ...workflow, name: e.target.value })}
              />
            </label>
            <label className="space-y-1 text-xs font-medium">
              <T>Workflow ID</T>
              <Input
                font="mono"
                value={workflow.id}
                disabled={!!existing}
                maxLength={64}
                onChange={(e) => update({ ...workflow, id: e.target.value })}
              />
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-3 border-b pb-4 text-xs">
            <span className="text-muted-foreground">
              <T>Starting inputs</T>
            </span>
            {inputs.map((input) => (
              <label key={input} className="flex items-center gap-1.5">
                <Checkbox
                  checked={workflow.startingInputs.includes(input)}
                  onCheckedChange={(checked) =>
                    update({
                      ...workflow,
                      startingInputs: checked
                        ? [...workflow.startingInputs, input]
                        : workflow.startingInputs.filter(
                            (v) => v !== input && !(input === "map" && v === "decision"),
                          ),
                    })
                  }
                />
                {input}
              </label>
            ))}
          </div>
          <div className="grid items-start gap-5 @2xl:grid-cols-[1.15fr_1fr]">
            <div className="min-w-0 space-y-4">
              <WorkflowDiagram
                workflow={workflow}
                stages={stages}
                selection={loop ? { loopId: loop.loopId } : step ? { stepId: step.stepId } : null}
                onSelect={select}
                invalid={problems}
              />
              <div className="flex flex-wrap items-center gap-2 border-t pt-3">
                <div className="min-w-0 flex-1 basis-36">
                  <SpineSelect
                    label={gt`Available stages`}
                    value={add}
                    options={stages.map((s) => ({ value: s.key, label: s.label }))}
                    onChange={setAdd}
                  />
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!choice}
                  onClick={() => {
                    if (!choice) return;
                    const stepId = nextId(
                      choice.key,
                      workflow.steps.map((s) => s.stepId),
                    );
                    const level = choice.runLevels.includes(step?.runLevel ?? "")
                      ? step?.runLevel
                      : choice.runLevels[0];
                    const added = {
                      stepId,
                      stageKey: choice.key,
                      label: null,
                      runLevel: level ?? "run",
                      settings: {},
                    };
                    update({ ...workflow, steps: [...workflow.steps, added] });
                    select({ stepId });
                    setAdd(null);
                  }}
                >
                  <PlusIcon />
                  <T>Add step</T>
                </Button>
              </div>
              {choice && <p className="text-xs text-muted-foreground">{choice.note}</p>}
            </div>
            <div className="min-w-0 rounded-xl border bg-muted/15 p-4">
              {loop ? (
                <LoopSettings
                  loop={loop}
                  workflow={workflow}
                  stages={stages}
                  onUpdate={(value) =>
                    update({
                      ...workflow,
                      loops: workflow.loops.map((l) => (l === loop ? value : l)),
                    })
                  }
                  onRemove={() => {
                    update({ ...workflow, loops: workflow.loops.filter((l) => l !== loop) });
                    select({ stepId: loop.fromStepId });
                  }}
                />
              ) : step && stage ? (
                <StepSettings
                  step={step}
                  stage={stage}
                  index={index}
                  length={workflow.steps.length}
                  onUpdate={(value: Step) =>
                    update({
                      ...workflow,
                      steps: workflow.steps.map((s) => (s === step ? value : s)),
                    })
                  }
                  onMove={(n) => {
                    const steps = workflow.steps.filter((s) => s !== step);
                    steps.splice(index + n, 0, step);
                    update({ ...workflow, steps });
                    select({ stepId: step.stepId });
                  }}
                  onRemove={async () => {
                    const loops = workflow.loops.filter(
                      (l) => l.fromStepId !== step.stepId && l.toStepId !== step.stepId,
                    );
                    if (
                      loops.length !== workflow.loops.length &&
                      !(await requestConfirmDialog(gt`Remove this step and its returns?`))
                    )
                      return;
                    const steps = workflow.steps.filter((s) => s !== step);
                    update({ ...workflow, steps, loops });
                    const next = steps[index] ?? steps.at(-1);
                    select(next ? { stepId: next.stepId } : null);
                  }}
                  onReturn={(kind) => {
                    const existingLoop = workflow.loops.find(
                      (l) => l.fromStepId === step.stepId && l.kind === kind,
                    );
                    if (existingLoop) {
                      select({ loopId: existingLoop.loopId });
                      return;
                    }
                    const target = workflow.steps[index - 1];
                    if (!target) return;
                    const loopId = nextId(
                      "return-" + step.stepId,
                      workflow.loops.map((l) => l.loopId),
                    );
                    update({
                      ...workflow,
                      loops: [
                        ...workflow.loops,
                        {
                          loopId,
                          fromStepId: step.stepId,
                          toStepId: target.stepId,
                          kind,
                          limit: 3,
                          label: null,
                        },
                      ],
                    });
                    select({ loopId });
                  }}
                />
              ) : (
                <p className="text-muted-foreground">{step ? step.stageKey : gt`Add step`}</p>
              )}
            </div>
          </div>
        </>
      )}
      {existing && (
        <div className="border-t pt-4">
          <Button
            size="sm"
            variant="destructive-outline"
            onClick={async () => {
              if (
                (await execute(
                  { action: "deleteWorkflow", workflowId: existing.id },
                  gt`Delete this workflow?` +
                    " " +
                    existing.name +
                    "\n" +
                    gt`Existing runs keep their workflow. Built-in workflows return on restart.`,
                )) !== undefined
              )
                close(null);
            }}
          >
            <Trash2Icon />
            <T>Delete workflow</T>
          </Button>
        </div>
      )}
    </fieldset>
  );
}
