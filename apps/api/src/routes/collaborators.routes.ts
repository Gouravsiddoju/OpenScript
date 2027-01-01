import { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { ResilientStore } from '../services/store.service';
import { TierGateService } from '../services/tierGate.service';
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
  server.post<{ Params: { id: string }; Body?: { role?: 'co-writer' | 'commenter' | 'reader'; shareToken?: string } }>('/api/v1/projects/:id/join', {
    preHandler: [authenticateToken],
  }, async (request, reply) => {
    const { id } = request.params;
    const shareToken = request.body?.shareToken;
    const result = await ResilientStore.joinProject(
      id,
      request.user!.id,
      request.user!.email,
      request.user!.displayName,
      'commenter',
      shareToken
    );
    if (!result.success) {
      const code = result.code || 'JOIN_FAILED';
      const status = code === 'FEEDBACK_SHARING_DISABLED' ? 403 : 403;
      return reply.status(status).send({ error: result.error || 'Access denied', code });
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
    if (role === 'co-writer') {
      const gate = await TierGateService.checkActiveCoWritingGate(id);
      if (!gate.allowed) {
        return reply.status(gate.status).send(gate.payload);
      }
    }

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

    if (parseResult.data.role === 'co-writer') {
      const gate = await TierGateService.checkActiveCoWritingGate(id);
      if (!gate.allowed) {
        return reply.status(gate.status).send(gate.payload);
      }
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
  }, async (request, reply) => {
    const { id, userId } = request.params;
    const project = await ResilientStore.getProject(id);
    if (project && project.ownerId === userId) {
      return reply.status(400).send({ error: 'Cannot remove the project owner' });
    }

    const removed = await ResilientStore.removeCollaborator(id, userId);
    if (!removed) {
      return reply.status(404).send({ error: 'Collaborator not found' });
    }

    return { success: true, removedUserId: userId };
  });

  // Enable feedback sharing (Owner only)
  server.post<{ Params: { id: string } }>('/api/v1/projects/:id/feedback-sharing/enable', {
    preHandler: [requireProjectAccess(['owner'])],
  }, async (request, reply) => {
    const result = await ResilientStore.enableFeedbackSharing(request.params.id, request.user!.id);
    if (!result.success) return reply.status(403).send({ error: result.error });
    return reply.status(200).send(result);
  });

  // Get feedback sharing status (Owner only)
  server.get<{ Params: { id: string } }>('/api/v1/projects/:id/feedback-sharing', {
    preHandler: [requireProjectAccess(['owner'])],
  }, async (request, reply) => {
    const result = await ResilientStore.getFeedbackSharingStatus(request.params.id, request.user!.id);
    if (!result.success) return reply.status(403).send({ error: result.error });
    return reply.status(200).send(result);
  });

  // Get current feedback link (Owner only)
  server.get<{ Params: { id: string } }>('/api/v1/projects/:id/feedback-sharing/link', {
    preHandler: [requireProjectAccess(['owner'])],
  }, async (request, reply) => {
    const result = await ResilientStore.getFeedbackLink(request.params.id, request.user!.id);
    if (!result.success) return reply.status(403).send({ error: result.error });
    return reply.status(200).send(result);
  });

  // Rotate feedback link (Owner only)
  server.post<{ Params: { id: string } }>('/api/v1/projects/:id/feedback-sharing/rotate', {
    preHandler: [requireProjectAccess(['owner'])],
  }, async (request, reply) => {
    const result = await ResilientStore.rotateFeedbackSharing(request.params.id, request.user!.id);
    if (!result.success) return reply.status(403).send({ error: result.error });
    return reply.status(200).send(result);
  });

  // Disable feedback sharing (Owner only)
  server.post<{ Params: { id: string } }>('/api/v1/projects/:id/feedback-sharing/disable', {
    preHandler: [requireProjectAccess(['owner'])],
  }, async (request, reply) => {
    const result = await ResilientStore.disableFeedbackSharing(request.params.id, request.user!.id);
    if (!result.success) return reply.status(403).send({ error: result.error });
    return reply.status(200).send(result);
  });
};
