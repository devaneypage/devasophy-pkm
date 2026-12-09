import { useEffect, useId, useRef, useState } from "react";
import { Link } from "wouter";
import { toast } from "sonner";
import { Loader2, Link2, X } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import {
  ACTION_REFERENCE_LIMIT,
  actionReferenceKey,
  type ActionReferenceType,
  type ActionRecordType,
  type HydratedActionReference,
} from "@shared/actionReferences";

export default function KnowledgeReferences({
  recordType,
  recordId,
  disabled = false,
}: {
  recordType: ActionRecordType;
  recordId: number;
  disabled?: boolean;
}) {
  const uid = useId();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<HydratedActionReference[]>([]);
  const [query, setQuery] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [type, setType] = useState<ActionReferenceType | "all">("all");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [acknowledgedWarnings, setAcknowledgedWarnings] = useState<
    string | null
  >(null);
  const saving = useRef(false);
  const identity = `${recordType}:${recordId}`;
  const currentIdentity = useRef(identity);
  currentIdentity.current = identity;
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    setEditing(false);
    setSaveError(null);
    setDraft([]);
    setQuery("");
    setSearchQuery("");
  }, [identity]);
  useEffect(() => {
    const timer = setTimeout(() => setSearchQuery(query.trim()), 200);
    return () => clearTimeout(timer);
  }, [query]);
  const saved = trpc.actionReferences.forRecord.useQuery({
    recordType,
    recordId,
  });
  const search = trpc.actionReferences.search.useQuery(
    { query: searchQuery, ...(type !== "all" ? { type } : {}) },
    { enabled: editing && Boolean(searchQuery) }
  );
  const mutation = trpc.actionReferences.set.useMutation();
  const busy = mutation.isPending || disabled;
  const warningSignature = JSON.stringify(saved.data?.warnings ?? []);
  const requiresAcknowledgement =
    Boolean(saved.data?.warnings.length) &&
    acknowledgedWarnings !== warningSignature;
  const references = editing ? draft : (saved.data?.references ?? []);
  const beginEdit = () => {
    setDraft([...(saved.data?.references ?? [])]);
    setSaveError(null);
    setAcknowledgedWarnings(null);
    setEditing(true);
  };
  const save = async () => {
    if (busy || saving.current || requiresAcknowledgement) return;
    saving.current = true;
    setSaveError(null);
    const requestIdentity = identity;
    try {
      await mutation.mutateAsync({
        recordType,
        recordId,
        references: draft.map(({ type, id }) => ({ type, id })),
      });
      if (!mounted.current || currentIdentity.current !== requestIdentity)
        return;
      setEditing(false);
      toast.success("Knowledge references saved");
      void saved.refetch();
    } catch (error) {
      if (!mounted.current || currentIdentity.current !== requestIdentity)
        return;
      const message =
        error instanceof Error
          ? error.message
          : "Could not save references. Try again.";
      setSaveError(message);
      toast.error(message);
    } finally {
      saving.current = false;
    }
  };
  return (
    <Card
      className="dev-card rounded-[1.5rem] bg-[#F5F3F0] p-6 shadow-none"
      aria-busy={mutation.isPending}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-lg font-semibold text-foreground">
          <Link2 className="h-5 w-5" aria-hidden="true" />
          Knowledge references
        </h2>
        {!editing && (
          <Button
            variant="outline"
            disabled={busy || saved.isLoading || Boolean(saved.error)}
            onClick={beginEdit}
          >
            Edit references
          </Button>
        )}
      </div>
      <p className="mt-2 text-sm text-muted-foreground">
        Connect this {recordType} to Notebook passages, Lexicon terms, and
        Documents. References save separately from other changes.
      </p>
      {saved.isLoading ? (
        <p role="status" className="mt-4 flex items-center gap-2">
          <Loader2
            aria-hidden="true"
            className="h-4 w-4 animate-spin motion-reduce:animate-none"
          />
          Loading references…
        </p>
      ) : saved.error ? (
        <div role="alert" className="mt-4">
          <p>Could not load references: {saved.error.message}</p>
          <Button variant="outline" onClick={() => void saved.refetch()}>
            Retry references
          </Button>
        </div>
      ) : (
        <>
          {saved.data?.warnings.map((warning, index) => (
            <p key={index} className="mt-3 text-sm text-muted-foreground">
              {warning}
            </p>
          ))}
          {references.length === 0 ? (
            <p className="mt-4 text-sm text-muted-foreground">
              {editing
                ? "No references selected."
                : "No knowledge references yet."}
            </p>
          ) : (
            <ul className="mt-4 space-y-2">
              {references.map(ref => (
                <li
                  key={actionReferenceKey(ref)}
                  className="flex items-center justify-between gap-3 rounded-lg border border-border bg-background p-3 text-foreground"
                >
                  <div className="min-w-0">
                    {ref.available && ref.href ? (
                      <Link
                        href={ref.href}
                        className="break-words font-medium underline underline-offset-4"
                      >
                        {ref.title}
                      </Link>
                    ) : (
                      <span>
                        Unavailable {ref.type} reference #{ref.id}
                      </span>
                    )}
                    <span className="ml-2 text-xs capitalize text-muted-foreground">
                      {ref.type}
                    </span>
                  </div>
                  {editing && (
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Remove ${ref.title ?? `${ref.type} reference ${ref.id}`}`}
                      disabled={busy}
                      onClick={() =>
                        setDraft(
                          draft.filter(
                            item =>
                              actionReferenceKey(item) !==
                              actionReferenceKey(ref)
                          )
                        )
                      }
                    >
                      <X className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {editing && (
            <div className="mt-5 space-y-4">
              <fieldset disabled={busy} className="space-y-3">
                <legend className="text-sm font-semibold">
                  Find a knowledge record
                </legend>
                <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
                  <div>
                    <label
                      htmlFor={`${uid}-search`}
                      className="mb-1 block text-sm"
                    >
                      Search knowledge records
                    </label>
                    <Input
                      id={`${uid}-search`}
                      value={query}
                      maxLength={200}
                      onChange={event => setQuery(event.target.value)}
                      className="rounded-full border-2 border-black/85 bg-white shadow-none"
                      placeholder="Search a passage, term, or document title"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor={`${uid}-type`}
                      className="mb-1 block text-sm"
                    >
                      Record type
                    </label>
                    <select
                      id={`${uid}-type`}
                      value={type}
                      onChange={event =>
                        setType(event.target.value as typeof type)
                      }
                      className="h-10 rounded-full border-2 border-black/85 bg-white px-4 text-foreground"
                    >
                      <option value="all">All types</option>
                      <option value="notebook">Notebook</option>
                      <option value="lexicon">Lexicon</option>
                      <option value="document">Document</option>
                    </select>
                  </div>
                </div>
                {query.trim() &&
                  (query.trim() !== searchQuery || search.isFetching) && (
                    <p
                      role="status"
                      className="flex items-center gap-2 text-sm"
                    >
                      <Loader2
                        aria-hidden="true"
                        className="h-4 w-4 animate-spin motion-reduce:animate-none"
                      />
                      Searching…
                    </p>
                  )}
                {searchQuery &&
                  query.trim() === searchQuery &&
                  !search.isFetching &&
                  (search.error ? (
                    <div role="alert">
                      <p>Could not search records: {search.error.message}</p>
                      <Button
                        variant="outline"
                        onClick={() => void search.refetch()}
                      >
                        Retry search
                      </Button>
                    </div>
                  ) : (
                    <>
                      {!search.data?.length ? (
                        <p className="text-sm text-muted-foreground">
                          No matching knowledge records. Try a different search.
                        </p>
                      ) : (
                        <ul
                          className="space-y-2"
                          aria-label="Knowledge search results"
                        >
                          {search.data.map(ref => {
                            const selected = draft.some(
                              item =>
                                actionReferenceKey(item) ===
                                actionReferenceKey(ref)
                            );
                            return (
                              <li
                                key={actionReferenceKey(ref)}
                                className="flex items-center justify-between gap-3"
                              >
                                <span className="break-words text-sm">
                                  {ref.title}{" "}
                                  <span className="capitalize text-muted-foreground">
                                    ({ref.type})
                                  </span>
                                </span>
                                <Button
                                  variant="outline"
                                  size="sm"
                                  disabled={
                                    selected ||
                                    draft.length >= ACTION_REFERENCE_LIMIT
                                  }
                                  aria-label={`Add ${ref.title}`}
                                  onClick={() => setDraft([...draft, ref])}
                                >
                                  {selected ? "Selected" : "Add"}
                                </Button>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                      <p className="text-xs text-muted-foreground">
                        Up to 30 results. Refine your search for more specific
                        matches.
                      </p>
                    </>
                  ))}
              </fieldset>
              {Boolean(saved.data?.warnings.length) && (
                <label className="flex items-start gap-2 rounded-lg border border-border bg-background p-3 text-sm text-foreground">
                  <input
                    type="checkbox"
                    disabled={busy}
                    checked={acknowledgedWarnings === warningSignature}
                    onChange={event =>
                      setAcknowledgedWarnings(
                        event.target.checked ? warningSignature : null
                      )
                    }
                    className="mt-1 h-4 w-4"
                  />
                  I understand saving replaces unsupported or unreadable legacy
                  references with this selection.
                </label>
              )}
              {saveError && (
                <p role="alert" className="text-sm text-destructive">
                  {saveError}
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                <Button
                  disabled={
                    busy || requiresAcknowledgement || Boolean(saved.error)
                  }
                  onClick={() => void save()}
                >
                  {mutation.isPending && (
                    <Loader2
                      aria-hidden="true"
                      className="mr-2 h-4 w-4 animate-spin motion-reduce:animate-none"
                    />
                  )}
                  {mutation.isPending
                    ? "Saving references…"
                    : "Save references"}
                </Button>
                <Button
                  variant="outline"
                  disabled={busy}
                  onClick={() => {
                    setEditing(false);
                    setSaveError(null);
                  }}
                >
                  Cancel reference editing
                </Button>
                <Button
                  variant="ghost"
                  disabled={busy || draft.length === 0}
                  onClick={() => setDraft([])}
                >
                  Clear selection
                </Button>
              </div>
            </div>
          )}
        </>
      )}
    </Card>
  );
}
