import type { DiaryEntryInput } from "@/lib/validations/schemas";
import { submitDiary } from "./write-queue";

type Operation = { id: string; sequence: number };

export function saveDiaryEntry(payload: DiaryEntryInput, operation: Operation) {
  return submitDiary({ kind: "diary-upsert", payload }, operation);
}

export function deleteDiaryEntry(id: string, operation: Operation) {
  return submitDiary({ kind: "diary-delete", payload: { id } }, operation);
}
