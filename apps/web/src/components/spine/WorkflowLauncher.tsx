import type { EnvironmentId, ProjectId } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { T, useGT } from "gt-react";
import { CopyIcon, PencilIcon, PlayIcon, PlusIcon } from "lucide-react";
import { useState } from "react";
import { useProjects } from "../../state/entities";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Stages, type Workflow, useSpineCommand, useSpineQuery, Workflows } from "./spine";
import { WorkflowEditor } from "./WorkflowEditor";
import {
  LoopSummary,
  type Selection,
  SpineSelect,
  StepSummary,
  SettingsList,
  WorkflowDiagram,
} from "./WorkflowDiagram";

const started = Schema.is(Schema.Struct({ runId: Schema.String }));

export function WorkflowLauncher({
  environmentId,
  agents,
  onStarted,
  initialProject,
  refreshRuns,
}: {
  environmentId: EnvironmentId;
  agents: boolean;
  onStarted: (id: string) => void;
  initialProject: string | undefined;
  refreshRuns: () => void;
}) {
  const gt = useGT();
  const projects = useProjects().filter(
    (p) => p.environmentId === environmentId && !p.archivedAt && !p.isScratch,
  );
  const workflows = useSpineQuery(environmentId, { action: "workflows" }, Workflows);
  const stages = useSpineQuery(environmentId, { action: "stages" }, Stages);
  const [editing, setEditing] = useState<{ original: Workflow | null; copy: boolean } | null>(null);
  const [workflowId, setWorkflow] = useState<string | null>(null);
  const [projectId, setProject] = useState<string | null>(initialProject ?? null);
  const [initiative, setInitiative] = useState("");
  const [ticket, setTicket] = useState("");
  const [selection, select] = useState<Selection | null>(null);
  const { execute, pending, failure, clearFailure } = useSpineCommand(environmentId, refreshRuns);
  const workflow =
    workflowId === null ? workflows.data?.[0] : workflows.data?.find((w) => w.id === workflowId);
  const project =
    projects.find((p) => p.id === projectId) ??
    (projectId === null && projects.length === 1 ? projects[0] : undefined);
  const validInitiative = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(initiative.trim());
  const needsTicket = workflow?.startingInputs.includes("ticket");
  const library = stages.data ?? [];
  const step = workflow?.steps.find(
    (s) => selection && "stepId" in selection && selection.stepId === s.stepId,
  );
  const loop = workflow?.loops.find(
    (l) => selection && "loopId" in selection && selection.loopId === l.loopId,
  );
  const changeWorkflow = (id: string | null) => {
    setWorkflow(id);
    setTicket("");
    select(null);
    clearFailure();
  };
  const start = async (id: ProjectId) => {
    if (!workflow) return;
    const result = await execute({
      action: "startRun",
      projectId: id,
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
        {...editing}
        stages={library}
        close={(id) => {
          setEditing(null);
          if (id !== undefined) {
            changeWorkflow(id);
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
        <Button
          size="sm"
          variant="outline"
          disabled={pending}
          onClick={() => setEditing({ original: null, copy: false })}
        >
          <PlusIcon />
          <T>New workflow</T>
        </Button>
      </div>
      {(workflows.error || stages.error) && (
        <div role="alert" className="text-destructive-foreground">
          {workflows.error ?? stages.error}{" "}
          <Button
            size="xs"
            variant="outline"
            onClick={() => {
              workflows.refresh();
              stages.refresh();
            }}
          >
            <T>Retry</T>
          </Button>
        </div>
      )}
      <fieldset disabled={pending} className="min-w-0 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="min-w-0 flex-1 basis-44">
            <SpineSelect
              label={gt`Workflow`}
              placeholder={gt`Select workflow`}
              value={workflow?.id ?? null}
              options={workflows.data?.map((w) => ({ value: w.id, label: w.name })) ?? []}
              onChange={changeWorkflow}
            />
          </div>
          <Button
            variant="outline"
            size="sm"
            disabled={!workflow || pending}
            onClick={() => workflow && setEditing({ original: workflow, copy: false })}
          >
            <PencilIcon />
            <T>Edit</T>
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={!workflow || pending}
            onClick={() => workflow && setEditing({ original: workflow, copy: true })}
          >
            <CopyIcon />
            <T>Duplicate</T>
          </Button>
        </div>
        {workflow && (
          <p className="text-xs wrap-anywhere text-muted-foreground">
            <code>{workflow.id}</code>
            {workflow.startingInputs.length > 0 && (
              <>
                {" "}
                · <T>Starting inputs</T> · {workflow.startingInputs.join(", ")}
              </>
            )}
          </p>
        )}
        <div className="grid items-start gap-5 border-t pt-4 @2xl:grid-cols-[1.15fr_1fr]">
          {workflow ? (
            <WorkflowDiagram
              workflow={workflow}
              stages={library}
              selection={selection}
              onSelect={select}
            />
          ) : (
            <p className="text-muted-foreground">
              {workflows.data ? gt`Select workflow` : gt`Loading…`}
            </p>
          )}
          <div className="min-w-0 space-y-4">
            <div className="space-y-3 rounded-xl border bg-muted/15 p-4">
              <div className="space-y-1">
                <h3 className="text-sm font-medium">
                  <T>Project</T>
                </h3>
                <SpineSelect
                  label={gt`Project`}
                  placeholder={gt`Select project`}
                  value={project?.id ?? null}
                  options={projects.map((p) => ({
                    value: p.id,
                    label: p.title + " · " + p.workspaceRoot,
                  }))}
                  onChange={(v) => {
                    setProject(v);
                    clearFailure();
                  }}
                />
                <p className="text-xs wrap-anywhere text-muted-foreground">
                  {project?.workspaceRoot ??
                    (projects.length === 0
                      ? gt`Add a project on this server first.`
                      : gt`Select project`)}
                </p>
              </div>
              <label className="block space-y-1 text-sm font-medium">
                <T>Initiative ID</T>
                <Input
                  value={initiative}
                  maxLength={64}
                  onChange={(e) => setInitiative(e.target.value)}
                />
              </label>
              {initiative && !validInitiative && (
                <p
                  role="alert"
                  className="text-xs text-destructive-foreground"
                >{gt`Use 1–64 letters, digits, hyphens or underscores. Start with a letter or digit.`}</p>
              )}
              {workflow?.startingInputs.includes("prd") && (
                <p className="text-xs text-muted-foreground">
                  <T>This initiative needs matching PRDs in the project.</T>
                </p>
              )}
              {workflow?.startingInputs.includes("map") && (
                <p className="text-xs text-muted-foreground">
                  <T>This initiative needs an existing map.</T>
                </p>
              )}
              <label className="block space-y-1 text-sm font-medium">
                {needsTicket ? gt`TFS ticket` : gt`TFS ticket (optional)`}
                <Input value={ticket} onChange={(e) => setTicket(e.target.value)} />
              </label>
              {failure && (
                <p role="alert" className="text-destructive-foreground">
                  {failure}
                </p>
              )}
              <Button
                disabled={
                  !agents ||
                  !workflow ||
                  !project ||
                  !validInitiative ||
                  (needsTicket && !ticket.trim()) ||
                  pending ||
                  !!workflows.error
                }
                onClick={() => project && void start(project.id)}
              >
                <PlayIcon />
                <T>Start run</T>
              </Button>
            </div>
            {step && (
              <div className="space-y-3 rounded-xl border p-4">
                <StepSummary step={step} stage={library.find((s) => s.key === step.stageKey)} />
                <SettingsList step={step} />
              </div>
            )}
            {loop && workflow && (
              <div className="rounded-xl border p-4">
                <LoopSummary loop={loop} workflow={workflow} onSelect={select} />
              </div>
            )}
          </div>
        </div>
      </fieldset>
    </>
  );
}
