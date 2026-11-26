const logger = require('../logger');

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

const retry = async (fn, maxAttempts = 3, delay = 1000, backoff = 2) => {
  let lastError;
  
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      
      if (attempt === maxAttempts) {
        logger.error(`All ${maxAttempts} retry attempts failed`);
        throw error;
      }
      
      const waitTime = delay * Math.pow(backoff, attempt - 1);
      logger.warn(`Attempt ${attempt} failed, retrying in ${waitTime}ms...`, error.message);
      await sleep(waitTime);
    }
  }
  
  throw lastError;
};

module.exports = retry;
