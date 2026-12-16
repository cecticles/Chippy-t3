import { useAtomValue } from "@effect/atom-react";
import { EnvironmentId } from "@t3tools/contracts";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { ActivityIcon, PlusIcon, RotateCcwIcon, SquareIcon } from "lucide-react";

import { Activity } from "react";
import { isElectron } from "~/env";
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
import { Runs, Status, useSpineCommand, useSpineQuery } from "./spine";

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
              aria-label={gt({ context: "a T3 Code server to pick" })`Environment`}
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
      {selected && connected.includes(selected) ? (
        <SpineEnvironment key={selected} environmentId={selected} runId={env ? run : undefined} />
      ) : (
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
  const runs = useSpineQuery(environmentId, { action: "runs" }, Runs);
  const select = (run: string | undefined) =>
    void navigate({ to: "/workflows", search: { spine: true, env: environmentId, run } });
  const ordered = runs.data?.toReversed();
  return (
    <div className="@container flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-0 flex-1 flex-col @3xl:flex-row">
        <aside className="flex max-h-48 shrink-0 flex-col border-b @3xl:max-h-none @3xl:w-72 @3xl:border-r @3xl:border-b-0">
          <div className="flex items-center justify-between px-4 py-3">
            <h2 className="font-medium">
              <T>Runs</T>
            </h2>
            {runId && (
              <Button size="sm" variant="outline" onClick={() => select(undefined)}>
                <PlusIcon />
                <T>New run</T>
              </Button>
            )}
          </div>
          <div className="overflow-y-auto px-2 pb-2">
            {runs.error && (
              <p role="alert" className="p-2 text-destructive-foreground">
                {runs.error}
              </p>
            )}
            {ordered?.length === 0 && (
              <p className="p-2 text-muted-foreground">
                <T>No runs yet</T>
              </p>
            )}
            {ordered?.map((run) => (
              <Link
                key={run.runId}
                to="/workflows"
                search={{ spine: true, env: environmentId, run: run.runId }}
                aria-current={run.runId === runId ? "page" : undefined}
                className="block rounded-lg px-2 py-2 hover:bg-muted/50 aria-[current=page]:bg-accent"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-medium">{run.initiativeId}</span>
                  <RunStatus status={run.status} />
                </div>
                <div className="truncate text-xs text-muted-foreground">
                  {run.workflowId} · {new Date(run.createdAt).toLocaleString()}
                  <div className="truncate">{run.projectPath}</div>
                </div>
              </Link>
            ))}
          </div>
        </aside>
        <div className="min-h-0 min-w-0 flex-1 overflow-y-auto scrollbar-gutter-both">
          <div className="mx-auto max-w-3xl space-y-5 p-4 @3xl:p-7">
            {runId ? (
              <RunDetail
                key={runId}
                environmentId={environmentId}
                runId={runId}
                agents={agents}
                onChanged={runs.refresh}
              />
            ) : (
              <WorkflowLauncher
                environmentId={environmentId}
                agents={agents}
                onStarted={(id) => {
                  runs.refresh();
                  select(id);
                }}
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
