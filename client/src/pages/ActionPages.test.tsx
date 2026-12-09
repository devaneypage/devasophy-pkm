import React from "react";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({
  project: null as any,
  task: null as any,
  projects: [] as any[],
  tasks: [] as any[],
  createProject: vi.fn(),
  createTask: vi.fn(),
  updateProject: vi.fn(),
  updateTask: vi.fn(),
  deleteProject: vi.fn(),
  deleteTask: vi.fn(),
  refetch: vi.fn(),
  navigate: vi.fn(),
  fail: false,
  pending: false,
  error: null as Error | null,
  loading: false,
}));
vi.stubGlobal("React", React);
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("wouter", () => ({
  useRoute: () => [true, { id: "10" }],
  useLocation: () => ["/tasks/10", m.navigate],
  Link: ({ href, children, ...props }: any) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));
vi.mock("@/components/KnowledgeReferences", () => ({
  default: ({ recordType, recordId }: any) => (
    <div data-testid="knowledge-references">
      {recordType}:{recordId}
    </div>
  ),
}));
vi.mock("@/lib/trpc", () => {
  const mutation = (fn: any) => ({
    useMutation: (options: any) => ({
      isPending: m.pending,
      mutate: (input: any) => {
        fn(input);
        if (m.fail) options?.onError?.(new Error("Save failed"));
        else options?.onSuccess?.();
      },
      mutateAsync: async (input: any) => {
        fn(input);
        if (m.fail) throw new Error("Save failed");
        options?.onSuccess?.();
        return {};
      },
    }),
  });
  return {
    trpc: {
      projects: {
        list: {
          useQuery: () => ({
            data: m.projects,
            isLoading: m.loading,
            error: m.error,
            refetch: m.refetch,
          }),
        },
        get: {
          useQuery: () => ({
            data: m.project,
            isLoading: m.loading,
            error: m.error,
            refetch: m.refetch,
          }),
        },
        create: mutation(m.createProject),
        update: mutation(m.updateProject),
        delete: mutation(m.deleteProject),
      },
      tasks: {
        list: {
          useQuery: () => ({
            data: m.tasks,
            isLoading: m.loading,
            error: m.error,
            refetch: m.refetch,
          }),
        },
        get: {
          useQuery: () => ({
            data: m.task,
            isLoading: m.loading,
            error: m.error,
            refetch: m.refetch,
          }),
        },
        create: mutation(m.createTask),
        update: mutation(m.updateTask),
        delete: mutation(m.deleteTask),
      },
    },
  };
});
import ProjectDetail from "./ProjectDetail";
import TaskDetail from "./TaskDetail";
import Projects from "./Projects";
import Tasks from "./Tasks";
afterEach(cleanup);
beforeEach(() => {
  vi.clearAllMocks();
  m.fail = false;
  m.pending = false;
  m.error = null;
  m.loading = false;
  m.project = {
    id: 10,
    userId: 7,
    title: "Research project",
    description: "Context",
    status: "on-hold",
    startDate: new Date("2026-01-02"),
    endDate: new Date("2026-01-30"),
    createdAt: new Date("2026-01-01"),
  };
  m.task = {
    id: 10,
    userId: 7,
    title: "Read essay",
    description: "Notes",
    status: "completed",
    priority: "high",
    dueDate: new Date("2026-01-05"),
    completedDate: new Date("2026-01-05"),
    projectId: 10,
    linkedProjectId: 10,
    createdAt: new Date("2026-01-01"),
  };
  m.projects = [m.project, { id: 12, userId: 7, title: "Second project" }];
  m.tasks = [m.task];
  vi.stubGlobal(
    "confirm",
    vi.fn(() => true)
  );
});
describe("Action detail forms", () => {
  it("sends Project Date objects and explicit null clearing without rewriting refs", async () => {
    render(<ProjectDetail />);
    expect(screen.getByTestId("knowledge-references").textContent).toBe(
      "project:10"
    );
    expect(
      screen
        .getByRole("link", { name: /Back to projects/i })
        .getAttribute("href")
    ).toBe("/projects");
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    fireEvent.change(screen.getByLabelText("Start Date"), {
      target: { value: "2026-02-10" },
    });
    fireEvent.change(screen.getByLabelText("End Date"), {
      target: { value: "" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
    await waitFor(() =>
      expect(m.updateProject).toHaveBeenCalledWith({
        id: 10,
        title: "Research project",
        description: "Context",
        status: "on-hold",
        startDate: new Date("2026-02-10"),
        endDate: null,
      })
    );
  });
  it("preserves dirty Project fields through async query reload and keeps failed form editable", async () => {
    const view = render(<ProjectDetail />);
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    fireEvent.change(screen.getByLabelText("Title"), {
      target: { value: "Unsaved local title" },
    });
    m.project = { ...m.project, title: "Server reload title" };
    view.rerender(<ProjectDetail />);
    expect((screen.getByLabelText("Title") as HTMLInputElement).value).toBe(
      "Unsaved local title"
    );
    m.fail = true;
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
    expect(await screen.findByText("Save failed")).toBeTruthy();
    expect((screen.getByLabelText("Title") as HTMLInputElement).value).toBe(
      "Unsaved local title"
    );
  });
  it("sends Task date/null payloads, resets completion date, and clears project explicitly", async () => {
    render(<TaskDetail />);
    expect(screen.getByTestId("knowledge-references").textContent).toBe(
      "task:10"
    );
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    fireEvent.change(screen.getByLabelText("Due Date"), {
      target: { value: "" },
    });
    fireEvent.change(screen.getByLabelText("Project"), {
      target: { value: "none" },
    });
    fireEvent.change(screen.getByLabelText("Status"), {
      target: { value: "todo" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
    await waitFor(() =>
      expect(m.updateTask).toHaveBeenCalledWith({
        id: 10,
        title: "Read essay",
        description: "Notes",
        status: "todo",
        priority: "high",
        dueDate: null,
        completedDate: null,
        projectId: null,
      })
    );
  });
  it("reads a legacy project anchor, allows reassignment, and does not submit legacy field", async () => {
    m.task = {
      ...m.task,
      projectId: null,
      linkedProjectId: 12,
      status: "todo",
    };
    render(<TaskDetail />);
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect((screen.getByLabelText("Project") as HTMLSelectElement).value).toBe(
      "12"
    );
    fireEvent.change(screen.getByLabelText("Project"), {
      target: { value: "10" },
    });
    fireEvent.change(screen.getByLabelText("Due Date"), {
      target: { value: "2026-03-01" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
    await waitFor(() =>
      expect(m.updateTask).toHaveBeenCalledWith(
        expect.objectContaining({
          projectId: 10,
          dueDate: new Date("2026-03-01"),
          completedDate: null,
        })
      )
    );
    expect(m.updateTask.mock.calls[0][0]).not.toHaveProperty("linkedProjectId");
  });
  it("does not show foreign Project options and preserves dirty Task fields during reload", () => {
    m.projects.push({ id: 99, userId: 99, title: "FOREIGN" });
    const view = render(<TaskDetail />);
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect(screen.queryByRole("option", { name: "FOREIGN" })).toBeNull();
    fireEvent.change(screen.getByLabelText("Title"), {
      target: { value: "Dirty task" },
    });
    m.task = { ...m.task, title: "Reloaded" };
    view.rerender(<TaskDetail />);
    expect((screen.getByLabelText("Title") as HTMLInputElement).value).toBe(
      "Dirty task"
    );
  });
  it("provides loading/error retry states and deterministic return links", () => {
    m.project = null;
    m.error = new Error("Read failed");
    render(<ProjectDetail />);
    fireEvent.click(screen.getByRole("button", { name: "Retry project" }));
    expect(m.refetch).toHaveBeenCalled();
    expect(
      screen
        .getByRole("link", { name: /Back to projects/i })
        .getAttribute("href")
    ).toBe("/projects");
  });
});
describe("Action lists", () => {
  it("links list titles to saved detail editors", () => {
    const view = render(<Projects />);
    expect(
      screen
        .getByRole("link", { name: "Research project" })
        .getAttribute("href")
    ).toBe("/projects/10");
    view.unmount();
    render(<Tasks />);
    expect(
      screen.getByRole("link", { name: "Read essay" }).getAttribute("href")
    ).toBe("/tasks/10");
  });
  it("creates projects with Date|null payloads", async () => {
    render(<Projects />);
    fireEvent.click(screen.getByRole("button", { name: /New Project/ }));
    fireEvent.change(screen.getByLabelText("Title *"), {
      target: { value: "New project" },
    });
    fireEvent.change(screen.getByLabelText("Start Date"), {
      target: { value: "2026-04-01" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create Project" }));
    await waitFor(() =>
      expect(
        screen.queryByRole("button", { name: "Create Project" })
      ).toBeNull()
    );
    expect(m.createProject).toHaveBeenCalledWith(
      expect.objectContaining({
        startDate: new Date("2026-04-01"),
        endDate: null,
      })
    );
  });
  it("creates tasks with an owned Project selector and null empty due date", async () => {
    render(<Tasks />);
    fireEvent.click(screen.getByRole("button", { name: /New Task/ }));
    fireEvent.change(screen.getByLabelText("Title *"), {
      target: { value: "New task" },
    });
    fireEvent.change(screen.getByLabelText("Project"), {
      target: { value: "12" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create Task" }));
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Create Task" })).toBeNull()
    );
    expect(m.createTask).toHaveBeenCalledWith(
      expect.objectContaining({ projectId: 12, dueDate: null })
    );
  });
  it("reopening a completed task sends completedDate:null", async () => {
    render(<Tasks />);
    fireEvent.click(screen.getByRole("button", { name: "Reopen Read essay" }));
    await waitFor(() => expect(m.refetch).toHaveBeenCalled());
    expect(m.updateTask).toHaveBeenCalledWith({
      id: 10,
      status: "todo",
      completedDate: null,
    });
  });
  it("confirms deletion and blocks busy list actions", () => {
    vi.stubGlobal(
      "confirm",
      vi.fn(() => false)
    );
    const view = render(<Projects />);
    fireEvent.click(
      screen.getByRole("button", { name: "Delete Research project" })
    );
    expect(m.deleteProject).not.toHaveBeenCalled();
    m.pending = true;
    view.rerender(<Projects />);
    expect(
      (
        screen.getByRole("button", {
          name: "Delete Research project",
        }) as HTMLButtonElement
      ).disabled
    ).toBe(true);
  });
});
