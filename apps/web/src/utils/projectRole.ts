import { CollaboratorRole, CollaboratorRoleSchema } from '@openscript/screenplay-schema';

export interface VerifiedProjectRole {
  documentId: string;
  token: string;
  role: CollaboratorRole;
}

export function parseProjectRole(value: unknown): CollaboratorRole | null {
  const parsed = CollaboratorRoleSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export function resolveProjectRole(
  verified: VerifiedProjectRole | null,
  documentId: string,
  token: string,
): CollaboratorRole {
  return verified?.documentId === documentId && verified.token === token ? verified.role : 'reader';
}
