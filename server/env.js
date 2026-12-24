import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Load variables from the project .env file if it exists.
const envPath = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '.env');
if (fs.existsSync(envPath)) {
  try {
    process.loadEnvFile(envPath);
  } catch (err) {
    console.warn(`Could not read .env: ${err.message}`);
  }
}
