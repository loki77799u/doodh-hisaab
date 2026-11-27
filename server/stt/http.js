/** An Error carrying the HTTP status only (never the response body, which may echo request data). */
export function httpError(res) {
  const err = new Error(`http ${res.status}`);
  err.status = res.status;
  return err;
}
