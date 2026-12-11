export type LanguageCode = 'ar' | 'en' | 'tr';
export type StreamType = 'hls' | 'dash';
export type UserRole = 'super_admin' | 'admin' | 'content_manager' | 'support' | 'user';
export type SubscriptionStatus = 'none' | 'active' | 'expired' | 'cancelled' | 'pending';
export type ContentKind = 'channel' | 'movie' | 'series';

export interface UserProfile {
  uid: string;
  email: string;
  emailVerified?: boolean;
  displayName?: string;
  photoURL?: string;
  role: UserRole;
  permissions?: string[];
  status?: 'active' | 'suspended' | 'locked';
  preferredLang: LanguageCode;
  preferredCurrency?: 'USD' | 'TRY' | 'EUR';
  lastChannelId?: string | null;
  subscriptionStatus: SubscriptionStatus;
  subscriptionPlanId?: string;
  activeSubscriptionId?: string;
  subscriptionExpiresAt?: string | number | null;
  maxDevices: number;
  createdAt?: string | number;
  updatedAt?: string | number;
}

export interface Country {
  id: string;
  code: string;
  nameAr: string;
  nameEn: string;
  nameTr: string;
  region?: string;
  sortOrder?: number;
  isActive: boolean;
}

export interface Category {
  id: string;
  slug: string;
  nameAr: string;
  nameEn: string;
  nameTr: string;
  kind: 'live' | 'movie' | 'series' | 'all';
  sortOrder?: number;
  isActive: boolean;
}

export interface Plan {
  id: string;
  slug: string;
  nameAr: string;
  nameEn: string;
  nameTr: string;
  descriptionAr?: string;
  descriptionEn?: string;
  descriptionTr?: string;
  billingCycle: 'monthly' | 'quarterly' | 'annual';
  durationDays?: number;
  priceUsd: number;
  priceTry: number;
  priceEur?: number;
  maxDevices: number;
  maxQuality: 'HD' | '4K';
  includesLiveTv: boolean;
  isActive: boolean;
  sortOrder?: number;
}

export interface EpgProgram {
  id: string;
  channelId: string;
  slotIndex: number;
  durationMinutes: number;
  titleAr: string;
  titleEn: string;
  titleTr: string;
  descriptionAr?: string;
  descriptionEn?: string;
  descriptionTr?: string;
  categoryLabel: string;
  isDemoSchedule: boolean;
  startsAt?: number;
  endsAt?: number;
  isCurrent?: boolean;
}

export interface Channel {
  id: string;
  slug: string;
  nameAr: string;
  nameEn: string;
  nameTr: string;
  descriptionAr?: string;
  descriptionEn?: string;
  descriptionTr?: string;
  countryId: string;
  categoryId: string;
  posterUrl?: string;
  logoCode?: string;
  streamStatus?: 'open_reference' | 'licensed_demo' | 'live';
  streamType: StreamType;
  channelNumber: number;
  isFreePreview: boolean;
  isFeatured?: boolean;
  licenseHolder: string;
  isActive: boolean;
  epgNow?: EpgProgram | null;
  epgNext?: EpgProgram | null;
}

export interface Title {
  id: string;
  slug: string;
  kind: 'movie' | 'series';
  titleAr: string;
  titleEn: string;
  titleTr: string;
  synopsisAr?: string;
  synopsisEn?: string;
  synopsisTr?: string;
  posterUrl?: string;
  backdropUrl?: string;
  releaseYear: number;
  durationMinutes: number;
  ageRating?: string;
  originalLang?: LanguageCode;
  ratingScore?: number;
  watchCount?: number;
  countryId: string;
  categoryIds?: string[];
  cast?: string[];
  streamType: StreamType;
  isFeatured: boolean;
  isFreePreview: boolean;
  seasonCount?: number;
  licenseHolder: string;
  isActive: boolean;
  createdAt?: number;
}

export interface SeasonInfo {
  id: string;
  seriesId: string;
  seasonNumber: number;
  titleAr: string;
  titleEn: string;
  titleTr: string;
  releaseYear?: number | null;
}

export interface Episode {
  id: string;
  titleId: string;
  seasonNumber: number;
  episodeNumber: number;
  titleAr: string;
  titleEn: string;
  titleTr: string;
  synopsisAr?: string;
  synopsisEn?: string;
  synopsisTr?: string;
  durationMinutes: number;
  thumbnailUrl?: string;
  streamType: StreamType;
  isFreePreview: boolean;
}

export interface MediaSource {
  id: string;
  targetType: 'channel' | 'movie' | 'episode';
  targetId: string;
  streamType: StreamType;
  streamUrl: string;
  licenseNote?: string;
  isFreePreview: boolean;
}

export interface FavoriteItem {
  itemId: string;
  itemType: ContentKind;
  createdAt?: string | number;
}

export interface WatchHistoryItem {
  itemId: string;
  itemType: ContentKind;
  episodeId?: string;
  titleSnapshot: string;
  posterUrl?: string;
  progressSeconds: number;
  durationSeconds: number;
  completed: boolean;
  updatedAt?: string | number;
}

export interface DeviceSession {
  deviceId: string;
  deviceName: string;
  platform: 'web' | 'android' | 'android_tv' | 'ios' | 'desktop';
  lastActiveAt?: string | number;
  createdAt?: string | number;
}

export interface UserNotification {
  id: string;
  titleAr: string;
  titleEn: string;
  titleTr: string;
  bodyAr: string;
  bodyEn: string;
  bodyTr: string;
  kind: 'system' | 'billing' | 'release';
  isRead: boolean;
  createdAt?: string | number;
}

export interface ActivationCodeRecord {
  id: string;
  codeHash: string;
  codePreview: string;
  planId: string;
  durationDays: number;
  status: 'active' | 'redeemed' | 'revoked';
  redeemedByUid?: string;
  redeemedAt?: string | number;
  createdAt?: string | number;
}

export interface SubscriptionRecord {
  id: string;
  uid: string;
  planId: string;
  status: 'active' | 'expired' | 'cancelled';
  paymentProvider: 'activation_code' | 'stripe' | 'admin_grant';
  providerRef: string;
  amount: number;
  currency: string;
  startsAt: string | number;
  expiresAt: string | number;
  createdAt?: string | number;
}

export interface AuditLogEntry {
  id: string;
  actorUid: string;
  actorEmail: string;
  action: string;
  targetType: string;
  targetId: string;
  details: string;
  createdAt?: string | number;
}

export interface ExoPlayerMediaContract {
  mediaId: string;
  mimeType: 'application/x-mpegURL' | 'application/dash+xml';
  uri: string;
  authHeader: string;
  startPositionMs: number;
  isLive: boolean;
}

export interface PlaybackAuthorization {
  authorized: boolean;
  streamType: StreamType;
  streamUrl: string;
  signedVerifyUrl?: string;
  playbackToken: string;
  expiresAt: number;
  licenseHolder?: string;
  resumePositionSeconds?: number;
  exoPlayerMedia?: ExoPlayerMediaContract;
}
