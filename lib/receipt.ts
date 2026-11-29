// Закрытие задачи с номером квитанции (спека, F3; переходы T17–T21).
// Время закрытия (done_at) ставит база — триггер в 0005_task_receipt.sql.

export const RECEIPT_MAX = 64;
export const RECEIPT_REQUIRED = 'Без номера квитанции задачу не закрыть';

export type ReceiptCheck = {ok: true; value: string} | {ok: false; error: string};

export function checkReceipt(raw: string): ReceiptCheck {
  const value = raw.trim();
  if (!value) return {ok: false, error: RECEIPT_REQUIRED};
  if (value.length > RECEIPT_MAX) return {ok: false, error: `Номер квитанции — не длиннее ${RECEIPT_MAX} символов`};
  return {ok: true, value};
}

/** Поля для «Закрыть задачу» (T18). */
export const closePatch = (receipt: string) => ({receipt_no: receipt, status: 'Готово'});

/** Поля для «Вернуть в работу» (T21): номер очищается, цвет снова считается по сроку. */
export const reopenPatch = () => ({receipt_no: null, status: 'Новая'});
