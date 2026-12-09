import { useRef, useState } from "react";
import { Link } from "wouter";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Calendar, Trash2, Loader2 } from "lucide-react";

const empty = {
  title: "",
  description: "",
  startDate: "",
  endDate: "",
  tags: "",
};
const inputClass =
  "mt-2 rounded-full border-2 border-black/85 bg-white shadow-none";
const primaryClass =
  "h-11 rounded-full border-2 border-black bg-[#7c3aed] px-5 text-white shadow-none hover:bg-[#6d28d9]";
export default function Projects() {
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(empty);
  const [error, setError] = useState<string | null>(null);
  const lock = useRef(false);
  const query = trpc.projects.list.useQuery({});
  const projects = query.data ?? [];
  const create = trpc.projects.create.useMutation();
  const remove = trpc.projects.delete.useMutation();
  const busy = create.isPending || remove.isPending;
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
        startDate: form.startDate ? new Date(form.startDate) : null,
        endDate: form.endDate ? new Date(form.endDate) : null,
        tags: form.tags || undefined,
      });
      setForm(empty);
      setShowForm(false);
      toast.success("Project created. Open it to add knowledge references.");
      void query.refetch();
    } catch (cause) {
      reportError(cause);
    } finally {
      lock.current = false;
    }
  };
  const deleteProject = async (id: number, title: string) => {
    if (
      busy ||
      lock.current ||
      !confirm(
        `Delete “${title}”? This cannot be undone. Linked tasks will be kept without this project.`
      )
    )
      return;
    lock.current = true;
    setError(null);
    try {
      await remove.mutateAsync({ id });
      toast.success("Project deleted");
      void query.refetch();
    } catch (cause) {
      reportError(cause);
    } finally {
      lock.current = false;
    }
  };
  const statusColors: Record<string, string> = {
    active: "bg-green-100 text-green-800",
    completed: "bg-blue-100 text-blue-800",
    archived: "bg-gray-100 text-gray-800",
    "on-hold": "bg-yellow-100 text-yellow-800",
  };
  return (
    <div className="space-y-6 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-bold text-foreground">Projects</h1>
        <div className="flex items-center gap-3">
          <Link
            href="/tasks"
            className="text-sm font-medium underline underline-offset-4"
          >
            Tasks
          </Link>
          <Button
            disabled={busy}
            onClick={() => {
              setShowForm(!showForm);
              setError(null);
            }}
            className={primaryClass}
          >
            {showForm ? "Cancel" : "+ New Project"}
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
                Create project
              </legend>
              <label className="block text-sm font-semibold text-foreground">
                Title *
                <Input
                  value={form.title}
                  onChange={e => setForm({ ...form, title: e.target.value })}
                  placeholder="Project title"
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
                  placeholder="Project description and goals"
                  rows={3}
                  className="mt-2 rounded-[1.2rem] border-2 border-black/85 bg-white shadow-none"
                />
              </label>
              <div className="grid gap-4 md:grid-cols-2">
                <label className="block text-sm font-semibold text-foreground">
                  Start Date
                  <Input
                    type="date"
                    value={form.startDate}
                    onChange={e =>
                      setForm({ ...form, startDate: e.target.value })
                    }
                    className={inputClass}
                  />
                </label>
                <label className="block text-sm font-semibold text-foreground">
                  End Date
                  <Input
                    type="date"
                    value={form.endDate}
                    onChange={e =>
                      setForm({ ...form, endDate: e.target.value })
                    }
                    className={inputClass}
                  />
                </label>
              </div>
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
            <p className="text-sm text-muted-foreground">
              After creating a project, open its title to edit details and
              connect knowledge records.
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
                {create.isPending ? "Creating…" : "Create Project"}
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
        aria-label="Project list"
        aria-busy={query.isLoading || remove.isPending}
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
              Loading projects…
            </p>
          </Card>
        ) : query.error ? (
          <Card className="dev-card rounded-[1.5rem] p-6 shadow-none">
            <div role="alert">
              <p>Could not load projects: {query.error.message}</p>
              <Button variant="outline" onClick={() => void query.refetch()}>
                Retry projects
              </Button>
            </div>
          </Card>
        ) : projects.length === 0 ? (
          <Card className="dev-card rounded-[1.5rem] p-12 text-center shadow-none">
            <p className="text-muted-foreground">
              No projects yet. Create one to get started.
            </p>
          </Card>
        ) : (
          projects.map(project => (
            <Card
              key={project.id}
              className="dev-card rounded-[1.5rem] bg-[#F5F3F0] p-4 shadow-none"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <h2 className="text-lg font-bold text-foreground">
                    <Link
                      href={`/projects/${project.id}`}
                      className="break-words underline-offset-4 hover:underline"
                    >
                      {project.title}
                    </Link>
                  </h2>
                  {project.description && (
                    <p className="mt-1 text-sm text-muted-foreground">
                      {project.description}
                    </p>
                  )}
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Badge className={statusColors[project.status ?? "active"]}>
                      {project.status ?? "active"}
                    </Badge>
                    {project.tags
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
                  {(project.startDate || project.endDate) && (
                    <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      <Calendar className="h-4 w-4" aria-hidden="true" />
                      {project.startDate &&
                        new Date(project.startDate).toLocaleDateString()}
                      {project.endDate &&
                        ` → ${new Date(project.endDate).toLocaleDateString()}`}
                    </div>
                  )}
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  aria-label={`Delete ${project.title}`}
                  className="h-8 w-8 shrink-0 p-0 hover:bg-red-100"
                  onClick={() => void deleteProject(project.id, project.title)}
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
