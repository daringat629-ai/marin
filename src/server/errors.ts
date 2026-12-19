export class AppError extends Error {
  constructor(public code: string, public status = 400) {
    super(code);
  }
}
export const notFound = () => new AppError("NOT_FOUND", 404);
export const forbidden = () => new AppError("FORBIDDEN", 403);
