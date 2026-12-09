import { HttpContextToken, HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, throwError } from 'rxjs';
import { SessionStore } from '../session/session-store';
import { ApiFailure } from './api-failure';

/** O cabeçalho que prova ao servidor que o pedido saiu deste app, não de outro site (CSRF; rule 05 item 26). */
const CSRF_HEADER = 'X-Devaneio';

/** A mesa de quem faz a chamada: o interceptor põe o token dela no `Authorization` (nunca em URL). */
export const TABLE = new HttpContextToken<string | null>(() => null);

export const apiInterceptor: HttpInterceptorFn = (request, next) => {
  const tableId = request.context.get(TABLE);
  const token = tableId === null ? null : inject(SessionStore).tokenOf(tableId);
  // Quem muda algo leva o cabeçalho próprio: o cookie da conta vai sozinho, e o servidor só o aceita com ele.
  const headers: Record<string, string> = request.method === 'GET' ? {} : { [CSRF_HEADER]: '1' };
  if (token !== null) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  const authorized = request.clone({ setHeaders: headers });
  return next(authorized).pipe(
    catchError((error: unknown) =>
      throwError(() => (error instanceof HttpErrorResponse ? ApiFailure.from(error) : error)),
    ),
  );
};
