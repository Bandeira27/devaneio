import { HttpErrorResponse, HttpResponse } from '@angular/common/http';
import { Observable, of, throwError } from 'rxjs';
import { delay } from 'rxjs/operators';

/** Recusa como o servidor recusa: o corpo `{error: {code, message}}` que o app sabe ler. */
export function fail(status: number, detail: string, code = 'fake'): Observable<never> {
  return throwError(
    () =>
      new HttpErrorResponse({
        status,
        statusText: detail,
        error: { error: { code, message: detail } },
      }),
  );
}

/** Uma resposta que só sai depois de `ms` (zero é já), como a rede. */
export function reply<T>(body: T, ms = 0): Observable<HttpResponse<T>> {
  const response = of(new HttpResponse({ status: 200, body }));
  return ms > 0 ? response.pipe(delay(ms)) : response;
}
