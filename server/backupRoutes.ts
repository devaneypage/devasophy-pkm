import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { protectedProcedure, router } from "./_core/trpc";
import { getDb } from "./db";
import { exportBackup, previewBackup, restoreBackup } from "./backup";
import { MAX_BACKUP_BYTES } from "../shared/backup";

const payload = z
  .object({ json: z.string().min(1).max(MAX_BACKUP_BYTES) })
  .strict();
async function database() {
  const db = await getDb();
  if (!db)
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Database is unavailable. Please try again.",
    });
  return db;
}
export const backupRouter = router({
  export: protectedProcedure.query(async ({ ctx }) =>
    exportBackup(await database(), ctx.user.id)
  ),
  preview: protectedProcedure
    .input(payload)
    .mutation(async ({ ctx, input }) =>
      previewBackup(await database(), ctx.user.id, input.json)
    ),
  restore: protectedProcedure
    .input(
      payload.extend({
        checksum: z.string().regex(/^[a-f0-9]{64}$/),
        confirmed: z.literal(true),
      })
    )
    .mutation(async ({ ctx, input }) =>
      restoreBackup(await database(), ctx.user.id, input)
    ),
});
