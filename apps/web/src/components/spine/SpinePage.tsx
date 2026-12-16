import { useAtomValue } from "@effect/atom-react";
import { EnvironmentId } from "@t3tools/contracts";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import {
  ActivityIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  PlusIcon,
  RotateCcwIcon,
  SquareIcon,
} from "lucide-react";

import { Activity, useState } from "react";
import { isElectron } from "~/env";
import { cn } from "~/lib/utils";
import { workspaceAreaProps } from "../../lib/workspaceFocus";
import {
  useConnectedEnvironmentIds,
  useEnvironments,
  usePrimaryEnvironmentId,
} from "../../state/environments";
import { serverEnvironment } from "../../state/server";
import {
  WorkspaceBreadcrumb,
  WorkspaceBreadcrumbItem,
  WorkspaceBreadcrumbSeparator,
} from "../WorkspaceBreadcrumb";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { Button } from "../ui/button";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { SidebarInset } from "../ui/sidebar";
import { WorkflowsEmpty } from "../workflows/WorkflowsEmpty";
import { RunDetail, RunStatus } from "./RunDetail";
import { WorkflowLauncher } from "./WorkflowLauncher";
import { SpineSelect } from "./WorkflowDiagram";
import { Gates, Runs, Status, useSpineCommand, useSpineQuery } from "./spine";

export default function SpinePage() {
  const gt = useGT();
  const navigate = useNavigate();
  const { env, run } = useSearch({ from: "/_chat/workflows" });
  const primary = usePrimaryEnvironmentId();
  const connected = useConnectedEnvironmentIds();
  const { environments } = useEnvironments();
  const selected = env ? EnvironmentId.make(env) : (primary ?? connected[0]);
  const label = environments.find((entry) => entry.environmentId === selected)?.label;
  return (
    <SidebarInset {...workspaceAreaProps("workflows", 1)} className="h-dvh min-h-0 overflow-hidden">
      <WorkspacePageHeader electron={isElectron} className="border-b">
        <WorkspaceBreadcrumb ariaLabel={gt`Workflows breadcrumb`} className="flex-1">
          <WorkspaceBreadcrumbItem>
            <Link
              className="hover:text-foreground"
              to="/workflows"
              search={{ env: selected ?? undefined }}
            >
              <T>Workflows</T>
            </Link>
          </WorkspaceBreadcrumbItem>
          <WorkspaceBreadcrumbSeparator />
          <WorkspaceBreadcrumbItem current>
            <h1>
              <T>Spine</T>
            </h1>
          </WorkspaceBreadcrumbItem>
        </WorkspaceBreadcrumb>
        <div className="min-w-0 max-w-1/2">
          <Select
            value={selected ?? null}
            onValueChange={(value) => {
              if (value) void navigate({ to: "/workflows", search: { spine: true, env: value } });
            }}
          >
            <SelectTrigger
              size="sm"
              aria-label={gt({ context: "a Chippy3 server to pick" })`Environment`}
            >
              <SelectValue>{label ?? selected}</SelectValue>
            </SelectTrigger>
            <SelectPopup>
              {environments
                .filter((entry) => connected.includes(entry.environmentId))
                .map((entry) => (
                  <SelectItem key={entry.environmentId} value={entry.environmentId}>
                    {entry.label}
                  </SelectItem>
                ))}
            </SelectPopup>
          </Select>
        </div>
      </WorkspacePageHeader>
      {selected && (
        <Activity mode={connected.includes(selected) ? "visible" : "hidden"}>
          <SpineEnvironment key={selected} environmentId={selected} runId={env ? run : undefined} />
        </Activity>
      )}
      {(!selected || !connected.includes(selected)) && (
        <WorkflowsEmpty title={gt`Environment offline`} description={label ?? selected} />
      )}
    </SidebarInset>
  );
}

type Selection = { readonly environmentId: EnvironmentId; readonly runId: string | undefined };

function SpineEnvironment(props: Selection) {
  const gt = useGT();
  const canOperate = useAtomValue(
    serverEnvironment.spineCommand.permissionAtom(props.environmentId),
  );
  if (!canOperate)
    return <WorkflowsEmpty title={gt`Spine`} description={gt`Terminal access is required.`} />;
  return <SpineService {...props} />;
}

function SpineService({ environmentId, runId }: Selection) {
  const gt = useGT();
  const status = useSpineQuery(environmentId, { action: "status" }, Status);
  const { execute, pending, failure } = useSpineCommand(environmentId, status.refresh);
  const state = status.data?.state;
  const running = state === "running";
  const agents = status.data?.agents === true;
  return (
    <div className="flex min-h-0 flex-1 flex-col text-sm">
      <div className="flex flex-wrap items-center gap-2 border-b bg-muted/20 px-4 py-2">
        <ActivityIcon
          className={running ? "size-4 text-success-foreground" : "size-4 text-muted-foreground"}
        />
        <span className="mr-auto font-medium">
          {running
            ? gt`Running`
            : state === "off"
              ? gt`Not configured`
              : state === "stopped"
                ? gt`Stopped`
                : state === "unavailable"
                  ? gt`Unavailable`
                  : gt`Connecting…`}
          {status.data?.version && (
            <span className="ml-2 text-xs text-muted-foreground">{status.data.version}</span>
          )}
        </span>
        {running ? (
          <>
            <Button
              size="sm"
              variant="ghost"
              disabled={pending}
              onClick={() => void execute({ action: "restart" }, gt`Restart Spine on this server?`)}
            >
              <RotateCcwIcon />
              <T>Restart</T>
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={pending}
              onClick={() => void execute({ action: "stop" }, gt`Stop Spine on this server?`)}
            >
              <SquareIcon />
              <T>Stop</T>
            </Button>
          </>
        ) : state === "stopped" ? (
          <Button size="sm" disabled={pending} onClick={() => void execute({ action: "start" })}>
            <T>Start Spine</T>
          </Button>
        ) : null}
        {status.error && (
          <Button size="sm" variant="outline" onClick={status.refresh}>
            <T>Retry</T>
          </Button>
        )}
      </div>
      {!!status.updated && (status.error || state === "stopped") && (
        <p className="px-4 pt-2 text-xs text-muted-foreground">
          <T>Last updated</T> · {new Date(status.updated).toLocaleTimeString()}
        </p>
      )}
      {(failure ?? status.error) && (
        <p role="alert" className="px-4 py-2 text-destructive-foreground">
          {failure ?? status.error}
        </p>
      )}
      {running && !agents && (
        <p className="border-b px-4 py-2 text-warning-foreground">
          <T>Restart Spine with the T3 adapter to launch runs and open threads.</T>
        </p>
      )}
      <Activity mode={running && !status.error ? "visible" : "hidden"}>
        <Dashboard environmentId={environmentId} runId={runId} agents={agents} />
      </Activity>
      {state === "off" || state === "unavailable" ? (
        <WorkflowsEmpty
          title={gt`Spine`}
          description={
            <T>
              Set <code>T3CODE_SPINE_DIR</code> to the Spine folder on this server and restart T3.
              Check that Spine is built for this platform.
            </T>
          }
        />
      ) : state === "stopped" ? (
        <WorkflowsEmpty
          title={gt`Spine`}
          description={gt`Start Spine to manage workflows and runs.`}
        />
      ) : null}
    </div>
  );
}

function Dashboard({ environmentId, runId, agents }: Selection & { readonly agents: boolean }) {
  const navigate = useNavigate();
  const gt = useGT();
  const { spineProject, gate } = useSearch({ from: "/_chat/workflows" });
  const runs = useSpineQuery(environmentId, { action: "runs" }, Runs);
  const gates = useSpineQuery(environmentId, { action: "gates" }, Gates);
  const [expanded, setExpanded] = useState(false);
  const [filter, setFilter] = useState("all");
  const [project, setProject] = useState("");
  const search = (run: string | undefined, gateId?: string) => ({
    spine: true as const,
    env: environmentId,
    run,
    spineProject,
    gate: gateId,
  });
  const select = (id: string | undefined) => {
    setExpanded(false);
    void navigate({ to: "/workflows", search: search(id) });
  };
  const refresh = () => {
    runs.refresh();
    gates.refresh();
  };
  const projects = new Map(runs.data?.map((r) => [r.externalProjectId, r.projectPath]));
  const groups = new Map<string, (typeof Gates.Type)[number][]>();
  for (const gate of gates.data ?? []) {
    const group = groups.get(gate.runId);
    if (group) group.push(gate);
    else groups.set(gate.runId, [gate]);
  }
  const ordered = runs.data?.toReversed().filter((r) => {
    if (project && project !== r.externalProjectId) return false;
    const final = ["failed", "done", "stopped"].includes(r.status);
    if (filter === "active") return !final;
    if (filter === "history") return final;
    if (filter === "needs") return groups.has(r.runId) || r.status === "needs_human";
    return true;
  });
  const counted = (status: string) => runs.data?.filter((r) => r.status === status).length ?? 0;
  return (
    <div className="@container flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-0 flex-1 flex-col @4xl:flex-row">
        <aside className="flex max-h-[45%] shrink-0 flex-col overflow-y-auto border-b @4xl:max-h-none @4xl:w-64 @4xl:border-r @4xl:border-b-0">
          <div className="space-y-2 px-3 py-3">
            <div className="flex items-center justify-between">
              <h2 className="hidden font-medium @4xl:block">
                <T>Runs</T>
              </h2>
              <div className="@4xl:hidden">
                <Button
                  size="sm"
                  variant="ghost"
                  aria-expanded={expanded}
                  onClick={() => setExpanded(!expanded)}
                >
                  {expanded ? <ChevronDownIcon /> : <ChevronRightIcon />}
                  <T>Runs</T> · {runs.data?.length ?? 0}
                  {!!gates.data?.length && (
                    <span className="text-warning-foreground">
                      <T>Approvals</T> · {gates.data.length}
                    </span>
                  )}
                </Button>
              </div>
              {runId && (
                <Button size="sm" variant="outline" onClick={() => select(undefined)}>
                  <PlusIcon />
                  <T>New run</T>
                </Button>
              )}
            </div>
            <div className={expanded ? "space-y-2" : "hidden space-y-2 @4xl:block"}>
              <div className="flex flex-wrap gap-1.5 text-xs">
                <div className="min-w-0 flex-1 basis-36">
                  <SpineSelect
                    label={gt`Status`}
                    value={filter}
                    options={[
                      { value: "all", label: gt`All runs` },
                      {
                        value: "needs",
                        label:
                          gt`Needs you` +
                          " · " +
                          (runs.data?.filter(
                            (r) => groups.has(r.runId) || r.status === "needs_human",
                          ).length ?? 0),
                      },
                      { value: "active", label: gt`Active` },
                      { value: "history", label: gt`History` },
                    ]}
                    onChange={setFilter}
                  />
                </div>
                {(projects.size > 1 || project) && (
                  <div className="min-w-0 flex-1 basis-36">
                    <SpineSelect
                      label={gt`Filter by project`}
                      value={project}
                      options={[
                        { value: "", label: gt`All projects` },
                        ...Array.from(projects, ([value, label]) => ({ value, label })),
                      ]}
                      onChange={setProject}
                    />
                  </div>
                )}
              </div>
              <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
                <span>
                  <T>Running</T> · {counted("running")}
                </span>
                <button
                  type="button"
                  className="cursor-pointer text-warning-foreground hover:underline"
                  onClick={() => setFilter(filter === "needs" ? "all" : "needs")}
                  aria-pressed={filter === "needs"}
                >
                  <T>Approvals</T> · {gates.data?.length ?? 0}
                </button>
              </div>
            </div>
          </div>
          <div
            className={cn(
              "space-y-1 px-2 pb-3 @4xl:min-h-0 @4xl:overflow-y-auto",
              !expanded && "hidden @4xl:block",
            )}
          >
            {(runs.error || gates.error) && (
              <div role="alert" className="p-2 text-destructive-foreground">
                {runs.error ?? gates.error}{" "}
                <Button size="xs" variant="outline" onClick={refresh}>
                  <T>Retry</T>
                </Button>
              </div>
            )}
            {ordered?.length === 0 && !runs.error && (
              <p className="p-2 text-muted-foreground">
                {runs.data?.length ? gt`No matching runs` : gt`No runs yet`}
              </p>
            )}
            {ordered?.map((r) => (
              <div key={r.runId}>
                <Link
                  to="/workflows"
                  search={search(r.runId)}
                  onClick={() => setExpanded(false)}
                  aria-current={r.runId === runId ? "page" : undefined}
                  className="block space-y-1 rounded-lg px-2 py-2 hover:bg-muted/50 aria-[current=page]:bg-accent"
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="truncate font-medium">{r.initiativeId}</span>
                    <RunStatus status={r.status} />
                  </div>
                  <div className="truncate text-xs text-muted-foreground">
                    {r.workflowId}
                    <div dir="auto" className="truncate">
                      {r.projectPath}
                    </div>
                    {new Date(r.createdAt).toLocaleString()}
                  </div>
                </Link>
                {groups.get(r.runId)?.map((g) => (
                  <Link
                    key={g.gateId}
                    to="/workflows"
                    search={search(r.runId, g.gateId)}
                    onClick={() => setExpanded(false)}
                    className="mx-2 my-1 block border-l-2 border-warning pl-2 text-xs text-warning-foreground hover:underline"
                  >
                    <span className="block truncate">
                      {g.itemId} · {g.stepId}
                    </span>
                    <span className="line-clamp-2 wrap-anywhere">{g.question}</span>
                  </Link>
                ))}
              </div>
            ))}
          </div>
        </aside>
        <div
          key={runId ?? "launch"}
          className="@container min-h-0 min-w-0 flex-1 overflow-y-auto scrollbar-gutter-both"
        >
          <div className="mx-auto max-w-5xl space-y-4 p-4 @3xl:p-6">
            {runId ? (
              <RunDetail
                key={gate ?? runId}
                environmentId={environmentId}
                runId={runId}
                gateId={gate}
                agents={agents}
                onChanged={refresh}
              />
            ) : (
              <WorkflowLauncher
                environmentId={environmentId}
                agents={agents}
                initialProject={spineProject}
                refreshRuns={refresh}
                onStarted={select}
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
