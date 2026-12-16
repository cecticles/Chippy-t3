import type { Json } from "effect/Schema";
import { T, useGT } from "gt-react";
import {
  ArrowDownIcon,
  ArrowUpIcon,
  CornerDownLeftIcon,
  RotateCcwIcon,
  Trash2Icon,
} from "lucide-react";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { Input } from "../ui/input";
import { Textarea } from "../ui/textarea";
import type { Loop, Stage, Step, Workflow } from "./spine";
import {
  SpineSelect,
  StepSummary,
  settingLabel,
  stepName,
  useScopeLabels,
} from "./WorkflowDiagram";

function Field({
  setting,
  value,
  onChange,
}: {
  setting: Stage["settings"][number];
  value: Json | undefined;
  onChange: (next: Json | undefined) => void;
}) {
  const gt = useGT();
  const current = value === undefined ? setting.default : value;
  const label = settingLabel(setting.name);
  const defaultLabel = gt`Default`;
  return (
    <div className="space-y-1">
      <div className="flex min-h-6 items-center justify-between gap-2 text-xs">
        <span>{label}</span>
        {value !== undefined ? (
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label={gt`Reset` + " " + label}
            onClick={() => onChange(undefined)}
          >
            <RotateCcwIcon />
          </Button>
        ) : (
          <span className="text-muted-foreground">{defaultLabel}</span>
        )}
      </div>
      {setting.name === "provider" && !current && (
        <p className="text-xs text-muted-foreground">
          <T>Uses the project's default model.</T>
        </p>
      )}
      {setting.type === "bool" ? (
        <Checkbox checked={current === true} aria-label={label} onCheckedChange={onChange} />
      ) : setting.type === "list" ? (
        setting.options ? (
          <div className="flex flex-wrap gap-3">
            {setting.options.map((o) => (
              <label key={o} className="flex items-center gap-1.5">
                <Checkbox
                  checked={Array.isArray(current) && current.includes(o)}
                  onCheckedChange={(checked) => {
                    const list = Array.isArray(current) ? current : [];
                    onChange(checked ? [...list, o] : list.filter((x) => x !== o));
                  }}
                />
                {o}
              </label>
            ))}
          </div>
        ) : (
          <Textarea
            aria-label={label}
            rows={2}
            value={Array.isArray(current) ? current.join("\n") : ""}
            onChange={(e) => onChange(e.target.value ? e.target.value.split("\n") : [])}
          />
        )
      ) : setting.options ? (
        <SpineSelect
          label={label}
          options={setting.options.map((o) => ({ value: o, label: o || defaultLabel }))}
          value={String(current)}
          onChange={onChange}
        />
      ) : setting.type === "int" ? (
        <Input
          type="number"
          aria-label={label}
          min={setting.min ?? undefined}
          max={setting.max ?? undefined}
          value={typeof current === "number" ? current : ""}
          onChange={(e) => onChange(e.target.value === "" ? "" : Number(e.target.value))}
        />
      ) : (
        <Input
          aria-label={label}
          value={String(current)}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </div>
  );
}

export function StepSettings({
  step,
  stage,
  index,
  length,
  onUpdate,
  onMove,
  onRemove,
  onReturn,
}: {
  step: Step;
  stage: Stage;
  index: number;
  length: number;
  onUpdate: (next: Step) => void;
  onMove: (amount: number) => void;
  onRemove: () => void;
  onReturn: (kind: string) => void;
}) {
  const gt = useGT();
  const scopes = useScopeLabels();
  const agentFields = new Set(["provider", "model", "reasoningLevel", "skill"]);
  const human = (step.settings?.actor ?? stage.actor) === "human";
  return (
    <div className="space-y-3">
      <StepSummary step={step} stage={stage} />
      <div className="flex flex-wrap gap-1">
        <Button variant="outline" size="xs" disabled={index === 0} onClick={() => onMove(-1)}>
          <ArrowUpIcon />
          <T>Move up</T>
        </Button>
        <Button
          variant="outline"
          size="xs"
          disabled={index === length - 1}
          onClick={() => onMove(1)}
        >
          <ArrowDownIcon />
          <T>Move down</T>
        </Button>
        <Button
          size="icon-xs"
          variant="ghost-destructive"
          aria-label={gt`Remove step`}
          onClick={onRemove}
        >
          <Trash2Icon />
        </Button>
      </div>
      <label className="block space-y-1 text-xs">
        <T>Step label</T>
        <Input
          placeholder={stage.label}
          value={step.label ?? ""}
          onChange={(e) => onUpdate({ ...step, label: e.target.value || null })}
        />
      </label>
      <div className="space-y-1 text-xs">
        <T>Scope</T>
        <SpineSelect
          label={gt`Scope`}
          value={step.runLevel}
          options={stage.runLevels.map((o) => ({ value: o, label: scopes[o] ?? o }))}
          onChange={(runLevel) => onUpdate({ ...step, runLevel })}
        />
      </div>
      <div className="space-y-1 text-xs text-muted-foreground">
        {stage.needs.length > 0 && (
          <p>
            <T>Required inputs</T> · {stage.needs.join(", ")}
          </p>
        )}
        {!!stage.uses?.length && (
          <p>
            <T>Optional inputs</T> · {stage.uses.join(", ")}
          </p>
        )}
        {stage.produces.length > 0 && (
          <p>
            <T>Outputs</T> · {stage.produces.join(", ")}
          </p>
        )}
      </div>
      {index > 0 &&
        stage.sendBackKinds.map((kind) => (
          <Button key={kind} variant="outline" size="xs-multiline" onClick={() => onReturn(kind)}>
            <CornerDownLeftIcon />
            <T>Return</T> · {kind}
          </Button>
        ))}
      {stage.settings.length > 0 && (
        <div className="space-y-2 border-t pt-2">
          {stage.settings
            .filter((setting) => !human || !agentFields.has(setting.name))
            .map((setting) => (
              <Field
                key={setting.name}
                setting={setting}
                value={step.settings?.[setting.name]}
                onChange={(value) => {
                  const settings = { ...step.settings };
                  if (value === undefined) delete settings[setting.name];
                  else settings[setting.name] = value;
                  onUpdate({ ...step, settings });
                }}
              />
            ))}
        </div>
      )}
    </div>
  );
}

export function LoopSettings({
  loop,
  workflow,
  stages,
  onUpdate,
  onRemove,
}: {
  loop: Loop;
  workflow: Workflow;
  stages: readonly Stage[];
  onUpdate: (next: Loop) => void;
  onRemove: () => void;
}) {
  const gt = useGT();
  const from = workflow.steps.findIndex((s) => s.stepId === loop.fromStepId);
  const source = workflow.steps[from];
  const kinds = stages.find((s) => s.key === source?.stageKey)?.sendBackKinds ?? [];
  return (
    <div className="space-y-3">
      <h3 className="font-medium">
        <T>Return</T> · {loop.fromStepId}
      </h3>
      <label className="block space-y-1 text-xs">
        <T>Label</T>
        <Input
          value={loop.label ?? ""}
          placeholder={loop.kind}
          onChange={(e) => onUpdate({ ...loop, label: e.target.value || null })}
        />
      </label>
      <div className="space-y-1 text-xs">
        <T>Reason</T>
        <SpineSelect
          label={gt`Reason`}
          value={loop.kind}
          options={kinds.map((k) => ({ value: k, label: k }))}
          onChange={(kind) => onUpdate({ ...loop, kind })}
        />
      </div>
      <div className="space-y-1 text-xs">
        <T>Target</T>
        <SpineSelect
          label={gt`Target`}
          value={loop.toStepId}
          options={workflow.steps
            .slice(0, Math.max(0, from))
            .map((s, i) => ({ value: s.stepId, label: `${i + 1}. ${stepName(s, stages)}` }))}
          onChange={(toStepId) => onUpdate({ ...loop, toStepId })}
        />
      </div>
      <label className="block space-y-1 text-xs">
        <T>Limit</T>
        <Input
          type="number"
          min={1}
          value={loop.limit ?? 3}
          onChange={(e) => onUpdate({ ...loop, limit: Number(e.target.value) })}
        />
      </label>
      <p className="text-xs wrap-anywhere text-muted-foreground">
        {workflow.steps
          .slice(
            workflow.steps.findIndex((s) => s.stepId === loop.toStepId),
            from + 1,
          )
          .map((s) => stepName(s, stages))
          .join(" → ")}
      </p>
      <Button size="xs" variant="destructive-outline" onClick={onRemove}>
        <Trash2Icon />
        <T>Remove return</T>
      </Button>
    </div>
  );
}
