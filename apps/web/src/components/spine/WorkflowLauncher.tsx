import type { EnvironmentId, ProjectId } from "@t3tools/contracts";
import { useBlocker } from "@tanstack/react-router";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { T, useGT } from "gt-react";
import { FileCode2Icon, PlayIcon, PlusIcon } from "lucide-react";
import { useState } from "react";

import { requestConfirmDialog } from "../../confirmDialog";
import { useProjects } from "../../state/entities";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Textarea } from "../ui/textarea";
import { useSpineCommand, useSpineQuery, Workflows } from "./spine";

const started = Schema.is(Schema.Struct({ runId: Schema.String }));
const saved = Schema.is(Schema.Struct({ id: Schema.String }));
const parse = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Json));
type Workflow = (typeof Workflows.Type)[number];

export function WorkflowLauncher({
  environmentId,
  agents,
  onStarted,
}: {
  readonly environmentId: EnvironmentId;
  readonly agents: boolean;
  readonly onStarted: (id: string) => void;
}) {
  const gt = useGT();
  const projects = useProjects().filter(
    (project) =>
      project.environmentId === environmentId && !project.archivedAt && !project.isScratch,
  );
  const workflows = useSpineQuery(environmentId, { action: "workflows" }, Workflows);
  const [editing, setEditing] = useState<Workflow | "new" | null>(null);
  const [workflowId, setWorkflow] = useState<string | null>(null);
  const [projectId, setProject] = useState<ProjectId | null>(null);
  const [initiative, setInitiative] = useState("");
  const [ticket, setTicket] = useState("");
  const { execute, pending, failure } = useSpineCommand(environmentId);
  const workflow =
    workflowId === null ? workflows.data?.[0] : workflows.data?.find((w) => w.id === workflowId);
  const project =
    projects.find((p) => p.id === projectId) ??
    (projectId === null && projects.length === 1 ? projects[0] : undefined);
  const needsTicket = workflow?.startingInputs.includes("ticket");
  const start = async () => {
    if (!workflow || !project) return;
    const result = await execute({
      action: "startRun",
      projectId: project.id,
      workflowId: workflow.id,
      initiativeId: initiative.trim(),
      ...(ticket.trim() ? { tfsTicket: ticket.trim() } : {}),
    });
    if (started(result)) onStarted(result.runId);
  };

  if (editing)
    return (
      <WorkflowEditor
        environmentId={environmentId}
        workflow={editing === "new" ? null : editing}
        close={(id) => {
          setEditing(null);
          if (id !== undefined) {
            setWorkflow(id);
            workflows.refresh();
          }
        }}
      />
    );

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto text-lg font-medium">
          <T>New run</T>
        </h2>
        <Button size="sm" variant="outline" onClick={() => setEditing("new")}>
          <PlusIcon />
          <T>New workflow</T>
        </Button>
      </div>
      {workflows.error && (
        <p role="alert" className="text-destructive-foreground">
          {workflows.error}
        </p>
      )}
      <div className="space-y-2">
        <p className="font-medium">
          <T>Workflow</T>
        </p>
        <div className="flex gap-2">
          <Select value={workflow?.id ?? null} onValueChange={setWorkflow}>
            <SelectTrigger aria-label={gt`Workflow`}>
              <SelectValue>{workflow?.name ?? gt`Select workflow`}</SelectValue>
            </SelectTrigger>
            <SelectPopup>
              {workflows.data?.map((w) => (
                <SelectItem key={w.id} value={w.id}>
                  {w.name}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
          <Button
            variant="outline"
            disabled={!workflow}
            onClick={() => workflow && setEditing(workflow)}
          >
            <FileCode2Icon />
            <T>Edit</T>
          </Button>
        </div>
        <ol className="flex flex-wrap gap-1 text-xs text-muted-foreground">
          {workflow?.steps.map((step, i) => (
            <li key={step.stepId} className="rounded-md bg-muted px-2 py-1">
              {i + 1}. {step.label ?? step.stepId}
            </li>
          ))}
        </ol>
      </div>
      <div className="space-y-2">
        <p className="font-medium">
          <T>Project</T>
        </p>
        <Select value={project?.id ?? null} onValueChange={setProject}>
          <SelectTrigger aria-label={gt`Project`}>
            <SelectValue>{project?.title ?? gt`Select project`}</SelectValue>
          </SelectTrigger>
          <SelectPopup>
            {projects.map((p) => (
              <SelectItem key={p.id} value={p.id}>
                {p.title} · {p.workspaceRoot}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
        <p className="text-xs wrap-anywhere text-muted-foreground">
          {project?.workspaceRoot ??
            (projects.length === 0 && gt`Add a project on this server first.`)}
        </p>
      </div>
      <div className="grid gap-4 @lg:grid-cols-2">
        <label className="grid gap-2 font-medium">
          <T>Initiative ID</T>
          <Input value={initiative} onChange={(event) => setInitiative(event.target.value)} />
        </label>
        <label className="grid gap-2 font-medium">
          {needsTicket ? gt`TFS ticket` : gt`TFS ticket (optional)`}
          <Input value={ticket} onChange={(event) => setTicket(event.target.value)} />
        </label>
      </div>
      {failure && (
        <p role="alert" className="text-destructive-foreground">
          {failure}
        </p>
      )}
      <Button
        onClick={() => void start()}
        disabled={
          !agents ||
          !workflow ||
          !project ||
          !initiative.trim() ||
          (needsTicket && !ticket.trim()) ||
          pending ||
          !!workflows.error
        }
      >
        <PlayIcon />
        <T>Start run</T>
      </Button>
    </>
  );
}

const Stages = Schema.Array(
  Schema.Struct({ key: Schema.String, label: Schema.String, note: Schema.String }),
);
function WorkflowEditor({
  environmentId,
  workflow,
  close,
}: {
  readonly environmentId: EnvironmentId;
  readonly workflow: Workflow | null;
  readonly close: (id?: string | null) => void;
}) {
  const gt = useGT();
  const stages = useSpineQuery(environmentId, { action: "stages" }, Stages);
  const [initial] = useState(() =>
    JSON.stringify(
      workflow ?? {
        id: "new-workflow",
        name: gt`New workflow`,
        startingInputs: [],
        steps: [
          { stepId: "sign-off", stageKey: "signOff", label: null, runLevel: "run", settings: {} },
        ],
        loops: [],
      },
      null,
      2,
    ),
  );
  const [text, setText] = useState(initial);
  const [valid, setValid] = useState(false);
  const { execute, pending, failure } = useSpineCommand(environmentId);
  const dirty = text !== initial;
  const blocked = async () =>
    pending || (dirty && !(await requestConfirmDialog(gt`Discard unsaved changes?`)));
  useBlocker({ shouldBlockFn: blocked, enableBeforeUnload: dirty });
  const parsed = Option.getOrNull(parse(text));
  const invalid =
    parsed === null ||
    typeof parsed !== "object" ||
    Array.isArray(parsed) ||
    (workflow && (!saved(parsed) || parsed.id !== workflow.id));
  const save = async (validate: boolean) => {
    setValid(false);
    if (validate) {
      setValid((await execute({ action: "validateWorkflow", workflow: parsed })) !== undefined);
      return;
    }
    const result = await execute(
      workflow
        ? { action: "updateWorkflow", workflowId: workflow.id, workflow: parsed }
        : { action: "createWorkflow", workflow: parsed },
    );
    if (saved(result)) close(result.id);
  };
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto text-lg font-medium">{workflow?.name ?? gt`New workflow`}</h2>
        <Button
          size="sm"
          variant="outline"
          disabled={pending}
          onClick={async () => {
            if (!(await blocked())) close();
          }}
        >
          <T>Cancel</T>
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={pending || !!invalid}
          onClick={() => void save(true)}
        >
          <T>Validate</T>
        </Button>
        <Button size="sm" disabled={pending || !!invalid} onClick={() => void save(false)}>
          <T>Save</T>
        </Button>
      </div>
      <Textarea
        aria-label={gt`Workflow JSON`}
        rows={15}
        value={text}
        spellCheck={false}
        disabled={pending}
        onChange={(event) => {
          setText(event.target.value);
          setValid(false);
        }}
      />
      {invalid ? (
        <p role="alert" className="text-destructive-foreground">
          <T>Enter a JSON object and keep the existing workflow ID.</T>
        </p>
      ) : failure ? (
        <p role="alert" className="text-destructive-foreground">
          {failure}
        </p>
      ) : valid ? (
        <p role="status" className="text-success-foreground">
          <T>Workflow is valid.</T>
        </p>
      ) : null}
      <details>
        <summary className="cursor-pointer font-medium">
          <T>Available stages</T>
        </summary>
        {stages.error && <p role="alert">{stages.error}</p>}
        {stages.data?.map((stage) => (
          <details key={stage.key} className="mt-2 ml-3 text-xs">
            <summary className="cursor-pointer">
              {stage.label} · <code>{stage.key}</code>
            </summary>
            <p className="my-1 text-muted-foreground">{stage.note}</p>
            <pre className="overflow-x-auto rounded-lg bg-muted p-3">
              {JSON.stringify(stage, null, 2)}
            </pre>
          </details>
        ))}
      </details>
      {workflow && (
        <Button
          size="sm"
          variant="destructive-outline"
          disabled={pending}
          onClick={async () => {
            if (
              (await execute(
                { action: "deleteWorkflow", workflowId: workflow.id },
                gt`Delete this workflow?`,
              )) !== undefined
            )
              close(null);
          }}
        >
          <T>Delete workflow</T>
        </Button>
      )}
    </>
  );
}
