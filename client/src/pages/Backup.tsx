import React, { useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import { Download, FileJson, Loader2, ShieldCheck, Upload } from "lucide-react";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { MAX_BACKUP_BYTES } from "@shared/backup";

function Busy({ children }: { children: React.ReactNode }) {
  return (
    <span role="status" className="inline-flex items-center gap-2">
      <Loader2
        aria-hidden="true"
        className="h-4 w-4 motion-safe:animate-spin"
      />
      {children}
    </span>
  );
}
function collectionLabel(key: string) {
  return key.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/_/g, " ");
}
function message(error: unknown) {
  return error instanceof Error
    ? error.message
    : "The operation failed. Please try again.";
}

export default function Backup() {
  const utils = trpc.useUtils();
  const exportQuery = trpc.backup.export.useQuery(undefined, {
    enabled: false,
    retry: false,
  });
  const previewMutation = trpc.backup.preview.useMutation();
  const restoreMutation = trpc.backup.restore.useMutation();
  const [exporting, setExporting] = useState(false);
  const [phase, setPhase] = useState<
    "idle" | "reading" | "previewing" | "restoring"
  >("idle");
  const [fileName, setFileName] = useState("");
  const [json, setJson] = useState("");
  const [preview, setPreview] = useState<Awaited<
    ReturnType<typeof previewMutation.mutateAsync>
  > | null>(null);
  const [acknowledged, setAcknowledged] = useState(false);
  const [error, setError] = useState("");
  const [exportError, setExportError] = useState("");
  const [restored, setRestored] = useState<number | null>(null);
  const [restoreWarnings, setRestoreWarnings] = useState<string[]>([]);
  const input = useRef<HTMLInputElement>(null);
  const generation = useRef(0);
  const mounted = useRef(true);
  const restoreLock = useRef(false);
  const exportLock = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      generation.current++;
    };
  }, []);

  async function download() {
    if (exportLock.current) return;
    exportLock.current = true;
    setExporting(true);
    setExportError("");
    try {
      const result = await exportQuery.refetch();
      if (result.error) throw result.error;
      if (!result.data)
        throw new Error("No backup was returned. Please try again.");
      const content = JSON.stringify(result.data);
      const blob = new Blob([content], { type: "application/json" });
      if (blob.size > MAX_BACKUP_BYTES)
        throw new Error(
          "The formatted backup exceeds the supported size limit."
        );
      if (!mounted.current) return;
      const url = URL.createObjectURL(blob);
      try {
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = `devanomy-backup-v1-${new Date().toISOString().slice(0, 10)}.json`;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
      } finally {
        URL.revokeObjectURL(url);
      }
      toast.success(
        "Full backup download started. Keep this private file in a safe place."
      );
    } catch (cause) {
      if (mounted.current) {
        setExportError(message(cause));
        toast.error(message(cause));
      }
    } finally {
      exportLock.current = false;
      if (mounted.current) setExporting(false);
    }
  }

  async function choose(file?: File) {
    if (restoreLock.current) return;
    const request = ++generation.current;
    setPreview(null);
    setAcknowledged(false);
    setError("");
    setJson("");
    setRestored(null);
    setRestoreWarnings([]);
    setFileName(file?.name ?? "");
    if (!file) {
      setPhase("idle");
      return;
    }
    if (file.size > MAX_BACKUP_BYTES) {
      setPhase("idle");
      setError(
        `Backup file exceeds the ${Math.floor(MAX_BACKUP_BYTES / 1024 / 1024)} MB limit.`
      );
      return;
    }
    setPhase("reading");
    try {
      const text = await file.text();
      if (!mounted.current || generation.current !== request) return;
      if (new Blob([text]).size > MAX_BACKUP_BYTES)
        throw new Error("Backup file exceeds the supported size limit.");
      try {
        JSON.parse(text);
      } catch {
        throw new Error(
          "This file is not valid JSON. Choose a full Devanomy backup."
        );
      }
      setJson(text);
    } catch (cause) {
      if (mounted.current && generation.current === request) {
        setError(message(cause));
        toast.error(message(cause));
      }
    } finally {
      if (mounted.current && generation.current === request) setPhase("idle");
    }
  }

  async function validate() {
    if (!json || phase !== "idle" || restoreLock.current) return;
    const request = ++generation.current;
    setPhase("previewing");
    setPreview(null);
    setAcknowledged(false);
    setError("");
    try {
      const result = await previewMutation.mutateAsync({ json });
      if (mounted.current && generation.current === request) setPreview(result);
    } catch (cause) {
      if (mounted.current && generation.current === request) {
        setError(message(cause));
        toast.error(message(cause));
      }
    } finally {
      if (mounted.current && generation.current === request) setPhase("idle");
    }
  }

  async function restore() {
    if (!preview || !acknowledged || phase !== "idle" || restoreLock.current)
      return;
    restoreLock.current = true;
    const request = generation.current;
    setPhase("restoring");
    setError("");
    try {
      const result = await restoreMutation.mutateAsync({
        json,
        checksum: preview.checksum,
        confirmed: true,
      });
      await utils.invalidate().catch(() => undefined);
      if (!mounted.current || generation.current !== request) return;
      setRestored(result.restoredRecords);
      setRestoreWarnings(result.warnings);
      setJson("");
      setFileName("");
      setPreview(null);
      setAcknowledged(false);
      if (input.current) input.current.value = "";
      toast.success(
        `${result.restoredRecords} records restored as new copies. Existing data was preserved.`
      );
    } catch (cause) {
      if (mounted.current && generation.current === request) {
        setError(message(cause));
        toast.error(message(cause));
      }
    } finally {
      restoreLock.current = false;
      if (mounted.current) setPhase("idle");
    }
  }

  return (
    <div className="space-y-6">
      <section className="dev-soft-card p-6 sm:p-8">
        <p className="mb-3 text-xs font-semibold uppercase tracking-[0.24em] text-muted-foreground">
          Archive and recovery
        </p>
        <h1 className="mb-4">Backup &amp; restore</h1>
        <p className="max-w-3xl leading-7 text-muted-foreground">
          Keep a private, versioned copy of your knowledge collections and
          relationships. Restore adds new copies without replacing your current
          work.
        </p>
      </section>
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="space-y-6">
          <Card className="dev-card rounded-[1.5rem] p-6 shadow-none">
            <div className="mb-4 flex items-center gap-3">
              <Download aria-hidden="true" className="h-5 w-5" />
              <h2 className="text-2xl">Full backup</h2>
            </div>
            <p className="mb-5 text-sm leading-6 text-muted-foreground">
              Export Commonplace boards, columns and cards, legacy Notebook
              entries, Lexicon, documents, Books, Goals, Projects, Tasks and
              Ideas. Includes taxonomy, tags, semantic links, archived states
              and server-stored workspace preferences.
            </p>
            <Button
              onClick={download}
              disabled={exporting}
              className="rounded-full"
            >
              {exporting ? (
                <Busy>Preparing backup…</Busy>
              ) : (
                "Download full backup"
              )}
            </Button>
            {exportError && (
              <p role="alert" className="mt-4 text-sm text-destructive">
                {exportError}
              </p>
            )}
          </Card>
          <Card
            className="dev-card rounded-[1.5rem] p-6 shadow-none"
            aria-busy={phase !== "idle"}
          >
            <div className="mb-4 flex items-center gap-3">
              <Upload aria-hidden="true" className="h-5 w-5" />
              <h2 className="text-2xl">Restore a backup</h2>
            </div>
            <p className="mb-5 text-sm leading-6 text-muted-foreground">
              Choose a full backup JSON file, review its contents, then confirm.
              Validation does not change your data.
            </p>
            <label
              htmlFor="backup-file"
              className="mb-2 block text-sm font-semibold"
            >
              Backup JSON file
            </label>
            <input
              ref={input}
              id="backup-file"
              type="file"
              accept=".json,application/json"
              disabled={phase === "restoring"}
              onChange={event => void choose(event.currentTarget.files?.[0])}
              className="block w-full rounded-xl border border-border bg-background p-3 text-sm file:mr-3 file:rounded-full file:border-0 file:bg-primary file:px-4 file:py-2 file:text-primary-foreground focus-visible:outline-2 focus-visible:outline-ring"
            />
            <p className="mt-2 text-xs text-muted-foreground">
              Version 1 full backups only. Maximum{" "}
              {Math.floor(MAX_BACKUP_BYTES / 1024 / 1024)} MB. This file
              contains private, unencrypted data.
            </p>
            {fileName && (
              <p className="mt-3 break-all text-sm">
                <FileJson aria-hidden="true" className="mr-2 inline h-4 w-4" />
                {fileName}
              </p>
            )}
            <div className="mt-4">
              <Button
                variant="outline"
                className="rounded-full"
                disabled={!json || phase !== "idle"}
                onClick={validate}
              >
                {phase === "previewing" ? (
                  <Busy>Validating backup…</Busy>
                ) : (
                  "Validate and preview"
                )}
              </Button>
            </div>
            {phase === "reading" && (
              <div className="mt-4">
                <Busy>Reading backup file…</Busy>
              </div>
            )}
            {error && (
              <p role="alert" className="mt-4 text-sm text-destructive">
                {error}
              </p>
            )}
            {preview && (
              <section className="mt-6 space-y-4 rounded-xl border border-border bg-muted/30 p-4">
                <h3 className="text-xl">Restore preview</h3>
                <p className="text-sm">
                  {preview.totalRecords} source records in this archive.
                </p>
                <dl className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-2">
                  {Object.entries(preview.counts)
                    .filter(([, count]) => count > 0)
                    .map(([key, count]) => (
                      <div
                        key={key}
                        className="flex justify-between gap-3 rounded-lg bg-background px-3 py-2"
                      >
                        <dt className="capitalize">{collectionLabel(key)}</dt>
                        <dd className="font-semibold">{count}</dd>
                      </div>
                    ))}
                </dl>
                {preview.warnings.length > 0 && (
                  <ul className="list-disc space-y-2 pl-5 text-sm leading-6">
                    {preview.warnings.map((warning, index) => (
                      <li key={index}>{warning}</li>
                    ))}
                  </ul>
                )}
                <p className="text-sm leading-6">
                  Database IDs are reassigned. Unique identifiers may change on
                  collision. Each restore creates another copy; it does not
                  deduplicate or roll back your current workspace.
                </p>
                <label className="flex cursor-pointer items-start gap-3 text-sm leading-6">
                  <input
                    type="checkbox"
                    checked={acknowledged}
                    disabled={phase === "restoring"}
                    onChange={event => setAcknowledged(event.target.checked)}
                    className="mt-1 h-4 w-4 shrink-0 accent-primary"
                  />
                  <span>
                    I understand this adds new copies and does not replace
                    existing data.
                  </span>
                </label>
                <Button
                  disabled={!acknowledged || phase !== "idle"}
                  onClick={restore}
                  className="rounded-full"
                >
                  {phase === "restoring" ? (
                    <Busy>Restoring backup…</Busy>
                  ) : (
                    "Restore as new copies"
                  )}
                </Button>
              </section>
            )}
            {restored !== null && (
              <div className="mt-5 space-y-3">
                <p className="text-sm font-medium">
                  {restored} records restored. Existing records were kept.
                </p>
                {restoreWarnings.length > 0 && (
                  <ul className="list-disc space-y-2 pl-5 text-sm leading-6">
                    {restoreWarnings.map((warning, index) => (
                      <li key={index}>{warning}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </Card>
        </div>
        <aside className="space-y-6">
          <Card className="dev-card rounded-[1.5rem] p-5 shadow-none">
            <ShieldCheck
              aria-hidden="true"
              className="mb-4 h-6 w-6 text-primary"
            />
            <h2 className="mb-3 text-xl">Your work stays intact</h2>
            <div className="space-y-3 text-sm leading-6 text-muted-foreground">
              <p>
                Restore validates the complete archive and inserts it in one
                transaction. A failed restore leaves no partial import.
              </p>
              <p>
                Current workspace preferences are kept when already present.
                Archive warnings explain any skipped settings or relationships.
              </p>
              <p>
                Attachment URLs are retained; external files are not embedded.
                Browser-local settings, account identity and authentication are
                not included.
              </p>
              <p>
                Keep your downloaded JSON encrypted or in trusted private
                storage. Do not share it publicly.
              </p>
            </div>
          </Card>
          <Card className="dev-card rounded-[1.5rem] p-5 shadow-none">
            <h2 className="mb-3 text-xl">Readable exports</h2>
            <p className="mb-4 text-sm leading-6 text-muted-foreground">
              For selected collections in Markdown or plain text, use the export
              workspace. Those files are not full restore archives.
            </p>
            <Link
              href="/export"
              className="text-sm font-semibold underline underline-offset-4"
            >
              Open collection exports
            </Link>
          </Card>
        </aside>
      </div>
    </div>
  );
}
