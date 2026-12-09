import React, { useId } from "react";
import { Link2 } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { Card } from "@/components/ui/card";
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
  const { data, isLoading, error } = trpc.links.forRecord.useQuery(
    { recordType, recordId },
    { enabled }
  );
  const links: RecordSemanticLink[] = data ?? [];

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
    <Card className={cn("gap-4 border-border bg-card p-6", className)}>
      <h2 id={headingId} className="flex items-center gap-2 text-lg font-bold">
        <Link2 size={20} aria-hidden="true" />
        Linked References
      </h2>
      {!enabled ? (
        <p className="text-sm text-muted-foreground">
          Select a record to view its links.
        </p>
      ) : error ? (
        <p role="alert" className="text-sm text-foreground">
          Could not load links. Please try again.
        </p>
      ) : isLoading ? (
        <p role="status" className="text-sm text-muted-foreground">
          Loading links…
        </p>
      ) : (
        <div className="space-y-5">
          {renderGroup("outgoing", "Outgoing links")}
          {renderGroup("incoming", "Incoming links / backlinks")}
        </div>
      )}
    </Card>
  );
}
