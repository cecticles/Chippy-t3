import { T, useGT } from "gt-react";
import {
  ArrowDownIcon,
  CheckIcon,
  CircleAlertIcon,
  CircleDashedIcon,
  ClockIcon,
  CornerDownLeftIcon,
  PlayIcon,
  SquareIcon,
  UserRoundIcon,
  WorkflowIcon,
  XIcon,
} from "lucide-react";
import { cn } from "~/lib/utils";
import { Button } from "../ui/button";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import type { Loop, Run, Stage, Step, Workflow } from "./spine";

type Item = (typeof Run.Type)["items"][number];
export type Selection = { stepId: string } | { loopId: string };
export function stepName(step: Step, stages: readonly Stage[]) {
  return step.label?.trim() || stages.find((s) => s.key === step.stageKey)?.label || step.stageKey;
}

export function SpineSelect({
  label,
  value,
  options,
  onChange,
  placeholder,
}: {
  label: string;
  value: string | null;
  options: readonly { value: string; label: string }[];
  onChange: (value: string) => void;
  placeholder?: string;
}) {
  return (
    <Select
      value={value}
      onValueChange={(v) => {
        if (v !== null) onChange(v);
      }}
    >
      <SelectTrigger aria-label={label} size="sm">
        <SelectValue>
          {options.find((o) => o.value === value)?.label ?? value ?? placeholder ?? label}
        </SelectValue>
      </SelectTrigger>
      <SelectPopup>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectPopup>
    </Select>
  );
}

export function useScopeLabels() {
  const gt = useGT();
  const labels: Record<string, string> = {
    prd: gt`Per PRD`,
    repo: gt`Per repository`,
    ticket: gt`Per ticket`,
    run: gt`Per run`,
  };
  return labels;
}

function StepState({ status }: { status: string }) {
  const gt = useGT();
  const states = {
    running: [PlayIcon, gt`Running`, "text-info-foreground"],
    needs_human: [CircleAlertIcon, gt`Needs you`, "text-warning-foreground"],
    done: [CheckIcon, gt`Done`, "text-success-foreground"],
    waiting: [ClockIcon, gt`Waiting`, "text-muted-foreground"],
    stopped: [SquareIcon, gt`Stopped`, "text-muted-foreground"],
    pending: [CircleDashedIcon, gt`Pending`, "text-muted-foreground"],
    released: [SquareIcon, gt`Released`, "text-muted-foreground"],
    failed: [XIcon, gt`Failed`, "text-destructive-foreground"],
  } as const;
  const [Icon, label, color] = Object.entries(states).find(([key]) => key === status)?.[1] ?? [
    CircleDashedIcon,
    status,
    "text-muted-foreground",
  ];
  return (
    <span className={cn("inline-flex items-center gap-1 text-xs font-medium", color)}>
      <Icon className="size-3.5" />
      {label}
    </span>
  );
}

export function WorkflowDiagram({
  workflow,
  stages,
  selection,
  onSelect,
  item,
  invalid = [],
  gates = [],
}: {
  workflow: Workflow;
  stages: readonly Stage[];
  selection: Selection | null;
  onSelect: (next: Selection) => void;
  item?: Item | undefined;
  invalid?: readonly { stepId?: string | null | undefined; loopId?: string | null | undefined }[];
  gates?: (typeof Run.Type)["gates"];
}) {
  const gt = useGT();
  const scope = useScopeLabels();
  const { steps, loops } = workflow;
  const selectedStep = selection && "stepId" in selection ? selection.stepId : null;
  const selectedLoop = selection && "loopId" in selection ? selection.loopId : null;
  const route = loops.find((loop) => loop.loopId === selectedLoop);
  const positions = new Map(steps.map((step, i) => [step.stepId, i]));
  const current = item?.currentStepId;
  const labelFor = (id: string) => {
    const step = steps.find((s) => s.stepId === id);
    return step ? stepName(step, stages) : id;
  };
  const hot = (loop: Loop) =>
    selectedLoop === loop.loopId ||
    (selectedLoop === null && (selectedStep === loop.fromStepId || selectedStep === loop.toStepId));
  return (
    <section className="min-w-0 space-y-3" aria-label={gt`Workflow diagram`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 font-medium">
          <WorkflowIcon className="size-4 text-icon-muted" />
          <T>Workflow</T>
          <span className="text-xs text-muted-foreground">{steps.length}</span>
        </h3>
        {item && current && current !== selectedStep && (
          <Button size="xs" variant="outline" onClick={() => onSelect({ stepId: current })}>
            <T>Jump to current step</T>
          </Button>
        )}
      </div>
      <div className="overflow-x-auto p-1">
        <ol
          className="relative grid"
          style={{
            gridTemplateColumns: loops.length ? "minmax(12rem, 1fr) auto" : "minmax(0, 1fr)",
          }}
        >
          {steps.map((step, i) => {
            const stage = stages.find((s) => s.key === step.stageKey);
            const selected = selectedStep === step.stepId;
            const endpoint =
              route && (route.toStepId === step.stepId || route.fromStepId === step.stepId);
            const isCurrent = step.stepId === current;
            const needsAnswer = gates.some(
              (g) => g.itemId === item?.itemId && g.stepId === step.stepId,
            );
            const status = item
              ? needsAnswer
                ? "needs_human"
                : isCurrent
                  ? item.status
                  : item.completedStepIds.includes(step.stepId)
                    ? "done"
                    : step.runLevel === item.itemKind
                      ? "pending"
                      : null
              : null;
            const human = (step.settings?.actor ?? stage?.actor) === "human";
            const error = invalid.some((e) => e.stepId === step.stepId);
            return (
              <li
                key={step.stepId}
                className="relative col-start-1 min-w-0"
                style={{ gridRow: i + 1 }}
              >
                <button
                  type="button"
                  aria-pressed={selected}
                  aria-current={isCurrent ? "step" : undefined}
                  onClick={() => onSelect({ stepId: step.stepId })}
                  className={cn(
                    "flex min-h-14 w-full cursor-pointer flex-wrap items-center gap-x-2.5 gap-y-1 rounded-xl border px-3 py-2 text-left outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                    isCurrent && "border-info/60 bg-info/5",
                    status === "needs_human" && "border-warning/60 bg-warning/5",
                    endpoint && "border-info border-dashed bg-info/5",
                    selected && "border-primary/70 bg-accent/50 ring-2 ring-inset ring-primary/15",
                    error && "border-destructive bg-destructive/5",
                  )}
                >
                  <span className="font-mono text-xs text-muted-foreground">
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  <span className="min-w-0 flex-1 basis-24 wrap-anywhere">
                    <span className="block text-sm font-medium">{stepName(step, stages)}</span>
                    <span className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
                      {scope[step.runLevel] ?? step.runLevel}
                      {stage && (
                        <>
                          {" "}
                          ·{" "}
                          {human ? (
                            <>
                              <UserRoundIcon className="size-3" />
                              <T>Human</T>
                            </>
                          ) : (
                            gt`Agent`
                          )}
                        </>
                      )}
                    </span>
                  </span>
                  {error ? (
                    <CircleAlertIcon
                      className="size-4 text-destructive-foreground"
                      aria-label={gt`Invalid`}
                    />
                  ) : (
                    status && <StepState status={status} />
                  )}
                </button>
                {i < steps.length - 1 && (
                  <div className="flex items-center gap-2 pl-4 text-icon-muted" aria-hidden>
                    <ArrowDownIcon className="size-4" />
                    {steps[i + 1]?.runLevel !== step.runLevel && (
                      <span className="my-3 flex-1 border-t border-dashed" />
                    )}
                  </div>
                )}
              </li>
            );
          })}
          {loops.map((loop, i) => {
            const from = positions.get(loop.fromStepId),
              to = positions.get(loop.toStepId);
            if (from === undefined || to === undefined || from <= to) return null;
            const lane = loops.length - 1 - i;
            const offset = loops.slice(0, i).filter((l) => l.toStepId === loop.toStepId).length;
            return (
              <li
                key={loop.loopId}
                aria-hidden="true"
                className={cn(
                  "pointer-events-none relative col-start-2 rounded-r-lg border-y-2 border-r-2 border-dashed",
                  hot(loop)
                    ? "border-info text-info-foreground"
                    : "border-muted-foreground/55 text-muted-foreground",
                )}
                style={{
                  gridRow: `${to + 1} / ${from + 1}`,
                  width: 20 + lane * 23,
                  marginRight: 14 + i * 23,
                  top: 14 + (offset % 3) * 14,
                }}
              >
                <span className="absolute -top-[5px] left-0 size-2 rotate-45 border-b-2 border-l-2 border-current" />
                <span className="absolute top-1/2 -right-2.5 grid size-5 -translate-y-1/2 place-items-center rounded-full border border-current bg-background font-mono text-2xs font-semibold">
                  {i + 1}
                </span>
              </li>
            );
          })}
        </ol>
      </div>
      {loops.length > 0 && (
        <div className="space-y-1">
          <h4 className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <CornerDownLeftIcon className="size-3.5" />
            <T>Returns</T>
          </h4>
          {loops.map((loop, i) => {
            const counts = item?.loopCounts.find((l) => l.loopId === loop.loopId);
            return (
              <button
                key={loop.loopId}
                type="button"
                aria-pressed={loop.loopId === selectedLoop}
                onClick={() => onSelect({ loopId: loop.loopId })}
                className={cn(
                  "flex w-full cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                  hot(loop) && "bg-muted",
                  invalid.some((e) => e.loopId === loop.loopId) && "text-destructive-foreground",
                )}
              >
                <span className="grid size-5 shrink-0 place-items-center rounded-full border font-mono text-info-foreground">
                  {i + 1}
                </span>
                <span className="min-w-0 flex-1 wrap-anywhere">
                  <span className="block font-medium">{loop.label || loop.kind}</span>
                  {labelFor(loop.fromStepId)} → {labelFor(loop.toStepId)}
                </span>
                <span className="text-muted-foreground tabular-nums">
                  {counts ? (
                    `${counts.count} / ${counts.effectiveLimit}`
                  ) : item ? (
                    gt`Unknown`
                  ) : (
                    <>
                      <T>Limit</T> {loop.limit ?? 3}
                    </>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}

export function SettingsList({ step }: { step: Step }) {
  const gt = useGT();
  const entries = Object.entries(step.settings ?? {});
  return entries.length > 0 ? (
    <details className="space-y-2 text-xs">
      <summary className="cursor-pointer font-medium">
        <T>Settings</T>
      </summary>
      <dl className="space-y-1.5">
        {entries.map(([k, v]) => (
          <div key={k} className="flex flex-wrap justify-between gap-1 wrap-anywhere">
            <dt className="text-muted-foreground">{settingLabel(k)}</dt>
            <dd>{v === "" ? gt`Default` : typeof v === "string" ? v : JSON.stringify(v)}</dd>
          </div>
        ))}
      </dl>
    </details>
  ) : null;
}

export function settingLabel(name: string) {
  return name.replaceAll(/([A-Z])/g, " $1").replace(/^./, (s) => s.toUpperCase());
}

export function StepSummary({ step, stage }: { step: Step; stage: Stage | undefined }) {
  const scope = useScopeLabels();
  return (
    <div className="space-y-1.5 wrap-anywhere">
      <p className="text-xs text-muted-foreground">
        {scope[step.runLevel] ?? step.runLevel} · <code>{step.stepId}</code>
      </p>
      <h3 className="font-medium">{step.label || stage?.label || step.stageKey}</h3>
      {stage && <p className="text-sm text-muted-foreground">{stage.note}</p>}
    </div>
  );
}

export function LoopSummary({
  loop,
  workflow,
  onSelect,
  item,
}: {
  loop: Loop;
  workflow: Workflow;
  onSelect: (next: Selection) => void;
  item?: Item | undefined;
}) {
  const count = item?.loopCounts.find((l) => l.loopId === loop.loopId);
  return (
    <div className="space-y-2 wrap-anywhere">
      <h3 className="font-medium">{loop.label || loop.kind}</h3>
      <p className="text-xs text-muted-foreground">
        {loop.kind} · <T>Limit</T>{" "}
        {count ? (
          `${count.count} / ${count.effectiveLimit}`
        ) : item ? (
          <T>Unknown</T>
        ) : (
          (loop.limit ?? 3)
        )}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {[loop.fromStepId, loop.toStepId].map((id, i) => (
          <Button
            key={id}
            variant="outline"
            size="xs-multiline"
            disabled={!workflow.steps.some((s) => s.stepId === id)}
            onClick={() => onSelect({ stepId: id })}
          >
            {i === 0 ? <T>Source</T> : <T>Target</T>} · {id}
          </Button>
        ))}
      </div>
    </div>
  );
}
