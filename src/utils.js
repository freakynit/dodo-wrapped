import axios from 'axios';

/**
 * Executes an axios request with exponential backoff retries.
 * @param {Function} requestFn - A function that returns an axios promise.
 * @param {number} maxTries - Maximum number of attempts.
 */
export const withRetry = async (requestFn, maxTries = 3) => {
  let attempt = 0;

  const execute = async () => {
    try {
      return await requestFn();
    } catch (error) {
      attempt++;
      const status = error.response?.status;
      
      // Determine if error is retryable: 499 or any 5xx
      const isRetryable = status === 499 || (status >= 500 && status <= 599);

      if (attempt < maxTries && isRetryable) {
        // Exponential backoff: 1s, 2s, 4s...
        const delay = Math.pow(2, attempt - 1) * 1000;
        console.warn(`Attempt ${attempt} failed (Status: ${status}). Retrying in ${delay}ms...`);
        
        await new Promise(resolve => setTimeout(resolve, delay));
        return execute();
      }

      throw error; // Re-throw if max tries reached or not retryable
    }
  };

  return execute();
};
