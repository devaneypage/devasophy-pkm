import React, { useId, useLayoutEffect, useRef, useState } from "react";
import { Link2, RefreshCw } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  formatSemanticLinkPerspective,
  type SemanticLinkModule,
  type SemanticLinkPerspective,
} from "@shared/linkSemantics";
import type { RecordSemanticLink } from "../../../server/semanticLinks";

export interface RecordLinksProps {
  recordType: SemanticLinkModule;
  recordId: number;
  className?: string;
}

/** One stored edge is shown from either endpoint; incoming is not a reverse row. */
export default function RecordLinks({
  recordType,
  recordId,
  className,
}: RecordLinksProps) {
  const headingId = useId();
  const enabled = Number.isInteger(recordId) && recordId > 0;
  const { data, isLoading, isFetching, error, refetch } =
    trpc.links.forRecord.useQuery({ recordType, recordId }, { enabled });
  const links: RecordSemanticLink[] = data ?? [];
  const [isRetrying, setIsRetrying] = useState(false);
  const retryRequest = useRef<object | null>(null);
  const busy = enabled && (isLoading || isRetrying);

  useLayoutEffect(() => {
    retryRequest.current = null;
    setIsRetrying(false);
    return () => {
      retryRequest.current = null;
    };
  }, [recordType, recordId]);

  const retry = async () => {
    if (!enabled || isFetching || retryRequest.current) return;
    const request = {};
    retryRequest.current = request;
    setIsRetrying(true);
    try {
      await refetch();
    } catch {
      // The query owns the safe inline error. Do not toast background reads or expose server details.
    } finally {
      if (retryRequest.current === request) {
        retryRequest.current = null;
        setIsRetrying(false);
      }
    }
  };

  function renderGroup(perspective: SemanticLinkPerspective, heading: string) {
    const groupHeadingId = `${headingId}-${perspective}`;
    const group = links.filter(link => link.perspective === perspective);
    return (
      <section aria-labelledby={groupHeadingId} className="space-y-3">
        <h3
          id={groupHeadingId}
          className="text-sm font-semibold text-foreground"
        >
          {heading}
        </h3>
        {group.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No {perspective} links yet.
          </p>
        ) : (
          <ul className="space-y-2">
            {group.map(link => (
              <li
                key={link.id}
                className="rounded-md border border-border bg-background p-3"
              >
                <p className="mb-1 text-sm text-muted-foreground">
                  {formatSemanticLinkPerspective(link.linkType, perspective)}
                </p>
                {link.opposite.available && link.opposite.href ? (
                  <a
                    href={link.opposite.href}
                    className="inline-flex min-h-6 items-center rounded-sm font-medium text-foreground underline decoration-border underline-offset-4 hover:text-primary hover:decoration-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary"
                  >
                    {link.opposite.title ||
                      `${link.opposite.type} record #${link.opposite.id}`}
                  </a>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    Unavailable {link.opposite.type} record #{link.opposite.id}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    );
  }

  return (
    <Card
      aria-busy={busy}
      className={cn("gap-4 border-border bg-card p-6", className)}
    >
      <h2 id={headingId} className="flex items-center gap-2 text-lg font-bold">
        <Link2 size={20} aria-hidden="true" />
        Linked References
      </h2>
      {!enabled ? (
        <p className="text-sm text-muted-foreground">
          Select a record to view its links.
        </p>
      ) : (
        <>
          {busy ? (
            <div
              role="status"
              aria-live="polite"
              className="space-y-3 text-sm text-muted-foreground"
            >
              <p className="flex items-center gap-2">
                <RefreshCw
                  aria-hidden="true"
                  className="h-4 w-4 motion-safe:animate-spin"
                />
                Loading links…
              </p>
              <div aria-hidden="true" className="space-y-2">
                <div className="h-3 w-4/5 rounded-full bg-muted motion-safe:animate-pulse" />
                <div className="h-3 w-3/5 rounded-full bg-muted motion-safe:animate-pulse" />
              </div>
            </div>
          ) : null}
          {error ? (
            <div role="alert" className="space-y-3 text-sm text-foreground">
              <p>Could not load links. Please try again.</p>
              <Button
                type="button"
                variant="outline"
                onClick={() => void retry()}
                disabled={busy || isFetching}
                aria-label="Retry loading links"
              >
                {isRetrying ? "Retrying…" : "Retry loading links"}
              </Button>
            </div>
          ) : !busy ? (
            <div className="space-y-5">
              {renderGroup("outgoing", "Outgoing links")}
              {renderGroup("incoming", "Incoming links / backlinks")}
            </div>
          ) : null}
        </>
      )}
    </Card>
  );
}
