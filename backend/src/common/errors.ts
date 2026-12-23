import { ArgumentsHost, BadRequestException, Catch, ConflictException } from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import { QueryFailedError } from 'typeorm';

/** Same as Java IllegalArgumentException: 400 { message }. */
export const bad = (message: string) => new BadRequestException({ message });
/** Same as Java IllegalStateException: 409 { message }. */
export const conflict = (message: string) => new ConflictException({ message });

/** Turns database constraint errors, e.g. from two simultaneous saves, into readable messages. */
@Catch(QueryFailedError)
export class DatabaseErrorFilter extends BaseExceptionFilter {
  catch(error: QueryFailedError, host: ArgumentsHost) {
    const code = (error.driverError as { code?: string } | undefined)?.code;
    if (code === 'ER_DUP_ENTRY') return super.catch(conflict('A record with the same code or number already exists'), host);
    if (code === 'ER_DATA_TOO_LONG') return super.catch(bad('One of the text fields is too long'), host);
    if (code === 'ER_WARN_DATA_OUT_OF_RANGE') return super.catch(bad('One of the numbers is too large'), host);
    super.catch(error, host);
  }
}
