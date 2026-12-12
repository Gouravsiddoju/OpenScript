import crypto from 'node:crypto';

const RESERVED_DOMAINS = ['example.com', 'studio.test', 'test.local'] as const;
const PASSWORD_MIN_LENGTH = 8;

interface GeneratedCredentials {
  email: string;
  password: string;
}

interface TestUser {
  email: string;
  password: string;
  displayName?: string;
}

/**
 * Generates a cryptographically secure random password that satisfies
 * the application's StrongPasswordSchema requirements:
 * - At least 8 characters
 * - At least one letter
 * - At least one number
 */
export function generateTestPassword(length = 16): string {
  if (length < PASSWORD_MIN_LENGTH) {
    throw new Error(`Password length must be at least ${PASSWORD_MIN_LENGTH}`);
  }

  const letters = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const numbers = '0123456789';
  const special = '!@#$%^&*';

  let password = '';

  password += letters[crypto.randomInt(letters.length)];
  password += numbers[crypto.randomInt(numbers.length)];

  const allChars = letters + numbers + special;
  for (let i = 2; i < length; i++) {
    password += allChars[crypto.randomInt(allChars.length)];
  }

  const passwordArray = password.split('');
  for (let i = passwordArray.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [passwordArray[i], passwordArray[j]] = [passwordArray[j], passwordArray[i]];
  }

  return passwordArray.join('');
}

/**
 * Generates a unique test email using reserved domains.
 * Uses crypto.randomUUID() for uniqueness to avoid collisions in parallel tests.
 */
export function generateTestEmail(prefix = 'test'): string {
  const uniqueId = crypto.randomUUID().slice(0, 8);
  const domain = RESERVED_DOMAINS[crypto.randomInt(RESERVED_DOMAINS.length)];
  return `${prefix}_${uniqueId}@${domain}`;
}

/**
 * Generates a complete set of test credentials (email + password).
 * The password is guaranteed to meet the application's validation requirements.
 */
export function generateTestCredentials(prefix = 'user'): GeneratedCredentials {
  return {
    email: generateTestEmail(prefix),
    password: generateTestPassword(),
  };
}

/**
 * Creates a test user object with credentials and optional display name.
 * Reuses the same password for registration and login flows.
 */
export function createTestUser(prefix = 'user', displayName?: string): TestUser {
  const { email, password } = generateTestCredentials(prefix);
  return {
    email,
    password,
    displayName: displayName || `Test User ${prefix}`,
  };
}

/**
 * Generates an intentionally incorrect password for negative authentication tests.
 * Guaranteed to be different from the provided correct password.
 */
export function generateIncorrectPassword(correctPassword: string): string {
  let wrongPassword: string;
  do {
    wrongPassword = generateTestPassword();
  } while (wrongPassword === correctPassword);
  return wrongPassword;
}

/**
 * Creates multiple test users with distinct credentials.
 * Useful for collaboration tests that need multiple participants.
 */
export function createTestUsers(count: number, basePrefix = 'user'): TestUser[] {
  return Array.from({ length: count }, (_, i) =>
    createTestUser(`${basePrefix}_${i + 1}`)
  );
}

/**
 * Creates a test user specifically for password reset flow tests.
 * Returns both the initial password and a new password for the reset.
 */
export function createPasswordResetTestUser(prefix = 'reset'): {
  initialCredentials: TestUser;
  newPassword: string;
} {
  const initialCredentials = createTestUser(prefix);
  const newPassword = generateTestPassword();

  return { initialCredentials, newPassword };
}

/**
 * Creates admin test credentials with stronger password.
 * Used for admin-phase tests that require specific password patterns.
 */
export function createAdminTestCredentials(prefix = 'admin'): TestUser {
  const password = `Admin${generateTestPassword(12)}`;
  return {
    email: generateTestEmail(prefix),
    password,
    displayName: `Admin ${prefix}`,
  };
}

export const TestCredentialUtils = {
  generateTestPassword,
  generateTestEmail,
  generateTestCredentials,
  createTestUser,
  createTestUsers,
  generateIncorrectPassword,
  createPasswordResetTestUser,
  createAdminTestCredentials,
};