import mongoose from "mongoose";

/** Whether the database answers now, within two seconds. Why not goes to the log only. */
export async function databaseUp(timeoutMs = 2_000): Promise<boolean> {
  const db = mongoose.connection.readyState === 1 ? mongoose.connection.db : undefined;
  if (!db) return false;
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([db.command({ ping: 1 }), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`no answer in ${timeoutMs} ms`)), timeoutMs); })]);
    return true;
  } catch (error) {
    console.warn("[health] the database did not answer:", error instanceof Error ? error.message : error);
    return false;
  } finally { clearTimeout(timer); }
}
