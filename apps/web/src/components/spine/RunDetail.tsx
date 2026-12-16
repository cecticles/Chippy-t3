import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { ThreadId, type EnvironmentId } from "@t3tools/contracts";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { CheckIcon, MessageSquareIcon, PauseIcon, PlayIcon, SquareIcon } from "lucide-react";
import { useState } from "react";

import { buildThreadRouteParams } from "../../threadRoutes";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { Textarea } from "../ui/textarea";
import {
  WorkflowDiagram,
  StepSummary,
  SettingsList,
  LoopSummary,
  SpineSelect,
  type Selection,
} from "./WorkflowDiagram";
import { Run, Stages, useSpineCommand, useSpineQuery } from "./spine";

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
      value === "stop" ? gt`Stop work on this item?` + " " + gate.itemId : undefined,
    );
  const allowed = gate.allowedAnswers;
  return (
    <section className="space-y-3 rounded-xl border border-warning/40 bg-warning/5 p-4">
      <p className="text-xs text-muted-foreground">
        {gate.itemId} · {gate.stepId}
      </p>
      <p className="font-medium whitespace-pre-wrap wrap-anywhere">{gate.question}</p>
      {gate.newestSendBackPath && (
        <p className="text-xs wrap-anywhere text-muted-foreground">{gate.newestSendBackPath}</p>
      )}
      {!!gate.blockers?.length && allowed.includes("approve") && (
        <p className="text-xs text-muted-foreground">
          <T>Approval marks the selected blockers as resolved and checks the evidence.</T>
        </p>
      )}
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
      {allowed.includes("retry") && (
        <p className="text-xs text-muted-foreground">
          <T>Retry can start another attempt at this step.</T>
        </p>
      )}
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
              {option.atLimit && gt`(one extra return for this item only)`}
            </Button>
          ))}
        {allowed.includes("stop") && (
          <Button
            size="sm"
            variant="destructive-outline"
            disabled={pending || !reason.trim()}
            onClick={() => answer("stop")}
          >
            <T>Stop item</T>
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
  gateId,
}: {
  readonly environmentId: EnvironmentId;
  readonly runId: string;
  readonly agents: boolean;
  readonly gateId: string | undefined;
  readonly onChanged: () => void;
}) {
  const gt = useGT();
  const {
    data: run,
    error,
    refresh,
    updated,
  } = useSpineQuery(environmentId, { action: "run", runId }, Run);
  const {
    execute,
    pending: submitting,
    failure,
  } = useSpineCommand(environmentId, () => {
    refresh();
    onChanged();
  });
  const stages = useSpineQuery(environmentId, { action: "stages" }, Stages);
  const { spineItem: itemId } = useSearch({ from: "/_chat/workflows" });
  const navigate = useNavigate({ from: "/workflows" });
  const [selection, select] = useState<Selection | null>(null);
  if (!run)
    return (
      <div role="status">
        {error ?? gt`Loading…`}{" "}
        {error && (
          <Button size="xs" variant="outline" onClick={refresh}>
            <T>Retry</T>
          </Button>
        )}
      </div>
    );
  const requested = run.gates.find((g) => g.gateId === gateId);
  const preferred = requested ?? run.gates[0];
  const item =
    run.items.find((i) => i.itemId === (itemId ?? preferred?.itemId)) ??
    run.items.find((i) => i.status === "needs_human") ??
    run.items.find((i) => i.status === "running") ??
    run.items[0];
  const library = stages.data ?? [];
  const loop =
    selection && "loopId" in selection
      ? run.workflow.loops.find((l) => l.loopId === selection.loopId)
      : undefined;
  const target =
    selection && "stepId" in selection
      ? selection.stepId
      : requested && requested.itemId === item?.itemId
        ? requested.stepId
        : (item?.currentStepId ?? item?.completedStepIds.at(-1));
  const step = run.workflow.steps.find((s) => s.stepId === target);
  const stage = library.find((s) => s.key === step?.stageKey);
  const sessions =
    item?.sessions.filter((s) => s.stepId === (loop?.fromStepId ?? step?.stepId)) ?? [];
  const live = item?.sessions.some((s) => s.status === "running" || s.status === "waiting");
  const releasable =
    item &&
    (item.itemKind === "prd" || item.itemKind === "ticket") &&
    !["released", "done"].includes(item.status);
  const changeItem = (id: string) => {
    void navigate({ replace: true, search: (prev) => ({ ...prev, spineItem: id }) });
    select(null);
  };
  const pr = item?.prLink;
  const reason =
    item?.reason &&
    !run.gates.some((gate) => gate.itemId === item.itemId && gate.question === item.reason)
      ? item.reason
      : null;
  const returns =
    item?.sendBacks
      .toReversed()
      .filter(
        (back) =>
          !loop ||
          (back.fromStepId === loop.fromStepId &&
            back.toStepId === loop.toStepId &&
            back.kind === loop.kind),
      ) ?? [];
  const showItem =
    item &&
    (item.itemKind !== "run" ||
      reason ||
      pr ||
      item.blockedBy.length > 0 ||
      returns.length > 0 ||
      sessions.length > 0 ||
      live);

  const pending = submitting || !!error;
  const active = !["stopped", "done", "failed"].includes(run.status);
  const reviewing = run.workflow.steps.some(
    (s) => s.stepId === item?.currentStepId && s.stageKey === "proposeAcs",
  );
  return (
    <>
      <section className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-medium wrap-anywhere">{run.initiativeId}</h2>
          <span role="status">
            <RunStatus status={run.status} />
          </span>
          {run.paused && run.status !== "paused" && <RunStatus status="paused" />}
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
                    gt`Stop this run and release unfinished work?` +
                      " " +
                      run.initiativeId +
                      " · " +
                      run.projectPath,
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
          {error && !!updated && (
            <>
              {" "}
              · <T>Last updated</T> {new Date(updated).toLocaleTimeString()}
            </>
          )}
        </p>
      )}
      {error && (
        <Button variant="outline" size="sm" onClick={refresh}>
          <T>Retry</T>
        </Button>
      )}
      {run.items.length > 1 && (
        <div className="flex flex-wrap items-center gap-2">
          <div className="min-w-0 flex-1 basis-48">
            <SpineSelect
              label={gt`Work item`}
              value={item?.itemId ?? null}
              options={run.items.map((i) => ({
                value: i.itemId,
                label: [i.itemId, i.title, i.status].filter(Boolean).join(" · "),
              }))}
              onChange={changeItem}
            />
          </div>
          {item && <RunStatus status={item.status} />}
        </div>
      )}
      <div className="grid items-start gap-5 border-t pt-4 @2xl:grid-cols-[1.15fr_1fr]">
        <WorkflowDiagram
          workflow={run.workflow}
          stages={library}
          selection={loop ? { loopId: loop.loopId } : step ? { stepId: step.stepId } : null}
          onSelect={select}
          item={item}
          gates={run.gates}
        />
        <div className="min-w-0 space-y-3">
          {active && reviewing && <SignOff runId={runId} execute={execute} pending={pending} />}
          {active &&
            run.gates.map((gate) => (
              <div key={gate.gateId} hidden={gate.itemId !== item?.itemId}>
                <Gate gate={gate} runId={runId} execute={execute} pending={pending} />
              </div>
            ))}
          {loop ? (
            <div className="rounded-xl border p-4">
              <LoopSummary loop={loop} workflow={run.workflow} onSelect={select} item={item} />
            </div>
          ) : (
            step && (
              <div className="space-y-3 rounded-xl border bg-muted/15 p-4">
                <StepSummary step={step} stage={stage} />
                <SettingsList step={step} />
              </div>
            )
          )}
          {showItem && (
            <div className="space-y-3 rounded-xl border p-4 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="mr-auto font-medium wrap-anywhere">
                  {[item.itemId, item.title].filter(Boolean).join(" · ")}
                </h3>
                {active && live && (
                  <Button
                    size="xs"
                    variant="outline"
                    disabled={pending}
                    onClick={() =>
                      void execute(
                        { action: "stopStage", runId, itemId: item.itemId },
                        gt`Stop this stage?` + " " + item.itemId + " · " + item.currentStepId,
                      )
                    }
                  >
                    <T>Stop stage</T>
                  </Button>
                )}
                {active && releasable && (
                  <Button
                    size="xs"
                    variant="outline"
                    disabled={pending}
                    onClick={() =>
                      void execute(
                        { action: "release", runId, itemId: item.itemId },
                        gt`Release this item from the run?` + " " + item.itemId,
                      )
                    }
                  >
                    <T>Release</T>
                  </Button>
                )}
              </div>
              {reason && <p className="wrap-anywhere">{reason}</p>}
              {item.blockedBy.length > 0 && (
                <p className="wrap-anywhere">
                  <T>Dependencies</T> · {item.blockedBy.join(", ")}
                </p>
              )}
              {pr &&
                (/^https?:\/\//i.test(pr) ? (
                  <a
                    className="block wrap-anywhere underline"
                    href={pr}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {pr}
                  </a>
                ) : (
                  <p className="wrap-anywhere">{pr}</p>
                ))}
              {sessions.map((session) => (
                <div key={session.externalSessionId} className="space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <MessageSquareIcon className="size-3.5 text-icon-muted" />
                    <T>Attempt</T> {session.attempt} <RunStatus status={session.status} />
                  </div>
                  {agents ? (
                    <Link
                      to="/$environmentId/$threadId"
                      params={buildThreadRouteParams(
                        scopeThreadRef(environmentId, ThreadId.make(session.externalSessionId)),
                      )}
                      className="block wrap-anywhere underline underline-offset-2"
                    >
                      {session.displayName}
                    </Link>
                  ) : (
                    <p className="wrap-anywhere">{session.displayName}</p>
                  )}
                </div>
              ))}
              {returns.map((back) => (
                <div key={back.path} className="space-y-1 border-t pt-2 wrap-anywhere">
                  <p>
                    {back.kind} · {back.fromStepId} → {back.toStepId}
                  </p>
                  <p className="text-muted-foreground">{back.summary ?? back.path}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
      {run.keptWorktrees.map((w) => (
        <div key={w.worktree} className="text-xs wrap-anywhere">
          <code>{w.worktree}</code> · {w.reason}
        </div>
      ))}
    </>
  );
}
