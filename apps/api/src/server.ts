import Fastify from 'fastify';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';

interface ContentSecurityPolicyOptions {
  directives?: Record<string, readonly string[] | null>;
  reportOnly?: boolean;
}

import { authRoutes } from './routes/auth.routes';
import { projectRoutes } from './routes/projects.routes';
import { documentRoutes } from './routes/documents.routes';
import { reportRoutes } from './routes/reports.routes';
import { collaboratorRoutes } from './routes/collaborators.routes';
import { noteRoutes } from './routes/notes.routes';
import { collaborationRoutes } from './routes/collaboration.routes';
import { storageRoutes } from './routes/storage.routes';
import { adminRoutes } from './routes/admin.routes';
import { sceneRevisionRoutes } from './routes/scene-revisions.routes';
import { workingCopyRoutes } from './routes/working-copy.routes';
import { sceneLeaseRoutes } from './routes/scene-leases.routes';
import { patRoutes } from './routes/pat.routes';
import { mcpRoutes } from './routes/mcp.routes';
import { aiRoutes } from './routes/ai.routes';
import { CloudStorageService } from './services/cloudStorage.service';
import { getCachedSchemaHealth } from './services/schemaGuard.service';
import { getAppVersionManifest } from './utils/appVersion';
import { getValidatedCorsOrigins } from './utils/cors';

const API_CSP: ContentSecurityPolicyOptions = {
  directives: {
    defaultSrc: ["'none'"],
    frameAncestors: ["'none'"],
    baseUri: ["'none'"],
    formAction: ["'none'"],
  },
};

const SWAGGER_CSP: ContentSecurityPolicyOptions = {
  directives: {
    defaultSrc: ["'self'"],
    scriptSrc: ["'self'", "'unsafe-inline'"],
    styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
    fontSrc: ["'self'", 'https://fonts.gstatic.com'],
    imgSrc: ["'self'", 'data:'],
    connectSrc: ["'self'"],
    frameAncestors: ["'none'"],
    baseUri: ["'self'"],
    formAction: ["'self'"],
  },
};

export function buildServer() {
  CloudStorageService.initialize();

  const server = Fastify({
    logger: true,
  });

  const corsOrigins = getValidatedCorsOrigins(process.env.CORS_ORIGIN);

  server.register(cors, {
    origin: corsOrigins,
    credentials: true,
  });

  // Documentation enablement: enabled in non-production or explicitly via ENABLE_API_DOCS=true
  const enableApiDocs =
    process.env.NODE_ENV !== 'production' || process.env.ENABLE_API_DOCS === 'true';

  // Register Helmet with restrictive CSP as default (for API routes)
  // Swagger UI routes will override with more permissive CSP via onRoute hook
  server.register(helmet, {
    contentSecurityPolicy: API_CSP,
    crossOriginEmbedderPolicy: false,
    crossOriginResourcePolicy: { policy: 'same-origin' },
    crossOriginOpenerPolicy: { policy: 'same-origin' },
    originAgentCluster: true,
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    xContentTypeOptions: true,
    xFrameOptions: { action: 'deny' },
    xDnsPrefetchControl: { allow: false },
    xDownloadOptions: true,
    xPermittedCrossDomainPolicies: { permittedPolicies: 'none' },
  });

  // Override CSP for Swagger UI routes (/docs/*) when docs are enabled
  if (enableApiDocs) {
    server.addHook('onRoute', (routeOptions) => {
      if (routeOptions.url?.startsWith('/docs')) {
        routeOptions.helmet = {
          contentSecurityPolicy: SWAGGER_CSP,
        };
      }
    });
  }

  // Anti-crawler and strict security headers (prevent search engine leaks)
  server.addHook('onSend', async (_request, reply) => {
    reply.header('X-Robots-Tag', 'noindex, nofollow, noarchive, nosnippet');
    // Ensure frame-ancestors is explicitly set via CSP (already in helmet config)
    // X-Frame-Options is set by helmet above
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Referrer-Policy', 'strict-origin-when-cross-origin');
  });

  if (enableApiDocs) {
    // Swagger OpenAPI Specification
    server.register(swagger, {
      openapi: {
        info: {
          title: 'OpenScript Studio API',
          description: 'Self-hosted screenplay writing & film pre-production studio API (Fastify, PostgreSQL, Drizzle)',
          version: '0.2.0',
        },
        servers: [
          { url: 'http://localhost:3000', description: 'Local Backend' },
          { url: 'https://dev-openscript.ssnpictures.in', description: 'Dev Staging Environment' },
          { url: 'https://openscript.ssnpictures.in', description: 'Production Environment' },
        ],
        tags: [
          { name: 'Health', description: 'Service health status' },
          { name: 'Projects', description: 'Screenplay project workspaces' },
          { name: 'Documents', description: 'Screenplay canonical AST & revisions' },
          { name: 'Notes', description: 'ScriptNotes & threaded feedback' },
          { name: 'Collaborators', description: 'Team sharing & granular role permissions' },
          { name: 'Presence', description: 'Real-time co-writing presence' },
          { name: 'Reports', description: 'DOOD scheduling, cast & location breakdowns' },
        ],
      },
    });

    // Interactive Swagger UI at /docs
    server.register(swaggerUi, {
      routePrefix: '/docs',
      uiConfig: {
        docExpansion: 'list',
        deepLinking: true,
      },
      staticCSP: false,
    });

    // Alias /documentation to /docs
    server.get('/documentation', {
      helmet: {
        contentSecurityPolicy: SWAGGER_CSP,
      },
    }, async (request, reply) => {
      return reply.redirect('/docs');
    });

    // Root discovery endpoint (verbose with endpoints)
    server.get('/', async () => {
      return {
        service: 'OpenScript Studio API',
        version: '0.2.0',
        status: 'online',
        swaggerUrl: 'http://localhost:3000/docs',
        studioUiUrl: 'http://localhost:5173',
        endpoints: {
          docs: '/docs',
          health: '/api/v1/health',
          projects: '/api/v1/projects',
          documents: '/api/v1/documents/:id',
          notes: '/api/v1/documents/:id/notes',
          collaborators: '/api/v1/projects/:id/collaborators',
          presence: '/api/v1/projects/:id/presence',
          castReport: '/api/v1/documents/:id/reports/speaking-cast',
          locationReport: '/api/v1/documents/:id/reports/locations',
        },
      };
    });
  } else {
    // Minimal production root endpoint - no internal route exposure
    server.get('/', async () => {
      return {
        service: 'OpenScript Studio API',
        status: 'online',
      };
    });

    // Ensure docs endpoints return 404 when disabled
    server.get('/docs', async (_request, reply) => {
      return reply.code(404).send({ error: 'Not Found' });
    });
    server.get('/docs/', async (_request, reply) => {
      return reply.code(404).send({ error: 'Not Found' });
    });
    server.get('/documentation', async (_request, reply) => {
      return reply.code(404).send({ error: 'Not Found' });
    });
  }

  // Collaboration WebSocket health / probe route
  server.get('/api/collaboration', async () => {
    return {
      status: 'websocket_ready',
      service: 'openscript-collaboration',
      protocol: 'yjs-hocuspocus',
      timestamp: new Date().toISOString(),
    };
  });

  // Health check endpoint
  server.get('/api/v1/health', {
    schema: {
      description: 'API health check endpoint',
      tags: ['Health'],
      response: {
        200: {
          type: 'object',
          additionalProperties: false,
          properties: {
            status: { type: 'string' },
            service: { type: 'string' },
            version: { type: 'string' },
            storage: {
              type: 'object',
              additionalProperties: false,
              properties: {
                status: { type: 'string', enum: ['connected', 'local'] },
              },
              required: ['status'],
            },
            databaseSchema: {
              type: 'object',
              additionalProperties: false,
              properties: {
                status: { type: 'string', enum: ['ok', 'drift', 'offline'] },
                missingCount: { type: 'integer' },
              },
              required: ['status', 'missingCount'],
            },
            timestamp: { type: 'string' },
          },
        },
      },
    },
  }, async () => {
    const storageStatus = CloudStorageService.getStatus();
    const databaseSchema = getCachedSchemaHealth();
    const versionManifest = getAppVersionManifest();
    return {
      status: 'ok',
      service: 'openscript-api',
      version: versionManifest.version,
      storage: { status: storageStatus.configured ? 'connected' : 'local' },
      databaseSchema,
      timestamp: new Date().toISOString(),
    };
  });

  // Register modular domain routes
  server.register(authRoutes);
  server.register(aiRoutes);
  server.register(projectRoutes);
  server.register(documentRoutes);
  server.register(reportRoutes);
  server.register(collaboratorRoutes);
  server.register(patRoutes);
  server.register(mcpRoutes);
  server.register(noteRoutes);
  server.register(collaborationRoutes);
  server.register(storageRoutes);
  server.register(adminRoutes);
  server.register(sceneRevisionRoutes);
  server.register(workingCopyRoutes);
  server.register(sceneLeaseRoutes);

  return server;
}
