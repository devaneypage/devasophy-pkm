import { backupRouter } from "./backupRoutes";
import { actionReferencesRouter } from "./actionReferenceRoutes";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { COOKIE_NAME } from "@shared/const";
import { getSessionCookieOptions } from "./_core/cookies";
import { systemRouter } from "./_core/systemRouter";
import { publicProcedure, router, protectedProcedure } from "./_core/trpc";
import {
  createNotebookEntry,
  getNotebookEntries,
  getNotebookEntriesForExport,
  getNotebookEntry,
  updateNotebookEntry,
  deleteNotebookEntry,
  createLexiconEntry,
  getLexiconEntries,
  getLexiconEntry,
  updateLexiconEntry,
  deleteLexiconEntry,
  createDocument,
  getDocuments,
  getDocument,
  updateDocument,
  deleteDocument,
  createSemanticLink,
  getSemanticLinks,
  getSemanticLinksForRecord,
  deleteSemanticLink,
  getEnrichedDocumentLinks,
  getTaxonomyAreas,
  getTaxonomyCategories,
  getTaxonomyTree,
  seedJohnnyDecimalTaxonomy,
  searchAllModules,
  createGoal,
  getGoal,
  listGoals,
  updateGoal,
  deleteGoal,
  createProject,
  getProject,
  listProjects,
  updateProject,
  deleteProject,
  createTask,
  getTask,
  listTasks,
  updateTask,
  deleteTask,
  createIdea,
  getIdea,
  listIdeas,
  updateIdea,
  deleteIdea,
  ensureDefaultCommonplaceBoard,
  getCommonplaceBoardSnapshot,
  listCommonplaceBoards,
  createCommonplaceBoard,
  saveCommonplaceBoardSnapshot,
  createCommonplaceColumn,
  updateCommonplaceColumn,
  deleteCommonplaceColumn,
  reorderCommonplaceColumns,
  listCommonplaceEntries,
  createCommonplaceEntry,
  getCommonplaceEntry,
  updateCommonplaceEntry,
  deleteCommonplaceEntry,
  moveCommonplaceEntry,
  listWorkspaceFeatureFlags,
  updateWorkspaceFeatureFlag,
  bulkImportNotebookEntries,
  bulkImportLexiconEntries,
  bulkImportNotebookFromCSV,
  bulkImportLexiconFromCSV,
  bulkImportNotebookFromText,
  bulkImportLexiconFromText,
  bulkImportNotebookWithDuplicateDetection,
  bulkImportLexiconWithDuplicateDetection,
  scanDeduplicationGroups,
  applyDeduplicationAction,
  getAtelierDashboardOverview,
  getDashboardLayoutPreference,
  saveDashboardLayoutPreference,
  resetDashboardLayoutPreference,
} from "./db";
import {
  extractKeyInsights,
  extractTextFromStructuredContent,
  synthesizeRecords,
  validateSynthesisReferences,
  type InsightSource,
} from "./insights";
import {
  generateNotebookZettelkastenId,
  generateLexiconZettelkastenId,
} from "./zettelkasten";
import { duplicateDetectionRouter } from "./duplicateDetectionRoutes";
import {
  getWorkspaceFeatureFlagDefinition,
  isKnownWorkspaceFeatureFlag,
  workspaceFeatureFlagDefinitions,
} from "../shared/featureFlags";
import { dashboardPanelIds } from "../shared/dashboardLayout";
import { semanticLinkInputSchema, semanticLinkRecordInputSchema } from "./semanticLinks";

const dedupRecordKeySchema = z.string()
  .regex(/^(commonplace|lexicon|book|document|idea):[1-9]\d*$/)
  .refine(key => Number.isSafeInteger(Number(key.split(":")[1])), "Record ID must be a safe integer");

export const appRouter = router({
  backup: backupRouter,
  actionReferences: actionReferencesRouter,
  system: systemRouter,
  auth: router({
    me: publicProcedure.query(opts => opts.ctx.user),
    logout: publicProcedure.mutation(({ ctx }) => {
      const cookieOptions = getSessionCookieOptions(ctx.req);
      ctx.res.clearCookie(COOKIE_NAME, { ...cookieOptions, maxAge: -1 });
      return {
        success: true,
      } as const;
    }),
  }),

  dashboard: router({
    overview: protectedProcedure.query(async ({ ctx }) => getAtelierDashboardOverview(ctx.user.id)),
    layout: protectedProcedure.query(async ({ ctx }) => getDashboardLayoutPreference(ctx.user.id)),
    updateLayout: protectedProcedure
      .input(
        z.object({
          panelOrder: z
            .array(z.enum(dashboardPanelIds))
            .min(2)
            .max(dashboardPanelIds.length)
            .refine((order) => new Set(order).size === order.length, "Panel identifiers must be unique"),
        })
      )
      .mutation(async ({ ctx, input }) => saveDashboardLayoutPreference(ctx.user.id, input.panelOrder)),
    resetLayout: protectedProcedure.mutation(async ({ ctx }) => resetDashboardLayoutPreference(ctx.user.id)),
  }),

  featureFlags: router({
    list: protectedProcedure.query(async ({ ctx }) => {
      const flags = await listWorkspaceFeatureFlags(ctx.user.id);
      return flags.map((flag) => ({
        key: flag.flagKey,
        label: isKnownWorkspaceFeatureFlag(flag.flagKey)
          ? getWorkspaceFeatureFlagDefinition(flag.flagKey).label
          : flag.flagKey,
        description: isKnownWorkspaceFeatureFlag(flag.flagKey)
          ? getWorkspaceFeatureFlagDefinition(flag.flagKey).description
          : flag.description,
        enabled: flag.enabled,
      }));
    }),
    update: protectedProcedure
      .input(
        z.object({
          flagKey: z.enum(Object.keys(workspaceFeatureFlagDefinitions) as [keyof typeof workspaceFeatureFlagDefinitions, ...(keyof typeof workspaceFeatureFlagDefinitions)[]]),
          enabled: z.boolean(),
        })
      )
      .mutation(async ({ ctx, input }) => {
        return await updateWorkspaceFeatureFlag(ctx.user.id, input.flagKey, input.enabled);
      }),
  }),

  insights: router({
    extract: protectedProcedure
      .input(
        z.object({
          module: z.enum(["document", "commonplace", "idea"]),
          recordId: z.number().int().positive(),
        })
      )
      .mutation(async ({ ctx, input }) => {
        let source: InsightSource;

        if (input.module === "document") {
          const document = await getDocument(ctx.user.id, input.recordId);
          if (!document) throw new Error("Document not found");

          const linkedReferences = await getEnrichedDocumentLinks(ctx.user.id, input.recordId);
          source = {
            module: "document",
            recordId: document.id,
            title: document.title,
            body: document.content || "",
            metadata: {
              project: document.project,
              folder: document.folder,
              status: document.status,
              dikwTier: document.dikwTier,
            },
            relatedContext: linkedReferences
              .slice(0, 8)
              .map((reference, index) => `${index + 1}. [${reference.targetType}] ${reference.targetTitle}\nRelationship: ${reference.linkType || "related"}\nExcerpt: ${reference.targetExcerpt || reference.targetPreview}`)
              .join("\n\n"),
          };
        } else if (input.module === "commonplace") {
          const entry = await getCommonplaceEntry(ctx.user.id, input.recordId);
          if (!entry) throw new Error("Commonplace entry not found");

          source = {
            module: "commonplace",
            recordId: entry.id,
            title: entry.title,
            body: [entry.summary, extractTextFromStructuredContent(entry.content)].filter(Boolean).join("\n\n"),
            metadata: {
              entryType: entry.entryType,
              tags: entry.tags,
              metadata: entry.metadata,
              isArchived: entry.isArchived,
            },
          };
        } else {
          const idea = await getIdea(ctx.user.id, input.recordId);
          if (!idea) throw new Error("Idea not found");

          source = {
            module: "idea",
            recordId: idea.id,
            title: idea.title,
            body: idea.summary || "",
            metadata: {
              status: idea.status,
              dikwTier: idea.dikwTier,
              sparkType: idea.sparkType,
              sourceModule: idea.sourceModule,
              insightStage: idea.insightStage,
              tags: idea.tags,
              linkedEntries: idea.linkedEntries,
            },
          };
        }

        return extractKeyInsights(source);
      }),
  }),

  // ============================================================================
  // NOTEBOOK MODULE
 // ============================================================================
  synthesis: router({
    analyze: protectedProcedure
      .input(
        z.object({
          sources: z
            .array(
              z.object({
                module: z.enum(["document", "commonplace", "idea"]),
                recordId: z.number().int().positive(),
              })
            )
            .min(2)
            .max(8),
        })
      )
      .mutation(async ({ ctx, input }) => {
        validateSynthesisReferences(input.sources);
        const sources = await Promise.all(
          input.sources.map(async (reference) => {
            let source: InsightSource;

            if (reference.module === "document") {
              const document = await getDocument(ctx.user.id, reference.recordId);
              if (!document) throw new Error("Document not found");
              const linkedReferences = await getEnrichedDocumentLinks(ctx.user.id, reference.recordId);
              source = {
                module: "document",
                recordId: document.id,
                title: document.title,
                body: document.content || "",
                metadata: { project: document.project, folder: document.folder, status: document.status, dikwTier: document.dikwTier },
                relatedContext: linkedReferences
                  .slice(0, 5)
                  .map((item, index) => `${index + 1}. [${item.targetType}] ${item.targetTitle}\nRelationship: ${item.linkType || "related"}\nExcerpt: ${item.targetExcerpt || item.targetPreview}`)
                  .join("\n\n"),
              };
            } else if (reference.module === "commonplace") {
              const entry = await getCommonplaceEntry(ctx.user.id, reference.recordId);
              if (!entry) throw new Error("Commonplace entry not found");
              source = {
                module: "commonplace",
                recordId: entry.id,
                title: entry.title,
                body: [entry.summary, extractTextFromStructuredContent(entry.content)].filter(Boolean).join("\n\n"),
                metadata: { entryType: entry.entryType, tags: entry.tags, metadata: entry.metadata, isArchived: entry.isArchived },
              };
            } else {
              const idea = await getIdea(ctx.user.id, reference.recordId);
              if (!idea) throw new Error("Idea not found");
              source = {
                module: "idea",
                recordId: idea.id,
                title: idea.title,
                body: idea.summary || "",
                metadata: {
                  status: idea.status,
                  dikwTier: idea.dikwTier,
                  sparkType: idea.sparkType,
                  sourceModule: idea.sourceModule,
                  insightStage: idea.insightStage,
                  tags: idea.tags,
                  linkedEntries: idea.linkedEntries,
                },
              };
            }

            return source;
          })
        );

        return synthesizeRecords(sources);
      }),
  }),

 notebook: router({
    create: protectedProcedure
      .input(
        z.object({
          text: z.string(),
          author: z.string().optional(),
          work: z.string().optional(),
          sourceType: z.string().optional(),
          location: z.string().optional(),
          note: z.string().optional(),
          tags: z.string().optional(),
          collections: z.string().optional(),
          dikwTier: z.enum(["data", "information", "knowledge", "wisdom"]).optional(),
          favorite: z.boolean().optional(),
          uuid: z.string(),
          categoryId: z.number().optional(),
          zettelkastenId: z.string().optional(),
        })
      )
      .mutation(async ({ ctx, input }) => {
        return await createNotebookEntry(ctx.user.id, input);
      }),

    list: protectedProcedure
      .input(
        z.object({
          categoryId: z.number().optional(),
          search: z.string().optional(),
          sortBy: z.enum(["recent", "oldest"]).optional(),
          page: z.number().int().min(1).default(1),
          pageSize: z.number().int().min(1).max(100).default(25),
        })
      )
      .query(async ({ ctx, input }) => {
        return await getNotebookEntries(ctx.user.id, input);
      }),

    exportAll: protectedProcedure.query(async ({ ctx }) => {
      return await getNotebookEntriesForExport(ctx.user.id);
    }),

    get: protectedProcedure
      .input(z.object({ id: z.number() }))
      .query(async ({ ctx, input }) => {
        return await getNotebookEntry(ctx.user.id, input.id);
      }),

    update: protectedProcedure
      .input(
        z.object({
          id: z.number(),
          text: z.string().optional(),
          author: z.string().optional(),
          work: z.string().optional(),
          sourceType: z.string().optional(),
          location: z.string().optional(),
          note: z.string().optional(),
          tags: z.string().optional(),
          collections: z.string().optional(),
          dikwTier: z.enum(["data", "information", "knowledge", "wisdom"]).optional(),
          favorite: z.boolean().optional(),
          categoryId: z.number().optional(),
        })
      )
      .mutation(async ({ ctx, input }) => {
        const { id, ...data } = input;
        return await updateNotebookEntry(ctx.user.id, id, data);
      }),

    delete: protectedProcedure
      .input(z.object({ id: z.number() }))
      .mutation(async ({ ctx, input }) => {
        return await deleteNotebookEntry(ctx.user.id, input.id);
      }),
  }),

  // ============================================================================
  // LEXICON MODULE (Clavis Aurea)
  // ============================================================================
  lexicon: router({
    create: protectedProcedure
      .input(
        z.object({
          term: z.string(),
          partOfSpeech: z.string().optional(),
          definition: z.string().optional(),
          etymology: z.string().optional(),
          origin: z.string().optional(),
          sourceType: z.string().optional(),
          imageNum: z.string().optional(),
          notes: z.string().optional(),
          categoryId: z.number().optional(),
          zettelkastenId: z.string().optional(),
        })
      )
      .mutation(async ({ ctx, input }) => {
        return await createLexiconEntry(ctx.user.id, input);
      }),

    list: protectedProcedure
      .input(
        z.object({
          categoryId: z.number().optional(),
          search: z.string().optional(),
          partOfSpeech: z.string().optional(),
          sourceType: z.string().optional(),
        })
      )
      .query(async ({ ctx, input }) => {
        return await getLexiconEntries(ctx.user.id, input);
      }),

    get: protectedProcedure
      .input(z.object({ id: z.number() }))
      .query(async ({ ctx, input }) => {
        return await getLexiconEntry(ctx.user.id, input.id);
      }),

    update: protectedProcedure
      .input(
        z.object({
          id: z.number(),
          term: z.string().optional(),
          partOfSpeech: z.string().optional(),
          definition: z.string().optional(),
          etymology: z.string().optional(),
          origin: z.string().optional(),
          sourceType: z.string().optional(),
          imageNum: z.string().optional(),
          notes: z.string().optional(),
          dikwTier: z.enum(["data", "information", "knowledge", "wisdom"]).optional(),
          categoryId: z.number().optional(),
        })
      )
      .mutation(async ({ ctx, input }) => {
        const { id, ...data } = input;
        return await updateLexiconEntry(ctx.user.id, id, data);
      }),

    delete: protectedProcedure
      .input(z.object({ id: z.number() }))
      .mutation(async ({ ctx, input }) => {
        return await deleteLexiconEntry(ctx.user.id, input.id);
      }),
  }),

  // ============================================================================
  // DOCUMENTS MODULE (Research & Writing Studio)
  // ============================================================================
  documents: router({
    create: protectedProcedure
      .input(
        z.object({
          title: z.string(),
          content: z.string().optional(),
          project: z.string().optional(),
          folder: z.string().optional(),
          status: z.enum(["draft", "in_progress", "completed", "archived"]).optional(),
          dikwTier: z.enum(["data", "information", "knowledge", "wisdom"]).optional(),
          uuid: z.string(),
          categoryId: z.number().optional(),
        })
      )
      .mutation(async ({ ctx, input }) => {
        return await createDocument(ctx.user.id, input);
      }),

    list: protectedProcedure
      .input(
        z.object({
          categoryId: z.number().optional(),
          project: z.string().optional(),
          status: z.enum(["draft", "in_progress", "completed", "archived"]).optional(),
        })
      )
      .query(async ({ ctx, input }) => {
        return await getDocuments(ctx.user.id, input);
      }),

    get: protectedProcedure
      .input(z.object({ id: z.number() }))
      .query(async ({ ctx, input }) => {
        return await getDocument(ctx.user.id, input.id);
      }),

    linkedReferences: protectedProcedure
      .input(z.object({ id: z.number() }))
      .query(async ({ ctx, input }) => {
        return await getEnrichedDocumentLinks(ctx.user.id, input.id);
      }),

    researchAssist: protectedProcedure
      .input(
        z.object({
          documentId: z.number(),
          messages: z.array(
            z.object({
              role: z.enum(["user", "assistant"]),
              content: z.string(),
            })
          ),
        })
      )
      .mutation(async ({ ctx, input }) => {
        const document = await getDocument(ctx.user.id, input.documentId);
        if (!document) {
          throw new Error("Document not found");
        }

        const linkedReferences = await getEnrichedDocumentLinks(ctx.user.id, input.documentId);
        const { invokeLLM } = await import("./_core/llm");

        const referenceContext = linkedReferences.length > 0
          ? linkedReferences
              .slice(0, 8)
              .map((reference, index) => `${index + 1}. [${reference.targetType}] ${reference.targetTitle}\nRelationship: ${reference.linkType || "related"}\nMetadata: ${reference.targetMetadata || "none"}\nExcerpt: ${reference.targetExcerpt || reference.targetPreview}`)
              .join("\n\n")
          : "No linked references are currently attached to this document.";

        const response = await invokeLLM({
          messages: [
            {
              role: "system",
              content:
                "You are the Devasophy Research Assistant. Help the user think, synthesize, outline, compare sources, and refine arguments. Ground your answer in the current document and linked PKM references when available. If context is missing, say so plainly and suggest what to add next.",
            },
            {
              role: "user",
              content: `Current document title: ${document.title}\nProject: ${document.project || "General research"}\nFolder: ${document.folder || "Working drafts"}\nStatus: ${document.status || "draft"}\n\nCurrent document content:\n${document.content || "(This draft is currently empty.)"}\n\nLinked references:\n${referenceContext}`,
            },
            ...input.messages,
          ],
        });

        const rawContent = response.choices[0]?.message?.content;
        const normalizedResponse = typeof rawContent === "string"
          ? rawContent
          : Array.isArray(rawContent)
            ? rawContent
                .map((part) => (part && typeof part === "object" && "type" in part && part.type === "text" && "text" in part ? part.text : ""))
                .join("\n")
            : "";

        return {
          response: normalizedResponse,
          contextCount: linkedReferences.length,
        };
      }),

    update: protectedProcedure
      .input(
        z.object({
          id: z.number(),
          title: z.string().optional(),
          content: z.string().optional(),
          project: z.string().optional(),
          folder: z.string().optional(),
          status: z.enum(["draft", "in_progress", "completed", "archived"]).optional(),
          dikwTier: z.enum(["data", "information", "knowledge", "wisdom"]).optional(),
          categoryId: z.number().optional(),
        })
      )
      .mutation(async ({ ctx, input }) => {
        const { id, ...data } = input;
        return await updateDocument(ctx.user.id, id, data);
      }),

    delete: protectedProcedure
      .input(z.object({ id: z.number() }))
      .mutation(async ({ ctx, input }) => {
        return await deleteDocument(ctx.user.id, input.id);
      }),
  }),

  // ============================================================================
  // SEMANTIC LINKS
  // ============================================================================
  links: router({
    create: protectedProcedure
      .input(semanticLinkInputSchema)
      .mutation(async ({ ctx, input }) => {
        return await createSemanticLink(ctx.user.id, input);
      }),

    list: protectedProcedure
      .input(
        z.object({
          sourceType: z.enum(["notebook", "lexicon", "document"]),
          sourceId: z.number().int().positive(),
        })
      )
      .query(async ({ ctx, input }) => {
        return await getSemanticLinks(ctx.user.id, input.sourceType, input.sourceId);
      }),

    forRecord: protectedProcedure
      .input(semanticLinkRecordInputSchema)
      .query(async ({ ctx, input }) => {
        return getSemanticLinksForRecord(ctx.user.id, input.recordType, input.recordId);
      }),

    delete: protectedProcedure
      .input(z.object({ id: z.number().int().positive() }))
      .mutation(async ({ ctx, input }) => {
        return await deleteSemanticLink(ctx.user.id, input.id);
      }),
  }),

  // ============================================================================
  // TAXONOMY
  // ============================================================================
  taxonomy: router({
    seed: protectedProcedure.mutation(async ({ ctx }) => {
      await seedJohnnyDecimalTaxonomy(ctx.user.id);
      return { success: true } as const;
    }),

    getAreas: protectedProcedure.query(async ({ ctx }) => {
      return await getTaxonomyAreas(ctx.user.id);
    }),

    getCategories: protectedProcedure
      .input(z.object({ areaId: z.number() }))
      .query(async ({ ctx, input }) => {
        return await getTaxonomyCategories(ctx.user.id, input.areaId);
      }),

    getTree: protectedProcedure.query(async ({ ctx }) => {
      return await getTaxonomyTree(ctx.user.id);
    }),
  }),

  autofill: router({
    loadUploadedFile: protectedProcedure
      .input(z.object({ source: z.enum(["quotes", "lexicon"]) }))
      .mutation(async ({ input }) => {
        const sourceDirectory = process.env.PKM_IMPORT_SOURCE_DIR ?? "/home/ubuntu/upload";
        const sources = {
          quotes: {
            fileName: "Quotes-All_with_notes_with_metadata.json",
          },
          lexicon: {
            fileName: "Clavis_Aurea_Complete.json",
          },
        } as const;

        const target = sources[input.source];
        const text = await readFile(join(sourceDirectory, target.fileName), "utf8");

        return {
          source: input.source,
          fileName: target.fileName,
          text,
        };
      }),
  }),

  // ============================================================================
  // ZETTELKASTEN ID GENERATION
  // ============================================================================
  zettelkasten: router({
    generateNotebookId: protectedProcedure
      .input(
        z.object({
          categoryNumber: z.string(),
        })
      )
      .query(async ({ ctx, input }) => {
        const id = await generateNotebookZettelkastenId(ctx.user.id, input.categoryNumber);
        return { zettelkastenId: id };
      }),

    generateLexiconId: protectedProcedure
      .input(
        z.object({
          categoryNumber: z.string(),
        })
      )
      .query(async ({ ctx, input }) => {
        const id = await generateLexiconZettelkastenId(ctx.user.id, input.categoryNumber);
        return { zettelkastenId: id };
      }),
  }),

  // ============================================================================
  // GLOSSARY
  // ============================================================================
  glossary: router({
    composeWithScribe: protectedProcedure
      .input(
        z.object({
          prompt: z.string(),
          glossaryContext: z.string(),
        })
      )
      .mutation(async ({ input }) => {
        const { invokeLLM } = await import("./_core/llm");
        const systemPrompt = `You are a sophisticated writing assistant inspired by the Clavis Aurea lexicon. Your task is to compose elegant, philosophical prose that naturally weaves in vocabulary from the provided lexicon. The composition should be polished, evocative, and intellectually rigorous. Respond with only the composition itself, no preamble.`;
        
        const response = await invokeLLM({
          messages: [
            {
              role: "system",
              content: systemPrompt,
            },
            {
              role: "user",
              content: `Lexicon context: ${input.glossaryContext}

Composition request: ${input.prompt}`,
            },
          ],
        });
        
        const composition = response.choices[0]?.message?.content || "";
        return { composition };
      }),
  }),
  // ============================================================================
  // SEARCH
  // ============================================================================
  search: router({
    unified: protectedProcedure
      .input(
        z.object({
          query: z.string(),
          moduleFilter: z.enum(["all", "notebook", "lexicon", "document"]).optional(),
        })
      )
      .query(async ({ ctx, input }) => {
        return await searchAllModules(ctx.user.id, input.query, input);
      }),
  }),

  // ============================================================================
  // DEDUPLICATION WORKSPACE
  // ============================================================================
  deduplication: router({
    scan: protectedProcedure.query(async ({ ctx }) => {
      return await scanDeduplicationGroups(ctx.user.id);
    }),
    resolve: protectedProcedure
      .input(
        z.object({
          canonicalKey: dedupRecordKeySchema,
          targetKeys: z.array(dedupRecordKeySchema).min(1),
          action: z.enum(["merge", "archive", "delete"]),
        })
      )
      .mutation(async ({ ctx, input }) => {
        return await applyDeduplicationAction(ctx.user.id, input);
      }),
  }),

  // ============================================================================
  // GOALS (Action Layer - Phase 3)
  // ============================================================================
  goals: router({
    create: protectedProcedure
      .input(
        z.object({
          title: z.string(),
          description: z.string().optional(),
          categoryId: z.number().optional(),
          status: z.enum(["active", "achieved", "paused", "archived"]).optional(),
          horizon: z.enum(["immediate", "seasonal", "annual", "long_term"]).optional(),
          targetDate: z.date().optional(),
          tags: z.string().optional(),
          linkedProjectId: z.number().optional(),
          zettelkastenId: z.string().optional(),
        })
      )
      .mutation(async ({ ctx, input }) => {
        return await createGoal(ctx.user.id, input);
      }),
    list: protectedProcedure
      .input(
        z.object({
          status: z.enum(["active", "achieved", "paused", "archived"]).optional(),
          horizon: z.enum(["immediate", "seasonal", "annual", "long_term"]).optional(),
          linkedProjectId: z.number().optional(),
        })
      )
      .query(async ({ ctx, input }) => {
        return await listGoals(ctx.user.id, input);
      }),
    get: protectedProcedure
      .input(z.object({ id: z.number() }))
      .query(async ({ ctx, input }) => {
        return await getGoal(ctx.user.id, input.id);
      }),
    update: protectedProcedure
      .input(
        z.object({
          id: z.number(),
          title: z.string().optional(),
          description: z.string().optional(),
          status: z.enum(["active", "achieved", "paused", "archived"]).optional(),
          horizon: z.enum(["immediate", "seasonal", "annual", "long_term"]).optional(),
          targetDate: z.date().optional(),
          tags: z.string().optional(),
          linkedProjectId: z.number().optional(),
        })
      )
      .mutation(async ({ ctx, input }) => {
        const { id, ...data } = input;
        return await updateGoal(ctx.user.id, id, data);
      }),
    delete: protectedProcedure
      .input(z.object({ id: z.number() }))
      .mutation(async ({ ctx, input }) => {
        return await deleteGoal(ctx.user.id, input.id);
      }),
  }),

  // ============================================================================
  // PROJECTS (Action Layer - Phase 4)
  // ============================================================================
  projects: router({
    create: protectedProcedure
      .input(
        z.object({
          title: z.string().trim().min(1).max(255),
          description: z.string().optional(),
          categoryId: z.number().int().positive().safe().nullable().optional(),
          startDate: z.date().nullable().optional(),
          endDate: z.date().nullable().optional(),
          tags: z.string().optional(),
          zettelkastenId: z.string().optional(),
        })
      )
      .mutation(async ({ ctx, input }) => {
        return await createProject(ctx.user.id, input);
      }),
    list: protectedProcedure
      .input(
        z.object({
          status: z.enum(["active", "completed", "archived", "on-hold"]).optional(),
        })
      )
      .query(async ({ ctx, input }) => {
        return await listProjects(ctx.user.id, { status: input.status });
      }),
    get: protectedProcedure
      .input(z.object({ id: z.number().int().positive().safe() }))
      .query(async ({ ctx, input }) => {
        return await getProject(ctx.user.id, input.id);
      }),
    update: protectedProcedure
      .input(
        z.object({
          id: z.number().int().positive().safe(),
          title: z.string().trim().min(1).max(255).optional(),
          description: z.string().optional(),
          categoryId: z.number().int().positive().safe().nullable().optional(),
          status: z.enum(["active", "completed", "archived", "on-hold"]).optional(),
          startDate: z.date().nullable().optional(),
          endDate: z.date().nullable().optional(),
          tags: z.string().optional(),
        })
      )
      .mutation(async ({ ctx, input }) => {
        const { id, ...data } = input;
        return await updateProject(ctx.user.id, id, data);
      }),
    delete: protectedProcedure
      .input(z.object({ id: z.number().int().positive().safe() }))
      .mutation(async ({ ctx, input }) => {
        return await deleteProject(ctx.user.id, input.id);
      }),
  }),

  // ============================================================================
  // TASKS (Action Layer - Phase 5)
  // ============================================================================
  tasks: router({
    create: protectedProcedure
      .input(
        z.object({
          title: z.string().trim().min(1).max(255),
          description: z.string().optional(),
          categoryId: z.number().int().positive().safe().nullable().optional(),
          projectId: z.number().int().positive().safe().nullable().optional(),
          status: z.enum(["todo", "in-progress", "completed", "blocked"]).optional(),
          priority: z.enum(["low", "medium", "high", "urgent"]).optional(),
          dueDate: z.date().nullable().optional(),
          tags: z.string().optional(),
          zettelkastenId: z.string().optional(),
        })
      )
      .mutation(async ({ ctx, input }) => {
        return await createTask(ctx.user.id, input);
      }),
    list: protectedProcedure
      .input(
        z.object({
          projectId: z.number().int().positive().safe().optional(),
          status: z.enum(["todo", "in-progress", "completed", "blocked"]).optional(),
          priority: z.enum(["low", "medium", "high", "urgent"]).optional(),
        })
      )
      .query(async ({ ctx, input }) => {
        return await listTasks(ctx.user.id, input);
      }),
    get: protectedProcedure
      .input(z.object({ id: z.number().int().positive().safe() }))
      .query(async ({ ctx, input }) => {
        return await getTask(ctx.user.id, input.id);
      }),
    update: protectedProcedure
      .input(
        z.object({
          id: z.number().int().positive().safe(),
          title: z.string().trim().min(1).max(255).optional(),
          description: z.string().optional(),
          categoryId: z.number().int().positive().safe().nullable().optional(),
          status: z.enum(["todo", "in-progress", "completed", "blocked"]).optional(),
          priority: z.enum(["low", "medium", "high", "urgent"]).optional(),
          projectId: z.number().int().positive().safe().nullable().optional(),
          dueDate: z.date().nullable().optional(),
          completedDate: z.date().nullable().optional(),
          tags: z.string().optional(),
        })
      )
      .mutation(async ({ ctx, input }) => {
        const { id, ...data } = input;
        return await updateTask(ctx.user.id, id, data);
      }),
    delete: protectedProcedure
      .input(z.object({ id: z.number().int().positive().safe() }))
      .mutation(async ({ ctx, input }) => {
        return await deleteTask(ctx.user.id, input.id);
      }),
  }),

  // ============================================================================
  // IDEAS (Synthesis Layer - Phase 6)
  // ============================================================================
  ideas: router({
    create: protectedProcedure
      .input(
        z.object({
          title: z.string(),
          summary: z.string().optional(),
          categoryId: z.number().optional(),
          linkedGoalId: z.number().optional(),
          status: z.enum(["seed", "germinating", "incubating", "developed", "archived"]).optional(),
          dikwTier: z.enum(["data", "information", "knowledge", "wisdom"]).optional(),
          sparkType: z.enum(["question", "theme", "argument", "framework", "experiment"]).optional(),
          sourceModule: z.enum(["notebook", "lexicon", "documents", "goals", "manual"]).optional(),
          insightStage: z.enum(["capture", "connection", "synthesis", "expression"]).optional(),
          tags: z.string().optional(),
          linkedEntries: z.string().optional(),
          zettelkastenId: z.string().optional(),
        })
      )
      .mutation(async ({ ctx, input }) => {
        return await createIdea(ctx.user.id, input);
      }),
    list: protectedProcedure
      .input(
        z.object({
          status: z.enum(["seed", "germinating", "incubating", "developed", "archived"]).optional(),
          dikwTier: z.enum(["data", "information", "knowledge", "wisdom"]).optional(),
          sparkType: z.enum(["question", "theme", "argument", "framework", "experiment"]).optional(),
          insightStage: z.enum(["capture", "connection", "synthesis", "expression"]).optional(),
          linkedGoalId: z.number().optional(),
        })
      )
      .query(async ({ ctx, input }) => {
        return await listIdeas(ctx.user.id, input);
      }),
    get: protectedProcedure
      .input(z.object({ id: z.number() }))
      .query(async ({ ctx, input }) => {
        return await getIdea(ctx.user.id, input.id);
      }),
    update: protectedProcedure
      .input(
        z.object({
          id: z.number(),
          title: z.string().optional(),
          summary: z.string().optional(),
          linkedGoalId: z.number().optional(),
          status: z.enum(["seed", "germinating", "incubating", "developed", "archived"]).optional(),
          dikwTier: z.enum(["data", "information", "knowledge", "wisdom"]).optional(),
          sparkType: z.enum(["question", "theme", "argument", "framework", "experiment"]).optional(),
          sourceModule: z.enum(["notebook", "lexicon", "documents", "goals", "manual"]).optional(),
          insightStage: z.enum(["capture", "connection", "synthesis", "expression"]).optional(),
          tags: z.string().optional(),
          linkedEntries: z.string().optional(),
        })
      )
      .mutation(async ({ ctx, input }) => {
        const { id, ...data } = input;
        return await updateIdea(ctx.user.id, id, data);
      }),
    delete: protectedProcedure
      .input(z.object({ id: z.number() }))
      .mutation(async ({ ctx, input }) => {
        return await deleteIdea(ctx.user.id, input.id);
      }),
  }),

  // ============================================================================
  // COMMONPLACE MODULE
  // ============================================================================
  commonplace: router({
    bootstrap: protectedProcedure
      .input(z.object({ boardId: z.number().optional() }).optional())
      .query(async ({ ctx, input }) => {
        await ensureDefaultCommonplaceBoard(ctx.user.id);
        return await getCommonplaceBoardSnapshot(ctx.user.id, input?.boardId);
      }),

    boards: router({
      list: protectedProcedure.query(async ({ ctx }) => {
        return await listCommonplaceBoards(ctx.user.id);
      }),
      create: protectedProcedure
        .input(
          z.object({
            title: z.string().min(1),
            description: z.string().optional(),
            isDefault: z.boolean().optional(),
          })
        )
        .mutation(async ({ ctx, input }) => {
          return await createCommonplaceBoard(ctx.user.id, input);
        }),
      saveSnapshot: protectedProcedure
        .input(
          z.object({
            sourceBoardId: z.number(),
            title: z.string().min(1),
            description: z.string().optional(),
          })
        )
        .mutation(async ({ ctx, input }) => {
          return await saveCommonplaceBoardSnapshot(ctx.user.id, input);
        }),
    }),

    columns: router({
      create: protectedProcedure
        .input(
          z.object({
            boardId: z.number(),
            title: z.string().min(1),
            colorToken: z.string().optional(),
            position: z.number().optional(),
          })
        )
        .mutation(async ({ ctx, input }) => {
          return await createCommonplaceColumn(ctx.user.id, input);
        }),
      update: protectedProcedure
        .input(
          z.object({
            id: z.number(),
            title: z.string().min(1).optional(),
            colorToken: z.string().optional(),
            position: z.number().optional(),
          })
        )
        .mutation(async ({ ctx, input }) => {
          const { id, ...data } = input;
          return await updateCommonplaceColumn(ctx.user.id, id, data);
        }),
      reorder: protectedProcedure
        .input(z.object({ orderedColumnIds: z.array(z.number()) }))
        .mutation(async ({ ctx, input }) => {
          return await reorderCommonplaceColumns(ctx.user.id, input.orderedColumnIds);
        }),
      delete: protectedProcedure
        .input(z.object({ id: z.number() }))
        .mutation(async ({ ctx, input }) => {
          return await deleteCommonplaceColumn(ctx.user.id, input.id);
        }),
    }),

    entries: router({
      list: protectedProcedure
        .input(
          z.object({
            boardId: z.number().optional(),
            columnId: z.number().optional(),
            entryType: z.enum(["research_note", "bookmark", "idea", "quote", "book", "article", "glossary_term", "list"]).optional(),
            search: z.string().optional(),
          }).optional()
        )
        .query(async ({ ctx, input }) => {
          return await listCommonplaceEntries(ctx.user.id, input);
        }),
      create: protectedProcedure
        .input(
          z.object({
            boardId: z.number(),
            columnId: z.number(),
            entryType: z.enum(["research_note", "bookmark", "idea", "quote", "book", "article", "glossary_term", "list"]),
            title: z.string().min(1),
            summary: z.string().optional(),
            content: z.record(z.string(), z.any()).or(z.array(z.any())).optional(),
            metadata: z.record(z.string(), z.any()).optional(),
            tags: z.string().optional(),
            position: z.number().optional(),
          })
        )
        .mutation(async ({ ctx, input }) => {
          return await createCommonplaceEntry(ctx.user.id, input);
        }),
      update: protectedProcedure
        .input(
          z.object({
            id: z.number(),
            columnId: z.number().optional(),
            entryType: z.enum(["research_note", "bookmark", "idea", "quote", "book", "article", "glossary_term", "list"]).optional(),
            title: z.string().min(1).optional(),
            summary: z.string().optional(),
            content: z.record(z.string(), z.any()).or(z.array(z.any())).nullable().optional(),
            metadata: z.record(z.string(), z.any()).nullable().optional(),
            tags: z.string().optional(),
            position: z.number().optional(),
            isArchived: z.boolean().optional(),
          })
        )
        .mutation(async ({ ctx, input }) => {
          const { id, ...data } = input;
          return await updateCommonplaceEntry(ctx.user.id, id, data);
        }),
      move: protectedProcedure
        .input(
          z.object({
            id: z.number(),
            columnId: z.number(),
            position: z.number(),
          })
        )
        .mutation(async ({ ctx, input }) => {
          return await moveCommonplaceEntry(ctx.user.id, input.id, {
            columnId: input.columnId,
            position: input.position,
          });
        }),
      delete: protectedProcedure
        .input(z.object({ id: z.number() }))
        .mutation(async ({ ctx, input }) => {
          return await deleteCommonplaceEntry(ctx.user.id, input.id);
        }),
    }),
  }),

  // ============================================================================
  // BULK IMPORT MODULE
  // ============================================================================
  bulkImport: router({
    notebookJSON: protectedProcedure
      .input(
        z.object({
          entries: z.array(
            z.object({
              text: z.string(),
              author: z.string().optional(),
              work: z.string().optional(),
              sourceType: z.string().optional(),
              location: z.string().optional(),
              note: z.string().optional(),
              tags: z.string().optional(),
              collections: z.string().optional(),
              favorite: z.boolean().optional(),
            })
          ),
          autoCategory: z.boolean().optional(),
        })
      )
      .mutation(async ({ ctx, input }) => {
        return await bulkImportNotebookEntries(ctx.user.id, input.entries, {
          autoCategory: input.autoCategory,
        });
      }),

    lexiconJSON: protectedProcedure
      .input(
        z.object({
          entries: z.array(
            z.object({
              term: z.string(),
              partOfSpeech: z.string().optional(),
              definition: z.string().optional(),
              etymology: z.string().optional(),
              origin: z.string().optional(),
              sourceType: z.string().optional(),
              imageNum: z.string().optional(),
              notes: z.string().optional(),
              dikwTier: z.string().optional(),
            })
          ),
          autoCategory: z.boolean().optional(),
        })
      )
      .mutation(async ({ ctx, input }) => {
        return await bulkImportLexiconEntries(ctx.user.id, input.entries, {
          autoCategory: input.autoCategory,
        });
      }),

    notebookCSV: protectedProcedure
      .input(
        z.object({
          csvContent: z.string(),
          columnMapping: z.record(z.string(), z.number()),
          autoCategory: z.boolean().optional(),
          skipHeader: z.boolean().optional(),
        })
      )
      .mutation(async ({ ctx, input }) => {
        return await bulkImportNotebookFromCSV(
          ctx.user.id,
          input.csvContent,
          input.columnMapping,
          {
            autoCategory: input.autoCategory,
            skipHeader: input.skipHeader,
          }
        );
      }),

    lexiconCSV: protectedProcedure
      .input(
        z.object({
          csvContent: z.string(),
          columnMapping: z.record(z.string(), z.number()),
          autoCategory: z.boolean().optional(),
          skipHeader: z.boolean().optional(),
        })
      )
      .mutation(async ({ ctx, input }) => {
        return await bulkImportLexiconFromCSV(
          ctx.user.id,
          input.csvContent,
          input.columnMapping,
          {
            autoCategory: input.autoCategory,
            skipHeader: input.skipHeader,
          }
        );
      }),

    notebookText: protectedProcedure
      .input(
        z.object({
          textContent: z.string(),
          autoCategory: z.boolean().optional(),
        })
      )
      .mutation(async ({ ctx, input }) => {
        return await bulkImportNotebookFromText(ctx.user.id, input.textContent, {
          autoCategory: input.autoCategory,
        });
      }),

    lexiconText: protectedProcedure
      .input(
        z.object({
          textContent: z.string(),
          autoCategory: z.boolean().optional(),
        })
      )
      .mutation(async ({ ctx, input }) => {
        return await bulkImportLexiconFromText(ctx.user.id, input.textContent, {
          autoCategory: input.autoCategory,
        });
      }),
    ...duplicateDetectionRouter._def.procedures,
  }),
});
export type AppRouter = typeof appRouter;
