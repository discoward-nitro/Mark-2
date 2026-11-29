/**
 * Helper script to generate a salted scrypt hash for OWNER_PASSCODE_HASH.
 * Usage: npm run hash-passcode
 */
import crypto from 'node:crypto';
import readline from 'node:readline';

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
});

rl.question('Enter your owner passcode (12+ characters): ', (passcode) => {
  rl.close();
  const trimmed = passcode.trim();
  if (trimmed.length < 12) {
    console.error('\nError: Passcode must be at least 12 characters long.');
    process.exit(1);
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(trimmed, salt, 64).toString('hex');
  console.log('\nAdd this line to your .env or hosting Secrets panel:\n');
  console.log(`OWNER_PASSCODE_HASH="scrypt$${salt}$${hash}"\n`);
});
