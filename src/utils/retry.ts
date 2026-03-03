export async function withRetry<T>(
  fn: () => Promise<T>,
  attempts = 3,
  baseDelayMs = 250
): Promise<T> {
  let lastError: unknown;

  for (let i = 0; i < attempts; i += 1) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      if (i < attempts - 1) {
        const sleep = baseDelayMs * 2 ** i;
        await new Promise((resolve) => setTimeout(resolve, sleep));
      }
    }
  }

  throw lastError;
}
