import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Request, Response } from 'express';

@Catch()
export class GlobalHttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(GlobalHttpExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const request = ctx.getRequest<Request & { requestId?: string }>();
    const response = ctx.getResponse<Response>();

    let statusCode = HttpStatus.INTERNAL_SERVER_ERROR;
    let message: string | string[] = 'เกิดข้อผิดพลาดภายในระบบ กรุณาลองใหม่อีกครั้ง';

    if (exception instanceof HttpException) {
      statusCode = exception.getStatus();
      const resBody = exception.getResponse();
      if (typeof resBody === 'string') {
        message = resBody;
      } else if (
        typeof resBody === 'object' &&
        resBody !== null &&
        'message' in resBody
      ) {
        message = (resBody as { message: string | string[] }).message;
      } else {
        message = exception.message;
      }
    } else if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      if (exception.code === 'P2002') {
        statusCode = HttpStatus.CONFLICT;
        message = 'ข้อมูลซ้ำกับที่มีอยู่แล้วในระบบ ไม่สามารถบันทึกซ้ำได้';
      } else if (exception.code === 'P2003') {
        statusCode = HttpStatus.BAD_REQUEST;
        message = 'ข้อมูลอ้างอิงไม่ถูกต้องหรือไม่พบรายการที่เชื่อมโยง';
      } else if (exception.code === 'P2025') {
        statusCode = HttpStatus.NOT_FOUND;
        message = 'ไม่พบข้อมูลที่ต้องการดำเนินการในระบบ';
      } else {
        this.logger.error(
          JSON.stringify({
            event: 'PRISMA_KNOWN_ERROR',
            code: exception.code,
            requestId: request.requestId ?? null,
            method: request.method,
            path: request.originalUrl,
          }),
        );
      }
    } else {
      this.logger.error(
        JSON.stringify({
          event: 'UNHANDLED_EXCEPTION',
          requestId: request.requestId ?? null,
          method: request.method,
          path: request.originalUrl,
          error:
            exception instanceof Error ? exception.message : String(exception),
        }),
      );
    }

    response.status(statusCode).json({
      statusCode,
      message,
      path: request.originalUrl,
      timestamp: new Date().toISOString(),
      requestId: request.requestId ?? null,
    });
  }
}
