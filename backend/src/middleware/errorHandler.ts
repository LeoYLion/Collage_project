import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';

export class AppError extends Error {
  public readonly statusCode: number;

  constructor(statusCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
    this.name = 'AppError';
  }
}

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({ error: err.message });
    return;
  }

  if (err instanceof ZodError) {
    res.status(400).json({
      error: 'Validation failed',
      details: err.errors.map((e) => ({ path: e.path.join('.'), message: e.message })),
    });
    return;
  }

  const pgCode = (err as { code?: string } | null)?.code;
  const message = err instanceof Error ? err.message : 'Internal server error';
  if (message.includes('UNIQUE constraint failed') || pgCode === '23505') {
    res.status(409).json({ error: 'A record with these unique details already exists' });
    return;
  }
  if (message.includes('FOREIGN KEY constraint failed') || pgCode === '23503') {
    res.status(400).json({ error: 'Referenced record does not exist' });
    return;
  }

  if (process.env.NODE_ENV !== 'test') {
    console.error('[SmartAttend Error]', err);
  }
  res.status(500).json({ error: 'Internal server error' });
}
