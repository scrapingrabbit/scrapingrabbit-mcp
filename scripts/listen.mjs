/** Starts a test's local server on a free port, so two test runs on one computer do not disturb each other. Returns its address. */
export async function listen(server) {
  await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${server.address().port}`;
}
