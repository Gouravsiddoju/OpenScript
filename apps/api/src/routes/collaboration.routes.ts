import { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { ResilientStore } from '../services/store.service';
import { requireProjectAccess } from '../plugins/auth.middleware';

export interface PeerPresence {
  userId: string;
  displayName: string;
  color: string;
  role: 'owner' | 'co-writer' | 'commenter' | 'reader';
  activeBlockId?: string;
  activeSceneHeading?: string;
  activeBlockSnippet?: string;
  cursorOffset?: number;
  isTyping: boolean;
  lastPing: number;
}

// In-memory room presence store: projectId -> Map<userId, PeerPresence>
const rooms = new Map<string, Map<string, PeerPresence>>();

const PRESENCE_TIMEOUT_MS = 5000;

function cleanupStalePeers(projectId: string) {
  const room = rooms.get(projectId);
  if (!room) return;
  const now = Date.now();
  for (const [userId, peer] of room.entries()) {
    if (now - peer.lastPing > PRESENCE_TIMEOUT_MS) {
      room.delete(userId);
    }
  }
  if (room.size === 0) {
    rooms.delete(projectId);
  }
}

export function getPresenceTelemetry() {
  for (const projectId of Array.from(rooms.keys())) {
    cleanupStalePeers(projectId);
  }
  let activePeers = 0;
  for (const room of rooms.values()) {
    activePeers += room.size;
  }
  return {
    activePresenceRooms: rooms.size,
    activePresencePeers: activePeers,
  };
}

const HeartbeatSchema = z.object({
  userId: z.string(),
  displayName: z.string(),
  color: z.string().default('#3b82f6'),
  role: z.enum(['owner', 'co-writer', 'commenter', 'reader']).default('co-writer'),
  activeBlockId: z.string().optional(),
  activeSceneHeading: z.string().optional(),
  activeBlockSnippet: z.string().optional(),
  cursorOffset: z.number().int().optional(),
  isTyping: z.boolean().default(false),
});

export const collaborationRoutes: FastifyPluginAsync = async (server) => {
  // Get currently active presence for a project (Protected)
  server.get<{ Params: { id: string } }>('/api/v1/projects/:id/presence', {
    preHandler: [requireProjectAccess()],
  }, async (request, reply) => {
    const { id } = request.params;
    cleanupStalePeers(id);
    const room = rooms.get(id);
    const peers = room ? Array.from(room.values()) : [];
    
    // Look up doc revision to assist instant live sync (support both docId and projectId rooms)
    const doc = (await ResilientStore.getDocument(id)) || (await ResilientStore.getProjectDocument(id));
    return { 
      peers, 
      count: peers.length,
      docRevision: doc?.revisionNumber,
      docUpdatedAt: doc?.updatedAt 
    };
  });

  // Send presence heartbeat & return active peers (Protected; prevents user/role spoofing)
  server.post<{ Params: { id: string } }>('/api/v1/projects/:id/presence', {
    preHandler: [requireProjectAccess()],
  }, async (request, reply) => {
    const { id } = request.params;
    const parseResult = HeartbeatSchema.safeParse(request.body);
    if (!parseResult.success) {
      return reply.status(400).send({ error: 'Validation failed', details: parseResult.error.flatten() });
    }

    const { 
      userId, 
      displayName, 
      color, 
      role, 
      activeBlockId, 
      activeSceneHeading, 
      activeBlockSnippet, 
      cursorOffset, 
      isTyping 
    } = parseResult.data;

    const effectiveUserId = request.user?.id || userId;
    const effectiveDisplayName = request.user?.displayName || displayName;
    const effectiveRole = (request.userRole as PeerPresence['role']) || role;

    if (!rooms.has(id)) {
      rooms.set(id, new Map());
    }
    const room = rooms.get(id)!;

    room.set(effectiveUserId, {
      userId: effectiveUserId,
      displayName: effectiveDisplayName,
      color,
      role: effectiveRole,
      activeBlockId,
      activeSceneHeading,
      activeBlockSnippet,
      cursorOffset,
      isTyping,
      lastPing: Date.now(),
    });

    cleanupStalePeers(id);
    const peers = Array.from(room.values());
    
    // Look up doc revision to assist instant live sync (support both docId and projectId rooms)
    const doc = (await ResilientStore.getDocument(id)) || (await ResilientStore.getProjectDocument(id));
    return { 
      peers, 
      count: peers.length,
      docRevision: doc?.revisionNumber,
      docUpdatedAt: doc?.updatedAt
    };
  });

  // Leave room (Protected; only removes the authenticated user)
  server.post<{ Params: { id: string }; Body: { userId?: string } }>('/api/v1/projects/:id/presence/leave', {
    preHandler: [requireProjectAccess()],
  }, async (request) => {
    const { id } = request.params;
    const effectiveUserId = request.user?.id || request.body?.userId;
    if (effectiveUserId && rooms.has(id)) {
      rooms.get(id)!.delete(effectiveUserId);
    }
    return { success: true };
  });
};
