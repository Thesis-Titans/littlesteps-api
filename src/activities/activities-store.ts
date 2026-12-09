import { getApps, initializeApp } from "firebase-admin/app";
import { FieldPath, getFirestore } from "firebase-admin/firestore";
import { stripUndefined } from "../strip-undefined.js";
import type { PlansListFilter, StoredPlan } from "./types.js";

export type CreatePlanResult = {
  plan: StoredPlan;
  created: boolean;
};

/** Thrown when updating a plan would create a duplicate non-skipped entry on the same date. */
export class DuplicatePlanError extends Error {
  constructor() {
    super("A plan for this activity already exists on the selected date.");
    this.name = "DuplicatePlanError";
  }
}

export interface PlansStore {
  list(uid: string, childId: string, filter?: PlansListFilter): Promise<StoredPlan[]>;
  get(uid: string, childId: string, planId: string): Promise<StoredPlan | null>;
  create(uid: string, childId: string, plan: StoredPlan): Promise<CreatePlanResult>;
  update(uid: string, childId: string, planId: string, fn: (current: StoredPlan) => StoredPlan): Promise<StoredPlan | null>;
  delete(uid: string, childId: string, planId: string): Promise<boolean>;
  deleteAllForChild?(uid: string, childId: string): Promise<void>;
}

const ownedBy = (uid: string, childId: string, plan: StoredPlan | undefined): StoredPlan | null =>
  plan && plan.caregiverId === uid && plan.childId === childId ? plan : null;

export const PLANS_LIST_LIMIT = 100;

export function createFirestorePlansStore(): PlansStore {
  if (getApps().length === 0) initializeApp();
  const col = (uid: string, childId: string) =>
    getFirestore()
      .collection("caregivers")
      .doc(uid)
      .collection("children")
      .doc(childId)
      .collection("plans");

  return {
    async list(uid, childId, filter) {
      let query: FirebaseFirestore.Query = col(uid, childId);
      if (filter?.date) {
        query = query.where("scheduledDate", "==", filter.date);
      } else {
        if (filter?.fromDate) {
          query = query.where("scheduledDate", ">=", filter.fromDate);
        }
        if (filter?.toDate) {
          query = query.where("scheduledDate", "<=", filter.toDate);
        }
      }
      if (filter?.status) {
        query = query.where("status", "==", filter.status);
      }
      const snap = await query.orderBy("scheduledDate").orderBy(FieldPath.documentId()).limit(PLANS_LIST_LIMIT).get();
      return snap.docs
        .map((d) => ownedBy(uid, childId, d.data() as StoredPlan))
        .filter((p): p is StoredPlan => p !== null);
    },
    async get(uid, childId, planId) {
      const snap = await col(uid, childId).doc(planId).get();
      return snap.exists ? ownedBy(uid, childId, snap.data() as StoredPlan) : null;
    },
    async create(uid, childId, plan) {
      const plansCol = col(uid, childId);
      const duplicateQuery = plansCol
        .where("scheduledDate", "==", plan.scheduledDate)
        .where("activityId", "==", plan.activityId);

      return getFirestore().runTransaction(async (tx) => {
        const snap = await tx.get(duplicateQuery);
        const existing = snap.docs
          .map((d) => ownedBy(uid, childId, d.data() as StoredPlan))
          .find((p): p is StoredPlan => p !== null && p.status !== "skipped");

        if (existing) {
          return { plan: existing, created: false };
        }

        tx.set(plansCol.doc(plan.id), stripUndefined(plan));
        return { plan, created: true };
      });
    },
    async update(uid, childId, planId, fn) {
      const plansCol = col(uid, childId);
      const ref = plansCol.doc(planId);
      return getFirestore().runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        const current = snap.exists ? ownedBy(uid, childId, snap.data() as StoredPlan) : null;
        if (!current) return null;
        const next = fn(current);

        if (
          next.status !== "skipped" &&
          (next.scheduledDate !== current.scheduledDate ||
            next.activityId !== current.activityId ||
            current.status === "skipped")
        ) {
          const duplicateQuery = plansCol
            .where("scheduledDate", "==", next.scheduledDate)
            .where("activityId", "==", next.activityId);
          const duplicateSnap = await tx.get(duplicateQuery);
          const conflict = duplicateSnap.docs
            .map((d) => ownedBy(uid, childId, d.data() as StoredPlan))
            .find((p): p is StoredPlan => p !== null && p.id !== planId && p.status !== "skipped");
          if (conflict) {
            throw new DuplicatePlanError();
          }
        }

        tx.set(ref, stripUndefined(next));
        return next;
      });
    },
    async delete(uid, childId, planId) {
      const ref = col(uid, childId).doc(planId);
      return getFirestore().runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        const current = snap.exists ? ownedBy(uid, childId, snap.data() as StoredPlan) : null;
        if (!current) return false;
        tx.delete(ref);
        return true;
      });
    }
  };
}

export function createMemoryPlansStore(): PlansStore & { data: Map<string, StoredPlan> } {
  const data = new Map<string, StoredPlan>(); // key: `${uid}/${childId}/${planId}`

  return {
    data,
    async list(uid, childId, filter) {
      return [...data.entries()]
        .filter(([k]) => k.startsWith(`${uid}/${childId}/`))
        .map(([, v]) => ownedBy(uid, childId, v))
        .filter((p): p is StoredPlan => p !== null)
        .filter((p) => (filter?.date ? p.scheduledDate === filter.date : true))
        .filter((p) => (!filter?.date && filter?.fromDate ? p.scheduledDate >= filter.fromDate : true))
        .filter((p) => (!filter?.date && filter?.toDate ? p.scheduledDate <= filter.toDate : true))
        .filter((p) => (filter?.status ? p.status === filter.status : true))
        .sort((a, b) =>
          a.scheduledDate.localeCompare(b.scheduledDate) ||
          a.id.localeCompare(b.id)
        )
        .slice(0, PLANS_LIST_LIMIT);
    },
    async get(uid, childId, planId) {
      return ownedBy(uid, childId, data.get(`${uid}/${childId}/${planId}`));
    },
    async create(uid, childId, plan) {
      const prefix = `${uid}/${childId}/`;
      for (const [k, existingRaw] of data.entries()) {
        if (!k.startsWith(prefix)) continue;
        const existing = ownedBy(uid, childId, existingRaw);
        if (
          existing &&
          existing.scheduledDate === plan.scheduledDate &&
          existing.activityId === plan.activityId &&
          existing.status !== "skipped"
        ) {
          return { plan: { ...existing }, created: false };
        }
      }

      data.set(`${prefix}${plan.id}`, { ...plan });
      return { plan: { ...plan }, created: true };
    },
    async update(uid, childId, planId, fn) {
      const prefix = `${uid}/${childId}/`;
      const current = ownedBy(uid, childId, data.get(`${prefix}${planId}`));
      if (!current) return null;
      const next = fn(current);

      if (
        next.status !== "skipped" &&
        (next.scheduledDate !== current.scheduledDate ||
          next.activityId !== current.activityId ||
          current.status === "skipped")
      ) {
        for (const [k, existingRaw] of data.entries()) {
          if (!k.startsWith(prefix)) continue;
          const existing = ownedBy(uid, childId, existingRaw);
          if (
            existing &&
            existing.id !== planId &&
            existing.scheduledDate === next.scheduledDate &&
            existing.activityId === next.activityId &&
            existing.status !== "skipped"
          ) {
            throw new DuplicatePlanError();
          }
        }
      }

      data.set(`${prefix}${planId}`, { ...next });
      return next;
    },
    async delete(uid, childId, planId) {
      const current = ownedBy(uid, childId, data.get(`${uid}/${childId}/${planId}`));
      if (!current) return false;
      data.delete(`${uid}/${childId}/${planId}`);
      return true;
    },
    async deleteAllForChild(uid, childId) {
      for (const k of data.keys()) {
        if (k.startsWith(`${uid}/${childId}/`)) data.delete(k);
      }
    }
  };
}
