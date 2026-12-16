import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { ThreadId, type EnvironmentId } from "@t3tools/contracts";
import { Link } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { CheckIcon, MessageSquareIcon, PauseIcon, PlayIcon, SquareIcon } from "lucide-react";
import { useState } from "react";

import { buildThreadRouteParams } from "../../threadRoutes";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { Textarea } from "../ui/textarea";
import { Run, useSpineCommand, useSpineQuery } from "./spine";

export function RunStatus({ status }: { readonly status: string }) {
  const gt = useGT();
  switch (status) {
    case "running":
      return <Badge variant="info">{gt`Running`}</Badge>;
    case "needs_human":
      return <Badge variant="warning">{gt`Needs you`}</Badge>;
    case "done":
      return <Badge variant="success">{gt`Done`}</Badge>;
    case "failed":
      return <Badge variant="error">{gt`Failed`}</Badge>;
    case "paused":
      return <Badge variant="secondary">{gt`Paused`}</Badge>;
    case "stopped":
      return <Badge variant="secondary">{gt`Stopped`}</Badge>;
    default:
      return <Badge variant="outline">{status}</Badge>;
  }
}

type Controls = Pick<ReturnType<typeof useSpineCommand>, "pending" | "execute"> & {
  readonly runId: string;
};

function Gate({
  gate,
  runId,
  execute,
  pending,
}: Controls & { readonly gate: (typeof Run.Type)["gates"][number] }) {
  const gt = useGT();
  const [reason, setReason] = useState("");
  const [checked, setChecked] = useState<readonly string[]>([]);
  const answer = (value: string, sendBackKind?: string) =>
    void execute(
      {
        action: "answerGate",
        runId,
        gateId: gate.gateId,
        answer: value,
        reason: reason.trim(),
        checkedBlockerIds: checked,
        ...(sendBackKind ? { sendBackKind } : {}),
      },
      value === "stop" ? gt`Stop work on this item?` : undefined,
    );
  const allowed = gate.allowedAnswers;
  return (
    <section className="space-y-3 rounded-xl border border-warning/40 bg-warning/5 p-4">
      <p className="text-xs text-muted-foreground">
        {gate.itemId} · {gate.stepId}
      </p>
      <p className="font-medium whitespace-pre-wrap wrap-anywhere">{gate.question}</p>
      {gate.blockers?.map((blocker) => (
        <label key={blocker.id} className="flex items-start gap-2">
          <Checkbox
            checked={checked.includes(blocker.id)}
            onCheckedChange={(on) =>
              setChecked((ids) =>
                on ? [...ids, blocker.id] : ids.filter((id) => id !== blocker.id),
              )
            }
          />
          {blocker.text}
        </label>
      ))}
      <Textarea
        rows={2}
        aria-label={gt`Reason`}
        placeholder={gt`A reason is required to send back or stop.`}
        value={reason}
        onChange={(event) => setReason(event.target.value)}
      />
      <div className="flex flex-wrap gap-2">
        {allowed.includes("approve") && (
          <Button size="sm" disabled={pending} onClick={() => answer("approve")}>
            <CheckIcon />
            <T>Approve</T>
          </Button>
        )}
        {allowed.includes("retry") && (
          <Button size="sm" variant="outline" disabled={pending} onClick={() => answer("retry")}>
            <T>Retry</T>
          </Button>
        )}
        {allowed.includes("send_back") &&
          gate.sendBackOptions?.map((option) => (
            <Button
              key={option.kind}
              size="sm-multiline"
              variant="outline"
              disabled={pending || !reason.trim()}
              onClick={() => answer("send_back", option.kind)}
            >
              <T>Send back</T> · {option.kind} → {option.toStepId}{" "}
              {option.atLimit && gt`(raise limit by 1)`}
            </Button>
          ))}
        {allowed.includes("stop") && (
          <Button
            size="sm"
            variant="destructive-outline"
            disabled={pending || !reason.trim()}
            onClick={() => answer("stop")}
          >
            <T>Stop</T>
          </Button>
        )}
      </div>
    </section>
  );
}

function SignOff({ execute, runId, pending }: Controls) {
  const gt = useGT();
  const [notes, setNotes] = useState("");
  return (
    <details className="space-y-3 rounded-xl border p-4">
      <summary className="cursor-pointer font-medium">
        <T>Review acceptance criteria</T>
      </summary>
      <Textarea
        rows={2}
        aria-label={gt`Notes`}
        placeholder={gt`Notes`}
        value={notes}
        onChange={(event) => setNotes(event.target.value)}
      />
      <div className="flex gap-2">
        <Button
          size="sm"
          disabled={pending}
          onClick={() => void execute({ action: "signOff", runId, answer: "approve", notes })}
        >
          <T>Approve</T>
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={pending || !notes.trim()}
          onClick={() => void execute({ action: "signOff", runId, answer: "changes_asked", notes })}
        >
          <T>Request changes</T>
        </Button>
      </div>
    </details>
  );
}

export function RunDetail({
  environmentId,
  runId,
  agents,
  onChanged,
}: {
  readonly environmentId: EnvironmentId;
  readonly runId: string;
  readonly agents: boolean;
  readonly onChanged: () => void;
}) {
  const gt = useGT();
  const { data: run, error, refresh } = useSpineQuery(environmentId, { action: "run", runId }, Run);
  const {
    execute,
    pending: submitting,
    failure,
  } = useSpineCommand(environmentId, () => {
    refresh();
    onChanged();
  });
  if (!run) return <p role="status">{error ?? gt`Loading…`}</p>;
  const pending = submitting || !!error;
  const active = !["stopped", "done", "failed"].includes(run.status);
  const reviewing = run.items.some((item) =>
    run.workflow.steps.some(
      (step) => step.stepId === item.currentStepId && step.stageKey === "proposeAcs",
    ),
  );
  return (
    <>
      <section className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-medium wrap-anywhere">{run.initiativeId}</h2>
          <RunStatus status={run.status} />
          {active && (
            <div className="ml-auto flex items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={pending}
                onClick={() =>
                  void execute({ action: run.paused ? "resumeRun" : "pauseRun", runId })
                }
              >
                {run.paused ? (
                  <>
                    <PlayIcon />
                    <T>Resume</T>
                  </>
                ) : (
                  <>
                    <PauseIcon />
                    <T>Pause</T>
                  </>
                )}
              </Button>
              <Button
                size="sm"
                variant="destructive-outline"
                disabled={pending}
                onClick={() =>
                  void execute(
                    { action: "stopRun", runId },
                    gt`Stop this run and release unfinished work?`,
                  )
                }
              >
                <SquareIcon />
                <T>Stop run</T>
              </Button>
            </div>
          )}
        </div>
        <p className="text-xs wrap-anywhere text-muted-foreground">
          {run.workflow.name} · {run.projectPath}
        </p>
        {!run.gates.some((gate) => run.summary.includes(gate.question)) &&
          run.summary.toLowerCase() !== run.status && <p>{run.summary}</p>}
      </section>
      {(failure ?? error) && (
        <p role="alert" className="text-destructive-foreground">
          {failure ?? error}
        </p>
      )}
      {active && reviewing && <SignOff runId={runId} execute={execute} pending={pending} />}
      {active &&
        run.gates.map((gate) => (
          <Gate key={gate.gateId} gate={gate} runId={runId} execute={execute} pending={pending} />
        ))}
      <div className="divide-y border-y">
        {run.items.map((item) => {
          const live = item.sessions.some((s) => s.status === "running" || s.status === "waiting");
          const releasable =
            (item.itemKind === "prd" || item.itemKind === "ticket") &&
            !["released", "done"].includes(item.status);
          return (
            <section key={item.itemId} className="space-y-2 py-4">
              <div className="flex flex-wrap items-center gap-2">
                {item.itemKind !== "run" && (
                  <>
                    <h3 className="font-medium wrap-anywhere">{item.title || item.itemId}</h3>
                    <RunStatus status={item.status} />
                  </>
                )}
                {active && (live || releasable) && (
                  <div className="ml-auto flex gap-1">
                    {live && (
                      <Button
                        size="xs"
                        variant="outline"
                        disabled={pending}
                        onClick={() =>
                          void execute(
                            { action: "stopStage", runId, itemId: item.itemId },
                            gt`Stop this stage?`,
                          )
                        }
                      >
                        <T>Stop stage</T>
                      </Button>
                    )}
                    {releasable && (
                      <Button
                        size="xs"
                        variant="outline"
                        disabled={pending}
                        onClick={() =>
                          void execute(
                            { action: "release", runId, itemId: item.itemId },
                            gt`Release this item from the run?`,
                          )
                        }
                      >
                        <T>Release</T>
                      </Button>
                    )}
                  </div>
                )}
              </div>
              <ol className="flex flex-wrap gap-1">
                {run.workflow.steps
                  .filter((step) => step.runLevel === item.itemKind)
                  .map((step) => {
                    const done = item.completedStepIds.includes(step.stepId);
                    return (
                      <li key={step.stepId}>
                        <Badge
                          variant={
                            done
                              ? "success"
                              : step.stepId === item.currentStepId
                                ? "info"
                                : "secondary"
                          }
                        >
                          {done && <CheckIcon />}
                          {step.label ?? step.stepId}
                        </Badge>
                      </li>
                    );
                  })}
              </ol>
              {item.reason &&
                !run.gates.some(
                  (gate) => gate.itemId === item.itemId && gate.question === item.reason,
                ) && <p className="text-xs wrap-anywhere text-muted-foreground">{item.reason}</p>}
              {item.prLink && <p className="text-xs wrap-anywhere">{item.prLink}</p>}
              {item.sessions.map((session) => (
                <div key={session.externalSessionId} className="flex items-center gap-2 text-xs">
                  <MessageSquareIcon className="size-3.5 shrink-0 text-icon-muted" />
                  {agents ? (
                    <Link
                      to="/$environmentId/$threadId"
                      params={buildThreadRouteParams(
                        scopeThreadRef(environmentId, ThreadId.make(session.externalSessionId)),
                      )}
                      className="truncate underline underline-offset-2"
                    >
                      {session.displayName}
                    </Link>
                  ) : (
                    <span className="truncate">{session.displayName}</span>
                  )}
                  <RunStatus status={session.status} />
                </div>
              ))}
            </section>
          );
        })}
      </div>
    </>
  );
}
