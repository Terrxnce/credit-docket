import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { MongoClient, MongoServerError } from "mongodb";
import { blankState, type State, ValidationError } from "./imports";

type Saved = { _id: string; revision: number; state: State };
type Backend = {
  read: (id: string) => Promise<Saved | null>;
  write: (doc: Saved, before: number | undefined) => Promise<boolean>;
};

const singleton = globalThis as typeof globalThis & { creditDb?: DatabaseSync; creditMongo?: Promise<MongoClient> };
const mongoUri = process.env.MONGODB_URI?.trim();
export const storageLabel = mongoUri ? "MongoDB" : "Local SQLite";

function sqlite(): Backend {
  if (!singleton.creditDb) {
    const directory = process.env.CREDIT_DATA_DIR || join(process.cwd(),".data");
    mkdirSync(directory,{recursive:true});
    singleton.creditDb = new DatabaseSync(join(directory,"credits.sqlite"));
    singleton.creditDb.exec("PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS workspaces (id TEXT PRIMARY KEY, revision INTEGER NOT NULL, state TEXT NOT NULL)");
  }
  const db = singleton.creditDb;
  return {
    async read(id) {
      const data = db.prepare("SELECT revision,state FROM workspaces WHERE id=?").get(id) as {revision:number;state:string}|undefined;
      return data ? {_id:id,revision:data.revision,state:JSON.parse(data.state)} : null;
    },
    async write(doc,before) {
      const serialized = JSON.stringify(doc.state);
      const write = before === undefined
        ? db.prepare("INSERT OR IGNORE INTO workspaces VALUES(?,?,?)").run(doc._id,doc.revision,serialized)
        : db.prepare("UPDATE workspaces SET revision=?,state=? WHERE id=? AND revision=?").run(doc.revision,serialized,doc._id,before);
      return Number(write.changes) === 1;
    },
  };
}

async function backend(): Promise<Backend> {
  if (!mongoUri) return sqlite();
  singleton.creditMongo ??= new MongoClient(mongoUri,{serverSelectionTimeoutMS:5000}).connect().catch(error => {
    delete singleton.creditMongo;
    throw error;
  });
  const collection = (await singleton.creditMongo).db(process.env.MONGODB_DATABASE || "credit_reconciliation").collection<Saved>("workspaces");
  return {
    read:id=>collection.findOne({_id:id}),
    async write(doc,before) {
      if (before !== undefined) return (await collection.replaceOne({_id:doc._id,revision:before},doc)).matchedCount === 1;
      try {
        await collection.insertOne(doc);
        return true;
      } catch (error) {
        if (error instanceof MongoServerError && error.code === 11000) return false;
        throw error;
      }
    },
  };
}

export async function readWorkspace(id: string, initial: () => State = blankState) {
  return (await (await backend()).read(id))?.state ?? initial();
}

export async function updateWorkspace<T>(id: string, initial: () => State, apply: (state: State) => {state: State; result:T}) {
  const db = await backend();
  for (let attempt=0;attempt<5;attempt++) {
    const before = await db.read(id);
    const {state,result} = apply(before?.state ?? initial());
    if (Buffer.byteLength(JSON.stringify(state)) > 8_000_000) throw new ValidationError("The workspace reached its 8 MB data limit.",413);
    if (await db.write({_id:id,revision:(before?.revision ?? 0)+1,state},before?.revision)) return {state,result};
  }
  throw new ValidationError("Another update is in progress. Retry this action.",409);
}
