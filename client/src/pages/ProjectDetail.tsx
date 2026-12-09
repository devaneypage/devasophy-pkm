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

type Status = "active" | "completed" | "archived" | "on-hold";
const fieldClass =
  "w-full rounded-full border-2 border-black/85 bg-white px-4 py-2 text-foreground shadow-none";
const empty = {
  title: "",
  description: "",
  status: "active" as Status,
  startDate: "",
  endDate: "",
};
export default function ProjectDetail() {
  const [, params] = useRoute("/projects/:id");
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
  const query = trpc.projects.get.useQuery({ id }, { enabled: validId });
  const project = query.data;
  const update = trpc.projects.update.useMutation();
  const remove = trpc.projects.delete.useMutation();
  const busy = update.isPending || remove.isPending;
  const edit = () => {
    if (!project || busy || isEditing) return;
    setForm({
      title: project.title,
      description: project.description ?? "",
      status: project.status ?? "active",
      startDate: project.startDate
        ? new Date(project.startDate).toISOString().slice(0, 10)
        : "",
      endDate: project.endDate
        ? new Date(project.endDate).toISOString().slice(0, 10)
        : "",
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
        startDate: form.startDate ? new Date(form.startDate) : null,
        endDate: form.endDate ? new Date(form.endDate) : null,
      });
      setIsEditing(false);
      toast.success("Project updated");
      void query.refetch();
    } catch (cause) {
      const message =
        cause instanceof Error
          ? cause.message
          : "Could not update project. Try again.";
      setError(message);
      toast.error(message);
    } finally {
      lock.current = false;
    }
  };
  const deleteProject = async () => {
    if (
      busy ||
      lock.current ||
      !project ||
      !confirm(
        `Delete “${project.title}”? This cannot be undone. Linked tasks will be kept without this project.`
      )
    )
      return;
    lock.current = true;
    setError(null);
    try {
      await remove.mutateAsync({ id });
      toast.success("Project deleted");
      navigate("/projects");
    } catch (cause) {
      const message =
        cause instanceof Error
          ? cause.message
          : "Could not delete project. Try again.";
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
          href="/projects"
          className="inline-flex items-center gap-2 rounded-full px-3 py-2 text-sm font-medium hover:bg-muted"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to projects
        </Link>
        {project && (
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
              onClick={() => void deleteProject()}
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
        <p>Project not found.</p>
      ) : query.isLoading ? (
        <p role="status" className="flex items-center gap-2">
          <Loader2
            aria-hidden="true"
            className="h-4 w-4 animate-spin motion-reduce:animate-none"
          />
          Loading project…
        </p>
      ) : query.error && !project ? (
        <div role="alert">
          <p>Could not load project: {query.error.message}</p>
          <Button variant="outline" onClick={() => void query.refetch()}>
            Retry project
          </Button>
        </div>
      ) : !project ? (
        <p>Project not found.</p>
      ) : (
        <>
          {query.error && (
            <div role="alert">
              <p>Could not refresh project. Your unsaved changes are kept.</p>
              <Button variant="outline" onClick={() => void query.refetch()}>
                Retry project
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
                    Edit project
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
                        <option value="active">Active</option>
                        <option value="on-hold">On Hold</option>
                        <option value="completed">Completed</option>
                        <option value="archived">Archived</option>
                      </select>
                    </label>
                    <label className="block text-sm font-semibold">
                      Start Date
                      <Input
                        type="date"
                        value={form.startDate}
                        onChange={e =>
                          setForm({ ...form, startDate: e.target.value })
                        }
                        className={`${fieldClass} mt-2`}
                      />
                    </label>
                  </div>
                  <label className="block text-sm font-semibold">
                    End Date
                    <Input
                      type="date"
                      value={form.endDate}
                      onChange={e =>
                        setForm({ ...form, endDate: e.target.value })
                      }
                      className={`${fieldClass} mt-2`}
                    />
                  </label>
                </fieldset>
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
                  {project.title}
                </h1>
                <span className="rounded-full bg-muted px-3 py-1 text-sm font-medium capitalize text-foreground">
                  {project.status ?? "active"}
                </span>
              </div>
              {project.description && (
                <div>
                  <h2 className="mb-2 text-lg font-semibold">Description</h2>
                  <p className="whitespace-pre-wrap text-muted-foreground">
                    {project.description}
                  </p>
                </div>
              )}
              <dl className="grid gap-4 sm:grid-cols-2">
                {project.startDate && (
                  <div>
                    <dt className="text-sm text-muted-foreground">
                      Start Date
                    </dt>
                    <dd>{new Date(project.startDate).toLocaleDateString()}</dd>
                  </div>
                )}
                {project.endDate && (
                  <div>
                    <dt className="text-sm text-muted-foreground">End Date</dt>
                    <dd>{new Date(project.endDate).toLocaleDateString()}</dd>
                  </div>
                )}
                <div>
                  <dt className="text-sm text-muted-foreground">Created</dt>
                  <dd>{new Date(project.createdAt).toLocaleDateString()}</dd>
                </div>
              </dl>
            </Card>
          )}
          <KnowledgeReferences
            key={id}
            recordType="project"
            recordId={id}
            disabled={busy}
          />
          <Link
            href="/tasks"
            className="inline-block text-sm font-medium underline underline-offset-4"
          >
            Go to tasks
          </Link>
        </>
      )}
    </div>
  );
}
