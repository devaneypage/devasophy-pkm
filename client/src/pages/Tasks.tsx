import { useRef, useState } from "react";
import { Link } from "wouter";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Calendar, Trash2, CheckCircle2, Circle, Loader2 } from "lucide-react";
import type { Task } from "../../../drizzle/schema";

type Priority = "low" | "medium" | "high" | "urgent";
const empty = {
  title: "",
  description: "",
  priority: "medium" as Priority,
  dueDate: "",
  tags: "",
  projectId: null as number | null,
};
const inputClass =
  "mt-2 rounded-full border-2 border-black/85 bg-white shadow-none";
const primaryClass =
  "h-11 rounded-full border-2 border-black bg-[#059669] px-5 text-white shadow-none hover:bg-[#047857]";
export default function Tasks() {
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(empty);
  const [error, setError] = useState<string | null>(null);
  const lock = useRef(false);
  const query = trpc.tasks.list.useQuery({});
  const tasks = query.data ?? [];
  const projectQuery = trpc.projects.list.useQuery({}); // Protected endpoint returns only the user's Projects.
  const projects = projectQuery.data ?? [];
  const create = trpc.tasks.create.useMutation();
  const update = trpc.tasks.update.useMutation();
  const remove = trpc.tasks.delete.useMutation();
  const busy = create.isPending || update.isPending || remove.isPending;
  const reportError = (cause: unknown) => {
    const message =
      cause instanceof Error
        ? cause.message
        : "Could not save changes. Try again.";
    setError(message);
    toast.error(message);
  };
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy || lock.current) return;
    lock.current = true;
    setError(null);
    try {
      await create.mutateAsync({
        title: form.title.trim(),
        description: form.description || undefined,
        priority: form.priority,
        dueDate: form.dueDate ? new Date(form.dueDate) : null,
        projectId: form.projectId,
        tags: form.tags || undefined,
      });
      setForm(empty);
      setShowForm(false);
      toast.success("Task created. Open it to add knowledge references.");
      void query.refetch();
    } catch (cause) {
      reportError(cause);
    } finally {
      lock.current = false;
    }
  };
  const toggleComplete = async (task: Task) => {
    if (busy || lock.current) return;
    lock.current = true;
    setError(null);
    try {
      await update.mutateAsync({
        id: task.id,
        status: task.status === "completed" ? "todo" : "completed",
        completedDate: task.status === "completed" ? null : new Date(),
      });
      toast.success(
        task.status === "completed" ? "Task reopened" : "Task completed"
      );
      void query.refetch();
    } catch (cause) {
      reportError(cause);
    } finally {
      lock.current = false;
    }
  };
  const deleteTask = async (id: number, title: string) => {
    if (
      busy ||
      lock.current ||
      !confirm(`Delete “${title}”? This cannot be undone.`)
    )
      return;
    lock.current = true;
    setError(null);
    try {
      await remove.mutateAsync({ id });
      toast.success("Task deleted");
      void query.refetch();
    } catch (cause) {
      reportError(cause);
    } finally {
      lock.current = false;
    }
  };
  const priorityColors: Record<string, string> = {
    low: "bg-blue-100 text-blue-800",
    medium: "bg-yellow-100 text-yellow-800",
    high: "bg-orange-100 text-orange-800",
    urgent: "bg-red-100 text-red-800",
  };
  const statusColors: Record<string, string> = {
    todo: "bg-gray-100 text-gray-800",
    "in-progress": "bg-blue-100 text-blue-800",
    completed: "bg-green-100 text-green-800",
    blocked: "bg-red-100 text-red-800",
  };
  return (
    <div className="space-y-6 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-bold text-foreground">Tasks</h1>
        <div className="flex items-center gap-3">
          <Link
            href="/projects"
            className="text-sm font-medium underline underline-offset-4"
          >
            Projects
          </Link>
          <Button
            disabled={busy}
            onClick={() => {
              setShowForm(!showForm);
              setError(null);
            }}
            className={primaryClass}
          >
            {showForm ? "Cancel" : "+ New Task"}
          </Button>
        </div>
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {showForm && (
        <Card className="dev-card rounded-[1.5rem] bg-[#F5F3F0] p-6 shadow-none">
          <form
            onSubmit={submit}
            className="space-y-4"
            aria-busy={create.isPending}
          >
            <fieldset disabled={busy} className="space-y-4">
              <legend className="mb-4 text-lg font-semibold">
                Create task
              </legend>
              <label className="block text-sm font-semibold text-foreground">
                Title *
                <Input
                  value={form.title}
                  onChange={e => setForm({ ...form, title: e.target.value })}
                  placeholder="Task title"
                  className={inputClass}
                  required
                  maxLength={255}
                />
              </label>
              <label className="block text-sm font-semibold text-foreground">
                Description
                <Textarea
                  value={form.description}
                  onChange={e =>
                    setForm({ ...form, description: e.target.value })
                  }
                  placeholder="Task details and context"
                  rows={3}
                  className="mt-2 rounded-[1.2rem] border-2 border-black/85 bg-white shadow-none"
                />
              </label>
              <div className="grid gap-4 md:grid-cols-2">
                <label className="block text-sm font-semibold text-foreground">
                  Priority
                  <select
                    value={form.priority}
                    onChange={e =>
                      setForm({ ...form, priority: e.target.value as Priority })
                    }
                    className="mt-2 h-10 w-full rounded-full border-2 border-black/85 bg-white px-4 text-foreground shadow-none"
                  >
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                    <option value="urgent">Urgent</option>
                  </select>
                </label>
                <label className="block text-sm font-semibold text-foreground">
                  Due Date
                  <Input
                    type="date"
                    value={form.dueDate}
                    onChange={e =>
                      setForm({ ...form, dueDate: e.target.value })
                    }
                    className={inputClass}
                  />
                </label>
              </div>
              <label className="block text-sm font-semibold text-foreground">
                Project
                <select
                  value={form.projectId ?? "none"}
                  disabled={
                    projectQuery.isLoading || Boolean(projectQuery.error)
                  }
                  onChange={e =>
                    setForm({
                      ...form,
                      projectId:
                        e.target.value === "none"
                          ? null
                          : Number(e.target.value),
                    })
                  }
                  className="mt-2 h-10 w-full rounded-full border-2 border-black/85 bg-white px-4 text-foreground shadow-none"
                >
                  <option value="none">No Project</option>
                  {projects.map(p => (
                    <option key={p.id} value={p.id}>
                      {p.title}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-sm font-semibold text-foreground">
                Tags
                <Input
                  value={form.tags}
                  onChange={e => setForm({ ...form, tags: e.target.value })}
                  placeholder="Comma-separated tags"
                  className={inputClass}
                />
              </label>
            </fieldset>
            {projectQuery.isLoading && <p role="status">Loading projects…</p>}
            {projectQuery.error && (
              <div role="alert">
                <p>
                  Could not load projects. Retry to choose a project, or create
                  without one.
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
            <p className="text-sm text-muted-foreground">
              After creating a task, open its title to edit details and connect
              knowledge records.
            </p>
            <div className="flex flex-wrap gap-3">
              <Button
                type="submit"
                disabled={busy || !form.title.trim()}
                className={primaryClass}
              >
                {create.isPending && (
                  <Loader2
                    aria-hidden="true"
                    className="mr-2 h-4 w-4 animate-spin motion-reduce:animate-none"
                  />
                )}
                {create.isPending ? "Creating…" : "Create Task"}
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => setShowForm(false)}
                className="h-11 rounded-full border-2 border-black bg-white px-5 text-black shadow-none"
              >
                Cancel
              </Button>
            </div>
          </form>
        </Card>
      )}
      <section
        className="space-y-3"
        aria-label="Task list"
        aria-busy={query.isLoading || update.isPending || remove.isPending}
      >
        {query.isLoading ? (
          <Card className="dev-card rounded-[1.5rem] p-12 shadow-none">
            <p
              role="status"
              className="flex items-center justify-center gap-2 text-muted-foreground"
            >
              <Loader2
                aria-hidden="true"
                className="h-4 w-4 animate-spin motion-reduce:animate-none"
              />
              Loading tasks…
            </p>
          </Card>
        ) : query.error ? (
          <Card className="dev-card rounded-[1.5rem] p-6 shadow-none">
            <div role="alert">
              <p>Could not load tasks: {query.error.message}</p>
              <Button variant="outline" onClick={() => void query.refetch()}>
                Retry tasks
              </Button>
            </div>
          </Card>
        ) : tasks.length === 0 ? (
          <Card className="dev-card rounded-[1.5rem] p-12 text-center shadow-none">
            <p className="text-muted-foreground">
              No tasks yet. Create one to get started.
            </p>
          </Card>
        ) : (
          tasks.map(task => (
            <Card
              key={task.id}
              className="dev-card rounded-[1.5rem] bg-[#F5F3F0] p-4 shadow-none"
            >
              <div className="flex items-start gap-4">
                <button
                  disabled={busy}
                  aria-label={`${task.status === "completed" ? "Reopen" : "Complete"} ${task.title}`}
                  onClick={() => void toggleComplete(task)}
                  className="mt-1 shrink-0 rounded text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-50"
                >
                  {update.isPending ? (
                    <Loader2
                      aria-hidden="true"
                      className="h-6 w-6 animate-spin motion-reduce:animate-none"
                    />
                  ) : task.status === "completed" ? (
                    <CheckCircle2
                      className="h-6 w-6 text-green-600"
                      aria-hidden="true"
                    />
                  ) : (
                    <Circle className="h-6 w-6" aria-hidden="true" />
                  )}
                </button>
                <div className="min-w-0 flex-1">
                  <h2
                    className={`text-lg font-bold ${task.status === "completed" ? "line-through text-muted-foreground" : "text-foreground"}`}
                  >
                    <Link
                      href={`/tasks/${task.id}`}
                      className="break-words underline-offset-4 hover:underline"
                    >
                      {task.title}
                    </Link>
                  </h2>
                  {task.description && (
                    <p className="mt-1 text-sm text-muted-foreground">
                      {task.description}
                    </p>
                  )}
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Badge className={statusColors[task.status ?? "todo"]}>
                      {task.status ?? "todo"}
                    </Badge>
                    <Badge
                      className={priorityColors[task.priority ?? "medium"]}
                    >
                      {task.priority ?? "medium"}
                    </Badge>
                    {task.tags
                      ?.split(",")
                      .filter(Boolean)
                      .map((tag, index) => (
                        <Badge
                          key={`${tag}-${index}`}
                          variant="outline"
                          className="rounded-full"
                        >
                          {tag.trim()}
                        </Badge>
                      ))}
                  </div>
                  {task.dueDate && (
                    <div className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
                      <Calendar className="h-4 w-4" aria-hidden="true" />
                      {new Date(task.dueDate).toLocaleDateString()}
                    </div>
                  )}
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  aria-label={`Delete ${task.title}`}
                  className="h-8 w-8 shrink-0 p-0 hover:bg-red-100"
                  onClick={() => void deleteTask(task.id, task.title)}
                >
                  {remove.isPending ? (
                    <Loader2
                      aria-hidden="true"
                      className="h-4 w-4 animate-spin motion-reduce:animate-none"
                    />
                  ) : (
                    <Trash2
                      className="h-4 w-4 text-red-600"
                      aria-hidden="true"
                    />
                  )}
                </Button>
              </div>
            </Card>
          ))
        )}
      </section>
    </div>
  );
}
