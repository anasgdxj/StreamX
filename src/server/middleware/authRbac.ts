import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { dbQuery, withDbTransaction } from '../../db/database.ts';
import { verifyBearerToken } from '../firebaseAdminAuth.ts';
import { sha256Hex, verifySessionTokenSignature } from '../security/crypto.ts';

export type RbacRoleSlug = 'super_admin' | 'admin' | 'content_manager' | 'support' | 'user';

export interface AuthenticatedPrincipal {
  userId: string;
  firebaseUid: string | null;
  email: string;
  emailVerified: boolean;
  displayName: string;
  role: RbacRoleSlug;
  permissions: Set<string>;
  sessionId: string | null;
  authSource: 'session' | 'firebase';
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      principal?: AuthenticatedPrincipal;
    }
  }
}

export function isEligibleFirebaseIdentity(identity: {
  uid?: unknown;
  email?: unknown;
  email_verified?: unknown;
}): identity is { uid: string; email: string; email_verified: true } {
  return (
    typeof identity.uid === 'string' &&
    identity.uid.trim().length > 0 &&
    typeof identity.email === 'string' &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identity.email.trim()) &&
    identity.email_verified === true
  );
}

function getOwnerSuperAdminEmail(): string {
  return process.env.STREAMX_SUPER_ADMIN_EMAIL?.trim().toLowerCase() || '';
}

async function loadPermissionsForRole(roleId: string): Promise<Set<string>> {
  const res = await dbQuery<{ code: string }>(
    `SELECT p.code
     FROM role_permissions rp
     JOIN permissions p ON p.id = rp.permission_id
     WHERE rp.role_id = $1`,
    [roleId],
  );
  return new Set(res.rows.map((r) => r.code));
}

async function resolveSessionPrincipal(token: string): Promise<AuthenticatedPrincipal | null> {
  const claims = verifySessionTokenSignature(token);
  if (!claims) return null;

  const tokenHash = sha256Hex(token);
  const res = await dbQuery<{
    user_id: string;
    firebase_uid: string | null;
    email: string;
    email_verified: boolean;
    status: string;
    role_id: string;
    role_slug: RbacRoleSlug;
    display_name: string | null;
    session_id: string;
    session_expires_at: string;
    revoked_at: string | null;
  }>(
    `SELECT u.id AS user_id, u.firebase_uid, u.email, u.email_verified, u.status,
            u.role_id, r.slug AS role_slug, up.display_name,
            s.id AS session_id, s.expires_at AS session_expires_at, s.revoked_at
     FROM user_sessions s
     JOIN users u ON u.id = s.user_id
     JOIN roles r ON r.id = u.role_id
     LEFT JOIN user_profiles up ON up.user_id = u.id
     WHERE s.id = $1 AND s.token_hash = $2
     LIMIT 1`,
    [claims.sid, tokenHash],
  );

  const row = res.rows[0];
  if (!row) return null;
  if (row.revoked_at !== null) return null;
  if (Date.parse(row.session_expires_at) <= Date.now()) return null;
  if (row.status !== 'active') return null;

  const ownerEmail = getOwnerSuperAdminEmail();
  if (row.role_slug === 'super_admin' && ownerEmail && row.email.trim().toLowerCase() !== ownerEmail) {
    return null;
  }

  const permissions = await loadPermissionsForRole(row.role_id);
  return {
    userId: row.user_id,
    firebaseUid: row.firebase_uid,
    email: row.email,
    emailVerified: Boolean(row.email_verified),
    displayName: row.display_name || row.email.split('@')[0] || 'Member',
    role: row.role_slug,
    permissions,
    sessionId: row.session_id,
    authSource: 'session',
  };
}

async function resolveOrSyncFirebasePrincipal(authHeader: string): Promise<AuthenticatedPrincipal | null> {
  const decoded = await verifyBearerToken(authHeader);
  if (!decoded || !isEligibleFirebaseIdentity(decoded)) return null;

  const normalizedEmail = decoded.email.trim().toLowerCase();
  const ownerEmail = getOwnerSuperAdminEmail();
  const isOwner = Boolean(ownerEmail) && normalizedEmail === ownerEmail && decoded.email_verified === true;
  const targetRoleId = isOwner ? 'role_super_admin' : 'role_user';

  const userRow = await withDbTransaction(async (tx) => {
    const existing = await tx.query<{
      id: string;
      firebase_uid: string | null;
      email: string;
      email_verified: boolean;
      status: string;
      role_id: string;
      role_slug: RbacRoleSlug;
      display_name: string | null;
    }>(
      `SELECT u.id, u.firebase_uid, u.email, u.email_verified, u.status, u.role_id, r.slug AS role_slug, up.display_name
       FROM users u
       JOIN roles r ON r.id = u.role_id
       LEFT JOIN user_profiles up ON up.user_id = u.id
       WHERE u.firebase_uid = $1 OR LOWER(u.email) = $2
       ORDER BY CASE WHEN u.firebase_uid = $1 THEN 0 ELSE 1 END
       LIMIT 2
       FOR UPDATE OF u`,
      [decoded.uid, normalizedEmail],
    );

    if (existing.rows.length > 1) return null;

    if (existing.rows[0]) {
      const u = existing.rows[0];
      if (u.role_slug === 'super_admin' && ownerEmail && !isOwner) return null;
      if (
        (u.firebase_uid && u.firebase_uid !== decoded.uid) ||
        u.email.trim().toLowerCase() !== normalizedEmail
      ) {
        return null;
      }
      if (!u.firebase_uid || (isOwner && u.role_slug !== 'super_admin')) {
        await tx.query(
          `UPDATE users
           SET firebase_uid = COALESCE(firebase_uid, $1),
               email_verified = email_verified OR $2,
               role_id = CASE WHEN $3 THEN 'role_super_admin' ELSE role_id END,
               last_login_at = NOW(),
               updated_at = NOW()
           WHERE id = $4`,
          [decoded.uid, Boolean(decoded.email_verified), isOwner, u.id],
        );
      }
      const nextRoleId = isOwner ? 'role_super_admin' : u.role_id;
      const nextRoleSlug: RbacRoleSlug = isOwner ? 'super_admin' : u.role_slug;
      return {
        userId: u.id,
        firebaseUid: u.firebase_uid || decoded.uid,
        email: u.email,
        emailVerified: Boolean(u.email_verified || decoded.email_verified),
        status: u.status,
        roleId: nextRoleId,
        roleSlug: nextRoleSlug,
        displayName: u.display_name || normalizedEmail.split('@')[0] || 'Member',
      };
    }

    const newUserId = `usr_${crypto.randomUUID()}`;
    await tx.query(
      `INSERT INTO users (id, firebase_uid, email, email_verified, role_id, status, last_login_at)
       VALUES ($1, $2, $3, $4, $5, 'active', NOW())`,
      [newUserId, decoded.uid, normalizedEmail, Boolean(decoded.email_verified), targetRoleId],
    );

    const displayName = (normalizedEmail.split('@')[0] || 'Member').slice(0, 120);
    await tx.query(
      `INSERT INTO user_profiles (user_id, display_name, preferred_lang, preferred_currency)
       VALUES ($1, $2, 'ar', 'USD')`,
      [newUserId, displayName],
    );

    return {
      userId: newUserId,
      firebaseUid: decoded.uid,
      email: normalizedEmail,
      emailVerified: Boolean(decoded.email_verified),
      status: 'active',
      roleId: targetRoleId,
      roleSlug: isOwner ? ('super_admin' as RbacRoleSlug) : ('user' as RbacRoleSlug),
      displayName,
    };
  });

  if (!userRow || userRow.status !== 'active') return null;
  const permissions = await loadPermissionsForRole(userRow.roleId);
  return {
    userId: userRow.userId,
    firebaseUid: userRow.firebaseUid,
    email: userRow.email,
    emailVerified: userRow.emailVerified,
    displayName: userRow.displayName,
    role: userRow.roleSlug,
    permissions,
    sessionId: null,
    authSource: 'firebase',
  };
}

export async function resolvePrincipalFromHeader(
  authHeader?: string,
): Promise<AuthenticatedPrincipal | null> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) return null;

  if (token.startsWith('sx_')) {
    return resolveSessionPrincipal(token);
  }
  return resolveOrSyncFirebasePrincipal(authHeader);
}

export async function authenticateOptional(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    req.principal = (await resolvePrincipalFromHeader(req.headers.authorization)) ?? undefined;
    next();
  } catch (err) {
    next(err);
  }
}

export async function requireAuth(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const principal = await resolvePrincipalFromHeader(req.headers.authorization);
    if (!principal) {
      res.status(401).json({ error: 'AUTH_REQUIRED' });
      return;
    }
    req.principal = principal;
    next();
  } catch (err) {
    next(err);
  }
}

export function requirePermission(permissionCode: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const principal = req.principal;
    if (!principal) {
      res.status(401).json({ error: 'AUTH_REQUIRED' });
      return;
    }
    if (!principal.permissions.has(permissionCode)) {
      res.status(403).json({
        error: 'FORBIDDEN_INSUFFICIENT_PERMISSION',
        requiredPermission: permissionCode,
        role: principal.role,
      });
      return;
    }
    next();
  };
}
