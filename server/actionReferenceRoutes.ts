import { TRPCError } from "@trpc/server";
import { protectedProcedure, router } from "./_core/trpc";
import { getDb } from "./db";
import {
  searchOwnedActionReferences,
  getOwnedActionReferences,
  setOwnedActionReferences,
} from "./actionReferences";
import {
  actionReferencesSearchInputSchema,
  actionReferencesRecordInputSchema,
  actionReferencesSetInputSchema,
} from "../shared/actionReferences";
async function database() {
  const db = await getDb();
  if (!db)
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Database is unavailable. Please try again.",
    });
  return db;
}
export const actionReferencesRouter = router({
  search: protectedProcedure
    .input(actionReferencesSearchInputSchema)
    .query(async ({ ctx, input }) =>
      searchOwnedActionReferences(await database(), ctx.user.id, input)
    ),
  forRecord: protectedProcedure
    .input(actionReferencesRecordInputSchema)
    .query(async ({ ctx, input }) =>
      getOwnedActionReferences(await database(), ctx.user.id, input)
    ),
  set: protectedProcedure
    .input(actionReferencesSetInputSchema)
    .mutation(async ({ ctx, input }) =>
      setOwnedActionReferences(await database(), ctx.user.id, input)
    ),
});
