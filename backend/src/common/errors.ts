import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Response } from 'express';

export const bad = (message: string) => new HttpException(message, 400);
export const missing = () => new HttpException('No encontramos ese recurso.', 404);
export const forbidden = () => new HttpException('No tienes permiso para esta acción.', 403);
export const unauthorized = () => new HttpException('Tu sesión terminó. Vuelve a entrar.', 401);
export const unavailable = () =>
  new HttpException(
    'Los pagos no están disponibles en este momento. Consulta el estado antes de reintentar.',
    503,
  );

@Catch()
export class ApiErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger('ApiError');
  catch(error: unknown, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<Response>();
    let status = 500;
    let message = 'No se pudo completar la solicitud.';
    if (error instanceof HttpException) {
      status = error.getStatus();
      const body = error.getResponse();
      message = typeof body === 'string' ? body : String((body as { message?: unknown }).message ?? message);
    } else if (error && typeof error === 'object') {
      const e = error as { code?: string; type?: string; status?: number };
      if (e.type === 'entity.too.large') {
        status = 413;
        message = 'La solicitud es demasiado grande.';
      } else if (e.type === 'entity.parse.failed' || e.code?.startsWith('22')) {
        status = 400;
        message = 'Revisa los campos. Hay datos inválidos.';
      } else if (e.code?.startsWith('23')) {
        status = 409;
        message = 'Este registro ya existe o está en uso.';
      } else if (['40001', '40P01', '55P03', '57014'].includes(e.code ?? '')) {
        status = 503;
        message = 'La operación está ocupada. Reintenta con el mismo intento.';
      }
    }
    if (status === 500) {
      const reference = randomUUID();
      this.logger.error(
        `Unexpected failure reference=${reference} type=${error instanceof Error ? error.constructor.name : 'unknown'}`,
      );
      message += ` Referencia: ${reference}`;
    }
    response.status(status).json({ message });
  }
}
