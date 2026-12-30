import { Server, onAuthenticatePayload, onLoadDocumentPayload, onStoreDocumentPayload } from '@hocuspocus/server';
import { CURRENT_TERMS_VERSION, isPlatformAdminRole } from '@openscript/screenplay-schema';
import * as Y from 'yjs';
export { Y };
import { ResilientStore } from '../services/store.service';
import { AuthService } from '../services/auth.service';

const SANDBOX_DOC_ID = '00000000-0000-0000-0000-000000000000';
const READ_ONLY_ROLES = new Set(['reader', 'commenter', 'guest']);
const SCREENPLAY_NODE_TYPES = new Set([
  'sceneHeading',
  'action',
  'character',
  'dialogue',
  'parenthetical',
  'transition',
  'shot',
  'dualDialogue',
]);

let activeCollabServer: Server | null = null;

export function getCollabTelemetry() {
  const srv = activeCollabServer as any;
  const activeWsConnections =
    srv && typeof srv.getConnectionsCount === 'function'
      ? Number(srv.getConnectionsCount()) || 0
      : 0;
  const activeWsRooms =
    srv && typeof srv.getDocumentsCount === 'function'
      ? Number(srv.getDocumentsCount()) || 0
      : srv && srv.documents && typeof srv.documents.size === 'number'
        ? srv.documents.size
        : 0;
  return {
    activeWsConnections,
    activeWsRooms,
  };
}

const COMMON_SCREENPLAY_ATTRIBUTES = ['revisionMark', 'revisionColor', 'pageBreak', 'actBreak'] as const;

function applyCanonicalBlockAttributes(element: Y.XmlElement, rawBlock: any): void {
  const attrs = rawBlock?.attrs || {};
  for (const name of COMMON_SCREENPLAY_ATTRIBUTES) {
    const value = attrs[name] ?? rawBlock?.[name];
    if (value !== undefined && value !== null) element.setAttribute(name, value);
  }
  const sceneId = attrs.sceneId ?? rawBlock?.sceneId;
  if (typeof sceneId === 'string' && sceneId.length > 0) {
    element.setAttribute('sceneId', sceneId);
  }
  const sceneNumber = attrs.sceneNumber ?? rawBlock?.sceneNumber;
  if (sceneNumber !== undefined && sceneNumber !== null) {
    element.setAttribute('sceneNumber', String(sceneNumber));
  }
}

function createTextBlockElement(type: string, text: unknown, rawBlock: any): Y.XmlElement {
  const element = new Y.XmlElement(type);
  applyCanonicalBlockAttributes(element, rawBlock);
  if (typeof text === 'string' && text.length > 0) {
    const textNode = new Y.XmlText();
    textNode.insert(0, text);
    element.insert(0, [textNode]);
  }
  return element;
}

function canonicalBlockToYXmlElement(rawBlock: any): Y.XmlElement {
  const dualDialogue = rawBlock?.dualDialogue;
  const hasDualDialogue =
    dualDialogue &&
    typeof dualDialogue === 'object' &&
    typeof dualDialogue.leftCharacter === 'string' &&
    typeof dualDialogue.leftDialogue === 'string' &&
    typeof dualDialogue.rightCharacter === 'string' &&
    typeof dualDialogue.rightDialogue === 'string';
  const requestedType = typeof rawBlock?.type === 'string' ? rawBlock.type : '';
  const nodeType =
    requestedType === 'dualDialogue'
      ? (hasDualDialogue ? 'dualDialogue' : 'action')
      : SCREENPLAY_NODE_TYPES.has(requestedType)
        ? requestedType
        : 'action';

  const element = new Y.XmlElement(nodeType);
  applyCanonicalBlockAttributes(element, rawBlock);

  if (nodeType === 'dualDialogue') {
    const nestedBlocks = [
      ['character', dualDialogue.leftCharacter],
      ['dialogue', dualDialogue.leftDialogue],
      ['character', dualDialogue.rightCharacter],
      ['dialogue', dualDialogue.rightDialogue],
    ] as const;
    nestedBlocks.forEach(([type, text], index) => {
      element.insert(index, [createTextBlockElement(type, text, {})]);
    });
  } else {
    const textContent = typeof rawBlock?.text === 'string' ? rawBlock.text : '';
    if (textContent.length > 0) {
      const textNode = new Y.XmlText();
      textNode.insert(0, textContent);
      element.insert(0, [textNode]);
    }
  }
  return element;
}

/**
 * Populates an empty server Y.Doc default XmlFragment deterministically from
 * canonical REST contentJson.content blocks when yjsState does not exist yet,
 * preventing concurrent clients from racing to seed the initial script.
 */
export function seedYdocFromCanonicalContent(ydoc: Y.Doc, content: unknown[]): boolean {
  if (!Array.isArray(content) || content.length === 0) return false;
  const fragment = ydoc.getXmlFragment('default');
  if (fragment.length > 0) return false;

  ydoc.transact(() => {
    const elements = content.map((rawBlock: any) => canonicalBlockToYXmlElement(rawBlock));
    fragment.insert(0, elements);
  });

  return true;
}

/**
 * Applies a promoted or rolled-back single-scene replacement directly into an active
 * Hocuspocus Y.Doc room (if loaded) so connected collaborators stay synchronized immediately.
 */
export async function syncSceneBlocksInActiveCollabRoom(
  documentId: string,
  sceneId: string,
  sceneBlocks: unknown[]
): Promise<boolean> {
  const srv: any = activeCollabServer;
  const activeDoc: Y.Doc | undefined = srv?.documents?.get?.(documentId);
  if (!activeDoc || !Array.isArray(sceneBlocks) || sceneBlocks.length === 0) return false;

  const fragment = activeDoc.getXmlFragment('default');
  let startIndex = -1;
  let endIndex = fragment.length;

  for (let i = 0; i < fragment.length; i++) {
    const item = fragment.get(i);
    if (item instanceof Y.XmlElement && item.nodeName === 'sceneHeading') {
      if (startIndex !== -1) {
        endIndex = i;
        break;
      }
      if (item.getAttribute('sceneId') === sceneId) {
        startIndex = i;
      }
    }
  }

  if (startIndex === -1) return false;

  activeDoc.transact(() => {
    fragment.delete(startIndex, endIndex - startIndex);
    fragment.insert(
      startIndex,
      sceneBlocks.map((rawBlock) => canonicalBlockToYXmlElement(rawBlock))
    );
  });

  const state = Y.encodeStateAsUpdate(activeDoc);
  await ResilientStore.saveYjsState(documentId, Buffer.from(state).toString('base64'));
  return true;
}

export async function syncCanonicalBlocksInActiveCollabRoom(documentId: string, blocks: unknown[]): Promise<boolean> {
  const activeDoc: Y.Doc | undefined = (activeCollabServer as any)?.documents?.get?.(documentId);
  if (!activeDoc) return false;
  const fragment = activeDoc.getXmlFragment('default');
  activeDoc.transact(() => {
    fragment.delete(0, fragment.length);
    fragment.insert(0, blocks.map(canonicalBlockToYXmlElement));
  });
  const state = Y.encodeStateAsUpdate(activeDoc);
  await ResilientStore.saveYjsState(documentId, Buffer.from(state).toString('base64'));
  return true;
}

export function createCollabServer(port = Number(process.env.COLLAB_PORT) || 3002) {
  const collabServer = new Server({
    port,
    address: '0.0.0.0',
    debounce: 2000,
    maxDebounce: 10000,
    quiet: process.env.NODE_ENV === 'test',

    async onAuthenticate(data: onAuthenticatePayload) {
      const settings = await ResilientStore.getAllSystemSettings();
      if (!settings.enable_realtime_collab) {
        throw new Error('Forbidden: Realtime collaboration is currently disabled by studio administrator.');
      }

      const { token, documentName } = data;
      const isSandbox = !documentName || documentName === SANDBOX_DOC_ID;

      if (!token || token === 'anonymous') {
        if (isSandbox) {
          if ((data as any).connectionConfig) {
            (data as any).connectionConfig.readOnly = true;
          }
          return { user: { token: 'anonymous', role: 'reader' } };
        }
        throw new Error('Unauthorized: Authentication required for collaborative document');
      }

      const tokenHash = AuthService.hashToken(token);
      const session = await ResilientStore.findSession(tokenHash);
      if (!session || new Date() > new Date(session.expiresAt)) {
        throw new Error('Unauthorized: Invalid or expired collaboration session');
      }

      const user = await ResilientStore.findUserById(session.userId);
      if (!user) {
        throw new Error('Unauthorized: User not found');
      }
      if (user.status === 'suspended') {
        throw new Error('Forbidden: Account suspended');
      }
      if (user.mustChangePassword) {
        throw new Error('Forbidden: Initial password setup required');
      }
      if (!isPlatformAdminRole(user.platformRole) && user.acceptedTermsVersion !== CURRENT_TERMS_VERSION) {
        throw new Error('Forbidden: Terms acceptance required');
      }

      let resolvedRole = 'co-writer';
      let resolvedCollabMode: 'revisions' | 'live' = 'revisions';
      if (documentName && documentName !== SANDBOX_DOC_ID) {
        const doc = await ResilientStore.getDocument(documentName);
        if (doc && ((doc as any).collabMode === 'live' || (doc as any).collabMode === 'revisions')) {
          resolvedCollabMode = (doc as any).collabMode;
        }
        const targetProjectId = doc?.projectId || documentName;
        if (targetProjectId !== SANDBOX_DOC_ID) {
          const proj = await ResilientStore.getProject(targetProjectId);
          if (doc || proj) {
            const access = await ResilientStore.checkProjectAccess(targetProjectId, user.id, user.email);
            if (!access.hasAccess) {
              throw new Error('Forbidden: Project membership required for collaborative access');
            }
            resolvedRole = access.role || 'reader';
          }
        }
      }

      const isReadOnlyInRevisionsMode = resolvedRole !== 'owner';
      if ((READ_ONLY_ROLES.has(resolvedRole) || isReadOnlyInRevisionsMode) && (data as any).connectionConfig) {
        (data as any).connectionConfig.readOnly = true;
      }

      return {
        user: {
          id: session.userId,
          email: user.email,
          displayName: user.displayName,
          role: resolvedRole,
          token,
        },
      };
    },

    async onLoadDocument(data: onLoadDocumentPayload) {
      const { documentName, document: ydoc } = data;
      try {
        const doc = await ResilientStore.getDocument(documentName);
        if (doc && (doc as any).yjsState) {
          const binary = Buffer.from((doc as any).yjsState, 'base64');
          Y.applyUpdate(ydoc, binary);
          console.log(`[CollabServer] Loaded Yjs state for doc ${documentName} (${binary.length} bytes)`);
        } else if (doc && Array.isArray((doc as any).contentJson?.content)) {
          seedYdocFromCanonicalContent(ydoc, (doc as any).contentJson.content);
        }
      } catch (err) {
        console.error(`[CollabServer] Error loading document ${documentName}:`, err);
      }
      return ydoc;
    },

    async onStoreDocument(data: onStoreDocumentPayload) {
      const { documentName, document: ydoc } = data;
      const ctxUser = (data as any).context?.user;
      if (ctxUser && (ctxUser.token === 'anonymous' || READ_ONLY_ROLES.has(ctxUser.role))) {
        throw new Error('Forbidden: Read-only or anonymous collaborators cannot persist document updates');
      }
      const existingDoc = await ResilientStore.getDocument(documentName);
      if (existingDoc && ctxUser?.role !== 'owner') {
        throw new Error('Forbidden: Canonical screenplay is read-only for co-writers in Revisions Mode');
      }

      try {
        const state = Y.encodeStateAsUpdate(ydoc);
        const base64 = Buffer.from(state).toString('base64');
        await ResilientStore.saveYjsState(documentName, base64);
        console.log(`[CollabServer] Persisted Yjs state for doc ${documentName} (${state.length} bytes)`);
      } catch (err) {
        console.error(`[CollabServer] Error storing document ${documentName}:`, err);
      }
    },
  });

  activeCollabServer = collabServer;
  return collabServer;
}
