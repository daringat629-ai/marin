/** Чистая логика рейтинга — считается только на сервере. */
export function computeRating(ratings: number[]): { avg: number; count: number } {
  const valid = ratings.filter((r) => Number.isInteger(r) && r >= 1 && r <= 5);
  if (valid.length === 0) return { avg: 0, count: 0 };
  const sum = valid.reduce((a, b) => a + b, 0);
  return { avg: Math.round((sum / valid.length) * 100) / 100, count: valid.length };
}

export type ReviewCheckInput = {
  projectStatus: "ACTIVE" | "COMPLETED" | "CANCELLED";
  clientId: string;
  freelancerId: string;
  authorId: string;
  alreadyReviewed: boolean;
  rating: number;
};

/** Правила: только участники завершённого проекта, один отзыв, оценка 1..5. */
export function checkReviewAllowed(i: ReviewCheckInput): { ok: true; targetId: string } | { ok: false; error: string } {
  if (i.projectStatus !== "COMPLETED") return { ok: false, error: "PROJECT_NOT_COMPLETED" };
  const isClient = i.authorId === i.clientId;
  const isFreelancer = i.authorId === i.freelancerId;
  if (!isClient && !isFreelancer) return { ok: false, error: "NOT_PARTICIPANT" };
  if (i.clientId === i.freelancerId) return { ok: false, error: "SELF_REVIEW" };
  if (i.alreadyReviewed) return { ok: false, error: "ALREADY_REVIEWED" };
  if (!Number.isInteger(i.rating) || i.rating < 1 || i.rating > 5) return { ok: false, error: "BAD_RATING" };
  return { ok: true, targetId: isClient ? i.freelancerId : i.clientId };
}
