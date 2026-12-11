import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db } from '../lib/firebase';
import { apiFetch } from '../lib/apiClient';
import { handleFirestoreError, OperationType } from '../lib/firestoreErrors';
import {
  DEFAULT_CATEGORIES,
  DEFAULT_CHANNELS,
  DEFAULT_COUNTRIES,
  DEFAULT_EPISODES,
  DEFAULT_PLANS,
  DEFAULT_TITLES,
} from '../data/catalogDefaults';
import type {
  ActivationCodeRecord,
  AuditLogEntry,
  Category,
  Channel,
  ContentKind,
  Country,
  DeviceSession,
  Episode,
  FavoriteItem,
  LanguageCode,
  MediaSource,
  Plan,
  SubscriptionRecord,
  Title,
  UserNotification,
  UserProfile,
  WatchHistoryItem,
} from '../types/streamx';
import { hashActivationCode, normalizeActivationCode } from '../utils/streamxLogic';

const OWNER_EMAIL = 'anasgdxj1@gmail.com';

function timestampToMs(val: unknown): number | null {
  if (!val) return null;
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number') return val;
  if (typeof val === 'string') {
    const parsed = Date.parse(val);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

export async function syncUserProfile(
  authUser: User,
  defaultLang: LanguageCode,
): Promise<{ profile: UserProfile; isAdmin: boolean }> {
  const userPath = `users/${authUser.uid}`;
  const adminPath = `admins/${authUser.uid}`;
  let profileData: UserProfile;
  let isAdmin = false;

  try {
    const [userSnap, adminSnap] = await Promise.all([
      getDoc(doc(db, 'users', authUser.uid)),
      getDoc(doc(db, 'admins', authUser.uid)),
    ]);

    const isOwner = authUser.email === OWNER_EMAIL && authUser.emailVerified === true;

    if (isOwner && !adminSnap.exists()) {
      await setDoc(doc(db, 'admins', authUser.uid), {
        uid: authUser.uid,
        email: authUser.email || OWNER_EMAIL,
        role: 'admin',
        grantedBy: 'system_owner',
        createdAt: serverTimestamp(),
      });
      isAdmin = true;
    } else {
      isAdmin = isOwner || adminSnap.exists();
    }

    if (!userSnap.exists()) {
      const initialDoc = {
        uid: authUser.uid,
        email: authUser.email || '',
        displayName: (authUser.displayName || authUser.email?.split('@')[0] || 'Member').slice(0, 120),
        photoURL: (authUser.photoURL || '').slice(0, 512),
        role: 'user' as const,
        preferredLang: defaultLang,
        subscriptionStatus: 'none' as const,
        maxDevices: 1,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(doc(db, 'users', authUser.uid), initialDoc);
      profileData = {
        uid: initialDoc.uid,
        email: initialDoc.email,
        displayName: initialDoc.displayName,
        photoURL: initialDoc.photoURL,
        preferredLang: initialDoc.preferredLang,
        subscriptionStatus: initialDoc.subscriptionStatus,
        maxDevices: initialDoc.maxDevices,
        role: isAdmin ? 'admin' : 'user',
        subscriptionExpiresAt: null,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
    } else {
      const raw = userSnap.data();
      profileData = {
        uid: String(raw.uid || authUser.uid),
        email: String(raw.email || authUser.email || ''),
        displayName: raw.displayName ? String(raw.displayName) : undefined,
        photoURL: raw.photoURL ? String(raw.photoURL) : undefined,
        role: isAdmin ? 'admin' : ((raw.role as UserProfile['role']) || 'user'),
        preferredLang: (raw.preferredLang as LanguageCode) || defaultLang,
        subscriptionStatus: (raw.subscriptionStatus as UserProfile['subscriptionStatus']) || 'none',
        subscriptionPlanId: raw.subscriptionPlanId ? String(raw.subscriptionPlanId) : undefined,
        activeSubscriptionId: raw.activeSubscriptionId ? String(raw.activeSubscriptionId) : undefined,
        subscriptionExpiresAt: timestampToMs(raw.subscriptionExpiresAt),
        maxDevices: typeof raw.maxDevices === 'number' ? raw.maxDevices : 1,
      };
    }

    return { profile: profileData, isAdmin };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, userPath || adminPath);
  }
}

export async function updatePreferredLanguage(uid: string, lang: LanguageCode): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      preferredLang: lang,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function registerCurrentDevice(
  uid: string,
  device: { deviceId: string; deviceName: string; platform: DeviceSession['platform'] },
): Promise<void> {
  const path = `users/${uid}/devices/${device.deviceId}`;
  try {
    const ref = doc(db, 'users', uid, 'devices', device.deviceId);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        deviceId: device.deviceId,
        deviceName: device.deviceName.slice(0, 120),
        platform: device.platform,
        lastActiveAt: serverTimestamp(),
        createdAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        deviceName: device.deviceName.slice(0, 120),
        platform: device.platform,
        lastActiveAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function listUserDevices(uid: string): Promise<DeviceSession[]> {
  const path = `users/${uid}/devices`;
  try {
    const snap = await getDocs(query(collection(db, 'users', uid, 'devices'), limit(25)));
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        deviceId: String(data.deviceId || d.id),
        deviceName: String(data.deviceName || 'Device'),
        platform: (data.platform as DeviceSession['platform']) || 'web',
        lastActiveAt: timestampToMs(data.lastActiveAt) ?? undefined,
        createdAt: timestampToMs(data.createdAt) ?? undefined,
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function removeUserDevice(uid: string, deviceId: string): Promise<void> {
  const path = `users/${uid}/devices/${deviceId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'devices', deviceId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function listFavorites(uid: string): Promise<FavoriteItem[]> {
  const path = `users/${uid}/favorites`;
  try {
    const snap = await getDocs(query(collection(db, 'users', uid, 'favorites'), limit(100)));
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        itemId: String(data.itemId || d.id),
        itemType: (data.itemType as ContentKind) || 'movie',
        createdAt: timestampToMs(data.createdAt) ?? undefined,
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function toggleFavoriteItem(
  uid: string,
  itemId: string,
  itemType: ContentKind,
  currentlySaved: boolean,
): Promise<boolean> {
  const path = `users/${uid}/favorites/${itemId}`;
  try {
    const ref = doc(db, 'users', uid, 'favorites', itemId);
    if (currentlySaved) {
      await deleteDoc(ref);
      return false;
    }
    await setDoc(ref, {
      itemId,
      itemType,
      createdAt: serverTimestamp(),
    });
    return true;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function listWatchHistory(uid: string): Promise<WatchHistoryItem[]> {
  const path = `users/${uid}/watch_history`;
  try {
    const snap = await getDocs(
      query(collection(db, 'users', uid, 'watch_history'), orderBy('updatedAt', 'desc'), limit(40)),
    );
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        itemId: String(data.itemId || d.id),
        itemType: (data.itemType as ContentKind) || 'movie',
        episodeId: data.episodeId ? String(data.episodeId) : undefined,
        titleSnapshot: String(data.titleSnapshot || ''),
        posterUrl: data.posterUrl ? String(data.posterUrl) : undefined,
        progressSeconds: Number(data.progressSeconds || 0),
        durationSeconds: Number(data.durationSeconds || 0),
        completed: Boolean(data.completed),
        updatedAt: timestampToMs(data.updatedAt) ?? undefined,
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveWatchProgress(
  uid: string,
  entry: Omit<WatchHistoryItem, 'updatedAt'>,
): Promise<void> {
  const path = `users/${uid}/watch_history/${entry.itemId}`;
  try {
    const ref = doc(db, 'users', uid, 'watch_history', entry.itemId);
    const existing = await getDoc(ref);
    const payload = {
      itemId: entry.itemId,
      itemType: entry.itemType,
      ...(entry.episodeId ? { episodeId: entry.episodeId } : {}),
      titleSnapshot: entry.titleSnapshot.slice(0, 160),
      ...(entry.posterUrl ? { posterUrl: entry.posterUrl.slice(0, 512) } : {}),
      progressSeconds: Math.max(0, Math.floor(entry.progressSeconds)),
      durationSeconds: Math.max(0, Math.floor(entry.durationSeconds)),
      completed: Boolean(entry.completed),
      updatedAt: serverTimestamp(),
    };
    if (!existing.exists()) {
      await setDoc(ref, payload);
    } else {
      await updateDoc(ref, {
        ...(entry.episodeId ? { episodeId: entry.episodeId } : {}),
        titleSnapshot: payload.titleSnapshot,
        ...(entry.posterUrl ? { posterUrl: payload.posterUrl } : {}),
        progressSeconds: payload.progressSeconds,
        durationSeconds: payload.durationSeconds,
        completed: payload.completed,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function listUserNotifications(uid: string): Promise<UserNotification[]> {
  const path = `users/${uid}/notifications`;
  try {
    const snap = await getDocs(
      query(collection(db, 'users', uid, 'notifications'), orderBy('createdAt', 'desc'), limit(30)),
    );
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        titleAr: String(data.titleAr || ''),
        titleEn: String(data.titleEn || ''),
        titleTr: String(data.titleTr || ''),
        bodyAr: String(data.bodyAr || ''),
        bodyEn: String(data.bodyEn || ''),
        bodyTr: String(data.bodyTr || ''),
        kind: (data.kind as UserNotification['kind']) || 'system',
        isRead: Boolean(data.isRead),
        createdAt: timestampToMs(data.createdAt) ?? undefined,
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function markNotificationRead(uid: string, notificationId: string): Promise<void> {
  const path = `users/${uid}/notifications/${notificationId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'notifications', notificationId), {
      isRead: true,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function listUserSubscriptions(uid: string): Promise<SubscriptionRecord[]> {
  const path = 'subscriptions';
  try {
    const snap = await getDocs(
      query(collection(db, 'subscriptions'), limit(20)),
    );
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          uid: String(data.uid || ''),
          planId: String(data.planId || ''),
          status: (data.status as SubscriptionRecord['status']) || 'active',
          paymentProvider: (data.paymentProvider as SubscriptionRecord['paymentProvider']) || 'activation_code',
          providerRef: String(data.providerRef || ''),
          amount: Number(data.amount || 0),
          currency: String(data.currency || 'USD'),
          startsAt: timestampToMs(data.startsAt) ?? Date.now(),
          expiresAt: timestampToMs(data.expiresAt) ?? Date.now(),
          createdAt: timestampToMs(data.createdAt) ?? undefined,
        };
      })
      .filter((s) => s.uid === uid);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

// Atomic Activation Code Redemption using Firestore Batch (enforced by existsAfter/getAfter in firestore.rules)
export async function redeemActivationCodeAtomic(
  uid: string,
  rawCode: string,
  plans: Plan[],
): Promise<{ planId: string; expiresAtMs: number; maxDevices: number }> {
  const normalized = normalizeActivationCode(rawCode);
  if (!normalized || normalized.length < 6) {
    throw new Error('INVALID_CODE');
  }
  const codeHash = await hashActivationCode(normalized);
  const codeRef = doc(db, 'activation_codes', codeHash);

  try {
    const codeSnap = await getDoc(codeRef);
    if (!codeSnap.exists()) {
      throw new Error('CODE_NOT_FOUND');
    }
    const codeData = codeSnap.data();
    if (codeData.status !== 'active') {
      throw new Error('CODE_ALREADY_USED');
    }

    const planId = String(codeData.planId || 'plan_cinema_4k_monthly');
    const durationDays = Number(codeData.durationDays || 30);
    const matchedPlan = plans.find((p) => p.id === planId);
    const maxDevices = matchedPlan?.maxDevices ?? 4;

    const nowMs = Date.now();
    const expiresAtMs = nowMs + durationDays * 24 * 60 * 60 * 1000;
    const expiresAtTs = Timestamp.fromMillis(expiresAtMs);
    const subId = `${uid}_${codeHash}`;
    const subRef = doc(db, 'subscriptions', subId);
    const userRef = doc(db, 'users', uid);

    const batch = writeBatch(db);
    batch.update(codeRef, {
      status: 'redeemed',
      redeemedByUid: uid,
      redeemedAt: serverTimestamp(),
    });
    batch.set(subRef, {
      uid,
      planId,
      status: 'active',
      paymentProvider: 'activation_code',
      providerRef: codeHash,
      amount: 0,
      currency: 'USD',
      startsAt: serverTimestamp(),
      expiresAt: expiresAtTs,
      createdAt: serverTimestamp(),
    });
    batch.update(userRef, {
      subscriptionStatus: 'active',
      subscriptionPlanId: planId,
      activeSubscriptionId: subId,
      subscriptionExpiresAt: expiresAtTs,
      maxDevices,
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
    return { planId, expiresAtMs, maxDevices };
  } catch (err) {
    if (
      err instanceof Error &&
      ['INVALID_CODE', 'CODE_NOT_FOUND', 'CODE_ALREADY_USED'].includes(err.message)
    ) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, `activation_codes/${codeHash}`);
  }
}

// --- ADMIN OPERATIONS (Protected by isAdmin() in firestore.rules) ---

export async function writeAuditLog(
  actorUid: string,
  actorEmail: string,
  action: string,
  targetType: string,
  targetId: string,
  details: string,
): Promise<void> {
  const id = `log_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  try {
    await setDoc(doc(db, 'audit_logs', id), {
      actorUid,
      actorEmail: actorEmail.slice(0, 254),
      action: action.slice(0, 120),
      targetType: targetType.slice(0, 64),
      targetId: targetId.slice(0, 128),
      details: details.slice(0, 500),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `audit_logs/${id}`);
  }
}

export async function adminSeedCatalog(actorUid: string, actorEmail: string): Promise<void> {
  try {
    const batch = writeBatch(db);

    for (const c of DEFAULT_COUNTRIES) {
      batch.set(doc(db, 'countries', c.id), { ...c, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
    }
    for (const cat of DEFAULT_CATEGORIES) {
      batch.set(doc(db, 'categories', cat.id), { ...cat, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
    }
    for (const plan of DEFAULT_PLANS) {
      batch.set(doc(db, 'plans', plan.id), { ...plan, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
    }
    for (const ch of DEFAULT_CHANNELS) {
      batch.set(doc(db, 'channels', ch.id), { ...ch, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
    }
    for (const t of DEFAULT_TITLES) {
      batch.set(doc(db, 'titles', t.id), { ...t, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
    }
    for (const [titleId, eps] of Object.entries(DEFAULT_EPISODES)) {
      for (const ep of eps) {
        batch.set(doc(db, 'titles', titleId, 'episodes', ep.id), {
          ...ep,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }
    await batch.commit();
    await writeAuditLog(actorUid, actorEmail, 'SEED_CATALOG', 'catalog', 'all', 'Synced initial countries, categories, plans, channels, and titles');
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'catalog_seed');
  }
}

export async function adminSaveChannel(
  actorUid: string,
  actorEmail: string,
  channel: Channel,
  streamUrl?: string,
): Promise<void> {
  try {
    const ref = doc(db, 'channels', channel.id);
    const existing = await getDoc(ref);
    const payload = {
      slug: channel.slug,
      nameAr: channel.nameAr,
      nameEn: channel.nameEn,
      nameTr: channel.nameTr,
      descriptionAr: channel.descriptionAr || '',
      descriptionEn: channel.descriptionEn || '',
      descriptionTr: channel.descriptionTr || '',
      countryId: channel.countryId,
      categoryId: channel.categoryId,
      posterUrl: channel.posterUrl || '',
      streamType: channel.streamType,
      channelNumber: Number(channel.channelNumber),
      isFreePreview: Boolean(channel.isFreePreview),
      isFeatured: Boolean(channel.isFeatured),
      licenseHolder: channel.licenseHolder,
      isActive: Boolean(channel.isActive),
      updatedAt: serverTimestamp(),
      ...(existing.exists() ? { createdAt: existing.data().createdAt } : { createdAt: serverTimestamp() }),
    };
    await setDoc(ref, payload);

    if (streamUrl && streamUrl.startsWith('https://')) {
      const sourceId = `channel_${channel.id}`;
      await setDoc(doc(db, 'media_sources', sourceId), {
        targetType: 'channel',
        targetId: channel.id,
        streamType: channel.streamType,
        streamUrl: streamUrl.trim(),
        licenseNote: channel.licenseHolder,
        isFreePreview: Boolean(channel.isFreePreview),
        updatedAt: serverTimestamp(),
      });
    }
    await writeAuditLog(actorUid, actorEmail, existing.exists() ? 'UPDATE_CHANNEL' : 'CREATE_CHANNEL', 'channel', channel.id, channel.nameEn);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `channels/${channel.id}`);
  }
}

export async function adminDeleteChannel(actorUid: string, actorEmail: string, channelId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'channels', channelId));
    await writeAuditLog(actorUid, actorEmail, 'DELETE_CHANNEL', 'channel', channelId, 'Deleted channel');
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `channels/${channelId}`);
  }
}

export async function adminSaveTitle(
  actorUid: string,
  actorEmail: string,
  title: Title,
  streamUrl?: string,
): Promise<void> {
  try {
    const ref = doc(db, 'titles', title.id);
    const existing = await getDoc(ref);
    const payload = {
      slug: title.slug,
      kind: title.kind,
      titleAr: title.titleAr,
      titleEn: title.titleEn,
      titleTr: title.titleTr,
      synopsisAr: title.synopsisAr || '',
      synopsisEn: title.synopsisEn || '',
      synopsisTr: title.synopsisTr || '',
      posterUrl: title.posterUrl || '',
      backdropUrl: title.backdropUrl || '',
      releaseYear: Number(title.releaseYear),
      durationMinutes: Number(title.durationMinutes),
      ageRating: title.ageRating || '13+',
      countryId: title.countryId,
      categoryIds: (title.categoryIds || []).slice(0, 6),
      cast: (title.cast || []).slice(0, 12),
      streamType: title.streamType,
      isFeatured: Boolean(title.isFeatured),
      isFreePreview: Boolean(title.isFreePreview),
      ...(title.seasonCount ? { seasonCount: Number(title.seasonCount) } : {}),
      licenseHolder: title.licenseHolder,
      isActive: Boolean(title.isActive),
      updatedAt: serverTimestamp(),
      ...(existing.exists() ? { createdAt: existing.data().createdAt } : { createdAt: serverTimestamp() }),
    };
    await setDoc(ref, payload);

    if (streamUrl && streamUrl.startsWith('https://')) {
      const targetType = title.kind === 'movie' ? 'movie' : 'episode';
      const sourceId = `${targetType}_${title.id}`;
      await setDoc(doc(db, 'media_sources', sourceId), {
        targetType,
        targetId: title.id,
        streamType: title.streamType,
        streamUrl: streamUrl.trim(),
        licenseNote: title.licenseHolder,
        isFreePreview: Boolean(title.isFreePreview),
        updatedAt: serverTimestamp(),
      });
    }
    await writeAuditLog(actorUid, actorEmail, existing.exists() ? 'UPDATE_TITLE' : 'CREATE_TITLE', title.kind, title.id, title.titleEn);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `titles/${title.id}`);
  }
}

export async function adminDeleteTitle(actorUid: string, actorEmail: string, titleId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'titles', titleId));
    await writeAuditLog(actorUid, actorEmail, 'DELETE_TITLE', 'title', titleId, 'Deleted title');
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `titles/${titleId}`);
  }
}

export async function adminSavePlan(actorUid: string, actorEmail: string, plan: Plan): Promise<void> {
  try {
    const ref = doc(db, 'plans', plan.id);
    const existing = await getDoc(ref);
    await setDoc(ref, {
      slug: plan.slug,
      nameAr: plan.nameAr,
      nameEn: plan.nameEn,
      nameTr: plan.nameTr,
      descriptionAr: plan.descriptionAr || '',
      descriptionEn: plan.descriptionEn || '',
      descriptionTr: plan.descriptionTr || '',
      billingCycle: plan.billingCycle,
      priceUsd: Number(plan.priceUsd),
      priceTry: Number(plan.priceTry),
      priceEur: Number(plan.priceEur ?? plan.priceUsd),
      maxDevices: Number(plan.maxDevices),
      maxQuality: plan.maxQuality,
      includesLiveTv: Boolean(plan.includesLiveTv),
      isActive: Boolean(plan.isActive),
      sortOrder: Number(plan.sortOrder ?? 1),
      updatedAt: serverTimestamp(),
      ...(existing.exists() ? { createdAt: existing.data().createdAt } : { createdAt: serverTimestamp() }),
    });
    await writeAuditLog(actorUid, actorEmail, 'SAVE_PLAN', 'plan', plan.id, plan.nameEn);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `plans/${plan.id}`);
  }
}

export async function adminSaveCountry(actorUid: string, actorEmail: string, country: Country): Promise<void> {
  try {
    const ref = doc(db, 'countries', country.id);
    const existing = await getDoc(ref);
    await setDoc(ref, {
      code: country.code,
      nameAr: country.nameAr,
      nameEn: country.nameEn,
      nameTr: country.nameTr,
      region: country.region || 'MENA',
      sortOrder: Number(country.sortOrder ?? 10),
      isActive: Boolean(country.isActive),
      updatedAt: serverTimestamp(),
      ...(existing.exists() ? { createdAt: existing.data().createdAt } : { createdAt: serverTimestamp() }),
    });
    await writeAuditLog(actorUid, actorEmail, 'SAVE_COUNTRY', 'country', country.id, country.nameEn);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `countries/${country.id}`);
  }
}

export async function adminSaveCategory(actorUid: string, actorEmail: string, category: Category): Promise<void> {
  try {
    const ref = doc(db, 'categories', category.id);
    const existing = await getDoc(ref);
    await setDoc(ref, {
      slug: category.slug,
      nameAr: category.nameAr,
      nameEn: category.nameEn,
      nameTr: category.nameTr,
      kind: category.kind,
      sortOrder: Number(category.sortOrder ?? 10),
      isActive: Boolean(category.isActive),
      updatedAt: serverTimestamp(),
      ...(existing.exists() ? { createdAt: existing.data().createdAt } : { createdAt: serverTimestamp() }),
    });
    await writeAuditLog(actorUid, actorEmail, 'SAVE_CATEGORY', 'category', category.id, category.nameEn);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `categories/${category.id}`);
  }
}

export async function adminCreateActivationCode(
  actorUid: string,
  actorEmail: string,
  planId: string,
  durationDays: number,
): Promise<{ plainCode: string; record: ActivationCodeRecord }> {
  const seg = () => Math.random().toString(36).substring(2, 6).toUpperCase();
  const plainCode = `SX-${new Date().getFullYear()}-${seg()}-${seg()}`;
  const codeHash = await hashActivationCode(plainCode);
  const codePreview = `${plainCode.slice(0, 7)}••••${plainCode.slice(-4)}`;

  try {
    await setDoc(doc(db, 'activation_codes', codeHash), {
      codeHash,
      codePreview,
      planId,
      durationDays: Number(durationDays),
      status: 'active',
      createdAt: serverTimestamp(),
    });
    await writeAuditLog(actorUid, actorEmail, 'CREATE_ACTIVATION_CODE', 'activation_code', codeHash, `${codePreview} (${planId}, ${durationDays}d)`);
    return {
      plainCode,
      record: {
        id: codeHash,
        codeHash,
        codePreview,
        planId,
        durationDays,
        status: 'active',
        createdAt: Date.now(),
      },
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `activation_codes/${codeHash}`);
  }
}

export async function adminRevokeActivationCode(
  actorUid: string,
  actorEmail: string,
  codeHash: string,
): Promise<void> {
  try {
    await updateDoc(doc(db, 'activation_codes', codeHash), { status: 'revoked' });
    await writeAuditLog(actorUid, actorEmail, 'REVOKE_ACTIVATION_CODE', 'activation_code', codeHash, 'Revoked voucher');
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `activation_codes/${codeHash}`);
  }
}

export async function adminUpdateUserRoleAndPlan(
  actorUid: string,
  actorEmail: string,
  targetUser: UserProfile,
  nextRole: UserProfile['role'],
  grantDays?: number,
  planId?: string,
  maxDevices?: number,
): Promise<void> {
  try {
    const batch = writeBatch(db);
    const userRef = doc(db, 'users', targetUser.uid);
    const updates: Record<string, unknown> = {
      role: nextRole,
      updatedAt: serverTimestamp(),
    };

    if (grantDays && grantDays > 0 && planId) {
      const expiresAtMs = Date.now() + grantDays * 24 * 60 * 60 * 1000;
      const subId = `admin_${targetUser.uid}_${Date.now()}`;
      updates.subscriptionStatus = 'active';
      updates.subscriptionPlanId = planId;
      updates.activeSubscriptionId = subId;
      updates.subscriptionExpiresAt = Timestamp.fromMillis(expiresAtMs);
      updates.maxDevices = maxDevices ?? 4;

      batch.set(doc(db, 'subscriptions', subId), {
        uid: targetUser.uid,
        planId,
        status: 'active',
        paymentProvider: 'admin_grant',
        providerRef: actorUid,
        amount: 0,
        currency: 'USD',
        startsAt: serverTimestamp(),
        expiresAt: Timestamp.fromMillis(expiresAtMs),
        createdAt: serverTimestamp(),
      });
    }

    batch.update(userRef, updates);

    if (nextRole === 'super_admin' || nextRole === 'admin' || nextRole === 'content_manager' || nextRole === 'support') {
      batch.set(doc(db, 'admins', targetUser.uid), {
        uid: targetUser.uid,
        email: targetUser.email,
        role: nextRole,
        grantedBy: actorUid,
        createdAt: serverTimestamp(),
      });
    } else {
      batch.delete(doc(db, 'admins', targetUser.uid));
    }

    await batch.commit();
    await writeAuditLog(actorUid, actorEmail, 'UPDATE_USER_ACCESS', 'user', targetUser.uid, `role=${nextRole}${grantDays ? `, +${grantDays}d` : ''}`);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${targetUser.uid}`);
  }
}

export async function adminSendNotification(
  actorUid: string,
  actorEmail: string,
  targetUid: string,
  notif: Omit<UserNotification, 'id' | 'isRead' | 'createdAt'>,
): Promise<void> {
  const id = `notif_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  try {
    await setDoc(doc(db, 'users', targetUid, 'notifications', id), {
      ...notif,
      isRead: false,
      createdAt: serverTimestamp(),
    });
    await writeAuditLog(actorUid, actorEmail, 'SEND_NOTIFICATION', 'user', targetUid, notif.titleEn);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `users/${targetUid}/notifications/${id}`);
  }
}

export async function adminFetchDashboardData(): Promise<{
  users: UserProfile[];
  codes: ActivationCodeRecord[];
  subscriptions: SubscriptionRecord[];
  auditLogs: AuditLogEntry[];
  mediaSources: MediaSource[];
}> {
  try {
    const [usersSnap, codesSnap, subsSnap, logsSnap, sourcesSnap] = await Promise.all([
      getDocs(query(collection(db, 'users'), limit(100))),
      getDocs(query(collection(db, 'activation_codes'), orderBy('createdAt', 'desc'), limit(100))),
      getDocs(query(collection(db, 'subscriptions'), orderBy('createdAt', 'desc'), limit(100))),
      getDocs(query(collection(db, 'audit_logs'), orderBy('createdAt', 'desc'), limit(100))),
      getDocs(query(collection(db, 'media_sources'), limit(100))),
    ]);

    return {
      users: usersSnap.docs.map((d) => {
        const data = d.data();
        return {
          uid: String(data.uid || d.id),
          email: String(data.email || ''),
          displayName: data.displayName ? String(data.displayName) : undefined,
          role: (data.role as UserProfile['role']) || 'user',
          preferredLang: (data.preferredLang as LanguageCode) || 'ar',
          subscriptionStatus: (data.subscriptionStatus as UserProfile['subscriptionStatus']) || 'none',
          subscriptionPlanId: data.subscriptionPlanId ? String(data.subscriptionPlanId) : undefined,
          subscriptionExpiresAt: timestampToMs(data.subscriptionExpiresAt),
          maxDevices: Number(data.maxDevices || 1),
        };
      }),
      codes: codesSnap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          codeHash: String(data.codeHash || d.id),
          codePreview: String(data.codePreview || ''),
          planId: String(data.planId || ''),
          durationDays: Number(data.durationDays || 30),
          status: (data.status as ActivationCodeRecord['status']) || 'active',
          redeemedByUid: data.redeemedByUid ? String(data.redeemedByUid) : undefined,
          redeemedAt: timestampToMs(data.redeemedAt) ?? undefined,
          createdAt: timestampToMs(data.createdAt) ?? undefined,
        };
      }),
      subscriptions: subsSnap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          uid: String(data.uid || ''),
          planId: String(data.planId || ''),
          status: (data.status as SubscriptionRecord['status']) || 'active',
          paymentProvider: (data.paymentProvider as SubscriptionRecord['paymentProvider']) || 'activation_code',
          providerRef: String(data.providerRef || ''),
          amount: Number(data.amount || 0),
          currency: String(data.currency || 'USD'),
          startsAt: timestampToMs(data.startsAt) ?? Date.now(),
          expiresAt: timestampToMs(data.expiresAt) ?? Date.now(),
        };
      }),
      auditLogs: logsSnap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          actorUid: String(data.actorUid || ''),
          actorEmail: String(data.actorEmail || ''),
          action: String(data.action || ''),
          targetType: String(data.targetType || ''),
          targetId: String(data.targetId || ''),
          details: String(data.details || ''),
          createdAt: timestampToMs(data.createdAt) ?? undefined,
        };
      }),
      mediaSources: sourcesSnap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          targetType: (data.targetType as MediaSource['targetType']) || 'channel',
          targetId: String(data.targetId || ''),
          streamType: (data.streamType as MediaSource['streamType']) || 'hls',
          streamUrl: String(data.streamUrl || ''),
          licenseNote: data.licenseNote ? String(data.licenseNote) : undefined,
          isFreePreview: Boolean(data.isFreePreview),
        };
      }),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'admin_dashboard');
  }
}

export async function fetchTitleEpisodes(titleId: string): Promise<Episode[]> {
  try {
    const res = await apiFetch(`/api/v1/titles/${encodeURIComponent(titleId)}/episodes`);
    if (!res.ok) return DEFAULT_EPISODES[titleId] ?? [];
    const data = (await res.json()) as { episodes?: Episode[] };
    return data.episodes ?? [];
  } catch {
    return DEFAULT_EPISODES[titleId] ?? [];
  }
}
