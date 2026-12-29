import { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { ResilientStore } from '../services/store.service';
import { requireProjectAccess, authenticateToken } from '../plugins/auth.middleware';
import { EmailService } from '../services/email.service';

const AddCollaboratorSchema = z.object({
  email: z.string().email(),
  role: z.enum(['co-writer', 'commenter', 'reader']).default('co-writer'),
  invitedBy: z.string().uuid().optional(),
  documentId: z.string().optional(),
  projectName: z.string().optional(),
});

const UpdateRoleSchema = z.object({
  role: z.enum(['co-writer', 'commenter', 'reader']),
});

export const collaboratorRoutes: FastifyPluginAsync = async (server) => {
  // List project collaborators (Protected)
  server.get<{ Params: { id: string } }>('/api/v1/projects/:id/collaborators', {
    preHandler: [requireProjectAccess()],
  }, async (request) => {
    const { id } = request.params;
    const members = await ResilientStore.listCollaborators(id);
    return {
      collaborators: members,
      currentUserRole: request.userRole || 'reader',
    };
  });

  // Join project via share link (Protected; cannot self-assign 'owner')
  server.post<{ Params: { id: string }; Body?: { role?: 'co-writer' | 'commenter' | 'reader' } }>('/api/v1/projects/:id/join', {
    preHandler: [authenticateToken],
  }, async (request, reply) => {
    const { id } = request.params;
    // Prevent privilege escalation: only honor an invited role if a pending invitation
    // exists for this email. Otherwise default to a read+comment (commenter) role.
    const members = await ResilientStore.listCollaborators(id);
    const pendingInvite = members.find(
      (m: any) => (m.email || '').toLowerCase().trim() === request.user!.email.toLowerCase().trim() &&
        (m.status === 'pending' || !m.userId)
    );
    const rawRole = request.body?.role;
    const requestedRole = pendingInvite
      ? (pendingInvite.role === 'co-writer' || pendingInvite.role === 'commenter' || pendingInvite.role === 'reader'
          ? pendingInvite.role
          : 'commenter')
      : 'commenter';
    const result = await ResilientStore.joinProject(
      id,
      request.user!.id,
      request.user!.email,
      request.user!.displayName,
      requestedRole
    );
    if (!result.success) {
      return reply.status(404).send({ error: result.error || 'Project not found' });
    }
    return reply.status(200).send({
      success: true,
      role: result.role,
      project: result.project,
      isNewJoin: result.isNewJoin,
      message: result.isNewJoin
        ? 'Welcome! You have joined this screenplay as a collaborator.'
        : 'Access verified.',
    });
  });

  // Add / invite collaborator to project (Owner only)
  server.post<{ Params: { id: string } }>('/api/v1/projects/:id/collaborators', {
    preHandler: [requireProjectAccess(['owner'])],
  }, async (request, reply) => {
    const settings = await ResilientStore.getAllSystemSettings();
    if (!settings.enable_realtime_collab) {
      return reply.status(403).send({ error: 'Realtime collaboration and share invites are currently disabled by studio administrator.' });
    }

    const { id } = request.params;
    const parseResult = AddCollaboratorSchema.safeParse(request.body);
    if (!parseResult.success) {
      return reply.status(400).send({ error: 'Validation failed', details: parseResult.error.flatten() });
    }

    const { email, role, invitedBy, documentId, projectName: passedProjectName } = parseResult.data;
    const { collaborator, isDuplicate } = await ResilientStore.addCollaborator(id, email, role, invitedBy);

    const appUrl = process.env.APP_URL || 'https://dev-openscript.ssnpictures.in';
    const targetDocId = documentId || id;
    const inviteUrl = `${appUrl}/?doc=${targetDocId}&join=true`;

    // Two-way email notification in background
    (async () => {
      try {
        const project = await ResilientStore.getProject(id);
        const projectName = passedProjectName || project?.name || 'Screenplay Project';
        const inviterName = request.user?.displayName || 'Screenwriter';
        const inviterEmail = request.user?.email;

        // 1. Send invite email to the invited collaborator with direct document link
        await EmailService.sendInviteEmail(email, inviterName, projectName, role, inviteUrl);

        // 2. Send two-way confirmation email to the user who sent the invite
        if (inviterEmail && inviterEmail !== email) {
          await EmailService.sendInviteConfirmationEmail(inviterEmail, email, projectName, role);
        }
      } catch (err) {
        console.warn('[Collaborators] Failed to send two-way notification emails:', err);
      }
    })();

    return reply.status(201).send({
      collaborator,
      isDuplicate,
      inviteUrl,
      message: isDuplicate 
        ? `Invitation already exists for ${email}. Role updated to ${role}.`
        : `Invitation successfully dispatched to ${email}.`,
    });
  });

  // Resend invitation email (Owner only)
  server.post<{ Params: { id: string; userId: string } }>('/api/v1/projects/:id/collaborators/:userId/resend', {
    preHandler: [requireProjectAccess(['owner'])],
  }, async (request, reply) => {
    const settings = await ResilientStore.getAllSystemSettings();
    if (!settings.enable_realtime_collab) {
      return reply.status(403).send({ error: 'Realtime collaboration and share invites are currently disabled by studio administrator.' });
    }

    const { id, userId } = request.params;
    const members = await ResilientStore.listCollaborators(id);
    const member = members.find((m: any) => m.userId === userId || m.id === userId);

    if (!member) {
      return reply.status(404).send({ error: 'Collaborator not found' });
    }

    const project = await ResilientStore.getProject(id);
    const projectName = project?.name || 'Screenplay Project';
    const inviterName = request.user?.displayName || 'Screenwriter';

    const appUrl = process.env.APP_URL || 'https://dev-openscript.ssnpictures.in';
    const targetDocId = id;
    const targetUrl = targetDocId ? `${appUrl}/?doc=${targetDocId}` : appUrl;

    await EmailService.sendInviteEmail(member.email, inviterName, projectName, member.role, targetUrl);

    return { success: true, message: `Invitation resent to ${member.email}` };
  });

  // Update collaborator role (Protected: owner only)
  server.patch<{ Params: { id: string; userId: string } }>('/api/v1/projects/:id/collaborators/:userId', {
    preHandler: [requireProjectAccess(['owner'])],
  }, async (request, reply) => {
    const { id, userId } = request.params;
    const parseResult = UpdateRoleSchema.safeParse(request.body);
    if (!parseResult.success) {
      return reply.status(400).send({ error: 'Validation failed', details: parseResult.error.flatten() });
    }

    const updated = await ResilientStore.updateCollaboratorRole(id, userId, parseResult.data.role);
    if (!updated) {
      return reply.status(404).send({ error: 'Collaborator not found' });
    }

    return { success: true, collaborator: updated };
  });

  // Remove collaborator (Protected: owner only)
  server.delete<{ Params: { id: string; userId: string } }>('/api/v1/projects/:id/collaborators/:userId', {
    preHandler: [requireProjectAccess(['owner'])],
  }, async (request) => {
    const { id, userId } = request.params;
    await ResilientStore.removeCollaborator(id, userId);
    return { success: true };
  });
};
