import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useRoute } from "wouter";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import KnowledgeReferences from "@/components/KnowledgeReferences";
import { ArrowLeft, Edit2, Trash2, Loader2 } from "lucide-react";

type Status = "todo" | "in-progress" | "completed" | "blocked";
type Priority = "low" | "medium" | "high" | "urgent";
const fieldClass =
  "w-full rounded-full border-2 border-black/85 bg-white px-4 py-2 text-foreground shadow-none";
const empty = {
  title: "",
  description: "",
  status: "todo" as Status,
  priority: "medium" as Priority,
  dueDate: "",
  projectId: null as number | null,
};
export default function TaskDetail() {
  const [, params] = useRoute("/tasks/:id");
  const [, navigate] = useLocation();
  const id = Number(params?.id);
  const validId = Number.isSafeInteger(id) && id > 0;
  const [isEditing, setIsEditing] = useState(false);
  const [form, setForm] = useState(empty);
  const [error, setError] = useState<string | null>(null);
  const lock = useRef(false);
  useEffect(() => {
    setIsEditing(false);
    setError(null);
  }, [id]);
  const query = trpc.tasks.get.useQuery({ id }, { enabled: validId });
  const task = query.data;
  const projectQuery = trpc.projects.list.useQuery({}); // Protected list is owner-scoped by the server.
  const projects = (projectQuery.data ?? []).filter(
    project => !task || project.userId === task.userId
  );
  const projectId = task?.projectId ?? task?.linkedProjectId ?? null; // Legacy fallback is read-only.
  const project = projects.find(item => item.id === projectId);
  const update = trpc.tasks.update.useMutation();
  const remove = trpc.tasks.delete.useMutation();
  const busy = update.isPending || remove.isPending;
  const edit = () => {
    if (!task || busy || isEditing) return;
    setForm({
      title: task.title,
      description: task.description ?? "",
      status: task.status ?? "todo",
      priority: task.priority ?? "medium",
      dueDate: task.dueDate
        ? new Date(task.dueDate).toISOString().slice(0, 10)
        : "",
      projectId,
    });
    setError(null);
    setIsEditing(true);
  };
  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy || lock.current || !validId) return;
    lock.current = true;
    setError(null);
    try {
      await update.mutateAsync({
        id,
        ...form,
        title: form.title.trim(),
        dueDate: form.dueDate ? new Date(form.dueDate) : null,
        completedDate:
          form.status === "completed"
            ? (task?.completedDate ?? new Date())
            : null,
      });
      setIsEditing(false);
      toast.success("Task updated");
      void query.refetch();
    } catch (cause) {
      const message =
        cause instanceof Error
          ? cause.message
          : "Could not update task. Try again.";
      setError(message);
      toast.error(message);
    } finally {
      lock.current = false;
    }
  };
  const deleteTask = async () => {
    if (
      busy ||
      lock.current ||
      !task ||
      !confirm(`Delete “${task.title}”? This cannot be undone.`)
    )
      return;
    lock.current = true;
    setError(null);
    try {
      await remove.mutateAsync({ id });
      toast.success("Task deleted");
      navigate("/tasks");
    } catch (cause) {
      const message =
        cause instanceof Error
          ? cause.message
          : "Could not delete task. Try again.";
      setError(message);
      toast.error(message);
    } finally {
      lock.current = false;
    }
  };
  return (
    <div className="space-y-6 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/tasks"
          className="inline-flex items-center gap-2 rounded-full px-3 py-2 text-sm font-medium hover:bg-muted"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to tasks
        </Link>
        {task && (
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={busy || isEditing}
              onClick={edit}
            >
              <Edit2 className="mr-2 h-4 w-4" aria-hidden="true" />
              Edit
            </Button>
            <Button
              variant="destructive"
              size="sm"
              disabled={busy}
              onClick={() => void deleteTask()}
            >
              {remove.isPending ? (
                <Loader2
                  className="mr-2 h-4 w-4 animate-spin motion-reduce:animate-none"
                  aria-hidden="true"
                />
              ) : (
                <Trash2 className="mr-2 h-4 w-4" aria-hidden="true" />
              )}
              {remove.isPending ? "Deleting…" : "Delete"}
            </Button>
          </div>
        )}
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {!validId ? (
        <p>Task not found.</p>
      ) : query.isLoading ? (
        <p role="status" className="flex items-center gap-2">
          <Loader2
            aria-hidden="true"
            className="h-4 w-4 animate-spin motion-reduce:animate-none"
          />
          Loading task…
        </p>
      ) : query.error && !task ? (
        <div role="alert">
          <p>Could not load task: {query.error.message}</p>
          <Button variant="outline" onClick={() => void query.refetch()}>
            Retry task
          </Button>
        </div>
      ) : !task ? (
        <p>Task not found.</p>
      ) : (
        <>
          {query.error && (
            <div role="alert">
              <p>Could not refresh task. Your unsaved changes are kept.</p>
              <Button variant="outline" onClick={() => void query.refetch()}>
                Retry task
              </Button>
            </div>
          )}
          {isEditing ? (
            <Card className="dev-card rounded-[1.5rem] bg-[#F5F3F0] p-6 shadow-none">
              <form
                onSubmit={save}
                className="space-y-4"
                aria-busy={update.isPending}
              >
                <fieldset disabled={busy} className="space-y-4">
                  <legend className="mb-4 text-lg font-semibold">
                    Edit task
                  </legend>
                  <label className="block text-sm font-semibold">
                    Title
                    <Input
                      value={form.title}
                      onChange={e =>
                        setForm({ ...form, title: e.target.value })
                      }
                      required
                      maxLength={255}
                      className={`${fieldClass} mt-2`}
                    />
                  </label>
                  <label className="block text-sm font-semibold">
                    Description
                    <Textarea
                      value={form.description}
                      onChange={e =>
                        setForm({ ...form, description: e.target.value })
                      }
                      rows={4}
                      className="mt-2 rounded-[1.2rem] border-2 border-black/85 bg-white shadow-none"
                    />
                  </label>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <label className="block text-sm font-semibold">
                      Status
                      <select
                        value={form.status}
                        onChange={e =>
                          setForm({ ...form, status: e.target.value as Status })
                        }
                        className={`${fieldClass} mt-2`}
                      >
                        <option value="todo">To Do</option>
                        <option value="in-progress">In Progress</option>
                        <option value="completed">Completed</option>
                        <option value="blocked">Blocked</option>
                      </select>
                    </label>
                    <label className="block text-sm font-semibold">
                      Priority
                      <select
                        value={form.priority}
                        onChange={e =>
                          setForm({
                            ...form,
                            priority: e.target.value as Priority,
                          })
                        }
                        className={`${fieldClass} mt-2`}
                      >
                        <option value="low">Low</option>
                        <option value="medium">Medium</option>
                        <option value="high">High</option>
                        <option value="urgent">Urgent</option>
                      </select>
                    </label>
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <label className="block text-sm font-semibold">
                      Due Date
                      <Input
                        type="date"
                        value={form.dueDate}
                        onChange={e =>
                          setForm({ ...form, dueDate: e.target.value })
                        }
                        className={`${fieldClass} mt-2`}
                      />
                    </label>
                    <label className="block text-sm font-semibold">
                      Project
                      <select
                        disabled={
                          projectQuery.isLoading || Boolean(projectQuery.error)
                        }
                        value={form.projectId ?? "none"}
                        onChange={e =>
                          setForm({
                            ...form,
                            projectId:
                              e.target.value === "none"
                                ? null
                                : Number(e.target.value),
                          })
                        }
                        className={`${fieldClass} mt-2`}
                      >
                        <option value="none">No Project</option>
                        {form.projectId &&
                          !projects.some(p => p.id === form.projectId) && (
                            <option value={form.projectId} disabled>
                              Unavailable project
                            </option>
                          )}
                        {projects.map(p => (
                          <option key={p.id} value={p.id}>
                            {p.title}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                </fieldset>
                {projectQuery.isLoading && (
                  <p role="status">Loading projects…</p>
                )}
                {projectQuery.error && (
                  <div role="alert">
                    <p>
                      Could not load projects. The existing project selection is
                      kept.
                    </p>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={busy}
                      onClick={() => void projectQuery.refetch()}
                    >
                      Retry projects
                    </Button>
                  </div>
                )}
                <div className="flex gap-2">
                  <Button type="submit" disabled={busy || !form.title.trim()}>
                    {update.isPending && (
                      <Loader2
                        className="mr-2 h-4 w-4 animate-spin motion-reduce:animate-none"
                        aria-hidden="true"
                      />
                    )}
                    {update.isPending ? "Saving…" : "Save Changes"}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busy}
                    onClick={() => {
                      setIsEditing(false);
                      setError(null);
                    }}
                  >
                    Cancel
                  </Button>
                </div>
              </form>
            </Card>
          ) : (
            <Card className="dev-card space-y-6 rounded-[1.5rem] bg-[#F5F3F0] p-6 shadow-none">
              <div>
                <h1 className="mb-2 text-3xl font-bold text-foreground">
                  {task.title}
                </h1>
                <div className="flex flex-wrap gap-3 text-sm capitalize">
                  <span className="rounded-full bg-muted px-3 py-1 text-foreground">
                    {task.status?.replace("-", " ") ?? "todo"}
                  </span>
                  <span>{task.priority ?? "medium"} Priority</span>
                </div>
              </div>
              {task.description && (
                <div>
                  <h2 className="mb-2 text-lg font-semibold">Description</h2>
                  <p className="whitespace-pre-wrap text-muted-foreground">
                    {task.description}
                  </p>
                </div>
              )}
              <dl className="grid gap-4 sm:grid-cols-2">
                {task.dueDate && (
                  <div>
                    <dt className="text-sm text-muted-foreground">Due Date</dt>
                    <dd>{new Date(task.dueDate).toLocaleDateString()}</dd>
                  </div>
                )}
                <div>
                  <dt className="text-sm text-muted-foreground">Project</dt>
                  <dd>
                    {project ? (
                      <Link
                        href={`/projects/${project.id}`}
                        className="underline underline-offset-4"
                      >
                        {project.title}
                      </Link>
                    ) : projectId ? (
                      "Unavailable project"
                    ) : (
                      "No project"
                    )}
                  </dd>
                </div>
                <div>
                  <dt className="text-sm text-muted-foreground">Created</dt>
                  <dd>{new Date(task.createdAt).toLocaleDateString()}</dd>
                </div>
              </dl>
            </Card>
          )}
          <KnowledgeReferences
            key={id}
            recordType="task"
            recordId={id}
            disabled={busy}
          />
          <Link
            href="/projects"
            className="inline-block text-sm font-medium underline underline-offset-4"
          >
            Go to projects
          </Link>
        </>
      )}
    </div>
  );
}
