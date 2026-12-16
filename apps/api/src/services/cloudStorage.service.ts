import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  HeadBucketCommand,
  DeleteObjectCommand,
} from '@aws-sdk/client-s3';
import fs from 'fs';
import path from 'path';

export interface CloudStorageConfig {
  endpoint?: string;
  region: string;
  bucket: string;
  accessKeyId?: string;
  secretAccessKey?: string;
  publicUrl?: string;
}

export interface BackupItem {
  key: string;
  filename: string;
  projectId: string;
  size: number;
  lastModified: Date;
  provider: 's3' | 'r2' | 'minio' | 'local';
  url?: string;
  metadata?: Record<string, string>;
}

export class CloudStorageService {
  private static client: S3Client | null = null;
  private static config: CloudStorageConfig | null = null;
  private static localBackupDir: string = process.env.DATA_DIR 
    ? path.join(process.env.DATA_DIR, 'backups') 
    : path.join(process.cwd(), 'backups');

  public static initialize(): void {
    const bucket = process.env.S3_BUCKET;
    const accessKeyId = process.env.S3_ACCESS_KEY_ID || process.env.AWS_ACCESS_KEY_ID;
    const secretAccessKey = process.env.S3_SECRET_ACCESS_KEY || process.env.AWS_SECRET_ACCESS_KEY;
    const endpoint = process.env.S3_ENDPOINT;
    const region = process.env.S3_REGION || process.env.AWS_REGION || 'auto';
    const publicUrl = process.env.S3_PUBLIC_URL;

    // Ensure local directory exists for fallback
    try {
      if (!fs.existsSync(this.localBackupDir)) {
        fs.mkdirSync(this.localBackupDir, { recursive: true });
      }
    } catch (e) {
      this.localBackupDir = path.join('/tmp', 'openscript-backups');
      if (!fs.existsSync(this.localBackupDir)) {
        fs.mkdirSync(this.localBackupDir, { recursive: true });
      }
    }

    if (bucket && accessKeyId && secretAccessKey) {
      this.config = {
        endpoint,
        region,
        bucket,
        accessKeyId,
        secretAccessKey,
        publicUrl,
      };

      this.client = new S3Client({
        region,
        endpoint: endpoint || undefined,
        credentials: {
          accessKeyId,
          secretAccessKey,
        },
        forcePathStyle: Boolean(endpoint && !endpoint.includes('amazonaws.com')),
      });
      console.log(`[CloudStorage] S3/R2 client initialized for bucket '${bucket}' (endpoint: ${endpoint || 'AWS S3'})`);
    } else {
      console.log(`[CloudStorage] S3 credentials not set. Using local persistent storage fallback at: ${this.localBackupDir}`);
    }
  }

  public static getStatus(): {
    configured: boolean;
    provider: 's3' | 'r2' | 'minio' | 'local';
    bucket?: string;
    endpoint?: string;
    localPath?: string;
  } {
    if (this.client && this.config) {
      const isR2 = this.config.endpoint?.includes('r2.cloudflarestorage.com');
      const isMinio = this.config.endpoint?.includes('minio') || this.config.endpoint?.includes(':9000');
      const provider = isR2 ? 'r2' : isMinio ? 'minio' : 's3';
      return {
        configured: true,
        provider,
        bucket: this.config.bucket,
        endpoint: this.config.endpoint,
      };
    }
    return {
      configured: false,
      provider: 'local',
      localPath: this.localBackupDir,
    };
  }

  private static sanitizeSegment(segment: string): string {
    return segment.replace(/[^a-zA-Z0-9._-]/g, '_');
  }

  /**
   * Resolves a key safely within localBackupDir, blocking path traversal (..),
   * null bytes, and absolute paths. Returns null if unsafe.
   */
  public static resolveSafeLocalPath(key: string): string | null {
    if (!key || typeof key !== 'string' || key.includes('\0')) {
      return null;
    }
    const normalizedInput = key.replace(/\\/g, '/').replace(/^\/+/, '');
    const parts = normalizedInput.split('/').filter(Boolean);
    if (parts.length === 0 || parts.some((p) => p === '.' || p === '..')) {
      return null;
    }

    const baseDir = path.resolve(this.localBackupDir);
    const resolved = path.resolve(baseDir, ...parts);
    const relative = path.relative(baseDir, resolved);
    if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
      return null;
    }
    return resolved;
  }

  /**
   * Saves a screenplay snapshot or document backup to cloud or local storage
   */
  public static async saveBackup(
    projectId: string,
    filename: string,
    content: string | Buffer,
    contentType = 'application/json',
    metadata?: Record<string, string>
  ): Promise<BackupItem> {
    const timestamp = new Date();
    const safeProjectId = this.sanitizeSegment(projectId);
    const safeFilename = this.sanitizeSegment(filename);
    const key = `projects/${safeProjectId}/${timestamp.getTime()}_${safeFilename}`;
    const buffer = typeof content === 'string' ? Buffer.from(content, 'utf8') : content;

    if (this.client && this.config) {
      try {
        await this.client.send(
          new PutObjectCommand({
            Bucket: this.config.bucket,
            Key: key,
            Body: buffer,
            ContentType: contentType,
            Metadata: {
              projectId: safeProjectId,
              filename: safeFilename,
              ...metadata,
            },
          })
        );

        const url = this.config.publicUrl 
          ? `${this.config.publicUrl.replace(/\/$/, '')}/${key}` 
          : undefined;

        const isR2 = this.config.endpoint?.includes('r2.cloudflarestorage.com');
        return {
          key,
          filename: safeFilename,
          projectId: safeProjectId,
          size: buffer.length,
          lastModified: timestamp,
          provider: (isR2 ? 'r2' : 's3') as 's3' | 'r2' | 'minio' | 'local',
          url,
          metadata,
        };
      } catch (err) {
        console.error('[CloudStorage] S3 PutObject failed, falling back to local file storage:', err);
      }
    }

    // Local file fallback
    const projectFolder = path.resolve(this.localBackupDir, safeProjectId);
    if (!fs.existsSync(projectFolder)) {
      fs.mkdirSync(projectFolder, { recursive: true });
    }
    const localFilePath = path.join(projectFolder, `${timestamp.getTime()}_${safeFilename}`);
    fs.writeFileSync(localFilePath, buffer);

    return {
      key: `${safeProjectId}/${timestamp.getTime()}_${safeFilename}`,
      filename: safeFilename,
      projectId: safeProjectId,
      size: buffer.length,
      lastModified: timestamp,
      provider: 'local',
      metadata,
    };
  }

  /**
   * Lists all cloud or local backups for a project
   */
  public static async listBackups(projectId: string): Promise<BackupItem[]> {
    const safeProjectId = this.sanitizeSegment(projectId);
    if (this.client && this.config) {
      try {
        const prefix = `projects/${safeProjectId}/`;
        const res = await this.client.send(
          new ListObjectsV2Command({
            Bucket: this.config.bucket,
            Prefix: prefix,
          })
        );

        if (res.Contents) {
          const isR2 = this.config.endpoint?.includes('r2.cloudflarestorage.com');
          return res.Contents.map((obj) => {
            const key = obj.Key || '';
            const filename = key.replace(prefix, '').replace(/^\d+_/, '');
            const url = this.config?.publicUrl 
              ? `${this.config.publicUrl.replace(/\/$/, '')}/${key}` 
              : undefined;

            return {
              key,
              filename,
              projectId: safeProjectId,
              size: obj.Size || 0,
              lastModified: obj.LastModified || new Date(),
              provider: (isR2 ? 'r2' : 's3') as 's3' | 'r2' | 'minio' | 'local',
              url,
            };
          }).sort((a, b) => b.lastModified.getTime() - a.lastModified.getTime());
        }
      } catch (err) {
        console.error('[CloudStorage] S3 ListObjects failed, checking local storage:', err);
      }
    }

    // Local directory scan
    const projectFolder = path.resolve(this.localBackupDir, safeProjectId);
    if (!fs.existsSync(projectFolder)) {
      return [];
    }

    const files = fs.readdirSync(projectFolder);
    return files.map((file) => {
      const fullPath = path.join(projectFolder, file);
      const stat = fs.statSync(fullPath);
      return {
        key: `${safeProjectId}/${file}`,
        filename: file.replace(/^\d+_/, ''),
        projectId: safeProjectId,
        size: stat.size,
        lastModified: stat.mtime,
        provider: 'local' as const,
      };
    }).sort((a, b) => b.lastModified.getTime() - a.lastModified.getTime());
  }

  /**
   * Retrieves a specific backup content by key
   */
  public static async getBackupContent(key: string): Promise<Buffer | null> {
    const safeLocalPath = this.resolveSafeLocalPath(key);
    if (!safeLocalPath) {
      return null;
    }

    if (this.client && this.config) {
      try {
        const cleanKey = key.replace(/\\/g, '/').replace(/^\/+/, '');
        const fullKey = cleanKey.startsWith('projects/') ? cleanKey : `projects/${cleanKey}`;
        const res = await this.client.send(
          new GetObjectCommand({
            Bucket: this.config.bucket,
            Key: fullKey,
          })
        );
        if (res.Body) {
          const streamToBuffer = async (stream: any): Promise<Buffer> => {
            const chunks: any[] = [];
            for await (const chunk of stream) chunks.push(chunk);
            return Buffer.concat(chunks);
          };
          return await streamToBuffer(res.Body);
        }
      } catch (err) {
        console.error('[CloudStorage] S3 GetObject failed, checking local:', err);
      }
    }

    if (fs.existsSync(safeLocalPath)) {
      return fs.readFileSync(safeLocalPath);
    }
    return null;
  }

  /**
   * Scans backup storage and aggregates object counts & byte sizes per projectId.
   */
  public static async getAllProjectStorageStats(): Promise<{
    byProject: Map<string, { objectCount: number; totalBytes: number; keys: string[] }>;
    totalObjects: number;
    totalBytes: number;
  }> {
    const byProject = new Map<string, { objectCount: number; totalBytes: number; keys: string[] }>();
    let totalObjects = 0;
    let totalBytes = 0;

    if (this.client && this.config) {
      try {
        let continuationToken: string | undefined;
        do {
          const res = await this.client.send(
            new ListObjectsV2Command({
              Bucket: this.config.bucket,
              Prefix: 'projects/',
              ContinuationToken: continuationToken,
            })
          );
          for (const obj of res.Contents || []) {
            const key = obj.Key || '';
            const parts = key.split('/');
            const projectId = parts[1];
            if (!projectId) continue;
            const size = obj.Size || 0;
            const entry = byProject.get(projectId) || { objectCount: 0, totalBytes: 0, keys: [] };
            entry.objectCount += 1;
            entry.totalBytes += size;
            entry.keys.push(key);
            byProject.set(projectId, entry);
            totalObjects += 1;
            totalBytes += size;
          }
          continuationToken = res.IsTruncated ? res.NextContinuationToken : undefined;
        } while (continuationToken);

        return { byProject, totalObjects, totalBytes };
      } catch (err) {
        console.error('[CloudStorage] S3 global storage scan failed, falling back to local:', err);
      }
    }

    if (!fs.existsSync(this.localBackupDir)) {
      return { byProject, totalObjects, totalBytes };
    }

    const dirs = fs.readdirSync(this.localBackupDir, { withFileTypes: true });
    for (const dir of dirs) {
      if (!dir.isDirectory()) continue;
      const projectId = dir.name;
      const folderPath = path.join(this.localBackupDir, projectId);
      const files = fs.readdirSync(folderPath, { withFileTypes: true });
      const entry = { objectCount: 0, totalBytes: 0, keys: [] as string[] };
      for (const file of files) {
        if (!file.isFile()) continue;
        const fullPath = path.join(folderPath, file.name);
        const stat = fs.statSync(fullPath);
        entry.objectCount += 1;
        entry.totalBytes += stat.size;
        entry.keys.push(`${projectId}/${file.name}`);
        totalObjects += 1;
        totalBytes += stat.size;
      }
      if (entry.objectCount > 0 || fs.existsSync(folderPath)) {
        byProject.set(projectId, entry);
      }
    }

    return { byProject, totalObjects, totalBytes };
  }

  /**
   * Deletes backup objects belonging to projects that no longer exist in OpenScript.
   */
  public static async cleanupOrphanBackups(
    validProjectIds: Set<string>
  ): Promise<{ deletedObjects: number; freedBytes: number }> {
    const stats = await this.getAllProjectStorageStats();
    let deletedObjects = 0;
    let freedBytes = 0;

    for (const [projectId, entry] of stats.byProject.entries()) {
      if (validProjectIds.has(projectId)) continue;

      if (this.client && this.config) {
        for (const key of entry.keys) {
          try {
            await this.client.send(
              new DeleteObjectCommand({
                Bucket: this.config.bucket,
                Key: key,
              })
            );
          } catch (err) {
            console.error(`[CloudStorage] Failed to delete S3 orphan key ${key}:`, err);
          }
        }
      }

      const folderPath = path.resolve(this.localBackupDir, this.sanitizeSegment(projectId));
      if (fs.existsSync(folderPath) && folderPath.startsWith(path.resolve(this.localBackupDir) + path.sep)) {
        fs.rmSync(folderPath, { recursive: true, force: true });
      }

      deletedObjects += entry.objectCount;
      freedBytes += entry.totalBytes;
    }

    return { deletedObjects, freedBytes };
  }
}
